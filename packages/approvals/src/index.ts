export type ApprovalDecision = "allow_once" | "deny" | "always_allow";

export type ApprovalStatus = "pending" | "allowed" | "denied";

export type RuleKind = "always_allow" | "require";

export type ApprovalRequest = {
  id: string;
  botId: string;
  action: string;
  summary: string;
  payload: Record<string, unknown>;
  status: ApprovalStatus;
  createdAt: number;
  resolvedAt?: number;
};

export type ApprovalRule = {
  id: string;
  action: string;
  host?: string;
  kind: RuleKind;
};

/** @deprecated use ApprovalRule */
export type AlwaysAllowRule = ApprovalRule;

type Pending = {
  request: ApprovalRequest;
  resolve: (decision: ApprovalDecision) => void;
};

function matches(rule: ApprovalRule, action: string, host?: string): boolean {
  if (rule.action !== action) return false;
  if (!rule.host || !host) return true;
  return rule.host === host;
}

export class ApprovalHub {
  private pending = new Map<string, Pending>();
  private rules: ApprovalRule[] = [];

  constructor(
    private readonly persist: {
      save(request: ApprovalRequest): void;
      saveRule(rule: ApprovalRule): void;
      deleteRule(id: string): void;
      loadRules(): ApprovalRule[];
    },
  ) {
    this.rules = persist.loadRules().map((rule) => ({
      ...rule,
      kind: rule.kind === "require" ? "require" : "always_allow",
    }));
  }

  listPending(): ApprovalRequest[] {
    return [...this.pending.values()].map((p) => p.request);
  }

  listRules(): ApprovalRule[] {
    return [...this.rules];
  }

  isAlwaysAllowed(action: string, host?: string): boolean {
    return this.rules.some((rule) => rule.kind === "always_allow" && matches(rule, action, host));
  }

  isRequired(action: string, host?: string): boolean {
    return this.rules.some((rule) => rule.kind === "require" && matches(rule, action, host));
  }

  addRule(input: { action: string; host?: string; kind: RuleKind }): ApprovalRule {
    const action = input.action.trim();
    if (!action) throw new Error("action is required");
    const rule: ApprovalRule = {
      id: crypto.randomUUID(),
      action,
      host: input.host?.trim() || undefined,
      kind: input.kind,
    };
    this.rules.push(rule);
    this.persist.saveRule(rule);
    return rule;
  }

  deleteRule(id: string): boolean {
    const before = this.rules.length;
    this.rules = this.rules.filter((r) => r.id !== id);
    if (this.rules.length === before) return false;
    this.persist.deleteRule(id);
    return true;
  }

  async request(input: {
    botId: string;
    action: string;
    summary: string;
    payload?: Record<string, unknown>;
    host?: string;
  }): Promise<ApprovalDecision> {
    const required = this.isRequired(input.action, input.host);
    if (!required && this.isAlwaysAllowed(input.action, input.host)) {
      return "always_allow";
    }
    const request: ApprovalRequest = {
      id: crypto.randomUUID(),
      botId: input.botId,
      action: input.action,
      summary: input.summary,
      payload: input.payload ?? {},
      status: "pending",
      createdAt: Date.now(),
    };
    this.persist.save(request);
    return new Promise((resolve) => {
      this.pending.set(request.id, { request, resolve });
    });
  }

  decide(id: string, decision: ApprovalDecision): ApprovalRequest | undefined {
    const pending = this.pending.get(id);
    if (!pending) return undefined;
    this.pending.delete(id);
    pending.request.status = decision === "deny" ? "denied" : "allowed";
    pending.request.resolvedAt = Date.now();
    if (decision === "always_allow") {
      const host =
        typeof pending.request.payload.host === "string"
          ? pending.request.payload.host
          : undefined;
      const rule: ApprovalRule = {
        id: crypto.randomUUID(),
        action: pending.request.action,
        host,
        kind: "always_allow",
      };
      this.rules.push(rule);
      this.persist.saveRule(rule);
    }
    this.persist.save(pending.request);
    pending.resolve(decision);
    return pending.request;
  }
}

import { homedir } from "node:os";
import { readFileSync } from "node:fs";
import path from "node:path";
import { Agent, Cursor, CursorAgentError } from "@cursor/sdk";

export { CursorAgentError };

export type ModelParam = {
  id: string;
  displayName?: string;
  values: Array<{ value: string; displayName?: string }>;
};

export type ModelInfo = {
  id: string;
  displayName: string;
  parameters?: ModelParam[];
};

const FAST_PARAM: ModelParam = {
  id: "fast",
  displayName: "Fast",
  values: [
    { value: "true", displayName: "On" },
    { value: "false", displayName: "Off" },
  ],
};

export const FALLBACK_MODELS: ModelInfo[] = [
  { id: "grok-4.6", displayName: "Grok 4.6", parameters: [FAST_PARAM] },
  { id: "composer-2.5", displayName: "Composer 2.5", parameters: [FAST_PARAM] },
];

let lastCatalog: ModelInfo[] = FALLBACK_MODELS;

export type CustomTools = NonNullable<
  NonNullable<Parameters<typeof Agent.create>[0]["local"]>["customTools"]
>;

export type McpServers = NonNullable<Parameters<typeof Agent.create>[0]["mcpServers"]>;

type LocalOpts = {
  apiKey: string;
  modelId: string;
  fast?: boolean;
  cwd: string;
  customTools: CustomTools;
  tools?: string[];
  disallowedTools?: string[];
  settingSources?: Array<"project" | "user" | "team" | "mdm" | "plugins" | "all">;
  mcpServers?: McpServers;
};

export type TokenCounts = {
  tokens: number;
  inputTokens?: number;
  outputTokens?: number;
};

export function tokensFromUsage(usage: unknown): TokenCounts | undefined {
  if (!usage || typeof usage !== "object") return undefined;
  const rec = usage as {
    totalTokens?: unknown;
    inputTokens?: unknown;
    outputTokens?: unknown;
    usage?: unknown;
  };
  if (rec.usage && rec.usage !== usage) {
    const nested = tokensFromUsage(rec.usage);
    if (nested) return nested;
  }
  const input = typeof rec.inputTokens === "number" ? rec.inputTokens : undefined;
  const output = typeof rec.outputTokens === "number" ? rec.outputTokens : undefined;
  const total =
    typeof rec.totalTokens === "number"
      ? rec.totalTokens
      : input != null || output != null
        ? (input ?? 0) + (output ?? 0)
        : undefined;
  if (total == null || !Number.isFinite(total) || total <= 0) return undefined;
  return { tokens: total, inputTokens: input, outputTokens: output };
}

function parseParameters(raw: unknown): ModelParam[] | undefined {
  if (!Array.isArray(raw)) return undefined;
  const params: ModelParam[] = [];
  for (const item of raw) {
    if (!item || typeof item !== "object") continue;
    const rec = item as { id?: unknown; displayName?: unknown; values?: unknown };
    if (typeof rec.id !== "string") continue;
    const values = Array.isArray(rec.values)
      ? rec.values
          .map((v) => {
            if (!v || typeof v !== "object") return undefined;
            const val = v as { value?: unknown; displayName?: unknown };
            if (typeof val.value !== "string") return undefined;
            return {
              value: val.value,
              displayName: typeof val.displayName === "string" ? val.displayName : undefined,
            };
          })
          .filter((v): v is { value: string; displayName?: string } => Boolean(v))
      : [];
    params.push({
      id: rec.id,
      displayName: typeof rec.displayName === "string" ? rec.displayName : undefined,
      values,
    });
  }
  return params.length ? params : undefined;
}

function asModelList(raw: unknown): ModelInfo[] {
  const items = Array.isArray(raw)
    ? raw
    : raw && typeof raw === "object" && Array.isArray((raw as { items?: unknown }).items)
      ? (raw as { items: unknown[] }).items
      : [];
  const mapped = items
    .map((item) => {
      if (!item || typeof item !== "object") return undefined;
      const rec = item as {
        id?: unknown;
        displayName?: unknown;
        name?: unknown;
        parameters?: unknown;
      };
      if (typeof rec.id !== "string") return undefined;
      return {
        id: rec.id,
        displayName:
          typeof rec.displayName === "string"
            ? rec.displayName
            : typeof rec.name === "string"
              ? rec.name
              : rec.id,
        parameters: parseParameters(rec.parameters),
      };
    })
    .filter((m): m is ModelInfo => Boolean(m));
  const ids = new Set(mapped.map((m) => m.id));
  for (const fb of FALLBACK_MODELS) {
    if (!ids.has(fb.id)) mapped.push(fb);
  }
  return mapped.length ? mapped : FALLBACK_MODELS;
}

/** Explicit fast on/off. If omitted, Cursor uses the first allowed value — usually fast=true. */
export function buildModelSelection(modelId: string, fast: boolean): { id: string; params?: { id: string; value: string }[] } {
  const model = lastCatalog.find((m) => m.id === modelId);
  const param = model?.parameters?.find((p) => p.id === "fast");
  if (model?.parameters?.length && !param) return { id: modelId };
  const values = param?.values.map((v) => v.value) ?? ["true", "false"];
  const wanted = fast ? "true" : "false";
  const value = values.includes(wanted)
    ? wanted
    : fast
      ? values[0]
      : (values.find((v) => v !== values[0]) ?? values[values.length - 1] ?? "false");
  return { id: modelId, params: [{ id: "fast", value }] };
}

export function readStoredApiKey(): string | undefined {
  if (process.env.CURSOR_API_KEY?.trim()) return process.env.CURSOR_API_KEY.trim();
  const file = path.join(homedir(), ".cursor", "sdk", "auth.json");
  try {
    const raw = JSON.parse(readFileSync(file, "utf8")) as { apiKey?: string; api_key?: string };
    return (raw.apiKey || raw.api_key)?.trim() || undefined;
  } catch {
    return undefined;
  }
}

export async function loginWithCursor(): Promise<string | undefined> {
  const result = await Cursor.auth.login({ openBrowser: true });
  return result.apiKey || readStoredApiKey();
}

export async function verifyCursor(apiKey?: string): Promise<{
  connected: boolean;
  email?: string;
  name?: string;
  keyName?: string;
  error?: string;
}> {
  const key = apiKey?.trim();
  if (!key) {
    return { connected: false, error: "Ключ Cursor не задан" };
  }
  try {
    const me = await Cursor.me({ apiKey: key });
    const name = [me.userFirstName, me.userLastName].filter(Boolean).join(" ").trim();
    return {
      connected: true,
      email: me.userEmail,
      name: name || undefined,
      keyName: me.apiKeyName,
    };
  } catch (err) {
    return { connected: false, error: errorMessage(err) };
  }
}

export async function listModels(apiKey?: string): Promise<ModelInfo[]> {
  const key = apiKey?.trim();
  if (!key) {
    lastCatalog = FALLBACK_MODELS;
    return FALLBACK_MODELS;
  }
  try {
    const models = await Cursor.models.list({ apiKey: key });
    lastCatalog = asModelList(models);
    return lastCatalog;
  } catch {
    lastCatalog = FALLBACK_MODELS;
    return FALLBACK_MODELS;
  }
}

function withMcp(opts: LocalOpts): { mcpServers?: McpServers } {
  if (!opts.mcpServers || !Object.keys(opts.mcpServers).length) return {};
  return { mcpServers: opts.mcpServers };
}

export async function createLocalAgent(opts: LocalOpts) {
  return Agent.create({
    apiKey: opts.apiKey,
    model: buildModelSelection(opts.modelId, opts.fast === true),
    local: {
      cwd: opts.cwd,
      customTools: opts.customTools,
      autoReview: true,
      ...(opts.settingSources?.length ? { settingSources: opts.settingSources } : {}),
    },
    ...(opts.tools ? { tools: opts.tools as never } : {}),
    ...(opts.disallowedTools ? { disallowedTools: opts.disallowedTools as never } : {}),
    ...withMcp(opts),
  });
}

export async function resumeLocalAgent(agentId: string, opts: LocalOpts) {
  return Agent.resume(agentId, {
    apiKey: opts.apiKey,
    model: buildModelSelection(opts.modelId, opts.fast === true),
    local: {
      cwd: opts.cwd,
      customTools: opts.customTools,
      autoReview: true,
      ...(opts.settingSources?.length ? { settingSources: opts.settingSources } : {}),
    },
    ...(opts.tools ? { tools: opts.tools as never } : {}),
    ...(opts.disallowedTools ? { disallowedTools: opts.disallowedTools as never } : {}),
    ...withMcp(opts),
  });
}

export async function usageFromAgent(
  agent: { getUsage?: (opts?: { runId?: string }) => Promise<unknown> },
  runId?: string,
): Promise<TokenCounts | undefined> {
  if (typeof agent.getUsage !== "function") return undefined;
  try {
    const raw = await agent.getUsage(runId ? { runId } : undefined);
    const direct = tokensFromUsage(raw);
    if (direct) return direct;
    if (raw && typeof raw === "object" && Array.isArray((raw as { runs?: unknown }).runs)) {
      const runs = (raw as { runs: Array<{ runId?: string; usage?: unknown }> }).runs;
      const hit = (runId ? runs.find((r) => r.runId === runId) : undefined) ?? runs.at(-1);
      return tokensFromUsage(hit?.usage);
    }
  } catch {
    return undefined;
  }
  return undefined;
}

export async function spawnCloudAgent(opts: {
  apiKey: string;
  modelId: string;
  fast?: boolean;
  prompt: string;
  repoUrl: string;
  startingRef?: string;
  autoCreatePR?: boolean;
}) {
  await listModels(opts.apiKey);
  const agent = await Agent.create({
    apiKey: opts.apiKey,
    model: buildModelSelection(opts.modelId, opts.fast === true),
    cloud: {
      repos: [{ url: opts.repoUrl, startingRef: opts.startingRef ?? "main" }],
      autoCreatePR: opts.autoCreatePR ?? true,
    },
  });
  try {
    const run = await agent.send(opts.prompt);
    const result = await run.wait();
    return {
      agentId: agent.agentId,
      runId: run.id,
      status: result.status,
      result: "result" in result ? result.result : undefined,
      git: "git" in result ? result.git : undefined,
    };
  } finally {
    try {
      await agent.close();
    } catch {
      /* ignore */
    }
  }
}

export function isCursorError(err: unknown): err is CursorAgentError {
  return err instanceof CursorAgentError;
}

export function errorMessage(err: unknown): string {
  if (isCursorError(err)) {
    return `Cursor startup failed: ${err.message} (retryable=${String(err.isRetryable)})`;
  }
  if (err instanceof Error) return err.message;
  return String(err);
}

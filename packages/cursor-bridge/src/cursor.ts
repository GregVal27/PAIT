import { homedir } from "node:os";
import { readFileSync } from "node:fs";
import path from "node:path";
import { Agent, Cursor, CursorAgentError } from "@cursor/sdk";
import type {
  AgentProvider,
  AgentRun,
  AgentSession,
  AgentStreamEvent,
  CreateSessionOpts,
  ModelInfo,
  ModelParam,
  ProviderCredentials,
  ProviderStatus,
  TokenCounts,
} from "./types.ts";

export { CursorAgentError };

export const FAST_PARAM: ModelParam = {
  id: "fast",
  displayName: "Fast",
  values: [
    { value: "true", displayName: "On" },
    { value: "false", displayName: "Off" },
  ],
};

export const CURSOR_FALLBACK_MODELS: ModelInfo[] = [
  { id: "composer-2.5", displayName: "Composer 2.5", provider: "cursor", parameters: [FAST_PARAM] },
  { id: "grok-4.6", displayName: "Grok 4.6", provider: "cursor", parameters: [FAST_PARAM] },
  { id: "claude-3.7-sonnet", displayName: "Claude 3.7 Sonnet", provider: "cursor", parameters: [FAST_PARAM] },
  { id: "claude-opus-4-6", displayName: "Claude Opus 4.6", provider: "cursor", parameters: [FAST_PARAM] },
  { id: "gpt-4o", displayName: "GPT-4o", provider: "cursor", parameters: [FAST_PARAM] },
];

const CURSOR_FLAGSHIP_SLOTS: Array<(id: string) => boolean> = [
  (id) => id.includes("composer"),
  (id) => id.startsWith("grok"),
  (id) => id.includes("claude") && id.includes("opus"),
  (id) => id.includes("claude") && id.includes("sonnet"),
  (id) => id.startsWith("gpt-") || /^o[1-4]/.test(id),
];

function versionScore(id: string): number {
  const dotted = [...id.matchAll(/(\d+)\.(\d+)/g)].map((m) => Number(m[1]) * 100 + Number(m[2]));
  const whole = [...id.matchAll(/(?<!\.)\b(\d{1,2})\b(?!\.)/g)].map((m) => Number(m[1]) * 100);
  return Math.max(0, ...dotted, ...whole);
}

export function pickCursorFlagship(models: ModelInfo[], limit = 5): ModelInfo[] {
  const usable = models.filter((m) => {
    const id = m.id.toLowerCase();
    return !id.startsWith("gemini") && !id.includes("antigravity");
  });
  const picked: ModelInfo[] = [];
  const used = new Set<string>();
  for (const slot of CURSOR_FLAGSHIP_SLOTS) {
    const candidates = usable.filter((m) => !used.has(m.id) && slot(m.id.toLowerCase()));
    if (!candidates.length) continue;
    candidates.sort((a, b) => versionScore(b.id) - versionScore(a.id));
    picked.push(candidates[0]);
    used.add(candidates[0].id);
    if (picked.length >= limit) return picked;
  }
  for (const m of usable) {
    if (picked.length >= limit) break;
    if (!used.has(m.id)) {
      picked.push(m);
      used.add(m.id);
    }
  }
  return picked.length ? picked : CURSOR_FALLBACK_MODELS.slice(0, limit);
}

let lastCursorCatalog: ModelInfo[] = CURSOR_FALLBACK_MODELS;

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
    const values: Array<{ value: string; displayName?: string }> = [];
    if (Array.isArray(rec.values)) {
      for (const v of rec.values) {
        if (!v || typeof v !== "object") continue;
        const val = v as { value?: unknown; displayName?: unknown };
        if (typeof val.value === "string") {
          values.push({
            value: val.value,
            displayName: typeof val.displayName === "string" ? val.displayName : undefined,
          });
        }
      }
    }
    params.push({
      id: rec.id,
      displayName: typeof rec.displayName === "string" ? rec.displayName : undefined,
      values,
    });
  }
  return params.length ? params : undefined;
}

function asCursorModelList(raw: unknown): ModelInfo[] {
  const items = Array.isArray(raw)
    ? raw
    : raw && typeof raw === "object" && Array.isArray((raw as { items?: unknown }).items)
      ? (raw as { items: unknown[] }).items
      : [];
  const mapped: ModelInfo[] = [];
  for (const item of items) {
    if (!item || typeof item !== "object") continue;
    const rec = item as {
      id?: unknown;
      displayName?: unknown;
      name?: unknown;
      parameters?: unknown;
    };
    if (typeof rec.id !== "string") continue;
    mapped.push({
      id: rec.id,
      displayName:
        typeof rec.displayName === "string"
          ? rec.displayName
          : typeof rec.name === "string"
            ? rec.name
            : rec.id,
      provider: "cursor",
      parameters: parseParameters(rec.parameters),
    });
  }
  const ids = new Set(mapped.map((m) => m.id));
  for (const fb of CURSOR_FALLBACK_MODELS) {
    if (!ids.has(fb.id)) mapped.push(fb);
  }
  return mapped.length ? mapped : CURSOR_FALLBACK_MODELS;
}

export function buildModelSelection(
  modelId: string,
  fast: boolean,
): { id: string; params?: { id: string; value: string }[] } {
  const model = lastCursorCatalog.find((m) => m.id === modelId);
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

export async function verifyCursor(apiKey?: string): Promise<ProviderStatus> {
  const key = apiKey?.trim();
  if (!key) {
    return { connected: false, providerId: "cursor", error: "Ключ Cursor не задан" };
  }
  try {
    const me = await Cursor.me({ apiKey: key });
    const name = [me.userFirstName, me.userLastName].filter(Boolean).join(" ").trim();
    return {
      connected: true,
      providerId: "cursor",
      email: me.userEmail,
      name: name || undefined,
      keyName: me.apiKeyName,
      route: "cursor",
    };
  } catch (err) {
    return { connected: false, providerId: "cursor", error: errorMessage(err) };
  }
}

export async function listCursorModels(apiKey?: string): Promise<ModelInfo[]> {
  const key = apiKey?.trim();
  if (!key) {
    lastCursorCatalog = CURSOR_FALLBACK_MODELS;
    return CURSOR_FALLBACK_MODELS;
  }
  try {
    const models = await Cursor.models.list({ apiKey: key });
    lastCursorCatalog = asCursorModelList(models);
    return pickCursorFlagship(lastCursorCatalog);
  } catch {
    lastCursorCatalog = CURSOR_FALLBACK_MODELS;
    return CURSOR_FALLBACK_MODELS;
  }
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

export type CloudAgentRunResult = {
  agentId: string;
  runId: string;
  status: string;
  result?: string;
  git?: unknown;
};

export async function spawnCloudAgent(opts: {
  apiKey: string;
  modelId: string;
  fast?: boolean;
  prompt: string;
  repoUrl: string;
  startingRef?: string;
  autoCreatePR?: boolean;
}): Promise<CloudAgentRunResult> {
  await listCursorModels(opts.apiKey);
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

function wrapCursorAgent(agent: Awaited<ReturnType<typeof Agent.create>>): AgentSession {
  return {
    agentId: agent.agentId ?? crypto.randomUUID(),
    async send(prompt: string, opts?: { model?: { id: string; params?: Array<{ id: string; value: string }> }; modelId?: string; fast?: boolean }): Promise<AgentRun> {
      const modelSelection = opts?.model ?? (opts?.modelId ? buildModelSelection(opts.modelId, opts.fast === true) : undefined);
      const run = await agent.send(prompt, modelSelection ? { model: modelSelection } : undefined);
      return {
        id: run.id,
        async *stream(): AsyncIterable<AgentStreamEvent> {
          if (typeof run.stream === "function") {
            for await (const ev of run.stream()) {
              const event = ev as {
                type?: string;
                name?: string;
                args?: unknown;
                message?: { content?: Array<{ type?: string; text?: string; name?: string }> };
              };
              if (event.type === "tool_call" && event.name) {
                yield { type: "tool_call", name: event.name, args: event.args };
              } else if (event.type === "assistant" && event.message?.content) {
                yield { type: "assistant", message: event.message };
              }
            }
          }
        },
        async wait() {
          const res = await run.wait();
          const counted = tokensFromUsage(res.usage) ?? (await usageFromAgent(agent, res.id || run.id));
          return {
            status: res.status,
            result: "result" in res ? String(res.result) : undefined,
            usage: counted,
            git: "git" in res ? res.git : undefined,
          };
        },
        async cancel() {
          if (typeof run.cancel === "function") await run.cancel();
        },
      };
    },
    async close() {
      try {
        await agent.close();
      } catch {
        /* ignore */
      }
    },
    async getUsage(opts?: { runId?: string }) {
      return usageFromAgent(agent, opts?.runId);
    },
  };
}

export class CursorProvider implements AgentProvider {
  readonly id = "cursor";
  readonly name = "Cursor";
  readonly description = "Официальный Cursor Agent SDK с поддержкой облачных и локальных инструментов";
  readonly defaultModel = "composer-2.5";
  readonly hasFastMode = true;

  async verify(credentials: ProviderCredentials): Promise<ProviderStatus> {
    return verifyCursor(credentials.apiKey);
  }

  async listModels(credentials?: ProviderCredentials): Promise<ModelInfo[]> {
    return listCursorModels(credentials?.apiKey);
  }

  async createSession(opts: CreateSessionOpts): Promise<AgentSession> {
    const apiKey = opts.apiKey?.trim() || readStoredApiKey();
    if (!apiKey) {
      throw new Error("No Cursor API key. Open Settings and sign in or paste a key.");
    }
    const agent = await Agent.create({
      apiKey,
      model: buildModelSelection(opts.modelId, opts.fast === true),
      local: {
        cwd: opts.cwd,
        customTools: opts.customTools as never,
        autoReview: true,
        ...(opts.settingSources?.length ? { settingSources: opts.settingSources } : {}),
      },
      ...(opts.tools ? { tools: opts.tools as never } : {}),
      ...(opts.disallowedTools ? { disallowedTools: opts.disallowedTools as never } : {}),
      ...(opts.mcpServers && Object.keys(opts.mcpServers).length ? { mcpServers: opts.mcpServers as never } : {}),
    });
    return wrapCursorAgent(agent);
  }

  async resumeSession(sessionId: string, opts: CreateSessionOpts): Promise<AgentSession> {
    const apiKey = opts.apiKey?.trim() || readStoredApiKey();
    if (!apiKey) {
      throw new Error("No Cursor API key. Open Settings and sign in or paste a key.");
    }
    const agent = await Agent.resume(sessionId, {
      apiKey,
      model: buildModelSelection(opts.modelId, opts.fast === true),
      local: {
        cwd: opts.cwd,
        customTools: opts.customTools as never,
        autoReview: true,
        ...(opts.settingSources?.length ? { settingSources: opts.settingSources } : {}),
      },
      ...(opts.tools ? { tools: opts.tools as never } : {}),
      ...(opts.disallowedTools ? { disallowedTools: opts.disallowedTools as never } : {}),
      ...(opts.mcpServers && Object.keys(opts.mcpServers).length ? { mcpServers: opts.mcpServers as never } : {}),
    });
    return wrapCursorAgent(agent);
  }

  async spawnCloudAgent(opts: {
    apiKey: string;
    modelId: string;
    fast?: boolean;
    prompt: string;
    repoUrl: string;
    startingRef?: string;
    autoCreatePR?: boolean;
  }): Promise<CloudAgentRunResult> {
    return spawnCloudAgent(opts);
  }
}

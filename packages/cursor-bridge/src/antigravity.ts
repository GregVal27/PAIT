import { execSync } from "node:child_process";
import type {
  AgentProvider,
  AgentRun,
  AgentSession,
  AgentStreamEvent,
  CreateSessionOpts,
  CustomTools,
  ModelInfo,
  ModelParam,
  ProviderCredentials,
  ProviderStatus,
  TokenCounts,
} from "./types.ts";

const THINKING_PARAM: ModelParam = {
  id: "thinking_budget",
  displayName: "Thinking Budget",
  values: [
    { value: "auto", displayName: "Auto" },
    { value: "high", displayName: "High (Detailed reasoning)" },
    { value: "low", displayName: "Low (Fast reasoning)" },
    { value: "off", displayName: "Off" },
  ],
};

const FAST_PARAM: ModelParam = {
  id: "fast",
  displayName: "Fast",
  values: [
    { value: "true", displayName: "On" },
    { value: "false", displayName: "Off" },
  ],
};

export const ANTIGRAVITY_MODELS: ModelInfo[] = [
  {
    id: "gemini-3.8-flash",
    displayName: "Gemini 3.8 Flash",
    provider: "antigravity",
    parameters: [FAST_PARAM, THINKING_PARAM],
  },
  {
    id: "gemini-3.7-flash",
    displayName: "Gemini 3.7 Flash",
    provider: "antigravity",
    parameters: [FAST_PARAM],
  },
  {
    id: "gemini-3.6-flash",
    displayName: "Gemini 3.6 Flash",
    provider: "antigravity",
    parameters: [FAST_PARAM],
  },
  {
    id: "gemini-3.1-pro-preview",
    displayName: "Gemini 3.1 Pro",
    provider: "antigravity",
    parameters: [THINKING_PARAM],
  },
  {
    id: "gemini-3.5-flash-lite",
    displayName: "Gemini 3.5 Flash-Lite",
    provider: "antigravity",
    parameters: [FAST_PARAM],
  },
];

let settingsApiKey = "";

export function setAntigravitySettingsKey(key: string | undefined): void {
  settingsApiKey = key?.trim() ?? "";
}

export function readAntigravityKey(): string | undefined {
  return (
    process.env.ANTIGRAVITY_API_KEY?.trim() ||
    process.env.GEMINI_API_KEY?.trim() ||
    settingsApiKey ||
    undefined
  );
}

export function isAntigravityLocalHost(): boolean {
  return Boolean(process.env.ANTIGRAVITY_AGENT || process.env.ANTIGRAVITY_LS_ADDRESS);
}

const LS_SERVICE = "exa.language_server_pb.LanguageServerService";
const LS_HIT_TTL_MS = 8000;
const LS_MISS_TTL_MS = 2500;

export type AntigravityLsInfo = { address: string; csrfToken: string };

let cachedLsInfo: AntigravityLsInfo | null | undefined;
let lastCheckTime = 0;

function lsHeaders(csrfToken: string): Record<string, string> {
  return {
    "Content-Type": "application/json",
    "Connect-Protocol-Version": "1",
    "x-codeium-csrf-token": csrfToken,
  };
}

function lsUrl(info: AntigravityLsInfo, method: string): string {
  return `${info.address}/${LS_SERVICE}/${method}`;
}

function lsPost(info: AntigravityLsInfo, method: string, body: unknown, init?: RequestInit): Promise<Response> {
  return fetch(lsUrl(info, method), {
    method: "POST",
    headers: lsHeaders(info.csrfToken),
    body: JSON.stringify(body),
    ...init,
  });
}

function normalizeLsAddress(raw: string): string {
  if (raw.startsWith("http://") || raw.startsWith("https://")) return raw.replace(/\/$/, "");
  return `http://${raw.replace(/\/$/, "")}`;
}

async function probeLs(address: string, csrfToken: string): Promise<boolean> {
  try {
    const res = await fetch(`${address}/${LS_SERVICE}/GetAvailableModels`, {
      method: "POST",
      headers: lsHeaders(csrfToken),
      body: "{}",
      signal: AbortSignal.timeout(1500),
    });
    return res.ok;
  } catch {
    return false;
  }
}

function powershellJson(script: string): string {
  const encoded = Buffer.from(script, "utf16le").toString("base64");
  return execSync(`powershell.exe -NoProfile -NonInteractive -EncodedCommand ${encoded}`, {
    timeout: 8000,
    encoding: "utf8",
    windowsHide: true,
  }).trim();
}

type DiscoveredLs = {
  pid: number;
  csrf: string;
  extensionPort?: number;
  workspaceId?: string;
  explicitAddress?: string;
};

function parseLanguageServers(raw: string): DiscoveredLs[] {
  if (!raw || raw === "null") return [];
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return [];
  }
  const rows = Array.isArray(parsed) ? parsed : [parsed];
  const found: DiscoveredLs[] = [];
  for (const row of rows) {
    if (!row || typeof row !== "object") continue;
    const rec = row as { ProcessId?: number; CommandLine?: string };
    const cmd = rec.CommandLine || "";
    const csrf = cmd.match(/--csrf_token[=\s]+([a-zA-Z0-9_-]+)/)?.[1];
    if (!csrf || !rec.ProcessId) continue;
    const extensionPort = Number(cmd.match(/--extension_server_port[=\s]+(\d+)/)?.[1] || 0);
    const workspaceId = cmd.match(/--workspace_id[=\s]+(\S+)/)?.[1];
    const addrRaw =
      cmd.match(/--(?:ls_)?address[=\s]+(\S+)/)?.[1] ||
      cmd.match(/(localhost:\d+)/)?.[1] ||
      cmd.match(/(127\.0\.0\.1:\d+)/)?.[1];
    found.push({
      pid: rec.ProcessId,
      csrf,
      extensionPort: extensionPort || undefined,
      workspaceId,
      explicitAddress: addrRaw ? normalizeLsAddress(addrRaw) : undefined,
    });
  }
  return found;
}

function discoverWindowsLanguageServers(): DiscoveredLs[] {
  try {
    const raw = powershellJson(
      `$ProgressPreference = 'SilentlyContinue'; Get-CimInstance Win32_Process -Filter "Name LIKE 'language_server%'" | Select-Object ProcessId, CommandLine | ConvertTo-Json -Compress`,
    );
    return parseLanguageServers(raw);
  } catch {
    return [];
  }
}

function listeningPortsForPid(pid: number): number[] {
  try {
    const out = execSync("netstat -ano -p tcp", {
      timeout: 5000,
      encoding: "utf8",
      windowsHide: true,
    });
    const ports: number[] = [];
    const pidRe = new RegExp(`\\s${pid}$`);
    for (const line of out.split(/\r?\n/)) {
      if (!/LISTENING|ПРОСЛУШИВАНИЕ/i.test(line) || !pidRe.test(line.trim())) continue;
      const m = line.match(/127\.0\.0\.1:(\d+)/) || line.match(/\[::1\]:(\d+)/);
      if (m) ports.push(Number(m[1]));
    }
    return [...new Set(ports)];
  } catch {
    return [];
  }
}

function candidatePorts(proc: DiscoveredLs): number[] {
  const ports: number[] = [];
  if (proc.extensionPort) {
    for (let d = 1; d <= 10; d++) ports.push(proc.extensionPort + d);
    ports.push(proc.extensionPort);
  }
  if (!proc.extensionPort) {
    ports.push(...listeningPortsForPid(proc.pid));
  }
  return [...new Set(ports.filter((p) => p > 0 && p < 65536))];
}

async function findRpcAddress(proc: DiscoveredLs): Promise<string | null> {
  const addresses: string[] = [];
  if (proc.explicitAddress) addresses.push(proc.explicitAddress);
  for (const port of candidatePorts(proc)) {
    addresses.push(`http://127.0.0.1:${port}`);
  }
  if (addresses.length === 0) {
    for (const port of listeningPortsForPid(proc.pid)) {
      addresses.push(`http://127.0.0.1:${port}`);
    }
  }
  if (addresses.length === 0) return null;
  try {
    return await Promise.any(
      addresses.map(async (address) => {
        if (await probeLs(address, proc.csrf)) return address;
        throw new Error("miss");
      }),
    );
  } catch {
    return null;
  }
}

function scoreLs(workspaceId: string | undefined, cwd: string): number {
  if (!workspaceId) return 50;
  const last = cwd.replace(/\\/g, "/").split("/").filter(Boolean).pop()?.toLowerCase() ?? "";
  if (!last) return 0;
  const encoded = last.replace(/-/g, "_");
  const w = workspaceId.toLowerCase();
  if (w.endsWith(encoded) || w.includes(`_${encoded}`)) return 100;
  return 0;
}

async function discoverAntigravityLs(): Promise<AntigravityLsInfo | null> {
  const envCsrf = process.env.ANTIGRAVITY_CSRF_TOKEN?.trim() || "";
  const envAddr = process.env.ANTIGRAVITY_LS_ADDRESS?.trim();
  if (envAddr && envCsrf) {
    const address = normalizeLsAddress(envAddr);
    if (await probeLs(address, envCsrf)) return { address, csrfToken: envCsrf };
  }

  if (process.platform !== "win32") return null;

  const procs = discoverWindowsLanguageServers();
  if (procs.length === 0) return null;

  const cwd = process.cwd();
  const hits = await Promise.all(
    procs.map(async (proc) => {
      const address = await findRpcAddress(proc);
      if (!address) return null;
      return {
        address,
        csrfToken: proc.csrf,
        score: scoreLs(proc.workspaceId, cwd),
      };
    }),
  );
  const ok = hits.filter((h): h is NonNullable<typeof h> => Boolean(h));
  ok.sort((a, b) => b.score - a.score);
  const best = ok[0];
  return best ? { address: best.address, csrfToken: best.csrfToken } : null;
}

export function invalidateAntigravityLsCache(): void {
  cachedLsInfo = undefined;
  lastCheckTime = 0;
}

export async function getAntigravityLsInfo(force = false): Promise<AntigravityLsInfo | null> {
  const now = Date.now();
  if (!force && cachedLsInfo !== undefined) {
    const ttl = cachedLsInfo ? LS_HIT_TTL_MS : LS_MISS_TTL_MS;
    if (now - lastCheckTime < ttl) return cachedLsInfo;
  }
  lastCheckTime = now;
  const found = await discoverAntigravityLs();
  cachedLsInfo = found;
  return found;
}

const MODEL_PLAN_MAP: Record<string, number> = {
  "gemini-3.8-flash": 1318, // Gemini 3.8 Flash High
  "gemini-3.8-flash-high": 1318,
  "gemini-3.8-flash-medium": 1319,
  "gemini-3.8-flash-low": 1320,
  "gemini-3.8-flash-thinking": 1318,
  "gemini-3.8-pro": 1016, // Gemini Pro Agent
  "gemini-3.8-ultra": 1318,
  "gemini-pro-agent": 1016,
  "gemini-3.1-pro": 1036,
  "gemini-3.1-pro-preview": 1036,
  "gemini-3.1-pro-high": 1037,
  "gemini-3.1-pro-low": 1036,
  "gemini-3.7-flash": 1298,
  "gemini-3.7-flash-high": 1298,
  "gemini-3.7-flash-medium": 1299,
  "gemini-3.7-flash-low": 1300,
  "gemini-3.6-flash": 1071,
  "gemini-3.6-flash-high": 1071,
  "gemini-3.6-flash-medium": 1072,
  "gemini-3.6-flash-low": 1073,
  "gemini-3.5-flash": 1020,
  "gemini-3.5-flash-low": 1020,
  "gemini-3.5-flash-lite": 1198,
  "gemini-3-flash": 1018,
  "gemini-2.5-flash": 1318,
  "gemini-2.5-pro": 1016,
  "claude-3-7-sonnet-antigravity": 1035, // Claude Sonnet 4.6 Thinking
  "claude-3-5-sonnet-antigravity": 1035,
  "claude-sonnet-4-6": 1035,
  "claude-opus-4-6-thinking": 1026,
  "gpt-oss-120b-medium": 1120,
};

function mapModelToPlanModel(modelId: string): number {
  const clean = modelId.toLowerCase().replace(/^antigravity:/, "").trim();
  return MODEL_PLAN_MAP[clean] ?? 1318;
}

const GEMINI_API_ALIASES: Record<string, string> = {
  "gemini-3.8-pro": "gemini-3.1-pro-preview",
  "gemini-3.8-ultra": "gemini-3.1-pro-preview",
  "gemini-pro-agent": "gemini-3.1-pro-preview",
  "gemini-2.5-pro": "gemini-3.1-pro-preview",
  "gemini-3-pro-preview": "gemini-3.1-pro-preview",
  "gemini-3.8-flash-thinking": "gemini-3.8-flash",
  "gemini-3.8-flash-high": "gemini-3.8-flash",
  "gemini-2.5-flash": "gemini-3.8-flash",
  "gemini-2.5-flash-lite": "gemini-3.5-flash-lite",
};

/** Map a PAIT / Antigravity label to a Gemini API model id. Never send retired 2.5 Pro. */
export function toGeminiApiModel(modelId: string): string {
  const clean = modelId
    .toLowerCase()
    .replace(/^antigravity:/, "")
    .replace(/^models\//, "")
    .trim();
  return GEMINI_API_ALIASES[clean] ?? clean.replace(/-antigravity$/, "");
}

function convertToolsToDeclarations(customTools: CustomTools) {
  const functionDeclarations = Object.entries(customTools).map(([name, def]) => {
    return {
      name,
      description: def.description,
      parameters: def.inputSchema || { type: "object", properties: {} },
    };
  });
  return functionDeclarations.length ? [{ functionDeclarations }] : undefined;
}

type ChatPart =
  | { text: string }
  | { thought: string }
  | { functionCall: { name: string; args: Record<string, unknown> } }
  | { functionResponse: { name: string; response: Record<string, unknown> } };

type ChatHistoryItem = {
  role: "user" | "model";
  parts: ChatPart[];
};

function extractToolCall(text: string): { name: string; args: Record<string, unknown> } | null {
  let idx = 0;
  while (true) {
    const pos = text.indexOf('"tool_call"', idx);
    if (pos === -1) break;
    const start = text.lastIndexOf('{', pos);
    if (start === -1) {
      idx = pos + 11;
      continue;
    }
    let depth = 0;
    let inStr = false;
    let escape = false;
    let end = -1;
    for (let i = start; i < text.length; i++) {
      const c = text[i];
      if (escape) {
        escape = false;
        continue;
      }
      if (c === '\\') {
        escape = true;
        continue;
      }
      if (c === '"') {
        inStr = !inStr;
        continue;
      }
      if (!inStr) {
        if (c === '{') depth++;
        else if (c === '}') {
          depth--;
          if (depth === 0) {
            end = i + 1;
            break;
          }
        }
      }
    }
    if (end !== -1) {
      const sub = text.slice(start, end);
      try {
        const data = JSON.parse(sub);
        if (data && typeof data === "object" && data.tool_call) {
          const tc = data.tool_call;
          if (tc && typeof tc.name === "string") {
            return {
              name: tc.name,
              args: (tc.args && typeof tc.args === "object" ? tc.args : {}) as Record<string, unknown>,
            };
          }
        }
      } catch {
        /* try next */
      }
    }
    idx = pos + 11;
  }
  return null;
}

export class AntigravityProvider implements AgentProvider {
  readonly id = "antigravity";
  readonly name = "Google Antigravity";
  readonly description =
    "Google Gemini через AI Studio: 3.8 Flash, 3.1 Pro и соседние Flash. Antigravity IDE не обязателен.";
  readonly defaultModel = "gemini-3.8-flash";
  readonly hasFastMode = true;

  async verify(credentials: ProviderCredentials): Promise<ProviderStatus> {
    const lsInfo = await getAntigravityLsInfo();
    if (lsInfo) {
      try {
        const res = await lsPost(lsInfo, "GetUserStatus", {});
        if (res.ok) {
          const data = (await res.json()) as { userStatus?: { name?: string; email?: string; userTier?: { name?: string } } };
          const name = data.userStatus?.name || data.userStatus?.email || "Google Account";
          const tier = data.userStatus?.userTier?.name || "Google AI Pro";
          return {
            connected: true,
            providerId: "antigravity",
            name: "Google Antigravity IDE",
            details: `Активен (${name}, ${tier}) · ${lsInfo.address}`,
            route: "ide",
          };
        }
      } catch {
        /* ignore and return default local ok */
      }
      return {
        connected: true,
        providerId: "antigravity",
        name: "Google Antigravity IDE",
        details: `Подключено к локальному хосту (${lsInfo.address})`,
        route: "ide",
      };
    }

    const key = credentials.apiKey?.trim() || readAntigravityKey();
    if (key) {
      try {
        const baseUrl = (credentials.endpoint?.trim() || "https://generativelanguage.googleapis.com").replace(/\/$/, "");
        const res = await fetch(`${baseUrl}/v1beta/models?key=${key}`, { method: "GET" });
        if (res.ok) {
          const data = (await res.json()) as { models?: Array<{ name: string }> };
          const count = data.models?.length ?? 0;
          return {
            connected: true,
            providerId: "antigravity",
            name: "Gemini API (AI Studio)",
            details: `Ключ AI Studio принят (${count} моделей). Это отдельная квота от подписки Google AI Pro в Antigravity.`,
            route: "api",
          };
        }
        const errJson = (await res.json().catch(() => ({}))) as { error?: { message?: string } };
        return {
          connected: false,
          providerId: "antigravity",
          error: errJson.error?.message || `HTTP ${res.status} ${res.statusText}`,
        };
      } catch (err) {
        return {
          connected: false,
          providerId: "antigravity",
          error: err instanceof Error ? err.message : String(err),
        };
      }
    }

    return {
      connected: false,
      providerId: "antigravity",
      error: "Локальный хост Antigravity IDE не обнаружен и API-ключ Gemini не задан",
    };
  }

  async listModels(_credentials?: ProviderCredentials): Promise<ModelInfo[]> {
    return ANTIGRAVITY_MODELS;
  }

  async createSession(opts: CreateSessionOpts): Promise<AgentSession> {
    const sessionId = crypto.randomUUID();
    const history: ChatHistoryItem[] = [];
    const customTools = opts.customTools || {};
    const endpoint = (opts.endpoint?.trim() || "https://generativelanguage.googleapis.com").replace(/\/$/, "");

    let lastUsage: TokenCounts | undefined = undefined;

    return {
      agentId: sessionId,
      async send(prompt: string, sendOpts?: { modelId?: string; fast?: boolean }): Promise<AgentRun> {
        const runId = crypto.randomUUID();
        const activeModelId = sendOpts?.modelId || opts.modelId || "gemini-3.8-flash";
        let cancelled = false;

        history.push({
          role: "user",
          parts: [{ text: prompt }],
        });

        return {
          id: runId,
          async *stream(): AsyncIterable<AgentStreamEvent> {
            const key = opts.apiKey?.trim() || readAntigravityKey();
            // Google AI Pro lives in Antigravity IDE. The AI Studio API key is a separate
            // (often Free tier) quota — prefer the local IDE when it is running.
            const lsInfo = await getAntigravityLsInfo();

            // 1. Local Antigravity IDE (Google AI Pro / Ultra subscription)
            if (lsInfo) {
              yield {
                type: "thought",
                text: "Маршрут: Antigravity IDE · подписка Google AI Pro (не ключ AI Studio).\n",
              };
              const planModel = mapModelToPlanModel(activeModelId);
              const cascadeId = crypto.randomUUID();

              // Start Cascade invocation
              const startRes = await lsPost(lsInfo, "StartCascade", { cascadeId, source: 15 });

              if (!startRes.ok) {
                const errText = await startRes.text();
                throw new Error(`Antigravity StartCascade failed: HTTP ${startRes.status} ${errText}`);
              }

              // Append internal tool descriptions to the prompt if customTools exist
              let messagePrompt = prompt;
              const toolEntries = Object.entries(customTools);
              if (toolEntries.length > 0) {
                const toolDescriptions = toolEntries
                  .map(([name, t]) => `- ${name}: ${t.description}`)
                  .join("\n");
                messagePrompt = `${prompt}\n\n[PAIT Team Tools Available]:\n${toolDescriptions}\n(If you need to call a tool, output a JSON code block with: {"tool_call": {"name": "tool_name", "args": {...}}})`;
              }

              // Send initial user message
              const sendRes = await lsPost(lsInfo, "SendUserCascadeMessage", {
                cascadeId,
                items: [{ text: messagePrompt }],
                cascadeConfig: {
                  plannerConfig: {
                    planModel,
                    plannerTypeConfig: {
                      case: "conversational",
                      value: { plannerMode: 1, agenticMode: true },
                    },
                  },
                },
              });

              if (!sendRes.ok) {
                const errText = await sendRes.text();
                throw new Error(`Antigravity SendMessage failed: HTTP ${sendRes.status} ${errText}`);
              }

              // Poll trajectory until completion
              const yieldedThinkingByStep: Record<number, number> = {};
              const yieldedTextByStep: Record<number, number> = {};
              const announcedTools = new Set<string>();
              const executedCustomTools = new Set<string>();
              let finished = false;
              let attempts = 0;
              const maxAttempts = 300; // 5 minutes for complex multi-step tasks
              let idleCycles = 0;
              let totalTextEmitted = "";
              let awaitingToolReply = false;
              let toolInvokedStepIdx = -1;

              while (!finished && attempts < maxAttempts && !cancelled) {
                attempts++;
                await new Promise((r) => setTimeout(r, 1000));

                const trajRes = (await lsPost(lsInfo, "GetCascadeTrajectory", { cascadeId })
                  .then((r) => r.json())
                  .catch(() => null)) as {
                  trajectory?: {
                    steps?: Array<{
                      type: string;
                      status?: string;
                      metadata?: { toolSummary?: string; toolAction?: string };
                      runCommand?: { commandLine?: string };
                      errorMessage?: { error?: { shortError?: string; userErrorMessage?: string; isBenign?: boolean } };
                      plannerResponse?: { response?: string; modifiedResponse?: string; thinking?: string };
                    }>;
                  };
                };

                const steps = trajRes?.trajectory?.steps || [];
                if (steps.length === 0) continue;

                for (let sIdx = 0; sIdx < steps.length; sIdx++) {
                  const step = steps[sIdx];

                  // 1. Announce agent tool usage in thoughts
                  if (
                    step.type.includes("RUN_COMMAND") ||
                    step.type.includes("VIEW_FILE") ||
                    step.type.includes("LIST_DIRECTORY")
                  ) {
                    const toolKey = `${sIdx}_${step.type}`;
                    if (!announcedTools.has(toolKey)) {
                      announcedTools.add(toolKey);
                      const toolDesc =
                        step.metadata?.toolSummary ||
                        step.metadata?.toolAction ||
                        step.runCommand?.commandLine ||
                        step.type;
                      yield { type: "thought", text: `\n[Инструмент: ${toolDesc}]\n` };
                    }
                  }

                  // 2. Stream thinking deltas
                  if (step.plannerResponse?.thinking) {
                    const thinking = step.plannerResponse.thinking;
                    const prevLen = yieldedThinkingByStep[sIdx] || 0;
                    if (thinking.length > prevLen) {
                      const delta = thinking.slice(prevLen);
                      yieldedThinkingByStep[sIdx] = thinking.length;
                      yield { type: "thought", text: delta };
                    }
                  }

                  // 3. Stream assistant text deltas
                  const currentText =
                    step.plannerResponse?.modifiedResponse || step.plannerResponse?.response || "";
                  if (currentText) {
                    // Check for custom tool invocation in response
                    const toolCall = extractToolCall(currentText);
                    const toolCallKey = `${sIdx}_${toolCall ? toolCall.name : ""}`;
                    if (toolCall && customTools[toolCall.name] && !executedCustomTools.has(toolCallKey)) {
                      executedCustomTools.add(toolCallKey);
                      const toolName = toolCall.name;
                      const toolArgs = toolCall.args;

                      yield { type: "tool_call", name: toolName, args: toolArgs };
                      let toolResult = "";
                      try {
                        toolResult = await customTools[toolName].execute(toolArgs);
                      } catch (e) {
                        toolResult = `Error executing ${toolName}: ${e instanceof Error ? e.message : String(e)}`;
                      }

                      await lsPost(lsInfo, "SendUserCascadeMessage", {
                        cascadeId,
                        items: [{ text: `[Tool Result: ${toolName}]\n${toolResult}` }],
                        cascadeConfig: { plannerConfig: { planModel } },
                      });
                      awaitingToolReply = true;
                      toolInvokedStepIdx = sIdx;
                      idleCycles = 0;
                      continue;
                    }

                    const prevLen = yieldedTextByStep[sIdx] || 0;
                    if (currentText.length > prevLen) {
                      const delta = currentText.slice(prevLen);
                      yieldedTextByStep[sIdx] = currentText.length;
                      totalTextEmitted += delta;
                      yield {
                        type: "assistant",
                        message: {
                          content: [{ type: "text", text: delta }],
                        },
                      };
                    }
                  }
                }

                // 4. Robust completion check
                const lastStep = steps[steps.length - 1];
                const isStepActive =
                  lastStep.status === "CORTEX_STEP_STATUS_RUNNING" ||
                  lastStep.status === "CORTEX_STEP_STATUS_GENERATING" ||
                  lastStep.status === "CORTEX_STEP_STATUS_PENDING";

                const hasAnyFinalText = steps.some((s) =>
                  Boolean(s.plannerResponse?.response || s.plannerResponse?.modifiedResponse),
                );

                if (awaitingToolReply) {
                  if (steps.length > toolInvokedStepIdx + 1) {
                    const lastStepObj = steps[steps.length - 1];
                    if (
                      (lastStepObj.status === "CORTEX_STEP_STATUS_DONE" || lastStepObj.status === "CORTEX_STEP_STATUS_COMPLETED") &&
                      Boolean(lastStepObj.plannerResponse?.response || lastStepObj.plannerResponse?.modifiedResponse)
                    ) {
                      awaitingToolReply = false;
                    }
                  }
                  if (awaitingToolReply) {
                    idleCycles = 0;
                    continue;
                  }
                }

                if (!isStepActive) {
                  if (hasAnyFinalText) {
                    idleCycles++;
                    if (idleCycles >= 2) {
                      finished = true;
                      break;
                    }
                  } else if (lastStep.type === "CORTEX_STEP_TYPE_ERROR_MESSAGE") {
                    const isBenign = lastStep.errorMessage?.error?.isBenign ?? false;
                    if (!isBenign) {
                      throw new Error(
                        lastStep.errorMessage?.error?.userErrorMessage ||
                          lastStep.errorMessage?.error?.shortError ||
                          "Ошибка выполнения Antigravity",
                      );
                    }
                  }
                } else {
                  idleCycles = 0;
                }
              }

              lastUsage = {
                tokens: prompt.length / 4 + totalTextEmitted.length / 4,
                inputTokens: prompt.length / 4,
                outputTokens: totalTextEmitted.length / 4,
              };
              return;
            }

            // 2. Gemini REST API with SSE — separate AI Studio quota (often Free tier)
            if (key) {
              yield {
                type: "thought",
                text: "Маршрут: Gemini API (AI Studio). Это не подписка Google AI Pro. Если 3.8/3.7 упираются в лимит — запустите Antigravity IDE или включите billing у проекта ключа.\n",
              };
              const targetModel = toGeminiApiModel(activeModelId);
              let maxSteps = 15;
              let currentStep = 0;

              while (currentStep < maxSteps && !cancelled) {
                currentStep++;
                const url = `${endpoint}/v1beta/models/${targetModel}:streamGenerateContent?key=${key}&alt=sse`;
                const tools = convertToolsToDeclarations(customTools);

                const payload = {
                  contents: history.map((item) => ({
                    role: item.role,
                    parts: item.parts.map((p) => {
                      if ("text" in p) return { text: p.text };
                      if ("functionCall" in p) return { functionCall: p.functionCall };
                      if ("functionResponse" in p) return { functionResponse: p.functionResponse };
                      return { text: "" };
                    }),
                  })),
                  tools,
                  generationConfig: {
                    temperature: sendOpts?.fast ? 0.2 : 0.7,
                  },
                };

                let res: Response;
                try {
                  res = await fetch(url, {
                    method: "POST",
                    headers: { "Content-Type": "application/json" },
                    body: JSON.stringify(payload),
                  });
                } catch (err) {
                  throw new Error(`Ошибка обращения к Gemini API: ${err instanceof Error ? err.message : String(err)}`);
                }

                if (!res.ok) {
                  const errJson = (await res.json().catch(() => ({}))) as { error?: { message?: string } };
                  throw new Error(errJson.error?.message || `Gemini API returned HTTP ${res.status}`);
                }

                const reader = res.body?.getReader();
                if (!reader) throw new Error("Gemini stream response body is unavailable");

                const decoder = new TextDecoder();
                let buffer = "";
                let pendingFunctionCall: { name: string; args: Record<string, unknown> } | null = null;
                const modelParts: ChatPart[] = [];

                while (true) {
                  const { done, value } = await reader.read();
                  if (done) break;
                  buffer += decoder.decode(value, { stream: true });
                  const lines = buffer.split("\n");
                  buffer = lines.pop() || "";

                  for (const line of lines) {
                    if (line.startsWith("data: ")) {
                      const jsonStr = line.slice(6).trim();
                      if (!jsonStr || jsonStr === "[DONE]") continue;
                      try {
                        const parsed = JSON.parse(jsonStr) as {
                          candidates?: Array<{
                            content?: { parts?: Array<{ text?: string; thought?: string; functionCall?: { name: string; args: Record<string, unknown> } }> };
                          }>;
                          usageMetadata?: { promptTokenCount?: number; candidatesTokenCount?: number; totalTokenCount?: number };
                        };

                        if (parsed.usageMetadata) {
                          lastUsage = {
                            tokens: parsed.usageMetadata.totalTokenCount || 0,
                            inputTokens: parsed.usageMetadata.promptTokenCount || 0,
                            outputTokens: parsed.usageMetadata.candidatesTokenCount || 0,
                          };
                        }

                        const candidate = parsed.candidates?.[0];
                        if (candidate?.content?.parts) {
                          for (const part of candidate.content.parts) {
                            if (part.thought) {
                              yield { type: "thought", text: part.thought };
                            }
                            if (part.text) {
                              modelParts.push({ text: part.text });
                              yield {
                                type: "assistant",
                                message: { content: [{ type: "text", text: part.text }] },
                              };
                            }
                            if (part.functionCall) {
                              pendingFunctionCall = part.functionCall;
                            }
                          }
                        }
                      } catch {
                        /* ignore json parse delta error */
                      }
                    }
                  }
                }

                if (pendingFunctionCall) {
                  modelParts.push({ functionCall: pendingFunctionCall });
                  history.push({ role: "model", parts: modelParts });

                  yield {
                    type: "tool_call",
                    name: pendingFunctionCall.name,
                    args: pendingFunctionCall.args,
                  };

                  const toolDef = customTools[pendingFunctionCall.name];
                  let toolResult = "Tool not found";
                  if (toolDef) {
                    try {
                      toolResult = await toolDef.execute(pendingFunctionCall.args);
                    } catch (e) {
                      toolResult = `Tool execution error: ${e instanceof Error ? e.message : String(e)}`;
                    }
                  }

                  history.push({
                    role: "user",
                    parts: [
                      {
                        functionResponse: {
                          name: pendingFunctionCall.name,
                          response: { result: toolResult },
                        },
                      },
                    ],
                  });
                  continue;
                } else {
                  if (modelParts.length) {
                    history.push({ role: "model", parts: modelParts });
                  }
                  break;
                }
              }
              return;
            }

            // 3. Neither Local Host nor API Key is available
            throw new Error(
              "Нет ключа Gemini API. Настройки → AI Провайдеры: вставьте ключ и нажмите «Применить ключ». Antigravity IDE для этого не нужен.",
            );
          },
          async wait() {
            return {
              status: cancelled ? "cancelled" : "completed",
              usage: lastUsage,
            };
          },
          async cancel() {
            cancelled = true;
          },
        };
      },
      async close() {
        /* no-op */
      },
      async getUsage() {
        return lastUsage;
      },
    };
  }
}

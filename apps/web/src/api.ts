import type {
  Approval,
  ApprovalRule,
  Artifact,
  AuditEntry,
  Bot,
  BotActivity,
  ChatMessage,
  ComposerDirectory,
  ComputerInput,
  ComputerInputResult,
  ComputerStatus,
  Conversation,
  ReplyStyle,
  CursorStatus,
  Group,
  McpServer,
  Memory,
  ModelInfo,
  ProviderInfo,
  PublicSettings,
  Routine,
  SessionInfo,
  Skill,
  Task,
  UsageSnapshot,
} from "./types";

export class AuthError extends Error {
  setupRequired = false;
  constructor(message: string, setupRequired = false) {
    super(message);
    this.setupRequired = setupRequired;
  }
}

function headers(json = true): HeadersInit {
  const h: Record<string, string> = {};
  if (json) h["Content-Type"] = "application/json";
  return h;
}

async function json<T>(input: Response | Promise<Response>): Promise<T> {
  const res = await input;
  const data = (await res.json()) as T & { error?: string; setupRequired?: boolean };
  if (res.status === 401) {
    window.dispatchEvent(new Event("pait-auth"));
    throw new AuthError(data.error || "Нужен вход", data.setupRequired === true);
  }
  if (!res.ok) throw new Error(data.error || res.statusText);
  return data;
}

function req(url: string, init?: RequestInit) {
  return fetch(url, { credentials: "include", ...init });
}

export const api = {
  session: () => json<SessionInfo>(req("/api/session")),
  setup: (password: string, name?: string) =>
    json<{ ok: boolean; user: { id: string; name: string } }>(
      req("/api/session/setup", {
        method: "POST",
        headers: headers(),
        body: JSON.stringify({ password, name }),
      }),
    ),
  loginPait: (password: string, name?: string) =>
    json<{ ok: boolean; user: { id: string; name: string } }>(
      req("/api/session/login", {
        method: "POST",
        headers: headers(),
        body: JSON.stringify({ password, name }),
      }),
    ),
  logout: () => json<{ ok: boolean }>(req("/api/session/logout", { method: "POST" })),
  settings: () => json<PublicSettings>(req("/api/settings")),
  saveSettings: (
    body: Partial<PublicSettings> & {
      apiKey?: string;
      activeProvider?: string;
      antigravityApiKey?: string;
      antigravityEndpoint?: string;
      cloudcodeApiKey?: string;
      cloudcodeEndpoint?: string;
      zcodeApiKey?: string;
      zcodeEndpoint?: string;
      telegramBotToken?: string;
      approvalPreset?: PublicSettings["approvalPreset"];
    },
  ) =>
    json<PublicSettings>(
      req("/api/settings", {
        method: "PUT",
        headers: headers(),
        body: JSON.stringify(body),
      }),
    ),
  cursorStatus: (provider?: string) =>
    json<CursorStatus>(req("/api/auth/status" + (provider ? `?provider=${encodeURIComponent(provider)}` : ""))),
  providers: (fresh = false) =>
    json<{ providers: ProviderInfo[]; activeProvider: string }>(
      req("/api/providers" + (fresh ? "?fresh=1" : "")),
    ),
  login: () =>
    json<{ ok: boolean; settings: PublicSettings; cursor?: CursorStatus }>(
      req("/api/auth/login", { method: "POST" }),
    ),
  models: (provider?: string) =>
    json<{ models: ModelInfo[] }>(
      req("/api/models" + (provider ? `?provider=${encodeURIComponent(provider)}` : "")),
    ),
  bots: () => json<{ bots: Bot[] }>(req("/api/bots")),
  createBot: (body: Partial<Bot> & { name: string; title: string; role: Bot["role"] }) =>
    json<{ bot: Bot }>(
      req("/api/bots", { method: "POST", headers: headers(), body: JSON.stringify(body) }),
    ),
  updateBot: (id: string, body: Partial<Bot>) =>
    json<{ bot: Bot }>(
      req(`/api/bots/${id}`, { method: "PATCH", headers: headers(), body: JSON.stringify(body) }),
    ),
  deleteBot: (id: string) => json<{ ok: boolean }>(req(`/api/bots/${id}`, { method: "DELETE" })),
  stopBot: (id: string) => json<{ ok: boolean }>(req(`/api/bots/${id}/stop`, { method: "POST" })),
  messages: (botId: string, conversationId?: string) =>
    json<{ messages: ChatMessage[] }>(
      req(`/api/bots/${botId}/messages${conversationId ? `?conversationId=${encodeURIComponent(conversationId)}` : ""}`),
    ),
  conversations: (kind: "bot" | "group", id: string) =>
    json<{ open: Conversation; archived: Conversation[] }>(
      req(kind === "bot" ? `/api/bots/${id}/conversations` : `/api/groups/${id}/conversations`),
    ),
  newChat: (kind: "bot" | "group", id: string) =>
    json<{ conversation: Conversation }>(
      req(kind === "bot" ? `/api/bots/${id}/conversations` : `/api/groups/${id}/conversations`, {
        method: "POST",
      }),
    ),
  openChat: (kind: "bot" | "group", id: string, conversationId: string) =>
    json<{ conversation: Conversation }>(
      req(
        kind === "bot"
          ? `/api/bots/${id}/conversations/${conversationId}/open`
          : `/api/groups/${id}/conversations/${conversationId}/open`,
        { method: "POST" },
      ),
    ),
  patchChat: (
    kind: "bot" | "group",
    id: string,
    conversationId: string,
    body: { replyStyle?: ReplyStyle; title?: string },
  ) =>
    json<{ conversation: Conversation }>(
      req(
        kind === "bot"
          ? `/api/bots/${id}/conversations/${conversationId}`
          : `/api/groups/${id}/conversations/${conversationId}`,
        { method: "PATCH", headers: headers(), body: JSON.stringify(body) },
      ),
    ),
  send: (
    botId: string,
    text: string,
    opts?: { mentions?: string[]; parentId?: string; skillId?: string },
  ) =>
    json<{ ok: boolean }>(
      req(`/api/bots/${botId}/messages`, {
        method: "POST",
        headers: headers(),
        body: JSON.stringify({ text, ...opts }),
      }),
    ),
  groups: () => json<{ groups: Group[] }>(req("/api/groups")),
  createGroup: (body: { name: string; memberIds: string[] }) =>
    json<{ group: Group }>(
      req("/api/groups", { method: "POST", headers: headers(), body: JSON.stringify(body) }),
    ),
  updateGroup: (id: string, body: { name?: string; memberIds?: string[] }) =>
    json<{ group: Group }>(
      req(`/api/groups/${id}`, { method: "PATCH", headers: headers(), body: JSON.stringify(body) }),
    ),
  deleteGroup: (id: string) => json<{ ok: boolean }>(req(`/api/groups/${id}`, { method: "DELETE" })),
  groupMessages: (groupId: string, conversationId?: string) =>
    json<{ messages: ChatMessage[] }>(
      req(
        `/api/groups/${groupId}/messages${conversationId ? `?conversationId=${encodeURIComponent(conversationId)}` : ""}`,
      ),
    ),
  sendGroup: (
    groupId: string,
    text: string,
    opts?: { mentions?: string[]; parentId?: string; skillId?: string },
  ) =>
    json<{ ok: boolean }>(
      req(`/api/groups/${groupId}/messages`, {
        method: "POST",
        headers: headers(),
        body: JSON.stringify({ text, ...opts }),
      }),
    ),
  routines: (ownerKind: string, ownerId: string) =>
    json<{ routines: Routine[] }>(req(`/api/routines?ownerKind=${ownerKind}&ownerId=${ownerId}`)),
  createRoutine: (body: {
    ownerKind: "bot" | "group";
    ownerId: string;
    name: string;
    instructions: string;
    intervalMinutes: number;
    triggerKind?: "interval" | "event";
    eventType?: "mail" | "mcp";
  }) =>
    json<{ routine: Routine }>(
      req("/api/routines", { method: "POST", headers: headers(), body: JSON.stringify(body) }),
    ),
  updateRoutine: (
    id: string,
    body: Partial<Pick<Routine, "name" | "instructions" | "intervalMinutes" | "enabled">>,
  ) =>
    json<{ routine: Routine }>(
      req(`/api/routines/${id}`, { method: "PATCH", headers: headers(), body: JSON.stringify(body) }),
    ),
  deleteRoutine: (id: string) => json<{ ok: boolean }>(req(`/api/routines/${id}`, { method: "DELETE" })),
  runRoutine: (id: string) => json<{ routine: Routine }>(req(`/api/routines/${id}/run`, { method: "POST" })),
  catchup: () => json<{ ok: boolean; count: number }>(req("/api/routines/catchup", { method: "POST" })),
  wake: (type: "mail" | "mcp") =>
    json<{ ok: boolean; count: number }>(req(`/api/triggers/${type}`, { method: "POST" })),
  approvals: () => json<{ pending: Approval[]; recent: Approval[] }>(req("/api/approvals")),
  demoApproval: (botId?: string) =>
    json<{ ok: boolean }>(
      req("/api/approvals/demo", { method: "POST", headers: headers(), body: JSON.stringify({ botId }) }),
    ),
  decide: (id: string, decision: "allow_once" | "deny" | "always_allow") =>
    json<{ approval: Approval }>(
      req(`/api/approvals/${id}`, {
        method: "POST",
        headers: headers(),
        body: JSON.stringify({ decision }),
      }),
    ),
  computerStatus: (botId?: string) =>
    json<ComputerStatus>(req(`/api/computer/status${botId ? `?botId=${botId}` : ""}`)),
  computerSessions: () =>
    json<{ sessions: Record<string, ComputerStatus>; running: string[] }>(
      req("/api/computer/status?all=1"),
    ),
  openComputer: (botId: string, headed?: boolean) =>
    json<ComputerStatus>(
      req("/api/computer/open", {
        method: "POST",
        headers: headers(),
        body: JSON.stringify({ botId, headed }),
      }),
    ),
  computerInput: (body: ComputerInput) =>
    json<ComputerInputResult>(
      req("/api/computer/input", { method: "POST", headers: headers(), body: JSON.stringify(body) }),
    ),
  takeover: (botId: string, reason: string) =>
    json<{ ok: boolean; status?: ComputerStatus }>(
      req("/api/computer/takeover", {
        method: "POST",
        headers: headers(),
        body: JSON.stringify({ botId, reason }),
      }),
    ),
  resume: (botId?: string) =>
    json<{ ok: boolean; status?: ComputerStatus }>(
      req("/api/computer/resume", {
        method: "POST",
        headers: headers(),
        body: JSON.stringify({ botId }),
      }),
    ),
  composer: () => json<ComposerDirectory>(req("/api/composer")),
  mcp: () => json<{ servers: McpServer[]; hint: string }>(req("/api/mcp")),
  setMcpEnabled: (name: string, enabled: boolean) =>
    json<{ server: McpServer }>(
      req(`/api/mcp/${encodeURIComponent(name)}`, {
        method: "PUT",
        headers: headers(),
        body: JSON.stringify({ enabled }),
      }),
    ),
  addMcp: (body: { name: string; command?: string; args?: string; url?: string }) =>
    json<{ server: McpServer }>(
      req("/api/mcp", { method: "POST", headers: headers(), body: JSON.stringify(body) }),
    ),
  deleteMcp: (name: string) =>
    json<{ ok: boolean }>(req(`/api/mcp/${encodeURIComponent(name)}`, { method: "DELETE" })),
  skills: () => json<{ skills: Skill[] }>(req("/api/skills")),
  createSkill: (body: { name: string; body: string; requiresApproval?: boolean }) =>
    json<{ skill: Skill }>(
      req("/api/skills", { method: "POST", headers: headers(), body: JSON.stringify(body) }),
    ),
  skillFromChat: (body: { botId?: string; groupId?: string; name?: string }) =>
    json<{ skill: Skill }>(
      req("/api/skills/from-chat", { method: "POST", headers: headers(), body: JSON.stringify(body) }),
    ),
  deleteSkill: (id: string) => json<{ ok: boolean }>(req(`/api/skills/${id}`, { method: "DELETE" })),
  botSkills: (botId: string) => json<{ skillIds: string[] | null }>(req(`/api/bots/${botId}/skills`)),
  setBotSkills: (botId: string, skillIds: string[] | null) =>
    json<{ skillIds: string[] | null }>(
      req(`/api/bots/${botId}/skills`, {
        method: "PUT",
        headers: headers(),
        body: JSON.stringify({ skillIds }),
      }),
    ),
  runSkill: (id: string, body: { botId?: string; groupId?: string }) =>
    json<{ ok: boolean }>(
      req(`/api/skills/${id}/run`, { method: "POST", headers: headers(), body: JSON.stringify(body) }),
    ),
  memories: (botId: string) => json<{ memories: Memory[] }>(req(`/api/bots/${botId}/memories`)),
  addMemory: (botId: string, body: { kind: Memory["kind"]; content: string }) =>
    json<{ memory: Memory }>(
      req(`/api/bots/${botId}/memories`, {
        method: "POST",
        headers: headers(),
        body: JSON.stringify(body),
      }),
    ),
  deleteMemory: (id: string) => json<{ ok: boolean }>(req(`/api/memories/${id}`, { method: "DELETE" })),
  react: (messageId: string, emoji: string) =>
    json<{ reactions: string[] }>(
      req(`/api/messages/${messageId}/reactions`, {
        method: "POST",
        headers: headers(),
        body: JSON.stringify({ emoji }),
      }),
    ),
  rules: () => json<{ rules: ApprovalRule[] }>(req("/api/rules")),
  addRule: (body: { action: string; host?: string; kind: ApprovalRule["kind"] }) =>
    json<{ rule: ApprovalRule }>(
      req("/api/rules", { method: "POST", headers: headers(), body: JSON.stringify(body) }),
    ),
  deleteRule: (id: string) => json<{ ok: boolean }>(req(`/api/rules/${id}`, { method: "DELETE" })),
  activity: () => json<{ activity: BotActivity[] }>(req("/api/activity")),
  usage: (range?: UsageSnapshot["range"]) =>
    json<UsageSnapshot>(req(`/api/usage${range ? `?range=${range}` : ""}`)),
  audit: () => json<{ entries: AuditEntry[] }>(req("/api/audit")),
  tasks: (q: { botId?: string; groupId?: string }) => {
    const p = new URLSearchParams();
    if (q.botId) p.set("botId", q.botId);
    if (q.groupId) p.set("groupId", q.groupId);
    return json<{ tasks: Task[] }>(req(`/api/tasks?${p}`));
  },
  createTask: (body: Partial<Task> & { title: string; goal: string; botId?: string; groupId?: string }) =>
    json<{ task: Task }>(
      req("/api/tasks", { method: "POST", headers: headers(), body: JSON.stringify(body) }),
    ),
  updateTask: (id: string, body: Partial<Task>) =>
    json<{ task: Task }>(
      req(`/api/tasks/${id}`, { method: "PATCH", headers: headers(), body: JSON.stringify(body) }),
    ),
  artifacts: (botId?: string) =>
    json<{ artifacts: Artifact[] }>(req(`/api/artifacts${botId ? `?botId=${botId}` : ""}`)),
};

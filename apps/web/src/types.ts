export type BotRole = "coordinator" | "operator" | "researcher" | "coder" | "designer" | "critic" | "general";

export type Bot = {
  id: string;
  name: string;
  title: string;
  description: string;
  modelId: string;
  role: BotRole;
  fast: boolean;
  provider?: string;
  cursorAgentId: string | null;
  ownerId?: string | null;
};

export type ReplyStyle = "brief" | "full";

export type Conversation = {
  id: string;
  botId: string | null;
  groupId: string | null;
  title: string;
  archived: boolean;
  cursorAgentId?: string | null;
  replyStyle?: ReplyStyle;
  createdAt: number;
};

export type Group = {
  id: string;
  name: string;
  memberIds: string[];
  createdAt: number;
};

export type ChatMessage = {
  id: string;
  botId: string;
  groupId: string | null;
  parentId: string | null;
  conversationId?: string | null;
  role: "user" | "assistant" | "system" | "event" | "handoff";
  content: string;
  meta: Record<string, unknown>;
  createdAt: number;
  reactions: string[];
};

export type ApprovalPreset = "trust" | "strict";

export type PublicSettings = {
  hasApiKey: boolean;
  apiKeyPreview: string;
  activeProvider: string;
  hasAntigravityKey: boolean;
  antigravityKeyPreview: string;
  antigravityEndpoint: string;
  hasCloudCodeKey: boolean;
  hasZCodeKey: boolean;
  defaultModel: string;
  cloudRepoUrl: string;
  cloudStartingRef: string;
  autoCreatePR: boolean;
  useCursorMcp: boolean;
  approvalPreset: ApprovalPreset;
  notifyTakeover: boolean;
  listenLan: boolean;
  publicUrl: string;
  headedOnTakeover: boolean;
  watchBrowser: boolean;
  dailyRunLimitUser: number;
  dailyRunLimitBot: number;
  dailyTokenLimitUser: number;
  dailyTokenLimitBot: number;
  hasTelegramToken: boolean;
  telegramAllowFrom: string;
  notifyTelegramApprovals: boolean;
  quietHoursStart: string;
  quietHoursEnd: string;
  setupRequired: boolean;
};

export type CursorStatus = {
  connected: boolean;
  providerId?: string;
  email?: string;
  name?: string;
  keyName?: string;
  error?: string;
  details?: string;
  route?: string;
};

export type ModelInfo = {
  id: string;
  displayName: string;
  provider?: string;
  parameters?: Array<{
    id: string;
    displayName?: string;
    values: Array<{ value: string; displayName?: string }>;
  }>;
};

export type ProviderInfo = {
  id: string;
  name: string;
  description: string;
  defaultModel: string;
  hasFastMode: boolean;
  status?: CursorStatus;
  models: ModelInfo[];
};

export type Approval = {
  id: string;
  botId: string;
  action: string;
  summary: string;
  status: string;
  createdAt: number;
  payload?: Record<string, unknown>;
};

export type ApprovalRule = {
  id: string;
  action: string;
  host?: string;
  kind: "always_allow" | "require";
};

export type Skill = {
  id: string;
  slug: string;
  name: string;
  body: string;
  requiresApproval: boolean;
  createdAt: number;
};

export type Memory = {
  id: string;
  botId: string;
  kind: "fact" | "preference";
  content: string;
  createdAt: number;
};

export type McpServer = {
  name: string;
  command?: string;
  url?: string;
  source: "cursor" | "custom" | string;
  enabled?: boolean;
  kind?: string;
};

export type UsageRange = "hour" | "day" | "week" | "month";

export type UsageSnapshot = {
  user: number;
  limitUser: number;
  limitBot: number;
  tokensUser: number | null;
  tokenLimitUser: number;
  tokenLimitBot: number;
  range: UsageRange;
  hint: string;
  rows: Array<{
    botId: string;
    name: string;
    runs: number;
    tokens: number | null;
    tokensKnown: boolean;
  }>;
  totals: { runs: number; tokens: number | null; tokensKnown: boolean };
};

export type ComposerDirectory = {
  bots: Array<{ id: string; name: string; title: string; role: string }>;
  groups: Array<{ id: string; name: string }>;
  routines: Array<{ id: string; name: string; ownerKind: string; ownerId: string }>;
  skills: Array<{ id: string; slug: string; name: string; requiresApproval: boolean }>;
};

export type ComputerStatus = {
  running: boolean;
  takeover: boolean;
  botId?: string;
  takeoverBotId?: string;
  takeoverReason?: string;
  activeBotId?: string;
  headed?: boolean;
  url?: string;
  title?: string;
  viewport?: { width: number; height: number };
};

export type Routine = {
  id: string;
  ownerKind: "bot" | "group";
  ownerId: string;
  name: string;
  instructions: string;
  intervalMinutes: number;
  enabled: boolean;
  lastRunAt: number | null;
  nextRunAt: number | null;
  triggerKind?: "interval" | "event";
  eventType?: "mail" | "mcp" | null;
  createdAt: number;
};

export type Task = {
  id: string;
  title: string;
  goal: string;
  sources: string;
  requireApproval: boolean;
  deliverable: string;
  status: "open" | "done" | "cancelled";
};

export type Artifact = {
  botId: string;
  relative: string;
  size: number;
  updatedAt: number;
};

export type AuditEntry = {
  id: string;
  at: number;
  source: string;
  botId: string | null;
  action: string;
  tool: string | null;
  host: string | null;
  decision: string | null;
  detail: string | null;
};

export type ActivityStatus =
  | "ready"
  | "thinking"
  | "answering"
  | "mcp"
  | "mail"
  | "calendar"
  | "browser_search"
  | "browser_open"
  | "browser_click"
  | "browser_type"
  | "waiting_you"
  | "waiting_ok"
  | "cloud"
  | "stopped";

export type BotActivity = {
  botId: string;
  status: ActivityStatus;
  detail?: string;
};

export type SessionInfo = {
  setupRequired: boolean;
  authenticated: boolean;
  user: { id: string; name: string } | null;
};

export type ComputerInput = {
  botId: string;
  kind:
    | "click"
    | "dblclick"
    | "down"
    | "move"
    | "up"
    | "type"
    | "key"
    | "scroll"
    | "goto"
    | "copy"
    | "paste";
  nx?: number;
  ny?: number;
  text?: string;
  key?: string;
  dy?: number;
  url?: string;
  button?: "left" | "right" | "middle";
};

export type ComputerInputResult = ComputerStatus & { copiedText?: string };

export type Selection = { kind: "bot" | "group"; id: string };

export type BusEvent =
  | { type: "message"; message: ChatMessage }
  | { type: "delta"; botId: string; groupId?: string; text: string }
  | { type: "approval"; approval: Approval }
  | { type: "computer"; status: ComputerStatus }
  | { type: "run"; run: { id: string; botId: string; status: string; cursorRunId: string | null } }
  | { type: "bots"; bots: Bot[] }
  | { type: "groups"; groups: Group[] }
  | { type: "routines"; ownerKind: string; ownerId: string }
  | { type: "settings"; settings: PublicSettings }
  | { type: "reaction"; messageId: string; reactions: string[] }
  | { type: "skills" }
  | { type: "memories"; botId: string }
  | { type: "rules" }
  | { type: "activity"; activity: BotActivity }
  | { type: "conversations"; botId?: string; groupId?: string }
  | { type: "tasks" }
  | { type: "audit" };

export type BotRole = "coordinator" | "operator" | "researcher" | "coder" | "general";

export type Bot = {
  id: string;
  name: string;
  title: string;
  description: string;
  modelId: string;
  role: BotRole;
  fast: boolean;
  cursorAgentId: string | null;
  ownerId: string | null;
  createdAt: number;
  updatedAt: number;
};

export type ChatMessage = {
  id: string;
  botId: string;
  groupId: string | null;
  parentId: string | null;
  conversationId: string | null;
  role: "user" | "assistant" | "system" | "event" | "handoff";
  content: string;
  meta: Record<string, unknown>;
  createdAt: number;
  reactions: string[];
};

export type RunRecord = {
  id: string;
  botId: string;
  cursorRunId: string | null;
  cursorAgentId: string | null;
  status: string;
  modelId: string;
  createdAt: number;
  finishedAt: number | null;
};

export type AppSettings = {
  apiKey: string;
  defaultModel: string;
  cloudRepoUrl: string;
  cloudStartingRef: string;
  autoCreatePR: boolean;
  useCursorMcp: boolean;
  notifyTakeover: boolean;
  listenLan: boolean;
  publicUrl: string;
  headedOnTakeover: boolean;
  watchBrowser: boolean;
  dailyRunLimitUser: number;
  dailyRunLimitBot: number;
  telegramBotToken: string;
  telegramAllowFrom: string;
  notifyTelegramApprovals: boolean;
  quietHoursStart: string;
  quietHoursEnd: string;
};

export type PublicSettings = {
  hasApiKey: boolean;
  apiKeyPreview: string;
  defaultModel: string;
  cloudRepoUrl: string;
  cloudStartingRef: string;
  autoCreatePR: boolean;
  useCursorMcp: boolean;
  notifyTakeover: boolean;
  listenLan: boolean;
  publicUrl: string;
  headedOnTakeover: boolean;
  watchBrowser: boolean;
  dailyRunLimitUser: number;
  dailyRunLimitBot: number;
  hasTelegramToken: boolean;
  telegramAllowFrom: string;
  notifyTelegramApprovals: boolean;
  quietHoursStart: string;
  quietHoursEnd: string;
  setupRequired: boolean;
};

export type CursorStatus = {
  connected: boolean;
  email?: string;
  name?: string;
  error?: string;
};

export type BotActivity = {
  botId: string;
  status: "thinking" | "clicking" | "waiting" | "ready";
  detail?: string;
};

export type BusEvent =
  | { type: "message"; message: ChatMessage }
  | { type: "delta"; botId: string; groupId?: string; text: string }
  | { type: "approval"; approval: unknown }
  | { type: "computer"; status: unknown }
  | { type: "run"; run: RunRecord }
  | { type: "bots"; bots: Bot[] }
  | { type: "groups"; groups: unknown }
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

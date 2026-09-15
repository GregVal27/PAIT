export type ModelParam = {
  id: string;
  displayName?: string;
  values: Array<{ value: string; displayName?: string }>;
};

export type ModelInfo = {
  id: string;
  displayName: string;
  provider?: string;
  parameters?: ModelParam[];
};

export type TokenCounts = {
  tokens: number;
  inputTokens?: number;
  outputTokens?: number;
};

export type CustomToolDefinition = {
  description: string;
  inputSchema?: {
    type?: string;
    properties?: Record<string, unknown>;
    required?: string[];
  };
  execute: (args: Record<string, unknown>) => Promise<string>;
};

export type CustomTools = Record<string, CustomToolDefinition>;

export type McpServers = Record<string, unknown>;

export type AgentStreamEvent =
  | {
      type: "tool_call";
      name: string;
      args?: unknown;
    }
  | {
      type: "assistant";
      message?: {
        content?: Array<{
          type?: string;
          text?: string;
          name?: string;
        }>;
      };
    }
  | {
      type: "thought";
      text: string;
    };

export type AgentRunResult = {
  status: "completed" | "error" | "cancelled" | string;
  result?: string;
  usage?: TokenCounts;
  git?: unknown;
};

export type AgentRun = {
  id: string;
  stream: () => AsyncIterable<AgentStreamEvent>;
  wait: () => Promise<AgentRunResult>;
  cancel?: () => Promise<void>;
};

export type AgentSession = {
  agentId: string;
  send: (
    prompt: string,
    opts?: {
      model?: { id: string; params?: Array<{ id: string; value: string }> };
      modelId?: string;
      fast?: boolean;
    },
  ) => Promise<AgentRun>;
  close: () => Promise<void>;
  getUsage?: (opts?: { runId?: string }) => Promise<TokenCounts | undefined>;
};

export type ProviderCredentials = {
  apiKey?: string;
  endpoint?: string;
  extra?: Record<string, unknown>;
};

export type ProviderStatus = {
  connected: boolean;
  providerId: string;
  email?: string;
  name?: string;
  keyName?: string;
  error?: string;
  details?: string;
  /** Where tokens are billed: cursor | ide | api | cloudcode | zcode */
  route?: string;
};

export type CreateSessionOpts = {
  apiKey?: string;
  endpoint?: string;
  modelId: string;
  fast?: boolean;
  cwd: string;
  customTools: CustomTools;
  mcpServers?: McpServers;
  tools?: string[];
  disallowedTools?: string[];
  settingSources?: Array<"project" | "user" | "team" | "mdm" | "plugins" | "all">;
};

export interface AgentProvider {
  readonly id: string;
  readonly name: string;
  readonly description: string;
  readonly defaultModel: string;
  readonly hasFastMode?: boolean;

  verify(credentials: ProviderCredentials): Promise<ProviderStatus>;
  listModels(credentials?: ProviderCredentials): Promise<ModelInfo[]>;
  createSession(opts: CreateSessionOpts): Promise<AgentSession>;
  resumeSession?(sessionId: string, opts: CreateSessionOpts): Promise<AgentSession>;
  spawnCloudAgent?(opts: {
    apiKey: string;
    modelId: string;
    fast?: boolean;
    prompt: string;
    repoUrl: string;
    startingRef?: string;
    autoCreatePR?: boolean;
  }): Promise<unknown>;
}

export type ProviderSummary = {
  id: string;
  name: string;
  description: string;
  defaultModel: string;
  hasFastMode: boolean;
  models: ModelInfo[];
  status?: ProviderStatus;
};

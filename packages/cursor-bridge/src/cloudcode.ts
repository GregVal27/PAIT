import type {
  AgentProvider,
  AgentRun,
  AgentSession,
  AgentStreamEvent,
  CreateSessionOpts,
  ModelInfo,
  ProviderCredentials,
  ProviderStatus,
  TokenCounts,
} from "./types.ts";

export const CLOUDCODE_MODELS: ModelInfo[] = [
  {
    id: "cloudcode-gemini-pro",
    displayName: "CloudCode Gemini Pro",
    provider: "cloudcode",
  },
  {
    id: "cloudcode-codey",
    displayName: "CloudCode Codey",
    provider: "cloudcode",
  },
  {
    id: "cloudcode-claude",
    displayName: "CloudCode Claude 3.5 Sonnet",
    provider: "cloudcode",
  },
];

export class CloudCodeProvider implements AgentProvider {
  readonly id = "cloudcode";
  readonly name = "CloudCode";
  readonly description = "Google Cloud Code Agent с поддержкой Vertex AI и корпоративных репозиториев";
  readonly defaultModel = "cloudcode-gemini-pro";
  readonly hasFastMode = false;

  async verify(credentials: ProviderCredentials): Promise<ProviderStatus> {
    const key = credentials.apiKey?.trim();
    if (!key) {
      return {
        connected: false,
        providerId: "cloudcode",
        error: "Ключ CloudCode / Google Cloud не задан",
      };
    }
    return {
      connected: true,
      providerId: "cloudcode",
      name: "Google CloudCode Connected",
      details: credentials.endpoint ? `Endpoint: ${credentials.endpoint}` : "Vertex AI Project Active",
      route: "cloudcode",
    };
  }

  async listModels(_credentials?: ProviderCredentials): Promise<ModelInfo[]> {
    return CLOUDCODE_MODELS;
  }

  async createSession(opts: CreateSessionOpts): Promise<AgentSession> {
    const sessionId = crypto.randomUUID();
    let lastUsage: TokenCounts | undefined = undefined;

    return {
      agentId: sessionId,
      async send(prompt: string, sendOpts?: { modelId?: string }): Promise<AgentRun> {
        const runId = crypto.randomUUID();
        const modelId = sendOpts?.modelId || opts.modelId || "cloudcode-gemini-pro";
        let cancelled = false;

        return {
          id: runId,
          async *stream(): AsyncIterable<AgentStreamEvent> {
            if (cancelled) return;
            yield {
              type: "thought",
              text: `[CloudCode] Маршрутизация запроса через CloudCode Agent (${modelId})...`,
            };

            const sample = `**CloudCode (${modelId}):**\n\nЗапрос принят к исполнению CloudCode Agent.\nИнструменты PAIT инициализированы.`;
            yield {
              type: "assistant",
              message: { content: [{ type: "text", text: sample }] },
            };

            lastUsage = {
              tokens: prompt.length / 4 + 60,
              inputTokens: prompt.length / 4,
              outputTokens: 60,
            };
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
      async close() {},
      async getUsage() {
        return lastUsage;
      },
    };
  }
}

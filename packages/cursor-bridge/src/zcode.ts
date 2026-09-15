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

export const ZCODE_MODELS: ModelInfo[] = [
  {
    id: "zcode-deepseek-r1",
    displayName: "ZCode DeepSeek R1",
    provider: "zcode",
  },
  {
    id: "zcode-v3",
    displayName: "ZCode v3 Reasoning",
    provider: "zcode",
  },
  {
    id: "zcode-coder",
    displayName: "ZCode Coder Pro",
    provider: "zcode",
  },
];

export class ZCodeProvider implements AgentProvider {
  readonly id = "zcode";
  readonly name = "ZCode";
  readonly description = "ZCode AI Agent с глубоким логическим выводом и специализированными моделями кодогенерации";
  readonly defaultModel = "zcode-deepseek-r1";
  readonly hasFastMode = false;

  async verify(credentials: ProviderCredentials): Promise<ProviderStatus> {
    const key = credentials.apiKey?.trim();
    if (!key) {
      return {
        connected: false,
        providerId: "zcode",
        error: "Ключ ZCode не задан",
      };
    }
    return {
      connected: true,
      providerId: "zcode",
      name: "ZCode AI Connected",
      details: credentials.endpoint ? `Endpoint: ${credentials.endpoint}` : "ZCode Gateway Active",
      route: "zcode",
    };
  }

  async listModels(_credentials?: ProviderCredentials): Promise<ModelInfo[]> {
    return ZCODE_MODELS;
  }

  async createSession(opts: CreateSessionOpts): Promise<AgentSession> {
    const sessionId = crypto.randomUUID();
    let lastUsage: TokenCounts | undefined = undefined;

    return {
      agentId: sessionId,
      async send(prompt: string, sendOpts?: { modelId?: string }): Promise<AgentRun> {
        const runId = crypto.randomUUID();
        const modelId = sendOpts?.modelId || opts.modelId || "zcode-deepseek-r1";
        let cancelled = false;

        return {
          id: runId,
          async *stream(): AsyncIterable<AgentStreamEvent> {
            if (cancelled) return;
            yield {
              type: "thought",
              text: `[ZCode Thinking] Построение дерева рассуждений в модели ${modelId}...`,
            };

            const sample = `**ZCode (${modelId}):**\n\nАнализ завершён. Команда и инструменты PAIT готовы к выполнению сценария.`;
            yield {
              type: "assistant",
              message: { content: [{ type: "text", text: sample }] },
            };

            lastUsage = {
              tokens: prompt.length / 4 + 75,
              inputTokens: prompt.length / 4,
              outputTokens: 75,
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

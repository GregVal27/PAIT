import type { AgentProvider, ModelInfo, ProviderCredentials } from "./types.ts";
import { CursorProvider } from "./cursor.ts";
import { AntigravityProvider } from "./antigravity.ts";
import { CloudCodeProvider } from "./cloudcode.ts";
import { ZCodeProvider } from "./zcode.ts";

class ProviderRegistry {
  private providers = new Map<string, AgentProvider>();
  private defaultProviderId = "cursor";

  constructor() {
    this.register(new CursorProvider());
    this.register(new AntigravityProvider());
    this.register(new CloudCodeProvider());
    this.register(new ZCodeProvider());
  }

  register(provider: AgentProvider) {
    this.providers.set(provider.id.toLowerCase(), provider);
  }

  get(id?: string): AgentProvider {
    if (!id || id === "default" || id === "auto") {
      return (
        this.providers.get(this.defaultProviderId) ||
        this.providers.get("cursor") ||
        this.providers.get("antigravity")!
      );
    }
    const found = this.providers.get(id.toLowerCase());
    if (!found) {
      return this.providers.get(this.defaultProviderId) || this.providers.get("cursor") || this.providers.get("antigravity")!;
    }
    return found;
  }

  setDefaultProviderId(id: string) {
    if (this.providers.has(id.toLowerCase())) {
      this.defaultProviderId = id.toLowerCase();
    }
  }

  getDefaultProviderId(): string {
    return this.defaultProviderId;
  }

  list(): AgentProvider[] {
    return Array.from(this.providers.values());
  }

  resolveProviderForModel(modelId?: string, preferredProviderId?: string): AgentProvider {
    if (!modelId) {
      return this.get(preferredProviderId);
    }

    const cleanModel = modelId.trim().toLowerCase();

    // 1. Explicit provider prefix, e.g. "antigravity:gemini-3.8-flash" or "cursor:composer-2.5"
    if (cleanModel.startsWith("antigravity:")) return this.get("antigravity");
    if (cleanModel.startsWith("cursor:")) return this.get("cursor");
    if (cleanModel.startsWith("cloudcode:")) return this.get("cloudcode");
    if (cleanModel.startsWith("zcode:")) return this.get("zcode");

    // Google Gemini (AI Studio / Antigravity). Claude and GPT go to Cursor.
    if (cleanModel.startsWith("gemini-") || cleanModel.includes("antigravity")) {
      if (preferredProviderId && preferredProviderId !== "default" && preferredProviderId !== "auto") {
        return this.get(preferredProviderId);
      }
      return this.get("antigravity");
    }

    // 3. Cursor models:
    if (
      cleanModel.startsWith("composer") ||
      cleanModel.startsWith("grok") ||
      cleanModel.startsWith("gpt-") ||
      cleanModel.startsWith("claude-") ||
      cleanModel.startsWith("kimi-") ||
      cleanModel.startsWith("glm-") ||
      cleanModel === "default"
    ) {
      return this.get("cursor");
    }

    // 4. ZCode models:
    if (cleanModel.startsWith("zcode") || cleanModel.includes("deepseek")) {
      return this.get("zcode");
    }

    // 5. CloudCode models:
    if (cleanModel.startsWith("cloudcode") || cleanModel.includes("codey")) {
      return this.get("cloudcode");
    }

    return this.get(preferredProviderId);
  }

  async listAllModels(credentialsMap: Record<string, ProviderCredentials> = {}): Promise<ModelInfo[]> {
    const all: ModelInfo[] = [];
    for (const provider of this.providers.values()) {
      try {
        const creds = credentialsMap[provider.id] || {};
        const models = await provider.listModels(creds);
        all.push(...models);
      } catch {
        // ignore single provider failures
      }
    }
    return all;
  }
}

export const providerRegistry = new ProviderRegistry();

export function getProvider(id?: string): AgentProvider {
  return providerRegistry.get(id);
}

export function resolveProviderForModel(modelId?: string, preferredProviderId?: string): AgentProvider {
  return providerRegistry.resolveProviderForModel(modelId, preferredProviderId);
}

export function listProviders(): AgentProvider[] {
  return providerRegistry.list();
}

export function registerProvider(provider: AgentProvider): void {
  providerRegistry.register(provider);
}

export async function listAllModels(credentialsMap: Record<string, ProviderCredentials> = {}): Promise<ModelInfo[]> {
  return providerRegistry.listAllModels(credentialsMap);
}

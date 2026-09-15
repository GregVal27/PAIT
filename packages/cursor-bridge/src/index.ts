export * from "./types.ts";
export * from "./cursor.ts";
export * from "./antigravity.ts";
export * from "./cloudcode.ts";
export * from "./zcode.ts";
export * from "./registry.ts";

import {
  CursorProvider,
  CURSOR_FALLBACK_MODELS,
  listCursorModels,
  verifyCursor,
  loginWithCursor,
  readStoredApiKey,
  spawnCloudAgent,
  errorMessage,
  isCursorError,
  buildModelSelection,
  tokensFromUsage,
  usageFromAgent,
} from "./cursor.ts";
import { getProvider, listAllModels, providerRegistry } from "./registry.ts";
import type { CreateSessionOpts, ModelInfo, ProviderCredentials } from "./types.ts";

export const FALLBACK_MODELS = CURSOR_FALLBACK_MODELS;

// Backward-compatible alias
export async function listModels(apiKey?: string, providerId?: string): Promise<ModelInfo[]> {
  if (providerId) {
    const provider = getProvider(providerId);
    return provider.listModels({ apiKey });
  }
  const defaultProvider = getProvider();
  return defaultProvider.listModels({ apiKey });
}

export async function createLocalAgent(opts: CreateSessionOpts, providerId?: string) {
  const provider = getProvider(providerId);
  return provider.createSession(opts);
}

export async function resumeLocalAgent(agentId: string, opts: CreateSessionOpts, providerId?: string) {
  const provider = getProvider(providerId);
  if (provider.resumeSession) {
    return provider.resumeSession(agentId, opts);
  }
  return provider.createSession(opts);
}

export {
  verifyCursor,
  loginWithCursor,
  readStoredApiKey,
  spawnCloudAgent,
  errorMessage,
  isCursorError,
  buildModelSelection,
  tokensFromUsage,
  usageFromAgent,
};

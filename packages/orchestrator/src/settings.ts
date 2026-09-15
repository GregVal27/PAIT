import { db } from "./db.ts";
import type { AppSettings, ApprovalPreset, PublicSettings } from "./types.ts";
import { setupRequired } from "./auth.ts";
import { readAntigravityKey, setAntigravitySettingsKey, providerRegistry } from "@pait/cursor-bridge";

function asBool(raw: string | undefined, fallback: boolean): boolean {
  if (raw == null) return fallback;
  return raw === "true";
}

function asInt(raw: string | undefined, fallback: number): number {
  if (raw == null) return fallback;
  const n = Number(raw);
  return Number.isFinite(n) ? n : fallback;
}

function asPreset(raw: string | undefined, fallback: ApprovalPreset): ApprovalPreset {
  return raw === "strict" || raw === "trust" ? raw : fallback;
}

const DEFAULTS: AppSettings = {
  apiKey: "",
  activeProvider: "cursor",
  antigravityApiKey: "",
  antigravityEndpoint: "",
  cloudcodeApiKey: "",
  cloudcodeEndpoint: "",
  zcodeApiKey: "",
  zcodeEndpoint: "",
  defaultModel: "composer-2.5",
  cloudRepoUrl: "",
  cloudStartingRef: "main",
  autoCreatePR: true,
  useCursorMcp: true,
  approvalPreset: "trust",
  notifyTakeover: true,
  listenLan: true,
  publicUrl: "http://127.0.0.1:5173",
  headedOnTakeover: true,
  watchBrowser: true,
  dailyRunLimitUser: 40,
  dailyRunLimitBot: 15,
  dailyTokenLimitUser: 0,
  dailyTokenLimitBot: 0,
  telegramBotToken: "",
  telegramAllowFrom: "",
  notifyTelegramApprovals: true,
  quietHoursStart: "23:00",
  quietHoursEnd: "07:00",
};

function getRaw(key: string): string | undefined {
  const row = db.prepare("SELECT value FROM settings WHERE key = ?").get(key) as
    | { value: string }
    | undefined;
  return row?.value;
}

function setRaw(key: string, value: string): void {
  db.prepare(
    "INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value",
  ).run(key, value);
}

if (getRaw("providerDefaultMigratedToCursor") !== "1") {
  const storedProvider = getRaw("activeProvider");
  if (storedProvider == null || storedProvider === "antigravity") {
    setRaw("activeProvider", "cursor");
  }
  const storedModel = getRaw("defaultModel");
  if (storedModel == null || storedModel === "gemini-3.8-flash") {
    setRaw("defaultModel", "composer-2.5");
  }
  setRaw("providerDefaultMigratedToCursor", "1");
}
if (getRaw("defaultModelMigratedToComposer") !== "1") {
  const storedModel = getRaw("defaultModel") ?? "";
  if (
    !storedModel ||
    storedModel.startsWith("gemini-") ||
    storedModel.includes("antigravity") ||
    storedModel === "gpt-oss-120b-medium" ||
    storedModel === "gemini-pro-agent"
  ) {
    setRaw("defaultModel", "composer-2.5");
  }
  setRaw("defaultModelMigratedToComposer", "1");
}
if (getRaw("geminiModelsMappedTo31") !== "1") {
  db.prepare(
    "UPDATE bots SET model_id = 'gemini-3.1-pro-preview' WHERE model_id IN ('gemini-3.8-pro','gemini-3.8-ultra','gemini-2.5-pro','gemini-pro-agent')",
  ).run();
  db.prepare(
    "UPDATE bots SET model_id = 'gemini-3.8-flash' WHERE model_id IN ('gemini-2.5-flash','gemini-3.8-flash-thinking','gemini-3.8-flash-high')",
  ).run();
  const dm = getRaw("defaultModel") ?? "";
  if (["gemini-3.8-pro", "gemini-3.8-ultra", "gemini-2.5-pro", "gemini-pro-agent"].includes(dm)) {
    setRaw("defaultModel", "gemini-3.1-pro-preview");
  } else if (["gemini-2.5-flash", "gemini-3.8-flash-thinking", "gemini-3.8-flash-high"].includes(dm)) {
    setRaw("defaultModel", "gemini-3.8-flash");
  }
  setRaw("geminiModelsMappedTo31", "1");
}
providerRegistry.setDefaultProviderId(getRaw("activeProvider") ?? DEFAULTS.activeProvider);

export function getSettings(): AppSettings {
  const storedAnti = (getRaw("antigravityApiKey") ?? "").trim();
  setAntigravitySettingsKey(storedAnti);
  const envAntiKey = readAntigravityKey() ?? "";
  return {
    apiKey: getRaw("apiKey") ?? DEFAULTS.apiKey,
    activeProvider: getRaw("activeProvider") ?? DEFAULTS.activeProvider,
    antigravityApiKey: storedAnti || envAntiKey || DEFAULTS.antigravityApiKey,
    antigravityEndpoint: getRaw("antigravityEndpoint") ?? DEFAULTS.antigravityEndpoint,
    cloudcodeApiKey: getRaw("cloudcodeApiKey") ?? DEFAULTS.cloudcodeApiKey,
    cloudcodeEndpoint: getRaw("cloudcodeEndpoint") ?? DEFAULTS.cloudcodeEndpoint,
    zcodeApiKey: getRaw("zcodeApiKey") ?? DEFAULTS.zcodeApiKey,
    zcodeEndpoint: getRaw("zcodeEndpoint") ?? DEFAULTS.zcodeEndpoint,
    defaultModel: getRaw("defaultModel") ?? DEFAULTS.defaultModel,
    cloudRepoUrl: getRaw("cloudRepoUrl") ?? DEFAULTS.cloudRepoUrl,
    cloudStartingRef: getRaw("cloudStartingRef") ?? DEFAULTS.cloudStartingRef,
    autoCreatePR: asBool(getRaw("autoCreatePR"), DEFAULTS.autoCreatePR),
    useCursorMcp: asBool(getRaw("useCursorMcp"), DEFAULTS.useCursorMcp),
    approvalPreset: asPreset(getRaw("approvalPreset"), DEFAULTS.approvalPreset),
    notifyTakeover: asBool(getRaw("notifyTakeover"), DEFAULTS.notifyTakeover),
    listenLan: asBool(getRaw("listenLan"), DEFAULTS.listenLan),
    publicUrl: getRaw("publicUrl") ?? DEFAULTS.publicUrl,
    headedOnTakeover: asBool(getRaw("headedOnTakeover"), DEFAULTS.headedOnTakeover),
    watchBrowser: asBool(getRaw("watchBrowser"), DEFAULTS.watchBrowser),
    dailyRunLimitUser: asInt(getRaw("dailyRunLimitUser"), DEFAULTS.dailyRunLimitUser),
    dailyRunLimitBot: asInt(getRaw("dailyRunLimitBot"), DEFAULTS.dailyRunLimitBot),
    dailyTokenLimitUser: asInt(getRaw("dailyTokenLimitUser"), DEFAULTS.dailyTokenLimitUser),
    dailyTokenLimitBot: asInt(getRaw("dailyTokenLimitBot"), DEFAULTS.dailyTokenLimitBot),
    telegramBotToken: getRaw("telegramBotToken") ?? DEFAULTS.telegramBotToken,
    telegramAllowFrom: getRaw("telegramAllowFrom") ?? DEFAULTS.telegramAllowFrom,
    notifyTelegramApprovals: asBool(getRaw("notifyTelegramApprovals"), DEFAULTS.notifyTelegramApprovals),
    quietHoursStart: getRaw("quietHoursStart") ?? DEFAULTS.quietHoursStart,
    quietHoursEnd: getRaw("quietHoursEnd") ?? DEFAULTS.quietHoursEnd,
  };
}

export function publicSettings(): PublicSettings {
  const s = getSettings();
  const key = s.apiKey;
  const antiKey = s.antigravityApiKey;
  return {
    hasApiKey: Boolean(key),
    apiKeyPreview: key ? `${key.slice(0, 8)}…${key.slice(-4)}` : "",
    activeProvider: s.activeProvider,
    hasAntigravityKey: Boolean(antiKey),
    antigravityKeyPreview: antiKey ? `${antiKey.slice(0, 8)}…${antiKey.slice(-4)}` : "",
    antigravityEndpoint: s.antigravityEndpoint,
    hasCloudCodeKey: Boolean(s.cloudcodeApiKey),
    hasZCodeKey: Boolean(s.zcodeApiKey),
    defaultModel: s.defaultModel,
    cloudRepoUrl: s.cloudRepoUrl,
    cloudStartingRef: s.cloudStartingRef,
    autoCreatePR: s.autoCreatePR,
    useCursorMcp: s.useCursorMcp,
    approvalPreset: s.approvalPreset,
    notifyTakeover: s.notifyTakeover,
    listenLan: s.listenLan,
    publicUrl: s.publicUrl,
    headedOnTakeover: s.headedOnTakeover,
    watchBrowser: s.watchBrowser,
    dailyRunLimitUser: s.dailyRunLimitUser,
    dailyRunLimitBot: s.dailyRunLimitBot,
    dailyTokenLimitUser: s.dailyTokenLimitUser,
    dailyTokenLimitBot: s.dailyTokenLimitBot,
    hasTelegramToken: Boolean(s.telegramBotToken),
    telegramAllowFrom: s.telegramAllowFrom,
    notifyTelegramApprovals: s.notifyTelegramApprovals,
    quietHoursStart: s.quietHoursStart,
    quietHoursEnd: s.quietHoursEnd,
    setupRequired: setupRequired(),
  };
}

export function updateSettings(patch: Partial<AppSettings>): AppSettings {
  const current = getSettings();
  const next: AppSettings = { ...current };
  if (typeof patch.apiKey === "string" && patch.apiKey.trim()) next.apiKey = patch.apiKey.trim();
  if (typeof patch.activeProvider === "string" && patch.activeProvider.trim()) {
    next.activeProvider = patch.activeProvider.trim().toLowerCase();
  }
  if (typeof patch.antigravityApiKey === "string") next.antigravityApiKey = patch.antigravityApiKey.trim();
  if (typeof patch.antigravityEndpoint === "string") next.antigravityEndpoint = patch.antigravityEndpoint.trim();
  if (typeof patch.cloudcodeApiKey === "string") next.cloudcodeApiKey = patch.cloudcodeApiKey.trim();
  if (typeof patch.cloudcodeEndpoint === "string") next.cloudcodeEndpoint = patch.cloudcodeEndpoint.trim();
  if (typeof patch.zcodeApiKey === "string") next.zcodeApiKey = patch.zcodeApiKey.trim();
  if (typeof patch.zcodeEndpoint === "string") next.zcodeEndpoint = patch.zcodeEndpoint.trim();
  if (typeof patch.defaultModel === "string" && patch.defaultModel) next.defaultModel = patch.defaultModel;
  if (typeof patch.cloudRepoUrl === "string") next.cloudRepoUrl = patch.cloudRepoUrl;
  if (typeof patch.cloudStartingRef === "string" && patch.cloudStartingRef) {
    next.cloudStartingRef = patch.cloudStartingRef;
  }
  if (typeof patch.autoCreatePR === "boolean") next.autoCreatePR = patch.autoCreatePR;
  if (typeof patch.useCursorMcp === "boolean") next.useCursorMcp = patch.useCursorMcp;
  if (patch.approvalPreset === "trust" || patch.approvalPreset === "strict") {
    next.approvalPreset = patch.approvalPreset;
  }
  if (typeof patch.notifyTakeover === "boolean") next.notifyTakeover = patch.notifyTakeover;
  if (typeof patch.listenLan === "boolean") next.listenLan = patch.listenLan;
  if (typeof patch.publicUrl === "string") next.publicUrl = patch.publicUrl.trim();
  if (typeof patch.headedOnTakeover === "boolean") next.headedOnTakeover = patch.headedOnTakeover;
  if (typeof patch.watchBrowser === "boolean") next.watchBrowser = patch.watchBrowser;
  if (typeof patch.dailyRunLimitUser === "number" && Number.isFinite(patch.dailyRunLimitUser)) {
    next.dailyRunLimitUser = Math.max(0, Math.round(patch.dailyRunLimitUser));
  }
  if (typeof patch.dailyRunLimitBot === "number" && Number.isFinite(patch.dailyRunLimitBot)) {
    next.dailyRunLimitBot = Math.max(0, Math.round(patch.dailyRunLimitBot));
  }
  if (typeof patch.dailyTokenLimitUser === "number" && Number.isFinite(patch.dailyTokenLimitUser)) {
    next.dailyTokenLimitUser = Math.max(0, Math.round(patch.dailyTokenLimitUser));
  }
  if (typeof patch.dailyTokenLimitBot === "number" && Number.isFinite(patch.dailyTokenLimitBot)) {
    next.dailyTokenLimitBot = Math.max(0, Math.round(patch.dailyTokenLimitBot));
  }
  if (typeof patch.telegramBotToken === "string") {
    const t = patch.telegramBotToken.trim();
    if (t) next.telegramBotToken = t;
  }
  if (typeof patch.telegramAllowFrom === "string") next.telegramAllowFrom = patch.telegramAllowFrom.trim();
  if (typeof patch.notifyTelegramApprovals === "boolean") next.notifyTelegramApprovals = patch.notifyTelegramApprovals;
  if (typeof patch.quietHoursStart === "string") next.quietHoursStart = patch.quietHoursStart.trim();
  if (typeof patch.quietHoursEnd === "string") next.quietHoursEnd = patch.quietHoursEnd.trim();
  setRaw("apiKey", next.apiKey);
  setRaw("activeProvider", next.activeProvider);
  setRaw("antigravityApiKey", next.antigravityApiKey);
  setRaw("antigravityEndpoint", next.antigravityEndpoint);
  setRaw("cloudcodeApiKey", next.cloudcodeApiKey);
  setRaw("cloudcodeEndpoint", next.cloudcodeEndpoint);
  setRaw("zcodeApiKey", next.zcodeApiKey);
  setRaw("zcodeEndpoint", next.zcodeEndpoint);
  setRaw("defaultModel", next.defaultModel);
  setRaw("cloudRepoUrl", next.cloudRepoUrl);
  setRaw("cloudStartingRef", next.cloudStartingRef);
  setRaw("autoCreatePR", String(next.autoCreatePR));
  setRaw("useCursorMcp", String(next.useCursorMcp));
  setRaw("approvalPreset", next.approvalPreset);
  setRaw("notifyTakeover", String(next.notifyTakeover));
  setRaw("listenLan", String(next.listenLan));
  setRaw("publicUrl", next.publicUrl);
  setRaw("headedOnTakeover", String(next.headedOnTakeover));
  setRaw("watchBrowser", String(next.watchBrowser));
  setRaw("dailyRunLimitUser", String(next.dailyRunLimitUser));
  setRaw("dailyRunLimitBot", String(next.dailyRunLimitBot));
  setRaw("dailyTokenLimitUser", String(next.dailyTokenLimitUser));
  setRaw("dailyTokenLimitBot", String(next.dailyTokenLimitBot));
  setRaw("telegramBotToken", next.telegramBotToken);
  setRaw("telegramAllowFrom", next.telegramAllowFrom);
  setRaw("notifyTelegramApprovals", String(next.notifyTelegramApprovals));
  setRaw("quietHoursStart", next.quietHoursStart);
  setRaw("quietHoursEnd", next.quietHoursEnd);
  setAntigravitySettingsKey(next.antigravityApiKey);
  providerRegistry.setDefaultProviderId(next.activeProvider);
  return next;
}

export function setApiKey(apiKey: string): void {
  setRaw("apiKey", apiKey);
}

export function strictApprovals(): boolean {
  return getSettings().approvalPreset === "strict";
}

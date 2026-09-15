import express from "express";
import cors from "cors";
import { readFileSync, existsSync } from "node:fs";
import { seedBotsIfEmpty, listBots, getBot, createBot, updateBot, deleteBot, botVisible } from "./bots.ts";
import { listBotMessages, listGroupMessages, toggleReaction, lastTranscript } from "./messages.ts";
import { listRuns } from "./runs.ts";
import { getSettings, publicSettings, updateSettings } from "./settings.ts";
import {
  listModels,
  loginWithCursor,
  errorMessage,
  readStoredApiKey,
  verifyCursor,
  listProviders,
  getProvider,
  listAllModels,
  invalidateAntigravityLsCache,
} from "@pait/cursor-bridge";
import { bus } from "./bus.ts";
import { approvals, computer, listStoredApprovals } from "./context.ts";
import { handleUserMessage, handleGroupMessage, disposeSessions, stopBot, dropBotSession } from "./runner.ts";
import {
  listGroups,
  getGroup,
  createGroup,
  updateGroup,
  deleteGroup,
  pruneGroupsForBot,
} from "./groups.ts";
import {
  listRoutines,
  getRoutine,
  createRoutine,
  updateRoutine,
  deleteRoutine,
} from "./routines.ts";
import { startScheduler, runRoutineNow, runCatchup, wakeEvent } from "./scheduler.ts";
import { ensureDataDirs } from "./paths.ts";
import {
  seedSkillsIfEmpty,
  listSkills,
  getSkill,
  createSkill,
  updateSkill,
  deleteSkill,
  listBotSkillIds,
  setBotSkills,
  formatSkillBody,
  createSkillFromTranscript,
} from "./skills.ts";
import { listMemories, addMemory, deleteMemory } from "./memories.ts";
import { composerDirectory, type MessageOpts } from "./mentions.ts";
import { listMcpServers, setMcpEnabled, addCustomMcp, deleteCustomMcp, MCP_HINT } from "./mcp.ts";
import { notifyTakeover } from "./notify.ts";
import {
  authMiddleware,
  setupRequired,
  createUser,
  createSession,
  verifyLogin,
  claimOrphanBots,
  setSessionCookie,
  clearSessionCookie,
  revokeSession,
  readToken,
  type AuthedRequest,
} from "./auth.ts";
import { listActivity, setActivity, hasActiveRun } from "./activity.ts";
import { listAudit, writeAudit } from "./audit.ts";
import { usageToday, usageTable, type UsageRange } from "./budget.ts";
import {
  activateConversation,
  conversationBundle,
  getConversation,
  startNewChat,
  backfillConversations,
  updateConversation,
} from "./conversations.ts";
import { listTasks, createTask, updateTask } from "./tasks.ts";
import { listArtifacts, artifactAbs } from "./artifacts.ts";
import { startTelegram, stopTelegram } from "./telegram.ts";
import type { BotRole, BusEvent } from "./types.ts";
import type { RuleKind } from "@pait/approvals";

ensureDataDirs();
seedBotsIfEmpty();
seedSkillsIfEmpty();
backfillConversations();
startScheduler();

const stored = readStoredApiKey();
if (stored && !getSettings().apiKey) {
  updateSettings({ apiKey: stored });
}
void listModels(getSettings().apiKey);

const app = express();
app.use(cors({ origin: true, credentials: true }));
app.use(express.json({ limit: "2mb" }));
app.use(authMiddleware);

const PORT = Number(process.env.PAIT_PORT || 8787);
const BIND = process.env.PAIT_BIND || (getSettings().listenLan ? "0.0.0.0" : "127.0.0.1");
const UI_URL = process.env.PAIT_UI_URL || getSettings().publicUrl || "http://127.0.0.1:5173";

app.get("/", (req, res) => {
  if (!req.accepts("html")) {
    res.json({ ok: true, name: "PAIT", api: `http://127.0.0.1:${PORT}`, ui: UI_URL, health: "/api/health" });
    return;
  }
  res.type("html").send(`<!doctype html>
<html lang="ru">
<head>
  <meta charset="utf-8" />
  <title>PAIT API</title>
  <style>
    body { font: 16px/1.45 Segoe UI, system-ui, sans-serif; background: #0c0f14; color: #e7ebf2; margin: 48px; }
    a { color: #3cb8a4; }
    p { max-width: 36em; }
  </style>
</head>
<body>
  <p>Это API PAIT на порту ${PORT}, не интерфейс. Дашборд:</p>
  <p><a href="${UI_URL}">${UI_URL}</a></p>
</body>
</html>`);
});

app.get("/api/health", (_req, res) => {
  res.json({ ok: true, name: "PAIT" });
});

app.get("/api/session", (req: AuthedRequest, res) => {
  res.json({
    setupRequired: setupRequired(),
    authenticated: Boolean(req.user),
    user: req.user ? { id: req.user.id, name: req.user.name } : null,
  });
});

app.post("/api/session/setup", (req, res) => {
  if (!setupRequired()) {
    res.status(400).json({ error: "Пароль уже задан" });
    return;
  }
  const body = (req.body ?? {}) as { password?: string; name?: string };
  try {
    const user = createUser(body.name || "operator", String(body.password ?? ""));
    claimOrphanBots(user.id);
    const token = createSession(user.id);
    setSessionCookie(res, token);
    writeAudit({ action: "setup", userId: user.id, source: "dashboard" });
    res.json({ ok: true, user: { id: user.id, name: user.name }, token });
  } catch (err) {
    res.status(400).json({ error: errorMessage(err) });
  }
});

app.post("/api/session/login", (req, res) => {
  const body = (req.body ?? {}) as { password?: string; name?: string };
  const user = verifyLogin(String(body.password ?? ""), body.name);
  if (!user) {
    res.status(401).json({ error: "Неверный пароль" });
    return;
  }
  const token = createSession(user.id);
  setSessionCookie(res, token);
  writeAudit({ action: "login", userId: user.id, source: "dashboard" });
  res.json({ ok: true, user: { id: user.id, name: user.name }, token });
});

app.post("/api/session/logout", (req, res) => {
  const token = readToken(req);
  if (token) revokeSession(token);
  clearSessionCookie(res);
  res.json({ ok: true });
});

app.get("/api/activity", (_req, res) => {
  res.json({ activity: listActivity() });
});

app.get("/api/usage", (req: AuthedRequest, res) => {
  const raw = typeof req.query.range === "string" ? req.query.range : "day";
  const range: UsageRange =
    raw === "hour" || raw === "week" || raw === "month" || raw === "day" ? raw : "day";
  res.json({
    ...usageToday(req.user?.id),
    ...usageTable(range, req.user?.id),
  });
});

app.get("/api/audit", (req: AuthedRequest, res) => {
  res.json({ entries: listAudit(80, req.user?.id) });
});

app.get("/api/settings", (_req, res) => {
  res.json(publicSettings());
});

app.put("/api/settings", async (req, res) => {
  const body = req.body as {
    apiKey?: string;
    activeProvider?: string;
    antigravityApiKey?: string;
    antigravityEndpoint?: string;
    cloudcodeApiKey?: string;
    cloudcodeEndpoint?: string;
    zcodeApiKey?: string;
    zcodeEndpoint?: string;
    defaultModel?: string;
    cloudRepoUrl?: string;
    cloudStartingRef?: string;
    autoCreatePR?: boolean;
    useCursorMcp?: boolean;
    approvalPreset?: "trust" | "strict";
    notifyTakeover?: boolean;
    listenLan?: boolean;
    publicUrl?: string;
    headedOnTakeover?: boolean;
    watchBrowser?: boolean;
    dailyRunLimitUser?: number;
    dailyRunLimitBot?: number;
    dailyTokenLimitUser?: number;
    dailyTokenLimitBot?: number;
    telegramBotToken?: string;
    telegramAllowFrom?: string;
    notifyTelegramApprovals?: boolean;
    quietHoursStart?: string;
    quietHoursEnd?: string;
  };
  updateSettings({
    apiKey: body.apiKey,
    activeProvider: body.activeProvider,
    antigravityApiKey: body.antigravityApiKey,
    antigravityEndpoint: body.antigravityEndpoint,
    cloudcodeApiKey: body.cloudcodeApiKey,
    cloudcodeEndpoint: body.cloudcodeEndpoint,
    zcodeApiKey: body.zcodeApiKey,
    zcodeEndpoint: body.zcodeEndpoint,
    defaultModel: body.defaultModel,
    cloudRepoUrl: body.cloudRepoUrl,
    cloudStartingRef: body.cloudStartingRef,
    autoCreatePR: body.autoCreatePR,
    useCursorMcp: body.useCursorMcp,
    approvalPreset: body.approvalPreset,
    notifyTakeover: body.notifyTakeover,
    listenLan: body.listenLan,
    publicUrl: body.publicUrl,
    headedOnTakeover: body.headedOnTakeover,
    watchBrowser: body.watchBrowser,
    dailyRunLimitUser: body.dailyRunLimitUser,
    dailyRunLimitBot: body.dailyRunLimitBot,
    dailyTokenLimitUser: body.dailyTokenLimitUser,
    dailyTokenLimitBot: body.dailyTokenLimitBot,
    telegramBotToken: body.telegramBotToken,
    telegramAllowFrom: body.telegramAllowFrom,
    notifyTelegramApprovals: body.notifyTelegramApprovals,
    quietHoursStart: body.quietHoursStart,
    quietHoursEnd: body.quietHoursEnd,
  });
  await disposeSessions();
  const pub = publicSettings();
  bus.emitEvent({ type: "settings", settings: pub });
  res.json(pub);
});

app.get("/api/providers", async (req, res) => {
  if (req.query.fresh === "1" || req.query.fresh === "true") {
    invalidateAntigravityLsCache();
  }
  const settings = getSettings();
  const providers = listProviders();
  const results = await Promise.all(
    providers.map(async (p) => {
      let apiKey = "";
      let endpoint = "";
      if (p.id === "cursor") apiKey = settings.apiKey;
      else if (p.id === "antigravity") {
        apiKey = settings.antigravityApiKey;
        endpoint = settings.antigravityEndpoint;
      } else if (p.id === "cloudcode") {
        apiKey = settings.cloudcodeApiKey;
        endpoint = settings.cloudcodeEndpoint;
      } else if (p.id === "zcode") {
        apiKey = settings.zcodeApiKey;
        endpoint = settings.zcodeEndpoint;
      }
      const status = await p.verify({ apiKey, endpoint }).catch((err) => ({
        connected: false,
        providerId: p.id,
        error: err instanceof Error ? err.message : String(err),
      }));
      const models = await p.listModels({ apiKey, endpoint }).catch(() => []);
      return {
        id: p.id,
        name: p.name,
        description: p.description,
        defaultModel: p.defaultModel,
        hasFastMode: Boolean(p.hasFastMode),
        status,
        models,
      };
    }),
  );
  res.json({ providers: results, activeProvider: settings.activeProvider });
});

app.get("/api/auth/status", async (req, res) => {
  const settings = getSettings();
  const requestedProvider =
    typeof req.query.provider === "string" ? req.query.provider : settings.activeProvider;
  const provider = getProvider(requestedProvider);
  let apiKey = "";
  let endpoint = "";
  if (provider.id === "cursor") apiKey = settings.apiKey;
  else if (provider.id === "antigravity") {
    apiKey = settings.antigravityApiKey;
    endpoint = settings.antigravityEndpoint;
  } else if (provider.id === "cloudcode") {
    apiKey = settings.cloudcodeApiKey;
    endpoint = settings.cloudcodeEndpoint;
  } else if (provider.id === "zcode") {
    apiKey = settings.zcodeApiKey;
    endpoint = settings.zcodeEndpoint;
  }
  const status = await provider.verify({ apiKey, endpoint }).catch((err) => ({
    connected: false,
    providerId: provider.id,
    error: err instanceof Error ? err.message : String(err),
  }));
  res.json(status);
});

app.post("/api/auth/login", async (_req, res) => {
  try {
    const key = (await loginWithCursor()) || readStoredApiKey();
    if (key) updateSettings({ apiKey: key });
    const pub = publicSettings();
    bus.emitEvent({ type: "settings", settings: pub });
    const cursor = await verifyCursor(getSettings().apiKey);
    void listModels(getSettings().apiKey);
    res.json({ ok: true, settings: pub, cursor });
  } catch (err) {
    res.status(400).json({ error: errorMessage(err) });
  }
});

app.get("/api/models", async (req, res) => {
  const settings = getSettings();
  const requestedProvider =
    typeof req.query.provider === "string" ? req.query.provider : undefined;
  if (requestedProvider) {
    const provider = getProvider(requestedProvider);
    let apiKey = settings.apiKey;
    let endpoint = "";
    if (provider.id === "antigravity") {
      apiKey = settings.antigravityApiKey;
      endpoint = settings.antigravityEndpoint;
    }
    const models = await provider.listModels({ apiKey, endpoint });
    res.json({ models });
    return;
  }
  const models = await listAllModels({
    cursor: { apiKey: settings.apiKey },
    antigravity: { apiKey: settings.antigravityApiKey, endpoint: settings.antigravityEndpoint },
    cloudcode: { apiKey: settings.cloudcodeApiKey, endpoint: settings.cloudcodeEndpoint },
    zcode: { apiKey: settings.zcodeApiKey, endpoint: settings.zcodeEndpoint },
  });
  res.json({ models });
});

app.get("/api/bots", (_req, res) => {
  res.json({ bots: listBots() });
});

app.post("/api/bots", (req, res) => {
  const body = req.body as {
    name?: string;
    title?: string;
    description?: string;
    role?: BotRole;
    modelId?: string;
    fast?: boolean;
    provider?: string;
  };
  if (!body.name || !body.title || !body.role) {
    res.status(400).json({ error: "name, title, and role are required" });
    return;
  }
  const bot = createBot({
    name: body.name,
    title: body.title,
    description: body.description ?? "",
    role: body.role,
    modelId: body.modelId,
    fast: body.fast === true,
    provider: body.provider,
  });
  bus.emitEvent({ type: "bots", bots: listBots() });
  res.status(201).json({ bot });
});

app.patch("/api/bots/:id", (req, res) => {
  const body = (req.body ?? {}) as Partial<{
    name: string;
    title: string;
    description: string;
    modelId: string;
    role: BotRole;
    fast: boolean;
    provider: string;
    cursorAgentId: string | null;
  }>;
  const bot = updateBot(req.params.id, {
    name: body.name,
    title: body.title,
    description: body.description,
    modelId: body.modelId,
    role: body.role,
    fast: body.fast,
    provider: body.provider,
    cursorAgentId: body.cursorAgentId,
  });
  if (!bot) {
    res.status(404).json({ error: "not found" });
    return;
  }
  bus.emitEvent({ type: "bots", bots: listBots() });
  res.json({ bot });
});

app.delete("/api/bots/:id", (req, res) => {
  const ok = deleteBot(req.params.id);
  if (!ok) {
    res.status(404).json({ error: "not found" });
    return;
  }
  pruneGroupsForBot(req.params.id);
  bus.emitEvent({ type: "bots", bots: listBots() });
  bus.emitEvent({ type: "groups", groups: listGroups() });
  res.json({ ok: true });
});

app.get("/api/bots/:id/messages", (req, res) => {
  const bot = getBot(req.params.id);
  if (!botVisible(bot)) {
    res.status(404).json({ error: "not found" });
    return;
  }
  const conversationId = typeof req.query.conversationId === "string" ? req.query.conversationId : undefined;
  res.json({ messages: listBotMessages(req.params.id, 200, conversationId) });
});

app.post("/api/bots/:id/stop", async (req, res) => {
  if (!botVisible(getBot(req.params.id))) {
    res.status(404).json({ error: "not found" });
    return;
  }
  const ok = await stopBot(req.params.id);
  res.json({ ok });
});

app.get("/api/bots/:id/conversations", (req, res) => {
  if (!botVisible(getBot(req.params.id))) {
    res.status(404).json({ error: "not found" });
    return;
  }
  res.json(conversationBundle({ botId: req.params.id }));
});

app.post("/api/bots/:id/conversations", async (req, res) => {
  if (!botVisible(getBot(req.params.id))) {
    res.status(404).json({ error: "not found" });
    return;
  }
  const conv = startNewChat({ botId: req.params.id });
  updateBot(req.params.id, { cursorAgentId: null });
  await dropBotSession(req.params.id);
  res.status(201).json({ conversation: conv });
});

app.post("/api/bots/:id/conversations/:convId/open", async (req, res) => {
  if (!botVisible(getBot(req.params.id))) {
    res.status(404).json({ error: "not found" });
    return;
  }
  const existing = getConversation(req.params.convId);
  if (!existing || existing.botId !== req.params.id || existing.groupId) {
    res.status(404).json({ error: "not found" });
    return;
  }
  try {
    const conversation = activateConversation(existing.id);
    updateBot(req.params.id, { cursorAgentId: conversation.cursorAgentId });
    await dropBotSession(req.params.id);
    res.json({ conversation });
  } catch (err) {
    res.status(400).json({ error: errorMessage(err) });
  }
});

app.patch("/api/bots/:id/conversations/:convId", (req, res) => {
  if (!botVisible(getBot(req.params.id))) {
    res.status(404).json({ error: "not found" });
    return;
  }
  const existing = getConversation(req.params.convId);
  if (!existing || existing.botId !== req.params.id || existing.groupId) {
    res.status(404).json({ error: "not found" });
    return;
  }
  const body = (req.body ?? {}) as { replyStyle?: string; title?: string };
  const replyStyle = body.replyStyle === "brief" || body.replyStyle === "full" ? body.replyStyle : undefined;
  const conversation = updateConversation(existing.id, { replyStyle, title: body.title });
  if (!conversation) {
    res.status(404).json({ error: "not found" });
    return;
  }
  res.json({ conversation });
});

app.post("/api/bots/:id/messages", async (req, res) => {
  const body = (req.body ?? {}) as MessageOpts & { text?: string };
  const text = String(body.text ?? "").trim();
  if (!text) {
    res.status(400).json({ error: "text is required" });
    return;
  }
  try {
    await handleUserMessage(req.params.id, text, {
      mentions: body.mentions,
      parentId: body.parentId,
      skillId: body.skillId,
      forceApproval: body.forceApproval,
    });
    res.status(202).json({ ok: true });
  } catch (err) {
    res.status(400).json({ error: errorMessage(err) });
  }
});

app.get("/api/groups", (_req, res) => {
  res.json({ groups: listGroups() });
});

app.post("/api/groups", (req, res) => {
  const body = req.body as { name?: string; memberIds?: string[] };
  try {
    const group = createGroup(body.name ?? "", body.memberIds ?? []);
    bus.emitEvent({ type: "groups", groups: listGroups() });
    res.status(201).json({ group });
  } catch (err) {
    res.status(400).json({ error: errorMessage(err) });
  }
});

app.patch("/api/groups/:id", (req, res) => {
  try {
    const group = updateGroup(req.params.id, req.body ?? {});
    if (!group) {
      res.status(404).json({ error: "not found" });
      return;
    }
    bus.emitEvent({ type: "groups", groups: listGroups() });
    res.json({ group });
  } catch (err) {
    res.status(400).json({ error: errorMessage(err) });
  }
});

app.delete("/api/groups/:id", (req, res) => {
  const ok = deleteGroup(req.params.id);
  if (!ok) {
    res.status(404).json({ error: "not found" });
    return;
  }
  bus.emitEvent({ type: "groups", groups: listGroups() });
  res.json({ ok: true });
});

app.get("/api/groups/:id/messages", (req, res) => {
  if (!getGroup(req.params.id)) {
    res.status(404).json({ error: "not found" });
    return;
  }
  const conversationId = typeof req.query.conversationId === "string" ? req.query.conversationId : undefined;
  res.json({ messages: listGroupMessages(req.params.id, 200, conversationId) });
});

app.get("/api/groups/:id/conversations", (req, res) => {
  if (!getGroup(req.params.id)) {
    res.status(404).json({ error: "not found" });
    return;
  }
  res.json(conversationBundle({ groupId: req.params.id }));
});

app.post("/api/groups/:id/conversations", (req, res) => {
  if (!getGroup(req.params.id)) {
    res.status(404).json({ error: "not found" });
    return;
  }
  res.status(201).json({ conversation: startNewChat({ groupId: req.params.id }) });
});

app.post("/api/groups/:id/conversations/:convId/open", (req, res) => {
  if (!getGroup(req.params.id)) {
    res.status(404).json({ error: "not found" });
    return;
  }
  const existing = getConversation(req.params.convId);
  if (!existing || existing.groupId !== req.params.id) {
    res.status(404).json({ error: "not found" });
    return;
  }
  try {
    res.json({ conversation: activateConversation(existing.id) });
  } catch (err) {
    res.status(400).json({ error: errorMessage(err) });
  }
});

app.patch("/api/groups/:id/conversations/:convId", (req, res) => {
  if (!getGroup(req.params.id)) {
    res.status(404).json({ error: "not found" });
    return;
  }
  const existing = getConversation(req.params.convId);
  if (!existing || existing.groupId !== req.params.id) {
    res.status(404).json({ error: "not found" });
    return;
  }
  const body = (req.body ?? {}) as { replyStyle?: string; title?: string };
  const replyStyle = body.replyStyle === "brief" || body.replyStyle === "full" ? body.replyStyle : undefined;
  const conversation = updateConversation(existing.id, { replyStyle, title: body.title });
  if (!conversation) {
    res.status(404).json({ error: "not found" });
    return;
  }
  res.json({ conversation });
});

app.post("/api/groups/:id/messages", async (req, res) => {
  const body = (req.body ?? {}) as MessageOpts & { text?: string };
  const text = String(body.text ?? "").trim();
  if (!text) {
    res.status(400).json({ error: "text is required" });
    return;
  }
  try {
    await handleGroupMessage(req.params.id, text, {
      mentions: body.mentions,
      parentId: body.parentId,
      skillId: body.skillId,
      forceApproval: body.forceApproval,
    });
    res.status(202).json({ ok: true });
  } catch (err) {
    res.status(400).json({ error: errorMessage(err) });
  }
});

app.get("/api/routines", (req, res) => {
  const ownerKind = typeof req.query.ownerKind === "string" ? req.query.ownerKind : undefined;
  const ownerId = typeof req.query.ownerId === "string" ? req.query.ownerId : undefined;
  res.json({ routines: listRoutines(ownerKind, ownerId) });
});

app.post("/api/routines", (req, res) => {
  const body = req.body as {
    ownerKind?: "bot" | "group";
    ownerId?: string;
    name?: string;
    instructions?: string;
    intervalMinutes?: number;
    triggerKind?: "interval" | "event";
    eventType?: "mail" | "mcp";
  };
  if (!body.ownerKind || !body.ownerId || !body.name || !body.instructions) {
    res.status(400).json({ error: "ownerKind, ownerId, name, instructions required" });
    return;
  }
  if (body.triggerKind !== "event" && !body.intervalMinutes) {
    res.status(400).json({ error: "intervalMinutes required" });
    return;
  }
  if (body.ownerKind === "bot" && !getBot(body.ownerId)) {
    res.status(404).json({ error: "bot not found" });
    return;
  }
  if (body.ownerKind === "group" && !getGroup(body.ownerId)) {
    res.status(404).json({ error: "group not found" });
    return;
  }
  const routine = createRoutine({
    ownerKind: body.ownerKind,
    ownerId: body.ownerId,
    name: body.name,
    instructions: body.instructions,
    intervalMinutes: Number(body.intervalMinutes || 60),
    triggerKind: body.triggerKind,
    eventType: body.eventType,
  });
  bus.emitEvent({ type: "routines", ownerKind: routine.ownerKind, ownerId: routine.ownerId });
  res.status(201).json({ routine });
});

app.patch("/api/routines/:id", (req, res) => {
  const body = req.body as {
    name?: string;
    instructions?: string;
    intervalMinutes?: number;
    enabled?: boolean;
  };
  const routine = updateRoutine(req.params.id, body);
  if (!routine) {
    res.status(404).json({ error: "not found" });
    return;
  }
  bus.emitEvent({ type: "routines", ownerKind: routine.ownerKind, ownerId: routine.ownerId });
  res.json({ routine });
});

app.delete("/api/routines/:id", (req, res) => {
  const current = getRoutine(req.params.id);
  const ok = deleteRoutine(req.params.id);
  if (!ok || !current) {
    res.status(404).json({ error: "not found" });
    return;
  }
  bus.emitEvent({ type: "routines", ownerKind: current.ownerKind, ownerId: current.ownerId });
  res.json({ ok: true });
});

app.post("/api/routines/catchup", async (_req, res) => {
  try {
    const count = await runCatchup();
    res.json({ ok: true, count });
  } catch (err) {
    res.status(400).json({ error: errorMessage(err) });
  }
});

app.post("/api/triggers/:type", async (req, res) => {
  const type = req.params.type === "mcp" ? "mcp" : req.params.type === "mail" ? "mail" : undefined;
  if (!type) {
    res.status(400).json({ error: "type must be mail | mcp" });
    return;
  }
  try {
    const count = await wakeEvent(type);
    res.json({ ok: true, count });
  } catch (err) {
    res.status(400).json({ error: errorMessage(err) });
  }
});

app.post("/api/routines/:id/run", async (req, res) => {
  try {
    const routine = await runRoutineNow(req.params.id);
    res.status(202).json({ routine });
  } catch (err) {
    res.status(400).json({ error: errorMessage(err) });
  }
});

app.get("/api/composer", (_req, res) => {
  res.json(composerDirectory());
});

app.get("/api/mcp", (_req, res) => {
  res.json({
    servers: listMcpServers(),
    hint: MCP_HINT,
  });
});

app.put("/api/mcp/:name", (req, res) => {
  try {
    const enabled = (req.body as { enabled?: boolean }).enabled;
    if (typeof enabled !== "boolean") {
      res.status(400).json({ error: "enabled must be boolean" });
      return;
    }
    const server = setMcpEnabled(req.params.name, enabled);
    res.json({ server });
  } catch (err) {
    res.status(400).json({ error: errorMessage(err) });
  }
});

app.post("/api/mcp", (req, res) => {
  try {
    const body = req.body as { name?: string; command?: string; args?: string | string[]; url?: string };
    const server = addCustomMcp({
      name: body.name ?? "",
      command: body.command,
      args: body.args,
      url: body.url,
    });
    res.status(201).json({ server });
  } catch (err) {
    res.status(400).json({ error: errorMessage(err) });
  }
});

app.delete("/api/mcp/:name", (req, res) => {
  try {
    const ok = deleteCustomMcp(req.params.name);
    if (!ok) {
      res.status(404).json({ error: "not found" });
      return;
    }
    res.json({ ok: true });
  } catch (err) {
    res.status(400).json({ error: errorMessage(err) });
  }
});

app.get("/api/skills", (_req, res) => {
  res.json({ skills: listSkills() });
});

app.post("/api/skills", (req, res) => {
  const body = req.body as { name?: string; body?: string; requiresApproval?: boolean };
  try {
    const skill = createSkill({
      name: body.name ?? "",
      body: body.body ?? "",
      requiresApproval: body.requiresApproval === true,
    });
    res.status(201).json({ skill });
  } catch (err) {
    res.status(400).json({ error: errorMessage(err) });
  }
});

app.patch("/api/skills/:id", (req, res) => {
  const skill = updateSkill(req.params.id, req.body ?? {});
  if (!skill) {
    res.status(404).json({ error: "not found" });
    return;
  }
  res.json({ skill });
});

app.delete("/api/skills/:id", (req, res) => {
  const ok = deleteSkill(req.params.id);
  if (!ok) {
    res.status(404).json({ error: "not found" });
    return;
  }
  res.json({ ok: true });
});

app.get("/api/bots/:id/skills", (req, res) => {
  if (!getBot(req.params.id)) {
    res.status(404).json({ error: "not found" });
    return;
  }
  res.json({ skillIds: listBotSkillIds(req.params.id) });
});

app.put("/api/bots/:id/skills", (req, res) => {
  if (!getBot(req.params.id)) {
    res.status(404).json({ error: "not found" });
    return;
  }
  const skillIds = (req.body as { skillIds?: string[] | null })?.skillIds ?? null;
  res.json({ skillIds: setBotSkills(req.params.id, skillIds) });
});

app.post("/api/skills/:id/run", async (req, res) => {
  const skill = getSkill(req.params.id);
  if (!skill) {
    res.status(404).json({ error: "not found" });
    return;
  }
  const body = (req.body ?? {}) as { botId?: string; groupId?: string };
  const text = `Прогон skill «${skill.name}»:\n${formatSkillBody(skill)}`;
  try {
    if (body.groupId) {
      await handleGroupMessage(body.groupId, text, { skillId: skill.id, forceApproval: true });
    } else if (body.botId) {
      await handleUserMessage(body.botId, text, { skillId: skill.id, forceApproval: true });
    } else {
      res.status(400).json({ error: "botId or groupId required" });
      return;
    }
    res.status(202).json({ ok: true, skill });
  } catch (err) {
    res.status(400).json({ error: errorMessage(err) });
  }
});

app.post("/api/skills/from-chat", (req, res) => {
  const body = (req.body ?? {}) as { botId?: string; groupId?: string; name?: string };
  const botId = body.botId;
  if (!botId && !body.groupId) {
    res.status(400).json({ error: "botId or groupId required" });
    return;
  }
  const transcript = lastTranscript(botId || "", body.groupId).map((m) => ({
    role: m.role,
    content: m.content,
  }));
  if (transcript.length < 2) {
    res.status(400).json({ error: "Нет успешного прогона, чтобы сохранить skill" });
    return;
  }
  try {
    const skill = createSkillFromTranscript({
      name: body.name?.trim() || "Повтор прогона",
      transcript,
      requiresApproval: true,
    });
    res.status(201).json({ skill });
  } catch (err) {
    res.status(400).json({ error: errorMessage(err) });
  }
});

app.get("/api/bots/:id/memories", (req, res) => {
  if (!getBot(req.params.id)) {
    res.status(404).json({ error: "not found" });
    return;
  }
  res.json({ memories: listMemories(req.params.id) });
});

app.post("/api/bots/:id/memories", (req, res) => {
  if (!getBot(req.params.id)) {
    res.status(404).json({ error: "not found" });
    return;
  }
  const body = req.body as { kind?: string; content?: string };
  try {
    const memory = addMemory({
      botId: req.params.id,
      kind: body.kind === "preference" ? "preference" : "fact",
      content: body.content ?? "",
    });
    res.status(201).json({ memory });
  } catch (err) {
    res.status(400).json({ error: errorMessage(err) });
  }
});

app.delete("/api/memories/:id", (req, res) => {
  const memory = deleteMemory(req.params.id);
  if (!memory) {
    res.status(404).json({ error: "not found" });
    return;
  }
  res.json({ ok: true });
});

app.post("/api/messages/:id/reactions", (req, res) => {
  const emoji = String((req.body as { emoji?: string })?.emoji ?? "").trim();
  if (!emoji) {
    res.status(400).json({ error: "emoji is required" });
    return;
  }
  const reactions = toggleReaction(req.params.id, emoji);
  if (!reactions) {
    res.status(404).json({ error: "not found" });
    return;
  }
  res.json({ reactions });
});

app.get("/api/rules", (_req, res) => {
  res.json({ rules: approvals.listRules() });
});

app.post("/api/rules", (req, res) => {
  const body = req.body as { action?: string; host?: string; kind?: RuleKind };
  try {
    const kind = body.kind === "require" ? "require" : "always_allow";
    const rule = approvals.addRule({
      action: body.action ?? "",
      host: body.host,
      kind,
    });
    res.status(201).json({ rule });
  } catch (err) {
    res.status(400).json({ error: errorMessage(err) });
  }
});

app.delete("/api/rules/:id", (req, res) => {
  const ok = approvals.deleteRule(req.params.id);
  if (!ok) {
    res.status(404).json({ error: "not found" });
    return;
  }
  res.json({ ok: true });
});

app.get("/api/approvals", (_req, res) => {
  res.json({
    pending: approvals.listPending(),
    recent: listStoredApprovals(),
  });
});

app.post("/api/approvals/demo", (req, res) => {
  const botId = (req.body as { botId?: string })?.botId || listBots()[0]?.id;
  if (!botId) {
    res.status(400).json({ error: "no bots" });
    return;
  }
  void approvals.request({
    botId,
    action: "browser_click",
    summary: "Demo: publish / send this draft",
    host: "example.com",
    payload: { host: "example.com", target: "Publish" },
  });
  res.json({ ok: true });
});

app.post("/api/approvals/:id", (req, res) => {
  const decision = (req.body as { decision?: string })?.decision;
  if (decision !== "allow_once" && decision !== "deny" && decision !== "always_allow") {
    res.status(400).json({ error: "decision must be allow_once | deny | always_allow" });
    return;
  }
  const updated = approvals.decide(req.params.id, decision);
  if (!updated) {
    res.status(404).json({ error: "not pending" });
    return;
  }
  res.json({ approval: updated });
});

app.get("/api/computer/status", async (req, res) => {
  const botId = typeof req.query.botId === "string" ? req.query.botId : undefined;
  if (req.query.all === "1") {
    const sessions: Record<string, Awaited<ReturnType<typeof computer.liveStatus>>> = {};
    for (const id of computer.runningBotIds()) {
      sessions[id] = await computer.liveStatus(id);
    }
    res.json({ sessions, running: computer.runningBotIds() });
    return;
  }
  res.json(await computer.liveStatus(botId));
});

app.get("/api/computer/screenshot", async (req, res) => {
  const botId = typeof req.query.botId === "string" ? req.query.botId : undefined;
  const qualityRaw = typeof req.query.quality === "string" ? Number(req.query.quality) : 55;
  const quality = Number.isFinite(qualityRaw) ? Math.min(90, Math.max(20, qualityRaw)) : 55;
  const buf = await computer.screenshot(botId, quality);
  if (!buf) {
    res.status(404).json({ error: "no screenshot" });
    return;
  }
  res.setHeader("Content-Type", "image/jpeg");
  res.setHeader("Cache-Control", "no-store");
  res.send(buf);
});

app.post("/api/computer/open", async (req, res) => {
  try {
    const botId = (req.body as { botId?: string })?.botId;
    if (!botId || !getBot(botId)) {
      res.status(400).json({ error: "botId required" });
      return;
    }
    await computer.attach(botId);
    const status = await computer.liveStatus(botId);
    bus.emitEvent({ type: "computer", status });
    res.json(status);
  } catch (err) {
    res.status(500).json({ error: errorMessage(err) });
  }
});

app.post("/api/computer/input", async (req, res) => {
  const body = req.body as {
    botId?: string;
    kind?: string;
    nx?: number;
    ny?: number;
    text?: string;
    key?: string;
    dy?: number;
    url?: string;
    button?: "left" | "right" | "middle";
  };
  const botId = body.botId;
  if (!botId || !getBot(botId)) {
    res.status(400).json({ error: "botId required" });
    return;
  }
  try {
    const button = body.button ?? "left";
    const nx = Number(body.nx ?? 0);
    const ny = Number(body.ny ?? 0);
    switch (body.kind) {
      case "click":
        await computer.clickAt(botId, nx, ny, button);
        break;
      case "dblclick":
        await computer.dblclickAt(botId, nx, ny);
        break;
      case "down":
        await computer.mouseDown(botId, nx, ny, button);
        break;
      case "move":
        await computer.mouseMove(botId, nx, ny);
        break;
      case "up":
        await computer.mouseUp(botId, nx, ny, button);
        break;
      case "type":
        await computer.typeText(botId, String(body.text ?? ""));
        break;
      case "key":
        await computer.press(botId, String(body.key ?? "Enter"));
        break;
      case "scroll":
        await computer.scroll(botId, Number(body.dy ?? 0));
        break;
      case "goto":
        await computer.goto(botId, String(body.url ?? ""));
        break;
      case "copy": {
        const copiedText = await computer.copySelection(botId);
        const status = await computer.liveStatus(botId);
        res.json({ ...status, copiedText });
        return;
      }
      case "paste":
        await computer.pasteText(botId, String(body.text ?? ""));
        break;
      default:
        res.status(400).json({ error: "unknown kind" });
        return;
    }
    const status = await computer.liveStatus(botId);
    if (body.kind === "goto") bus.emitEvent({ type: "computer", status });
    res.json(status);
  } catch (err) {
    res.status(500).json({ error: errorMessage(err) });
  }
});

app.post("/api/computer/takeover", async (req, res) => {
  const botId = (req.body as { botId?: string })?.botId;
  const reason = (req.body as { reason?: string })?.reason || "Пользователь взял управление";
  if (!botId) {
    res.status(400).json({ error: "botId required" });
    return;
  }
  try {
    await computer.attach(botId);
    if (getSettings().headedOnTakeover) await computer.ensureHeaded(botId);
    computer.beginUserControl(botId, reason);
    setActivity(botId, "waiting_you", reason);
    const status = await computer.liveStatus(botId);
    bus.emitEvent({ type: "computer", status });
    const bot = getBot(botId);
    notifyTakeover(bot?.name || "бот", reason);
    res.json({ ok: true, status });
  } catch (err) {
    res.status(500).json({ error: errorMessage(err) });
  }
});

app.post("/api/computer/resume", async (req, res) => {
  const botId = (req.body as { botId?: string })?.botId;
  const ok = computer.resume(botId);
  const status = await computer.liveStatus(botId);
  if (ok && botId) setActivity(botId, hasActiveRun(botId) ? "thinking" : "ready");
  bus.emitEvent({ type: "computer", status });
  res.json({ ok, status });
});

app.get("/api/tasks", (req, res) => {
  const botId = typeof req.query.botId === "string" ? req.query.botId : undefined;
  const groupId = typeof req.query.groupId === "string" ? req.query.groupId : undefined;
  res.json({ tasks: listTasks({ botId, groupId }) });
});

app.post("/api/tasks", (req, res) => {
  try {
    const body = (req.body ?? {}) as {
      botId?: string;
      groupId?: string;
      title?: string;
      goal?: string;
      sources?: string;
      requireApproval?: boolean;
      deliverable?: string;
    };
    const task = createTask({
      botId: body.botId,
      groupId: body.groupId,
      title: body.title ?? "",
      goal: body.goal ?? "",
      sources: body.sources,
      requireApproval: body.requireApproval,
      deliverable: body.deliverable,
    });
    res.status(201).json({ task });
  } catch (err) {
    res.status(400).json({ error: errorMessage(err) });
  }
});

app.patch("/api/tasks/:id", (req, res) => {
  const task = updateTask(req.params.id, req.body ?? {});
  if (!task) {
    res.status(404).json({ error: "not found" });
    return;
  }
  res.json({ task });
});

app.get("/api/artifacts", (req, res) => {
  const botId = typeof req.query.botId === "string" ? req.query.botId : undefined;
  res.json({ artifacts: listArtifacts(botId) });
});

app.get("/api/artifacts/file", (req, res) => {
  const botId = typeof req.query.botId === "string" ? req.query.botId : "";
  const relative = typeof req.query.path === "string" ? req.query.path : "";
  if (!botVisible(getBot(botId))) {
    res.status(404).json({ error: "not found" });
    return;
  }
  const abs = artifactAbs(botId, relative);
  if (!abs || !existsSync(abs)) {
    res.status(404).json({ error: "not found" });
    return;
  }
  res.type("text/plain").send(readFileSync(abs, "utf8").slice(0, 200_000));
});

app.get("/api/runs", (_req, res) => {
  res.json({ runs: listRuns() });
});

app.get("/api/events", (req, res) => {
  res.setHeader("Content-Type", "text/event-stream");
  res.setHeader("Cache-Control", "no-cache");
  res.setHeader("Connection", "keep-alive");
  res.flushHeaders?.();
  const send = (event: BusEvent) => {
    res.write(`data: ${JSON.stringify(event)}\n\n`);
  };
  const unsub = bus.subscribe(send);
  req.on("close", unsub);
});

const server = app.listen(PORT, BIND, () => {
  console.log(`PAIT server http://127.0.0.1:${PORT} bind=${BIND}`);
  if (BIND !== "127.0.0.1") {
    console.log("LAN: откройте UI хоста (Vite :5173) и войдите. Без пароля API молчит.");
  }
  startTelegram();
});

async function shutdown() {
  stopTelegram();
  await disposeSessions();
  await computer.close();
  server.close();
}

process.on("SIGINT", () => {
  void shutdown().finally(() => process.exit(0));
});
process.on("SIGTERM", () => {
  void shutdown().finally(() => process.exit(0));
});

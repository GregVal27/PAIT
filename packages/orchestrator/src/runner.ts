import {
  createLocalAgent,
  resumeLocalAgent,
  errorMessage,
  isCursorError,
  buildModelSelection,
  listModels,
  tokensFromUsage,
  usageFromAgent,
  resolveProviderForModel,
  type McpServers,
} from "@pait/cursor-bridge";
import { getBot, listBots, updateBot } from "./bots.ts";
import { addMessage, getMessage, listThreadContext, formatReactionHints } from "./messages.ts";
import { createRun, patchRun } from "./runs.ts";
import { getSettings } from "./settings.ts";
import { botWorkspace } from "./paths.ts";
import { mkdirSync } from "node:fs";
import { toolsFor, toolPolicy } from "./tools.ts";
import { bus } from "./bus.ts";
import { getGroup } from "./groups.ts";
import { getRoutine } from "./routines.ts";
import { formatMemories } from "./memories.ts";
import { formatSkillBody, formatSkills, getSkill } from "./skills.ts";
import { resolveMentions, type MessageOpts } from "./mentions.ts";
import { runOrigin, type RunOrigin } from "./run-context.ts";
import { formatOpenTasks } from "./tasks.ts";
import { bindConversationAgent, openConversation } from "./conversations.ts";
import { assertBudget, recordRunUsage } from "./budget.ts";
import { enabledMcpServers, mcpFingerprint } from "./mcp.ts";
import { activityFromTool } from "./status.ts";
import {
  attachRun,
  currentGeneration,
  detachRun,
  isCancelled,
  setActivity,
  stopBot as stopActivity,
} from "./activity.ts";
import { writeAudit } from "./audit.ts";
import type { Bot } from "./types.ts";

type AgentHandle = {
  agent: Awaited<ReturnType<typeof createLocalAgent>>;
  providerId: string;
  modelId: string;
  fast: boolean;
  mcpKey: string;
  policyKey: string;
  credKey: string;
};

const sessions = new Map<string, AgentHandle>();
const queues = new Map<string, Promise<string>>();

function enqueue(botId: string, gen: number, fn: () => Promise<string>): Promise<string> {
  const prev = queues.get(botId) ?? Promise.resolve("");
  const next = prev.then(async () => {
    if (isCancelled(botId, gen)) return "остановлен";
    return fn();
  }, fn);
  queues.set(
    botId,
    next.then(
      () => "",
      () => "",
    ),
  );
  return next;
}

function rosterText(): string {
  return listBots()
    .map((b) => `- ${b.name} (${b.title}, role=${b.role}, id=${b.id})`)
    .join("\n");
}

function composePrompt(bot: Bot, text: string, origin?: RunOrigin): string {
  const from = origin?.fromBotId ? getBot(origin.fromBotId) : undefined;
  const group = origin?.groupId ? getGroup(origin.groupId) : undefined;
  const groupMembers = group
    ? group.memberIds
        .map((id) => getBot(id))
        .filter((b): b is Bot => Boolean(b))
        .map((b) => `${b.name} (${b.role})`)
        .join(", ")
    : "";
  const mentionedBots = (origin?.mentions ?? [])
    .map((id) => getBot(id))
    .filter((b): b is Bot => Boolean(b));
  const mentionLine = mentionedBots.length
    ? `The user @mentioned: ${mentionedBots.map((b) => `${b.name} (${b.id})`).join(", ")}. Hand off via message_bot when their role owns the work.`
    : "";
  const everyoneLine = origin?.everyone
    ? "The user addressed @everyone. You are the speaker; involve the other members via message_bot instead of doing their jobs yourself."
    : "";
  const skill = origin?.skillId ? getSkill(origin.skillId) : undefined;
  const thread = origin?.parentId ? listThreadContext(origin.parentId) : [];
  const threadBlock = thread.length
    ? [
        "This is a reply in a thread. Prior messages in the thread:",
        ...thread.map((m) => `- ${m.role}: ${m.content.slice(0, 800)}`),
      ].join("\n")
    : origin?.parentId
      ? (() => {
          const parent = getMessage(origin.parentId!);
          return parent ? `This is a reply to: ${parent.role}: ${parent.content.slice(0, 800)}` : "";
        })()
      : "";
  const conv = origin?.groupId
    ? openConversation({ groupId: origin.groupId })
    : openConversation({ botId: bot.id });
  const replyStyleBlock =
    conv.replyStyle === "brief"
      ? [
          "Reply style for THIS chat: BRIEF.",
          "Default length: 3–8 sentences or at most 8 short bullets.",
          "No long reports, no extra sections, no repeated caveats, no large tables unless the user explicitly asked.",
          "End with at most one next question or next step.",
        ].join(" ")
      : "Reply style for THIS chat: FULL. Structured reports, headings and tables are allowed when they help. Still prefer scannable markdown over a wall of text.";
  return [
    "You are a named teammate in PAIT, a personal AI team running on this user's machine.",
    `Identity: ${bot.name} — ${bot.title} (role: ${bot.role}).`,
    "Standing instructions (always apply):",
    bot.description,
    "",
    formatMemories(bot.id),
    "",
    formatSkills(bot.id),
    "",
    skill ? formatSkillBody(skill) : "",
    origin?.forceApproval
      ? "This is a skill test-run in «спрашивать чаще». Pause on send/publish/submit and RISK clicks."
      : "",
    "",
    formatOpenTasks(bot.id, origin?.groupId),
    "",
    formatReactionHints(bot.id, origin?.groupId),
    "",
    "Team roster (same owner only):",
    rosterText(),
    "",
    group
      ? `This is a shared group chat «${group.name}» with: ${groupMembers}. Your reply is visible to the user in that chat. Hand off via message_bot when another member owns the work.`
      : "",
    everyoneLine,
    mentionLine,
    threadBlock,
    replyStyleBlock,
    "Hard rules:",
    "- Do not ask the user to paste passwords, 2FA codes, or payment details in chat. Call request_takeover.",
    "- Answer in GitHub-flavored markdown: short paragraphs, headings, bullet lists and numbered lists. Never dump a wall of unstructured text.",
    "- Send/publish/delete/purchase/production changes need request_approval, submit_draft, or browser_click with consequential=true.",
    "- Prefer submit_draft before sending mail or messages so the user sees the text.",
    "- Hand work to the specialist who owns it via message_bot. One owner per stage. Never use another owner's bot.",
    "- For public web facts use the webSearch tool. Do not open Google, Bing, or Yandex search in the persistent browser: those pages CAPTCHA automation. Go directly to primary URLs (Wikipedia, Steam store, official docs) or use webSearch.",
    "- Each bot has its own persistent browser window. Use it for logged-in sites (mail, accounts). Do not use isolated web search when a logged-in site is the source of truth.",
    "- If a CAPTCHA or bot-check appears, do not solve it and do not retry that search engine. Switch to webSearch or a direct URL. Call request_takeover only if the user must pass the wall on a logged-in site.",
    "- For coding deliverables, the Coder must call spawn_cloud_agent.",
    "- Prefer Cursor MCP connectors (Gmail, Calendar, Notion, …) when they are available; use the browser only if there is no connector.",
    "- Persist durable facts and preferences with the remember tool; do not treat the raw transcript as memory.",
    from ? `- This message is a handoff from ${from.name}.` : "",
    "",
    "User / teammate message:",
    text,
  ]
    .filter(Boolean)
    .join("\n");
}

async function ensureAgent(bot: Bot) {
  const settings = getSettings();
  const provider = resolveProviderForModel(bot.modelId, bot.provider);
  const providerId = provider.id;

  let apiKey = "";
  let endpoint = "";
  if (providerId === "cursor") {
    apiKey = settings.apiKey;
    if (!apiKey) {
      throw new Error("No Cursor API key. Open Settings and sign in or paste a key.");
    }
  } else if (providerId === "antigravity") {
    apiKey = settings.antigravityApiKey;
    endpoint = settings.antigravityEndpoint;
  } else if (providerId === "cloudcode") {
    apiKey = settings.cloudcodeApiKey;
    endpoint = settings.cloudcodeEndpoint;
  } else if (providerId === "zcode") {
    apiKey = settings.zcodeApiKey;
    endpoint = settings.zcodeEndpoint;
  }

  mkdirSync(botWorkspace(bot.id), { recursive: true });
  const policy = toolPolicy(bot);
  const customTools = toolsFor(bot, (id, text, origin) => runBot(id, text, origin));
  const mcpKey = mcpFingerprint();
  const policyKey = JSON.stringify(policy);
  const credKey = `${providerId}:${apiKey.length}:${apiKey.slice(-4)}:${endpoint}`;
  const localOpts = {
    apiKey,
    endpoint,
    modelId: bot.modelId,
    fast: bot.fast,
    cwd: botWorkspace(bot.id),
    customTools,
    mcpServers: enabledMcpServers() as McpServers,
    ...policy,
  };

  const existing = sessions.get(bot.id);
  if (
    existing &&
    existing.providerId === providerId &&
    existing.modelId === bot.modelId &&
    existing.fast === bot.fast &&
    existing.mcpKey === mcpKey &&
    existing.policyKey === policyKey &&
    existing.credKey === credKey
  ) {
    return existing.agent;
  }
  if (existing) {
    try {
      await existing.agent.close();
    } catch {
      /* ignore */
    }
    sessions.delete(bot.id);
  }

  await listModels(apiKey, providerId);

  if (bot.cursorAgentId) {
    try {
      const agent = await resumeLocalAgent(bot.cursorAgentId, localOpts, providerId);
      sessions.set(bot.id, {
        agent,
        providerId,
        modelId: bot.modelId,
        fast: bot.fast,
        mcpKey,
        policyKey,
        credKey,
      });
      return agent;
    } catch {
      updateBot(bot.id, { cursorAgentId: null });
    }
  }

  const agent = await createLocalAgent(localOpts, providerId);
  sessions.set(bot.id, {
    agent,
    providerId,
    modelId: bot.modelId,
    fast: bot.fast,
    mcpKey,
    policyKey,
    credKey,
  });
  updateBot(bot.id, { cursorAgentId: agent.agentId ?? null });
  return agent;
}

async function streamRun(
  bot: Bot,
  agent: Awaited<ReturnType<typeof createLocalAgent>>,
  prompt: string,
  runId: string,
  origin: RunOrigin | undefined,
  gen: number,
): Promise<string> {
  const groupId = origin?.groupId;
  const parentId = origin?.parentId;
  const settings = getSettings();
  const provider = resolveProviderForModel(bot.modelId, bot.provider);
  const providerId = provider.id;
  const providerName = provider.name;

  const dashboardLink = providerId === "cursor" ? " · https://cursor.com/dashboard" : "";

  const run = await agent.send(prompt, {
    model: buildModelSelection(bot.modelId, bot.fast),
    modelId: bot.modelId,
    fast: bot.fast,
  });
  attachRun(bot.id, async () => {
    try {
      if (typeof run.cancel === "function") await run.cancel();
    } catch {
      /* ignore */
    }
  });
  patchRun(runId, {
    provider: providerId,
    cursorRunId: run.id,
    cursorAgentId: agent.agentId ?? null,
  });
  addMessage({
    botId: bot.id,
    groupId,
    parentId,
    role: "event",
    content: `Прогон ${run.id} · ${providerName} · модель ${bot.modelId}${bot.fast ? " · fast" : ""}${dashboardLink}`,
    meta: { runId: run.id, agentId: agent.agentId, kind: "run", provider: providerId },
  });

  let assistant = "";
  try {
    if (typeof run.stream === "function") {
      for await (const event of run.stream()) {
        if (isCancelled(bot.id, gen)) {
          patchRun(runId, { status: "cancelled", finishedAt: Date.now() });
          addMessage({
            botId: bot.id,
            groupId,
            parentId,
            role: "event",
            content: "Прогон остановлен",
            meta: { runId: run.id, kind: "stop" },
          });
          return "остановлен";
        }
        const ev = event as {
          type?: string;
          name?: string;
          status?: string;
          args?: unknown;
          text?: string;
          message?: { content?: Array<{ type?: string; text?: string; name?: string }> };
        };
        if (ev.type === "thought" && ev.text) {
          setActivity(bot.id, "thinking", ev.text.slice(0, 90));
        }
        if (ev.type === "tool_call" && ev.name) {
          setActivity(bot.id, activityFromTool(ev.name, { args: ev.args }));
        }
        if (ev.type === "assistant" && ev.message?.content) {
          for (const block of ev.message.content) {
            if (block.type === "text" && block.text) {
              assistant += block.text;
              setActivity(bot.id, "answering");
              bus.emitEvent({ type: "delta", botId: bot.id, groupId, text: block.text });
            }
          }
        }
      }
    }
    if (isCancelled(bot.id, gen)) {
      patchRun(runId, { status: "cancelled", finishedAt: Date.now() });
      return "остановлен";
    }
    const result = await run.wait();
    const status = result.status;
    const counted =
      tokensFromUsage(result.usage) ??
      (await usageFromAgent(agent, (result as { id?: string }).id || run.id));
    recordRunUsage({
      botId: bot.id,
      runId,
      cursorRunId: run.id,
      tokens: counted?.tokens,
      inputTokens: counted?.inputTokens,
      outputTokens: counted?.outputTokens,
    });
    if (!assistant && result && "result" in result && result.result) {
      assistant = String(result.result);
    }
    patchRun(runId, { status, finishedAt: Date.now() });
    if (status === "error" || status === "cancelled") {
      const fail = assistant || `Run ${status} (${run.id})`;
      addMessage({
        botId: bot.id,
        groupId,
        parentId,
        role: "event",
        content: fail,
        meta: { runId: run.id },
      });
      return fail;
    }
    const text = assistant.trim() || "(no assistant text)";
    addMessage({
      botId: bot.id,
      groupId,
      parentId,
      role: "assistant",
      content: text,
      meta: { runId: run.id },
    });
    return text;
  } catch (err) {
    if (isCancelled(bot.id, gen)) {
      patchRun(runId, { status: "cancelled", finishedAt: Date.now() });
      return "остановлен";
    }
    patchRun(runId, { status: "error", finishedAt: Date.now() });
    throw err;
  } finally {
    detachRun(bot.id, gen);
  }
}

export function runBot(botId: string, text: string, origin?: RunOrigin): Promise<string> {
  const stack = origin?.stack ?? [];
  if (stack.includes(botId)) {
    return Promise.resolve("Handoff cycle detected. Stop and report to the user.");
  }
  if (stack.length >= 3) {
    return Promise.resolve("Handoff too deep. Return partial results to the user.");
  }
  const gen = currentGeneration(botId);
  return enqueue(botId, gen, async () => {
    if (isCancelled(botId, gen)) return "остановлен";
    const bot = getBot(botId);
    if (!bot) return `Unknown bot ${botId}`;
    assertBudget(bot.id);
    runOrigin.set(botId, origin ?? {});
    setActivity(bot.id, "thinking");
    const settings = getSettings();
    const provider = resolveProviderForModel(bot.modelId, bot.provider);
    const providerId = provider.id;
    const run = createRun(bot.id, bot.modelId, providerId);
    try {
      const agent = await ensureAgent(bot);
      if (origin?.groupId) bindConversationAgent({ groupId: origin.groupId }, agent.agentId ?? null);
      else bindConversationAgent({ botId: bot.id }, agent.agentId ?? null);
      const prompt = composePrompt(bot, text, origin);
      const out = await streamRun(bot, agent, prompt, run.id, origin, gen);
      setActivity(bot.id, "ready");
      return out;
    } catch (err) {
      const msg = errorMessage(err);
      patchRun(run.id, { status: "error", finishedAt: Date.now() });
      addMessage({
        botId: bot.id,
        groupId: origin?.groupId,
        parentId: origin?.parentId,
        role: "event",
        content: msg,
        meta: { retryable: isCursorError(err) ? err.isRetryable : false },
      });
      setActivity(bot.id, "ready");
      return msg;
    } finally {
      runOrigin.delete(botId);
    }
  });
}

function extraPrompt(opts: MessageOpts | undefined, text: string): {
  prompt: string;
  originExtras: Pick<RunOrigin, "skillId" | "mentions" | "everyone" | "parentId" | "forceApproval">;
} {
  const resolved = resolveMentions(text, opts);
  const routineBits = resolved.routineIds
    .map((id) => getRoutine(id))
    .filter((r): r is NonNullable<typeof r> => Boolean(r))
    .map((r) => `Also follow routine «${r.name}»: ${r.instructions}`);
  const groupBits = resolved.groupIds
    .map((id) => getGroup(id))
    .filter((g): g is NonNullable<typeof g> => Boolean(g))
    .map((g) => `The user mentioned group chat «${g.name}».`);
  const prompt = [text, ...groupBits, ...routineBits].filter(Boolean).join("\n");
  const skillId = resolved.skillIds[0] || opts?.skillId;
  const skill = skillId ? getSkill(skillId) : undefined;
  return {
    prompt,
    originExtras: {
      skillId,
      mentions: resolved.botIds,
      everyone: resolved.everyone,
      parentId: opts?.parentId,
      forceApproval: Boolean(
        getSettings().approvalPreset === "strict" && (opts?.forceApproval || skill?.requiresApproval),
      ),
    },
  };
}

export async function handleUserMessage(
  botId: string,
  text: string,
  opts?: MessageOpts,
): Promise<{ runQueued: true }> {
  const bot = getBot(botId);
  if (!bot) throw new Error("Bot not found");
  assertBudget(botId);
  const { prompt, originExtras } = extraPrompt(opts, text);
  addMessage({
    botId,
    parentId: originExtras.parentId,
    role: "user",
    content: text,
    meta: { mentions: originExtras.mentions, skillId: originExtras.skillId },
  });
  writeAudit({ action: "message", botId, detail: text.slice(0, 240) });
  void runBot(botId, prompt, originExtras);
  return { runQueued: true };
}

export async function handleGroupMessage(
  groupId: string,
  text: string,
  opts?: MessageOpts,
): Promise<{ runQueued: true }> {
  const group = getGroup(groupId);
  if (!group) throw new Error("Group not found");
  const members = group.memberIds.map((id) => getBot(id)).filter((b): b is Bot => Boolean(b));
  if (!members.length) throw new Error("Group has no bots");
  const resolved = resolveMentions(text, opts);
  const mentionedMember = resolved.botIds
    .map((id) => members.find((m) => m.id === id))
    .find((b): b is Bot => Boolean(b));
  const speaker =
    mentionedMember ||
    (resolved.everyone ? (members.find((b) => b.role === "coordinator") ?? members[0]) : undefined) ||
    members.find((b) => b.role === "coordinator") ||
    members[0];
  assertBudget(speaker.id);
  const { prompt, originExtras } = extraPrompt(opts, text);
  addMessage({
    botId: speaker.id,
    groupId,
    parentId: originExtras.parentId,
    role: "user",
    content: text,
    meta: { mentions: originExtras.mentions, skillId: originExtras.skillId, everyone: originExtras.everyone },
  });
  writeAudit({ action: "message", botId: speaker.id, detail: text.slice(0, 240) });
  void runBot(speaker.id, prompt, { ...originExtras, groupId });
  return { runQueued: true };
}

export async function stopBot(botId: string): Promise<boolean> {
  writeAudit({ action: "stop", botId });
  setActivity(botId, "stopped");
  addMessage({
    botId,
    role: "event",
    content: "Stop: прогон оборван",
    meta: { kind: "stop" },
  });
  return stopActivity(botId);
}

export async function dropBotSession(botId: string): Promise<void> {
  const existing = sessions.get(botId);
  sessions.delete(botId);
  if (!existing) return;
  try {
    await existing.agent.close();
  } catch {
    /* ignore */
  }
}

export async function disposeSessions(): Promise<void> {
  for (const [, session] of sessions) {
    try {
      await session.agent.close();
    } catch {
      /* ignore */
    }
  }
  sessions.clear();
}

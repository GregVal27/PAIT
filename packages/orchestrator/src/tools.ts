import type { CustomTools } from "@pait/cursor-bridge";
import { spawnCloudAgent, errorMessage } from "@pait/cursor-bridge";
import { listBots, getBot } from "./bots.ts";
import { addMessage } from "./messages.ts";
import { getSettings, strictApprovals } from "./settings.ts";
import { approvals, computer } from "./context.ts";
import { bus } from "./bus.ts";
import { runOrigin } from "./run-context.ts";
import { addMemory, deleteMemory, getMemory, listMemories } from "./memories.ts";
import { notifyTakeover } from "./notify.ts";
import { writeAudit } from "./audit.ts";
import { setActivity } from "./activity.ts";
import type { Bot } from "./types.ts";

type RunBot = (
  botId: string,
  text: string,
  origin?: { fromBotId?: string; stack?: string[]; groupId?: string },
) => Promise<string>;

export function toolsFor(bot: Bot, runBot: RunBot): CustomTools {
  const tools: CustomTools = {
    list_team: {
      description: "List PAIT teammates (id, name, title, role) so you can hand work off.",
      async execute() {
        return JSON.stringify(
          listBots().map((b) => ({
            id: b.id,
            name: b.name,
            title: b.title,
            role: b.role,
          })),
        );
      },
    },
    message_bot: {
      description:
        "Hand a task to another named teammate and wait for their reply. Use when the work belongs to their role.",
      inputSchema: {
        type: "object",
        properties: {
          botId: { type: "string", description: "Target bot id from list_team" },
          message: { type: "string", description: "Task for that teammate" },
        },
        required: ["botId", "message"],
      },
      async execute(args) {
        const botId = String(args.botId ?? args.bot_id ?? args.target ?? "");
        const message = String(args.message ?? args.text ?? args.task ?? "");
        const target = getBot(botId) || listBots().find((b) => b.name.toLowerCase() === botId.toLowerCase());
        if (!target) return `Unknown bot: ${botId}`;
        if (target.id === bot.id) return "Cannot hand off to yourself.";
        if (bot.ownerId && target.ownerId && bot.ownerId !== target.ownerId) {
          return "That teammate belongs to another operator.";
        }
        const ctx = runOrigin.get(bot.id) ?? {};
        addMessage({
          botId: bot.id,
          groupId: ctx.groupId,
          role: "handoff",
          content: `→ ${target.name}: ${message}`,
          meta: { to: target.id },
        });
        addMessage({
          botId: target.id,
          groupId: ctx.groupId,
          role: "handoff",
          content: `← ${bot.name}: ${message}`,
          meta: { from: bot.id },
        });
        const reply = await runBot(target.id, message, {
          fromBotId: bot.id,
          stack: [...(ctx.stack ?? []), bot.id],
          groupId: ctx.groupId,
        });
        return `${target.name} replied:\n${reply}`;
      },
    },
    remember: {
      description:
        "Store a durable fact or preference about this role, separate from the chat transcript. Use for standing knowledge the user wants remembered.",
      inputSchema: {
        type: "object",
        properties: {
          kind: { type: "string", description: "fact or preference" },
          content: { type: "string" },
        },
        required: ["kind", "content"],
      },
      async execute(args) {
        const kind = String(args.kind ?? "fact") === "preference" ? "preference" : "fact";
        const content = String(args.content ?? "").trim();
        if (!content) return "content is required";
        const memory = addMemory({ botId: bot.id, kind, content });
        return JSON.stringify(memory);
      },
    },
    list_memories: {
      description: "List stored facts and preferences for this role.",
      async execute() {
        return JSON.stringify(listMemories(bot.id));
      },
    },
    forget: {
      description: "Delete a stored memory by id from list_memories.",
      inputSchema: {
        type: "object",
        properties: { id: { type: "string" } },
        required: ["id"],
      },
      async execute(args) {
        const id = String(args.id ?? "");
        const current = getMemory(id);
        if (!current) return "Memory not found";
        if (current.botId !== bot.id) return "That memory belongs to another bot.";
        deleteMemory(id);
        return "Forgotten.";
      },
    },
    request_approval: {
      description:
        "Pause and ask the user to allow a consequential action (send, publish, delete, purchase, production change).",
      inputSchema: {
        type: "object",
        properties: {
          action: { type: "string" },
          summary: { type: "string" },
          details: { type: "string" },
        },
        required: ["action", "summary"],
      },
      async execute(args) {
        const action = String(args.action ?? "action");
        const summary = String(args.summary ?? "");
        const details = args.details != null ? String(args.details) : undefined;
        setActivity(bot.id, "waiting_ok", summary);
        const decision = await approvals.request({
          botId: bot.id,
          action,
          summary,
          payload: { details },
        });
        writeAudit({ action: "approval", botId: bot.id, tool: action, decision, detail: summary });
        setActivity(bot.id, "thinking");
        return decision === "deny"
          ? "DENIED. Do not perform this action."
          : `Approved (${decision}). You may proceed with exactly this action.`;
      },
    },
    request_takeover: {
      description:
        "Give the user control of the headed browser for passwords, 2FA, passkeys, or CAPTCHA. Do not ask them to paste secrets in chat.",
      inputSchema: {
        type: "object",
        properties: {
          reason: { type: "string" },
          url: { type: "string" },
        },
        required: ["reason"],
      },
      async execute(args) {
        const reason = String(args.reason ?? "Need you to complete a sensitive step");
        const url = args.url != null ? String(args.url) : undefined;
        setActivity(bot.id, "waiting_you", reason);
        bus.emitEvent({
          type: "computer",
          status: { takeover: true, takeoverBotId: bot.id, takeoverReason: reason },
        });
        await computer.requestTakeover(bot.id, reason, url, getSettings().headedOnTakeover);
        notifyTakeover(bot.name, reason);
        writeAudit({ action: "takeover", botId: bot.id, detail: reason });
        bus.emitEvent({ type: "computer", status: await computer.liveStatus(bot.id) });
        setActivity(bot.id, "thinking");
        return "User returned control. Continue from the current page. Do not ask for the secret they typed.";
      },
    },
    submit_draft: {
      description:
        "Show the user a draft (email, message, post) and wait for Allow/Deny before sending. Prefer this over sending immediately.",
      inputSchema: {
        type: "object",
        properties: {
          summary: { type: "string" },
          draft: { type: "string" },
          to: { type: "string" },
        },
        required: ["summary", "draft"],
      },
      async execute(args) {
        const summary = String(args.summary ?? "Черновик");
        const draft = String(args.draft ?? "");
        const to = args.to != null ? String(args.to) : undefined;
        setActivity(bot.id, "waiting_ok", summary);
        const decision = await approvals.request({
          botId: bot.id,
          action: "send_draft",
          summary: to ? `${summary} → ${to}` : summary,
          payload: { draft, to, host: to },
        });
        writeAudit({ action: "approval", botId: bot.id, tool: "send_draft", decision, detail: summary });
        setActivity(bot.id, "thinking");
        return decision === "deny"
          ? "DENIED. Do not send this draft. Revise or stop."
          : `Approved (${decision}). You may send exactly this draft, nothing more.`;
      },
    },
  };

  if (bot.role === "operator" || bot.role === "researcher" || bot.role === "designer" || bot.role === "critic" || bot.role === "general") {
    Object.assign(tools, browserTools(bot));
  }

  if (bot.role === "coder") {
    tools.spawn_cloud_agent = {
      description:
        "Start a Cursor Cloud Agent against the configured git repo. Use for bounded coding work that should return a branch or pull request. Does not use the local logged-in browser.",
      inputSchema: {
        type: "object",
        properties: {
          prompt: { type: "string" },
          repoUrl: { type: "string" },
          autoCreatePR: { type: "boolean" },
        },
        required: ["prompt"],
      },
      async execute(args) {
        const prompt = String(args.prompt ?? "");
        const repoUrl = args.repoUrl != null ? String(args.repoUrl) : undefined;
        const autoCreatePR =
          typeof args.autoCreatePR === "boolean" ? args.autoCreatePR : undefined;
        const settings = getSettings();
        const url = (repoUrl || settings.cloudRepoUrl).trim();
        if (!url) {
          return "No repo URL. Ask the user to set Cloud repo URL in Settings, then retry.";
        }
        if (!settings.apiKey) {
          return "No Cursor API key. Ask the user to sign in under Settings.";
        }
        setActivity(bot.id, "cloud", url);
        if (strictApprovals() || approvals.isRequired("spawn_cloud_agent")) {
          setActivity(bot.id, "waiting_ok", `Cloud Agent · ${url}`);
          const decision = await approvals.request({
            botId: bot.id,
            action: "spawn_cloud_agent",
            summary: `Spawn Cloud Agent on ${url}`,
            payload: { repoUrl: url, prompt: prompt.slice(0, 400) },
          });
          if (decision === "deny") {
            setActivity(bot.id, "thinking");
            return "DENIED. Do not spawn a Cloud Agent.";
          }
          setActivity(bot.id, "cloud", url);
        }
        try {
          const result = await spawnCloudAgent({
            apiKey: settings.apiKey,
            modelId: bot.modelId,
            fast: bot.fast,
            prompt,
            repoUrl: url,
            startingRef: settings.cloudStartingRef,
            autoCreatePR: autoCreatePR ?? settings.autoCreatePR,
          });
          return JSON.stringify(result, null, 2);
        } catch (err) {
          return errorMessage(err);
        }
      },
    };
  }

  return tools;
}

function hostFromUrl(url?: string): string | undefined {
  if (!url) return undefined;
  try {
    return new URL(url).host;
  } catch {
    return undefined;
  }
}

function browserTools(bot: Bot): CustomTools {
  return {
    browser_navigate: {
      description:
        "Open a URL in this bot's own browser window. Other bots have separate windows and can work in parallel. Do not open Google/Bing/Yandex search — those CAPTCHA automation; use webSearch or a primary site URL instead.",
      inputSchema: {
        type: "object",
        properties: { url: { type: "string" } },
        required: ["url"],
      },
      async execute(args) {
        const url = String(args.url ?? "");
        setActivity(bot.id, "browser_open", url);
        const snap = await computer.navigate(bot.id, url);
        bus.emitEvent({ type: "computer", status: await computer.liveStatus(bot.id) });
        return snap;
      },
    },
    browser_snapshot: {
      description: "Read the current page: URL, title, and numbered interactive controls.",
      async execute() {
        const snap = await computer.snapshot(bot.id);
        setActivity(bot.id, "browser_search");
        bus.emitEvent({ type: "computer", status: await computer.liveStatus(bot.id) });
        return snap;
      },
    },
    browser_click: {
      description:
        "Click a control by snapshot [ref] or visible name. Set consequential=true for send/publish/delete/purchase.",
      inputSchema: {
        type: "object",
        properties: {
          target: { type: "string" },
          consequential: { type: "boolean" },
        },
        required: ["target"],
      },
      async execute(args) {
        const target = String(args.target ?? "");
        const consequential = args.consequential === true;
        const hostGuess = hostFromUrl((await computer.liveStatus(bot.id)).url);
        setActivity(bot.id, "browser_click", target);
        const force = strictApprovals() && Boolean(runOrigin.get(bot.id)?.forceApproval);
        const probe = await computer.click(
          bot.id,
          target,
          Boolean(consequential) || force || approvals.isRequired("browser_click", hostGuess),
          strictApprovals(),
        );
        if (probe.needsApproval || force || approvals.isRequired("browser_click", probe.host)) {
          setActivity(bot.id, "waiting_ok", probe.summary);
          const decision = await approvals.request({
            botId: bot.id,
            action: "browser_click",
            summary: probe.summary,
            host: probe.host,
            payload: { target, host: probe.host, name: probe.name },
          });
          writeAudit({ action: "approval", botId: bot.id, tool: "browser_click", host: probe.host, decision, detail: probe.summary });
          if (decision === "deny") return "DENIED. Do not click this control.";
          const result = await computer.confirmClick(bot.id, target);
          bus.emitEvent({ type: "computer", status: await computer.liveStatus(bot.id) });
          setActivity(bot.id, "browser_click");
          return result;
        }
        bus.emitEvent({ type: "computer", status: await computer.liveStatus(bot.id) });
        return probe.result ?? "clicked";
      },
    },
    browser_type: {
      description:
        "Type into a control by snapshot [ref] or name. Never type passwords — use request_takeover. pressEnter submits a form or search.",
      inputSchema: {
        type: "object",
        properties: {
          target: { type: "string" },
          text: { type: "string" },
          pressEnter: { type: "boolean" },
        },
        required: ["target", "text"],
      },
      async execute(args) {
        const target = String(args.target ?? "");
        const text = String(args.text ?? "");
        const pressEnter = args.pressEnter === true;
        setActivity(bot.id, "browser_type", target);
        const force = strictApprovals() && Boolean(runOrigin.get(bot.id)?.forceApproval);
        const pauseOnSubmit = strictApprovals() || force || approvals.isRequired("browser_submit");
        const probe = await computer.type(bot.id, target, text, Boolean(pressEnter), pauseOnSubmit);
        if (probe.password) {
          return "Refused: password field. Call request_takeover so the user types the secret themselves.";
        }
        if (probe.needsApproval || (pressEnter && approvals.isRequired("browser_submit", probe.host))) {
          setActivity(bot.id, "waiting_ok", probe.summary);
          const decision = await approvals.request({
            botId: bot.id,
            action: "browser_submit",
            summary: probe.summary,
            host: probe.host,
            payload: { target, host: probe.host, pressEnter: true },
          });
          if (decision === "deny") return "DENIED. Do not submit this form.";
          const result = await computer.confirmType(bot.id, target, text, true);
          bus.emitEvent({ type: "computer", status: await computer.liveStatus(bot.id) });
          return result;
        }
        bus.emitEvent({ type: "computer", status: await computer.liveStatus(bot.id) });
        return probe.result ?? "typed";
      },
    },
    browser_wait: {
      description: "Wait 0.2–15 seconds and snapshot again.",
      inputSchema: {
        type: "object",
        properties: { seconds: { type: "number" } },
        required: ["seconds"],
      },
      async execute(args) {
        const seconds = typeof args.seconds === "number" ? args.seconds : Number(args.seconds ?? 1);
        return computer.wait(bot.id, seconds);
      },
    },
  };
}

export function toolPolicy(bot: Bot): { tools?: string[]; disallowedTools?: string[] } {
  if (bot.role === "coordinator" || bot.role === "coder") {
    return { tools: ["mcp"] };
  }
  return {};
}

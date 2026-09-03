import { getSettings } from "./settings.ts";
import { firstUser } from "./auth.ts";
import { runAs } from "./actor.ts";
import { handleUserMessage } from "./runner.ts";
import { listBots, getBot } from "./bots.ts";
import { approvals } from "./context.ts";
import { listActivity } from "./activity.ts";
import { bus } from "./bus.ts";
import { writeAudit } from "./audit.ts";

const API = "https://api.telegram.org/bot";

let offset = 0;
let timer: ReturnType<typeof setTimeout> | undefined;
let started = false;

type TgUser = { id: number; username?: string; first_name?: string };
type TgChat = { id: number };
type TgMessage = { message_id: number; chat: TgChat; from?: TgUser; text?: string };
type TgCallback = { id: string; from: TgUser; data?: string; message?: TgMessage };
type TgUpdate = { update_id: number; message?: TgMessage; callback_query?: TgCallback };

function token(): string {
  return getSettings().telegramBotToken.trim();
}

function allow(): Set<string> {
  return new Set(
    getSettings()
      .telegramAllowFrom.split(/[,;\s]+/)
      .map((s) => s.trim())
      .filter(Boolean),
  );
}

function allowed(user?: TgUser): boolean {
  if (!user) return false;
  const set = allow();
  if (!set.size) return false;
  return set.has(String(user.id)) || (user.username ? set.has(`@${user.username}`) || set.has(user.username) : false);
}

async function tg(method: string, body: Record<string, unknown>): Promise<unknown> {
  const t = token();
  if (!t) return undefined;
  const res = await fetch(`${API}${t}/${method}`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
  return res.json().catch(() => undefined);
}

export async function telegramSend(chatId: number | string, text: string, extra?: Record<string, unknown>): Promise<void> {
  await tg("sendMessage", {
    chat_id: chatId,
    text: text.slice(0, 3900),
    disable_web_page_preview: true,
    ...extra,
  });
}

function dashboardUrl(): string {
  return getSettings().publicUrl.replace(/\/$/, "") || "http://127.0.0.1:5173";
}

export async function notifyTelegramApproval(input: {
  id: string;
  botId: string;
  summary: string;
  action: string;
}): Promise<void> {
  if (!token() || !getSettings().notifyTelegramApprovals) return;
  const ids = [...allow()];
  if (!ids.length) return;
  const bot = getBot(input.botId);
  const text = `${bot?.name || "бот"}: ${input.summary}\n${input.action}`;
  const keyboard = {
    inline_keyboard: [
      [
        { text: "Allow", callback_data: `allow:${input.id}` },
        { text: "Deny", callback_data: `deny:${input.id}` },
      ],
      [{ text: "Открыть дашборд", url: `${dashboardUrl()}/?approval=${input.id}` }],
    ],
  };
  for (const chat of ids) {
    if (chat.startsWith("@")) continue;
    await telegramSend(chat, text, { reply_markup: keyboard });
  }
}

function helpText(): string {
  return [
    "PAIT на хосте. Пишите задачу — выполнит оркестратор, не второй браузер.",
    "/status — кто думает / ждёт вас",
    "/task Имя текст — задача боту (без имени — координатору)",
    "Allow / Deny — кнопки под запросом.",
    "2FA и takeover: откройте дашборд на хосте.",
  ].join("\n");
}

async function asOperator<T>(fn: () => Promise<T> | T): Promise<T> {
  const user = firstUser();
  if (!user) throw new Error("Сначала задайте пароль PAIT на хосте");
  return runAs({ userId: user.id, source: "telegram" }, fn);
}

async function handleText(msg: TgMessage): Promise<void> {
  const text = (msg.text ?? "").trim();
  if (!text) return;
  const chatId = msg.chat.id;
  if (!allowed(msg.from)) {
    await telegramSend(chatId, "Этот Telegram не в allowlist. Добавьте ваш user id в настройках PAIT.");
    return;
  }
  if (text === "/start" || text === "/help") {
    await telegramSend(chatId, helpText());
    return;
  }
  if (text === "/status") {
    const lines = await asOperator(async () => {
      const bots = listBots();
      const act = listActivity();
      const map = new Map(act.map((a) => [a.botId, a]));
      return bots
        .map((b) => {
          const a = map.get(b.id);
          const st = a?.status === "ready" && !a.detail ? "готов" : statusRu(a?.status ?? "ready");
          return `• ${b.name}: ${st}${a?.detail ? ` (${a.detail})` : ""}`;
        })
        .join("\n");
    });
    await telegramSend(chatId, lines || "Нет ботов");
    return;
  }
  const task = text.match(/^\/task(?:\s+(@?\S+))?\s+([\s\S]+)$/i);
  const payload = task ? { name: task[1], body: task[2] } : { name: undefined, body: text.replace(/^\/task\s+/i, "") };
  try {
    const reply = await asOperator(async () => {
      const bots = listBots();
      const named = payload.name
        ? bots.find(
            (b) =>
              b.name.toLowerCase() === payload.name!.replace(/^@/, "").toLowerCase() ||
              b.id === payload.name,
          )
        : bots.find((b) => b.role === "coordinator") || bots[0];
      if (!named) return "Нет ботов";
      writeAudit({ action: "telegram_task", botId: named.id, detail: payload.body.slice(0, 200) });
      await handleUserMessage(named.id, payload.body);
      return `${named.name} взял задачу.`;
    });
    await telegramSend(chatId, reply);
  } catch (err) {
    await telegramSend(chatId, err instanceof Error ? err.message : String(err));
  }
}

function statusRu(s: string): string {
  if (s === "thinking") return "думает";
  if (s === "clicking") return "кликает";
  if (s === "waiting") return "ждёт вас";
  return "готов";
}

async function handleCallback(cb: TgCallback): Promise<void> {
  await tg("answerCallbackQuery", { callback_query_id: cb.id });
  if (!allowed(cb.from) || !cb.data || !cb.message) return;
  const [kind, id] = cb.data.split(":");
  if ((kind === "allow" || kind === "deny") && id) {
    try {
      await asOperator(() => {
        const decision = kind === "deny" ? "deny" : "allow_once";
        const updated = approvals.decide(id, decision);
        writeAudit({
          action: "approval",
          botId: updated?.botId,
          decision,
          detail: updated?.summary,
          source: "telegram",
        });
      });
      await telegramSend(cb.message.chat.id, kind === "deny" ? "Отклонено" : "Разрешено один раз");
    } catch (err) {
      await telegramSend(cb.message.chat.id, err instanceof Error ? err.message : String(err));
    }
  }
}

async function poll(): Promise<void> {
  const t = token();
  if (!t) {
    timer = setTimeout(() => void poll(), 8000);
    return;
  }
  try {
    const data = (await (
      await fetch(`${API}${t}/getUpdates`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ offset, timeout: 25, allowed_updates: ["message", "callback_query"] }),
      })
    ).json()) as { ok?: boolean; result?: TgUpdate[] };
    if (data.ok && data.result) {
      for (const upd of data.result) {
        offset = upd.update_id + 1;
        if (upd.message) await handleText(upd.message);
        if (upd.callback_query) await handleCallback(upd.callback_query);
      }
    }
  } catch (err) {
    console.warn("telegram poll", err);
  }
  timer = setTimeout(() => void poll(), token() ? 400 : 8000);
}

export function startTelegram(): void {
  if (started) return;
  started = true;
  bus.subscribe((event) => {
    if (event.type === "approval") {
      const a = event.approval as { id?: string; botId?: string; summary?: string; action?: string; status?: string };
      if (a.status === "pending" && a.id && a.botId) {
        void notifyTelegramApproval({
          id: a.id,
          botId: a.botId,
          summary: String(a.summary ?? ""),
          action: String(a.action ?? ""),
        });
      }
    }
  });
  void poll();
  if (getSettings().telegramBotToken) console.log("PAIT Telegram: polling");
}

export function stopTelegram(): void {
  if (timer) clearTimeout(timer);
  started = false;
}

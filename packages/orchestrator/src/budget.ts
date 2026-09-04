import { db } from "./db.ts";
import { getSettings } from "./settings.ts";
import { currentActor } from "./actor.ts";
import { listBots } from "./bots.ts";

export type UsageRange = "hour" | "day" | "week" | "month";

export type UsageRow = {
  botId: string;
  name: string;
  runs: number;
  tokens: number | null;
  tokensKnown: boolean;
};

function dayStart(ts = Date.now()): number {
  const d = new Date(ts);
  d.setHours(0, 0, 0, 0);
  return d.getTime();
}

function rangeStart(range: UsageRange, ts = Date.now()): number {
  if (range === "hour") return ts - 60 * 60 * 1000;
  if (range === "week") return ts - 7 * 24 * 60 * 60 * 1000;
  if (range === "month") return ts - 30 * 24 * 60 * 60 * 1000;
  return dayStart(ts);
}

function countRuns(where: string, params: Array<string | number>): number {
  const row = db.prepare(`SELECT COUNT(*) AS n FROM runs WHERE ${where}`).get(...params) as { n: number };
  return Number(row.n);
}

function sumTokens(where: string, params: Array<string | number>): { sum: number; known: number } {
  const row = db
    .prepare(`SELECT COALESCE(SUM(tokens), 0) AS sum, COUNT(tokens) AS known FROM run_usage WHERE ${where}`)
    .get(...params) as { sum: number; known: number };
  return { sum: Number(row.sum), known: Number(row.known) };
}

export function usageToday(userId?: string): {
  user: number;
  limitUser: number;
  limitBot: number;
  tokensUser: number | null;
  tokenLimitUser: number;
  tokenLimitBot: number;
} {
  const s = getSettings();
  const start = dayStart();
  const user = userId
    ? countRuns("created_at >= ? AND bot_id IN (SELECT id FROM bots WHERE owner_id = ?)", [start, userId])
    : countRuns("created_at >= ?", [start]);
  const tokenWhere = userId
    ? "at >= ? AND tokens IS NOT NULL AND bot_id IN (SELECT id FROM bots WHERE owner_id = ?)"
    : "at >= ? AND tokens IS NOT NULL";
  const tokenParams = userId ? [start, userId] : [start];
  const tok = sumTokens(tokenWhere, tokenParams);
  return {
    user,
    limitUser: s.dailyRunLimitUser,
    limitBot: s.dailyRunLimitBot,
    tokensUser: tok.known > 0 ? tok.sum : null,
    tokenLimitUser: s.dailyTokenLimitUser,
    tokenLimitBot: s.dailyTokenLimitBot,
  };
}

export function usageTable(range: UsageRange, userId?: string): {
  range: UsageRange;
  hint: string;
  rows: UsageRow[];
  totals: { runs: number; tokens: number | null; tokensKnown: boolean };
} {
  const start = rangeStart(range);
  const bots = userId ? listBots().filter((b) => !b.ownerId || b.ownerId === userId) : listBots();
  const rows: UsageRow[] = bots.map((bot) => {
    const runs = countRuns("bot_id = ? AND created_at >= ?", [bot.id, start]);
    const tok = sumTokens("bot_id = ? AND at >= ? AND tokens IS NOT NULL", [bot.id, start]);
    return {
      botId: bot.id,
      name: bot.name,
      runs,
      tokens: tok.known > 0 ? tok.sum : null,
      tokensKnown: tok.known > 0,
    };
  });
  const totalRuns = rows.reduce((n, r) => n + r.runs, 0);
  const known = rows.filter((r) => r.tokensKnown);
  const totalTokens = known.reduce((n, r) => n + (r.tokens ?? 0), 0);
  return {
    range,
    hint: "Цифры Cursor могут отставать на минуты. Если SDK не прислал токены — «нет данных от Cursor», а не ноль.",
    rows,
    totals: {
      runs: totalRuns,
      tokens: known.length ? totalTokens : null,
      tokensKnown: known.length > 0,
    },
  };
}

export function recordRunUsage(input: {
  botId: string;
  runId?: string;
  cursorRunId?: string;
  tokens?: number | null;
  inputTokens?: number | null;
  outputTokens?: number | null;
}): void {
  db.prepare(
    `INSERT INTO run_usage (id, bot_id, run_id, cursor_run_id, tokens, input_tokens, output_tokens, at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
  ).run(
    crypto.randomUUID(),
    input.botId,
    input.runId ?? null,
    input.cursorRunId ?? null,
    input.tokens == null || input.tokens <= 0 ? null : Math.round(input.tokens),
    input.inputTokens == null ? null : Math.round(input.inputTokens),
    input.outputTokens == null ? null : Math.round(input.outputTokens),
    Date.now(),
  );
}

export function assertBudget(botId: string): void {
  const s = getSettings();
  const start = dayStart();
  const botCount = countRuns("bot_id = ? AND created_at >= ?", [botId, start]);
  if (s.dailyRunLimitBot > 0 && botCount >= s.dailyRunLimitBot) {
    throw new Error(
      `Бюджет бота на сегодня исчерпан (${botCount}/${s.dailyRunLimitBot} прогонов). Счётчик сбросится завтра. Проверьте usage в Cursor: https://cursor.com/dashboard`,
    );
  }
  const actor = currentActor();
  if (actor?.userId && s.dailyRunLimitUser > 0) {
    const userCount = countRuns("created_at >= ? AND bot_id IN (SELECT id FROM bots WHERE owner_id = ?)", [
      start,
      actor.userId,
    ]);
    if (userCount >= s.dailyRunLimitUser) {
      throw new Error(
        `Общий бюджет на сегодня исчерпан (${userCount}/${s.dailyRunLimitUser} прогонов). Счётчик сбросится завтра. Cursor: https://cursor.com/dashboard`,
      );
    }
  }
  if (s.dailyTokenLimitBot > 0) {
    const tok = sumTokens("bot_id = ? AND at >= ? AND tokens IS NOT NULL", [botId, start]);
    if (tok.known > 0 && tok.sum >= s.dailyTokenLimitBot) {
      throw new Error(
        `Лимит токенов бота на сегодня исчерпан (${tok.sum}/${s.dailyTokenLimitBot}). Счётчик сбросится завтра. Cursor: https://cursor.com/dashboard`,
      );
    }
  }
  if (actor?.userId && s.dailyTokenLimitUser > 0) {
    const tok = sumTokens(
      "at >= ? AND tokens IS NOT NULL AND bot_id IN (SELECT id FROM bots WHERE owner_id = ?)",
      [start, actor.userId],
    );
    if (tok.known > 0 && tok.sum >= s.dailyTokenLimitUser) {
      throw new Error(
        `Общий лимит токенов на сегодня исчерпан (${tok.sum}/${s.dailyTokenLimitUser}). Счётчик сбросится завтра. Cursor: https://cursor.com/dashboard`,
      );
    }
  }
}

export function budgetLabel(): string {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

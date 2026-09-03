import { db } from "./db.ts";
import { getSettings } from "./settings.ts";
import { currentActor } from "./actor.ts";

function dayKey(ts = Date.now()): string {
  const d = new Date(ts);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

function countRuns(where: string, params: Array<string | number>): number {
  const row = db.prepare(`SELECT COUNT(*) AS n FROM runs WHERE ${where}`).get(...params) as { n: number };
  return Number(row.n);
}

export function usageToday(userId?: string): { user: number; limitUser: number; limitBot: number } {
  const s = getSettings();
  const start = new Date();
  start.setHours(0, 0, 0, 0);
  const user = userId
    ? countRuns("created_at >= ? AND bot_id IN (SELECT id FROM bots WHERE owner_id = ?)", [start.getTime(), userId])
    : countRuns("created_at >= ?", [start.getTime()]);
  return { user, limitUser: s.dailyRunLimitUser, limitBot: s.dailyRunLimitBot };
}

export function assertBudget(botId: string): void {
  const s = getSettings();
  const start = new Date();
  start.setHours(0, 0, 0, 0);
  const botCount = countRuns("bot_id = ? AND created_at >= ?", [botId, start.getTime()]);
  if (s.dailyRunLimitBot > 0 && botCount >= s.dailyRunLimitBot) {
    throw new Error(
      `Бюджет бота на сегодня исчерпан (${botCount}/${s.dailyRunLimitBot} прогонов). Счётчик сбросится завтра. Проверьте usage в Cursor: https://cursor.com/dashboard`,
    );
  }
  const actor = currentActor();
  if (actor?.userId && s.dailyRunLimitUser > 0) {
    const userCount = countRuns("created_at >= ? AND bot_id IN (SELECT id FROM bots WHERE owner_id = ?)", [
      start.getTime(),
      actor.userId,
    ]);
    if (userCount >= s.dailyRunLimitUser) {
      throw new Error(
        `Общий бюджет на сегодня исчерпан (${userCount}/${s.dailyRunLimitUser} прогонов). Счётчик сбросится завтра. Cursor: https://cursor.com/dashboard`,
      );
    }
  }
}

export function budgetLabel(): string {
  return dayKey();
}

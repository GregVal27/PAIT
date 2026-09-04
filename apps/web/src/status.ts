import type { ActivityStatus } from "./types";

export const ACTIVITY_LABEL: Record<ActivityStatus, string> = {
  ready: "готов",
  thinking: "думает",
  answering: "пишет ответ",
  mcp: "подключается через MCP",
  mail: "читает почту",
  calendar: "смотрит календарь",
  browser_search: "ищет в браузере",
  browser_open: "открывает страницу",
  browser_click: "кликает",
  browser_type: "печатает",
  waiting_you: "ждёт вас",
  waiting_ok: "ждёт подтверждения",
  cloud: "запускает Cloud Agent",
  stopped: "остановлен",
};

export function activityLabel(status?: string): string {
  if (status && status in ACTIVITY_LABEL) return ACTIVITY_LABEL[status as ActivityStatus];
  if (status === "clicking") return ACTIVITY_LABEL.browser_click;
  if (status === "waiting") return ACTIVITY_LABEL.waiting_you;
  return ACTIVITY_LABEL.ready;
}

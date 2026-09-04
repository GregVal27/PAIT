import type { ActivityStatus } from "./types.ts";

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
  return ACTIVITY_LABEL.ready;
}

export function activityFromTool(name: string, extra?: { url?: string; args?: unknown }): ActivityStatus {
  const n = name.toLowerCase();
  const blob = `${n} ${extra?.url ?? ""} ${typeof extra?.args === "string" ? extra.args : JSON.stringify(extra?.args ?? "")}`.toLowerCase();
  if (n.includes("spawn_cloud") || n === "spawn_cloud_agent") return "cloud";
  if (n.includes("browser_navigate") || n.includes("navigate")) return "browser_open";
  if (n.includes("browser_click")) return "browser_click";
  if (n.includes("browser_type")) return "browser_type";
  if (n.includes("browser_snapshot") || n.includes("snapshot")) return "browser_search";
  if (blob.includes("gmail") || /\bmail\b/.test(blob) || blob.includes("inbox")) return "mail";
  if (blob.includes("calendar")) return "calendar";
  if (n === "mcp" || n.includes("mcp") || n.includes("callmcp")) return "mcp";
  return "thinking";
}

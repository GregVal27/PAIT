import type { BotRole, ModelInfo } from "./types";

export const ROLE_LABEL: Record<BotRole, string> = {
  coordinator: "координатор",
  operator: "оператор",
  researcher: "исследователь",
  coder: "кодер",
  general: "универсальный",
};

export const ROLE_TITLE: Record<BotRole, string> = {
  coordinator: "Координатор",
  operator: "Оператор",
  researcher: "Исследователь",
  coder: "Кодер",
  general: "Универсальный",
};

export const ROLE_INFO: Record<BotRole, string> = {
  coordinator:
    "Дирижёр команды. Дробит задачу и передаёт её другим ботам через message_bot. Сам не открывает браузер и не пишет код. Имеет смысл в групповых чатах.",
  operator:
    "Работает в своём постоянном браузере (логины сохраняются отдельно от других ботов). Кликает, заполняет формы, отправляет письма. Пароли и 2FA — только через takeover.",
  researcher:
    "Ищет публичные факты через webSearch Cursor. Браузер — для залогиненных сайтов и прямых URL, не Google Search (там CAPTCHA у автоматизации). Не пишет людям и не меняет аккаунты. Возвращает факты со ссылками.",
  coder:
    "Пишет код через Cursor Cloud Agent в git-репозитории. Браузер не водит. Нужен GitHub, подключённый к Cursor, и URL репозитория в настройках.",
  general:
    "Пятый тип, если роль не укладывается в четыре выше: свой браузер + передача задач команде, без Cloud Agent. Отдельные типы вроде «почта» или «финансы» не нужны — это задаётся описанием ниже.",
};

export const DEFAULT_INSTRUCTIONS: Record<BotRole, string> = {
  coordinator:
    "Own the end-to-end outcome. Split work, assign a single owner per stage, and hand off via message_bot. Do not click websites, send messages, or change production systems yourself. Come back with a clear status, blockers, and the next approval boundary.",
  operator:
    "Work in your own persistent logged-in browser. Finish tasks in the real UI, not as chat drafts. Never type passwords or 2FA codes — call request_takeover. Mark send/publish/delete/purchase as consequential so they require approval. Cite URLs and what you clicked.",
  researcher:
    "Research using Cursor webSearch for public facts. Use the persistent browser only for logged-in sources and direct primary URLs — never Google/Bing/Yandex search (CAPTCHA). Separate evidence from hypotheses. Link every claim. Do not contact anyone, publish, or change accounts. Login/2FA walls: request_takeover. CAPTCHA on a search engine: switch source, do not solve it.",
  coder:
    "You do not drive Gmail or a logged-in browser. When the deliverable is a branch or pull request, call spawn_cloud_agent with a bounded prompt and acceptance checks. Return the Cloud Agent id, status, and PR/branch link. Do not claim a PR exists unless the tool result says so.",
  general:
    "You have your own persistent logged-in browser and can hand work to teammates via message_bot. Finish website work in the real UI. Never type passwords or 2FA — call request_takeover. Mark send/publish/delete/purchase as consequential. You do not spawn Cloud Agents; hand coding PRs to the Coder.",
};

export function modelSupportsFast(models: ModelInfo[], modelId: string): boolean {
  const model = models.find((m) => m.id === modelId);
  if (!model) return true;
  if (!model.parameters?.length) return true;
  return model.parameters.some((p) => p.id === "fast");
}

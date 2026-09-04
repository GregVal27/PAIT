---
name: PAIT Grok analog
overview: "Собрать персональную AI-команду (PAIT) как локальный аналог Grok Bot: именованные ассистенты на токенах Cursor (Grok / Composer), общий persistent-браузер с вашими сессиями на этом ПК, и делегирование кода в Cursor Cloud Agents. Первый клиент — локальный веб-дашборд."
todos:
  - id: scaffold
    content: "Монорепо TS: apps/web, packages/{orchestrator,cursor-bridge,computer,approvals}, SQLite, gitignore для data/"
    status: completed
  - id: cursor-auth-models
    content: Cursor.auth.login / API key, Cursor.models.list, пер-бот выбор grok-4.6 vs composer-2.5, стрим Agent.send
    status: completed
  - id: persistent-computer
    content: Playwright launchPersistentContext + headed takeover + screenshot в UI; запрет webSearch у operator-ботов
    status: completed
  - id: bots-approvals
    content: CRUD ботов, description-as-policy, approval gateway на write/send, карточки в дашборде
    status: completed
  - id: handoff-cloud
    content: message_bot handoff Coordinator→специалисты; Coder спавнит Cursor Cloud Agent и возвращает PR/статус
    status: completed
  - id: verify-browser
    content: "E2E в локальном UI: смена модели, залогиненный сайт, takeover, deny/allow, cloud-delegate"
    status: completed
isProject: false
---

# PAIT: персональная AI-команда (аналог Grok Bot)

## Что такое Grok Bot (и чем PAIT от него отличается)

**Grok Bot** — отдельный продукт Cursor/xAI ([документация](https://docs.x.ai/grok-bot/overview), [анонс](https://forum.cursor.com/t/introducing-grok-bot/168053)), не модель Grok и не Cursor Agent в IDE.

Как он устроен:

- **Тонкий клиент** (desktop macOS/Windows/Linux + iOS/Android): чат, approvals, live-превью. Работа идёт не на ноутбуке.
- **Один persistent cloud computer на пользователя** (Firecracker microVM): Linux, браузер, filesystem `/workspace`, терминал. Все боты **делят** файлы, cookies и логины. Отдельный бот — не граница безопасности.
- **У каждого бота свой экран** на общем компьютере; параллель возможна, но один computer-use на бота в момент времени.
- **Интерфейс:** сайдбар ботов/групп, composer с `/` (skills) и `@` (боты, группы, routines, connectors), транскрипт с tool activity / computer use / approvals, **Agent Computer** (watch + takeover для пароля/2FA/CAPTCHA), Settings → Plugins, Auto-review.
- **Жизненный цикл роли:** создать бота (имя, job, description) → задача с outcome/sources/constraints/deliverable/review point → при необходимости takeover для логина → сохранить **skill** → повесить **routine** (cron или Slack/GitHub event). Teach-by-demo пишет skill с экрана (до 10 минут).
- **Координация:** 1:1 чаты, group chats (2–6 ботов, `@everyone`), асинхронный handoff «бот → бот». Лимит ~50 ботов+групп.
- **Код отдельно:** бот может **делегировать** в Cursor Cloud Agents (админ может запретить spawn).
- **Безопасность:** нет доступа по умолчанию; OAuth токены коннекторов остаются на бэкенде Cursor; Auto Review (отдельная модель) + правила Require Approval / Always Allow; пароли в чат не пишут.

Почему PAIT всё равно имеет смысл, даже если Grok Bot уже есть в подписке:

- **Модель выбираете вы** (`grok-4.6` / `composer-2.5` / другие из `Cursor.models.list()`), а не Cursor.
- **Сессии ваших аккаунтов живут в локальном Chrome-профиле**, а не в облачном VM, куда нужно логиниться заново (и который не ваш ежедневный браузер).
- Оркестрация, память, roster и политики — ваши, на этом ПК.

PAIT **не клонирует** бренд/UI Grok Bot и не обходит 2FA/CAPTCHA. Это свой продукт с той же *операционной моделью*: именованные тиммейты + общий компьютер + approvals + handoff.

## Выбранный метод

**Гибрид + локальный веб-дашборд** (ваши ответы):

- **Мозг:** Cursor SDK local (`@cursor/sdk`) на этом Windows-ПК. Биллинг и лимиты — ваш `CURSOR_API_KEY` (Dashboard → Integrations или `Cursor.auth.login()`).
- **Компьютер для интернета:** отдельный **persistent Chromium-профиль** (Playwright `launchPersistentContext`), не инкогнито и не browser-tool Cursor в Isolated/incognito режиме.
- **Код/ПР:** отдельный runtime — Cursor **Cloud Agents** (`cloud: { repos }`), когда задача — ветка/дифф/PR, а не клики в веб-приложении.
- **Клиент v1:** локальный веб-UI (чат, ростер, live-скрин браузера, карточки approvals). Electron/мобайл — не в MVP.

```mermaid
flowchart LR
  user[You] --> ui[Local Web Dashboard]
  ui --> orch[PAIT Orchestrator]
  orch --> bots[Named Bots via Cursor SDK local]
  orch --> computer[Persistent Chromium profile]
  orch --> cloud[Cursor Cloud Agents]
  orch --> mcp[MCP connectors]
  bots --> computer
  bots --> mcp
  bots -->|"code task"| cloud
  computer --> accounts[Your logged-in sites]
  user -->|"takeover 2FA"| computer
```

## Подключение к Cursor: три канала, пользователь контролирует все три

Ключ один: `CURSOR_API_KEY`. Модель — настройка **на бота** (и дефолт в Settings). Каталог живой: `Cursor.models.list()`.

1. **Local agent (основной тиммейт)**  
   `Agent.create({ apiKey, model: { id: "grok-4.6" | "composer-2.5" }, local: { cwd, customTools, mcpServers, autoReview: true } })`.  
   Durable: сохранить `agent.agentId`, дальше `Agent.resume`. На resume снова передать `model`, MCP и custom tools (inline MCP **не** сериализуется).

2. **Cloud agent (кодер)**  
   Только когда бот решает, что deliverable — git artifact: `cloud: { repos, autoCreatePR }`. **Custom tools в cloud нельзя** — туда не тащим браузер с вашими cookies. Итог: ссылка на агента/PR в чат PAIT.

3. **MCP / Cursor plugins**  
   Для Gmail/Calendar/Notion и т.п. коннектор надёжнее кликов. Local SDK **не открывает** OAuth-окно: логин один раз в Cursor IDE, SDK переиспользует сохранённый login; либо HTTP MCP со своими токенами в local secret store.

`Cursor.auth.login()` — вход через браузер и запись ключа (~90 дней) без ручного копирования. В UI: «Sign in with Cursor» + поле ключа + селектор модели.

**Важно про approvals в SDK:** headless local agent по умолчанию **не спрашивает** человека. `customTools` **пропускают** interactive approval. Поэтому опасные действия (отправка письма, публикация, покупка, удаление, «нажать Send» в UI) должны идти через **наш** Approval Gateway, а не надеяться на IDE.

Для ботов-операторов отключить встроенный `webSearch` (`disallowedTools: ["webSearch"]`), чтобы исследование шло через **ваш** браузер, а не через изолированный поиск Cursor.

## Как получить «не инкогнито» (ваши аккаунты)

Это ядро отличия от текущего агента в Cursor.

- Отдельный user-data-dir, например `%LOCALAPPDATA%\PAIT\chrome-profile` (gitignored). Один раз вы логинитесь (Gmail, LinkedIn, Notion, …); cookies живут между задачами и между ботами.
- **Не** подключаться к вашему повседневному Chrome по CDP в MVP: слишком легко сломать вкладки и смешать личное/рабочее. Опционально позже: «Attach to Chrome» как advanced.
- Предпочитать MCP, если сервис его даёт; браузер — для сайтов без API и визуальных флоу.
- Пароль / passkey / 2FA / CAPTCHA: бот **останавливается**, UI ставит **Take control** (показать headed-окно Chromium, пауза инструментов). Секреты не пишутся в чат и не уходят в модель.
- Сайты имеют право блокировать автоматизацию; это ожидаемо, как в Grok Bot FAQ. Обход антибот-систем не делаем.

## Архитектура репозитория (сейчас `C:\Cursor\PAIT` пустой)

Монорепо TypeScript (SDK и UI на одном языке):

- [`apps/web`](apps/web) — Next.js (или Vite+React): сайдбар ботов, тред, composer, панель Computer, очередь approvals, Settings (ключ, модели).
- [`packages/orchestrator`](packages/orchestrator) — реестр ботов, треды, handoff, streaming SDK events → WebSocket, skills, scheduler (фаза 2).
- [`packages/cursor-bridge`](packages/cursor-bridge) — обёртка `@cursor/sdk`: create/resume/send/wait, model list, cloud spawn, различение `CursorAgentError` vs `result.status === "error"`.
- [`packages/computer`](packages/computer) — Playwright persistent context, screenshot/screencast в UI, очередь computer-use (один экран / бот), takeover lock.
- [`packages/approvals`](packages/approvals) — правила Require Approval / Always Allow / Allow once; карточки в UI.
- `data/` (gitignore) — SQLite, chrome-profile, workspace файлов, agent ids.

Локальная БД (SQLite): bots, messages, runs (`run.id` + `agentId` сразу логировать), approvals, memories, skills.

## Модель команды (как у Grok Bot, без workflow-builder)

Сущность **Bot**: `id`, имя, title, description (постоянные правила и граница approvals), `modelId`, tool policy, включённые skills, `cursorAgentId` (если сессия жива).

Стартовый ростер (редактируемый, не зашитый навсегда):

- **Coordinator** — принимает задачу, режет на роли, требует одного owner на этап, не делает внешние действия сам.
- **Operator** — кликает в persistent-браузере / MCP; внешние send/publish только после approval.
- **Researcher** — тоже через ваш профиль (залогиненные источники), цитирует URL/скриншоты.
- **Coder** — не водит ваш Gmail; зовёт Cloud Agent и возвращает PR/ветку.

Handoff v1: custom tool `message_bot({ botId, payload, owner })` — оркестратор будит целевого бота (`resume`/`send`), пишет событие в оба треда. Group chat — фаза 2.

Skill v1: markdown в `data/skills/` (когда использовать, входы, шаги, валидация, что требует approval). В composer — `/`. Routine (cron, пока ПК включён) — фаза 2.

## Поток одной задачи

```mermaid
sequenceDiagram
  participant U as User
  participant UI as Dashboard
  participant O as Orchestrator
  participant B as Bot_SDK
  participant C as Chromium
  participant CA as CloudAgent

  U->>UI: task plus constraints
  UI->>O: send
  O->>B: agent.send
  B->>C: computer_use if site has no MCP
  alt needs 2FA or password
    B->>UI: takeover request
    U->>C: complete login
    U->>UI: resume
  end
  alt consequential action
    B->>UI: approval card
    U->>UI: allow once or deny
  end
  opt coding deliverable
    B->>CA: spawn cloud agent
    CA-->>B: PR or branch
  end
  B-->>UI: stream plus result
```

## MVP (фаза 1) — достаточно, чтобы пользоваться каждый день

1. Sign in with Cursor, список моделей, дефолт + override на бота.
2. CRUD ботов, 1:1 чат, стрим текста и tool events.
3. Общий persistent-браузер: navigate/click/type/screenshot, headed-окно, Take control / Resume.
4. Approval cards для write-действий браузера и «отправка/публикация».
5. Handoff Coordinator → Operator/Researcher/Coder.
6. Coder: spawn Cloud Agent по URL репо (настройка в Settings) и показать статус/ссылку.
7. Shared workspace-папка на диске для файлов, которые боты кладут как артефакты.

Вне скоупа фазы 1: мобильное приложение, Electron, Teach-by-demo, event triggers Slack/GitHub, 50-ботовый marketplace, Firecracker, iOS-синк.

## Фаза 2

- Group chats, `@`, реакции/треды.
- Skills + test-run routines по расписанию (пока хост включён).
- Подключение MCP (Gmail/Calendar/Notion) после OAuth в Cursor.
- Память роли (факты/предпочтения), отдельно от сырого транскрипта.
- Always Allow / Require Approval правила (узкие, как в Grok Bot Auto-review).
- Уведомления Windows, когда нужен takeover.

## Риски и ограничения (зафиксировать в продукте)

- Пока ПК спит — локальные боты и браузер стоят. Cloud Agent для кода может работать без вас; веб-оператор — нет. Always-on мини-ПК — эволюция гибрида, не MVP.
- Cookies на диске = ключи от аккаунтов. Шифрование профиля покоя, отдельный Windows-пользователь по желанию, не коммитить `data/`.
- Один общий профиль = все боты видят все сессии. Не использовать ботов как изоляцию; для жёсткой изоляции — второй PAIT-профиль или второй OS user.
- ToS сайтов и Cursor SDK: автоматизация залогиненного веба только на **ваших** аккаунтах; captcha/2FA только руками.
- Usage идёт в Cursor (local + cloud runs). В Settings показывать выбранную модель и `run.id` для разбора в дашборде Cursor.

## Порядок реализации

Сначала каркас: `apps/web` + orchestrator + SQLite + cursor-bridge (логин, `models.list`, один local `Agent.prompt` «hello»). Затем computer-пакет и одно headed-окно с persistent profile. Затем именованные боты и approvals. Затем handoff и cloud spawn. После каждого среза — проверка в браузере дашборда: логин, смена модели, задача с реальным залогиненным сайтом, takeover, deny/allow, делегирование кода.

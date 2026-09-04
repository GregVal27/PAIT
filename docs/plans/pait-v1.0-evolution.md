---
name: PAIT v1.0 evolution
overview: "Дописать конкурентный разбор в существующий canvas и зафиксировать там же дорожную карту до shareable v1.0: логин, изоляция ботов, бюджет — без клона облачного Grok Bot."
todos:
  - id: canvas-analogs
    content: "Добавить в canvas вкладку Аналоги: сравнение Grok Bot, ChatGPT Agent, Claude Cowork, Manus, Comet, Lindy, OpenClaw, Dust и список жестов к заимствованию"
    status: completed
  - id: canvas-v1
    content: "Добавить вкладку v1.0: DoD shareable, вехи A/В/C, out-of-scope; обновить Коротко и Чего не добавлять"
    status: completed
isProject: false
---

# PAIT v1.0: аналоги и эволюция

Источник правды остаётся [pait-product-review.canvas.tsx](C:\Users\Admin_Gosha\.cursor\projects\c-Cursor-PAIT\canvases\pait-product-review.canvas.tsx). После подтверждения в canvas появятся вкладки **Аналоги** и **v1.0**. Код продукта на этом шаге не пишем: только документ.

v1.0 вы выбрали как **shareable**: другого человека можно посадить за этот Windows-ПК (логин, изоляция ботов, бюджет). Это не облачный always-on и не мобильный клиент.

## Что украсть у публичных продуктов

Не копировать архитектуру (Firecracker, свой браузер, WhatsApp-шлюз). Забирать **жесты**, без которых PAIT не отдают другому человеку.

```mermaid
flowchart LR
  subgraph steal [Жесты]
    stop[Stop_и_статус]
    task[Задача_не_чат]
    hitl[HITL_и_черновик]
    audit[Журнал_и_бюджет]
    iso[Граница_бота]
  end
  subgraph keep [Уже сильнее Grok]
    profiles[Профиль_Chrome_на_бота]
    local[Сессии_на_этом_ПК]
    cursor[Модели_Cursor]
  end
  steal --> v1[PAIT_v1]
  keep --> v1
```

- **Grok Bot** ([overview](https://docs.x.ai/grok-bot/overview), [skills/routines](https://docs.x.ai/grok-bot/skills-routines-and-automations), [approvals](https://docs.x.ai/grok-bot/approvals-security-and-privacy)): именованные боты, `/` skill, `@` упоминания, Allow once / Always allow / Require, takeover на 2FA, Cloud Agent для кода. Украсть: статус «думает / кликает / ждёт вас», карточки tool-use в чате, skill из успешного прогона, routine после test-run, event-trigger (не только cron), журнал действий, пауза сценариев после долгого отсутствия. Не красть: один общий компьютер на аккаунт (у PAIT профили уже **раздельны** — это преимущество для shareable), мобильный тонкий клиент, Teach-by-demo до стабильного транскрипта кликов.
- **ChatGPT Agent / бывший Atlas**: отдельный браузер агента vs ваш Chrome; logged-in / logged-out; пауза на чувствительных сайтах; инструкции агента. Украсть: явный режим «свой профиль бота» vs «чистая сессия»; Stop = закрыть вкладку по смыслу; не подключаться к повседневному Chrome по CDP.
- **Claude Cowork**: сначала коннектор, потом встроенный браузер, экран — last resort; permission на каждое приложение; десктоп должен быть awake. Украсть: лестница инструментов (MCP → Playwright → headed окно); Stop на любом шаге. Не красть: управление всем рабочим столом Windows.
- **Manus**: задача как объект, live replay, артефакты-файлы, pause, Team credits, Browser Operator с grant на сессию. Украсть: карточка задачи, панель `data/workspace`, replay before/after, пул/лимит кредитов на пользователя.
- **Perplexity Comet**: assistant vs agent vs computer; цитаты; лестница прав; лимиты запросов в enterprise. Украсть: режимы «только читать страницу» / «кликать»; видимый счётчик квоты.
- **Lindy**: confirmation на side-effect, email/Slack на approval, Gmail draft-before-send, триггеры event + timer. Украсть: «сначала черновик», approval не только в рельсе, event-wake (почта/MCP), не только интервал.
- **OpenClaw**: gateway с token/password, изолированный `agentDir`, sandbox, каналы. Украсть: auth на control plane (сейчас [server.ts](C:\Cursor\PAIT\packages\orchestrator\src\server.ts) открыт на `:8787`), изоляция workspace/auth на агента. Не красть: WhatsApp как основной UI v1.0.
- **Dust**: shared knowledge с permission awareness. Украсть позже: память/skills не торчат между пользователями.

Уникальность PAIT, которую v1.0 должен **усилить**, а не стереть: компьютер ваш; **отдельный Chromium на бота**; мозг — токены Cursor; код — Cloud Agent, не git в профиле почты.

## Определение готового v1.0

Другой человек логинится, видит своих ботов, не читает чужие cookies/чаты, упирается в бюджет, а не в сюрприз счёта Cursor. Операторский цикл замкнут: задача → видно что делает бот → Stop / approval / takeover → артефакт или отказ. API без сессии не отдаёт данные.

Сознательно вне v1.0: Teach-by-demo, мобильный Dispatch, параллельный `@everyone`, маркетплейс, обход капчи, CDP в личный Chrome, Firecracker always-on.

## Три вехи внутри документа (не отдельные репозитории)

Порядок жёсткий: без A нельзя честно шарить (человек не поймёт, жив ли бот); без B нельзя шарить вообще; C делает продукт «командой», а не чатом.

**A — Пульт, которому верят** (закрыть долг [вкладки now](C:\Users\Admin_Gosha\.cursor\projects\c-Cursor-PAIT\canvases\pait-product-review.canvas.tsx))

- Stop / Cancel на run + lock computer.
- Статус: думает / кликает / ждёт вас / готов.
- Липкая полоса «нужен человек» (approval + takeover).
- Markdown + карточки tool-use; new chat / архив; удалить бота.
- Рельс вкладками: Computer | Approvals | Политика.
- Headed Chromium для 2FA (JPEG остаётся наблюдением). Watch mode: кадр, когда модель зовёт `browser_*`.

**B — Можно отдать человеку** (ваш критерий v1.0)

- Логин UI + сессия на API (`Authorization`), CORS не равен «открыто всем».
- Бот = граница: профиль Chrome, `data/workspace/{botId}`, memories/skills enablement не протекают; handoff `message_bot` без чужих cookies.
- Шифрование профилей в покое (DPAPI) — cookies это ключи от почты.
- Бюджет: лимит прогонов/дня на бота и на пользователя; стоп с причиной в чате; ссылка на model/run в Cursor.
- Журнал действий (кто, какой бот, tool, host, allow/deny) — без этого шаринг слепой.
- Один процесс оркестратора + понятный вход (не «открой :8787 и увидь Cannot GET /» — лендинг уже есть).

**C — Цикл сделал → skill → сценарий**

- «Сохранить как skill» из последнего успешного прогона; test-run обязан остановиться на approval.
- Event-trigger (узкий: письмо / MCP), quiet hours, догон после сна ПК.
- Draft-before-send; тост Allow/Deny/Открыть окно.
- Карточка задачи (цель, источники, нельзя без approval, сдать).
- Панель артефактов. Реакции как статус задачи в следующий промпт, не закладки на своих пузырях.

## Правки canvas (единственная работа после Approve)

Файл: [pait-product-review.canvas.tsx](C:\Users\Admin_Gosha\.cursor\projects\c-Cursor-PAIT\canvases\pait-product-review.canvas.tsx). Только `cursor/canvas`, без эмодзи и таблиц-стен.

- Добавить pills **Аналоги** и **v1.0**.
- Аналоги: таблица продукт / компьютер / команда / что взять / чего не брать; callout «Grok шарит один VM — PAIT уже нет».
- v1.0: DoD shareable, три вехи TodoList, явный out-of-scope.
- Обновить «Коротко» и блок «Чего не добавлять»: логин/изоляция/бюджет теперь цель v1.0, не «потом».
- Подпись источника: публичные доки на сентябрь 2026 (Grok Bot, Cowork, Manus, Comet, Lindy, OpenClaw) + репозиторий PAIT.

План-файл `pait_grok_analog_*.plan.md` не трогаем.

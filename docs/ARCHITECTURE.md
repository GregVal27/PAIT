# PAIT — устройство

## Один хост, тонкие клиенты

Всё состояние живёт на **одной** Windows-машине: SQLite (`data/pait.db`), профили Chrome, Playwright, ключи провайдеров, оркестратор. Браузер на другом ПК или телефон открывают дашборд (`:5173`) и ходят в API (`:8787`) как тонкие клиенты. Сессии и cookies ботов не переезжают.

Поэтому **нельзя** скопировать репозиторий и `%LOCALAPPDATA%\PAIT` на второй компьютер и запустить вторую копию: два процесса будут ходить в одну почту с рассинхроном cookies. Выделенный мини-ПК или VPS — следующий этап, не этот.

Сон хоста останавливает команду.

## Процессы на хосте

```
оркестратор :8787  →  Provider Registry:
                         • Cursor SDK (локальный агент + Cloud Agent) — по умолчанию
                         • Google Antigravity: IDE (Google AI Pro) или Gemini API (ключ AI Studio)
                         • CloudCode (Vertex AI / Cloud Code)
                         • ZCode (DeepSeek R1 / ZCode reasoning)
                   →  Playwright Chromium (профиль на бота)
                   →  MCP (включённые серверы)
Vite UI :5173      →  прокси /api на оркестратор
Telegram           →  long poll к Bot API, те же approvals/чат
```

LAN: Vite `host: true`, оркестратор `0.0.0.0` если включено «слушать LAN». Аутентификация обязательна, когда клиент не localhost. Из интернета — туннель на хосте (Cloudflare Tunnel, обратный SSH/rathole на VPS, AmneziaWG), не проброс портов роутера и не встроенный VPN.

## Данные

- SQLite: боты (`provider`, `model_id`, `cursor_agent_id`), чаты (`conversations.reply_style`, `cursor_agent_id`, `messages.conversation_id`), approvals, skills, рутины, `mcp_servers`, `run_usage` (`provider`). У личного чата в `conversations.cursor_agent_id` лежит id сессии агента, чтобы «Новый чат» / возврат в архив переключали агента, а не только ленту.
- Профили Chrome: `%LOCALAPPDATA%\PAIT\chrome-profile\{botId}`, на диске могут шифроваться DPAPI (`vault`).
- Рабочие каталоги ботов под `data/` — артефакты и cwd локального агента.
- Runtime-скиллы в `data/skills/*.md` — не часть git.

## Браузер: JPEG и headed

Playwright `launchPersistentContext` на профиль бота. В UI — JPEG текущей страницы (смотреть). **Взять управление** перезапускает тот же persistent-профиль уже headed (Playwright не переключает headless→окно на месте) и возвращает URL вкладок, затем ставит takeover: инструменты `browser_*` ждут Resume. Это не стрим рабочего стола Windows и не панель вкладок Chrome в дашборде.

Полный стрим стола на VPS зафиксирован как следующий этап после выделенного хоста.

## Мульти-провайдерная система агентов (Provider Registry)

PAIT поддерживает переключение между AI-провайдерами через `packages/cursor-bridge` (`registry.ts` + адаптеры `antigravity.ts`, `cursor.ts`, `cloudcode.ts`, `zcode.ts`):

- **Google Antigravity**: Gemini 3.8 / 3.7 / 3.6 Flash, Gemini 3.1 Pro, Gemini 3.5 Flash-Lite. Сначала локальный `language_server` (подписка Google AI Pro в IDE), иначе REST AI Studio. Поток мыслей (`thoughts`), те же custom tools PAIT.
- **Cursor SDK**: модели аккаунта (Composer, Grok, …), Cloud Agent (роль coder) в настроенный git-репозиторий.
- **CloudCode**: агент Google Cloud Code / Vertex AI.
- **ZCode**: DeepSeek R1, ZCode v3, ZCode Coder.
- **Расширяемость**: `registerProvider(new CustomAgentProvider())`.

У бота `provider`: `default` (роутер по `model_id` и префиксу `cursor:` / `antigravity:` / …) или явный id. Глобальный `activeProvider` в settings — запасной, по умолчанию `cursor`.

Переключение возможно глобально (Настройки → AI Провайдеры) и у конкретного бота.

Usage (`Run.usage` / `Agent.getUsage`) пишется в `run_usage`. Если провайдер ничего не прислал, в UI «нет данных», лимит токенов в этот день не врёт нулями.

OAuth коннекторов Cursor привязан к `~/.cursor/mcp.json`; PAIT читает конфиг, но не подменяет логин в IDE.

## Документы в репозитории

- [README.md](../README.md) — вход.
- [CHANGELOG.md](../CHANGELOG.md) — версии.
- [USER.md](USER.md) — как пользоваться.
- Планы (копии, оригинал в Cursor Plans): [plans/pait-grok-analog.md](plans/pait-grok-analog.md), [plans/pait-v1.0-evolution.md](plans/pait-v1.0-evolution.md).
- Обзорный canvas остаётся в папке Cursor IDE (`canvases/`), в git его нет.

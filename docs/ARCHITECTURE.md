# PAIT — устройство

## Один хост, тонкие клиенты

Всё состояние живёт на **одной** Windows-машине: SQLite (`data/pait.db`), профили Chrome, Playwright, ключ Cursor, оркестратор. Браузер на другом ПК или телефон открывают дашборд (`:5173`) и ходят в API (`:8787`) как тонкие клиенты. Сессии и cookies ботов не переезжают.

Поэтому **нельзя** скопировать репозиторий и `%LOCALAPPDATA%\PAIT` на второй компьютер и запустить вторую копию: два процесса будут ходить в одну почту с рассинхроном cookies. Выделенный мини-ПК или VPS — следующий этап, не этот.

Сон хоста останавливает команду.

## Процессы на хосте

```
оркестратор :8787  →  Cursor SDK (локальный агент + Cloud Agent)
                   →  Playwright Chromium (профиль на бота)
                   →  MCP (включённые серверы)
Vite UI :5173      →  прокси /api на оркестратор
Telegram           →  long poll к Bot API, те же approvals/чат
```

LAN: Vite `host: true`, оркестратор `0.0.0.0` если включено «слушать LAN». Аутентификация обязательна, когда клиент не localhost. Из интернета — туннель на хосте (Cloudflare Tunnel, обратный SSH/rathole на VPS, AmneziaWG), не проброс портов роутера и не встроенный VPN.

## Данные

- SQLite: боты, чаты (`conversations` + `messages.conversation_id`), approvals, skills, рутины, `mcp_servers`, `run_usage`. У личного чата в `conversations.cursor_agent_id` лежит id сессии Cursor, чтобы «Новый чат» / возврат в архив переключали агента, а не только ленту.
- Профили Chrome: `%LOCALAPPDATA%\PAIT\chrome-profile\{botId}`, на диске могут шифроваться DPAPI (`vault`).
- Рабочие каталоги ботов под `data/` — артефакты и cwd локального агента.
- Runtime-скиллы в `data/skills/*.md` — не часть git.

## Браузер: JPEG и headed

Playwright `launchPersistentContext` на профиль бота. В UI — JPEG текущей страницы (смотреть). **Взять управление** перезапускает тот же persistent-профиль уже headed (Playwright не переключает headless→окно на месте) и возвращает URL вкладок, затем ставит takeover: инструменты `browser_*` ждут Resume. Это не стрим рабочего стола Windows и не панель вкладок Chrome в дашборде.

Полный стрим стола на VPS зафиксирован как следующий этап после выделенного хоста.

## Cursor SDK и MCP

Локальный агент: `Agent.create` / `resume` с `customTools` PAIT и `mcpServers` только для **включённых** серверов. Каталог моделей и списание токенов — аккаунт ключа. Cloud Agent (роль coder) идёт в настроенный git-репозиторий, не в локальный браузер.

Usage (`Run.usage` / `Agent.getUsage`) пишется в `run_usage`. Если SDK ничего не прислал, в UI «нет данных», лимит токенов в этот день не врёт нулями.

OAuth коннекторов Cursor привязан к `~/.cursor/mcp.json`; PAIT читает конфиг, но не подменяет логин в IDE.

## Документы в репозитории

- [README.md](../README.md) — вход.
- [USER.md](USER.md) — как пользоваться.
- Планы (копии, оригинал в Cursor Plans): [plans/pait-grok-analog.md](plans/pait-grok-analog.md), [plans/pait-v1.0-evolution.md](plans/pait-v1.0-evolution.md).
- Обзорный canvas остаётся в папке Cursor IDE (`canvases/`), в git его нет.

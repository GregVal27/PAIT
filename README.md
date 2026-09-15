# PAIT — персональная AI-команда

Версия **1.2.0**.

PAIT (Personal AI Team) — именованные боты на **одном Windows-хосте**: чат, свой Chromium на каждого бота, подтверждения, Cloud Agent для кода. Дашборд в браузере, не отдельное приложение.

Агенты ходят в **сеть провайдеров**. По умолчанию — **Cursor**; Antigravity, CloudCode и ZCode подключаются рядом. Модель в шапке чата или у бота направляет запрос к нужному бэкенду.

- **Cursor** — Composer, Grok, Cloud Agent для PR
- **Google Antigravity** — Gemini 3.8 / 3.7 / 3.6 Flash, Gemini 3.1 Pro, Gemini 3.5 Flash-Lite. С открытым IDE — квота Google AI Pro; без IDE — ключ AI Studio
- **CloudCode** — Vertex AI / Cloud Code
- **ZCode** — DeepSeek R1 и coder-модели

Другие ПК и телефон — тонкие клиенты к этому хосту. Не копируйте папку проекта и профили Chrome на второй компьютер: получатся два независимых Веги в одном почтовом ящике.

Что вошло в 1.2.0 и раньше — в [CHANGELOG.md](CHANGELOG.md). Как пользоваться: [docs/USER.md](docs/USER.md). Устройство: [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md).

## Запуск

Нужен Node 22+ (в репозитории может лежать портативный `.tools/nodejs`). Из корня:

```powershell
.\scripts\dev.ps1
```

- UI: http://127.0.0.1:5173
- API: http://127.0.0.1:8787

Остановка: Ctrl+C в том же окне, затем снова `.\scripts\dev.ps1`. `tsx` оркестратор не подхватывает правки на лету.

Первый вход: пароль оператора. Настройки → **AI Провайдеры**: ключ Cursor («Войти через Cursor») и при необходимости Antigravity. Токены Cursor списываются с [cursor.com/dashboard](https://cursor.com/dashboard).

## С другого компьютера

В одной сети: IPv4 хоста (`ipconfig`) → `http://192.168.x.x:5173`. Брандмауэр: входящие TCP **5173** и **8787**.

Через интернет Tailscale из РФ часто не работает. Не пробрасывайте порты на роутер. Практичные пути: **Cloudflare Tunnel**, **VPS + обратный туннель** (SSH/`rathole`) или **AmneziaWG** на своём VPS — подробно в [docs/USER.md](docs/USER.md#telegram-и-доступ-с-другого-пк).

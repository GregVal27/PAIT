import { useEffect, useState, type ReactNode } from "react";
import { api } from "./api";
import { notify } from "./feedback";
import type {
  ApprovalPreset,
  CursorStatus,
  McpServer,
  ModelInfo,
  PublicSettings,
  UsageRange,
  UsageSnapshot,
} from "./types";

type Tab = "team" | "mcp" | "limits" | "access";

function CheckRow({
  checked,
  onChange,
  label,
  hint,
}: {
  checked: boolean;
  onChange: (v: boolean) => void;
  label: string;
  hint: string;
}) {
  return (
    <div className="check-row">
      <label>
        <input type="checkbox" checked={checked} onChange={(e) => onChange(e.target.checked)} />
        <span>{label}</span>
      </label>
      <p className="check-hint">{hint}</p>
    </div>
  );
}

function tokensCell(tokens: number | null, known: boolean): string {
  if (!known || tokens == null) return "нет данных от Cursor";
  return tokens.toLocaleString("ru");
}

export function SettingsModal({
  settings,
  models,
  cursor,
  onClose,
  onSave,
  onCursor,
}: {
  settings: PublicSettings;
  models: ModelInfo[];
  cursor?: CursorStatus;
  onClose: () => void;
  onSave: (s: PublicSettings) => void;
  onCursor: (c: CursorStatus) => void;
}) {
  const [tab, setTab] = useState<Tab>("team");
  const [apiKey, setApiKey] = useState("");
  const [defaultModel, setDefaultModel] = useState(settings.defaultModel);
  const [cloudRepoUrl, setCloudRepoUrl] = useState(settings.cloudRepoUrl);
  const [cloudStartingRef, setCloudStartingRef] = useState(settings.cloudStartingRef);
  const [autoCreatePR, setAutoCreatePR] = useState(settings.autoCreatePR);
  const [approvalPreset, setApprovalPreset] = useState<ApprovalPreset>(settings.approvalPreset || "trust");
  const [notifyTakeover, setNotifyTakeover] = useState(settings.notifyTakeover !== false);
  const [listenLan, setListenLan] = useState(settings.listenLan !== false);
  const [publicUrl, setPublicUrl] = useState(settings.publicUrl || "");
  const [headedOnTakeover, setHeadedOnTakeover] = useState(settings.headedOnTakeover !== false);
  const [watchBrowser, setWatchBrowser] = useState(settings.watchBrowser !== false);
  const [dailyRunLimitUser, setDailyRunLimitUser] = useState(settings.dailyRunLimitUser ?? 40);
  const [dailyRunLimitBot, setDailyRunLimitBot] = useState(settings.dailyRunLimitBot ?? 15);
  const [dailyTokenLimitUser, setDailyTokenLimitUser] = useState(settings.dailyTokenLimitUser ?? 0);
  const [dailyTokenLimitBot, setDailyTokenLimitBot] = useState(settings.dailyTokenLimitBot ?? 0);
  const [telegramBotToken, setTelegramBotToken] = useState("");
  const [telegramAllowFrom, setTelegramAllowFrom] = useState(settings.telegramAllowFrom || "");
  const [notifyTelegramApprovals, setNotifyTelegramApprovals] = useState(
    settings.notifyTelegramApprovals !== false,
  );
  const [quietHoursStart, setQuietHoursStart] = useState(settings.quietHoursStart || "23:00");
  const [quietHoursEnd, setQuietHoursEnd] = useState(settings.quietHoursEnd || "07:00");
  const [mcpServers, setMcpServers] = useState<McpServer[]>([]);
  const [mcpHint, setMcpHint] = useState("");
  const [mcpName, setMcpName] = useState("");
  const [mcpCommand, setMcpCommand] = useState("");
  const [mcpArgs, setMcpArgs] = useState("");
  const [mcpUrl, setMcpUrl] = useState("");
  const [range, setRange] = useState<UsageRange>("day");
  const [usage, setUsage] = useState<UsageSnapshot>();
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState("");
  const [status, setStatus] = useState<CursorStatus | undefined>(cursor);

  function refreshMcp() {
    return api.mcp().then((m) => {
      setMcpServers(m.servers);
      setMcpHint(m.hint);
    });
  }

  useEffect(() => {
    void api.cursorStatus().then((s) => {
      setStatus(s);
      onCursor(s);
    });
    void refreshMcp();
  }, [onCursor]);

  useEffect(() => {
    if (tab !== "limits") return;
    void api.usage(range).then(setUsage).catch(() => undefined);
  }, [tab, range]);

  async function save() {
    setBusy(true);
    try {
      const s = await api.saveSettings({
        apiKey: apiKey || undefined,
        defaultModel,
        cloudRepoUrl,
        cloudStartingRef,
        autoCreatePR,
        approvalPreset,
        notifyTakeover,
        listenLan,
        publicUrl,
        headedOnTakeover,
        watchBrowser,
        dailyRunLimitUser,
        dailyRunLimitBot,
        dailyTokenLimitUser,
        dailyTokenLimitBot,
        telegramBotToken: telegramBotToken || undefined,
        telegramAllowFrom,
        notifyTelegramApprovals,
        quietHoursStart,
        quietHoursEnd,
      });
      onSave(s);
      const next = await api.cursorStatus();
      setStatus(next);
      onCursor(next);
      notify("ok", "Настройки сохранены");
      onClose();
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      setMsg(message);
      notify("err", message);
    } finally {
      setBusy(false);
    }
  }

  const tabs: Array<[Tab, string]> = [
    ["team", "Команда"],
    ["mcp", "MCP"],
    ["limits", "Лимиты"],
    ["access", "Доступ"],
  ];

  let body: ReactNode;
  if (tab === "team") {
    body = (
      <>
        <div className={`conn-badge ${status?.connected ? "ok" : "bad"}`}>
          <span className={`status-dot ${status?.connected ? "on" : ""}`} />
          <div>
            <b>{status?.connected ? "Подключение успешно" : "Нет подтверждённого подключения"}</b>
            <p className="muted" style={{ margin: "4px 0 0" }}>
              {status?.connected
                ? [status.email, status.name, status.keyName].filter(Boolean).join(" · ") ||
                  "Cursor.me() ответил"
                : status?.error ||
                  (settings.hasApiKey
                    ? "Ключ сохранён, но Cursor его не подтвердил"
                    : "Войдите через Cursor или вставьте ключ")}
            </p>
          </div>
        </div>
        <div className="field">
          <label>Ключ Cursor. С него списываются токены аккаунта</label>
          <input
            type="password"
            value={apiKey}
            placeholder={settings.hasApiKey ? settings.apiKeyPreview : "cursor_…"}
            onChange={(e) => setApiKey(e.target.value)}
          />
        </div>
        <div className="field">
          <label>Модель по умолчанию для новых ботов</label>
          <select value={defaultModel} onChange={(e) => setDefaultModel(e.target.value)}>
            {(models.length ? models : [{ id: defaultModel, displayName: defaultModel }]).map((m) => (
              <option key={m.id} value={m.id}>
                {m.displayName}
              </option>
            ))}
          </select>
        </div>
        <div className="field">
          <label>Репозиторий для Cloud Agent (URL git)</label>
          <input
            value={cloudRepoUrl}
            onChange={(e) => setCloudRepoUrl(e.target.value)}
            placeholder="https://github.com/org/repo"
          />
        </div>
        <div className="field">
          <label>Ветка в git, с которой Cloud Agent начинает</label>
          <input
            value={cloudStartingRef}
            onChange={(e) => setCloudStartingRef(e.target.value)}
            placeholder="main"
          />
          <p className="check-hint">Обычно main. Cloud Agent ответвляется от этой точки.</p>
        </div>
        <CheckRow
          checked={autoCreatePR}
          onChange={setAutoCreatePR}
          label="Сразу открывать pull request, когда код готов"
          hint="Если выключить — останется только ветка, без PR."
        />
        <div className="field">
          <label>Когда спрашивать</label>
          <select
            value={approvalPreset}
            onChange={(e) => setApprovalPreset(e.target.value === "strict" ? "strict" : "trust")}
          >
            <option value="trust">Доверяю команде</option>
            <option value="strict">Спрашивать чаще</option>
          </select>
          <p className="check-hint">
            {approvalPreset === "trust"
              ? "Стоп только на отправке письма/публикации, пароле/2FA и явном запросе бота. Обычные клики и Enter в поиск — без паузы."
              : "Как раньше: RISK-клики, отправка формы, Cloud Agent — плюс правила Always allow / Require."}
          </p>
        </div>
        <CheckRow
          checked={notifyTakeover}
          onChange={setNotifyTakeover}
          label="Уведомления Windows при takeover и approval"
          hint="Тост на хосте, когда боту нужен человек."
        />
        <CheckRow
          checked={headedOnTakeover}
          onChange={setHeadedOnTakeover}
          label="Настоящее окно Chromium на этом ПК при «Взять управление»"
          hint="Нужно для вкладок, пароля и 2FA. В дашборде по-прежнему JPEG страницы."
        />
        <CheckRow
          checked={watchBrowser}
          onChange={setWatchBrowser}
          label="Обновлять кадр страницы, пока бот кликает"
          hint="Смотреть можно без takeover. Управление — отдельной кнопкой."
        />
      </>
    );
  } else if (tab === "mcp") {
    body = (
      <>
        <p className="muted">{mcpHint}</p>
        {mcpServers.length === 0 ? (
          <p className="muted">Пока пусто. Подключите плагин в Cursor или добавьте свой сервер ниже.</p>
        ) : (
          <ul className="mcp-list">
            {mcpServers.map((s) => (
              <li key={s.name} className="mcp-row">
                <label>
                  <input
                    type="checkbox"
                    checked={s.enabled !== false}
                    onChange={(e) => {
                      void api
                        .setMcpEnabled(s.name, e.target.checked)
                        .then(() => refreshMcp())
                        .catch((err: Error) => notify("err", err.message));
                    }}
                  />
                  <b>{s.name}</b>
                </label>
                <span className="muted">
                  {s.source === "custom" ? "свой" : "Cursor"} · {s.command || s.url || s.kind || s.source}
                </span>
                {s.source === "custom" ? (
                  <button
                    className="ghost"
                    onClick={() => {
                      void api
                        .deleteMcp(s.name)
                        .then(() => refreshMcp())
                        .catch((err: Error) => notify("err", err.message));
                    }}
                  >
                    Удалить
                  </button>
                ) : null}
              </li>
            ))}
          </ul>
        )}
        <h3 className="settings-sub">Добавить свой</h3>
        <div className="field">
          <label>Имя</label>
          <input value={mcpName} onChange={(e) => setMcpName(e.target.value)} placeholder="my-server" />
        </div>
        <div className="field">
          <label>Команда (stdio)</label>
          <input value={mcpCommand} onChange={(e) => setMcpCommand(e.target.value)} placeholder="npx" />
        </div>
        <div className="field">
          <label>Аргументы через пробел</label>
          <input value={mcpArgs} onChange={(e) => setMcpArgs(e.target.value)} placeholder="-y @scope/mcp" />
        </div>
        <div className="field">
          <label>Или URL (http / sse)</label>
          <input value={mcpUrl} onChange={(e) => setMcpUrl(e.target.value)} placeholder="https://…" />
        </div>
        <button
          className="ghost"
          disabled={busy || !mcpName.trim() || (!mcpCommand.trim() && !mcpUrl.trim())}
          onClick={() => {
            setBusy(true);
            void api
              .addMcp({
                name: mcpName.trim(),
                command: mcpCommand.trim() || undefined,
                args: mcpArgs.trim() || undefined,
                url: mcpUrl.trim() || undefined,
              })
              .then(() => {
                setMcpName("");
                setMcpCommand("");
                setMcpArgs("");
                setMcpUrl("");
                notify("ok", "Сервер добавлен");
                return refreshMcp();
              })
              .catch((err: Error) => notify("err", err.message))
              .finally(() => setBusy(false));
          }}
        >
          Добавить сервер
        </button>
      </>
    );
  } else if (tab === "limits") {
    body = (
      <>
        <p className="muted">
          {usage?.hint || "Цифры Cursor могут отставать на минуты."}{" "}
          <a href="https://cursor.com/dashboard" target="_blank" rel="noreferrer">
            cursor.com/dashboard
          </a>
        </p>
        <div className="field">
          <label>Интервал</label>
          <select value={range} onChange={(e) => setRange(e.target.value as UsageRange)}>
            <option value="hour">час</option>
            <option value="day">день</option>
            <option value="week">неделя</option>
            <option value="month">месяц</option>
          </select>
        </div>
        <table className="usage-table">
          <thead>
            <tr>
              <th>Бот</th>
              <th>Токены</th>
              <th>Прогоны</th>
            </tr>
          </thead>
          <tbody>
            {(usage?.rows ?? []).map((row) => (
              <tr key={row.botId}>
                <td>{row.name}</td>
                <td>{tokensCell(row.tokens, row.tokensKnown)}</td>
                <td>{row.runs}</td>
              </tr>
            ))}
          </tbody>
          <tfoot>
            <tr>
              <td>Всего</td>
              <td>{tokensCell(usage?.totals.tokens ?? null, Boolean(usage?.totals.tokensKnown))}</td>
              <td>{usage?.totals.runs ?? 0}</td>
            </tr>
          </tfoot>
        </table>
        <div className="field">
          <label>Лимит прогонов / день (все боты)</label>
          <input
            type="number"
            min={0}
            value={dailyRunLimitUser}
            onChange={(e) => setDailyRunLimitUser(Number(e.target.value) || 0)}
          />
          <p className="check-hint">0 — без лимита. Сегодня: {usage?.user ?? "—"}.</p>
        </div>
        <div className="field">
          <label>Лимит прогонов / день (один бот)</label>
          <input
            type="number"
            min={0}
            value={dailyRunLimitBot}
            onChange={(e) => setDailyRunLimitBot(Number(e.target.value) || 0)}
          />
        </div>
        <div className="field">
          <label>Лимит токенов / день (все боты)</label>
          <input
            type="number"
            min={0}
            value={dailyTokenLimitUser}
            onChange={(e) => setDailyTokenLimitUser(Number(e.target.value) || 0)}
          />
          <p className="check-hint">0 — без лимита. Считаем только то, что прислал Cursor SDK.</p>
        </div>
        <div className="field">
          <label>Лимит токенов / день (один бот)</label>
          <input
            type="number"
            min={0}
            value={dailyTokenLimitBot}
            onChange={(e) => setDailyTokenLimitBot(Number(e.target.value) || 0)}
          />
        </div>
      </>
    );
  } else {
    body = (
      <>
        <CheckRow
          checked={listenLan}
          onChange={setListenLan}
          label="Слушать сеть, не только этот компьютер"
          hint="Оркестратор слушает 0.0.0.0. Нужен перезапуск scripts/dev.ps1. Нужно для LAN и для любого туннеля на этот ПК."
        />
        <div className="field">
          <label>Публичный URL дашборда (кнопка в Telegram)</label>
          <input
            value={publicUrl}
            onChange={(e) => setPublicUrl(e.target.value)}
            placeholder="http://192.168.x.x:5173 или https://pait.example.com"
          />
        </div>
        <p className="muted access-note">
          В одной Wi‑Fi: <code>http://IPv4-хоста:5173</code>. Брандмауэр — входящие TCP 5173 и 8787.
          Через интернет не пробрасывайте эти порты на роутер и не копируйте папку проекта на второй ПК.
          Tailscale из РФ часто недоступен. Вместо него: Cloudflare Tunnel; либо VPS + обратный туннель
          (SSH / rathole) с TLS; либо AmneziaWG на своём VPS — тогда снова как LAN. 2FA и headed-окно
          открываются на хосте, не на удалённом экране. Подробности в docs/USER.md.
        </p>
        <div className="field">
          <label>Токен Telegram-бота</label>
          <input
            type="password"
            value={telegramBotToken}
            placeholder={settings.hasTelegramToken ? "задан, вставьте чтобы заменить" : "123:AA…"}
            onChange={(e) => setTelegramBotToken(e.target.value)}
          />
        </div>
        <div className="field">
          <label>Telegram: ваш user id (через запятую)</label>
          <input
            value={telegramAllowFrom}
            onChange={(e) => setTelegramAllowFrom(e.target.value)}
            placeholder="123456789"
          />
        </div>
        <CheckRow
          checked={notifyTelegramApprovals}
          onChange={setNotifyTelegramApprovals}
          label="Approval в Telegram"
          hint="Текст запроса, без скриншотов почты."
        />
        <div className="field">
          <label>Тихие часы (не слать рутины)</label>
          <div className="row">
            <input value={quietHoursStart} onChange={(e) => setQuietHoursStart(e.target.value)} />
            <input value={quietHoursEnd} onChange={(e) => setQuietHoursEnd(e.target.value)} />
          </div>
        </div>
      </>
    );
  }

  return (
    <div className="modal-back" onClick={onClose}>
      <div className="modal settings-modal" onClick={(e) => e.stopPropagation()}>
        <h2>Настройки</h2>
        <div className="settings-tabs">
          {tabs.map(([id, label]) => (
            <button key={id} className={tab === id ? "on" : "ghost"} onClick={() => setTab(id)}>
              {label}
            </button>
          ))}
        </div>
        <div className="settings-body">{body}</div>
        {msg && <p className="muted">{msg}</p>}
        <div className="row">
          <button
            className="ghost"
            disabled={busy}
            onClick={() => {
              setBusy(true);
              void api
                .login()
                .then((r) => {
                  onSave(r.settings);
                  if (r.cursor) {
                    setStatus(r.cursor);
                    onCursor(r.cursor);
                  }
                  setMsg(r.cursor?.connected ? "Вход выполнен, Cursor подтвердил ключ" : "Вход выполнен");
                  notify("ok", r.cursor?.connected ? "Cursor подтвердил ключ" : "Вход выполнен");
                })
                .catch((err: Error) => {
                  setMsg(err.message);
                  notify("err", err.message);
                })
                .finally(() => setBusy(false));
            }}
          >
            Войти через Cursor
          </button>
          <button className="primary" disabled={busy} onClick={() => void save()}>
            Сохранить
          </button>
          <button className="ghost" onClick={onClose}>
            Закрыть
          </button>
        </div>
      </div>
    </div>
  );
}

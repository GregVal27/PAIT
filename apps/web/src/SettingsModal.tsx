import { useEffect, useState, type ReactNode } from "react";
import { api } from "./api";
import { notify } from "./feedback";
import type {
  ApprovalPreset,
  CursorStatus,
  McpServer,
  ModelInfo,
  ProviderInfo,
  PublicSettings,
  UsageRange,
  UsageSnapshot,
} from "./types";
import { ModelSelect, type GeminiLane } from "./ModelSelect";

type Tab = "providers" | "team" | "mcp" | "limits" | "access";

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
  if (!known || tokens == null) return "нет данных";
  return tokens.toLocaleString("ru");
}

export function SettingsModal({
  settings,
  models,
  cursor,
  geminiLane = "api",
  onClose,
  onSave,
  onCursor,
}: {
  settings: PublicSettings;
  models: ModelInfo[];
  cursor?: CursorStatus;
  geminiLane?: GeminiLane;
  onClose: () => void;
  onSave: (s: PublicSettings) => void;
  onCursor: (c: CursorStatus) => void;
}) {
  const [tab, setTab] = useState<Tab>("providers");

  // Providers state
  const [activeProvider, setActiveProvider] = useState(settings.activeProvider || "cursor");
  const [apiKey, setApiKey] = useState("");
  const [antigravityApiKey, setAntigravityApiKey] = useState("");
  const [antigravityEndpoint, setAntigravityEndpoint] = useState(settings.antigravityEndpoint || "");
  const [cloudcodeApiKey, setCloudcodeApiKey] = useState("");
  const [cloudcodeEndpoint, setCloudcodeEndpoint] = useState("");
  const [zcodeApiKey, setZcodeApiKey] = useState("");
  const [zcodeEndpoint, setZcodeEndpoint] = useState("");
  const [defaultModel, setDefaultModel] = useState(settings.defaultModel);
  const [antiStatus, setAntiStatus] = useState<CursorStatus>();
  const [antiNote, setAntiNote] = useState("");
  const [cursorNote, setCursorNote] = useState("");

  // Team & Browser state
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
  const [providerList, setProviderList] = useState<ProviderInfo[]>([]);

  function refreshMcp() {
    return api.mcp().then((m) => {
      setMcpServers(m.servers);
      setMcpHint(m.hint);
    });
  }

  function refreshProviders() {
    return api.providers().then((res) => {
      setProviderList(res.providers);
      const anti = res.providers.find((p) => p.id === "antigravity");
      if (anti?.status) setAntiStatus(anti.status);
    }).catch(() => undefined);
  }

  useEffect(() => {
    void api.cursorStatus().then((s) => {
      setStatus(s);
      onCursor(s);
    });
    refreshProviders();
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
        activeProvider,
        antigravityApiKey: antigravityApiKey || undefined,
        antigravityEndpoint: antigravityEndpoint || undefined,
        cloudcodeApiKey: cloudcodeApiKey || undefined,
        cloudcodeEndpoint: cloudcodeEndpoint || undefined,
        zcodeApiKey: zcodeApiKey || undefined,
        zcodeEndpoint: zcodeEndpoint || undefined,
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
      if (antigravityApiKey) setAntigravityApiKey("");
      if (apiKey) setApiKey("");
      const next = await api.cursorStatus(activeProvider);
      setStatus(next);
      onCursor(next);
      await refreshProviders();
      notify("ok", "Настройки сохранены");
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      setMsg(message);
      notify("err", message);
    } finally {
      setBusy(false);
    }
  }

  async function findAntigravityIde() {
    setBusy(true);
    setAntiNote("Ищу language_server Antigravity…");
    try {
      const res = await api.providers(true);
      setProviderList(res.providers);
      const anti = res.providers.find((p) => p.id === "antigravity");
      if (anti?.status) {
        setAntiStatus(anti.status);
        if (anti.status.route === "ide") {
          const text = anti.status.details || "Antigravity IDE найден. Токены пойдут через Google AI Pro.";
          setAntiNote(text);
          notify("ok", "Antigravity IDE найден");
        } else if (anti.status.connected) {
          const text =
            anti.status.details ||
            "IDE не найден. Сейчас ключ AI Studio (часто Free tier). Откройте Antigravity на этом ПК и нажмите ещё раз.";
          setAntiNote(text);
          notify("err", "IDE не найден");
        } else {
          const text = anti.status.error || "Ни IDE, ни ключ Gemini не отвечают";
          setAntiNote(text);
          notify("err", text);
        }
      }
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      setAntiNote(message);
      notify("err", message);
    } finally {
      setBusy(false);
    }
  }

  async function applyAntigravityKey() {
    const key = antigravityApiKey.trim();
    if (!key) {
      setAntiNote("Вставьте ключ в поле, затем нажмите «Применить ключ».");
      notify("err", "Сначала вставьте ключ");
      return;
    }
    setBusy(true);
    setAntiNote("");
    try {
      const s = await api.saveSettings({
        antigravityApiKey: key,
        antigravityEndpoint: antigravityEndpoint.trim() || undefined,
      });
      onSave(s);
      setAntigravityApiKey("");
      const st = await api.cursorStatus("antigravity");
      setAntiStatus(st);
      refreshProviders();
      if (st.connected) {
        const text = st.details || "Ключ принят. Gemini API отвечает, Antigravity IDE не нужен.";
        setAntiNote(text);
        notify("ok", "Ключ Gemini принят");
      } else {
        const text = st.error || "Ключ сохранён, но Gemini API не ответил";
        setAntiNote(text);
        notify("err", text);
      }
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      setAntiNote(message);
      notify("err", message);
    } finally {
      setBusy(false);
    }
  }

  async function applyCursorKey() {
    const key = apiKey.trim();
    if (!key) {
      setCursorNote("Вставьте ключ Cursor, затем нажмите «Применить ключ».");
      notify("err", "Сначала вставьте ключ");
      return;
    }
    setBusy(true);
    setCursorNote("");
    try {
      const s = await api.saveSettings({ apiKey: key });
      onSave(s);
      setApiKey("");
      const st = await api.cursorStatus("cursor");
      setStatus(st);
      onCursor(st);
      refreshProviders();
      if (st.connected) {
        const text = st.email || st.details || "Ключ Cursor принят";
        setCursorNote(text);
        notify("ok", "Ключ Cursor принят");
      } else {
        const text = st.error || "Ключ сохранён, но Cursor не подтвердил";
        setCursorNote(text);
        notify("err", text);
      }
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      setCursorNote(message);
      notify("err", message);
    } finally {
      setBusy(false);
    }
  }

  const tabs: Array<[Tab, string]> = [
    ["providers", "AI Провайдеры"],
    ["team", "Команда"],
    ["mcp", "MCP"],
    ["limits", "Лимиты"],
    ["access", "Доступ"],
  ];

  // Display all models across providers in mesh network
  const displayModels = models;

  let body: ReactNode;

  if (tab === "providers") {
    body = (
      <>
        <div className="field">
          <label style={{ fontSize: "1.05em", fontWeight: "bold", marginBottom: "4px" }}>
            Сеть AI-провайдеров (Mesh Network)
          </label>
          <p className="muted" style={{ margin: "0 0 10px", fontSize: "0.86em" }}>
            Все подключенные провайдеры работают параллельно в общей сети PAIT. Выбирайте любые модели для ботов или в чате — умный роутер автоматически направит запрос к нужному провайдеру без необходимости ручного переключения.
          </p>
          <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(130px, 1fr))", gap: "8px" }}>
            {[
              { id: "cursor", name: "Cursor", desc: "Grok, Composer, Cloud", connected: providerList.find((p) => p.id === "cursor")?.status?.connected ?? Boolean(status?.connected) },
              { id: "antigravity", name: "⚡ Google Antigravity", desc: "Gemini: IDE (Google AI Pro) или ключ AI Studio", connected: Boolean(providerList.find((p) => p.id === "antigravity")?.status?.connected ?? antiStatus?.connected) },
              { id: "cloudcode", name: "CloudCode", desc: "Vertex AI Code", connected: Boolean(providerList.find((p) => p.id === "cloudcode")?.status?.connected) },
              { id: "zcode", name: "ZCode", desc: "DeepSeek R1 / Coder", connected: Boolean(providerList.find((p) => p.id === "zcode")?.status?.connected) },
            ].map((p) => {
              const selected = activeProvider === p.id;
              return (
                <button
                  key={p.id}
                  type="button"
                  style={{
                    padding: "10px",
                    textAlign: "left",
                    borderRadius: "6px",
                    border: selected ? "2px solid #3cb8a4" : "1px solid rgba(255,255,255,0.15)",
                    background: selected ? "rgba(60,184,164,0.12)" : "rgba(255,255,255,0.03)",
                    color: selected ? "#fff" : "inherit",
                    cursor: "pointer",
                  }}
                  onClick={() => {
                    setActiveProvider(p.id);
                  }}
                >
                  <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between" }}>
                    <span style={{ fontWeight: "bold" }}>{p.name}</span>
                    <span style={{ fontSize: "0.7em", padding: "1px 4px", borderRadius: "3px", background: p.connected ? "#1f7055" : "rgba(255,255,255,0.1)", color: "#fff" }}>
                      {p.connected ? "В сети" : "Выкл"}
                    </span>
                  </div>
                  <div style={{ fontSize: "0.8em", opacity: 0.7, marginTop: "4px" }}>{p.desc}</div>
                </button>
              );
            })}
          </div>
        </div>

        {/* Antigravity Provider Block */}
        <div style={{ marginTop: "16px", padding: "12px", borderRadius: "8px", background: "rgba(255,255,255,0.02)", border: "1px solid rgba(255,255,255,0.08)" }}>
          <h3 style={{ margin: "0 0 8px", display: "flex", alignItems: "center", gap: "8px" }}>
            <span>⚡ Google Antigravity / Gemini</span>
            <span style={{ fontSize: "0.75em", padding: "2px 6px", borderRadius: "4px", background: antiStatus?.connected ? "#1f7055" : "#6e3232", color: "#fff" }}>
              {antiStatus == null
                ? "Проверка"
                : antiStatus.route === "ide"
                  ? "IDE · Google AI Pro"
                  : antiStatus.connected
                    ? "Gemini API"
                    : "Нет ключа"}
            </span>
          </h3>
          <p className="muted" style={{ margin: "0 0 10px", fontSize: "0.88em" }}>
            Подписка Google AI Pro действует в Antigravity / приложении Gemini, не на ключ AI Studio.
            Жёлтый чип «Gemini API» значит, что PAIT не увидел language server и ушёл на ключ.
            Оставьте IDE открытым на этом ПК и нажмите «Найти IDE». Ключ AIza — запасной путь без IDE.
          </p>
          <div className="key-row" style={{ marginBottom: "10px" }}>
            <button type="button" disabled={busy} onClick={() => void findAntigravityIde()}>
              Найти IDE
            </button>
          </div>
          <div className="field">
            <label>Ключ Gemini API</label>
            <div className="key-row">
              <input
                type="password"
                value={antigravityApiKey}
                placeholder={settings.hasAntigravityKey ? settings.antigravityKeyPreview : "AIzaSy…"}
                onChange={(e) => setAntigravityApiKey(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Enter") {
                    e.preventDefault();
                    void applyAntigravityKey();
                  }
                }}
              />
              <button
                type="button"
                className="primary"
                disabled={busy || !antigravityApiKey.trim()}
                onClick={() => void applyAntigravityKey()}
              >
                Применить ключ
              </button>
            </div>
            <p className="check-hint">
              {antiNote ||
                (settings.hasAntigravityKey
                  ? `Сохранён: ${settings.antigravityKeyPreview}`
                  : "Ключ ещё не задан")}
            </p>
          </div>
          <div className="field">
            <label>Пользовательский эндпоинт (опционально)</label>
            <input
              value={antigravityEndpoint}
              placeholder="https://generativelanguage.googleapis.com"
              onChange={(e) => setAntigravityEndpoint(e.target.value)}
            />
          </div>
        </div>

        {/* Cursor Provider Block */}
        <div style={{ marginTop: "16px", padding: "12px", borderRadius: "8px", background: "rgba(255,255,255,0.02)", border: "1px solid rgba(255,255,255,0.08)" }}>
          <h3 style={{ margin: "0 0 8px", display: "flex", alignItems: "center", gap: "8px" }}>
            <span>Cursor Agent SDK</span>
            <span style={{ fontSize: "0.75em", padding: "2px 6px", borderRadius: "4px", background: status?.connected ? "#1f7055" : "#6e3232", color: "#fff" }}>
              {status?.connected ? (status.email || "Подключено") : "Не подключено"}
            </span>
          </h3>
          <div className="field">
            <label>Ключ Cursor API</label>
            <div className="key-row">
              <input
                type="password"
                value={apiKey}
                placeholder={settings.hasApiKey ? settings.apiKeyPreview : "cursor_…"}
                onChange={(e) => setApiKey(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Enter") {
                    e.preventDefault();
                    void applyCursorKey();
                  }
                }}
              />
              <button
                type="button"
                className="primary"
                disabled={busy || !apiKey.trim()}
                onClick={() => void applyCursorKey()}
              >
                Применить ключ
              </button>
            </div>
            <p className="check-hint">
              {cursorNote || (settings.hasApiKey ? `Сохранён: ${settings.apiKeyPreview}` : "Ключ ещё не задан")}
            </p>
          </div>
        </div>

        {/* CloudCode & ZCode Collapsible */}
        <details style={{ marginTop: "16px", padding: "8px 12px", borderRadius: "8px", background: "rgba(255,255,255,0.02)", border: "1px solid rgba(255,255,255,0.08)" }}>
          <summary style={{ cursor: "pointer", fontWeight: "bold" }}>Другие провайдеры (CloudCode, ZCode)</summary>
          <div style={{ marginTop: "12px" }}>
            <h4 style={{ margin: "8px 0" }}>Google CloudCode</h4>
            <div className="field">
              <label>API Key / Токен CloudCode</label>
              <input
                type="password"
                value={cloudcodeApiKey}
                placeholder={settings.hasCloudCodeKey ? "Сохранён" : "Ключ CloudCode..."}
                onChange={(e) => setCloudcodeApiKey(e.target.value)}
              />
            </div>
            <div className="field">
              <label>Эндпоинт CloudCode</label>
              <input
                value={cloudcodeEndpoint}
                placeholder="https://cloudcode.googleapis.com..."
                onChange={(e) => setCloudcodeEndpoint(e.target.value)}
              />
            </div>

            <h4 style={{ margin: "16px 0 8px" }}>ZCode</h4>
            <div className="field">
              <label>API Key ZCode</label>
              <input
                type="password"
                value={zcodeApiKey}
                placeholder={settings.hasZCodeKey ? "Сохранён" : "Ключ ZCode..."}
                onChange={(e) => setZcodeApiKey(e.target.value)}
              />
            </div>
            <div className="field">
              <label>Эндпоинт ZCode</label>
              <input
                value={zcodeEndpoint}
                placeholder="https://api.zcode.ai..."
                onChange={(e) => setZcodeEndpoint(e.target.value)}
              />
            </div>
          </div>
        </details>

        <div className="field" style={{ marginTop: "16px" }}>
          <label>Модель по умолчанию для новых ботов</label>
          <ModelSelect
            value={defaultModel}
            models={displayModels.length ? displayModels : [{ id: defaultModel, displayName: defaultModel }]}
            onChange={setDefaultModel}
            geminiLane={antiStatus?.route === "ide" ? "ide" : geminiLane}
          />
        </div>
      </>
    );
  } else if (tab === "team") {
    body = (
      <>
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
          {usage?.hint || "Статистика прогонов и токенов."}
        </p>
        <div className="row" style={{ margin: "10px 0" }}>
          {(["hour", "day", "week", "month"] as UsageRange[]).map((r) => (
            <button
              key={r}
              className={range === r ? "on" : "ghost"}
              onClick={() => setRange(r)}
            >
              {r === "hour" ? "Час" : r === "day" ? "День" : r === "week" ? "Неделя" : "Месяц"}
            </button>
          ))}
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
          <p className="check-hint">0 — без лимита.</p>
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
          (SSH / rathole) с TLS; либо AmneziaWG на своём VPS — тогда снова как LAN.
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
    <div className="modal-back">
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

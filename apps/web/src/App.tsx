import { useEffect, useMemo, useRef, useState } from "react";
import { api } from "./api";
import { ComputerModal } from "./ComputerModal";
import { Composer } from "./Composer";
import { ToastHost, notify, useActionPulse } from "./feedback";
import { LoginScreen } from "./LoginScreen";
import { MemoryPanel } from "./MemoryPanel";
import { MessageThread } from "./MessageThread";
import { RoutinesPanel } from "./RoutinesPanel";
import { RulesPanel } from "./RulesPanel";
import { SkillsPanel } from "./SkillsPanel";
import { TasksPanel } from "./TasksPanel";
import { ArtifactsPanel } from "./ArtifactsPanel";
import { DEFAULT_INSTRUCTIONS, ROLE_INFO, ROLE_LABEL, ROLE_TITLE, modelSupportsFast } from "./roles";
import type {
  Approval,
  Bot,
  BotActivity,
  BotRole,
  BusEvent,
  ChatMessage,
  ComposerDirectory,
  ComputerStatus,
  CursorStatus,
  Group,
  McpServer,
  ModelInfo,
  PublicSettings,
  Selection,
} from "./types";

export function App() {
  const [bots, setBots] = useState<Bot[]>([]);
  const [groups, setGroups] = useState<Group[]>([]);
  const [selection, setSelection] = useState<Selection>();
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [delta, setDelta] = useState("");
  const [settings, setSettings] = useState<PublicSettings>();
  const [cursor, setCursor] = useState<CursorStatus>();
  const [models, setModels] = useState<ModelInfo[]>([]);
  const [pending, setPending] = useState<Approval[]>([]);
  const [computer, setComputer] = useState<ComputerStatus>();
  const [running, setRunning] = useState<string[]>([]);
  const [shot, setShot] = useState(0);
  const [text, setText] = useState("");
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [newOpen, setNewOpen] = useState(false);
  const [groupOpen, setGroupOpen] = useState(false);
  const [browserBotId, setBrowserBotId] = useState<string>();
  const [previewBotId, setPreviewBotId] = useState<string>();
  const [error, setError] = useState<string>();
  const [busy, setBusy] = useState(false);
  const [descDraft, setDescDraft] = useState("");
  const [descSaved, setDescSaved] = useState("");
  const [routineTick, setRoutineTick] = useState(0);
  const [skillTick, setSkillTick] = useState(0);
  const [memoryTick, setMemoryTick] = useState(0);
  const [rulesTick, setRulesTick] = useState(0);
  const [taskTick, setTaskTick] = useState(0);
  const [activity, setActivity] = useState<Record<string, BotActivity>>({});
  const [railTab, setRailTab] = useState<"computer" | "approvals" | "policy">("computer");
  const [gate, setGate] = useState<"load" | "setup" | "login" | "ok">("load");
  const [usage, setUsage] = useState<{ user: number; limitUser: number; limitBot: number }>();
  const [directory, setDirectory] = useState<ComposerDirectory>();
  const [replyTo, setReplyTo] = useState<ChatMessage>();
  const endRef = useRef<HTMLDivElement>(null);
  const selectionRef = useRef(selection);
  selectionRef.current = selection;
  const action = useActionPulse();

  const selectedBot = selection?.kind === "bot" ? bots.find((b) => b.id === selection.id) : undefined;
  const selectedGroup =
    selection?.kind === "group" ? groups.find((g) => g.id === selection.id) : undefined;
  const computerBotId = previewBotId || selectedBot?.id || selectedGroup?.memberIds[0];
  const computerBot = bots.find((b) => b.id === computerBotId);

  async function refreshBots() {
    const data = await api.bots();
    setBots(data.bots);
    setSelection((sel) => sel ?? (data.bots[0] ? { kind: "bot", id: data.bots[0].id } : undefined));
  }

  async function refreshMessages(sel: Selection) {
    const data =
      sel.kind === "bot" ? await api.messages(sel.id) : await api.groupMessages(sel.id);
    setMessages(data.messages);
    setDelta("");
  }

  useEffect(() => {
    const onAuth = () => setGate((g) => (g === "ok" ? "login" : g));
    window.addEventListener("pait-auth", onAuth);
    void api
      .session()
      .then((s) => setGate(s.authenticated ? "ok" : s.setupRequired ? "setup" : "login"))
      .catch(() => setGate("login"));
    return () => window.removeEventListener("pait-auth", onAuth);
  }, []);

  useEffect(() => {
    if (gate !== "ok") return;
    void (async () => {
      try {
        const [s, g, c, dir, act, use] = await Promise.all([
          api.settings(),
          api.groups().catch(() => ({ groups: [] as Group[] })),
          api.cursorStatus().catch(() => undefined),
          api.composer().catch(() => undefined),
          api.activity().catch(() => ({ activity: [] as BotActivity[] })),
          api.usage().catch(() => undefined),
        ]);
        setSettings(s);
        setGroups(g.groups);
        if (c) setCursor(c);
        if (dir) setDirectory(dir);
        if (use) setUsage(use);
        const map: Record<string, BotActivity> = {};
        for (const a of act.activity) map[a.botId] = a;
        setActivity(map);
        if (!s.hasApiKey) setSettingsOpen(true);
        await refreshBots();
        const ap = await api.approvals();
        setPending(ap.pending);
        const sessions = await api.computerSessions().catch(() => undefined);
        if (sessions) setRunning(sessions.running);
        const params = new URLSearchParams(window.location.search);
        if (params.get("approval")) setRailTab("approvals");
        void api
          .models()
          .then((m) => setModels(m.models))
          .catch((err: Error) => setError(err.message));
      } catch (err) {
        setError(err instanceof Error ? err.message : String(err));
      }
    })();
  }, [gate]);

  useEffect(() => {
    if (!selection) return;
    void refreshMessages(selection);
  }, [selection?.kind, selection?.id]);

  useEffect(() => {
    setReplyTo(undefined);
    if (selection?.kind === "bot") {
      setPreviewBotId(selection.id);
      const bot = bots.find((b) => b.id === selection.id);
      setDescDraft(bot?.description ?? "");
      setDescSaved("");
    } else if (selection?.kind === "group") {
      const group = groups.find((g) => g.id === selection.id);
      const prefer =
        group?.memberIds.find((id) => bots.find((b) => b.id === id)?.role === "operator") ||
        group?.memberIds[0];
      setPreviewBotId(prefer);
    }
  }, [selection?.kind, selection?.id, bots, groups]);

  useEffect(() => {
    if (gate !== "ok") return;
    const es = new EventSource("/api/events", { withCredentials: true });
    es.onmessage = (ev) => {
      const event = JSON.parse(ev.data) as BusEvent;
      const sel = selectionRef.current;
      if (event.type === "message") {
        const m = event.message;
        const match =
          sel?.kind === "bot"
            ? m.botId === sel.id && !m.groupId
            : sel?.kind === "group"
              ? m.groupId === sel.id
              : false;
        if (match) {
          setMessages((prev) => [...prev, { ...m, reactions: m.reactions ?? [], parentId: m.parentId ?? null }]);
          if (m.role === "assistant") setDelta("");
        }
      }
      if (event.type === "delta") {
        const match =
          sel?.kind === "bot"
            ? event.botId === sel.id && !event.groupId
            : sel?.kind === "group"
              ? event.groupId === sel.id
              : false;
        if (match) setDelta((d) => d + event.text);
      }
      if (event.type === "approval") {
        setPending((prev) => {
          if (event.approval.status === "pending") {
            return [...prev.filter((a) => a.id !== event.approval.id), event.approval];
          }
          return prev.filter((a) => a.id !== event.approval.id);
        });
      }
      if (event.type === "computer") {
        const id = event.status.botId;
        if (id) {
          setRunning((prev) =>
            event.status.running
              ? [...new Set([...prev, id])]
              : prev.filter((x) => x !== id),
          );
        }
        if (!id || id === computerBotId) setComputer(event.status);
        setShot((n) => n + 1);
      }
      if (event.type === "activity") {
        setActivity((prev) => ({ ...prev, [event.activity.botId]: event.activity }));
      }
      if (event.type === "tasks") setTaskTick((n) => n + 1);
      if (event.type === "conversations") {
        const sel = selectionRef.current;
        if (sel) void refreshMessages(sel);
      }
      if (event.type === "bots") setBots(event.bots);
      if (event.type === "groups") setGroups(event.groups);
      if (event.type === "routines") setRoutineTick((n) => n + 1);
      if (event.type === "settings") setSettings(event.settings);
      if (event.type === "reaction") {
        setMessages((prev) =>
          prev.map((m) => (m.id === event.messageId ? { ...m, reactions: event.reactions } : m)),
        );
      }
      if (event.type === "skills") {
        setSkillTick((n) => n + 1);
        void api.composer().then(setDirectory).catch(() => undefined);
      }
      if (event.type === "memories") setMemoryTick((n) => n + 1);
      if (event.type === "rules") setRulesTick((n) => n + 1);
      if (event.type === "bots") {
        void api.composer().then(setDirectory).catch(() => undefined);
      }
      if (event.type === "groups") {
        void api.composer().then(setDirectory).catch(() => undefined);
      }
    };
    return () => es.close();
  }, [computerBotId, gate]);

  useEffect(() => {
    endRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [messages, delta]);

  useEffect(() => {
    if (!computerBotId || browserBotId) return;
    void api.computerStatus(computerBotId).then(setComputer).catch(() => undefined);
  }, [computerBotId, browserBotId]);

  useEffect(() => {
    if (!computer?.running || browserBotId) return;
    const t = setInterval(() => setShot((n) => n + 1), 2000);
    return () => clearInterval(t);
  }, [computer?.running, computerBotId, browserBotId]);

  const screenshotUrl = useMemo(() => {
    if (!computer?.running || !computerBotId) return "";
    return `/api/computer/screenshot?botId=${computerBotId}&quality=40&t=${shot}`;
  }, [computer?.running, computerBotId, shot]);

  async function openBrowser(botId: string) {
    setError(undefined);
    const status = await api.openComputer(botId);
    setComputer(status);
    setRunning((prev) => [...new Set([...prev, botId])]);
    setBrowserBotId(botId);
    return status;
  }

  async function resumeBot() {
    if (!computerBotId) {
      notify("err", "Не выбран бот");
      return;
    }
    await action.run("resume", "Resume…", async () => {
      const r = await api.resume(computerBotId);
      if (r.status) setComputer(r.status);
      return r.ok
        ? "Бот снова может кликать"
        : "Takeover не был включён — бот и так мог кликать";
    });
  }

  async function send(payload: { text: string; mentions?: string[]; skillId?: string }) {
    if (!selection || !payload.text.trim()) return;
    setText("");
    setBusy(true);
    setError(undefined);
    const opts = {
      mentions: payload.mentions,
      skillId: payload.skillId,
      parentId: replyTo?.id,
    };
    setReplyTo(undefined);
    try {
      if (selection.kind === "bot") await api.send(selection.id, payload.text, opts);
      else await api.sendGroup(selection.id, payload.text, opts);
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      setError(message);
      notify("err", message);
    } finally {
      setBusy(false);
    }
  }

  const headerName = selectedBot?.name ?? selectedGroup?.name ?? "";
  const headerSub = selectedBot
    ? `${selectedBot.title} · модель ${selectedBot.modelId}${selectedBot.fast ? " · fast" : ""}`
    : selectedGroup
      ? selectedGroup.memberIds
          .map((id) => bots.find((b) => b.id === id)?.name)
          .filter(Boolean)
          .join(" · ")
      : "";

  const waitingBot =
    pending[0] ||
    (computer?.takeover
      ? { id: "takeover", botId: computer.takeoverBotId || computerBotId, summary: computer.takeoverReason }
      : undefined);
  const statusOf = (id?: string) => (id ? activity[id]?.status : undefined);
  const statusLabel = (st?: BotActivity["status"]) =>
    st === "thinking" ? "думает" : st === "clicking" ? "кликает" : st === "waiting" ? "ждёт вас" : "готов";

  if (gate !== "ok") {
    if (gate === "load") return <div className="login-gate">PAIT…</div>;
    return (
      <LoginScreen
        setupRequired={gate === "setup"}
        onDone={() => setGate("ok")}
      />
    );
  }

  return (
    <div className="app">
      <ToastHost />
      {waitingBot && (
        <button
          className="needs-you"
          onClick={() => {
            if (pending[0]) setRailTab("approvals");
            else if (computerBotId)
              void action.run("open", "Открываю окно…", async () => {
                await openBrowser(computerBotId);
                return "Окно открыто";
              });
          }}
        >
          Нужен человек
          {pending[0]
            ? `: ${pending[0].summary}`
            : `: takeover — ${computer?.takeoverReason || "вход / 2FA"}`}
        </button>
      )}
      <div className="app-body">
      <aside className="sidebar">
        <div className="brand">
          <div>
            <h1>PAIT</h1>
            <span>Personal AI Team</span>
          </div>
          <button className="ghost" onClick={() => setSettingsOpen(true)}>
            Настройки
          </button>
        </div>
        <button
          className={`conn-pill ${cursor?.connected ? "on" : "off"}`}
          onClick={() => setSettingsOpen(true)}
        >
          <span className={`status-dot ${cursor?.connected ? "on" : ""}`} />
          {cursor?.connected
            ? `Cursor: ${cursor.email || cursor.name || "подключено"}`
            : "Cursor не подтверждён"}
        </button>
        <div className="section-label">Боты</div>
        <div className="bot-list">
          {bots.map((bot) => (
            <button
              key={bot.id}
              className={
                selection?.kind === "bot" && bot.id === selection.id ? "bot active" : "bot"
              }
              onClick={() => setSelection({ kind: "bot", id: bot.id })}
            >
              <b>
                {statusOf(bot.id) && statusOf(bot.id) !== "ready" && (
                  <span className={`status-dot ${statusOf(bot.id) === "waiting" ? "warn" : "on"}`} />
                )}
                {running.includes(bot.id) && <span className="status-dot on" />}
                {bot.name}
              </b>
              <small>
                {bot.title}
                {statusOf(bot.id) && statusOf(bot.id) !== "ready" ? ` · ${statusLabel(statusOf(bot.id))}` : ""}
              </small>
              <div className="role">{ROLE_LABEL[bot.role]}</div>
            </button>
          ))}
        </div>
        <button className="ghost" onClick={() => setNewOpen(true)}>
          + Новый бот
        </button>
        <div className="section-label">Групповые чаты</div>
        <div className="bot-list short">
          {groups.map((group) => (
            <button
              key={group.id}
              className={
                selection?.kind === "group" && group.id === selection.id ? "bot active" : "bot"
              }
              onClick={() => setSelection({ kind: "group", id: group.id })}
            >
              <b>{group.name}</b>
              <small>
                {group.memberIds
                  .map((id) => bots.find((b) => b.id === id)?.name)
                  .filter(Boolean)
                  .join(", ")}
              </small>
            </button>
          ))}
        </div>
        <button className="ghost" onClick={() => setGroupOpen(true)}>
          + Групповой чат
        </button>
      </aside>

      <main className="chat">
        {selectedBot || selectedGroup ? (
          <>
            <header className="chat-head">
              <div>
                <h2>
                  {headerName}
                  {selectedBot && (
                    <span className="run-status">{statusLabel(statusOf(selectedBot.id))}</span>
                  )}
                </h2>
                <p>
                  {headerSub}
                  {usage ? ` · сегодня ${usage.user}/${usage.limitUser}` : ""}
                </p>
              </div>
              <div className="model-controls">
                {selectedBot && (
                  <>
                    <button
                      className="danger"
                      onClick={() =>
                        void action.run("stop", "Stop…", async () => {
                          await api.stopBot(selectedBot.id);
                          return "Прогон остановлен";
                        })
                      }
                    >
                      Stop
                    </button>
                    <button
                      className="ghost"
                      onClick={() =>
                        void action.run("newchat", "Новый чат…", async () => {
                          await api.newChat("bot", selectedBot.id);
                          await refreshMessages({ kind: "bot", id: selectedBot.id });
                          return "Новый чат";
                        })
                      }
                    >
                      Новый чат
                    </button>
                    <button
                      className="ghost"
                      onClick={() => {
                        if (!confirm(`Удалить бота ${selectedBot.name}?`)) return;
                        void api.deleteBot(selectedBot.id).then(() => {
                          notify("ok", "Бот удалён");
                          void refreshBots();
                          setSelection(undefined);
                        });
                      }}
                    >
                      Удалить
                    </button>
                  </>
                )}
                {selectedGroup && (
                  <button
                    className="ghost"
                    onClick={() =>
                      void action.run("newchat", "Новый чат…", async () => {
                        await api.newChat("group", selectedGroup.id);
                        await refreshMessages({ kind: "group", id: selectedGroup.id });
                        return "Новый чат";
                      })
                    }
                  >
                    Новый чат
                  </button>
                )}
                {selectedBot && (
                  <>
                    <label className="muted">
                      Модель{" "}
                      <select
                        value={selectedBot.modelId}
                        onChange={(e) => {
                          const modelId = e.target.value;
                          setBots((prev) =>
                            prev.map((b) => (b.id === selectedBot.id ? { ...b, modelId } : b)),
                          );
                          void api.updateBot(selectedBot.id, { modelId }).then((r) => {
                            setBots((prev) => prev.map((b) => (b.id === r.bot.id ? r.bot : b)));
                          });
                        }}
                      >
                        {(models.length
                          ? models
                          : [{ id: selectedBot.modelId, displayName: selectedBot.modelId }]
                        ).map((m) => (
                          <option key={m.id} value={m.id}>
                            {m.displayName}
                          </option>
                        ))}
                      </select>
                    </label>
                    {modelSupportsFast(models, selectedBot.modelId) && (
                      <label className="fast-toggle">
                        <input
                          type="checkbox"
                          checked={selectedBot.fast}
                          onChange={(e) => {
                            const fast = e.target.checked;
                            setBots((prev) =>
                              prev.map((b) => (b.id === selectedBot.id ? { ...b, fast } : b)),
                            );
                            void api.updateBot(selectedBot.id, { fast }).then((r) => {
                              setBots((prev) => prev.map((b) => (b.id === r.bot.id ? r.bot : b)));
                            });
                          }}
                        />
                        Fast
                      </label>
                    )}
                  </>
                )}
              </div>
            </header>
            {!settings?.hasApiKey && (
              <div className="banner">
                Нет ключа Cursor. Откройте настройки, войдите или вставьте CURSOR_API_KEY.
              </div>
            )}
            {error && <div className="banner">{error}</div>}
            <div className="messages">
              <MessageThread
                messages={messages.map((m) => ({ ...m, reactions: m.reactions ?? [], parentId: m.parentId ?? null }))}
                bots={bots}
                showWho={Boolean(selectedGroup)}
                onReply={setReplyTo}
                onReact={(id, emoji) => void api.react(id, emoji)}
              />
              {delta && <div className="bubble assistant">{delta}</div>}
              <div ref={endRef} />
            </div>
            <Composer
              value={text}
              onChange={setText}
              onSend={(payload) => void send(payload)}
              busy={busy}
              directory={directory}
              replyTo={
                replyTo
                  ? { id: replyTo.id, preview: replyTo.content.slice(0, 80) }
                  : undefined
              }
              onCancelReply={() => setReplyTo(undefined)}
            />
          </>
        ) : (
          <div className="messages">
            {error && <div className="banner">{error}</div>}
            Нет ботов
          </div>
        )}
      </main>

      <aside className="rail">
        <div className="rail-tabs">
          <button className={railTab === "computer" ? "ok" : "ghost"} onClick={() => setRailTab("computer")}>
            Computer
          </button>
          <button className={railTab === "approvals" ? "ok" : "ghost"} onClick={() => setRailTab("approvals")}>
            Approvals{pending.length ? ` ${pending.length}` : ""}
          </button>
          <button className={railTab === "policy" ? "ok" : "ghost"} onClick={() => setRailTab("policy")}>
            Политика
          </button>
        </div>
        {railTab === "computer" && (
        <section className="panel">
          <h3>
            <span className={`status-dot ${computer?.running ? "on" : ""}`} />
            Computer
          </h3>
          {selectedGroup && (
            <div className="row">
              {selectedGroup.memberIds.map((id) => {
                const bot = bots.find((b) => b.id === id);
                if (!bot) return null;
                return (
                  <button
                    key={id}
                    className={id === computerBotId ? "ok" : "ghost"}
                    onClick={() => setPreviewBotId(id)}
                  >
                    {bot.name}
                    {running.includes(id) ? " ●" : ""}
                  </button>
                );
              })}
            </div>
          )}
          {computer?.takeover && (
            <div className="takeover">
              Takeover: {computer.takeoverReason || "нужен вход / 2FA"}
              <div className="row">
                <button
                  className={action.cls("open", "ok")}
                  disabled={Boolean(action.busyId)}
                  onClick={() =>
                    computerBotId &&
                    void action.run("open", "Открываю окно…", async () => {
                      await openBrowser(computerBotId);
                      return `Окно ${computerBot?.name || "бота"} открыто`;
                    })
                  }
                >
                  {action.label("open", "Открыть окно", "Открываю…")}
                </button>
                <button
                  className={action.cls("resume", "ok")}
                  disabled={Boolean(action.busyId)}
                  onClick={() => void resumeBot()}
                >
                  {action.label("resume", "Resume", "Resume…")}
                </button>
              </div>
            </div>
          )}
          {screenshotUrl ? (
            <img
              className="screen"
              src={screenshotUrl}
              alt="computer"
              onClick={() =>
                computerBotId &&
                void action.run("open", "Открываю окно…", async () => {
                  await openBrowser(computerBotId);
                  return `Окно ${computerBot?.name || "бота"} открыто`;
                })
              }
            />
          ) : (
            <div className="screen placeholder">Браузер этого бота не запущен</div>
          )}
          {computer?.headed && (
            <p className="muted">На хосте открыто настоящее окно Chromium (2FA / takeover).</p>
          )}
          <p className="muted">
            {computerBot ? `${computerBot.name}: ` : ""}
            {computer?.title || "—"}
            <br />
            {computer?.url || "У каждого бота свой persistent-профиль Chromium"}
          </p>
          <div className="row">
            <button
              className={action.cls("open", "ghost")}
              disabled={!computerBotId || Boolean(action.busyId)}
              onClick={() =>
                computerBotId &&
                void action.run("open", "Открываю браузер…", async () => {
                  await openBrowser(computerBotId);
                  return `Окно ${computerBot?.name || "бота"} открыто`;
                })
              }
            >
              {action.label("open", "Открыть браузер", "Открываю…")}
            </button>
            <button
              className={action.cls("takeover", "ghost")}
              disabled={!computerBotId || Boolean(action.busyId)}
              onClick={() =>
                computerBotId &&
                void action.run("takeover", "Беру управление…", async () => {
                  await api.takeover(computerBotId, "Ручной вход");
                  await openBrowser(computerBotId);
                  return "Бот остановлен. Вводите пароль или 2FA сами в окне.";
                })
              }
            >
              {action.label("takeover", "Take control", "Takeover…")}
            </button>
            <button
              className={action.cls("resume", "ok")}
              disabled={Boolean(action.busyId)}
              onClick={() => void resumeBot()}
            >
              {action.label("resume", "Resume", "Resume…")}
            </button>
          </div>
        </section>
        )}
        {railTab === "approvals" && (
        <section className="panel">
          <h3>Approvals</h3>
          <button
            className={action.cls("demo", "ghost")}
            disabled={Boolean(action.busyId)}
            onClick={() =>
              void action.run("demo", "Создаю тестовый approval…", async () => {
                await api.demoApproval(computerBotId || selectedBot?.id);
                return "Тестовый approval создан";
              })
            }
          >
            {action.label("demo", "Тестовый approval", "Создаю…")}
          </button>
          {pending.length === 0 && <p className="muted">Нет ожидающих действий</p>}
          {pending.map((a) => (
            <div className="approval" key={a.id}>
              <b>{a.action}</b>
              <p>{a.summary}</p>
              {typeof a.payload?.draft === "string" && (
                <pre className="md-code">{String(a.payload.draft)}</pre>
              )}
              <div className="row">
                <button
                  className={action.cls(`allow-${a.id}`, "ok")}
                  disabled={Boolean(action.busyId)}
                  onClick={() =>
                    void action.run(`allow-${a.id}`, "Allow once…", async () => {
                      await api.decide(a.id, "allow_once");
                      return "Разрешено один раз";
                    })
                  }
                >
                  {action.label(`allow-${a.id}`, "Allow once", "…")}
                </button>
                <button
                  className={action.cls(`always-${a.id}`, "ghost")}
                  disabled={Boolean(action.busyId)}
                  onClick={() =>
                    void action.run(`always-${a.id}`, "Always allow…", async () => {
                      await api.decide(a.id, "always_allow");
                      return "Всегда разрешено";
                    })
                  }
                >
                  {action.label(`always-${a.id}`, "Always allow", "…")}
                </button>
                <button
                  className={action.cls(`deny-${a.id}`, "danger")}
                  disabled={Boolean(action.busyId)}
                  onClick={() =>
                    void action.run(`deny-${a.id}`, "Deny…", async () => {
                      await api.decide(a.id, "deny");
                      return "Отклонено";
                    })
                  }
                >
                  {action.label(`deny-${a.id}`, "Deny", "…")}
                </button>
              </div>
            </div>
          ))}
        </section>
        )}
        {railTab === "policy" && (
          <>
        {selectedBot && (
          <section className="panel">
            <h3>Описание функций</h3>
            <p className="muted">
              Постоянные инструкции бота — как standing instructions в Grok Bot. Применяются к
              каждой задаче.
            </p>
            <textarea
              className="policy"
              value={descDraft}
              onChange={(e) => {
                setDescDraft(e.target.value);
                setDescSaved("");
              }}
              onBlur={() => {
                if (descDraft === selectedBot.description) return;
                void api.updateBot(selectedBot.id, { description: descDraft }).then((r) => {
                  setBots((prev) => prev.map((b) => (b.id === r.bot.id ? r.bot : b)));
                  setDescSaved("Сохранено");
                  notify("ok", "Описание сохранено");
                });
              }}
            />
            {descSaved && <p className="muted">{descSaved}</p>}
          </section>
        )}
        {selectedGroup && (
          <section className="panel">
            <h3>Описание функций</h3>
            <p className="muted">
              У группового чата нет общего текста. Инструкции задаются у каждого участника.
            </p>
            {selectedGroup.memberIds.map((id) => {
              const bot = bots.find((b) => b.id === id);
              if (!bot) return null;
              return (
                <p key={id} className="muted">
                  <b>{bot.name}.</b> {bot.description.slice(0, 160)}
                  {bot.description.length > 160 ? "…" : ""}
                </p>
              );
            })}
          </section>
        )}
        {selection && (
          <RoutinesPanel
            ownerKind={selection.kind}
            ownerId={selection.id}
            tick={routineTick}
          />
        )}
        <SkillsPanel botId={selectedBot?.id} groupId={selectedGroup?.id} tick={skillTick} />
        {selectedBot && <MemoryPanel botId={selectedBot.id} tick={memoryTick} />}
        <RulesPanel tick={rulesTick} />
        <TasksPanel botId={selectedBot?.id} groupId={selectedGroup?.id} tick={taskTick} />
        <ArtifactsPanel botId={selectedBot?.id} tick={taskTick} />
        <div className="row">
          <button
            className="ghost"
            onClick={() =>
              void api.catchup().then((r) => notify("ok", `Догон: ${r.count} сценариев`))
            }
          >
            Догон после сна
          </button>
          <button className="ghost" onClick={() => void api.wake("mail").then((r) => notify("ok", `Письмо: ${r.count}`))}>
            Событие: почта
          </button>
        </div>
        <AuditPanel />
          </>
        )}
      </aside>
      </div>

      {settingsOpen && settings && (
        <SettingsModal
          settings={settings}
          models={models}
          cursor={cursor}
          onClose={() => setSettingsOpen(false)}
          onSave={setSettings}
          onCursor={setCursor}
        />
      )}
      {newOpen && (
        <NewBotModal
          models={models}
          defaultModel={settings?.defaultModel || "composer-2.5"}
          onClose={() => setNewOpen(false)}
          onCreated={(bot) => {
            setBots((prev) => [...prev, bot]);
            setSelection({ kind: "bot", id: bot.id });
            setNewOpen(false);
          }}
        />
      )}
      {groupOpen && (
        <NewGroupModal
          bots={bots}
          onClose={() => setGroupOpen(false)}
          onCreated={(group) => {
            setGroups((prev) => [...prev, group]);
            setSelection({ kind: "group", id: group.id });
            setGroupOpen(false);
          }}
        />
      )}
      {browserBotId && (
        <ComputerModal
          botId={browserBotId}
          botName={bots.find((b) => b.id === browserBotId)?.name || "Browser"}
          onStatus={setComputer}
          onClose={() => setBrowserBotId(undefined)}
        />
      )}
    </div>
  );
}

function AuditPanel() {
  const [entries, setEntries] = useState<import("./types").AuditEntry[]>([]);
  useEffect(() => {
    void api
      .audit()
      .then((d) => setEntries(d.entries.slice(0, 12)))
      .catch(() => undefined);
  }, []);
  return (
    <section className="panel">
      <h3>Журнал</h3>
      {entries.length === 0 && <p className="muted">Пока пусто</p>}
      {entries.map((e) => (
        <p key={e.id} className="muted">
          {new Date(e.at).toLocaleString("ru")} · {e.source} · {e.action}
          {e.decision ? ` · ${e.decision}` : ""}
          {e.detail ? ` — ${e.detail.slice(0, 80)}` : ""}
        </p>
      ))}
    </section>
  );
}

function SettingsModal({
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
  const [apiKey, setApiKey] = useState("");
  const [defaultModel, setDefaultModel] = useState(settings.defaultModel);
  const [cloudRepoUrl, setCloudRepoUrl] = useState(settings.cloudRepoUrl);
  const [cloudStartingRef, setCloudStartingRef] = useState(settings.cloudStartingRef);
  const [autoCreatePR, setAutoCreatePR] = useState(settings.autoCreatePR);
  const [useCursorMcp, setUseCursorMcp] = useState(settings.useCursorMcp !== false);
  const [notifyTakeover, setNotifyTakeover] = useState(settings.notifyTakeover !== false);
  const [listenLan, setListenLan] = useState(settings.listenLan !== false);
  const [publicUrl, setPublicUrl] = useState(settings.publicUrl || "");
  const [headedOnTakeover, setHeadedOnTakeover] = useState(settings.headedOnTakeover !== false);
  const [watchBrowser, setWatchBrowser] = useState(settings.watchBrowser !== false);
  const [dailyRunLimitUser, setDailyRunLimitUser] = useState(settings.dailyRunLimitUser ?? 40);
  const [dailyRunLimitBot, setDailyRunLimitBot] = useState(settings.dailyRunLimitBot ?? 15);
  const [telegramBotToken, setTelegramBotToken] = useState("");
  const [telegramAllowFrom, setTelegramAllowFrom] = useState(settings.telegramAllowFrom || "");
  const [notifyTelegramApprovals, setNotifyTelegramApprovals] = useState(
    settings.notifyTelegramApprovals !== false,
  );
  const [quietHoursStart, setQuietHoursStart] = useState(settings.quietHoursStart || "23:00");
  const [quietHoursEnd, setQuietHoursEnd] = useState(settings.quietHoursEnd || "07:00");
  const [mcpServers, setMcpServers] = useState<McpServer[]>([]);
  const [mcpHint, setMcpHint] = useState("");
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState("");
  const [status, setStatus] = useState<CursorStatus | undefined>(cursor);

  useEffect(() => {
    void api.cursorStatus().then((s) => {
      setStatus(s);
      onCursor(s);
    });
    void api.mcp().then((m) => {
      setMcpServers(m.servers);
      setMcpHint(m.hint);
    });
  }, [onCursor]);

  return (
    <div className="modal-back" onClick={onClose}>
      <div className="modal" onClick={(e) => e.stopPropagation()}>
        <h2>Настройки Cursor</h2>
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
        <p className="muted">
          Ключ списывает токены вашего аккаунта Cursor. Модель выбирается на каждого бота.
          {settings.hasApiKey ? ` Сейчас: ${settings.apiKeyPreview}` : " Ключ ещё не задан."}
        </p>
        <div className="field">
          <label>CURSOR_API_KEY</label>
          <input
            type="password"
            value={apiKey}
            placeholder="cursor_…"
            onChange={(e) => setApiKey(e.target.value)}
          />
        </div>
        <div className="field">
          <label>Модель по умолчанию</label>
          <select value={defaultModel} onChange={(e) => setDefaultModel(e.target.value)}>
            {(models.length ? models : [{ id: defaultModel, displayName: defaultModel }]).map((m) => (
              <option key={m.id} value={m.id}>
                {m.displayName}
              </option>
            ))}
          </select>
        </div>
        <div className="field">
          <label>Cloud Agent repo URL</label>
          <input
            value={cloudRepoUrl}
            onChange={(e) => setCloudRepoUrl(e.target.value)}
            placeholder="https://github.com/org/repo"
          />
        </div>
        <div className="field">
          <label>Starting ref</label>
          <input value={cloudStartingRef} onChange={(e) => setCloudStartingRef(e.target.value)} />
        </div>
        <label className="muted">
          <input
            type="checkbox"
            checked={autoCreatePR}
            onChange={(e) => setAutoCreatePR(e.target.checked)}
          />{" "}
          autoCreatePR
        </label>
        <label className="muted">
          <input
            type="checkbox"
            checked={useCursorMcp}
            onChange={(e) => setUseCursorMcp(e.target.checked)}
          />{" "}
          MCP из Cursor (Gmail / Calendar / Notion после OAuth в IDE)
        </label>
        <label className="muted">
          <input
            type="checkbox"
            checked={notifyTakeover}
            onChange={(e) => setNotifyTakeover(e.target.checked)}
          />{" "}
          Уведомления Windows при takeover и approval
        </label>
        <label className="muted">
          <input type="checkbox" checked={listenLan} onChange={(e) => setListenLan(e.target.checked)} />{" "}
          Слушать LAN / Tailscale (0.0.0.0), не только 127.0.0.1. Нужен перезапуск оркестратора.
        </label>
        <div className="field">
          <label>Публичный URL дашборда (для кнопки в Telegram)</label>
          <input value={publicUrl} onChange={(e) => setPublicUrl(e.target.value)} placeholder="http://100.x.x.x:5173" />
        </div>
        <label className="muted">
          <input
            type="checkbox"
            checked={headedOnTakeover}
            onChange={(e) => setHeadedOnTakeover(e.target.checked)}
          />{" "}
          Настоящее окно Chromium на хосте при 2FA / takeover
        </label>
        <label className="muted">
          <input type="checkbox" checked={watchBrowser} onChange={(e) => setWatchBrowser(e.target.checked)} />{" "}
          Watch: обновлять кадр при каждом browser_*
        </label>
        <div className="field">
          <label>Лимит прогонов / день (пользователь)</label>
          <input
            type="number"
            min={0}
            value={dailyRunLimitUser}
            onChange={(e) => setDailyRunLimitUser(Number(e.target.value) || 0)}
          />
        </div>
        <div className="field">
          <label>Лимит прогонов / день (бот)</label>
          <input
            type="number"
            min={0}
            value={dailyRunLimitBot}
            onChange={(e) => setDailyRunLimitBot(Number(e.target.value) || 0)}
          />
        </div>
        <div className="field">
          <label>Telegram bot token</label>
          <input
            type="password"
            value={telegramBotToken}
            placeholder={settings.hasTelegramToken ? "задан, вставьте чтобы заменить" : "123:AA…"}
            onChange={(e) => setTelegramBotToken(e.target.value)}
          />
        </div>
        <div className="field">
          <label>Telegram allowlist (user id через запятую)</label>
          <input
            value={telegramAllowFrom}
            onChange={(e) => setTelegramAllowFrom(e.target.value)}
            placeholder="123456789"
          />
        </div>
        <label className="muted">
          <input
            type="checkbox"
            checked={notifyTelegramApprovals}
            onChange={(e) => setNotifyTelegramApprovals(e.target.checked)}
          />{" "}
          Approval в Telegram (без скринов почты)
        </label>
        <div className="field">
          <label>Тихие часы</label>
          <div className="row">
            <input value={quietHoursStart} onChange={(e) => setQuietHoursStart(e.target.value)} />
            <input value={quietHoursEnd} onChange={(e) => setQuietHoursEnd(e.target.value)} />
          </div>
        </div>
        <div className="field">
          <label>Коннекторы из ~/.cursor/mcp.json</label>
          {mcpServers.length === 0 ? (
            <p className="muted">Пока пусто. Подключите плагин в Cursor и перелогиньтесь там.</p>
          ) : (
            <ul className="mcp-list">
              {mcpServers.map((s) => (
                <li key={s.name}>
                  <b>{s.name}</b>
                  <span className="muted">
                    {" "}
                    {s.command || s.url || s.source}
                  </span>
                </li>
              ))}
            </ul>
          )}
          {mcpHint && <p className="muted">{mcpHint}</p>}
        </div>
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
            Sign in with Cursor
          </button>
          <button
            className="primary"
            disabled={busy}
            onClick={() => {
              setBusy(true);
              void api
                .saveSettings({
                  apiKey: apiKey || undefined,
                  defaultModel,
                  cloudRepoUrl,
                  cloudStartingRef,
                  autoCreatePR,
                  useCursorMcp,
                  notifyTakeover,
                  listenLan,
                  publicUrl,
                  headedOnTakeover,
                  watchBrowser,
                  dailyRunLimitUser,
                  dailyRunLimitBot,
                  telegramBotToken: telegramBotToken || undefined,
                  telegramAllowFrom,
                  notifyTelegramApprovals,
                  quietHoursStart,
                  quietHoursEnd,
                })
                .then(async (s) => {
                  onSave(s);
                  const next = await api.cursorStatus();
                  setStatus(next);
                  onCursor(next);
                  notify("ok", "Настройки сохранены");
                  onClose();
                })
                .catch((err: Error) => {
                  setMsg(err.message);
                  notify("err", err.message);
                })
                .finally(() => setBusy(false));
            }}
          >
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

function NewBotModal({
  models,
  defaultModel,
  onClose,
  onCreated,
}: {
  models: ModelInfo[];
  defaultModel: string;
  onClose: () => void;
  onCreated: (bot: Bot) => void;
}) {
  const [name, setName] = useState("");
  const [title, setTitle] = useState(ROLE_TITLE.operator);
  const [role, setRole] = useState<BotRole>("operator");
  const [description, setDescription] = useState(DEFAULT_INSTRUCTIONS.operator);
  const [modelId, setModelId] = useState(defaultModel);
  const [fast, setFast] = useState(false);

  return (
    <div className="modal-back" onClick={onClose}>
      <div className="modal wide" onClick={(e) => e.stopPropagation()}>
        <h2>Новый бот</h2>
        <div className="field">
          <label>Имя</label>
          <input value={name} onChange={(e) => setName(e.target.value)} />
        </div>
        <div className="field">
          <label>Роль в команде</label>
          <input value={title} onChange={(e) => setTitle(e.target.value)} />
        </div>
        <div className="field">
          <label>Тип</label>
          <select
            value={role}
            onChange={(e) => {
              const next = e.target.value as BotRole;
              setRole(next);
              setTitle(ROLE_TITLE[next]);
              setDescription(DEFAULT_INSTRUCTIONS[next]);
            }}
          >
            <option value="coordinator">coordinator — координатор</option>
            <option value="operator">operator — оператор</option>
            <option value="researcher">researcher — исследователь</option>
            <option value="coder">coder — кодер</option>
            <option value="general">general — универсальный</option>
          </select>
          <p className="role-help">{ROLE_INFO[role]}</p>
        </div>
        <div className="field">
          <label>Модель</label>
          <select value={modelId} onChange={(e) => setModelId(e.target.value)}>
            {(models.length ? models : [{ id: defaultModel, displayName: defaultModel }]).map((m) => (
              <option key={m.id} value={m.id}>
                {m.displayName}
              </option>
            ))}
          </select>
        </div>
        {modelSupportsFast(models, modelId) && (
          <label className="fast-toggle">
            <input type="checkbox" checked={fast} onChange={(e) => setFast(e.target.checked)} />
            Fast — быстрее и дешевле, слабее рассуждение. По умолчанию выключен: Cursor иначе сам
            берёт fast.
          </label>
        )}
        <div className="field">
          <label>Standing instructions</label>
          <textarea value={description} onChange={(e) => setDescription(e.target.value)} />
        </div>
        <div className="row">
          <button
            className="primary"
            onClick={() => {
              void api
                .createBot({ name, title, role, description, modelId, fast })
                .then((r) => {
                  notify("ok", `Бот ${r.bot.name} создан`);
                  onCreated(r.bot);
                })
                .catch((err: Error) => notify("err", err.message));
            }}
          >
            Создать
          </button>
          <button className="ghost" onClick={onClose}>
            Отмена
          </button>
        </div>
      </div>
    </div>
  );
}

function NewGroupModal({
  bots,
  onClose,
  onCreated,
}: {
  bots: Bot[];
  onClose: () => void;
  onCreated: (group: Group) => void;
}) {
  const [name, setName] = useState("");
  const [ids, setIds] = useState<string[]>([]);
  const [error, setError] = useState("");

  return (
    <div className="modal-back" onClick={onClose}>
      <div className="modal" onClick={(e) => e.stopPropagation()}>
        <h2>Групповой чат</h2>
        <p className="muted">
          Несколько ботов в одном чате. Сообщение пользователя получает координатор, если он в
          составе, иначе первый участник — и дальше они передают работу друг другу.
        </p>
        <div className="field">
          <label>Название</label>
          <input value={name} onChange={(e) => setName(e.target.value)} placeholder="Операции" />
        </div>
        <div className="field">
          <label>Участники (минимум двое)</label>
          {bots.map((bot) => (
            <label key={bot.id} className="check">
              <input
                type="checkbox"
                checked={ids.includes(bot.id)}
                onChange={(e) =>
                  setIds((prev) =>
                    e.target.checked ? [...prev, bot.id] : prev.filter((id) => id !== bot.id),
                  )
                }
              />
              {bot.name} · {ROLE_LABEL[bot.role]}
            </label>
          ))}
        </div>
        {error && <p className="muted">{error}</p>}
        <div className="row">
          <button
            className="primary"
            onClick={() => {
              setError("");
              void api
                .createGroup({ name, memberIds: ids })
                .then((r) => {
                  notify("ok", `Группа «${r.group.name}» создана`);
                  onCreated(r.group);
                })
                .catch((err: Error) => setError(err.message));
            }}
          >
            Создать
          </button>
          <button className="ghost" onClick={onClose}>
            Отмена
          </button>
        </div>
      </div>
    </div>
  );
}

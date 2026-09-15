import { useEffect, useMemo, useRef, useState, type MouseEvent as ReactMouseEvent } from "react";
import { api } from "./api";
import { ComputerModal } from "./ComputerModal";
import { Composer } from "./Composer";
import { ToastHost, notify, useActionPulse } from "./feedback";
import { LoginScreen } from "./LoginScreen";
import { Markdown } from "./Markdown";
import { MemoryPanel } from "./MemoryPanel";
import { MessageThread, CopyMessageButton } from "./MessageThread";
import { BotEditorModal } from "./BotEditorModal";
import { GroupEditorModal } from "./GroupEditorModal";
import { RoutinesPanel } from "./RoutinesPanel";
import { RulesPanel } from "./RulesPanel";
import { SettingsModal } from "./SettingsModal";
import { SkillsPanel } from "./SkillsPanel";
import { TasksPanel } from "./TasksPanel";
import { ArtifactsPanel } from "./ArtifactsPanel";
import { ROLE_LABEL, modelSupportsFast } from "./roles";
import { ModelSelect, shortLaneLabel, tokenLaneLabel, type GeminiLane } from "./ModelSelect";
import { activityLabel } from "./status";
import { PAIT_VERSION } from "./version";
import type {
  Approval,
  Bot,
  BotActivity,
  BusEvent,
  ChatMessage,
  ComposerDirectory,
  ComputerStatus,
  Conversation,
  CursorStatus,
  Group,
  ModelInfo,
  ProviderInfo,
  PublicSettings,
  ReplyStyle,
  Selection,
} from "./types";

const LAYOUT_KEY = "pait-layout-v1";
const SIDEBAR_MIN = 180;
const SIDEBAR_MAX = 480;
const RAIL_MIN = 240;
const RAIL_MAX = 560;
const CHAT_MIN = 280;
const SPLIT = 6;

function clamp(n: number, min: number, max: number) {
  return Math.max(min, Math.min(max, n));
}

function loadLayout(): { sidebar: number; rail: number } {
  try {
    const raw = localStorage.getItem(LAYOUT_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as { sidebar?: number; rail?: number };
      return {
        sidebar: clamp(Number(parsed.sidebar) || 260, SIDEBAR_MIN, SIDEBAR_MAX),
        rail: clamp(Number(parsed.rail) || 340, RAIL_MIN, RAIL_MAX),
      };
    }
  } catch {
    /* ignore */
  }
  return { sidebar: 260, rail: 340 };
}

export function App() {
  const [bots, setBots] = useState<Bot[]>([]);
  const [groups, setGroups] = useState<Group[]>([]);
  const [selection, setSelection] = useState<Selection>();
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [delta, setDelta] = useState("");
  const [settings, setSettings] = useState<PublicSettings>();
  const [cursor, setCursor] = useState<CursorStatus>();
  const [providers, setProviders] = useState<ProviderInfo[]>([]);
  const [models, setModels] = useState<ModelInfo[]>([]);
  const [pending, setPending] = useState<Approval[]>([]);
  const [computer, setComputer] = useState<ComputerStatus>();
  const [running, setRunning] = useState<string[]>([]);
  const [shot, setShot] = useState(0);
  const [text, setText] = useState("");
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [newOpen, setNewOpen] = useState(false);
  const [editingBot, setEditingBot] = useState<Bot>();
  const [groupEditor, setGroupEditor] = useState<Group | "new">();
  const [chats, setChats] = useState<{ open?: Conversation; archived: Conversation[] }>({ archived: [] });
  const [layout, setLayout] = useState(loadLayout);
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
  const chatsRef = useRef(chats);
  chatsRef.current = chats;
  const layoutRef = useRef(layout);
  layoutRef.current = layout;
  const dragRef = useRef<{ kind: "sidebar" | "rail"; startX: number; start: number } | null>(null);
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

  async function refreshChats(sel: Selection) {
    const data = await api.conversations(sel.kind, sel.id);
    setChats({ open: data.open, archived: data.archived });
  }

  async function switchChat(conversationId: string) {
    if (!selection || conversationId === chats.open?.id) return;
    await api.openChat(selection.kind, selection.id, conversationId);
    await Promise.all([refreshChats(selection), refreshMessages(selection)]);
  }

  async function setReplyStyle(style: ReplyStyle) {
    if (!selection || !chats.open) return;
    if ((chats.open.replyStyle ?? "full") === style) return;
    const { conversation } = await api.patchChat(selection.kind, selection.id, chats.open.id, {
      replyStyle: style,
    });
    setChats((prev) => ({ ...prev, open: conversation }));
  }

  function startResize(kind: "sidebar" | "rail", e: ReactMouseEvent<HTMLButtonElement>) {
    e.preventDefault();
    dragRef.current = {
      kind,
      startX: e.clientX,
      start: kind === "sidebar" ? layout.sidebar : layout.rail,
    };
    document.body.classList.add("col-resizing");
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
        void api
          .providers()
          .then((p) => setProviders(p.providers))
          .catch(() => {});
      } catch (err) {
        setError(err instanceof Error ? err.message : String(err));
      }
    })();
  }, [gate]);

  useEffect(() => {
    if (gate !== "ok") return;
    const tick = window.setInterval(() => {
      void api
        .providers()
        .then((p) => setProviders(p.providers))
        .catch(() => {});
    }, 20000);
    return () => window.clearInterval(tick);
  }, [gate]);

  useEffect(() => {
    if (!selection) return;
    void refreshMessages(selection);
    void refreshChats(selection);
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
        const openId = chatsRef.current.open?.id;
        const sameChat = !m.conversationId || !openId || m.conversationId === openId;
        if (match && sameChat) {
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
        if (!sel) return;
        if (event.botId && sel.kind === "bot" && event.botId !== sel.id) return;
        if (event.groupId && sel.kind === "group" && event.groupId !== sel.id) return;
        void refreshChats(sel);
        void refreshMessages(sel);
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
    localStorage.setItem(LAYOUT_KEY, JSON.stringify(layout));
  }, [layout]);

  useEffect(() => {
    function onMove(e: MouseEvent) {
      const drag = dragRef.current;
      if (!drag) return;
      const total = document.querySelector(".app-body")?.clientWidth ?? window.innerWidth;
      const { sidebar, rail } = layoutRef.current;
      if (drag.kind === "sidebar") {
        const max = Math.min(SIDEBAR_MAX, Math.max(SIDEBAR_MIN, total - rail - SPLIT * 2 - CHAT_MIN));
        setLayout({ sidebar: clamp(drag.start + (e.clientX - drag.startX), SIDEBAR_MIN, max), rail });
      } else {
        const max = Math.min(RAIL_MAX, Math.max(RAIL_MIN, total - sidebar - SPLIT * 2 - CHAT_MIN));
        setLayout({ sidebar, rail: clamp(drag.start - (e.clientX - drag.startX), RAIL_MIN, max) });
      }
    }
    function onUp() {
      if (!dragRef.current) return;
      dragRef.current = null;
      document.body.classList.remove("col-resizing");
    }
    window.addEventListener("mousemove", onMove);
    window.addEventListener("mouseup", onUp);
    return () => {
      window.removeEventListener("mousemove", onMove);
      window.removeEventListener("mouseup", onUp);
    };
  }, []);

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
    await action.run("resume", "Возвращаю бота…", async () => {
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

  const geminiLane: GeminiLane =
    providers.find((p) => p.id === "antigravity")?.status?.route === "ide" ? "ide" : "api";

  const headerName = selectedBot?.name ?? selectedGroup?.name ?? "";
  const headerSub = selectedBot
    ? `${selectedBot.title} · ${tokenLaneLabel(selectedBot.modelId, selectedBot.provider, geminiLane)}${selectedBot.fast ? " · fast" : ""}`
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
  const statusLabel = (st?: string) => activityLabel(st);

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
      <div
        className="app-body"
        style={{
          gridTemplateColumns: `${layout.sidebar}px ${SPLIT}px minmax(0, 1fr) ${SPLIT}px ${layout.rail}px`,
        }}
      >
      <aside className="sidebar">
        <div className="brand">
          <div>
            <h1>PAIT</h1>
            <span>Personal AI Team · v{PAIT_VERSION}</span>
          </div>
          <button className="ghost" onClick={() => setSettingsOpen(true)}>
            Настройки
          </button>
        </div>
        <button
          className={`conn-pill ${providers.some((p) => p.status?.connected) || cursor?.connected ? "on" : "off"}`}
          onClick={() => setSettingsOpen(true)}
          title="Нажмите, чтобы открыть настройки AI-сети"
        >
          <span className={`status-dot ${providers.some((p) => p.status?.connected) || cursor?.connected ? "on" : ""}`} />
          {(() => {
            const active = providers.filter((p) => p.status?.connected);
            if (active.length > 0) {
              const names = active.map((p) => (p.id === "antigravity" ? "⚡ Antigravity" : p.name));
              return `${names.join(" + ")} в сети`;
            }
            if (cursor?.connected) return `Cursor: ${cursor.email || "подключено"}`;
            return "AI сеть не подключена";
          })()}
        </button>
        <div className="section-label">Боты</div>
        <div className="bot-list">
          {bots.map((bot) => (
            <div
              key={bot.id}
              className={
                selection?.kind === "bot" && bot.id === selection.id ? "bot-row active" : "bot-row"
              }
            >
              <button className="bot" onClick={() => setSelection({ kind: "bot", id: bot.id })}>
                <b>
                  {statusOf(bot.id) && statusOf(bot.id) !== "ready" && (
                    <span
                      className={`status-dot ${
                        statusOf(bot.id) === "waiting_you" || statusOf(bot.id) === "waiting_ok"
                          ? "warn"
                          : "on"
                      }`}
                    />
                  )}
                  {running.includes(bot.id) && <span className="status-dot on" />}
                  {bot.name}
                </b>
                <small>
                  {bot.title}
                  {` · ${shortLaneLabel(bot.modelId, bot.provider, geminiLane)}`}
                  {statusOf(bot.id) && statusOf(bot.id) !== "ready" ? ` · ${statusLabel(statusOf(bot.id))}` : ""}
                </small>
                <div className="role">{ROLE_LABEL[bot.role]}</div>
              </button>
              <button
                type="button"
                className="bot-gear"
                title="Настройки бота"
                aria-label={`Настройки ${bot.name}`}
                onClick={(e) => {
                  e.stopPropagation();
                  setEditingBot(bot);
                }}
              >
                <svg width="12" height="12" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" strokeLinejoin="round">
                  <circle cx="8" cy="8" r="2.5" />
                  <path d="M6.8 1.5h2.4l.4 1.8c.4.1.8.3 1.2.6l1.7-.8 1.7 1.7-.8 1.7c.3.4.5.8.6 1.2l1.8.4v2.4l-1.8.4c-.1.4-.3.8-.6 1.2l.8 1.7-1.7 1.7-1.7-.8c-.4.3-.8.5-1.2.6l-.4 1.8H6.8l-.4-1.8c-.4-.1-.8-.3-1.2-.6l-1.7.8-1.7-1.7.8-1.7c-.3-.4-.5-.8-.6-1.2l-1.8-.4V6.8l1.8-.4c.1-.4.3-.8.6-1.2l-.8-1.7 1.7-1.7 1.7.8c.4-.3.8-.5 1.2-.6l.4-1.8z" />
                </svg>
              </button>
            </div>
          ))}
        </div>
        <button className="ghost" onClick={() => setNewOpen(true)}>
          + Новый бот
        </button>
        <div className="section-label">Групповые чаты</div>
        <div className="bot-list short">
          {groups.map((group) => (
            <div
              key={group.id}
              className={
                selection?.kind === "group" && group.id === selection.id ? "bot-row active" : "bot-row"
              }
            >
              <button
                className="bot"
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
              <button
                type="button"
                className="bot-gear"
                title="Настройки группы"
                aria-label={`Настройки ${group.name}`}
                onClick={(e) => {
                  e.stopPropagation();
                  setGroupEditor(group);
                }}
              >
                <svg width="12" height="12" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" strokeLinejoin="round">
                  <circle cx="8" cy="8" r="2.5" />
                  <path d="M6.8 1.5h2.4l.4 1.8c.4.1.8.3 1.2.6l1.7-.8 1.7 1.7-.8 1.7c.3.4.5.8.6 1.2l1.8.4v2.4l-1.8.4c-.1.4-.3.8-.6 1.2l.8 1.7-1.7 1.7-1.7-.8c-.4.3-.8.5-1.2.6l-.4 1.8H6.8l-.4-1.8c-.4-.1-.8-.3-1.2-.6l-1.7.8-1.7-1.7.8-1.7c-.3-.4-.5-.8-.6-1.2l-1.8-.4V6.8l1.8-.4c.1-.4.3-.8.6-1.2l-.8-1.7 1.7-1.7 1.7.8c.4-.3.8-.5 1.2-.6l.4-1.8z" />
                </svg>
              </button>
            </div>
          ))}
        </div>
        <button className="ghost" onClick={() => setGroupEditor("new")}>
          + Групповой чат
        </button>
      </aside>
      <button
        type="button"
        className="split-handle"
        aria-orientation="vertical"
        aria-label="Ширина списка ботов"
        title="Потяните, чтобы изменить ширину"
        onMouseDown={(e) => startResize("sidebar", e)}
        onDoubleClick={() => setLayout((prev) => ({ ...prev, sidebar: 260 }))}
      />

      <main className="chat">
        {selectedBot || selectedGroup ? (
          <>
            <header className="chat-head">
              <div className="chat-meta">
                <div className="chat-title-row">
                  <h2>{headerName}</h2>
                  {selectedBot && statusOf(selectedBot.id) && statusOf(selectedBot.id) !== "ready" && (
                    <span className="run-status">
                      <span className={`status-dot ${statusOf(selectedBot.id) === "waiting_you" ? "warn" : "on"}`} />
                      {statusLabel(statusOf(selectedBot.id))}
                    </span>
                  )}
                </div>
                <p className="chat-sub">
                  <span>{headerSub}</span>
                  {usage && (
                    <span className="usage-pill">
                      сегодня {usage.user}/{usage.limitUser}
                    </span>
                  )}
                </p>
              </div>

              <div className="chat-head-actions">
                {selectedBot && (
                  <div className="head-pill model-pill">
                    <ModelSelect
                      value={selectedBot.modelId}
                      models={models.length ? models : [{ id: selectedBot.modelId, displayName: selectedBot.modelId }]}
                      ariaLabel="Модель"
                      geminiLane={geminiLane}
                      onChange={(modelId) => {
                        setBots((prev) =>
                          prev.map((b) => (b.id === selectedBot.id ? { ...b, modelId } : b)),
                        );
                        void api.updateBot(selectedBot.id, { modelId }).then((r) => {
                          setBots((prev) => prev.map((b) => (b.id === r.bot.id ? r.bot : b)));
                        });
                      }}
                    />
                    <span
                      className={`lane-chip${
                        shortLaneLabel(selectedBot.modelId, selectedBot.provider, geminiLane) === "Gemini API"
                          ? " warn"
                          : ""
                      }`}
                      title={tokenLaneLabel(selectedBot.modelId, selectedBot.provider, geminiLane)}
                    >
                      {shortLaneLabel(selectedBot.modelId, selectedBot.provider, geminiLane)}
                    </span>
                    {modelSupportsFast(models, selectedBot.modelId) && (
                      <label className="fast-toggle" title="Режим Fast">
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
                        <span>Fast</span>
                      </label>
                    )}
                  </div>
                )}

                {(chats.open || chats.archived.length > 0) && (
                  <div className="head-pill chats-pill">
                    <select
                      value={chats.open?.id ?? ""}
                      aria-label="Переписка"
                      onChange={(e) => {
                        const id = e.target.value;
                        void action.run("openchat", "Открываю чат…", async () => {
                          await switchChat(id);
                          return "Чат открыт";
                        });
                      }}
                    >
                      {chats.open && <option value={chats.open.id}>{chats.open.title}</option>}
                      {chats.archived.map((c) => (
                        <option key={c.id} value={c.id}>
                          {c.title}
                        </option>
                      ))}
                    </select>
                  </div>
                )}

                {chats.open && (
                  <div className="reply-style" role="group" aria-label="Длина ответа в этом чате">
                    <button
                      type="button"
                      className={(chats.open.replyStyle ?? "full") === "brief" ? "ok" : "ghost"}
                      title="Короткие ответы только в этом чате. Сессия Cursor не сбрасывается."
                      onClick={() =>
                        void action.run("style", "Кратко…", async () => {
                          await setReplyStyle("brief");
                          return "В этом чате — кратко";
                        })
                      }
                    >
                      Кратко
                    </button>
                    <button
                      type="button"
                      className={(chats.open.replyStyle ?? "full") === "full" ? "ok" : "ghost"}
                      title="Развёрнутые ответы только в этом чате. Сессия Cursor не сбрасывается."
                      onClick={() =>
                        void action.run("style", "Подробно…", async () => {
                          await setReplyStyle("full");
                          return "В этом чате — подробно";
                        })
                      }
                    >
                      Подробно
                    </button>
                  </div>
                )}

                <div className="head-actions-btns">
                  {selectedBot && (
                    <button
                      className={
                        running.includes(selectedBot.id) ||
                        (statusOf(selectedBot.id) !== undefined &&
                          statusOf(selectedBot.id) !== "ready" &&
                          statusOf(selectedBot.id) !== "stopped")
                          ? "danger pulse-stop"
                          : "ghost"
                      }
                      title="Остановить прогон бота"
                      onClick={() =>
                        void action.run("stop", "Stop…", async () => {
                          await api.stopBot(selectedBot.id);
                          return "Прогон остановлен";
                        })
                      }
                    >
                      Stop
                    </button>
                  )}

                  <button
                    className="ghost"
                    title="Архивирует текущую переписку. Сообщения не удаляются — старые чаты в списке «Переписка»."
                    onClick={() =>
                      void action.run("newchat", "Новый чат…", async () => {
                        const sel: Selection = selectedBot
                          ? { kind: "bot", id: selectedBot.id }
                          : { kind: "group", id: selectedGroup!.id };
                        await api.newChat(sel.kind, sel.id);
                        await Promise.all([refreshChats(sel), refreshMessages(sel)]);
                        return "Новый чат";
                      })
                    }
                  >
                    + Чат
                  </button>

                  {selectedBot && (
                    <button
                      className="ghost delete-icon-btn"
                      title={`Удалить бота ${selectedBot.name}`}
                      onClick={() => {
                        if (!confirm(`Удалить бота ${selectedBot.name}?`)) return;
                        void api.deleteBot(selectedBot.id).then(() => {
                          notify("ok", "Бот удалён");
                          void refreshBots();
                          setSelection(undefined);
                        });
                      }}
                    >
                      <svg width="13" height="13" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.4">
                        <path d="M2.5 4.5h11M5.5 4.5V3a1 1 0 0 1 1-1h3a1 1 0 0 1 1 1v1.5M6 7.5v5M10 7.5v5M3.5 4.5l.8 9.2A1.5 1.5 0 0 0 5.8 15h4.4a1.5 1.5 0 0 0 1.5-1.3l.8-9.2" />
                      </svg>
                    </button>
                  )}

                  {selectedGroup && (
                    <>
                      <button
                        className="ghost"
                        title="Название и состав группы"
                        onClick={() => setGroupEditor(selectedGroup)}
                      >
                        Состав
                      </button>
                      <button
                        className="ghost delete-icon-btn"
                        title={`Удалить групповой чат «${selectedGroup.name}»`}
                        onClick={() => {
                          if (!confirm(`Удалить групповой чат «${selectedGroup.name}»?`)) return;
                          void api.deleteGroup(selectedGroup.id).then(() => {
                            notify("ok", "Групповой чат удалён");
                            setGroups((prev) => prev.filter((g) => g.id !== selectedGroup.id));
                            if (selection?.kind === "group" && selection.id === selectedGroup.id) {
                              setSelection(bots[0] ? { kind: "bot", id: bots[0].id } : undefined);
                            }
                          });
                        }}
                      >
                        <svg width="13" height="13" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.4">
                          <path d="M2.5 4.5h11M5.5 4.5V3a1 1 0 0 1 1-1h3a1 1 0 0 1 1 1v1.5M6 7.5v5M10 7.5v5M3.5 4.5l.8 9.2A1.5 1.5 0 0 0 5.8 15h4.4a1.5 1.5 0 0 0 1.5-1.3l.8-9.2" />
                        </svg>
                      </button>
                    </>
                  )}
                </div>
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
                messages={messages}
                bots={bots}
                showWho={Boolean(selectedGroup)}
                onReply={setReplyTo}
                onReact={(id, emoji) => void api.react(id, emoji)}
              />
              {delta && (
                <div className="bubble assistant">
                  <Markdown text={delta} />
                  <div className="bubble-tools">
                    <CopyMessageButton text={delta} />
                  </div>
                </div>
              )}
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
      <button
        type="button"
        className="split-handle"
        aria-orientation="vertical"
        aria-label="Ширина правой панели"
        title="Потяните, чтобы изменить ширину"
        onMouseDown={(e) => startResize("rail", e)}
        onDoubleClick={() => setLayout((prev) => ({ ...prev, rail: 340 }))}
      />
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
                  {action.label("resume", "Продолжить", "Возвращаю…")}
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
              {action.label("takeover", "Взять управление", "Беру управление…")}
            </button>
            <button
              className={action.cls("resume", "ok")}
              disabled={Boolean(action.busyId)}
              onClick={() => void resumeBot()}
            >
              {action.label("resume", "Продолжить", "Возвращаю…")}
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
          geminiLane={geminiLane}
          onClose={() => setSettingsOpen(false)}
          onSave={setSettings}
          onCursor={setCursor}
        />
      )}
      {(newOpen || editingBot) && (
        <BotEditorModal
          bot={editingBot}
          models={models}
          defaultModel={settings?.defaultModel || "composer-2.5"}
          geminiLane={geminiLane}
          onClose={() => {
            setNewOpen(false);
            setEditingBot(undefined);
          }}
          onSaved={(bot) => {
            setBots((prev) => {
              const exists = prev.some((b) => b.id === bot.id);
              return exists ? prev.map((b) => (b.id === bot.id ? bot : b)) : [...prev, bot];
            });
            if (!editingBot) setSelection({ kind: "bot", id: bot.id });
            setNewOpen(false);
            setEditingBot(undefined);
          }}
        />
      )}
      {groupEditor && (
        <GroupEditorModal
          key={groupEditor === "new" ? "new" : groupEditor.id}
          group={groupEditor === "new" ? undefined : groupEditor}
          bots={bots}
          onClose={() => setGroupEditor(undefined)}
          onSaved={(group) => {
            setGroups((prev) => {
              const exists = prev.some((g) => g.id === group.id);
              return exists ? prev.map((g) => (g.id === group.id ? group : g)) : [...prev, group];
            });
            setSelection({ kind: "group", id: group.id });
            setGroupEditor(undefined);
          }}
          onDeleted={(id) => {
            setGroups((prev) => prev.filter((g) => g.id !== id));
            if (selection?.kind === "group" && selection.id === id) {
              setSelection(bots[0] ? { kind: "bot", id: bots[0].id } : undefined);
            }
            setGroupEditor(undefined);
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

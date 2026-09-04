import { useEffect, useRef, useState } from "react";
import { api } from "./api";
import { notify } from "./feedback";
import type { ComputerInput, ComputerInputResult, ComputerStatus } from "./types";

const SPECIAL: Record<string, string> = {
  Enter: "Enter",
  Tab: "Tab",
  Escape: "Escape",
  Backspace: "Backspace",
  Delete: "Delete",
  ArrowLeft: "ArrowLeft",
  ArrowRight: "ArrowRight",
  ArrowUp: "ArrowUp",
  ArrowDown: "ArrowDown",
  Home: "Home",
  End: "End",
  PageUp: "PageUp",
  PageDown: "PageDown",
};

function buttonOf(btn: number): "left" | "right" | "middle" {
  if (btn === 2) return "right";
  if (btn === 1) return "middle";
  return "left";
}

function coords(el: HTMLElement, clientX: number, clientY: number) {
  const rect = el.getBoundingClientRect();
  const nx = rect.width ? (clientX - rect.left) / rect.width : 0;
  const ny = rect.height ? (clientY - rect.top) / rect.height : 0;
  return {
    nx: Math.min(1, Math.max(0, nx)),
    ny: Math.min(1, Math.max(0, ny)),
  };
}

function letterFromEvent(e: KeyboardEvent): string {
  if (e.code.startsWith("Key") && e.code.length === 4) return e.code.slice(3).toLowerCase();
  if (e.key.length === 1 && /[a-z]/i.test(e.key)) return e.key.toLowerCase();
  return "";
}

export function ComputerModal({
  botId,
  botName,
  onClose,
  onStatus,
}: {
  botId: string;
  botName: string;
  onClose: () => void;
  onStatus: (status: ComputerStatus) => void;
}) {
  const [shot, setShot] = useState(0);
  const [status, setStatus] = useState<ComputerStatus>();
  const [urlDraft, setUrlDraft] = useState("");
  const [editingUrl, setEditingUrl] = useState(false);
  const [pageFocused, setPageFocused] = useState(false);
  const [going, setGoing] = useState(false);
  const [busy, setBusy] = useState<"take" | "resume" | null>(null);
  const stageRef = useRef<HTMLDivElement>(null);
  const lastMove = useRef(0);
  const pageFocusedRef = useRef(pageFocused);
  pageFocusedRef.current = pageFocused;
  const live = Boolean(status?.takeover);
  const liveRef = useRef(live);
  liveRef.current = live;
  const onStatusRef = useRef(onStatus);
  onStatusRef.current = onStatus;

  useEffect(() => {
    const t = setInterval(() => setShot((n) => n + 1), liveRef.current ? 400 : 1200);
    return () => clearInterval(t);
  }, [botId]);

  useEffect(() => {
    void api
      .computerStatus(botId)
      .then((s) => {
        setStatus(s);
        onStatusRef.current(s);
        if (!editingUrl) setUrlDraft(s.url || "");
      })
      .catch(() => undefined);
  }, [shot, botId, editingUrl]);

  useEffect(() => {
    if (live) stageRef.current?.focus();
  }, [live, botId]);

  async function send(body: ComputerInput): Promise<ComputerInputResult | undefined> {
    if (!liveRef.current) return undefined;
    try {
      const next = await api.computerInput(body);
      setStatus(next);
      onStatus(next);
      if (!editingUrl && next.url) setUrlDraft(next.url);
      return next;
    } catch (err) {
      notify("err", err instanceof Error ? err.message : String(err));
      return undefined;
    }
  }

  const sendRef = useRef(send);
  sendRef.current = send;

  useEffect(() => {
    const el = stageRef.current;
    if (!el) return;
    const onWheel = (e: WheelEvent) => {
      if (!liveRef.current) return;
      e.preventDefault();
      void sendRef.current({ botId, kind: "scroll", dy: e.deltaY });
    };
    el.addEventListener("wheel", onWheel, { passive: false });
    return () => el.removeEventListener("wheel", onWheel);
  }, [botId]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (!liveRef.current || !pageFocusedRef.current) return;
      const target = e.target as HTMLElement | null;
      if (target?.closest?.("input.computer-url, textarea, select")) return;

      if (e.key === "Tab") e.preventDefault();

      if (e.ctrlKey || e.metaKey) {
        const letter = letterFromEvent(e);
        if (letter === "c") {
          e.preventDefault();
          e.stopPropagation();
          void (async () => {
            const next = await sendRef.current({ botId, kind: "copy" });
            const text = next?.copiedText?.trim() ?? "";
            if (text) {
              await navigator.clipboard.writeText(text).catch(() => undefined);
              notify("ok", `Скопировано (${text.length} симв.)`);
            } else {
              notify(
                "err",
                "На странице нет выделения. Кликните в кадр, протяните мышью, затем Ctrl+C.",
              );
            }
          })();
          return;
        }
        if (letter === "v") {
          e.preventDefault();
          e.stopPropagation();
          void (async () => {
            const clip = await navigator.clipboard.readText().catch(() => "");
            if (!clip) {
              notify("err", "Буфер Windows пуст");
              return;
            }
            await sendRef.current({ botId, kind: "paste", text: clip });
            notify("ok", "Вставлено на страницу бота");
          })();
          return;
        }
        if (letter && "axz".includes(letter)) {
          e.preventDefault();
          void sendRef.current({ botId, kind: "key", key: `Control+${letter}` }).then(() => {
            notify("ok", `На страницу: Ctrl+${letter.toUpperCase()}`);
          });
          return;
        }
        if (letter === "t" || letter === "w" || letter === "n" || e.key === "Tab") {
          e.preventDefault();
          notify(
            "err",
            "Вкладок Chrome нет в этом кадре. Вкладки и 2FA — в окне Chromium на этом ПК.",
          );
          return;
        }
        return;
      }

      const special = SPECIAL[e.key];
      if (special) {
        e.preventDefault();
        void sendRef.current({ botId, kind: "key", key: special });
        return;
      }
      if (e.key.length === 1 && !e.altKey) {
        e.preventDefault();
        void sendRef.current({ botId, kind: "type", text: e.key });
      }
    };
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, [botId]);

  async function go() {
    if (!live) {
      notify("err", "Сначала «Взять управление», иначе бот сам ходит по страницам");
      return;
    }
    const url = urlDraft.trim();
    if (!url) {
      notify("err", "Введите адрес");
      return;
    }
    setGoing(true);
    notify("wait", "Переход…");
    setEditingUrl(false);
    const next = await send({ botId, kind: "goto", url });
    setGoing(false);
    if (next) notify("ok", next.title || next.url || "Страница открыта");
    setPageFocused(true);
    stageRef.current?.focus();
  }

  function focusPage() {
    if (!live) {
      notify("err", "Сначала «Взять управление»");
      return;
    }
    setPageFocused(true);
    stageRef.current?.focus();
    notify("ok", "Клавиши идут в страницу бота, не в PAIT");
  }

  async function takeControl() {
    setBusy("take");
    try {
      const r = await api.takeover(botId, "Пользователь взял управление");
      if (r.status) {
        setStatus(r.status);
        onStatus(r.status);
      }
      setPageFocused(true);
      stageRef.current?.focus();
      notify("ok", "Управление у вас. Chromium на этом ПК — для вкладок и 2FA.");
    } catch (err) {
      notify("err", err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(null);
    }
  }

  async function continueBot() {
    setBusy("resume");
    try {
      const r = await api.resume(botId);
      if (r.status) {
        setStatus(r.status);
        onStatus(r.status);
      }
      setPageFocused(false);
      notify("ok", r.ok ? "Бот снова может кликать" : "Takeover не был включён");
    } catch (err) {
      notify("err", err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(null);
    }
  }

  const host = (() => {
    try {
      return status?.url ? new URL(status.url).host : "";
    } catch {
      return "";
    }
  })();

  return (
    <div className="computer-modal-back">
      <div className="computer-modal">
        <div className="computer-bar">
          <strong>{botName}</strong>
          <span className={`computer-focus-chip ${live && pageFocused ? "on" : ""}`}>
            {live ? (pageFocused ? "ввод → страница" : "смотрите") : "только смотрите"}
          </span>
          <input
            className="computer-url"
            value={urlDraft}
            placeholder="https://…"
            disabled={!live}
            onFocus={() => {
              setEditingUrl(true);
              setPageFocused(false);
            }}
            onChange={(e) => setUrlDraft(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter") {
                e.preventDefault();
                void go();
              }
            }}
          />
          <button className={`ghost${going ? " busy" : ""}`} disabled={going || !live} onClick={() => void go()}>
            {going ? "Переход…" : "Перейти"}
          </button>
          <div className="computer-bar-actions">
            <button
              className="primary"
              disabled={busy === "take" || live}
              onClick={() => void takeControl()}
            >
              {busy === "take" ? "Открываю…" : "Взять управление"}
            </button>
            <button className="ok" disabled={busy === "resume" || !live} onClick={() => void continueBot()}>
              {busy === "resume" ? "Возвращаю…" : "Продолжить"}
            </button>
            <button className="ghost" onClick={onClose}>
              Закрыть
            </button>
          </div>
        </div>
        <p className="muted computer-hint">
          В PAIT видна страница (JPEG). Вкладки, пароль и 2FA — в окне Chromium на этом ПК после
          «Взять управление». Закрытие окна не снимает takeover само.
        </p>
        <div className="computer-chrome">
          <div className="computer-tabs" aria-hidden="true">
            <div className="computer-tab on" title={status?.title || status?.url || ""}>
              {status?.title || host || "Текущая вкладка"}
            </div>
            <div className="computer-tab ghost-tab">вкладок Chrome нет</div>
          </div>
          <div
            ref={stageRef}
            className={`computer-stage${live && pageFocused ? " is-live" : " is-idle"}`}
            tabIndex={0}
            onFocus={() => live && setPageFocused(true)}
          >
            <div
              className="computer-frame"
              onContextMenu={(e) => e.preventDefault()}
              onPointerDown={(e) => {
                if (!live) return;
                (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
                setPageFocused(true);
                stageRef.current?.focus();
                const { nx, ny } = coords(e.currentTarget, e.clientX, e.clientY);
                void send({ botId, kind: "down", nx, ny, button: buttonOf(e.button) });
              }}
              onPointerMove={(e) => {
                if (!live || !e.buttons) return;
                const now = Date.now();
                if (now - lastMove.current < 40) return;
                lastMove.current = now;
                const { nx, ny } = coords(e.currentTarget, e.clientX, e.clientY);
                void send({ botId, kind: "move", nx, ny });
              }}
              onPointerUp={(e) => {
                if (!live) return;
                const { nx, ny } = coords(e.currentTarget, e.clientX, e.clientY);
                void send({ botId, kind: "up", nx, ny, button: buttonOf(e.button) });
              }}
            >
              <img src={`/api/computer/screenshot?botId=${botId}&quality=48&t=${shot}`} alt="browser" draggable={false} />
            </div>
          </div>
        </div>
        <p className="muted computer-foot">
          {status?.title || "—"}
          {live ? " · бот ждёт, пока вы закончите" : " · бот может кликать сам"}
          {live ? (
            <>
              {" · "}
              <button type="button" className="linkish" onClick={focusPage}>
                Клавиши → страница
              </button>
            </>
          ) : null}
        </p>
      </div>
    </div>
  );
}

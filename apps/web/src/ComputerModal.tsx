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
  const [pageFocused, setPageFocused] = useState(true);
  const [going, setGoing] = useState(false);
  const stageRef = useRef<HTMLDivElement>(null);
  const lastMove = useRef(0);
  const pageFocusedRef = useRef(pageFocused);
  pageFocusedRef.current = pageFocused;

  useEffect(() => {
    const t = setInterval(() => setShot((n) => n + 1), 400);
    return () => clearInterval(t);
  }, [botId]);

  useEffect(() => {
    void api
      .computerStatus(botId)
      .then((s) => {
        setStatus(s);
        onStatus(s);
        if (!editingUrl) setUrlDraft(s.url || "");
      })
      .catch(() => undefined);
  }, [shot, botId, editingUrl, onStatus]);

  useEffect(() => {
    stageRef.current?.focus();
  }, [botId]);

  async function send(body: ComputerInput): Promise<ComputerInputResult | undefined> {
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
      e.preventDefault();
      void sendRef.current({ botId, kind: "scroll", dy: e.deltaY });
    };
    el.addEventListener("wheel", onWheel, { passive: false });
    return () => el.removeEventListener("wheel", onWheel);
  }, [botId]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (!pageFocusedRef.current) return;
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
          e.stopPropagation();
          void sendRef.current({ botId, kind: "key", key: `Control+${letter}` }).then(() => {
            notify("ok", `На страницу: Ctrl+${letter.toUpperCase()}`);
          });
          return;
        }
        if (letter === "t" || letter === "w" || letter === "n" || e.key === "Tab") {
          e.preventDefault();
          notify(
            "err",
            "Нет панели вкладок Chrome: это трансляция одной страницы, не окно браузера.",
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
    setPageFocused(true);
    stageRef.current?.focus();
    notify("ok", "Клавиши идут в страницу бота, не в PAIT");
  }

  async function close() {
    notify("wait", "Закрываю окно…");
    try {
      const r = await api.resume(botId);
      if (r.status) onStatus(r.status);
      notify(
        "ok",
        r.ok ? "Окно закрыто, бот снова может кликать" : "Окно закрыто. Takeover не был включён.",
      );
    } catch (err) {
      notify("err", err instanceof Error ? err.message : String(err));
    }
    onClose();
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
          <span className={`computer-focus-chip ${pageFocused ? "on" : ""}`}>
            {pageFocused ? "ввод → страница" : "ввод → адрес"}
          </span>
          <input
            className="computer-url"
            value={urlDraft}
            placeholder="https://…"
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
          <button className={`ghost${going ? " busy" : ""}`} disabled={going} onClick={() => void go()}>
            {going ? "Переход…" : "Перейти"}
          </button>
          <button className={pageFocused ? "ok" : "ghost"} onClick={focusPage}>
            Клавиши → страница
          </button>
          <button className="primary" onClick={() => void close()}>
            Закрыть окно
          </button>
        </div>
        <p className="muted computer-hint">
          Это JPEG текущей страницы Playwright, не окно Chrome. Панели вкладок нет — у бота одна
          вкладка. Ctrl+C / Ctrl+V работают при «ввод → страница», в том числе на русской раскладке.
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
            className={`computer-stage${pageFocused ? " is-live" : " is-idle"}`}
            tabIndex={0}
            onFocus={() => setPageFocused(true)}
          >
            <div
              className="computer-frame"
              onContextMenu={(e) => e.preventDefault()}
              onPointerDown={(e) => {
                (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
                setPageFocused(true);
                stageRef.current?.focus();
                const { nx, ny } = coords(e.currentTarget, e.clientX, e.clientY);
                void send({ botId, kind: "down", nx, ny, button: buttonOf(e.button) });
              }}
              onPointerMove={(e) => {
                if (!e.buttons) return;
                const now = Date.now();
                if (now - lastMove.current < 40) return;
                lastMove.current = now;
                const { nx, ny } = coords(e.currentTarget, e.clientX, e.clientY);
                void send({ botId, kind: "move", nx, ny });
              }}
              onPointerUp={(e) => {
                const { nx, ny } = coords(e.currentTarget, e.clientX, e.clientY);
                void send({ botId, kind: "up", nx, ny, button: buttonOf(e.button) });
              }}
            >
              <img src={`/api/computer/screenshot?botId=${botId}&quality=48&t=${shot}`} alt="browser" draggable={false} />
            </div>
          </div>
        </div>
        <p className="muted">
          {status?.title || "—"}
          {status?.takeover ? " · бот ждёт, пока вы закончите в этом окне" : ""}
        </p>
      </div>
    </div>
  );
}

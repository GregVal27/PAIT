import { useEffect, useMemo, useRef, useState } from "react";
import type { ComposerDirectory } from "./types";

export type ComposerSend = {
  text: string;
  mentions?: string[];
  skillId?: string;
};

type Item = {
  kind: "everyone" | "bot" | "group" | "routine" | "skill";
  id: string;
  label: string;
  hint: string;
  insert: string;
};

function itemsFrom(dir?: ComposerDirectory): Item[] {
  if (!dir) return [];
  const items: Item[] = [
    { kind: "everyone", id: "everyone", label: "@everyone", hint: "вся группа", insert: "@everyone " },
  ];
  for (const bot of dir.bots) {
    items.push({
      kind: "bot",
      id: bot.id,
      label: `@${bot.name}`,
      hint: bot.title,
      insert: `@${bot.name} `,
    });
  }
  for (const group of dir.groups) {
    items.push({
      kind: "group",
      id: group.id,
      label: `@${group.name}`,
      hint: "групповой чат",
      insert: `@${group.name.replace(/\s+/g, "-")} `,
    });
  }
  for (const routine of dir.routines) {
    items.push({
      kind: "routine",
      id: routine.id,
      label: `@${routine.name}`,
      hint: "сценарий",
      insert: `@${routine.name.replace(/\s+/g, "-")} `,
    });
  }
  for (const skill of dir.skills) {
    items.push({
      kind: "skill",
      id: skill.id,
      label: `/${skill.slug}`,
      hint: skill.name,
      insert: `/${skill.slug} `,
    });
  }
  return items;
}

function tokenAt(text: string, caret: number): { trigger: "@" | "/"; query: string; start: number } | null {
  const left = text.slice(0, caret);
  const match = left.match(/([@/])([\p{L}\p{N}_-]*)$/u);
  if (!match || match.index == null) return null;
  return { trigger: match[1] as "@" | "/", query: match[2], start: match.index };
}

export function Composer({
  value,
  onChange,
  onSend,
  busy,
  directory,
  replyTo,
  onCancelReply,
}: {
  value: string;
  onChange: (text: string) => void;
  onSend: (payload: ComposerSend) => void;
  busy: boolean;
  directory?: ComposerDirectory;
  replyTo?: { id: string; preview: string };
  onCancelReply?: () => void;
}) {
  const areaRef = useRef<HTMLTextAreaElement>(null);
  const [caret, setCaret] = useState(0);
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(0);
  const [skillId, setSkillId] = useState<string>();

  const token = tokenAt(value, caret);
  const catalog = useMemo(() => itemsFrom(directory), [directory]);
  const filtered = useMemo(() => {
    if (!token) return [];
    const q = token.query.toLowerCase();
    return catalog
      .filter((item) => (token.trigger === "/" ? item.kind === "skill" : item.kind !== "skill"))
      .filter((item) => !q || item.label.toLowerCase().includes(q) || item.hint.toLowerCase().includes(q));
  }, [catalog, token]);

  useEffect(() => {
    setOpen(Boolean(token) && filtered.length > 0);
    setActive(0);
  }, [token?.trigger, token?.query, filtered.length]);

  function apply(item: Item) {
    if (!token) return;
    const next = value.slice(0, token.start) + item.insert + value.slice(caret);
    onChange(next);
    if (item.kind === "skill") setSkillId(item.id);
    setOpen(false);
    requestAnimationFrame(() => {
      const pos = token.start + item.insert.length;
      areaRef.current?.focus();
      areaRef.current?.setSelectionRange(pos, pos);
      setCaret(pos);
    });
  }

  function send() {
    const text = value.trim();
    if (!text) return;
    const mentions = [...text.matchAll(/@([\p{L}\p{N}_-]+)/gu)].map((m) => m[1]);
    const slash = text.match(/(?:^|\s)\/([A-Za-z0-9_-]+)/);
    const fromSlash = slash
      ? directory?.skills.find((s) => s.slug === slash[1])?.id
      : undefined;
    onSend({ text, mentions: mentions.length ? mentions : undefined, skillId: skillId || fromSlash });
    setSkillId(undefined);
  }

  return (
    <div className="composer-wrap">
      {replyTo && (
        <div className="reply-bar">
          <span>Ответ: {replyTo.preview}</span>
          <button className="ghost" type="button" onClick={onCancelReply}>
            Отмена
          </button>
        </div>
      )}
      <div className="composer">
        <div className="composer-field">
          {open && (
            <div className="mention-list">
              {filtered.slice(0, 8).map((item, i) => (
                <button
                  key={`${item.kind}-${item.id}`}
                  type="button"
                  className={i === active ? "on" : ""}
                  onMouseDown={(e) => {
                    e.preventDefault();
                    apply(item);
                  }}
                >
                  <b>{item.label}</b>
                  <small>{item.hint}</small>
                </button>
              ))}
            </div>
          )}
          <textarea
            ref={areaRef}
            value={value}
            placeholder="Задача…  @бот  @everyone  /skill"
            onChange={(e) => {
              onChange(e.target.value);
              setCaret(e.target.selectionStart);
              // Auto-expand
              if (areaRef.current) {
                areaRef.current.style.height = "auto";
                areaRef.current.style.height = `${Math.min(areaRef.current.scrollHeight, 200)}px`;
              }
            }}
            onClick={(e) => setCaret(e.currentTarget.selectionStart)}
            onKeyUp={(e) => setCaret(e.currentTarget.selectionStart)}
            onKeyDown={(e) => {
              if (open && filtered.length) {
                if (e.key === "ArrowDown") {
                  e.preventDefault();
                  setActive((n) => Math.min(filtered.length - 1, n + 1));
                  return;
                }
                if (e.key === "ArrowUp") {
                  e.preventDefault();
                  setActive((n) => Math.max(0, n - 1));
                  return;
                }
                if (e.key === "Tab" || (e.key === "Enter" && !e.ctrlKey && !e.metaKey && !e.shiftKey)) {
                  e.preventDefault();
                  apply(filtered[active] ?? filtered[0]);
                  return;
                }
                if (e.key === "Escape") {
                  setOpen(false);
                  return;
                }
              }
              if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) {
                e.preventDefault();
                send();
              }
            }}
          />
        </div>
        <button
          className="primary"
          disabled={busy || !value.trim()}
          onClick={send}
          title="Отправить (Ctrl+Enter)"
          aria-label="Отправить"
        >
          {busy ? (
            <span className="status-dot on" style={{ margin: 0, width: 6, height: 6 }} />
          ) : (
            <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              <line x1="12" y1="19" x2="12" y2="5" />
              <polyline points="5 12 12 5 19 12" />
            </svg>
          )}
        </button>
      </div>
    </div>
  );
}

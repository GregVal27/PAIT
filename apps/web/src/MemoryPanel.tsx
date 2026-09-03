import { useEffect, useState } from "react";
import { api } from "./api";
import { notify, runNotified } from "./feedback";
import type { Memory } from "./types";

export function MemoryPanel({ botId, tick }: { botId: string; tick?: number }) {
  const [items, setItems] = useState<Memory[]>([]);
  const [kind, setKind] = useState<Memory["kind"]>("fact");
  const [content, setContent] = useState("");
  const [error, setError] = useState("");

  async function refresh() {
    const data = await api.memories(botId);
    setItems(data.memories);
  }

  useEffect(() => {
    void refresh().catch((err: Error) => setError(err.message));
  }, [botId, tick]);

  return (
    <section className="panel">
      <h3>Память роли</h3>
      <p className="muted">Факты и предпочтения отдельно от транскрипта. Бот тоже пишет сюда через remember.</p>
      {items.length === 0 && <p className="muted">Пока пусто</p>}
      {items.map((m) => (
        <div className="routine" key={m.id}>
          <b>{m.kind === "preference" ? "предпочтение" : "факт"}</b>
          <p>{m.content}</p>
          <button
            className="ghost"
            onClick={() => void runNotified("Забываю…", () => api.deleteMemory(m.id).then(refresh), "Запись забыта")}
          >
            Забыть
          </button>
        </div>
      ))}
      <div className="field">
        <label>Новая запись</label>
        <select value={kind} onChange={(e) => setKind(e.target.value as Memory["kind"])}>
          <option value="fact">факт</option>
          <option value="preference">предпочтение</option>
        </select>
      </div>
      <div className="field">
        <textarea
          value={content}
          onChange={(e) => setContent(e.target.value)}
          placeholder="Предпочитает краткие ответы на русском"
        />
      </div>
      {error && <p className="muted">{error}</p>}
      <button
        className="ghost"
        onClick={() => {
          if (!content.trim()) return;
          void api
            .addMemory(botId, { kind, content: content.trim() })
            .then(() => {
              setContent("");
              notify("ok", "Записано в память роли");
              return refresh();
            })
            .catch((err: Error) => setError(err.message));
        }}
      >
        Запомнить
      </button>
    </section>
  );
}

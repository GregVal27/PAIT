import { useEffect, useState } from "react";
import { api } from "./api";
import type { Artifact } from "./types";

export function ArtifactsPanel({ botId, tick }: { botId?: string; tick?: number }) {
  const [items, setItems] = useState<Artifact[]>([]);

  useEffect(() => {
    void api
      .artifacts(botId)
      .then((d) => setItems(d.artifacts))
      .catch(() => undefined);
  }, [botId, tick]);

  return (
    <section className="panel">
      <h3>Артефакты</h3>
      <p className="muted">Файлы workspace этого бота на хосте. Не общий диск команды.</p>
      {items.length === 0 && <p className="muted">Пока пусто</p>}
      {items.map((a) => (
        <div className="artifact" key={`${a.botId}-${a.relative}`}>
          <b>{a.relative}</b>
          <span className="muted">
            {" "}
            {(a.size / 1024).toFixed(1)} КБ · {new Date(a.updatedAt).toLocaleString("ru")}
          </span>
        </div>
      ))}
    </section>
  );
}

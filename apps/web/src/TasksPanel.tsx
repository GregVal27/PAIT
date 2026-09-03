import { useEffect, useState } from "react";
import { api } from "./api";
import { notify } from "./feedback";
import type { Task } from "./types";

export function TasksPanel({
  botId,
  groupId,
  tick,
}: {
  botId?: string;
  groupId?: string;
  tick?: number;
}) {
  const [tasks, setTasks] = useState<Task[]>([]);
  const [title, setTitle] = useState("");
  const [goal, setGoal] = useState("");
  const [sources, setSources] = useState("");
  const [deliverable, setDeliverable] = useState("");

  async function refresh() {
    const data = await api.tasks({ botId, groupId });
    setTasks(data.tasks);
  }

  useEffect(() => {
    void refresh().catch(() => undefined);
  }, [botId, groupId, tick]);

  return (
    <section className="panel">
      <h3>Задача</h3>
      <p className="muted">Цель, источники, что нельзя без approval, что сдать. Попадает в промпт бота.</p>
      {tasks.filter((t) => t.status === "open").map((t) => (
        <div className="task-card" key={t.id}>
          <b>{t.title}</b>
          <p>{t.goal}</p>
          {t.sources && <p className="muted">Источники: {t.sources}</p>}
          {t.requireApproval && <p className="muted">Нельзя без approval</p>}
          {t.deliverable && <p className="muted">Сдать: {t.deliverable}</p>}
          <button className="ghost" onClick={() => void api.updateTask(t.id, { status: "done" }).then(refresh)}>
            Готово
          </button>
        </div>
      ))}
      <div className="field">
        <label>Название</label>
        <input value={title} onChange={(e) => setTitle(e.target.value)} />
      </div>
      <div className="field">
        <label>Цель</label>
        <textarea value={goal} onChange={(e) => setGoal(e.target.value)} />
      </div>
      <div className="field">
        <label>Источники</label>
        <input value={sources} onChange={(e) => setSources(e.target.value)} />
      </div>
      <div className="field">
        <label>Что сдать</label>
        <input value={deliverable} onChange={(e) => setDeliverable(e.target.value)} />
      </div>
      <button
        className="primary"
        onClick={() => {
          if (!title.trim() || !goal.trim()) return;
          void api
            .createTask({
              botId,
              groupId,
              title: title.trim(),
              goal: goal.trim(),
              sources,
              deliverable,
              requireApproval: true,
            })
            .then(() => {
              setTitle("");
              setGoal("");
              setSources("");
              setDeliverable("");
              notify("ok", "Карточка задачи создана");
              return refresh();
            })
            .catch((err: Error) => notify("err", err.message));
        }}
      >
        Поставить задачу
      </button>
    </section>
  );
}

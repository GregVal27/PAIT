import { useEffect, useState } from "react";
import { api } from "./api";
import { notify, runNotified } from "./feedback";
import type { Skill } from "./types";

export function SkillsPanel({
  botId,
  groupId,
  tick,
}: {
  botId?: string;
  groupId?: string;
  tick?: number;
}) {
  const [skills, setSkills] = useState<Skill[]>([]);
  const [enabled, setEnabled] = useState<string[] | null>(null);
  const [name, setName] = useState("");
  const [body, setBody] = useState("");
  const [requiresApproval, setRequiresApproval] = useState(true);
  const [error, setError] = useState("");
  const [runningId, setRunningId] = useState<string | null>(null);

  async function refresh() {
    const data = await api.skills();
    setSkills(data.skills);
    if (botId) {
      const attached = await api.botSkills(botId);
      setEnabled(attached.skillIds);
    } else {
      setEnabled(null);
    }
  }

  useEffect(() => {
    void refresh().catch((err: Error) => setError(err.message));
  }, [botId, tick]);

  function isOn(id: string): boolean {
    if (enabled == null) return true;
    return enabled.includes(id);
  }

  async function toggle(id: string, on: boolean) {
    if (!botId) return;
    const current = enabled == null ? skills.map((s) => s.id) : [...enabled];
    const next = on ? [...new Set([...current, id])] : current.filter((x) => x !== id);
    const allOn = next.length === skills.length;
    const saved = await api.setBotSkills(botId, allOn ? null : next);
    setEnabled(saved.skillIds);
  }

  return (
    <section className="panel">
      <h3>Skills</h3>
      <p className="muted">
        Markdown-сценарии. В composer наберите <code>/</code>. «Прогон» отправляет skill как задачу.
      </p>
      {skills.map((skill) => (
        <div className="routine" key={skill.id}>
          <b>
            /{skill.slug} <span className="muted">{skill.name}</span>
          </b>
          <p>{skill.body.slice(0, 160)}{skill.body.length > 160 ? "…" : ""}</p>
          {skill.requiresApproval && <p className="muted">Шаги с внешним действием требуют approval</p>}
          <div className="row">
            {botId && (
              <label className="check">
                <input
                  type="checkbox"
                  checked={isOn(skill.id)}
                  onChange={(e) => void toggle(skill.id, e.target.checked)}
                />
                Для этого бота
              </label>
            )}
            <button
              className={`ghost${runningId === skill.id ? " busy" : ""}`}
              disabled={runningId === skill.id}
              onClick={() => {
                setRunningId(skill.id);
                void runNotified(
                  `Прогон /${skill.slug}…`,
                  () => api.runSkill(skill.id, { botId, groupId }),
                  `Прогон /${skill.slug} запущен`,
                )
                  .catch((err: Error) => setError(err.message))
                  .finally(() => setRunningId(null));
              }}
            >
              {runningId === skill.id ? "Запуск…" : "Прогон"}
            </button>
            <button
              className="danger"
              onClick={() =>
                void runNotified("Удаляю skill…", () => api.deleteSkill(skill.id).then(refresh), "Skill удалён")
              }
            >
              Удалить
            </button>
          </div>
        </div>
      ))}
      <div className="field">
        <label>Название</label>
        <input value={name} onChange={(e) => setName(e.target.value)} placeholder="Разбор входящих" />
      </div>
      <div className="field">
        <label>Когда использовать, входы, шаги, валидация, approval</label>
        <textarea value={body} onChange={(e) => setBody(e.target.value)} />
      </div>
      <label className="check">
        <input
          type="checkbox"
          checked={requiresApproval}
          onChange={(e) => setRequiresApproval(e.target.checked)}
        />
        Есть шаги, которые требуют approval
      </label>
      {error && <p className="muted">{error}</p>}
      <div className="row">
        <button
          className="ghost"
          onClick={() => {
            void api
              .skillFromChat({ botId, groupId, name: "Повтор прогона" })
              .then(() => {
                notify("ok", "Skill из последнего прогона. Прогон остановится на approval.");
                return refresh();
              })
              .catch((err: Error) => setError(err.message));
          }}
        >
          Сохранить как skill
        </button>
        <button
          className="primary"
          onClick={() => {
            if (!name.trim() || !body.trim()) return;
            setError("");
            void api
              .createSkill({ name: name.trim(), body: body.trim(), requiresApproval })
              .then(() => {
                setName("");
                setBody("");
                notify("ok", "Skill сохранён");
                return refresh();
              })
              .catch((err: Error) => setError(err.message));
          }}
        >
          Сохранить skill
        </button>
      </div>
    </section>
  );
}

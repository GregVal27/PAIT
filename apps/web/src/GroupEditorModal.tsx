import { useState } from "react";
import { api } from "./api";
import { notify } from "./feedback";
import { ROLE_LABEL } from "./roles";
import type { Bot, Group } from "./types";

export function GroupEditorModal({
  group,
  bots,
  onClose,
  onSaved,
  onDeleted,
}: {
  group?: Group;
  bots: Bot[];
  onClose: () => void;
  onSaved: (group: Group) => void;
  onDeleted?: (id: string) => void;
}) {
  const editing = Boolean(group);
  const [name, setName] = useState(group?.name ?? "");
  const [ids, setIds] = useState<string[]>(group?.memberIds ?? []);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  function toggle(id: string, checked: boolean) {
    setIds((prev) => (checked ? [...prev, id] : prev.filter((x) => x !== id)));
  }

  function save() {
    setError("");
    setBusy(true);
    const payload = { name: name.trim(), memberIds: ids };
    const done = editing
      ? api.updateGroup(group!.id, payload).then((r) => r.group)
      : api.createGroup(payload).then((r) => r.group);
    void done
      .then((saved) => {
        notify("ok", editing ? `Группа «${saved.name}» сохранена` : `Группа «${saved.name}» создана`);
        onSaved(saved);
      })
      .catch((err: Error) => setError(err.message))
      .finally(() => setBusy(false));
  }

  function remove() {
    if (!group) return;
    if (!confirm(`Удалить групповой чат «${group.name}»?`)) return;
    setBusy(true);
    void api
      .deleteGroup(group.id)
      .then(() => {
        notify("ok", "Групповой чат удалён");
        onDeleted?.(group.id);
      })
      .catch((err: Error) => setError(err.message))
      .finally(() => setBusy(false));
  }

  return (
    <div className="modal-back">
      <div className="modal" onClick={(e) => e.stopPropagation()}>
        <h2>{editing ? `Группа · ${group?.name}` : "Групповой чат"}</h2>
        <p className="muted">
          Несколько ботов в одном чате. Сообщение получает координатор, если он в составе, иначе
          первый участник — дальше они передают работу друг другу. Провайдер у каждого бота свой.
        </p>
        <div className="field">
          <label>Название</label>
          <input
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder="Операции"
            autoFocus
          />
        </div>
        <div className="field">
          <label>Участники (минимум двое)</label>
          {bots.length < 2 ? (
            <p className="muted">Сначала создайте хотя бы двух ботов — потом соберите группу.</p>
          ) : (
            <div className="member-list">
              {bots.map((bot) => (
                <label key={bot.id} className="check">
                  <input
                    type="checkbox"
                    checked={ids.includes(bot.id)}
                    onChange={(e) => toggle(bot.id, e.target.checked)}
                  />
                  <span>
                    {bot.name} · {ROLE_LABEL[bot.role]}
                  </span>
                </label>
              ))}
            </div>
          )}
        </div>
        {error && <p className="muted">{error}</p>}
        <div className="row">
          <button className="primary" disabled={busy || ids.length < 2} onClick={save}>
            {editing ? "Сохранить" : "Создать"}
          </button>
          {editing && (
            <button className="danger" disabled={busy} onClick={remove}>
              Удалить
            </button>
          )}
          <button className="ghost" disabled={busy} onClick={onClose}>
            Отмена
          </button>
        </div>
      </div>
    </div>
  );
}

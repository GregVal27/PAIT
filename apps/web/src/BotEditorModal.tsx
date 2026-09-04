import { useState } from "react";
import { api } from "./api";
import { notify } from "./feedback";
import { DEFAULT_INSTRUCTIONS, ROLE_INFO, ROLE_TITLE, modelSupportsFast } from "./roles";
import type { Bot, BotRole, ModelInfo } from "./types";

export function BotEditorModal({
  bot,
  models,
  defaultModel,
  onClose,
  onSaved,
}: {
  bot?: Bot;
  models: ModelInfo[];
  defaultModel: string;
  onClose: () => void;
  onSaved: (bot: Bot) => void;
}) {
  const editing = Boolean(bot);
  const [name, setName] = useState(bot?.name ?? "");
  const [title, setTitle] = useState(bot?.title ?? ROLE_TITLE.operator);
  const [role, setRole] = useState<BotRole>(bot?.role ?? "operator");
  const [description, setDescription] = useState(bot?.description ?? DEFAULT_INSTRUCTIONS.operator);
  const [modelId, setModelId] = useState(bot?.modelId ?? defaultModel);
  const [fast, setFast] = useState(bot?.fast ?? false);
  const [busy, setBusy] = useState(false);

  function applyRoleTemplate(next: BotRole) {
    setTitle(ROLE_TITLE[next]);
    setDescription(DEFAULT_INSTRUCTIONS[next]);
  }

  return (
    <div className="modal-back" onClick={onClose}>
      <div className="modal wide" onClick={(e) => e.stopPropagation()}>
        <h2>{editing ? `Настройки · ${bot?.name}` : "Новый бот"}</h2>
        <div className="field">
          <label>Имя</label>
          <input value={name} onChange={(e) => setName(e.target.value)} placeholder="Например, Оператор" />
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
              if (!editing) applyRoleTemplate(next);
              else if (title === ROLE_TITLE[role]) setTitle(ROLE_TITLE[next]);
            }}
          >
            <option value="coordinator">coordinator — координатор</option>
            <option value="operator">operator — оператор</option>
            <option value="researcher">researcher — исследователь</option>
            <option value="coder">coder — кодер</option>
            <option value="general">general — универсальный</option>
          </select>
          <p className="role-help">{ROLE_INFO[role]}</p>
          {editing && (
            <button type="button" className="ghost" onClick={() => applyRoleTemplate(role)}>
              Подставить шаблон роли
            </button>
          )}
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
            disabled={busy || !name.trim()}
            onClick={() => {
              setBusy(true);
              const payload = { name: name.trim(), title, role, description, modelId, fast };
              const done = editing
                ? api.updateBot(bot!.id, payload).then((r) => r.bot)
                : api.createBot(payload).then((r) => r.bot);
              void done
                .then((saved) => {
                  notify("ok", editing ? `«${saved.name}» сохранён` : `Бот ${saved.name} создан`);
                  onSaved(saved);
                })
                .catch((err: Error) => notify("err", err.message))
                .finally(() => setBusy(false));
            }}
          >
            {editing ? "Сохранить" : "Создать"}
          </button>
          <button className="ghost" onClick={onClose}>
            Отмена
          </button>
        </div>
      </div>
    </div>
  );
}

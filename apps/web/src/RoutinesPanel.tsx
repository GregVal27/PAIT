import { useEffect, useState } from "react";
import { api } from "./api";
import { notify, runNotified } from "./feedback";
import type { Routine } from "./types";

function intervalParts(minutes: number): { amount: number; unit: "min" | "hour" | "day" } {
  if (minutes >= 1440 && minutes % 1440 === 0) return { amount: minutes / 1440, unit: "day" };
  if (minutes >= 60 && minutes % 60 === 0) return { amount: minutes / 60, unit: "hour" };
  return { amount: minutes, unit: "min" };
}

function toMinutes(amount: number, unit: "min" | "hour" | "day"): number {
  if (unit === "day") return Math.max(1, amount) * 1440;
  if (unit === "hour") return Math.max(1, amount) * 60;
  return Math.max(1, amount);
}

function fmt(ts: number | null): string {
  if (!ts) return "—";
  return new Date(ts).toLocaleString("ru");
}

export function RoutinesPanel({
  ownerKind,
  ownerId,
  tick,
}: {
  ownerKind: "bot" | "group";
  ownerId: string;
  tick?: number;
}) {
  const [routines, setRoutines] = useState<Routine[]>([]);
  const [name, setName] = useState("");
  const [instructions, setInstructions] = useState("");
  const [amount, setAmount] = useState(30);
  const [unit, setUnit] = useState<"min" | "hour" | "day">("min");
  const [triggerKind, setTriggerKind] = useState<"interval" | "event">("interval");
  const [eventType, setEventType] = useState<"mail" | "mcp">("mail");
  const [error, setError] = useState("");

  async function refresh() {
    const data = await api.routines(ownerKind, ownerId);
    setRoutines(data.routines);
  }

  useEffect(() => {
    void refresh().catch((err: Error) => setError(err.message));
  }, [ownerKind, ownerId, tick]);

  return (
    <section className="panel">
      <h3>Сценарии</h3>
      <p className="muted">
        Правила, которые {ownerKind === "bot" ? "этот бот" : "этот групповой чат"} выполняет по
        расписанию — проверка почты, сбор ссылок, статус задачи.
      </p>
      {routines.map((r) => {
        const parts = intervalParts(r.intervalMinutes);
        const unitLabel = parts.unit === "day" ? "д" : parts.unit === "hour" ? "ч" : "мин";
        return (
          <div className="routine" key={r.id}>
            <b>
              {r.name}{" "}
              <span className="muted">
                каждые {parts.amount} {unitLabel}
                {r.triggerKind === "event" ? ` · событие ${r.eventType || "mail"}` : ""}
                {r.enabled ? "" : " · пауза"}
              </span>
            </b>
            <p>{r.instructions}</p>
            <p className="muted">
              Последний запуск: {fmt(r.lastRunAt)}
              <br />
              Следующий: {fmt(r.nextRunAt)}
            </p>
            <div className="row">
              <button
                className="ghost"
                onClick={() =>
                  void runNotified(
                    r.enabled ? "Пауза…" : "Включаю…",
                    () => api.updateRoutine(r.id, { enabled: !r.enabled }).then(refresh),
                    r.enabled ? "Сценарий на паузе" : "Сценарий включён",
                  )
                }
              >
                {r.enabled ? "Пауза" : "Включить"}
              </button>
              <button
                className="ghost"
                onClick={() =>
                  void runNotified(
                    "Запускаю сценарий…",
                    () => api.runRoutine(r.id).then(refresh),
                    `Сценарий «${r.name}» запущен`,
                  )
                }
              >
                Запустить сейчас
              </button>
              <button
                className="danger"
                onClick={() =>
                  void runNotified("Удаляю сценарий…", () => api.deleteRoutine(r.id).then(refresh), "Сценарий удалён")
                }
              >
                Удалить
              </button>
            </div>
          </div>
        );
      })}
      <div className="field">
        <label>Название</label>
        <input value={name} onChange={(e) => setName(e.target.value)} placeholder="Утренняя почта" />
      </div>
      <div className="field">
        <label>Что сделать</label>
        <textarea
          value={instructions}
          onChange={(e) => setInstructions(e.target.value)}
          placeholder="Проверь входящие и кратко перескажи новое…"
        />
      </div>
      <div className="field">
        <label>Триггер</label>
        <select value={triggerKind} onChange={(e) => setTriggerKind(e.target.value as "interval" | "event")}>
          <option value="interval">интервал</option>
          <option value="event">событие (письмо / MCP)</option>
        </select>
      </div>
      {triggerKind === "event" && (
        <div className="field">
          <label>Событие</label>
          <select value={eventType} onChange={(e) => setEventType(e.target.value as "mail" | "mcp")}>
            <option value="mail">письмо</option>
            <option value="mcp">MCP</option>
          </select>
        </div>
      )}
      {triggerKind === "interval" && (
        <div className="field">
          <label>Интервал</label>
          <div className="row">
            <input
              type="number"
              min={1}
              value={amount}
              onChange={(e) => setAmount(Number(e.target.value) || 1)}
              style={{ width: 80 }}
            />
            <select value={unit} onChange={(e) => setUnit(e.target.value as typeof unit)}>
              <option value="min">минут</option>
              <option value="hour">часов</option>
              <option value="day">дней</option>
            </select>
          </div>
        </div>
      )}
      {error && <p className="muted">{error}</p>}
      <button
        className="primary"
        onClick={() => {
          if (!name.trim() || !instructions.trim()) return;
          setError("");
          void api
            .createRoutine({
              ownerKind,
              ownerId,
              name: name.trim(),
              instructions: instructions.trim(),
              intervalMinutes: toMinutes(amount, unit),
              triggerKind,
              eventType: triggerKind === "event" ? eventType : undefined,
            })
            .then(() => {
              setName("");
              setInstructions("");
              notify("ok", "Сценарий создан");
              return refresh();
            })
            .catch((err: Error) => setError(err.message));
        }}
      >
        Добавить сценарий
      </button>
    </section>
  );
}

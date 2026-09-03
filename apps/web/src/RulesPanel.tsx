import { useEffect, useState } from "react";
import { api } from "./api";
import { notify, runNotified } from "./feedback";
import type { ApprovalRule } from "./types";

export function RulesPanel({ tick }: { tick?: number }) {
  const [rules, setRules] = useState<ApprovalRule[]>([]);
  const [action, setAction] = useState("browser_click");
  const [host, setHost] = useState("");
  const [kind, setKind] = useState<ApprovalRule["kind"]>("always_allow");
  const [error, setError] = useState("");

  async function refresh() {
    const data = await api.rules();
    setRules(data.rules);
  }

  useEffect(() => {
    void refresh().catch((err: Error) => setError(err.message));
  }, [tick]);

  return (
    <section className="panel">
      <h3>Правила Auto-review</h3>
      <p className="muted">
        Узкие правила, как в Grok Bot. Always Allow пропускает действие. Require Approval спрашивает
        даже без «опасного» текста на кнопке.
      </p>
      {rules.map((rule) => (
        <div className="routine" key={rule.id}>
          <b>{rule.kind === "require" ? "Require" : "Always allow"}</b>
          <p>
            {rule.action}
            {rule.host ? ` · ${rule.host}` : " · любой хост"}
          </p>
          <button
            className="danger"
            onClick={() =>
              void runNotified("Удаляю правило…", () => api.deleteRule(rule.id).then(refresh), "Правило удалено")
            }
          >
            Удалить
          </button>
        </div>
      ))}
      <div className="field">
        <label>Действие</label>
        <input
          value={action}
          onChange={(e) => setAction(e.target.value)}
          placeholder="browser_click"
        />
      </div>
      <div className="field">
        <label>Хост (необязательно)</label>
        <input value={host} onChange={(e) => setHost(e.target.value)} placeholder="mail.google.com" />
      </div>
      <div className="field">
        <label>Режим</label>
        <select value={kind} onChange={(e) => setKind(e.target.value as ApprovalRule["kind"])}>
          <option value="always_allow">Always Allow</option>
          <option value="require">Require Approval</option>
        </select>
      </div>
      {error && <p className="muted">{error}</p>}
      <button
        className="ghost"
        onClick={() => {
          if (!action.trim()) return;
          void api
            .addRule({ action: action.trim(), host: host.trim() || undefined, kind })
            .then(() => {
              setHost("");
              notify("ok", "Правило добавлено");
              return refresh();
            })
            .catch((err: Error) => setError(err.message));
        }}
      >
        Добавить правило
      </button>
    </section>
  );
}

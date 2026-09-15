import { useState } from "react";
import { api } from "./api";
import { notify } from "./feedback";
import { PAIT_VERSION } from "./version";

export function LoginScreen({
  setupRequired,
  onDone,
}: {
  setupRequired: boolean;
  onDone: () => void;
}) {
  const [password, setPassword] = useState("");
  const [name, setName] = useState("operator");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  async function submit() {
    setBusy(true);
    setError("");
    try {
      if (setupRequired) await api.setup(password, name);
      else await api.loginPait(password, name);
      notify("ok", setupRequired ? "Пароль задан" : "Вход выполнен");
      onDone();
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="login-gate">
      <div className="modal">
        <h2>{setupRequired ? "Пароль хоста PAIT" : "Вход в команду"}</h2>
        <p className="muted">v{PAIT_VERSION}</p>
        <p className="muted">
          {setupRequired
            ? "Один пароль на хост. С другого ПК и из Telegram вы подключаетесь к этому процессу, а не копируете браузеры."
            : "Тот же хост, те же боты. Без сессии API не отдаёт данные."}
        </p>
        {setupRequired && (
          <div className="field">
            <label>Имя</label>
            <input value={name} onChange={(e) => setName(e.target.value)} />
          </div>
        )}
        <div className="field">
          <label>Пароль (от 8 символов)</label>
          <input
            type="password"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            onKeyDown={(e) => e.key === "Enter" && void submit()}
          />
        </div>
        {error && <p className="muted">{error}</p>}
        <button className="primary" disabled={busy || password.length < 8} onClick={() => void submit()}>
          {setupRequired ? "Создать хост" : "Войти"}
        </button>
      </div>
    </div>
  );
}

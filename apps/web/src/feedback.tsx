import { useEffect, useState } from "react";

export type ToastKind = "ok" | "wait" | "err";
export type Toast = { kind: ToastKind; text: string; id: number };

let seq = 0;
const listeners = new Set<(toast: Toast) => void>();

export function notify(kind: ToastKind, text: string) {
  const toast: Toast = { kind, text, id: ++seq };
  for (const listener of listeners) listener(toast);
}

export async function runNotified<T>(
  wait: string,
  fn: () => Promise<T>,
  ok: string | ((result: T) => string),
): Promise<T | undefined> {
  notify("wait", wait);
  try {
    const result = await fn();
    notify("ok", typeof ok === "function" ? ok(result) : ok);
    return result;
  } catch (err) {
    notify("err", err instanceof Error ? err.message : String(err));
    return undefined;
  }
}

export function useToast() {
  const [toast, setToast] = useState<Toast | null>(null);

  useEffect(() => {
    const listener = (next: Toast) => setToast(next);
    listeners.add(listener);
    return () => {
      listeners.delete(listener);
    };
  }, []);

  useEffect(() => {
    if (!toast || toast.kind === "wait") return;
    const timer = window.setTimeout(() => setToast(null), 2800);
    return () => window.clearTimeout(timer);
  }, [toast]);

  return toast;
}

export function ToastHost() {
  const toast = useToast();
  if (!toast) return null;
  return (
    <div className={`app-toast ${toast.kind}`} role="status">
      {toast.text}
    </div>
  );
}

export function useActionPulse() {
  const [busyId, setBusyId] = useState<string | null>(null);
  const [doneId, setDoneId] = useState<string | null>(null);

  async function run(id: string, wait: string, fn: () => Promise<string>) {
    setBusyId(id);
    notify("wait", wait);
    try {
      const message = await fn();
      notify("ok", message);
      setBusyId(null);
      setDoneId(id);
      window.setTimeout(() => setDoneId((cur) => (cur === id ? null : cur)), 1600);
    } catch (err) {
      setBusyId(null);
      notify("err", err instanceof Error ? err.message : String(err));
    }
  }

  function cls(id: string, base: string) {
    const parts = [base];
    if (busyId === id) parts.push("busy");
    if (doneId === id) parts.push("just-ok");
    return parts.join(" ");
  }

  function label(id: string, idle: string, pending: string) {
    if (busyId === id) return pending;
    if (doneId === id) return "Готово";
    return idle;
  }

  return { run, cls, label, busyId };
}

import { createHash, randomBytes, scryptSync, timingSafeEqual } from "node:crypto";
import type { Request, Response, NextFunction } from "express";
import { db } from "./db.ts";
import { actorStore, type Actor } from "./actor.ts";

export type User = {
  id: string;
  name: string;
  createdAt: number;
};

const SESSION_MS = 14 * 24 * 60 * 60 * 1000;
const COOKIE = "pait_session";

function hashPassword(password: string): string {
  const salt = randomBytes(16);
  const hash = scryptSync(password, salt, 32);
  return `scrypt:${salt.toString("hex")}:${hash.toString("hex")}`;
}

function verifyPassword(password: string, stored: string): boolean {
  const [kind, saltHex, hashHex] = stored.split(":");
  if (kind !== "scrypt" || !saltHex || !hashHex) return false;
  const actual = scryptSync(password, Buffer.from(saltHex, "hex"), 32);
  const expected = Buffer.from(hashHex, "hex");
  if (actual.length !== expected.length) return false;
  return timingSafeEqual(actual, expected);
}

function sha256(value: string): string {
  return createHash("sha256").update(value).digest("hex");
}

function parseCookies(header?: string): Record<string, string> {
  const out: Record<string, string> = {};
  if (!header) return out;
  for (const part of header.split(";")) {
    const idx = part.indexOf("=");
    if (idx < 0) continue;
    const key = part.slice(0, idx).trim();
    const value = part.slice(idx + 1).trim();
    if (key) out[key] = decodeURIComponent(value);
  }
  return out;
}

function rowToUser(row: Record<string, unknown>): User {
  return { id: String(row.id), name: String(row.name), createdAt: Number(row.created_at) };
}

export function userCount(): number {
  const row = db.prepare("SELECT COUNT(*) AS n FROM users").get() as { n: number };
  return Number(row.n);
}

export function setupRequired(): boolean {
  return userCount() === 0;
}

export function getUser(id: string): User | undefined {
  const row = db.prepare("SELECT id, name, created_at FROM users WHERE id = ?").get(id) as
    | Record<string, unknown>
    | undefined;
  return row ? rowToUser(row) : undefined;
}

export function listUsers(): User[] {
  const rows = db.prepare("SELECT id, name, created_at FROM users ORDER BY created_at").all() as Record<
    string,
    unknown
  >[];
  return rows.map(rowToUser);
}

export function firstUser(): User | undefined {
  return listUsers()[0];
}

export function createUser(name: string, password: string): User {
  const trimmed = name.trim() || "operator";
  if (password.length < 8) throw new Error("Пароль не короче 8 символов");
  const now = Date.now();
  const user: User = { id: crypto.randomUUID(), name: trimmed, createdAt: now };
  db.prepare("INSERT INTO users (id, name, password_hash, created_at) VALUES (?, ?, ?, ?)").run(
    user.id,
    user.name,
    hashPassword(password),
    now,
  );
  return user;
}

export function verifyLogin(password: string, name?: string): User | undefined {
  const rows = db.prepare("SELECT * FROM users ORDER BY created_at").all() as Record<string, unknown>[];
  const wanted = name?.trim().toLowerCase();
  const candidates = wanted
    ? rows.filter((r) => String(r.name).toLowerCase() === wanted)
    : rows;
  for (const row of candidates.length ? candidates : rows) {
    if (verifyPassword(password, String(row.password_hash))) return rowToUser(row);
  }
  return undefined;
}

export function updatePassword(userId: string, password: string): void {
  if (password.length < 8) throw new Error("Пароль не короче 8 символов");
  db.prepare("UPDATE users SET password_hash = ? WHERE id = ?").run(hashPassword(password), userId);
}

export function createSession(userId: string): string {
  const token = randomBytes(32).toString("hex");
  const now = Date.now();
  db.prepare(
    "INSERT INTO sessions (id, user_id, token_hash, created_at, expires_at) VALUES (?, ?, ?, ?, ?)",
  ).run(crypto.randomUUID(), userId, sha256(token), now, now + SESSION_MS);
  return token;
}

export function revokeSession(token: string): void {
  db.prepare("DELETE FROM sessions WHERE token_hash = ?").run(sha256(token));
}

export function userFromToken(token: string | undefined): User | undefined {
  if (!token) return undefined;
  const row = db
    .prepare(
      "SELECT u.id, u.name, u.created_at FROM sessions s JOIN users u ON u.id = s.user_id WHERE s.token_hash = ? AND s.expires_at > ?",
    )
    .get(sha256(token), Date.now()) as Record<string, unknown> | undefined;
  return row ? rowToUser(row) : undefined;
}

export function readToken(req: Request): string | undefined {
  const auth = req.headers.authorization;
  if (auth?.toLowerCase().startsWith("bearer ")) return auth.slice(7).trim();
  return parseCookies(req.headers.cookie)[COOKIE];
}

export function setSessionCookie(res: Response, token: string): void {
  res.setHeader(
    "Set-Cookie",
    `${COOKIE}=${encodeURIComponent(token)}; HttpOnly; Path=/; SameSite=Lax; Max-Age=${Math.floor(SESSION_MS / 1000)}`,
  );
}

export function clearSessionCookie(res: Response): void {
  res.setHeader("Set-Cookie", `${COOKIE}=; HttpOnly; Path=/; SameSite=Lax; Max-Age=0`);
}

export type AuthedRequest = Request & { user?: User; actor?: Actor };

const PUBLIC = new Set([
  "/",
  "/api/health",
  "/api/session",
  "/api/session/setup",
  "/api/session/login",
]);

export function authMiddleware(req: AuthedRequest, res: Response, next: NextFunction): void {
  const path = req.path;
  const token = readToken(req);
  const user = userFromToken(token);
  if (user) {
    req.user = user;
    req.actor = { userId: user.id, source: "dashboard", host: req.hostname };
    actorStore.enterWith(req.actor);
  }

  if (PUBLIC.has(path) || path === "/api/session/logout") {
    next();
    return;
  }
  if (!path.startsWith("/api/")) {
    next();
    return;
  }
  if (setupRequired()) {
    res.status(401).json({ error: "Сначала задайте пароль PAIT", setupRequired: true });
    return;
  }
  if (!user) {
    res.status(401).json({ error: "Нужен вход" });
    return;
  }
  next();
}

export function claimOrphanBots(userId: string): void {
  db.prepare("UPDATE bots SET owner_id = ? WHERE owner_id IS NULL OR owner_id = ''").run(userId);
  db.prepare("UPDATE groups SET owner_id = ? WHERE owner_id IS NULL OR owner_id = ''").run(userId);
  db.prepare("UPDATE skills SET owner_id = ? WHERE owner_id IS NULL OR owner_id = ''").run(userId);
}

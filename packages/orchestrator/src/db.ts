import { DatabaseSync } from "node:sqlite";
import { DB_PATH, ensureDataDirs } from "./paths.ts";

ensureDataDirs();

export const db = new DatabaseSync(DB_PATH);

db.exec(`
  CREATE TABLE IF NOT EXISTS settings (
    key TEXT PRIMARY KEY,
    value TEXT NOT NULL
  );
  CREATE TABLE IF NOT EXISTS bots (
    id TEXT PRIMARY KEY,
    name TEXT NOT NULL,
    title TEXT NOT NULL,
    description TEXT NOT NULL,
    model_id TEXT NOT NULL,
    role TEXT NOT NULL,
    fast INTEGER NOT NULL DEFAULT 0,
    cursor_agent_id TEXT,
    created_at INTEGER NOT NULL,
    updated_at INTEGER NOT NULL
  );
  CREATE TABLE IF NOT EXISTS messages (
    id TEXT PRIMARY KEY,
    bot_id TEXT NOT NULL,
    role TEXT NOT NULL,
    content TEXT NOT NULL,
    meta TEXT NOT NULL,
    created_at INTEGER NOT NULL
  );
  CREATE TABLE IF NOT EXISTS approvals (
    id TEXT PRIMARY KEY,
    bot_id TEXT NOT NULL,
    action TEXT NOT NULL,
    summary TEXT NOT NULL,
    payload TEXT NOT NULL,
    status TEXT NOT NULL,
    created_at INTEGER NOT NULL,
    resolved_at INTEGER
  );
  CREATE TABLE IF NOT EXISTS approval_rules (
    id TEXT PRIMARY KEY,
    action TEXT NOT NULL,
    host TEXT
  );
  CREATE TABLE IF NOT EXISTS runs (
    id TEXT PRIMARY KEY,
    bot_id TEXT NOT NULL,
    cursor_run_id TEXT,
    cursor_agent_id TEXT,
    status TEXT NOT NULL,
    model_id TEXT NOT NULL,
    created_at INTEGER NOT NULL,
    finished_at INTEGER
  );
`);

{
  const messageCols = db.prepare("PRAGMA table_info(messages)").all() as Array<{ name: string }>;
  if (!messageCols.some((c) => c.name === "group_id")) {
    db.exec("ALTER TABLE messages ADD COLUMN group_id TEXT");
  }
  if (!messageCols.some((c) => c.name === "parent_id")) {
    db.exec("ALTER TABLE messages ADD COLUMN parent_id TEXT");
  }
  const botCols = db.prepare("PRAGMA table_info(bots)").all() as Array<{ name: string }>;
  if (!botCols.some((c) => c.name === "fast")) {
    db.exec("ALTER TABLE bots ADD COLUMN fast INTEGER NOT NULL DEFAULT 0");
  }
  const ruleCols = db.prepare("PRAGMA table_info(approval_rules)").all() as Array<{ name: string }>;
  if (!ruleCols.some((c) => c.name === "kind")) {
    db.exec("ALTER TABLE approval_rules ADD COLUMN kind TEXT NOT NULL DEFAULT 'always_allow'");
  }
  const botCols2 = db.prepare("PRAGMA table_info(bots)").all() as Array<{ name: string }>;
  if (!botCols2.some((c) => c.name === "owner_id")) {
    db.exec("ALTER TABLE bots ADD COLUMN owner_id TEXT");
  }
  const groupCols = db.prepare("PRAGMA table_info(groups)").all() as Array<{ name: string }>;
  if (!groupCols.some((c) => c.name === "owner_id")) {
    db.exec("ALTER TABLE groups ADD COLUMN owner_id TEXT");
  }
  const skillCols = db.prepare("PRAGMA table_info(skills)").all() as Array<{ name: string }>;
  if (!skillCols.some((c) => c.name === "owner_id")) {
    db.exec("ALTER TABLE skills ADD COLUMN owner_id TEXT");
  }
  const msgCols2 = db.prepare("PRAGMA table_info(messages)").all() as Array<{ name: string }>;
  if (!msgCols2.some((c) => c.name === "conversation_id")) {
    db.exec("ALTER TABLE messages ADD COLUMN conversation_id TEXT");
  }
  const convCols = db.prepare("PRAGMA table_info(conversations)").all() as Array<{ name: string }>;
  if (convCols.length && !convCols.some((c) => c.name === "cursor_agent_id")) {
    db.exec("ALTER TABLE conversations ADD COLUMN cursor_agent_id TEXT");
  }
  if (convCols.length && !convCols.some((c) => c.name === "reply_style")) {
    db.exec("ALTER TABLE conversations ADD COLUMN reply_style TEXT NOT NULL DEFAULT 'full'");
  }
  const routineCols = db.prepare("PRAGMA table_info(routines)").all() as Array<{ name: string }>;
  if (!routineCols.some((c) => c.name === "trigger_kind")) {
    db.exec("ALTER TABLE routines ADD COLUMN trigger_kind TEXT NOT NULL DEFAULT 'interval'");
  }
  if (!routineCols.some((c) => c.name === "event_type")) {
    db.exec("ALTER TABLE routines ADD COLUMN event_type TEXT");
  }
  if (!routineCols.some((c) => c.name === "quiet_start")) {
    db.exec("ALTER TABLE routines ADD COLUMN quiet_start INTEGER");
  }
  if (!routineCols.some((c) => c.name === "quiet_end")) {
    db.exec("ALTER TABLE routines ADD COLUMN quiet_end INTEGER");
  }
  const botCols3 = db.prepare("PRAGMA table_info(bots)").all() as Array<{ name: string }>;
  if (!botCols3.some((c) => c.name === "provider")) {
    db.exec("ALTER TABLE bots ADD COLUMN provider TEXT NOT NULL DEFAULT 'default'");
  }
  const runCols = db.prepare("PRAGMA table_info(runs)").all() as Array<{ name: string }>;
  if (!runCols.some((c) => c.name === "provider")) {
    db.exec("ALTER TABLE runs ADD COLUMN provider TEXT");
  }
}

db.exec(`
  CREATE TABLE IF NOT EXISTS groups (
    id TEXT PRIMARY KEY,
    name TEXT NOT NULL,
    created_at INTEGER NOT NULL
  );
  CREATE TABLE IF NOT EXISTS group_members (
    group_id TEXT NOT NULL,
    bot_id TEXT NOT NULL,
    PRIMARY KEY (group_id, bot_id)
  );
  CREATE TABLE IF NOT EXISTS routines (
    id TEXT PRIMARY KEY,
    owner_kind TEXT NOT NULL,
    owner_id TEXT NOT NULL,
    name TEXT NOT NULL,
    instructions TEXT NOT NULL,
    interval_minutes INTEGER NOT NULL,
    enabled INTEGER NOT NULL,
    last_run_at INTEGER,
    next_run_at INTEGER,
    created_at INTEGER NOT NULL
  );
  CREATE TABLE IF NOT EXISTS memories (
    id TEXT PRIMARY KEY,
    bot_id TEXT NOT NULL,
    kind TEXT NOT NULL,
    content TEXT NOT NULL,
    created_at INTEGER NOT NULL
  );
  CREATE TABLE IF NOT EXISTS skills (
    id TEXT PRIMARY KEY,
    slug TEXT NOT NULL UNIQUE,
    name TEXT NOT NULL,
    body TEXT NOT NULL,
    requires_approval INTEGER NOT NULL DEFAULT 0,
    created_at INTEGER NOT NULL
  );
  CREATE TABLE IF NOT EXISTS bot_skills (
    bot_id TEXT NOT NULL,
    skill_id TEXT NOT NULL,
    PRIMARY KEY (bot_id, skill_id)
  );
  CREATE TABLE IF NOT EXISTS message_reactions (
    message_id TEXT NOT NULL,
    emoji TEXT NOT NULL,
    PRIMARY KEY (message_id, emoji)
  );
  CREATE TABLE IF NOT EXISTS users (
    id TEXT PRIMARY KEY,
    name TEXT NOT NULL,
    password_hash TEXT NOT NULL,
    created_at INTEGER NOT NULL
  );
  CREATE TABLE IF NOT EXISTS sessions (
    id TEXT PRIMARY KEY,
    user_id TEXT NOT NULL,
    token_hash TEXT NOT NULL UNIQUE,
    created_at INTEGER NOT NULL,
    expires_at INTEGER NOT NULL
  );
  CREATE TABLE IF NOT EXISTS conversations (
    id TEXT PRIMARY KEY,
    bot_id TEXT,
    group_id TEXT,
    title TEXT NOT NULL,
    archived INTEGER NOT NULL DEFAULT 0,
    cursor_agent_id TEXT,
    reply_style TEXT NOT NULL DEFAULT 'full',
    created_at INTEGER NOT NULL
  );
  CREATE TABLE IF NOT EXISTS audit_log (
    id TEXT PRIMARY KEY,
    at INTEGER NOT NULL,
    user_id TEXT,
    source TEXT NOT NULL,
    bot_id TEXT,
    action TEXT NOT NULL,
    tool TEXT,
    host TEXT,
    decision TEXT,
    detail TEXT
  );
  CREATE TABLE IF NOT EXISTS tasks (
    id TEXT PRIMARY KEY,
    owner_id TEXT,
    bot_id TEXT,
    group_id TEXT,
    conversation_id TEXT,
    title TEXT NOT NULL,
    goal TEXT NOT NULL,
    sources TEXT NOT NULL,
    require_approval INTEGER NOT NULL DEFAULT 1,
    deliverable TEXT NOT NULL,
    status TEXT NOT NULL,
    created_at INTEGER NOT NULL
  );
  CREATE TABLE IF NOT EXISTS mcp_servers (
    name TEXT PRIMARY KEY,
    source TEXT NOT NULL,
    enabled INTEGER NOT NULL DEFAULT 1,
    kind TEXT,
    command TEXT,
    args TEXT,
    url TEXT,
    env TEXT,
    headers TEXT,
    created_at INTEGER NOT NULL
  );
  CREATE TABLE IF NOT EXISTS run_usage (
    id TEXT PRIMARY KEY,
    bot_id TEXT NOT NULL,
    run_id TEXT,
    cursor_run_id TEXT,
    tokens INTEGER,
    input_tokens INTEGER,
    output_tokens INTEGER,
    at INTEGER NOT NULL
  );
`);

{
  const convCols = db.prepare("PRAGMA table_info(conversations)").all() as Array<{ name: string }>;
  if (!convCols.some((c) => c.name === "cursor_agent_id")) {
    db.exec("ALTER TABLE conversations ADD COLUMN cursor_agent_id TEXT");
  }
  if (!convCols.some((c) => c.name === "reply_style")) {
    db.exec("ALTER TABLE conversations ADD COLUMN reply_style TEXT NOT NULL DEFAULT 'full'");
  }
}

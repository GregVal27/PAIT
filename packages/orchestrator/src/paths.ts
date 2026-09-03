import path from "node:path";
import { fileURLToPath } from "node:url";
import { mkdirSync } from "node:fs";

const here = path.dirname(fileURLToPath(import.meta.url));
export const REPO_ROOT = path.resolve(here, "../../..");
export const DATA_DIR = path.join(REPO_ROOT, "data");
export const WORKSPACE_DIR = path.join(DATA_DIR, "workspace");
export const SCREENSHOT_DIR = path.join(WORKSPACE_DIR, "screenshots");
export const SKILLS_DIR = path.join(DATA_DIR, "skills");
export const DB_PATH = path.join(DATA_DIR, "pait.db");

export function chromeProfileDir(): string {
  const local = process.env.LOCALAPPDATA;
  if (local) return path.join(local, "PAIT", "chrome-profile");
  return path.join(DATA_DIR, "chrome-profile");
}

export function botWorkspace(botId: string): string {
  return path.join(WORKSPACE_DIR, botId);
}

export function ensureDataDirs(): void {
  mkdirSync(DATA_DIR, { recursive: true });
  mkdirSync(WORKSPACE_DIR, { recursive: true });
  mkdirSync(SCREENSHOT_DIR, { recursive: true });
  mkdirSync(SKILLS_DIR, { recursive: true });
  mkdirSync(chromeProfileDir(), { recursive: true });
}

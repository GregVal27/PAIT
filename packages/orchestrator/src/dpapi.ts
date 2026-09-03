import { execFileSync } from "node:child_process";
import { randomBytes } from "node:crypto";
import { mkdirSync, readFileSync, writeFileSync, existsSync } from "node:fs";
import path from "node:path";
import { DATA_DIR } from "./paths.ts";

const KEY_FILE = path.join(DATA_DIR, "master.key.dpapi");
const KEY_PLAIN = path.join(DATA_DIR, "master.key");

function psProtect(b64: string, unprotect: boolean): string {
  const fn = unprotect ? "Unprotect" : "Protect";
  const script = `
Add-Type -AssemblyName System.Security
$bytes = [Convert]::FromBase64String(${JSON.stringify(b64)})
$out = [System.Security.Cryptography.ProtectedData]::${fn}($bytes, $null, [System.Security.Cryptography.DataProtectionScope]::CurrentUser)
[Convert]::ToBase64String($out)
`;
  const encoded = Buffer.from(script, "utf16le").toString("base64");
  const out = execFileSync(
    "powershell.exe",
    ["-NoProfile", "-STA", "-WindowStyle", "Hidden", "-EncodedCommand", encoded],
    { windowsHide: true, encoding: "utf8" },
  );
  return String(out).trim();
}

export function dpapiAvailable(): boolean {
  return process.platform === "win32";
}

export function wrapKey(raw: Buffer): Buffer {
  if (!dpapiAvailable()) return raw;
  try {
    return Buffer.from(psProtect(raw.toString("base64"), false), "base64");
  } catch (err) {
    console.warn("DPAPI protect failed", err);
    return raw;
  }
}

export function unwrapKey(wrapped: Buffer): Buffer {
  if (!dpapiAvailable()) return wrapped;
  try {
    return Buffer.from(psProtect(wrapped.toString("base64"), true), "base64");
  } catch (err) {
    console.warn("DPAPI unprotect failed", err);
    return wrapped;
  }
}

export function loadOrCreateMasterKey(): Buffer {
  mkdirSync(DATA_DIR, { recursive: true });
  if (existsSync(KEY_FILE)) {
    return unwrapKey(readFileSync(KEY_FILE));
  }
  if (existsSync(KEY_PLAIN)) {
    const raw = readFileSync(KEY_PLAIN);
    if (dpapiAvailable()) {
      writeFileSync(KEY_FILE, wrapKey(raw));
      try {
        writeFileSync(KEY_PLAIN, Buffer.alloc(0));
      } catch {
        /* ignore */
      }
    }
    return raw.length === 32 ? raw : Buffer.concat([raw, Buffer.alloc(32)]).subarray(0, 32);
  }
  const raw = randomBytes(32);
  if (dpapiAvailable()) writeFileSync(KEY_FILE, wrapKey(raw));
  else writeFileSync(KEY_PLAIN, raw);
  return raw;
}

import { createCipheriv, createDecipheriv, randomBytes } from "node:crypto";
import { existsSync, readFileSync, writeFileSync, unlinkSync, mkdirSync } from "node:fs";
import path from "node:path";
import { chromeProfileDir } from "./paths.ts";
import { loadOrCreateMasterKey } from "./dpapi.ts";

const FILES = ["Default/Cookies", "Default/Login Data", "Default/Network/Cookies"];

function key(): Buffer {
  return loadOrCreateMasterKey();
}

function encPath(file: string): string {
  return `${file}.paitenc`;
}

function encryptBuffer(plain: Buffer): Buffer {
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", key(), iv);
  const body = Buffer.concat([cipher.update(plain), cipher.final()]);
  const tag = cipher.getAuthTag();
  return Buffer.concat([Buffer.from("PAIT1"), iv, tag, body]);
}

function decryptBuffer(blob: Buffer): Buffer {
  if (blob.length < 5 + 12 + 16 || blob.subarray(0, 5).toString() !== "PAIT1") return blob;
  const iv = blob.subarray(5, 17);
  const tag = blob.subarray(17, 33);
  const body = blob.subarray(33);
  const decipher = createDecipheriv("aes-256-gcm", key(), iv);
  decipher.setAuthTag(tag);
  return Buffer.concat([decipher.update(body), decipher.final()]);
}

function profileFile(botId: string, rel: string): string {
  return path.join(chromeProfileDir(), botId, rel.split("/").join(path.sep));
}

export function unprotectProfile(botId: string): void {
  for (const rel of FILES) {
    const file = profileFile(botId, rel);
    const enc = encPath(file);
    if (!existsSync(enc)) continue;
    try {
      const plain = decryptBuffer(readFileSync(enc));
      mkdirSync(path.dirname(file), { recursive: true });
      writeFileSync(file, plain);
      unlinkSync(enc);
    } catch (err) {
      console.warn("unprotect profile file failed", rel, err);
    }
  }
}

export function protectProfile(botId: string): void {
  for (const rel of FILES) {
    const file = profileFile(botId, rel);
    if (!existsSync(file)) continue;
    try {
      const blob = encryptBuffer(readFileSync(file));
      writeFileSync(encPath(file), blob);
      unlinkSync(file);
    } catch (err) {
      console.warn("protect profile file failed", rel, err);
    }
  }
}

import { chromium, type BrowserContext, type Page } from "playwright";
import { mkdir } from "node:fs/promises";
import path from "node:path";

export type SnapshotElement = {
  ref: number;
  role: string;
  name: string;
  tag: string;
  href?: string;
  inputType?: string;
};

export type PageSnapshot = {
  url: string;
  title: string;
  elements: SnapshotElement[];
};

export type ComputerStatus = {
  running: boolean;
  takeover: boolean;
  botId?: string;
  takeoverBotId?: string;
  takeoverReason?: string;
  activeBotId?: string;
  headed?: boolean;
  url?: string;
  title?: string;
  viewport?: { width: number; height: number };
};

type StoredEl = SnapshotElement;

type Session = {
  botId: string;
  context: BrowserContext;
  page: Page;
  headed: boolean;
};

const RISK =
  /\b(send|publish|delete|buy|pay|purchase|transfer|отправить|опубликовать|удалить|купить|оплатить)\b/i;

const VIEWPORT = { width: 1280, height: 800 };

const SEARCH_TRAP_MESSAGE = [
  "SEARCH_ENGINE_BLOCKED: do not open Google, Bing, or Yandex search in this browser.",
  "Automated Chromium is served a CAPTCHA; PAIT will not solve it.",
  "Use the webSearch tool for public web facts, or navigate to a primary URL (wikipedia.org, store.steampowered.com, official docs).",
  "Call request_takeover only if the user must pass a challenge on a logged-in site they care about.",
].join(" ");

const CHALLENGE_RE =
  /recaptcha|h-?captcha|cf-challenge|unusual traffic|are you a robot|verify you are human|i['’]m not a robot|не робот|smarttoken|showcaptcha|enable javascript and cookies to continue/i;

export function searchEngineBlocked(url: string): string | undefined {
  try {
    const u = new URL(url.includes("://") ? url : `https://${url}`);
    const host = u.hostname.replace(/^www\./, "").toLowerCase();
    const path = u.pathname.toLowerCase();
    const google =
      host === "google.com" ||
      host.endsWith(".google.com") ||
      /^google\.[a-z.]+$/.test(host) ||
      host.startsWith("ipv4.google.");
    const bing = host === "bing.com" || host.endsWith(".bing.com");
    const yandex = host === "yandex.ru" || host.endsWith(".yandex.ru") || host.startsWith("yandex.");
    if (google && (path.startsWith("/search") || path.startsWith("/sorry") || u.searchParams.has("q"))) {
      return SEARCH_TRAP_MESSAGE;
    }
    if (bing && path.startsWith("/search")) return SEARCH_TRAP_MESSAGE;
    if (yandex && (path.startsWith("/search") || path.includes("captcha"))) return SEARCH_TRAP_MESSAGE;
  } catch {
    /* ignore */
  }
  return undefined;
}

async function challengeNote(page: Page): Promise<string | undefined> {
  const blocked = searchEngineBlocked(page.url());
  if (blocked) return blocked;
  try {
    const hint = await page.evaluate(`(() => {
      const text = (document.title + " " + (document.body?.innerText || "")).slice(0, 2500);
      const frames = [...document.querySelectorAll("iframe")].map((f) => f.src || f.title || "").join(" ");
      return text + " " + frames;
    })()`);
    if (typeof hint === "string" && CHALLENGE_RE.test(hint)) {
      return [
        "CHALLENGE: CAPTCHA or bot-check on this page. Do not solve it and do not retry.",
        "Use the webSearch tool or a different primary URL.",
        "Call request_takeover only if the user must pass this wall on a logged-in site.",
      ].join(" ");
    }
  } catch {
    /* ignore */
  }
  return undefined;
}

function delay(ms: number) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function restorableUrls(pages: Page[]): string[] {
  const urls: string[] = [];
  for (const page of pages) {
    if (page.isClosed()) continue;
    try {
      const url = page.url();
      if (!url || url === "about:blank") continue;
      if (url.startsWith("chrome://") || url.startsWith("devtools://") || url.startsWith("chrome-error://")) continue;
      urls.push(url);
    } catch {
      /* ignore */
    }
  }
  return urls;
}

const SNAPSHOT_SCRIPT = `(() => {
  const roleOf = (el) => {
    const role = el.getAttribute("role");
    if (role) return role;
    const tag = el.tagName.toLowerCase();
    if (tag === "a") return "link";
    if (tag === "button") return "button";
    if (tag === "input" || tag === "textarea") return "textbox";
    if (tag === "select") return "combobox";
    return tag;
  };
  const nodes = [...document.querySelectorAll(
    'a, button, input, textarea, select, [role="button"], [role="link"], [role="textbox"], [contenteditable="true"]'
  )];
  const items = [];
  for (const el of nodes) {
    const rect = el.getBoundingClientRect();
    if (rect.width < 2 || rect.height < 2) continue;
    if (rect.bottom < 0 || rect.top > window.innerHeight) continue;
    const name = (el.getAttribute("aria-label") || el.placeholder || (el.textContent || "") || el.value || "")
      .replace(/\\s+/g, " ")
      .trim()
      .slice(0, 120);
    items.push({
      role: roleOf(el),
      name,
      tag: el.tagName.toLowerCase(),
      href: el.href || undefined,
      inputType: el.type || undefined,
    });
    if (items.length >= 80) break;
  }
  return { url: location.href, title: document.title, items };
})()`;

const SELECTION_SCRIPT = `(() => {
  const el = document.activeElement;
  if (el && (el.tagName === "INPUT" || el.tagName === "TEXTAREA")) {
    const start = el.selectionStart ?? 0;
    const end = el.selectionEnd ?? 0;
    if (end > start) return el.value.slice(start, end);
  }
  return window.getSelection()?.toString() ?? "";
})()`;

export class PersistentComputer {
  private sessions = new Map<string, Session>();
  private launching = new Map<string, Promise<Session>>();
  private snapshots = new Map<string, Map<number, StoredEl>>();
  private locks = new Map<string, Promise<void>>();
  private takeover = new Map<string, { reason: string; resolve: () => void }>();
  private lastActiveBotId: string | undefined;

  constructor(
    private readonly userDataDir: string,
    private readonly screenshotDir: string,
    private readonly hooks?: {
      beforeLaunch?: (botId: string) => void | Promise<void>;
      afterClose?: (botId: string) => void | Promise<void>;
    },
  ) {}

  private headed = new Set<string>();

  async attach(botId: string, opts?: { headed?: boolean }): Promise<ComputerStatus> {
    if (opts?.headed) this.headed.add(botId);
    await this.sessionFor(botId);
    this.lastActiveBotId = botId;
    return this.liveStatus(botId);
  }

  async ensureHeaded(botId: string): Promise<void> {
    this.headed.add(botId);
    const existing = this.sessions.get(botId);
    if (existing?.headed && !existing.page.isClosed()) return;
    const urls = existing ? restorableUrls(existing.context.pages()) : [];
    if (existing) {
      this.sessions.delete(botId);
      await existing.context.close().catch(() => undefined);
      await delay(400);
    }
    const session = await this.sessionFor(botId);
    await delay(400);
    await this.restoreSessionUrls(session, urls);
  }

  beginUserControl(botId: string, reason: string): void {
    if (this.takeover.has(botId)) return;
    this.takeover.set(botId, { reason, resolve: () => undefined });
  }

  runningBotIds(): string[] {
    return [...this.sessions.keys()].filter((id) => {
      const session = this.sessions.get(id);
      return Boolean(session && !session.page.isClosed());
    });
  }

  status(botId?: string): ComputerStatus {
    const id = botId ?? this.lastActiveBotId;
    const takeover = id ? this.takeover.get(id) : undefined;
    const session = id ? this.sessions.get(id) : undefined;
    return {
      running: Boolean(session && !session.page.isClosed()),
      takeover: Boolean(takeover),
      botId: id,
      takeoverBotId: takeover ? id : undefined,
      takeoverReason: takeover?.reason,
      activeBotId: this.lastActiveBotId,
      headed: id ? this.headed.has(id) : false,
      viewport: VIEWPORT,
    };
  }

  async liveStatus(botId?: string): Promise<ComputerStatus> {
    const base = this.status(botId);
    const id = botId ?? this.lastActiveBotId;
    if (!id) return base;
    const session = this.sessions.get(id);
    if (!session) return base;
    try {
      return {
        ...base,
        url: session.page.url(),
        title: await session.page.title(),
        viewport: session.page.viewportSize() ?? VIEWPORT,
      };
    } catch {
      return base;
    }
  }

  isTakeover(botId: string): boolean {
    return this.takeover.has(botId);
  }

  async requestTakeover(botId: string, reason: string, url?: string, headed = false): Promise<void> {
    if (headed) await this.ensureHeaded(botId);
    const session = await this.sessionFor(botId);
    if (url) {
      await session.page.goto(url, { waitUntil: "domcontentloaded", timeout: 30000 }).catch(() => undefined);
    }
    if (this.takeover.has(botId)) {
      await this.waitTakeover(botId);
      return;
    }
    await new Promise<void>((resolve) => {
      this.takeover.set(botId, { reason, resolve });
    });
  }

  resume(botId?: string): boolean {
    const id = botId ?? this.lastActiveBotId;
    if (!id) return false;
    const entry = this.takeover.get(id);
    if (!entry) return false;
    this.takeover.delete(id);
    entry.resolve();
    return true;
  }

  async screenshot(botId?: string, quality = 55): Promise<Buffer | undefined> {
    const id = botId ?? this.lastActiveBotId;
    if (!id) return undefined;
    const session = this.sessions.get(id);
    if (!session) return undefined;
    try {
      return await session.page.screenshot({ type: "jpeg", quality, fullPage: false });
    } catch {
      return undefined;
    }
  }

  async clickAt(botId: string, nx: number, ny: number, button: "left" | "right" | "middle" = "left"): Promise<void> {
    const { page, x, y } = await this.point(botId, nx, ny);
    await page.mouse.click(x, y, { button });
  }

  async dblclickAt(botId: string, nx: number, ny: number): Promise<void> {
    const { page, x, y } = await this.point(botId, nx, ny);
    await page.mouse.dblclick(x, y);
  }

  async mouseDown(botId: string, nx: number, ny: number, button: "left" | "right" | "middle" = "left"): Promise<void> {
    const { page, x, y } = await this.point(botId, nx, ny);
    await page.mouse.move(x, y);
    await page.mouse.down({ button });
  }

  async mouseMove(botId: string, nx: number, ny: number): Promise<void> {
    const { page, x, y } = await this.point(botId, nx, ny);
    await page.mouse.move(x, y);
  }

  async mouseUp(botId: string, nx: number, ny: number, button: "left" | "right" | "middle" = "left"): Promise<void> {
    const { page, x, y } = await this.point(botId, nx, ny);
    await page.mouse.move(x, y);
    await page.mouse.up({ button });
  }

  async typeText(botId: string, text: string): Promise<void> {
    const session = await this.sessionFor(botId);
    await session.page.keyboard.type(text, { delay: 10 });
  }

  async press(botId: string, key: string): Promise<void> {
    const session = await this.sessionFor(botId);
    await session.page.keyboard.press(key);
  }

  async copySelection(botId: string): Promise<string> {
    const session = await this.sessionFor(botId);
    await session.page.keyboard.press("Control+c").catch(() => undefined);
    const text = await session.page.evaluate(SELECTION_SCRIPT);
    return typeof text === "string" ? text : "";
  }

  async pasteText(botId: string, text: string): Promise<void> {
    const session = await this.sessionFor(botId);
    if (!text) return;
    await session.page.keyboard.insertText(text);
  }

  async scroll(botId: string, dy: number): Promise<void> {
    const session = await this.sessionFor(botId);
    await session.page.mouse.wheel(0, dy);
  }

  async goto(botId: string, url: string): Promise<ComputerStatus> {
    const session = await this.sessionFor(botId);
    const target = url.includes("://") ? url : `https://${url}`;
    if (searchEngineBlocked(target)) {
      return this.liveStatus(botId);
    }
    await session.page.goto(target, { waitUntil: "domcontentloaded", timeout: 30000 });
    return this.liveStatus(botId);
  }

  async navigate(botId: string, url: string): Promise<string> {
    const blocked = searchEngineBlocked(url);
    if (blocked) return blocked;
    return this.withLock(botId, async () => {
      this.assertNotTakeover(botId);
      const session = await this.sessionFor(botId);
      await session.page.goto(url, { waitUntil: "domcontentloaded", timeout: 30000 });
      return await this.formatSnapshot(botId, await this.captureSnapshot(botId, session.page), session.page);
    });
  }

  async snapshot(botId: string): Promise<string> {
    return this.withLock(botId, async () => {
      this.assertNotTakeover(botId);
      const session = await this.sessionFor(botId);
      return await this.formatSnapshot(botId, await this.captureSnapshot(botId, session.page), session.page);
    });
  }

  async click(
    botId: string,
    target: string,
    consequential = false,
    useRisk = true,
  ): Promise<{ needsApproval: boolean; summary: string; host: string; name: string; result?: string }> {
    return this.withLock(botId, async () => {
      this.assertNotTakeover(botId);
      const session = await this.sessionFor(botId);
      const page = session.page;
      const el = await this.resolveTarget(botId, page, target);
      const name = el.name || target;
      const host = safeHost(page.url());
      const needsApproval = consequential || (useRisk && RISK.test(name));
      if (needsApproval) {
        return { needsApproval: true, summary: `Click «${name}» on ${host}`, host, name };
      }
      await this.performClick(page, el);
      return {
        needsApproval: false,
        summary: `Clicked «${name}»`,
        host,
        name,
        result: await this.formatSnapshot(botId, await this.captureSnapshot(botId, page), page),
      };
    });
  }

  async confirmClick(botId: string, target: string): Promise<string> {
    return this.withLock(botId, async () => {
      this.assertNotTakeover(botId);
      const session = await this.sessionFor(botId);
      const el = await this.resolveTarget(botId, session.page, target);
      await this.performClick(session.page, el);
      return await this.formatSnapshot(botId, await this.captureSnapshot(botId, session.page), session.page);
    });
  }

  async type(
    botId: string,
    target: string,
    text: string,
    pressEnter = false,
    pauseOnSubmit = true,
  ): Promise<{ needsApproval: boolean; summary: string; host: string; password: boolean; result?: string }> {
    return this.withLock(botId, async () => {
      this.assertNotTakeover(botId);
      const session = await this.sessionFor(botId);
      const page = session.page;
      const el = await this.resolveTarget(botId, page, target);
      const host = safeHost(page.url());
      const password = el.inputType === "password";
      const needsApproval = password || (pressEnter && pauseOnSubmit);
      if (needsApproval) {
        return {
          needsApproval: true,
          summary: password
            ? `Type into a password field on ${host} — use takeover instead`
            : `Type and submit on ${host} into «${el.name || target}»`,
          host,
          password,
        };
      }
      await this.performType(page, el, text, pressEnter);
      return {
        needsApproval: false,
        summary: `Typed into «${el.name || target}»`,
        host,
        password: false,
        result: await this.formatSnapshot(botId, await this.captureSnapshot(botId, page), page),
      };
    });
  }

  async confirmType(
    botId: string,
    target: string,
    text: string,
    pressEnter: boolean,
  ): Promise<string> {
    return this.withLock(botId, async () => {
      this.assertNotTakeover(botId);
      const session = await this.sessionFor(botId);
      const el = await this.resolveTarget(botId, session.page, target);
      if (el.inputType === "password") {
        throw new Error(
          "Password fields must be filled by the user via request_takeover, not by the agent.",
        );
      }
      await this.performType(session.page, el, text, pressEnter);
      return await this.formatSnapshot(botId, await this.captureSnapshot(botId, session.page), session.page);
    });
  }

  async wait(botId: string, seconds: number): Promise<string> {
    const ms = Math.min(Math.max(seconds, 0.2), 15) * 1000;
    await new Promise((r) => setTimeout(r, ms));
    return this.snapshot(botId);
  }

  async closeBot(botId: string): Promise<void> {
    const session = this.sessions.get(botId);
    if (session) {
      await session.context.close().catch(() => undefined);
      this.sessions.delete(botId);
    }
    await this.hooks?.afterClose?.(botId);
  }

  async close(): Promise<void> {
    for (const [, entry] of this.takeover) entry.resolve();
    this.takeover.clear();
    const ids = [...this.sessions.keys()];
    for (const session of this.sessions.values()) {
      await session.context.close().catch(() => undefined);
    }
    this.sessions.clear();
    for (const id of ids) await this.hooks?.afterClose?.(id);
  }

  private async waitTakeover(botId: string): Promise<void> {
    const entry = this.takeover.get(botId);
    if (!entry) return;
    await new Promise<void>((resolve) => {
      const prev = entry.resolve;
      entry.resolve = () => {
        prev();
        resolve();
      };
    });
  }

  private assertNotTakeover(botId: string): void {
    if (this.takeover.has(botId)) {
      throw new Error(
        "Computer is in takeover mode. Wait until the user finishes in the browser modal and resumes.",
      );
    }
  }

  private async point(botId: string, nx: number, ny: number): Promise<{ page: Page; x: number; y: number }> {
    const session = await this.sessionFor(botId);
    const vp = session.page.viewportSize() ?? VIEWPORT;
    return {
      page: session.page,
      x: clamp(nx, 0, 1) * vp.width,
      y: clamp(ny, 0, 1) * vp.height,
    };
  }

  private async sessionFor(botId: string): Promise<Session> {
    this.lastActiveBotId = botId;
    const existing = this.sessions.get(botId);
    if (existing && !existing.page.isClosed()) return existing;
    const pending = this.launching.get(botId);
    if (pending) return pending;
    const task = this.launchSession(botId);
    this.launching.set(botId, task);
    try {
      const session = await task;
      this.sessions.set(botId, session);
      return session;
    } finally {
      this.launching.delete(botId);
    }
  }

  private async launchSession(botId: string): Promise<Session> {
    await this.hooks?.beforeLaunch?.(botId);
    const dir = path.join(this.userDataDir, botId);
    await mkdir(dir, { recursive: true });
    const headed = this.headed.has(botId);
    let lastErr: unknown;
    for (let attempt = 0; attempt < 8; attempt++) {
      try {
        const context = await chromium.launchPersistentContext(dir, {
          headless: !headed,
          viewport: VIEWPORT,
          ignoreHTTPSErrors: true,
          args: ["--disable-blink-features=AutomationControlled"],
        });
        const page = context.pages().find((p) => !p.isClosed()) ?? (await context.newPage());
        const session: Session = { botId, context, page, headed };
        context.on("close", () => this.sessions.delete(botId));
        this.watchPage(botId, page);
        return session;
      } catch (err) {
        lastErr = err;
        await delay(350 * (attempt + 1));
      }
    }
    throw lastErr instanceof Error ? lastErr : new Error(String(lastErr ?? "Failed to launch browser"));
  }

  private watchPage(botId: string, page: Page): void {
    page.on("close", () => {
      const current = this.sessions.get(botId);
      if (!current || current.page !== page) return;
      const next = current.context.pages().find((p) => !p.isClosed() && p !== page);
      if (next) {
        current.page = next;
        this.watchPage(botId, next);
      } else {
        this.sessions.delete(botId);
      }
    });
  }

  private async restoreSessionUrls(session: Session, urls: string[]): Promise<void> {
    if (!urls.length) return;
    const openPages = () => session.context.pages().filter((p) => !p.isClosed());
    const find = (url: string) => openPages().find((p) => p.url() === url);
    let first = find(urls[0]);
    if (!first) {
      const blank =
        openPages().find((p) => {
          try {
            const url = p.url();
            return !url || url === "about:blank";
          } catch {
            return false;
          }
        }) ?? session.page;
      await blank.goto(urls[0], { waitUntil: "domcontentloaded", timeout: 45000 }).catch(() => undefined);
      first = blank;
    }
    if (first) session.page = first;
    for (const extra of urls.slice(1)) {
      if (find(extra)) continue;
      const page = await session.context.newPage().catch(() => undefined);
      if (!page) continue;
      await page.goto(extra, { waitUntil: "domcontentloaded", timeout: 45000 }).catch(() => undefined);
      this.watchPage(session.botId, page);
    }
  }

  private async withLock<T>(botId: string, fn: () => Promise<T>): Promise<T> {
    const prev = this.locks.get(botId) ?? Promise.resolve();
    let release: () => void = () => undefined;
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    this.locks.set(
      botId,
      prev.then(() => gate).catch(() => gate),
    );
    await prev.catch(() => undefined);
    try {
      return await fn();
    } finally {
      release();
    }
  }

  private async captureSnapshot(botId: string, page: Page): Promise<PageSnapshot> {
    const raw = (await page.evaluate(SNAPSHOT_SCRIPT)) as {
      url: string;
      title: string;
      items: Array<{
        role: string;
        name: string;
        tag: string;
        href?: string;
        inputType?: string;
      }>;
    };
    const elements: SnapshotElement[] = raw.items.map((item, i) => ({
      ref: i + 1,
      ...item,
    }));
    const map = new Map<number, StoredEl>();
    for (const el of elements) map.set(el.ref, el);
    this.snapshots.set(botId, map);
    return { url: raw.url, title: raw.title, elements };
  }

  private async formatSnapshot(botId: string, snap: PageSnapshot, page?: Page): Promise<string> {
    const note = page ? await challengeNote(page) : searchEngineBlocked(snap.url);
    const lines = [
      ...(note ? [note, ""] : []),
      `url: ${snap.url}`,
      `title: ${snap.title}`,
      "visible controls:",
      ...snap.elements.map((el) => {
        const extra = [el.href ? `href=${el.href}` : "", el.inputType ? `type=${el.inputType}` : ""]
          .filter(Boolean)
          .join(" ");
        return `[${el.ref}] ${el.role} "${el.name}" ${extra}`.trim();
      }),
    ];
    return lines.join("\n");
  }

  private async resolveTarget(
    botId: string,
    page: Page,
    target: string,
  ): Promise<StoredEl> {
    const snap = this.snapshots.get(botId);
    const asRef = target.match(/^#?(\d+)$/);
    if (asRef && snap?.has(Number(asRef[1]))) {
      return snap.get(Number(asRef[1]))!;
    }
    if (snap) {
      const lowered = target.toLowerCase();
      for (const el of snap.values()) {
        if (el.name && el.name.toLowerCase().includes(lowered)) return el;
      }
    }
    const fresh = await this.captureSnapshot(botId, page);
    const lowered = target.toLowerCase();
    const hit = fresh.elements.find(
      (el) => el.name && el.name.toLowerCase().includes(lowered),
    );
    if (hit) return hit;
    throw new Error(`Could not resolve target "${target}". Call browser_snapshot and use a [ref].`);
  }

  private async performClick(page: Page, el: StoredEl): Promise<void> {
    const locator = locatorFor(page, el);
    await locator.click({ timeout: 8000 });
    await page.waitForTimeout(400);
  }

  private async performType(
    page: Page,
    el: StoredEl,
    text: string,
    pressEnter: boolean,
  ): Promise<void> {
    const locator = locatorFor(page, el);
    await locator.click({ timeout: 8000 });
    await locator.fill(text, { timeout: 8000 }).catch(async () => {
      await page.keyboard.type(text, { delay: 20 });
    });
    if (pressEnter) await page.keyboard.press("Enter");
    await page.waitForTimeout(400);
  }
}

function locatorFor(page: Page, el: StoredEl) {
  if (el.name) {
    const byRole = page.getByRole(
      el.role as Parameters<Page["getByRole"]>[0],
      { name: el.name },
    );
    return byRole.first();
  }
  if (el.tag === "input" && el.inputType) {
    return page.locator(`input[type="${el.inputType}"]`).first();
  }
  return page.locator(el.tag).first();
}

function safeHost(url: string): string {
  try {
    return new URL(url).host;
  } catch {
    return url;
  }
}

function clamp(n: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, n));
}

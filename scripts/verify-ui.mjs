import { chromium } from "playwright";

const browser = await chromium.launch({ headless: true });
const page = await browser.newPage({ viewport: { width: 1440, height: 920 } });
page.on("pageerror", (e) => console.log("PAGEERROR", e.message));
page.on("console", (m) => {
  if (m.type() === "error") console.log("CONSOLE", m.text());
});

await page.goto("http://127.0.0.1:5173/", { waitUntil: "domcontentloaded", timeout: 20000 });
await page.waitForSelector(".bot, .modal", { timeout: 15000 });
if (await page.locator(".modal").count()) {
  await page.getByRole("button", { name: "Закрыть" }).click();
}
await page.waitForSelector(".bot", { timeout: 10000 });
const titles = await page.locator(".bot b").allTextContents();
console.log("bots", titles.join(", "));

const closeBtn = page.getByRole("button", { name: "Закрыть" });
if (await closeBtn.count()) await closeBtn.click();

await page.getByRole("button", { name: /Vega/ }).click();
await page.waitForTimeout(400);
const model = page.locator(".chat-head select");
await model.selectOption("composer-2.5");
await page.waitForTimeout(200);
console.log("vega model", await model.inputValue());
await model.selectOption("grok-4.6");
await page.waitForTimeout(200);
console.log("vega model switched", await model.inputValue());

await page.getByRole("button", { name: "Тестовый approval" }).click();
await page.waitForSelector(".approval");
console.log("approval visible", (await page.locator(".approval").innerText()).slice(0, 80));
await page.getByRole("button", { name: "Deny" }).click();
await page.waitForTimeout(400);
console.log("after deny", await page.locator(".approval").count());

await page.getByRole("button", { name: "Тестовый approval" }).click();
await page.waitForSelector(".approval");
await page.getByRole("button", { name: "Allow once" }).click();
await page.waitForTimeout(400);
console.log("after allow", await page.locator(".approval").count());

await page.getByRole("button", { name: "Настройки" }).click();
await page.waitForSelector(".modal");
const repo = await page.locator('input[placeholder="https://github.com/org/repo"]').inputValue();
console.log("cloud repo", repo);
console.log("default model", await page.locator(".modal select").first().inputValue());
await page.getByRole("button", { name: "Закрыть" }).click();

await page.getByRole("button", { name: /Kepler/ }).click();
console.log("coder selected", await page.locator(".chat-head h2").innerText());

await browser.close();
console.log("UI_OK");

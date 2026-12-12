// Starts (or reuses) a muted headless Chrome for the test scripts, with its own profile, and connects to it.
//   import { open } from "./chrome.mjs";  const { page, browser } = await open();
import { chromium } from "playwright-core";
import { spawn } from "node:child_process";
import path from "node:path";
import fs from "node:fs";

export const PORT = Number(process.env.HL_PORT || 9444);
export const PROFILE = process.env.HL_PROFILE || "../fretmap-testdata/profiles/headliner";
export const URL0 = process.env.HL_URL || "http://127.0.0.1:5180/";
const CHROME = process.env.CHROME || "C:/Program Files/Google/Chrome/Application/chrome.exe";

async function up() {
  try { return (await fetch(`http://127.0.0.1:${PORT}/json/version`)).ok; } catch { return false; }
}

export async function launch({ headless = true, size = "1440,900" } = {}) {
  if (await up()) return;
  fs.mkdirSync(PROFILE, { recursive: true });
  const child = spawn(CHROME, [
    ...(headless ? ["--headless=new"] : []), `--remote-debugging-port=${PORT}`, `--user-data-dir=${PROFILE}`, "--mute-audio",
    "--enable-unsafe-webgpu", `--window-size=${size}`, "--autoplay-policy=no-user-gesture-required", "--no-first-run",
    "--disable-background-timer-throttling", "--disable-renderer-backgrounding", "--disable-backgrounding-occluded-windows", "about:blank",
  ], { detached: true, stdio: "ignore" });
  child.unref();
  for (let i = 0; i < 50 && !(await up()); i++) await new Promise((r) => setTimeout(r, 200));
}

export async function open({ url = URL0, fresh = false } = {}) {
  await launch();
  const browser = await chromium.connectOverCDP(`http://127.0.0.1:${PORT}`);
  const ctx = browser.contexts()[0];
  let page = ctx.pages().find((p) => p.url().startsWith(URL0)) || ctx.pages().find((p) => p.url() === "about:blank") || (await ctx.newPage());
  if (fresh || !page.url().startsWith(URL0)) await page.goto(url, { waitUntil: "load" });
  return { browser, ctx, page };
}

export async function close() {
  try {
    const browser = await chromium.connectOverCDP(`http://127.0.0.1:${PORT}`);
    const s = await browser.newBrowserCDPSession();
    await s.send("Browser.close");
  } catch { /* already closed */ }
}

export const SHOTS = path.resolve("scripts/test/shots");
export async function shot(page, name) {
  fs.mkdirSync(SHOTS, { recursive: true });
  const file = path.join(SHOTS, name.endsWith(".png") || name.endsWith(".jpg") ? name : `${name}.png`);
  await page.screenshot({ path: file, ...(file.endsWith(".jpg") ? { quality: 80 } : {}) });
  return file;
}

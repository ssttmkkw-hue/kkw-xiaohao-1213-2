#!/usr/bin/env node
// Headless driver for the running game (software WebGL via SwiftShader).
// usage: node tools/drive.mjs <url> <script.mjs> [--w 1280] [--h 720] [--dpr 1] [--timeout 180000]
// The script module default-exports `async ({ page, shot, sleep, until, log }) => {}`.
//   shot(path)  — freezes the game's render loop, captures the page, resumes
//   until(fn, ms) — waits for a predicate evaluated in the page
import { createRequire } from 'node:module';
import { pathToFileURL } from 'node:url';
import { resolve } from 'node:path';
const { chromium } = createRequire(import.meta.url)('playwright');

const args = process.argv.slice(2);
const opt = (name, def) => { const i = args.indexOf('--' + name); return i >= 0 ? args[i + 1] : def; };
const w = +opt('w', 1280), h = +opt('h', 720), dpr = +opt('dpr', 1), timeout = +opt('timeout', 180000);
const browser = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist', '--enable-webgl', '--autoplay-policy=no-user-gesture-required'] });
const page = await browser.newPage({ viewport: { width: w, height: h }, deviceScaleFactor: dpr });
const errors = [];
page.on('console', (m) => { if (m.type() === 'error' || m.type() === 'warning') { const t = m.text().slice(0, 500); if (!/GPU stall|GL Driver Message|Automatic fallback to software/.test(t)) { errors.push(t); console.log(`[${m.type()}]`, t); } } });
page.on('pageerror', (e) => { errors.push(String(e)); console.log('[pageerror]', String(e).slice(0, 800)); });
const sleep = (ms) => page.waitForTimeout(ms);
const until = (fn, ms = timeout, arg) => page.waitForFunction(fn, arg, { timeout: ms, polling: 250 });
const shot = async (path) => {
  await page.evaluate(() => { const g = window.__tr; if (g) g.renderEnabled = false; });
  await sleep(350);
  await page.screenshot({ path, timeout: 120000 });
  await page.evaluate(() => { const g = window.__tr; if (g) g.renderEnabled = true; });
  console.log('[shot]', path);
};
let code = 0;
try {
  await page.goto(args[0], { waitUntil: 'load', timeout });
  const mod = await import(pathToFileURL(resolve(args[1])).href);
  await mod.default({ page, shot, sleep, until, log: (...a) => console.log(...a), errors });
} catch (e) { console.log('[drive] failed:', String(e).slice(0, 1200)); code = 1; }
await browser.close();
process.exit(code);

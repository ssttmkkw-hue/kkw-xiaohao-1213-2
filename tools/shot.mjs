#!/usr/bin/env node
// Headless screenshot helper (software WebGL via SwiftShader).
// usage: node tools/shot.mjs <url> <out.png> [--w 1280] [--h 720] [--wait 1500] [--dpr 1] [--eval "js"] [--timeout 90000]
// The page may set `window.__ready = true` when it has rendered; the tool waits for it (up to --timeout).
import { createRequire } from 'node:module';
const { chromium } = createRequire(import.meta.url)('playwright');

const args = process.argv.slice(2);
const url = args[0];
const out = args[1];
const opt = (name, def) => { const i = args.indexOf('--' + name); return i >= 0 ? args[i + 1] : def; };
const w = +opt('w', 1280), h = +opt('h', 720), wait = +opt('wait', 1500), dpr = +opt('dpr', 1), timeout = +opt('timeout', 90000);
const evalJs = opt('eval', '');

const browser = await chromium.launch({
  args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist', '--enable-webgl', '--autoplay-policy=no-user-gesture-required'],
});
const page = await browser.newPage({ viewport: { width: w, height: h }, deviceScaleFactor: dpr });
page.on('console', (m) => { if (m.type() === 'error' || m.type() === 'warning') console.log(`[${m.type()}]`, m.text().slice(0, 400)); });
page.on('pageerror', (e) => console.log('[pageerror]', String(e).slice(0, 600)));
await page.goto(url, { waitUntil: 'load', timeout });
try { await page.waitForFunction(() => (window).__ready === true, null, { timeout }); } catch { console.log('[shot] __ready not set, continuing'); }
if (evalJs) { const r = await page.evaluate(evalJs); if (r !== undefined) console.log('[eval]', JSON.stringify(r)); }
await page.waitForTimeout(wait);
await page.screenshot({ path: out });
await browser.close();
console.log('[shot] wrote', out);

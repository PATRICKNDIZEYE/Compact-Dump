// Render SVG / HTML files to PNG with headless Chromium (Playwright).
// Usage: node render.mjs jobs.json
// jobs.json: [{ "src": "/abs/file.svg|html", "out": "/abs/out.png", "w": 1024, "h": 1024, "scale": 1, "bg": "transparent", "full": false }]
// Playwright is resolved from the admin app's node_modules (already installed there).
import { createRequire } from 'node:module';
import { readFileSync, mkdirSync } from 'node:fs';
import { dirname } from 'node:path';
import { pathToFileURL } from 'node:url';

const PW = process.env.PW_FROM || '/Users/ndizeye/Documents/Crew Chats/Make me a research on building/fllare-admin/package.json';
const require = createRequire(PW);
const { chromium } = require('@playwright/test');

const jobs = JSON.parse(readFileSync(process.argv[2], 'utf8'));
const browser = await chromium.launch();
const pages = {};
for (const j of jobs) {
  const scale = j.scale || 1;
  const key = scale;
  if (!pages[key]) {
    const ctx = await browser.newContext({ deviceScaleFactor: scale });
    pages[key] = await ctx.newPage();
  }
  const page = pages[key];
  mkdirSync(dirname(j.out), { recursive: true });
  if (j.src.endsWith('.svg')) {
    const svg = readFileSync(j.src, 'utf8');
    const bg = j.bg || 'transparent';
    await page.setViewportSize({ width: j.w, height: j.h });
    await page.setContent(`<!doctype html><html><body style="margin:0;background:${bg}">
      <div style="width:${j.w}px;height:${j.h}px;display:flex;align-items:center;justify-content:center">
      <img src="data:image/svg+xml;base64,${Buffer.from(svg).toString('base64')}" style="width:${j.w}px;height:${j.h}px;object-fit:contain"></div></body></html>`);
    await page.screenshot({ path: j.out, omitBackground: bg === 'transparent' });
  } else {
    await page.setViewportSize({ width: j.w, height: j.h || 800 });
    await page.goto(pathToFileURL(j.src).href);
    await page.waitForTimeout(150);
    await page.screenshot({ path: j.out, fullPage: !!j.full, omitBackground: j.bg === 'transparent' });
  }
  console.log('rendered', j.out);
}
await browser.close();

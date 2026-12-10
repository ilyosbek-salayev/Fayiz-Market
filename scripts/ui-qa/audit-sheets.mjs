// Contact sheets (one PNG per screen group) from docs/v1/evidence/v1.2.4/ui-audit/audit.json for visual review.
//   node scripts/ui-qa/audit-sheets.mjs [group-filter]
import puppeteer from 'puppeteer-core';
import { readFileSync } from 'node:fs';
import path from 'node:path';
const out = path.join(process.cwd(), 'docs/v1/evidence/v1.2.4/ui-audit'), only = process.argv[2] || '';
const { shots } = JSON.parse(readFileSync(path.join(out, 'audit.json'), 'utf8'));
const browser = await puppeteer.launch({ executablePath: process.env.CHROME_PATH || `${process.env.HOME}/Desktop/Google Chrome.app/Contents/MacOS/Google Chrome`, headless: true });
for (const group of [...new Set(shots.map(s => s.group))].filter(g => g.includes(only))) {
  const list = shots.filter(s => s.group === group), wide = /desktop|tablet/.test(group), page = await browser.newPage();
  await page.setViewport({ width: wide ? 2400 : 2400, height: 800 });
  const imgs = list.map(s => `data:image/png;base64,${readFileSync(path.join(out, s.file)).toString('base64')}`);
  await page.setContent(`<body style="margin:0;background:#777;font:15px system-ui"><div style="display:grid;grid-template-columns:repeat(${wide ? 3 : 6},1fr);gap:6px;padding:6px;align-items:start">${list.map((s, i) => `<figure style="margin:0;background:#fff"><figcaption style="padding:2px 4px">${s.name}</figcaption><img style="width:100%;display:block;max-height:${wide ? 1000 : 1150}px;object-fit:cover;object-position:top" src="${imgs[i]}"></figure>`).join('')}</div></body>`, { waitUntil: 'load' });
  await page.screenshot({ path: path.join(out, `SHEET--${group}.png`), fullPage: true }); await page.close();
}
await browser.close();

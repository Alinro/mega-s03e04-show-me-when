// Records the board in use with Playwright: open-board, watch-board, ack-incident.
// usage: node scripts/record.mjs <board url> <out dir> [--tz Europe/Berlin] [--locale en-GB]
// Writes <out dir>/recording.webm and <out dir>/events.json (each event with its mm:ss in the video).
import { chromium } from 'playwright';
import { mkdirSync, renameSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const [url, out = 'recording'] = process.argv.slice(2).filter((a, i, all) => !a.startsWith('--') && !all[i - 1]?.startsWith('--'));
const opt = (name, def) => {
  const i = process.argv.indexOf(`--${name}`);
  return i > 0 ? process.argv[i + 1] : def;
};
const tz = opt('tz', 'Europe/Berlin');
const locale = opt('locale', 'en-GB');
const mode = opt('mode', 'shift'); // shift: show the row shift under the pointer; steady: plain ack
if (!url) throw new Error('usage: node scripts/record.mjs <board url> <out dir>');
mkdirSync(out, { recursive: true });

const size = { width: 1280, height: 720 };
const browser = await chromium.launch();
const context = await browser.newContext({
  viewport: size,
  locale,
  timezoneId: tz,
  recordVideo: { dir: out, size },
});

// Recording aids only (not part of the board): a visible pointer and a caption strip.
await context.addInitScript(() => {
  addEventListener('DOMContentLoaded', () => {
    const p = document.createElement('div');
    p.id = '__rec_pointer';
    p.style.cssText =
      'position:fixed;z-index:99999;width:18px;height:18px;margin:-9px 0 0 -9px;border-radius:50%;background:rgba(220,0,60,.45);border:2px solid #d0003c;pointer-events:none;left:-50px;top:-50px;transition:transform .1s';
    document.body.append(p);
    addEventListener('mousemove', (e) => {
      p.style.left = e.clientX + 'px';
      p.style.top = e.clientY + 'px';
    });
    addEventListener('mousedown', () => (p.style.transform = 'scale(.6)'));
    addEventListener('mouseup', () => (p.style.transform = ''));
    const c = document.createElement('div');
    c.id = '__rec_caption';
    c.style.cssText =
      'position:fixed;z-index:99998;left:0;right:0;bottom:0;padding:8px 24px;font:14px/1.3 ui-monospace,monospace;background:#1d1d1f;color:#fff;pointer-events:none';
    c.textContent = 'recording note: ';
    document.body.append(c);
  });
});

const page = await context.newPage();
const t0 = Date.now();
const mmss = (ms = Date.now() - t0) => {
  const s = Math.max(0, Math.floor(ms / 1000));
  return `${String(Math.floor(s / 60)).padStart(2, '0')}:${String(s % 60).padStart(2, '0')}`;
};
const events = [];
const note = async (flow, text, extra = {}) => {
  const e = { at: mmss(), ms: Date.now() - t0, flow, text, ...extra };
  events.push(e);
  console.log(e.at, flow, text, extra.receipt ? '(receipt kept)' : '');
  await page.evaluate((t) => {
    const c = document.getElementById('__rec_caption');
    if (c) c.textContent = `recording note ${t}`;
  }, `${e.at} · ${flow} · ${text}`).catch(() => {});
};
page.on('console', (m) => {
  const t = m.text();
  if (t.startsWith('ack ')) {
    const [, id, ackedAt, receipt] = t.split(' ');
    events.push({ at: mmss(), ms: Date.now() - t0, flow: 'ack-incident', text: `api.ack answered for ${id}`, id, ackedAt, receipt });
  }
});
const pause = (ms) => page.waitForTimeout(ms);
const rowIds = () => page.$$eval('[data-testid="incident-row"]', (rs) => rs.map((r) => r.dataset.id));

// open-board
await page.goto(url);
const loaderSeen = await page.locator('[data-testid="loader"]').count();
await page.locator('[data-testid="incident-row"]').first().waitFor();
const sha = await page.locator('meta[name="build"]').getAttribute('content');
const footerSha = await page.locator('[data-testid="build-sha"]').textContent();
await note('open-board', `board open, ${(await rowIds()).length} incidents, loader seen: ${loaderSeen > 0}, build ${sha.slice(0, 7)}`, { sha, footerSha });
await page.mouse.move(640, 690);
await pause(2500);
const firstTime = await page.locator('[data-testid="incident-row"] time').first();
await note('open-board', `top row time "${await firstTime.textContent()}" for UTC ${await firstTime.getAttribute('datetime')} (${tz}, ${locale})`);
await pause(2500);

// watch-board: wait for a new incident to arrive on top without a reload
const before = (await rowIds())[0];
await note('watch-board', `watching: top row is ${before}, no reload`);
await page.waitForFunction((id) => document.querySelector('[data-testid="incident-row"]')?.dataset.id !== id, before, { timeout: 30000 });
const arrived = (await rowIds())[0];
await note('watch-board', `${arrived} arrived on top without a reload; ${before} moved down one row`, { arrived, before });
await pause(3000);

// ack-incident
if (mode === 'shift') {
  // On-call aims at the Ack of the 3rd row and holds still for a moment, as a person reads the row first.
  const ids = await rowIds();
  const target = ids[2];
  const box = await page.locator(`[data-testid="incident-row"][data-id="${target}"] [data-testid="ack"]`).boundingBox();
  const x = box.x + box.width / 2;
  const y = box.y + box.height / 2;
  await page.mouse.move(x, y, { steps: 25 });
  await note('ack-incident', `pointer on Ack of ${target} (3rd row), reading it before the click`, { target });
  const top = (await rowIds())[0];
  await page.waitForFunction((id) => document.querySelector('[data-testid="incident-row"]')?.dataset.id !== id, top, { timeout: 30000 });
  await pause(250); // human reaction: the click was already on its way
  const under = await page.evaluate(([px, py]) => document.elementFromPoint(px, py)?.closest('[data-testid="incident-row"]')?.dataset.id, [x, y]);
  await page.mouse.click(x, y);
  await note('ack-incident', `new row arrived; click at the same spot acked ${under}, not ${target}`, { target, clicked: under });
  await page.locator(`[data-testid="incident-row"][data-id="${under}"] [data-testid="acked"]`).waitFor();
  await pause(3500);
  await note('ack-incident', `${under} shows acked, ${target} still open`);
  await pause(3000);
} else if (mode === 'confirm') {
  // R7: the same misaim as step 1; the confirm names the row the click landed on, on-call cancels and acks the one meant.
  const ids = await rowIds();
  const target = ids[2];
  const box = await page.locator(`[data-testid="incident-row"][data-id="${target}"] [data-testid="ack"]`).boundingBox();
  const x = box.x + box.width / 2;
  const y = box.y + box.height / 2;
  await page.mouse.move(x, y, { steps: 25 });
  await note('ack-incident', `pointer on Ack of ${target} (3rd row), reading it before the click`, { target });
  const top = (await rowIds())[0];
  await page.waitForFunction((id) => document.querySelector('[data-testid="incident-row"]')?.dataset.id !== id, top, { timeout: 30000 });
  await pause(250);
  const under = await page.evaluate(([px, py]) => document.elementFromPoint(px, py)?.closest('[data-testid="incident-row"]')?.dataset.id, [x, y]);
  await page.mouse.click(x, y);
  const confirm = page.locator('[data-testid="confirm"]');
  await confirm.waitFor();
  const named = await confirm.innerText();
  await note('ack-incident', `new row arrived; the click landed on ${under}: confirm names ${under}, not ${target}, nothing sent`, { target, clicked: under, confirmText: named });
  await pause(3500);
  const cancel = await page.locator('[data-testid="confirm-cancel"]').boundingBox();
  await page.mouse.move(cancel.x + cancel.width / 2, cancel.y + cancel.height / 2, { steps: 15 });
  await page.mouse.click(cancel.x + cancel.width / 2, cancel.y + cancel.height / 2);
  await note('ack-incident', `cancel: confirm closed, ${under} not acked`);
  await pause(1500);
  const right = page.locator(`[data-testid="incident-row"][data-id="${target}"] [data-testid="ack"]`);
  const rb = await right.boundingBox();
  await page.mouse.move(rb.x + rb.width / 2, rb.y + rb.height / 2, { steps: 15 });
  await right.click();
  await confirm.waitFor();
  await note('ack-incident', `Ack on ${target}: confirm names ${target}`, { target, confirmText: await confirm.innerText() });
  await pause(3000);
  const ok = await page.locator('[data-testid="confirm-ack"]').boundingBox();
  await page.mouse.move(ok.x + ok.width / 2, ok.y + ok.height / 2, { steps: 15 });
  await page.mouse.click(ok.x + ok.width / 2, ok.y + ok.height / 2);
  await page.locator(`[data-testid="incident-row"][data-id="${target}"] [data-testid="acked"]`).waitFor();
  await note('ack-incident', `confirmed: ${target} acked; ${under} still open`, { target, clicked: under });
  await pause(4000);
} else {
  const ids = await rowIds();
  const target = ids[1];
  const btn = page.locator(`[data-testid="incident-row"][data-id="${target}"] [data-testid="ack"]`);
  const box = await btn.boundingBox();
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2, { steps: 25 });
  await btn.click();
  await note('ack-incident', `Ack on ${target}`, { target });
  await page.locator(`[data-testid="incident-row"][data-id="${target}"] [data-testid="acked"]`).waitFor();
  await note('ack-incident', `${target} shows acked`);
  await pause(4000);
}

await note('watch-board', 'board still live; end of recording');
await pause(2500);
const video = page.video();
await context.close();
await browser.close();
const file = join(out, 'recording.webm');
renameSync(await video.path(), file);
writeFileSync(join(out, 'events.json'), JSON.stringify({ url, tz, locale, sha, t0: new Date(t0).toISOString(), events }, null, 2));
console.log('wrote', file);

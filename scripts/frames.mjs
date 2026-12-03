// Screenshots a recording at given seconds: node scripts/frames.mjs <video.webm> <out dir> 0 12 19 ...
import { chromium } from 'playwright';
import { createServer } from 'node:http';
import { readFileSync, writeFileSync } from 'node:fs';
import { resolve, join } from 'node:path';
const [video, out, ...secs] = process.argv.slice(2);
const buf = readFileSync(resolve(video));
const srv = createServer((q, r) => {
  if (q.url === '/v.webm') { r.writeHead(200, { 'content-type': 'video/webm', 'content-length': buf.length }); r.end(buf); }
  else { r.writeHead(200, { 'content-type': 'text/html' }); r.end('<body style="margin:0;background:#000"><video id=v src="/v.webm" muted preload=auto style="width:1280px;height:720px"></video></body>'); }
}).listen(0);
const port = srv.address().port;
const b = await chromium.launch();
const p = await b.newPage({ viewport: { width: 1280, height: 720 } });
await p.goto(`http://localhost:${port}/`);
await p.waitForFunction(() => document.getElementById('v').readyState >= 1);
console.log('duration', await p.evaluate(() => document.getElementById('v').duration));
for (const s of secs) {
  await p.evaluate((t) => new Promise((r) => { const v = document.getElementById('v'); v.onseeked = r; v.currentTime = t; }), Number(s));
  const data = await p.evaluate(() => { const v = document.getElementById('v'); const c = document.createElement('canvas'); c.width = v.videoWidth; c.height = v.videoHeight; c.getContext('2d').drawImage(v, 0, 0); return c.toDataURL('image/png').split(',')[1]; });
  writeFileSync(join(out, `frame-${s}.png`), Buffer.from(data, 'base64'));
}
await b.close();
srv.close();

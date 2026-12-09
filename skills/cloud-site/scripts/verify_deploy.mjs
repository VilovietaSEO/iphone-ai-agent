// Render each URL with Playwright at 1440 and 390, record status, title, failed or 4xx/5xx requests, horizontal overflow,
// and a full-page screenshot per width. Usage: node verify_deploy.mjs --project <dir with playwright> --out <dir> <url...>
import { createRequire } from 'node:module';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
const argv = process.argv.slice(2); const opt = {}; const urls = [];
for (let i = 0; i < argv.length; i++) { if (argv[i].startsWith('--')) opt[argv[i].slice(2)] = argv[++i]; else urls.push(argv[i]); }
if (!urls.length) { console.error('usage: node verify_deploy.mjs --project <dir> --out <dir> <url...>'); process.exit(2); }
const project = opt.project || process.env.CLOUD_SITE_PLAYWRIGHT_PROJECT; const out = resolve(opt.out || 'verify'); mkdirSync(out, { recursive: true });
let requireIndexFollow = false;
if (opt.record) {
  const record = JSON.parse(readFileSync(resolve(opt.record), 'utf8'));
  if (record.search_visibility !== 'index_follow') {
    console.error('site-record.json search_visibility must be index_follow for a published Cloud Site');
    process.exit(2);
  }
  requireIndexFollow = true;
}
let chromium;
try {
  const load = project ? createRequire(resolve(project, "package.json")) : createRequire(import.meta.url);
  ({ chromium } = load("playwright"));
} catch {
  if (!project) {
    try { ({ chromium } = createRequire(resolve("package.json"))("playwright")); } catch {}
  }
  if (!chromium) {
    console.error("Playwright is unavailable. Run the iPhone Agent dependency setup or install the locked dependencies in the selected Playwright project.");
    process.exit(3);
  }
}
const browser = await chromium.launch(); const results = [];
for (const url of urls) {
  const slug = url.replace(/^https?:\/\//, '').replace(/[^a-z0-9]+/gi, '-').replace(/-+$/, '').slice(0, 80);
  for (const width of [1440, 390]) {
    const page = await browser.newPage({ viewport: { width, height: width === 390 ? 844 : 900 } });
    const bad = []; page.on('requestfailed', r => bad.push('failed ' + r.url())); page.on('response', r => { if (r.status() >= 400) bad.push(r.status() + ' ' + r.url()); });
    let status = 0, title = '', overflow = null, height = 0;
    let robotsMeta = [], xRobotsTag = '', canonical = '', indexFollowEligible = null;
    try { const resp = await page.goto(url, { waitUntil: 'networkidle', timeout: 60000 }); status = resp?.status() ?? 0; title = await page.title();
      overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
      height = await page.evaluate(() => document.documentElement.scrollHeight);
      robotsMeta = await page.evaluate(() => [...document.querySelectorAll('meta[name]')]
        .filter(el => /^(robots|.*bot(?:-[\w-]+)?|slurp|baiduspider)$/i.test(el.getAttribute('name') || ''))
        .map(el => ({ name: el.getAttribute('name'), content: el.getAttribute('content') || '', inHead: document.head.contains(el) })));
      xRobotsTag = resp?.headers()['x-robots-tag'] || '';
      canonical = await page.locator('link[rel~="canonical"]').first().getAttribute('href', { timeout: 1000 }).catch(() => '') || '';
      if (requireIndexFollow) {
        const robots = robotsMeta.filter(tag => tag.name.toLowerCase() === 'robots' && tag.inHead);
        const tokens = robots.length === 1 ? robots[0].content.toLowerCase().split(',').map(x => x.trim()) : [];
        const blocked = robotsMeta.some(tag => /(?:^|[\s,])(noindex|nofollow|none)(?:$|[\s,])/i.test(tag.content)) ||
          /(?:^|[\s,:])(noindex|nofollow|none)(?:$|[\s,])/i.test(xRobotsTag);
        indexFollowEligible = robots.length === 1 && tokens.includes('index') && tokens.includes('follow') &&
          !blocked && canonical === url;
      }
      await page.screenshot({ path: resolve(out, `${slug}-${width}.png`), fullPage: true }); } catch (e) { bad.push('error ' + e.message); }
    results.push({ url, width, status, title, height, horizontalOverflow: overflow, badRequests: bad.slice(0, 20), robotsMeta, xRobotsTag, canonical, indexFollowEligible, screenshot: resolve(out, `${slug}-${width}.png`), ok: status === 200 && bad.length === 0 && overflow === 0 && (!requireIndexFollow || indexFollowEligible === true) });
    await page.close();
  }
}
await browser.close();
writeFileSync(resolve(out, 'verify.json'), JSON.stringify(results, null, 2));
for (const r of results) console.log(`${r.ok ? 'OK  ' : 'FAIL'} ${r.width} ${r.status} overflow=${r.horizontalOverflow} bad=${r.badRequests.length}${requireIndexFollow ? ` indexFollow=${r.indexFollowEligible}` : ''} ${r.url}`);
process.exit(results.every(r => r.ok) ? 0 : 1);

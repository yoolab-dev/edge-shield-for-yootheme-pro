// Probe: do the Joomla rules break the YOOtheme customizer or builder?
// Logs in as an administrator only (no site login), drives the UI, and records every request
// the emulated rules match. With ENFORCE=1 those requests get a 403, as Cloudflare would answer.
//
// Rules emulated (hand translation of the Cloudflare expressions, not the wirefilter engine):
//   private  yts_j_private_routes_anon (rules/joomla.json)
//   image    the dropped cache=false image rule, kept as evidence for why it was dropped
//
// Env:
//   SCENARIO=customizer  open the customizer, set a resized logo in the preview (not saved)
//   SCENARIO=builder     open the builder of ARTICLE (default 16), add an Image element with
//                        an image, click Save Layout. WRITES to that article: use a test article.
//   SCENARIO=module      same, on the builder module titled MODULE (default "Edge Shield Probe
//                        Module"; must be published in a position). WRITES to that module.
//   RULES=private,image  which rules to emulate (default both)
//   ENFORCE=1  HEADLESS=1  JPASS=<admin password>
// Usage: PW_MODULES=~/.claude/node_modules node tests/joomla-customizer-probe.mjs [baseUrl] [styleId]
import { createRequire } from 'node:module';
const { chromium } = createRequire(`${process.env.PW_MODULES ?? '.'}/`)('playwright');

const base = process.argv[2] ?? 'http://localhost:8090';
const styleId = process.argv[3] ?? '13';
const enforce = process.env.ENFORCE === '1';
const scenario = process.env.SCENARIO ?? 'customizer';
const rules = (process.env.RULES ?? 'private,image').split(',');
const article = process.env.ARTICLE ?? '16';
const moduleTitle = process.env.MODULE ?? 'Edge Shield Probe Module';

function match(url, cookie) {
  const u = new URL(url);
  const loggedIn = cookie.includes('joomla_user_state=logged_in');
  const ps = u.searchParams.getAll('p');
  const priv = (u.searchParams.getAll('option').includes('com_ajax') || u.pathname.includes('/component/ajax'))
    && ps.some(p => p.length > 0)
    && !ps.some(p => p.startsWith('cache'))
    && !ps.includes('theme/newsletter/subscribe')
    && !u.pathname.startsWith('/administrator/')
    && !loggedIn;
  const img = (u.pathname.startsWith('/media/yootheme/cache/') || ps.some(p => p.startsWith('cache')))
    && u.search.includes('cache=false') && !loggedIn;
  return priv ? 'yts_j_private_routes_anon' : img ? 'yts_j_image_nocache_anon' : null;
}

// Self-test of the translation before touching the browser.
const cases = [
  ['/index.php?option=com_ajax&p=builder/library', '', 'yts_j_private_routes_anon'],
  ['/index.php/component/ajax?p=builder/library', '', 'yts_j_private_routes_anon'],
  ['/index.php/component/ajax?p=builder/library', 'joomla_user_state=logged_in', null],
  ['/index.php?option=com_ajax&p=theme/newsletter/subscribe', '', null],
  ['/index.php/component/ajax?p=cache/ab/x.png&src=x.png&hash=1', '', null],
  ['/index.php/component/ajax?p=cache/ab/x.png&src=x.png&cache=false&hash=1', '', 'yts_j_image_nocache_anon'],
  ['/administrator/index.php?option=com_ajax&p=customizer', '', null],
];
for (const [u, c, want] of cases) {
  const got = match(base + u, c);
  if (got !== want) { console.error(`self-test failed: ${u} -> ${got}, want ${want}`); process.exit(1); }
}

const browser = await chromium.launch({ channel: 'chrome', headless: process.env.HEADLESS === '1' });
const ctx = await browser.newContext({ viewport: { width: 1280, height: 957 } });
const hits = [], failures = [], errors = [], apiCalls = [];
const siteCookieNames = new Set();
let total = 0;

await ctx.route('**/*', async route => {
  const req = route.request();
  total++;
  const cookie = (await req.allHeaders())['cookie'] ?? '';
  const u = new URL(req.url());
  if (!u.pathname.startsWith('/administrator/')) cookie.split(/;\s*/).filter(Boolean).forEach(c => siteCookieNames.add(c.split('=')[0]));
  if (u.searchParams.has('p')) apiCalls.push(`${req.method()} ${u.pathname} p=${u.searchParams.get('p')}`);
  const rule = match(req.url(), cookie);
  const active = rule && rules.includes(rule === 'yts_j_private_routes_anon' ? 'private' : 'image');
  if (active) {
    hits.push({ rule, method: req.method(), url: req.url().replace(base, '') });
    if (enforce) return route.fulfill({ status: 403, contentType: 'text/plain', body: `EDGE-SHIELD-BLOCK ${rule}` });
  }
  return route.fallback();
});
ctx.on('requestfailed', r => failures.push(r.url().replace(base, '')));
ctx.on('response', r => { if (r.status() >= 400) failures.push(`${r.status()} ${r.url().replace(base, '')}`); });
ctx.on('page', p => p.on('pageerror', e => errors.push(String(e).slice(0, 200))));

const page = await ctx.newPage();
page.on('console', m => { if (m.type() === 'error' && !m.text().includes('unload is not allowed')) errors.push(m.text().slice(0, 200)); });
await page.goto(`${base}/administrator/`);
await page.fill('#mod-login-username', 'admin');
await page.fill('#mod-login-password', process.env.JPASS ?? 'yootheme-local-123');
await Promise.all([page.waitForLoadState('networkidle'), page.click('#btn-login-submit')]);

const customizer = `${base}/administrator/index.php?option=com_ajax&templateStyle=${styleId}&p=customizer&format=html`;
const panelFrame = () => page.frames().find(f => f.url().includes('p=customizer')) ?? page.mainFrame();
const previewFrame = () => page.frames().find(f => !f.url().includes('/administrator/') && f.url().startsWith(base));
let saved = null;

if (scenario === 'customizer') {
  await page.goto(customizer);
  await page.waitForTimeout(8000);
  const panel = panelFrame();
  await panel.getByRole('link', { name: 'Layout', exact: true }).click();
  await panel.getByRole('link', { name: 'Site', exact: true }).click();
  await panel.getByRole('textbox', { name: 'Logo Image', exact: true }).fill('images/joomla_black.png');
  await panel.getByRole('spinbutton', { name: 'Width', exact: true }).first().fill('120');
  await panel.getByRole('spinbutton', { name: 'Width', exact: true }).first().press('Tab');
  await page.waitForTimeout(6000);
} else if (scenario === 'builder' || scenario === 'module') { try {
  if (scenario === 'builder') {
    const site = encodeURIComponent(`/index.php?option=com_content&view=article&id=${article}`);
    await page.goto(`${customizer}&site=${site}&section=builder`);
    await page.waitForTimeout(8000);
  } else {
    await page.goto(`${customizer}&section=joomla-modules`);
    await page.waitForTimeout(8000);
    await panelFrame().getByRole('link', { name: moduleTitle, exact: true }).click();
    await page.waitForTimeout(2500);
  }
  const panel = panelFrame();
  const newLayout = panel.getByRole('button', { name: 'New Layout' });
  if (await newLayout.isVisible()) {
    // Fresh article: new layout, empty column "+", Image tile, then open the new element.
    await newLayout.click();
    await page.waitForTimeout(1500);
    await page.mouse.click(250, 299); // position of the empty column in the 1280x957 viewport
    await page.waitForTimeout(1500);
    await panel.getByText('Image', { exact: true }).first().click({ force: true }); // a cover link sits over the tile
    await page.waitForTimeout(2500);
  }
  await page.mouse.click(250, 299); // open the (first) element
  await page.waitForTimeout(1500);
  // Alternate the image so every run is a real change that Save Layout must persist.
  const field = panel.getByRole('textbox', { name: 'Image', exact: true });
  const next = (await field.inputValue()) === 'images/joomla_black.png' ? 'images/powered_by.png' : 'images/joomla_black.png';
  await field.fill(next);
  await field.press('Tab');
  await page.waitForTimeout(4000);
  const save = page.waitForResponse(r => r.request().method() === 'POST' && /\/administrator\/.*[?&]p=/.test(r.url()), { timeout: 15000 }).catch(() => null);
  await panel.getByRole('button', { name: 'Save Layout' }).click();
  const resp = await save;
  saved = `image=${next} ` + (resp ? `${resp.status()} ${new URL(resp.url()).searchParams.get('p')}` : 'no builder POST seen');
  await page.waitForTimeout(5000);
  } catch (e) {
    await page.screenshot({ path: `.playwright/${scenario}-error.png` });
    throw e;
  }
}

const preview = previewFrame();
const images = preview ? await preview.evaluate(() => [...document.querySelectorAll('img')].map(i => ({
  src: i.getAttribute('src'), loaded: i.complete && i.naturalWidth > 0 }))) : 'no preview frame';
await page.screenshot({ path: `.playwright/${scenario}-${enforce ? 'enforced' : 'observe'}.png` });
const cookiesAtEnd = (await ctx.cookies()).map(c => `${c.name} (path ${c.path})`);

console.log(JSON.stringify({
  scenario, enforce, rules, saved, cookiesAtEnd, siteCookieNames: [...siteCookieNames],
  totalRequests: total, apiCalls: [...new Set(apiCalls)], images, hits,
  failures: failures.slice(0, 20), errors: errors.slice(0, 20),
}, null, 2));
await browser.close();

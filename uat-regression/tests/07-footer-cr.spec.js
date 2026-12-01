// CR – Footer Changes (Round 1). Maps to Avanti's checklist A1–A4, B1–B5, D1–D8 + extra cases (E-*).
// UAT only for interaction; Prod is read-only baseline. Run:
//   npx playwright test -c uat-regression/playwright.uat.config.js 07
const { test } = require('@playwright/test');
const { routes, ENV } = require('../data/routes');
const { check, writeJson } = require('../lib/logger');
const path = require('path');
const fs = require('fs');

const MOD = 'CR Footer';
const SHOTS = path.join(__dirname, '..', '..', 'reports', 'evidence', 'footer-cr');
fs.mkdirSync(SHOTS, { recursive: true });
const MCIBPL = 'https://broking.marwadichandaranagroup.com/';
const MSFL = 'https://www.marwadionline.com/';

const quickLinks = page => page.$$eval('footer nav[aria-label="Quick links"] > ul > li', lis => lis.map(li => {
  const a = li.querySelector(':scope > a'); const b = li.querySelector(':scope button, :scope > div > button');
  return { text: (a || b)?.textContent.trim(), href: a?.getAttribute('href') || null, isButton: !!b && !a };
}));

test.describe.configure({ mode: 'parallel' });

// A1, A3, D1, D7 – every route, every browser/device
test('A/D – footer structure on all pages', async ({ page }, info) => {
  const b = info.project.name;
  const consoleErr = [];
  page.on('console', m => { if (m.type() === 'error') consoleErr.push(m.text()); });
  page.on('pageerror', e => consoleErr.push('pageerror: ' + e.message));
  for (const r of routes) {
    const before = consoleErr.length;
    const resp = await page.goto(ENV.UAT + r.path, { waitUntil: 'networkidle' });
    await page.waitForTimeout(800);
    await page.locator('footer').first().waitFor({ timeout: 20000 }).catch(() => {});
    const st = resp?.status();
    check({ tc: 'D1', module: MOD, pmItem: 'D1', scenario: `${r.name} loads with footer`, expected: '200 + footer visible', actual: `${st}, footer=${await page.locator('footer').first().isVisible()}`, pass: st === 200 && await page.locator('footer').first().isVisible(), severity: 'High', browser: b });
    const footerText = await page.locator('footer').first().innerText();
    const cbv = /core business verticals/i.test(footerText) || await page.locator('footer nav[aria-label="Core business verticals"]').count() > 0;
    check({ tc: 'A1', module: MOD, pmItem: 'A1', scenario: `${r.name}: Core Business Verticals absent`, expected: 'Absent', actual: cbv ? 'Present' : 'Absent', pass: !cbv, severity: 'High', browser: b });
    const ql = await quickLinks(page);
    const fm = ql.findIndex(l => l.text === 'Fund Management'), dp = ql.findIndex(l => l.text === 'Depository Participant');
    check({ tc: 'A3', module: MOD, pmItem: 'A3', scenario: `${r.name}: DP directly below Fund Management`, expected: 'idx(DP) = idx(FM)+1', actual: `FM=${fm}, DP=${dp}`, pass: fm >= 0 && dp === fm + 1, severity: 'High', browser: b });
    const dpCount = await page.locator('footer a', { hasText: 'Depository Participant' }).count();
    check({ tc: 'E-DUP', module: MOD, pmItem: 'E', scenario: `${r.name}: DP link appears once in footer`, expected: '1', actual: dpCount, pass: dpCount === 1, severity: 'Low', browser: b });
    const errs = consoleErr.slice(before).filter(e => !/favicon|google|gtag|analytics|jnn-pa/i.test(e));
    check({ tc: 'D7', module: MOD, pmItem: 'D7', scenario: `${r.name}: no console errors`, expected: '0', actual: errs.length ? errs.slice(0, 3).join(' | ').slice(0, 300) : 0, pass: errs.length === 0, severity: 'Medium', browser: b });
  }
});

// B1–B5 + extra dropdown behaviour
test('B – Broking dropdown', async ({ page }, info) => {
  const b = info.project.name; const mobile = info.project.use.isMobile || info.project.use.hasTouch;
  await page.goto(ENV.UAT + '/', { waitUntil: 'networkidle' });
  const btn = page.locator('footer button[aria-haspopup]', { hasText: 'Broking' });
  await btn.scrollIntoViewIfNeeded();
  check({ tc: 'B1-a', module: MOD, pmItem: 'B1', scenario: 'Broking trigger is a <button> with aria-haspopup/aria-expanded/aria-controls', expected: 'present', actual: JSON.stringify(await btn.evaluate(e => ({ tag: e.tagName, exp: e.getAttribute('aria-expanded'), pop: e.getAttribute('aria-haspopup'), ctrl: e.getAttribute('aria-controls') }))), pass: await btn.count() === 1 && (await btn.getAttribute('aria-expanded')) === 'false', severity: 'Medium', browser: b });
  if (mobile) await btn.tap(); else await btn.click();
  await page.waitForTimeout(400);
  const open = (await btn.getAttribute('aria-expanded')) === 'true';
  check({ tc: 'B1', module: MOD, pmItem: 'B1', scenario: `Dropdown opens on ${mobile ? 'tap' : 'click'}`, expected: 'aria-expanded=true, menu visible', actual: `expanded=${open}`, pass: open, severity: 'High', browser: b });
  const menuId = await btn.getAttribute('aria-controls');
  const items = await page.$$eval(`[id="${menuId}"] a`, as => as.map(a => ({ text: a.textContent.trim(), href: a.getAttribute('href'), target: a.target, rel: a.rel, visible: !!a.offsetParent })));
  check({ tc: 'B2', module: MOD, pmItem: 'B2', scenario: 'Dropdown shows only MCIBPL and MSFL', expected: 'MCIBPL, MSFL', actual: items.map(i => i.text).join(', '), pass: items.length === 2 && items[0].text === 'MCIBPL' && items[1].text === 'MSFL' && items.every(i => i.visible), severity: 'High', browser: b });
  const mc = items.find(i => i.text === 'MCIBPL'), ms = items.find(i => i.text === 'MSFL');
  check({ tc: 'B3', module: MOD, pmItem: 'B3', scenario: 'MCIBPL href', expected: MCIBPL, actual: mc?.href, pass: mc?.href === MCIBPL, severity: 'High', browser: b });
  check({ tc: 'B4', module: MOD, pmItem: 'B4', scenario: 'MSFL href', expected: MSFL, actual: ms?.href, pass: ms?.href === MSFL, severity: 'High', browser: b });
  check({ tc: 'E-REL', module: MOD, pmItem: 'E', scenario: 'New external links open in new tab with rel=noopener noreferrer', expected: '_blank + noopener noreferrer', actual: items.map(i => `${i.text}:${i.target}/${i.rel}`).join(' '), pass: items.every(i => i.target === '_blank' && /noopener/.test(i.rel) && /noreferrer/.test(i.rel)), severity: 'Medium', browser: b });
  // Overflow / clipping of opened menu
  const menuBox = await page.locator(`[id="${menuId}"]`).boundingBox();
  const vw = page.viewportSize().width;
  check({ tc: 'E-CLIP', module: MOD, pmItem: 'E', scenario: 'Open menu fully inside viewport, no horizontal scroll', expected: 'inside, no h-scroll', actual: `menu x=${menuBox?.x}..${menuBox && menuBox.x + menuBox.width}, vw=${vw}, hScroll=${await page.evaluate(() => document.documentElement.scrollWidth > document.documentElement.clientWidth)}`, pass: !!menuBox && menuBox.x >= 0 && menuBox.x + menuBox.width <= vw && !(await page.evaluate(() => document.documentElement.scrollWidth > document.documentElement.clientWidth)), severity: 'Medium', browser: b });
  await page.locator('footer').first().screenshot({ path: path.join(SHOTS, `dropdown-open-${b}.png`) });
  // Second activation closes
  if (mobile) await btn.tap(); else await btn.click();
  await page.waitForTimeout(300);
  check({ tc: 'E-TOGGLE', module: MOD, pmItem: 'E', scenario: 'Second click/tap closes dropdown', expected: 'expanded=false', actual: await btn.getAttribute('aria-expanded'), pass: (await btn.getAttribute('aria-expanded')) === 'false', severity: 'Low', browser: b });
  // Outside click closes
  if (mobile) await btn.tap(); else await btn.click();
  await page.waitForTimeout(200);
  await page.locator('footer p').first().click({ force: true });
  await page.waitForTimeout(300);
  check({ tc: 'E-OUTSIDE', module: MOD, pmItem: 'E', scenario: 'Click/tap outside closes dropdown', expected: 'expanded=false', actual: await btn.getAttribute('aria-expanded'), pass: (await btn.getAttribute('aria-expanded')) === 'false', severity: 'Low', browser: b });

  if (!mobile) {
    // B5 keyboard
    await btn.focus();
    const ring = await btn.evaluate(e => { const s = getComputedStyle(e); return s.boxShadow + ' | outline:' + s.outlineStyle; });
    check({ tc: 'B5-focus', module: MOD, pmItem: 'B5', scenario: 'Visible focus indicator on Broking trigger', expected: 'focus ring', actual: ring.slice(0, 160), pass: /\d+px [1-9]\d*px|0px 0px 0px [1-9]/.test(ring) || !/outline:none/.test(ring), severity: 'Medium', browser: b });
    await page.keyboard.press('Enter'); await page.waitForTimeout(200);
    const e1 = await btn.getAttribute('aria-expanded');
    await page.keyboard.press('Escape'); await page.waitForTimeout(200);
    const e2 = await btn.getAttribute('aria-expanded'); const fRet = await page.evaluate(() => document.activeElement?.textContent?.trim());
    await page.keyboard.press(' '); await page.waitForTimeout(200);
    const e3 = await btn.getAttribute('aria-expanded');
    check({ tc: 'B5', module: MOD, pmItem: 'B5', scenario: 'Keyboard: Enter opens, Esc closes + focus returns, Space opens', expected: 'true / false+Broking / true', actual: `${e1} / ${e2}+${fRet} / ${e3}`, pass: e1 === 'true' && e2 === 'false' && fRet === 'Broking' && e3 === 'true', severity: 'Medium', browser: b });
    if (b === 'webkit') { check({ tc: 'B5-tab', module: MOD, pmItem: 'B5', scenario: 'Tab moves into MCIBPL then MSFL', expected: 'MCIBPL, MSFL', actual: 'N/A – Safari only tabs to links with Option+Tab / "Press Tab to highlight each item" setting', pass: true, severity: 'Low', browser: b, observation: 'Verified on Chromium/Firefox; Safari default skips links on Tab' }); return; }
    await page.keyboard.press('Tab'); const t1 = await page.evaluate(() => document.activeElement?.textContent?.trim());
    await page.keyboard.press('Tab'); const t2 = await page.evaluate(() => document.activeElement?.textContent?.trim());
    check({ tc: 'B5-tab', module: MOD, pmItem: 'B5', scenario: 'Tab moves into MCIBPL then MSFL', expected: 'MCIBPL, MSFL', actual: `${t1}, ${t2}`, pass: t1 === 'MCIBPL' && t2 === 'MSFL', severity: 'Medium', browser: b });
    await page.keyboard.press('Tab'); await page.waitForTimeout(200);
    const after = await btn.getAttribute('aria-expanded');
    check({ tc: 'E-TABOUT', module: MOD, pmItem: 'E', scenario: 'Dropdown closes when focus tabs out of it', expected: 'expanded=false', actual: after, pass: after === 'false', severity: 'Low', browser: b, observation: 'Inline disclosure pattern – staying open is acceptable per WAI-ARIA disclosure; recorded for UX decision' });
  }
});

// A2 – layout / blank gap per viewport
test('A2 – footer layout & gaps', async ({ page }, info) => {
  const b = info.project.name;
  await page.goto(ENV.UAT + '/', { waitUntil: 'networkidle' });
  const m = await page.evaluate(() => {
    const f = document.querySelector('footer'); const top = f.querySelector('.max-w-7xl > div');
    const box = el => { const r = el.getBoundingClientRect(); return { x: Math.round(r.x), y: Math.round(r.y + scrollY), w: Math.round(r.width), h: Math.round(r.height), r: Math.round(r.right) }; };
    const container = box(top);
    const cols = [...f.querySelectorAll('nav[aria-label="Quick links"], footer h3')].map(h => ({ t: h.textContent.trim().slice(0, 20), ...box(h.closest('nav') || h.parentElement) }));
    // content right edge of the top row vs container
    const leaves = [...top.querySelectorAll('a, p, h3, button, svg')].map(e => e.getBoundingClientRect()).filter(r => r.width);
    const contentRight = Math.max(...leaves.map(r => r.right));
    const qlHead = f.querySelector('nav[aria-label="Quick links"] h3').getBoundingClientRect().x;
    const qlItem = f.querySelector('nav[aria-label="Quick links"] li').getBoundingClientRect().x;
    const hScroll = document.documentElement.scrollWidth > document.documentElement.clientWidth;
    return { container, cols, contentRight: Math.round(contentRight), unusedRightPx: Math.round(container.r - contentRight), qlIndent: Math.round(qlItem - qlHead), hScroll };
  });
  await page.locator('footer').first().screenshot({ path: path.join(SHOTS, `layout-${b}.png`) });
  check({ tc: 'A2', module: MOD, pmItem: 'A2', scenario: 'Footer top row: no horizontal scroll, columns render', expected: 'no h-scroll', actual: JSON.stringify({ hScroll: m.hScroll, unusedRightPx: m.unusedRightPx, cols: m.cols.map(c => `${c.t}@${c.x}`) }), pass: !m.hScroll, severity: 'Medium', browser: b, observation: m.unusedRightPx > 250 ? `Unused space ${m.unusedRightPx}px at right of top row – visual review needed` : '' });
  check({ tc: 'E-ALIGN', module: MOD, pmItem: 'E', scenario: 'Quick Links items left-aligned with heading', expected: 'indent 0px', actual: `${m.qlIndent}px`, pass: Math.abs(m.qlIndent) <= 2, severity: 'Low', browser: b });
  writeJson(`footer-layout-${b}.json`, m);
});

// D5, A4, B3/B4 live redirects, D6, header, Prod baseline diff (chromium only)
test('D – links, redirects & UAT vs Prod diff', async ({ page, request, context }, info) => {
  test.skip(info.project.name !== 'chromium', 'chromium only');
  const extract = async url => {
    await page.goto(url, { waitUntil: 'networkidle' });
    return page.evaluate(() => {
      const f = document.querySelector('footer');
      const links = [...f.querySelectorAll('a[href]')].map(a => `${a.textContent.trim() || a.getAttribute('aria-label')} -> ${a.getAttribute('href')}`);
      const header = [...document.querySelectorAll('header a[href], nav[aria-label*="ain"] a[href]')].map(a => `${a.textContent.trim()} -> ${a.getAttribute('href')}`);
      const text = f.innerText.split('\n').map(s => s.trim()).filter(Boolean);
      return { links, header: [...new Set(header)], text };
    });
  };
  const uat = await extract(ENV.UAT + '/'), prod = await extract(ENV.PROD + '/');
  writeJson('footer-uat-vs-prod.json', { uat, prod });
  const norm = s => s.replace(/https?:\/\/(www\.)?(uat\.)?marwadichandaranagroup\.com/, '');
  const onlyU = uat.links.filter(l => !prod.links.map(norm).includes(norm(l))), onlyP = prod.links.filter(l => !uat.links.map(norm).includes(norm(l)));
  const expectedAdded = [`MCIBPL -> ${MCIBPL}`, `MSFL -> ${MSFL}`];
  const expectedRemoved = l => /-> \/verticals\//.test(l) || /^Broking -> https:\/\/broking/.test(l);
  const unexpectedAdd = onlyU.filter(l => !expectedAdded.includes(l)), unexpectedRem = onlyP.filter(l => !expectedRemoved(l));
  check({ tc: 'D6', module: MOD, pmItem: 'D6', scenario: 'Other footer links unchanged vs Prod (only CR deltas)', expected: 'only CR deltas', actual: `unexpected added: ${unexpectedAdd.join('; ') || '-'} | unexpected removed: ${unexpectedRem.join('; ') || '-'}`, pass: !unexpectedAdd.length && !unexpectedRem.length, severity: 'Medium', env: 'UAT vs PROD' });
  const tU = uat.text.filter(t => !prod.text.includes(t)), tP = prod.text.filter(t => !uat.text.includes(t));
  const cr = /^(Broking|MCIBPL|MSFL|Core Business Verticals|Algo Trading|HFT Trading|Merchant Banking|\*Distribution Services|ETF - Precious Metals|Depository Participant)$/;
  const tUx = tU.filter(t => !cr.test(t)), tPx = tP.filter(t => !cr.test(t));
  check({ tc: 'D6-text', module: MOD, pmItem: 'D6', scenario: 'Footer text/legal content unchanged vs Prod (excl. CR items)', expected: 'identical', actual: `UAT only: ${tUx.join(' || ') || '-'} | PROD only: ${tPx.join(' || ') || '-'}`, pass: !tUx.length && !tPx.length, severity: 'Medium', env: 'UAT vs PROD' });
  check({ tc: 'D2', module: MOD, pmItem: 'D2', scenario: 'Header navigation unchanged vs Prod', expected: 'identical', actual: `UAT=${uat.header.length} PROD=${prod.header.length}; diff: ${uat.header.filter(h => !prod.header.includes(h)).concat(prod.header.filter(h => !uat.header.includes(h))).join('; ') || '-'}`, pass: JSON.stringify(uat.header) === JSON.stringify(prod.header), severity: 'High', env: 'UAT vs PROD' });

  // D5 – every footer link on UAT
  await page.goto(ENV.UAT + '/', { waitUntil: 'networkidle' });
  const hrefs = await page.$$eval('footer a[href]', as => [...new Set(as.map(a => a.href))]);
  for (const h of hrefs.filter(h => /^https?:/.test(h))) {
    let st = 0, final = '';
    try { const r = await request.get(h, { maxRedirects: 10, timeout: 30000 }); st = r.status(); final = r.url(); } catch (e) { st = String(e).slice(0, 60); }
    const internal = h.includes('marwadichandaranagroup.com') && !h.includes('broking.') && !h.includes('ib.');
    check({ tc: 'D5', module: MOD, pmItem: 'D5', scenario: `Footer link ${h}`, expected: 'not 4xx/5xx', actual: `${st} ${final !== h ? '→ ' + final : ''}`, pass: typeof st === 'number' && st > 0 && st < 400, severity: internal ? 'High' : 'Low', observation: typeof st === 'number' && st >= 400 && !internal ? 'External site may block automated client – verify manually' : '' });
  }
  // A4 – DP link click
  await Promise.all([page.waitForURL('**/verticals/depository-participant', { timeout: 20000 }).catch(() => {}), page.locator('footer a', { hasText: 'Depository Participant' }).click()]);
  await page.waitForLoadState('networkidle');
  const dpH1 = await page.locator('h1').first().innerText().catch(() => '');
  check({ tc: 'A4', module: MOD, pmItem: 'A4', scenario: 'Depository Participant link redirects correctly', expected: '/verticals/depository-participant with DP content', actual: `${page.url()} | h1="${dpH1}"`, pass: page.url().endsWith('/verticals/depository-participant') && /depository/i.test(dpH1), severity: 'High' });
  // B3/B4 – real browser click opens new tab and lands
  for (const [label, want] of [['MCIBPL', 'broking.marwadichandaranagroup.com'], ['MSFL', 'marwadionline.com']]) {
    await page.goto(ENV.UAT + '/', { waitUntil: 'networkidle' });
    await page.locator('footer button[aria-haspopup]').click();
    const [tab] = await Promise.all([context.waitForEvent('page'), page.locator('footer a', { hasText: label }).click()]);
    const resp = await tab.waitForLoadState('domcontentloaded').then(() => null).catch(() => null);
    const opener = await tab.evaluate(() => window.opener === null).catch(() => 'n/a');
    const ttl = await tab.title().catch(() => '');
    await tab.screenshot({ path: path.join(SHOTS, `landing-${label}.png`) }).catch(() => {});
    check({ tc: label === 'MCIBPL' ? 'B3' : 'B4', module: MOD, pmItem: label === 'MCIBPL' ? 'B3' : 'B4', scenario: `${label} opens target in new tab`, expected: `new tab on ${want}, https, window.opener null`, actual: `${tab.url()} | title="${ttl}" | opener-null=${opener}`, pass: tab.url().includes(want) && tab.url().startsWith('https://') && opener === true, severity: 'High' });
    await tab.close();
  }
  // E – orphaned vertical pages: reachable from anywhere other than footer?
  const inbound = {};
  for (const r of routes) {
    await page.goto(ENV.UAT + r.path, { waitUntil: 'domcontentloaded' });
    const ls = await page.$$eval('a[href]', as => as.filter(a => !a.closest('footer')).map(a => new URL(a.href).pathname));
    ls.filter(p => p.startsWith('/verticals/')).forEach(p => { (inbound[p] = inbound[p] || new Set()).add(r.path); });
  }
  for (const v of routes.filter(r => r.path.startsWith('/verticals/'))) {
    const from = inbound[v.path] ? [...inbound[v.path]] : [];
    check({ tc: 'E-ORPHAN', module: MOD, pmItem: 'E', scenario: `${v.name} reachable via non-footer navigation`, expected: '≥1 inbound link', actual: from.length ? from.slice(0, 5).join(', ') : 'NONE (orphaned after footer removal)', pass: from.length > 0, severity: 'Medium' });
  }
  // E – sitemap still lists the verticals
  const sm = await (await request.get(ENV.UAT + '/sitemap.xml')).text();
  check({ tc: 'E-SITEMAP', module: MOD, pmItem: 'E', scenario: 'sitemap.xml still lists vertical pages', expected: '7 vertical URLs', actual: (sm.match(/\/verticals\//g) || []).length, pass: (sm.match(/\/verticals\//g) || []).length >= 7, severity: 'Low' });
});

// E – WCAG reflow 320px & 200% zoom (chromium)
test('E – reflow 320px / zoom 200%', async ({ browser }, info) => {
  test.skip(info.project.name !== 'chromium', 'chromium only');
  for (const [w, label] of [[320, '320px'], [720, '200% zoom @1440']]) {
    const ctx = await browser.newContext({ viewport: { width: w, height: 800 } }); const p = await ctx.newPage();
    await p.goto(ENV.UAT + '/', { waitUntil: 'networkidle' });
    await p.locator('footer button[aria-haspopup]').click();
    const h = await p.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
    await p.locator('footer').first().screenshot({ path: path.join(SHOTS, `reflow-${w}.png`) });
    check({ tc: 'E-REFLOW', module: MOD, pmItem: 'E', scenario: `Footer reflow at ${label} (WCAG 1.4.10)`, expected: 'no horizontal scroll', actual: `overflow=${h}px`, pass: h <= 0, severity: 'Low' });
    await ctx.close();
  }
});

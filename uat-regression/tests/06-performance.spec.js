// PM item 5: performance. UAT measured against Prod baseline (3 cold loads per page, median), Chromium desktop.
const { test } = require('@playwright/test');
const { routes, ENV } = require('../data/routes');
const { check, writeJson } = require('../lib/logger');

test.skip(({ browserName }) => browserName !== 'chromium', 'Perf measured on Chromium');
const RUNS = 3;
const median = a => { const s = [...a].sort((x, y) => x - y); return s[Math.floor(s.length / 2)]; };

async function measure(browser, url) {
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 } }); // fresh context = cold cache
  const page = await ctx.newPage();
  await page.addInitScript(() => {
    window.__lcp = 0; window.__cls = 0;
    new PerformanceObserver(l => { for (const e of l.getEntries()) window.__lcp = e.startTime; }).observe({ type: 'largest-contentful-paint', buffered: true });
    new PerformanceObserver(l => { for (const e of l.getEntries()) if (!e.hadRecentInput) window.__cls += e.value; }).observe({ type: 'layout-shift', buffered: true });
  });
  await page.goto(url, { waitUntil: 'load', timeout: 60000 });
  await page.waitForTimeout(1500);
  const m = await page.evaluate(() => {
    const n = performance.getEntriesByType('navigation')[0];
    const res = performance.getEntriesByType('resource');
    return {
      ttfb: n.responseStart - n.requestStart, dcl: n.domContentLoadedEventEnd, load: n.loadEventEnd,
      lcp: window.__lcp, cls: window.__cls, requests: res.length + 1,
      kb: Math.round((res.reduce((s, r) => s + (r.transferSize || 0), 0) + (n.transferSize || 0)) / 1024),
    };
  });
  await ctx.close();
  return m;
}

test('PERF UAT vs Prod – all pages', async ({ browser }) => {
  test.setTimeout(1_800_000);
  const rows = [];
  for (const r of routes) {
    const out = {};
    for (const env of ['UAT', 'PROD']) {
      const runs = [];
      for (let i = 0; i < RUNS; i++) runs.push(await measure(browser, ENV[env] + r.path));
      out[env] = Object.fromEntries(Object.keys(runs[0]).map(k => [k, Math.round(median(runs.map(x => x[k])) * (k === 'cls' ? 1000 : 1)) / (k === 'cls' ? 1000 : 1)]));
    }
    rows.push({ page: r.name, path: r.path, ...Object.fromEntries(Object.entries(out).flatMap(([env, m]) => Object.entries(m).map(([k, v]) => [`${env}_${k}`, v]))) });
    const u = out.UAT, p = out.PROD;
    const regress = u.load > p.load * 1.25 && u.load - p.load > 500;
    check({ tc: `PERF-${r.path}`, module: 'Performance', pmItem: '5', scenario: `${r.name}: LCP / load vs Prod`, expected: 'LCP ≤ 2500 ms, CLS ≤ 0.1, UAT load ≤ Prod +25%', actual: `UAT LCP ${u.lcp}ms, load ${u.load}ms, CLS ${u.cls}, TTFB ${u.ttfb}ms, ${u.kb}KB | PROD LCP ${p.lcp}ms, load ${p.load}ms`, pass: u.lcp <= 2500 && u.cls <= 0.1 && !regress, severity: regress ? 'High' : 'Medium' });
  }
  writeJson('performance.json', rows);
});

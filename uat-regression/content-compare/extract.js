// UAT vs PROD content parity – extraction step.
// Output: reports/raw/content-UAT.json, content-PROD.json (rendered page content) and cms-UAT.json, cms-PROD.json (raw CMS data).
// Diffing + Excel are done by reporting/build_reports.py.
// Run: node uat-regression/content-compare/extract.js   (STRAPI_EMAIL/STRAPI_PASSWORD optional – used only to list CMS content types)
const { chromium } = require('@playwright/test');
const fs = require('fs');
const path = require('path');
const { routes, ENV } = require('../data/routes');

const RAW = path.join(__dirname, '..', '..', 'reports', 'raw');
fs.mkdirSync(RAW, { recursive: true });

// Normalise URLs so the same asset on cms-uat / cms / uat / www compares equal.
function normUrl(u) {
  if (!u) return '';
  try {
    const url = new URL(u, 'https://x');
    if (url.pathname.startsWith('/_next/image') && url.searchParams.get('url')) return normUrl(decodeURIComponent(url.searchParams.get('url')));
    const host = url.host.replace(/^(www\.|uat\.)/, '').replace(/^cms-uat\./, 'cms.');
    return (host === 'x' || host === 'marwadichandaranagroup.com' ? '' : host) + url.pathname + url.search + (url.hash || '');
  } catch { return u; }
}

async function extract(page) {
  return page.evaluate(() => {
    const clean = s => (s || '').replace(/\s+/g, ' ').trim();
    const meta = n => document.querySelector(`meta[name="${n}"],meta[property="${n}"]`)?.content || '';
    const out = { meta: {
      title: document.title, description: meta('description'), keywords: meta('keywords'), robots: meta('robots'),
      'og:title': meta('og:title'), 'og:description': meta('og:description'), 'og:image': meta('og:image'), 'og:url': meta('og:url'),
      canonical: document.querySelector('link[rel=canonical]')?.href || '', lang: document.documentElement.lang,
    }, blocks: [], links: [], images: [] };
    const regionOf = el => (el.closest('header') ? 'Header' : el.closest('footer') ? 'Footer' : 'Body');
    let section = '(top)';
    const SKIP = new Set(['SCRIPT', 'STYLE', 'NOSCRIPT', 'SVG', 'PATH', 'TEMPLATE']);
    const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_ELEMENT);
    let el; const seen = new Set();
    while ((el = walker.nextNode())) {
      if (SKIP.has(el.tagName.toUpperCase())) continue;
      if (el.closest('[aria-hidden="true"]')) continue; // marquee clones / decorative
      const tag = el.tagName.toLowerCase();
      if (/^h[1-6]$/.test(tag)) section = clean(el.textContent).slice(0, 80);
      // own text = direct text-node children (leaf-level text, avoids double counting parents)
      const own = clean([...el.childNodes].filter(n => n.nodeType === 3).map(n => n.textContent).join(' '));
      if (own && own.length > 1) {
        const text = /^(h[1-6]|p|li|a|button|label|td|th|dt|dd|blockquote)$/.test(tag) ? clean(el.textContent) : own;
        const key = regionOf(el) + '|' + text;
        if (!seen.has(key)) { seen.add(key); out.blocks.push({ region: regionOf(el), section: /^h[1-6]$/.test(tag) ? '(heading)' : section, tag, text }); }
      }
      if (tag === 'a' && el.getAttribute('href')) out.links.push({ region: regionOf(el), text: clean(el.textContent || el.getAttribute('aria-label')), href: el.getAttribute('href') });
      if (tag === 'img') out.images.push({ region: regionOf(el), alt: el.getAttribute('alt') || '', src: el.currentSrc || el.src });
    }
    return out;
  });
}

(async () => {
  const browser = await chromium.launch();
  for (const env of ['UAT', 'PROD']) {
    const result = {};
    const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 } });
    const page = await ctx.newPage();
    for (const r of routes) {
      const res = await page.goto(ENV[env] + r.path, { waitUntil: 'networkidle', timeout: 60000 });
      await page.evaluate(async () => { for (let y = 0; y < document.body.scrollHeight; y += 500) { window.scrollTo(0, y); await new Promise(z => setTimeout(z, 100)); } });
      await page.waitForTimeout(1000);
      const data = await extract(page);
      data.status = res.status();
      data.links = data.links.map(l => ({ ...l, href: normUrl(l.href) }));
      data.images = data.images.map(i => ({ ...i, src: normUrl(i.src) }));
      data.meta['og:image'] = normUrl(data.meta['og:image']);
      data.meta['og:url'] = normUrl(data.meta['og:url']);
      data.meta.canonical = normUrl(data.meta.canonical);
      result[r.path] = { name: r.name, ...data };
      console.log(`${env} ${r.path}: ${data.blocks.length} text blocks, ${data.links.length} links, ${data.images.length} images`);
    }
    fs.writeFileSync(path.join(RAW, `content-${env}.json`), JSON.stringify(result, null, 1));
    await ctx.close();
  }
  await browser.close();

  // ---- CMS data dump (public REST API, read-only) ----
  let types = null;
  if (process.env.STRAPI_EMAIL) {
    const login = await (await fetch(`${ENV.CMS_UAT}/admin/login`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ email: process.env.STRAPI_EMAIL, password: process.env.STRAPI_PASSWORD }) })).json();
    const ct = await (await fetch(`${ENV.CMS_UAT}/content-manager/content-types`, { headers: { Authorization: `Bearer ${login.data.token}` } })).json();
    types = ct.data.filter(c => c.uid.startsWith('api::')).map(c => ({ uid: c.uid, kind: c.kind, endpoint: c.kind === 'singleType' ? c.info.singularName : c.info.pluralName, name: c.info.displayName }));
    fs.writeFileSync(path.join(RAW, 'cms-types.json'), JSON.stringify(types, null, 1));
  } else {
    types = JSON.parse(fs.readFileSync(path.join(RAW, 'cms-types.json'), 'utf8'));
  }
  for (const env of ['UAT', 'PROD']) {
    const cms = ENV[`CMS_${env}`], dump = {};
    for (const t of types) {
      const r = await fetch(`${cms}/api/${t.endpoint}?populate=*&pagination[pageSize]=200`);
      dump[t.endpoint] = { status: r.status, name: t.name, kind: t.kind, body: r.status === 200 ? await r.json() : null };
    }
    fs.writeFileSync(path.join(RAW, `cms-${env}.json`), JSON.stringify(dump, null, 1));
    console.log(`CMS ${env}: ${types.length} content types dumped`);
  }
})();

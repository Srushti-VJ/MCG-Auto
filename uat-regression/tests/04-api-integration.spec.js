// PM item 3: Frontend ↔ Strapi integration. Every CMS record we can map is asserted to render on the matching page.
const { test, expect } = require('@playwright/test');
const { ENV } = require('../data/routes');
const { check, writeJson } = require('../lib/logger');

test.skip(({ browserName }) => browserName !== 'chromium', 'Integration verified on Chromium');

// api endpoint → page that renders it → fields whose text must appear on the page
const MAP = [
  { api: 'homepage-hero', page: '/', fields: ['title', 'description'] },
  { api: 'homepage-content', page: '/', fields: ['verticalsTitle', 'overviewTitle', 'ctaTitle', 'ctaButtonText'] },
  { api: 'homepage-stats', page: '/', fields: ['value', 'lable'] },
  { api: 'business-verticals', page: '/', fields: ['title', 'shortDesc'] },
  { api: 'about-page', page: '/about', fields: ['heroDescription', 'whoWeAreTitle', 'legacyTitle'] },
  { api: 'about-milestones', page: '/about', fields: ['year', 'event'] },
  { api: 'about-highlights', page: '/about', fields: ['value', 'label'] },
  { api: 'vision-mission-page', page: '/vision-mission', fields: ['visionTitle', 'visionDescription', 'missionTitle'] },
  { api: 'vision-mission-pillars', page: '/vision-mission', fields: ['title', 'description'] },
  { api: 'leadership-members', page: '/leadership', fields: ['name', 'position'] },
  { api: 'group-companies', page: '/group-companies', fields: ['name'] },
  { api: 'investor-tiles', page: '/investor-relations', fields: ['title'] },
  { api: 'mld-valuation-reports', page: '/investor-relations/mld-valuation', fields: ['title'] },
  { api: 'careers-page', page: '/careers', fields: ['heroDescription', 'whyJoinTitle', 'openingsEmail'] },
  { api: 'careers-benefits', page: '/careers', fields: ['title', 'description'] },
  { api: 'contact-page', page: '/contact', fields: ['heroDescription'] },
  { api: 'contact-offices', page: '/contact', fields: ['name', 'phone', 'email'] },
  { api: 'investment-adviser-offerings', page: '/investment-adviser', fields: ['title', 'description'] },
  { api: 'investment-adviser-info-rows', page: '/investment-adviser', fields: ['field', 'value'] },
  { api: 'broking-features', page: '/verticals/broking', fields: ['title', 'description'] },
  { api: 'broking-segments', page: '/verticals/broking', fields: ['name'] },
  { api: 'algo-trading-features', page: '/verticals/algo-trading', fields: ['title', 'description'] },
  { api: 'hft-trading-features', page: '/verticals/hft-trading', fields: ['title', 'description'] },
  { api: 'hft-trading-metrics', page: '/verticals/hft-trading', fields: ['value', 'label'] },
  { api: 'merchant-banking-features', page: '/verticals/merchant-banking', fields: ['title', 'description'] },
  { api: 'distribution-services-features', page: '/verticals/distribution-services', fields: ['title', 'description'] },
  { api: 'etf-precious-metals-features', page: '/verticals/etf-precious-metals', fields: ['title', 'description'] },
  { api: 'depository-participant-features', page: '/verticals/depository-participant', fields: ['title', 'description'] },
  { api: 'footer-content', page: '/', fields: ['companyDescription', 'contactEmail', 'contactPhone'] },
  { api: 'privacy-page', page: '/privacy', fields: ['pageTitle'] },
  { api: 'terms-page', page: '/terms', fields: ['pageTitle'] },
];
const norm = s => String(s).replace(/\[([^\]]*)\]\([^)]*\)/g, '$1').replace(/[*_#>`]/g, '').replace(/\s+/g, ' ').trim().toLowerCase();

for (const envName of ['UAT', 'PROD']) {
  const site = ENV[envName], cms = ENV[`CMS_${envName}`];
  test.describe(`04 · CMS ↔ Website integration – ${envName}`, () => {
    test(`INT-${envName} CMS records render on website`, async ({ page, request }) => {
      test.setTimeout(600_000);
      const pageText = {};
      const summary = [];
      for (const m of MAP) {
        const res = await request.get(`${cms}/api/${m.api}?pagination[pageSize]=100`);
        const status = res.status();
        if (status !== 200) {
          check({ tc: `INT-${envName}-${m.api}`, module: 'Integration – CMS API', pmItem: '3', env: envName, scenario: `GET /api/${m.api}`, expected: '200 JSON', actual: status, pass: false, severity: 'High' });
          continue;
        }
        const body = await res.json();
        const items = Array.isArray(body.data) ? body.data : body.data ? [body.data] : [];
        if (!pageText[m.page]) {
          await page.goto(`${site}${m.page}`, { waitUntil: 'networkidle' });
          // reveal tabs/accordions/marquees: text in DOM counts (textContent), plus visible innerText
          pageText[m.page] = norm(await page.evaluate(() => document.body.innerText + ' ' + document.body.textContent));
        }
        let total = 0, missing = [];
        for (const it of items) for (const f of m.fields) {
          const v = it[f];
          if (v === null || v === undefined || typeof v === 'object' || String(v).trim() === '') continue;
          total++;
          const probe = norm(v).slice(0, 80);
          if (!pageText[m.page].includes(probe)) missing.push(`${f}="${String(v).trim().slice(0, 70)}"`);
        }
        summary.push({ env: envName, api: m.api, page: m.page, records: items.length, valuesChecked: total, missing });
        check({ tc: `INT-${envName}-${m.api}`, module: 'Integration – CMS → Website', pmItem: '3', env: envName, scenario: `/api/${m.api} (${items.length} records) rendered on ${m.page}`, expected: 'All CMS values visible on page', actual: missing.length ? `${missing.length}/${total} not found: ${missing.join(' | ')}` : `${total}/${total} values found`, pass: missing.length === 0, severity: 'Medium' });
      }
      writeJson(`integration-${envName}.json`, summary);
    });

    test(`INT-${envName} CMS media assets resolve`, async ({ request }) => {
      const urls = new Set();
      for (const api of ['leadership-members', 'group-companies', 'careers-gallery-sections', 'mld-valuation-reports', 'investment-adviser-complaints']) {
        const body = await (await request.get(`${cms}/api/${api}?populate=*&pagination[pageSize]=100`)).json().catch(() => ({}));
        JSON.stringify(body).replace(/"url":"([^"]+)"/g, (_, u) => urls.add(u.startsWith('http') ? u : cms + u));
      }
      const broken = [];
      for (const u of urls) { const s = (await request.head(u).catch(() => null))?.status(); if (s !== 200) broken.push(`${s} ${u}`); }
      check({ tc: `INT-${envName}-MEDIA`, module: 'Integration – CMS Media', pmItem: '3', env: envName, scenario: `CMS media files resolve (${urls.size} assets)`, expected: 'All 200', actual: broken.length ? broken.join('\n') : `${urls.size}/${urls.size} OK`, pass: broken.length === 0, severity: 'Medium' });
    });

    test(`INT-${envName} Website internal API & CMS health`, async ({ request }) => {
      const md = await request.get(`${site}/api/market-data/latest`);
      let shape = ''; try { shape = Object.keys(await md.json()).join(','); } catch { shape = 'non-JSON'; }
      check({ tc: `INT-${envName}-MKT`, module: 'Integration – Website API', pmItem: '3', env: envName, scenario: 'GET /api/market-data/latest (ticker)', expected: '200 JSON', actual: `${md.status()} keys=[${shape}]`, pass: md.status() === 200 && shape !== 'non-JSON', severity: 'Medium' });
      const h = (await request.get(`${cms}/_health`)).status();
      check({ tc: `INT-${envName}-HEALTH`, module: 'Integration – CMS', pmItem: '3/5', env: envName, scenario: 'Strapi /_health', expected: '204', actual: h, pass: h === 204, severity: 'Critical' });
    });
  });
}

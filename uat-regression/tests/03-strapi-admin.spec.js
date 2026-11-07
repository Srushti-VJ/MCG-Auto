// PM item 2: Strapi Admin – login, create, edit, publish/unpublish, media upload (+ CMS → website propagation).
// UAT ONLY. All test data prefixed QA-TEST and removed in afterAll (cleanup is logged).
const { test, expect } = require('@playwright/test');
const path = require('path');
const { ENV } = require('../data/routes');
const { check, log } = require('../lib/logger');
const S = require('../lib/strapi');

test.describe.configure({ mode: 'serial' });
test.skip(({ browserName }) => browserName !== 'chromium', 'Admin panel tested on Chromium');

const UID = 'api::contact-office.contact-office';
const STAMP = `QA-TEST-${Date.now()}`;
const SHOTS = path.join(__dirname, '..', '..', 'reports', 'evidence', 'screens', 'strapi');
const rel = p => path.relative(path.join(__dirname, '..', '..', 'reports'), p);
const M = { module: 'Strapi – Admin', pmItem: '2' };
let page;

test.beforeAll(async ({ browser }) => { page = await browser.newPage({ viewport: { width: 1440, height: 900 } }); });

test.afterAll(async ({ request }) => {
  const { token } = await S.adminLogin(request);
  const docs = await S.findByName(request, token, UID, 'QA-TEST');
  for (const d of docs) log({ tc: 'CMS-CLEANUP', module: 'Strapi – Cleanup', scenario: `Delete test entry "${d.name}"`, status: 'INFO', actual: `HTTP ${await S.deleteDoc(request, token, UID, d.documentId)}` });
  const files = await S.listUploads(request, token, 'qa-test');
  for (const f of files) log({ tc: 'CMS-CLEANUP', module: 'Strapi – Cleanup', scenario: `Delete test media "${f.name}"`, status: 'INFO', actual: `HTTP ${await S.deleteUpload(request, token, f.id)}` });
  const left = (await S.findByName(request, token, UID, 'QA-TEST')).length + (await S.listUploads(request, token, 'qa-test')).length;
  check({ ...M, tc: 'CMS-CLEANUP-99', scenario: 'All QA-TEST data removed from UAT CMS', expected: '0 leftovers', actual: `${left} leftovers`, pass: left === 0, severity: 'Low' });
  await page?.close();
});

test('CMS-01 Login rejected with invalid credentials', async () => {
  await page.goto(`${S.CMS}/admin/auth/login`, { waitUntil: 'networkidle' });
  await page.fill('input[name=email]', 'qa.invalid.user@example.com');
  await page.fill('input[name=password]', 'WrongPassword#123');
  await page.click('button[type=submit]');
  const err = page.getByText(/invalid credentials|incorrect|wrong/i).first();
  const shown = await err.waitFor({ state: 'visible', timeout: 10000 }).then(() => true, () => false);
  const shot = path.join(SHOTS, 'CMS-01-invalid-login.png'); await page.screenshot({ path: shot });
  check({ ...M, tc: 'CMS-01', scenario: 'Admin login with invalid credentials', expected: 'Error shown, stays on login page', actual: `error=${shown}, url=${page.url()}`, pass: shown && page.url().includes('/auth/login'), severity: 'High', evidence: rel(shot) });
});

test('CMS-02 Login succeeds with valid credentials', async () => {
  const { email, password } = S.creds();
  await page.goto(`${S.CMS}/admin/auth/login`, { waitUntil: 'networkidle' });
  await page.fill('input[name=email]', email);
  await page.fill('input[name=password]', password);
  const t0 = Date.now();
  await page.click('button[type=submit]');
  const ok = await page.waitForURL(u => !u.pathname.includes('/auth/'), { timeout: 30000 }).then(() => true).catch(() => false);
  await page.waitForLoadState('networkidle');
  const shot = path.join(SHOTS, 'CMS-02-dashboard.png'); await page.screenshot({ path: shot });
  check({ ...M, tc: 'CMS-02', scenario: 'Admin login with valid Super Admin credentials', expected: 'Redirect to dashboard', actual: `${ok ? 'Dashboard loaded' : 'Login failed'} in ${Date.now() - t0} ms`, pass: ok, severity: 'Critical', evidence: rel(shot) });
  expect(ok).toBeTruthy();
});

test('CMS-03 Content Manager lists all content types & entries load', async () => {
  await page.goto(`${S.CMS}/admin/content-manager`, { waitUntil: 'networkidle' });
  await page.waitForTimeout(2000);
  const errors = await page.getByText(/an error occurred|something went wrong/i).count();
  const shot = path.join(SHOTS, 'CMS-03-content-manager.png'); await page.screenshot({ path: shot });
  check({ ...M, tc: 'CMS-03', scenario: 'Content Manager loads without errors', expected: 'List view rendered, no error banners', actual: `error banners=${errors}`, pass: errors === 0, severity: 'High', evidence: rel(shot) });
});

test('CMS-04 Create + Publish entry via UI and verify via public API', async ({ request }) => {
  await page.goto(`${S.CMS}/admin/content-manager/collection-types/${UID}/create`, { waitUntil: 'networkidle' });
  await page.fill('input[name=name]', `${STAMP} Office`);
  await page.fill('textarea[name=address]', 'QA Automation Test Address, Rajkot – please ignore');
  await page.fill('input[name=phone]', '+91 90000 00001');
  await page.fill('input[name=email]', 'qa.automation@example.com');
  await page.fill('input[name=order]', '99');
  await page.getByRole('button', { name: /^save$/i }).click();
  const saved = await page.waitForURL(u => !u.pathname.endsWith('/create'), { timeout: 20000 }).then(() => true, () => false);
  const shotSave = path.join(SHOTS, 'CMS-04a-saved-draft.png'); await page.screenshot({ path: shotSave });
  check({ ...M, tc: 'CMS-04a', scenario: 'Create entry (Contact Office) and save as draft', expected: 'Entry saved (redirect to document id)', actual: saved ? `Saved – redirected to ${page.url().split('/').pop()}` : 'No redirect after Save', pass: saved, severity: 'Critical', evidence: rel(shotSave) });

  // Draft must NOT be publicly visible
  const draftPublic = await (await request.get(`${S.CMS}/api/contact-offices?filters[name][$contains]=${STAMP}`)).json();
  check({ ...M, tc: 'CMS-04b', scenario: 'Draft entry not exposed on public API', expected: '0 results', actual: `${draftPublic.data?.length} results`, pass: draftPublic.data?.length === 0, severity: 'High' });

  await page.getByRole('button', { name: /^publish$/i }).click();
  const published = await page.getByText(/published/i).first().waitFor({ state: 'visible', timeout: 15000 }).then(() => true, () => false);
  const shotPub = path.join(SHOTS, 'CMS-04c-published.png'); await page.screenshot({ path: shotPub });
  await page.waitForTimeout(1500);
  const pub = await (await request.get(`${S.CMS}/api/contact-offices?filters[name][$contains]=${STAMP}`)).json();
  check({ ...M, tc: 'CMS-04c', scenario: 'Publish entry → available on public REST API', expected: '1 published result', actual: `toast=${published}; API results=${pub.data?.length}`, pass: pub.data?.length === 1, severity: 'Critical', evidence: rel(shotPub) });
});

test('CMS-05 Published content propagates to UAT website', async ({ browser }) => {
  const p = await browser.newPage();
  const t0 = Date.now(); let found = false;
  while (Date.now() - t0 < 120000) {
    await p.goto(`${ENV.UAT}/contact?qa=${Date.now()}`, { waitUntil: 'networkidle' });
    if (await p.getByText(STAMP).count()) { found = true; break; }
    await p.waitForTimeout(10000);
  }
  const shot = path.join(SHOTS, 'CMS-05-frontend-propagation.png'); await p.screenshot({ path: shot, fullPage: true });
  check({ module: 'Integration – CMS → Website', pmItem: '2/3', tc: 'CMS-05', scenario: 'New published Contact Office appears on /contact', expected: 'Visible within 120 s', actual: found ? `Visible after ${Math.round((Date.now() - t0) / 1000)} s` : 'Not visible after 120 s (cache/revalidation?)', pass: found, severity: 'High', evidence: rel(shot) });
  await p.close();
});

test('CMS-06 Edit published entry and re-publish', async ({ request }) => {
  await page.reload({ waitUntil: 'networkidle' });
  await page.fill('input[name=phone]', '+91 90000 00002');
  await page.getByRole('button', { name: /^save$/i }).click();
  await page.waitForTimeout(1500);
  await page.getByRole('button', { name: /^publish$/i }).click();
  await page.waitForTimeout(2500);
  const shot = path.join(SHOTS, 'CMS-06-edited.png'); await page.screenshot({ path: shot });
  const r = await (await request.get(`${S.CMS}/api/contact-offices?filters[name][$contains]=${STAMP}`)).json();
  const phone = r.data?.[0]?.phone;
  check({ ...M, tc: 'CMS-06', scenario: 'Edit field (phone) → Save → Publish', expected: 'Public API returns updated phone +91 90000 00002', actual: phone, pass: phone === '+91 90000 00002', severity: 'Critical', evidence: rel(shot) });
});

test('CMS-07 Unpublish entry removes it from public API', async ({ request }) => {
  let via = 'UI';
  try {
    await page.getByRole('button', { name: /more document actions/i }).click();
    await page.getByRole('menuitem', { name: /unpublish/i }).click();
    const confirm = page.getByRole('dialog').getByRole('button', { name: /unpublish|confirm|yes/i });
    if (await confirm.waitFor({ state: 'visible', timeout: 3000 }).then(() => true, () => false)) await confirm.click();
  } catch (e) { via = `UI failed (${e.message.slice(0, 60)})`; }
  await page.waitForTimeout(2500);
  const shot = path.join(SHOTS, 'CMS-07-unpublished.png'); await page.screenshot({ path: shot });
  const r = await (await request.get(`${S.CMS}/api/contact-offices?filters[name][$contains]=${STAMP}`)).json();
  check({ ...M, tc: 'CMS-07', scenario: 'Unpublish entry via document actions', expected: '0 public results', actual: `${via}; API results=${r.data?.length}`, pass: r.data?.length === 0, severity: 'High', evidence: rel(shot) });
});

for (const [n, file, kind] of [['08', 'qa-test-image.png', 'image'], ['09', 'qa-test-document.pdf', 'PDF']]) {
  test(`CMS-${n} Media Library upload (${kind})`, async ({ request }) => {
    await page.goto(`${S.CMS}/admin/plugins/upload`, { waitUntil: 'networkidle' });
    await page.getByRole('button', { name: /add new assets/i }).first().click();
    await page.locator('input[type=file]').first().setInputFiles(path.join(__dirname, '..', 'fixtures', file));
    await page.getByRole('button', { name: /upload .*asset/i }).click();
    await page.waitForTimeout(4000);
    const shot = path.join(SHOTS, `CMS-${n}-upload-${kind}.png`); await page.screenshot({ path: shot });
    const { token } = await S.adminLogin(request);
    const files = (await S.listUploads(request, token, file.split('.')[0])).filter(f => f.name.startsWith(file.split('.')[0]));
    const url = files[0]?.url ? (files[0].url.startsWith('http') ? files[0].url : `${S.CMS}${files[0].url}`) : null;
    const served = url ? (await request.get(url)).status() : 'n/a';
    check({ ...M, tc: `CMS-${n}`, scenario: `Upload ${kind} to Media Library and fetch public URL`, expected: 'Asset stored, URL returns 200', actual: `stored=${files.length}; url=${url}; GET=${served}`, pass: files.length > 0 && served === 200, severity: 'High', evidence: rel(shot) });
  });
}

test('CMS-10 Logout ends session (token revoked)', async ({ request }) => {
  const { token } = await S.adminLogin(request);
  const before = (await request.get(`${S.CMS}/admin/users/me`, { headers: S.auth(token) })).status();
  const lo = (await request.post(`${S.CMS}/admin/logout`, { headers: S.auth(token) })).status();
  const after = (await request.get(`${S.CMS}/admin/users/me`, { headers: S.auth(token) })).status();
  check({ module: 'Security – Auth', pmItem: '2/4', tc: 'CMS-10', scenario: 'Admin token rejected after logout', expected: 'me=200 before, 401 after', actual: `before=${before}, logout=${lo}, after=${after}`, pass: before === 200 && after === 401, severity: 'High', observation: after === 200 ? 'Access JWT stays valid until expiry (~30 min) after logout' : '' });
  // UI logout
  await page.goto(`${S.CMS}/admin`, { waitUntil: 'networkidle' });
  await page.getByRole('button', { name: /^PS|prashant/i }).first().click({ timeout: 10000 }).catch(() => {});
  await page.getByRole('menuitem', { name: /log ?out/i }).or(page.getByText(/^log ?out$/i)).first().click({ timeout: 10000 }).catch(() => {});
  const back = await page.waitForURL(/auth\/login/, { timeout: 15000 }).then(() => true).catch(() => false);
  const shot = path.join(SHOTS, 'CMS-10-logout.png'); await page.screenshot({ path: shot });
  check({ ...M, tc: 'CMS-10b', scenario: 'UI logout returns to login page', expected: 'Redirect to /admin/auth/login', actual: page.url(), pass: back, severity: 'Medium', evidence: rel(shot) });
});

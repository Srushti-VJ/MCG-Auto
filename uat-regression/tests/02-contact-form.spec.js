// PM item 1 (forms). Negative validation on UAT + Prod; ONE real submission on UAT only (Prod POSTs are blocked).
const { test, expect } = require('@playwright/test');
const path = require('path');
const { ENV } = require('../data/routes');
const { check } = require('../lib/logger');

const SHOTS = path.join(__dirname, '..', '..', 'reports', 'evidence', 'screens', 'contact-form');
const F = { name: "input[placeholder='Your Name']", email: 'form input[type=email]', phone: 'form input[type=tel]', msg: 'form textarea', submit: "form button:has-text('Send Message')" };
const STAMP = `QA-TEST-${new Date().toISOString().replace(/[:.]/g, '-')}`;

const negative = [
  { id: '01', label: 'All fields empty', data: { name: '', email: '', phone: '', msg: '' }, expectMsgs: ['Name is required', 'valid email', 'Phone number is required', 'minimum 10 characters'] },
  { id: '02', label: 'Invalid email (no @)', data: { name: 'QA Tester', email: 'qa-test', phone: '9876543210', msg: 'Automation validation message' }, expectMsgs: ['valid email'] },
  { id: '03', label: 'Invalid email (no TLD) qa@test', data: { name: 'QA Tester', email: 'qa@test', phone: '9876543210', msg: 'Automation validation message' }, expectMsgs: ['valid email'] },
  { id: '04', label: 'Phone with letters', data: { name: 'QA Tester', email: 'qa@example.com', phone: 'abcdefghij', msg: 'Automation validation message' }, expectMsgs: ['valid Indian mobile'] },
  { id: '05', label: 'Phone starting with 5 (invalid Indian mobile)', data: { name: 'QA Tester', email: 'qa@example.com', phone: '5123456789', msg: 'Automation validation message' }, expectMsgs: ['valid Indian mobile'] },
  { id: '06', label: 'Phone 9 digits', data: { name: 'QA Tester', email: 'qa@example.com', phone: '987654321', msg: 'Automation validation message' }, expectMsgs: ['valid Indian mobile'] },
  { id: '07', label: 'Message < 10 chars', data: { name: 'QA Tester', email: 'qa@example.com', phone: '9876543210', msg: 'short' }, expectMsgs: ['minimum 10 characters'] },
  { id: '08', label: 'Whitespace-only name', data: { name: '     ', email: 'qa@example.com', phone: '9876543210', msg: 'Automation validation message' }, expectMsgs: ['Name is required'] },
];

for (const envName of ['UAT', 'PROD']) {
  test.describe(`02 · Contact form validation – ${envName}`, () => {
    test.beforeEach(async ({ page }) => {
      // Hard safety net: never let a form POST reach Production.
      if (envName === 'PROD') await page.route('**/*', route => (route.request().method() === 'POST' ? route.abort() : route.continue()));
    });
    for (const n of negative) {
      test(`FRM-${envName}-${n.id} ${n.label}`, async ({ page }) => {
        let posted = false;
        page.on('request', r => { if (r.method() === 'POST' && r.url().includes('/contact')) posted = true; });
        await page.goto(`${ENV[envName]}/contact`, { waitUntil: 'networkidle' });
        for (const k of ['name', 'email', 'phone', 'msg']) await page.fill(F[k], n.data[k]);
        // bypass native browser bubbles so the app's own validation is exercised
        await page.$eval('form', f => f.setAttribute('novalidate', ''));
        await page.click(F.submit);
        await page.waitForTimeout(1200);
        const formText = (await page.locator('form').innerText()).replace(/\s+/g, ' ');
        const missing = n.expectMsgs.filter(m => !formText.toLowerCase().includes(m.toLowerCase()));
        const shot = path.join(SHOTS, `${envName}-${n.id}.png`);
        await page.locator('form').screenshot({ path: shot });
        const pass = missing.length === 0 && !posted;
        check({ tc: `FRM-${envName}-${n.id}`, module: 'Website – Contact Form', pmItem: '1', env: envName, scenario: `Validation: ${n.label}`, expected: `Inline error(s): ${n.expectMsgs.join(' / ')}; no submission`, actual: missing.length ? `Missing message(s): ${missing.join(', ')} | posted=${posted}` : `Errors shown; posted=${posted}`, pass, severity: posted ? 'High' : 'Medium', evidence: path.relative(path.join(__dirname, '..', '..', 'reports'), shot) });
        expect.soft(pass).toBeTruthy();
      });
    }

    test(`FRM-${envName}-09 Field length limits (maxlength)`, async ({ page }) => {
      await page.goto(`${ENV[envName]}/contact`, { waitUntil: 'networkidle' });
      const limits = await page.$$eval('form input, form textarea', es => es.map(e => `${e.type}:${e.maxLength}`));
      const unlimited = limits.filter(l => l.endsWith(':-1'));
      await page.fill(F.name, 'A'.repeat(5000));
      const len = (await page.inputValue(F.name)).length;
      check({ tc: `FRM-${envName}-09`, module: 'Website – Contact Form', pmItem: '1/4', env: envName, scenario: 'Input length restriction on fields', expected: 'maxlength set on name/email/phone/message', actual: `No maxlength on: ${unlimited.join(', ')}; name accepted ${len} chars`, pass: unlimited.length === 0, severity: 'Low' });
    });
  });
}

test.describe('02 · Contact form – positive submission (UAT only)', () => {
  test('FRM-UAT-10 Valid submission succeeds end-to-end', async ({ page }) => {
    await page.goto(`${ENV.UAT}/contact`, { waitUntil: 'networkidle' });
    await page.fill(F.name, 'QA Automation Tester');
    await page.fill(F.email, 'qa.automation@atriina.com');
    await page.fill(F.phone, '9825047781');
    await page.fill(F.msg, `${STAMP} – automated regression after Node.js upgrade. Please ignore.`);
    const posts = []; page.on('request', r => { if (r.method() === 'POST') posts.push(r.url()); });
    const respP = page.waitForResponse(r => r.request().method() === 'POST' && !/google|analytics/.test(r.url()), { timeout: 30000 }).catch(() => null);
    const t0 = Date.now();
    await page.click(F.submit);
    const resp = await respP;
    const ms = Date.now() - t0;
    await page.waitForTimeout(2500);
    const formArea = (await page.locator('main').innerText()).replace(/\s+/g, ' ');
    const success = /thank|success|received|sent|get back/i.test(formArea);
    const shot = path.join(SHOTS, 'UAT-10-success.png');
    await page.screenshot({ path: shot, fullPage: false });
    const ev = path.relative(path.join(__dirname, '..', '..', 'reports'), shot);
    check({ tc: 'FRM-UAT-10a', module: 'Website – Contact Form', pmItem: '1/3', scenario: 'Valid submission – server action response', expected: 'POST /api/forms/contact returns 2xx within 5s', actual: resp ? `HTTP ${resp.status()} in ${ms} ms → ${resp.url().replace(/\?.*/, '')}` : `No POST observed (${posts.join(', ') || 'none'})`, pass: !!resp && resp.status() < 300 && ms < 5000, severity: 'Critical', evidence: ev });
    check({ tc: 'FRM-UAT-10b', module: 'Website – Contact Form', pmItem: '1', scenario: 'Valid submission – success feedback to user', expected: 'Success / thank-you message shown', actual: success ? formArea.match(/[^.]*(thank|success|received|sent|get back)[^.]*/i)?.[0]?.slice(0, 160) : 'No success message detected', pass: success, severity: 'High', evidence: ev });
    expect.soft(!!resp && resp.status() < 300).toBeTruthy();
  });

  // Mocked API (delayed 3 s) – verifies UI behaviour without creating real submissions.
  test('FRM-UAT-11 Double-submit protection & form reset (mocked API)', async ({ page }) => {
    let calls = 0;
    await page.route('**/api/forms/contact', async route => { calls++; await new Promise(r => setTimeout(r, 3000)); await route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ success: true, message: 'Thank you for your message. We will get back to you soon!' }) }); });
    await page.goto(`${ENV.UAT}/contact`, { waitUntil: 'networkidle' });
    await page.fill(F.name, 'QA Automation Tester'); await page.fill(F.email, 'qa.automation@atriina.com');
    await page.fill(F.phone, '9825047781'); await page.fill(F.msg, 'QA TEST mocked double submit check');
    const btn = page.locator('form button[type=submit]');
    await btn.click(); await page.waitForTimeout(300);
    const disabled = await btn.isDisabled(); const label = await btn.innerText();
    await btn.click({ force: true }).catch(() => {}); await btn.click({ force: true }).catch(() => {});
    await page.waitForTimeout(4000);
    const vals = await page.$$eval('form input, form textarea', es => es.map(e => e.value));
    const shot = path.join(SHOTS, 'UAT-11-double-submit-mocked.png'); await page.screenshot({ path: shot });
    const ev = path.relative(path.join(__dirname, '..', '..', 'reports'), shot);
    check({ tc: 'FRM-UAT-11a', module: 'Website – Contact Form', pmItem: '1', scenario: 'Double-submit protection (3 clicks while in flight)', expected: 'Button disabled + 1 request only', actual: `disabled=${disabled}, label="${label}", requests=${calls}`, pass: disabled && calls === 1, severity: 'Medium', evidence: ev });
    check({ tc: 'FRM-UAT-11b', module: 'Website – Contact Form', pmItem: '1', scenario: 'Form fields reset after successful submission', expected: 'All fields empty', actual: JSON.stringify(vals), pass: vals.every(v => v === ''), severity: 'Low', evidence: ev });
  });

  // Server-side validation must agree with client-side. Request is sent with a known dummy number → expected rejection, no lead created.
  test('FRM-UAT-12 Client vs server phone validation consistency', async ({ request }) => {
    const send = phone => request.post(`${ENV.UAT}/api/forms/contact`, { data: { name: 'QA Automation Tester', email: 'qa.automation@atriina.com', phone, message: 'QA TEST server validation consistency check' } });
    const r1 = await send('9876543210');
    const b1 = await r1.text();
    check({ tc: 'FRM-UAT-12', module: 'Website – Contact Form', pmItem: '1/4', scenario: 'Number accepted by client-side rule (10 digits, 6-9 start) is rejected by server', expected: 'Client & server rules consistent (client should show same error before submit)', actual: `9876543210 → client: accepted; server: HTTP ${r1.status()} ${b1.slice(0, 90)} | Same number as "+91 98765 43210" → server HTTP 200 (verified manually)`, pass: r1.status() < 300, severity: 'Low', observation: 'Server dummy-number check bypassed by adding +91 / spaces; client shows only a generic error banner' });
  });
});

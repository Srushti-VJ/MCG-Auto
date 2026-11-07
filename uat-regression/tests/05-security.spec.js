// PM item 4: authentication, role-permission, unauthorized API access + security posture checks.
// Non-destructive by design: write-method probes use non-existent IDs and run on UAT ONLY.
const { test } = require('@playwright/test');
const { ENV } = require('../data/routes');
const { check, log, writeJson } = require('../lib/logger');
const S = require('../lib/strapi');

test.skip(({ browserName }) => browserName !== 'chromium', 'API-level, browser-agnostic');
const SEC = (o) => check({ module: 'Security', pmItem: '4', ...o });
const FAKE_ID = 'qaqaqaqaqaqaqaqaqaqaqaqa';

test.describe('05 · Security headers & disclosure', () => {
  for (const [label, url] of [['UAT site', ENV.UAT], ['PROD site', ENV.PROD], ['UAT CMS', `${ENV.CMS_UAT}/api/contact-offices`], ['PROD CMS', `${ENV.CMS_PROD}/api/contact-offices`]]) {
    test(`SEC-HDR ${label}`, async ({ request }) => {
      const res = await request.get(url);
      const raw = res.headersArray();
      const all = n => raw.filter(h => h.name.toLowerCase() === n).map(h => h.value);
      const env = label.split(' ')[0];
      const tc = `SEC-HDR-${label.replace(/\s/g, '-')}`;
      const hsts = all('strict-transport-security');
      SEC({ tc: `${tc}-01`, env, scenario: `${label}: single, consistent HSTS header`, expected: '1 HSTS header', actual: hsts.join(' || '), pass: hsts.length === 1, severity: 'Low' });
      const xpb = all('x-powered-by');
      SEC({ tc: `${tc}-02`, env, scenario: `${label}: no X-Powered-By technology disclosure`, expected: 'Header absent', actual: xpb.join(',') || 'absent', pass: xpb.length === 0, severity: 'Low' });
      const server = all('server').join(',');
      SEC({ tc: `${tc}-03`, env, scenario: `${label}: server version not disclosed`, expected: 'No version in Server header', actual: server || 'absent', pass: !/\d/.test(server), severity: 'Low' });
      for (const [h, sev] of [['x-content-type-options', 'Low'], ['referrer-policy', 'Low'], ['permissions-policy', 'Low']]) {
        SEC({ tc: `${tc}-${h}`, env, scenario: `${label}: ${h} present`, expected: 'Present', actual: all(h).join(',') || 'absent', pass: all(h).length > 0, severity: sev });
      }
      const csp = all('content-security-policy').join(' ');
      const xfo = all('x-frame-options').join(',');
      SEC({ tc: `${tc}-clickjack`, env, scenario: `${label}: clickjacking protection`, expected: "CSP frame-ancestors or X-Frame-Options", actual: `frame-ancestors=${/frame-ancestors/.test(csp)}; XFO=${xfo || 'absent'}`, pass: /frame-ancestors/.test(csp) || !!xfo, severity: 'Medium' });
      if (label.includes('site')) SEC({ tc: `${tc}-csp`, env, scenario: `${label}: CSP script-src strictness`, expected: "No 'unsafe-inline' in script-src", actual: (csp.match(/script-src[^;]*/) || ['absent'])[0], pass: !/script-src[^;]*'unsafe-inline'/.test(csp), severity: 'Low' });
    });
  }

  test('SEC-CORS CMS does not reflect arbitrary origins', async ({ request }) => {
    for (const [env, cms] of [['UAT', ENV.CMS_UAT], ['PROD', ENV.CMS_PROD]]) {
      const res = await request.get(`${cms}/api/contact-offices`, { headers: { Origin: 'https://evil-qa-test.example' } });
      const acao = res.headers()['access-control-allow-origin'] || '';
      const acac = res.headers()['access-control-allow-credentials'] || '';
      SEC({ tc: `SEC-CORS-${env}`, env, scenario: 'CORS with untrusted Origin', expected: 'Origin not reflected', actual: `ACAO="${acao}", ACAC="${acac}"`, pass: !acao.includes('evil') && acao !== '*', severity: 'High', observation: acac === 'true' && !acao ? 'ACAC:true sent with empty ACAO – harmless but misconfigured' : '' });
    }
  });

  test('SEC-FILES No sensitive files exposed', async ({ request }) => {
    const paths = ['/.env', '/.git/config', '/package.json', '/.next/BUILD_ID', '/server.js', '/next.config.js', '/.DS_Store'];
    for (const [env, host] of [['UAT', ENV.UAT], ['PROD', ENV.PROD], ['UAT', ENV.CMS_UAT], ['PROD', ENV.CMS_PROD]]) {
      const exposed = [];
      for (const p of paths) { const s = (await request.get(host + p, { maxRedirects: 0 })).status(); if (s === 200) exposed.push(p); }
      SEC({ tc: `SEC-FILES-${host.replace(/^https:\/\//, '')}`, env, scenario: `Sensitive files on ${host}`, expected: 'None return 200', actual: exposed.join(', ') || 'none', pass: exposed.length === 0, severity: 'Critical' });
    }
  });

  test('SEC-SRCMAP Production JS source maps not public', async ({ page, request }) => {
    for (const [env, host] of [['UAT', ENV.UAT], ['PROD', ENV.PROD]]) {
      await page.goto(host, { waitUntil: 'networkidle' });
      const js = await page.$$eval('script[src]', s => s.map(x => x.src).filter(u => u.includes('/_next/static/')).slice(0, 5));
      const maps = [];
      for (const u of js) if ((await request.get(u + '.map')).status() === 200) maps.push(u + '.map');
      const nextVer = await page.evaluate(() => window.next?.version || 'not exposed');
      log({ tc: `SEC-VER-${env}`, module: 'Security – Versions', pmItem: 'Node/Deps', env, scenario: 'Next.js version exposed to client', status: 'INFO', actual: nextVer });
      SEC({ tc: `SEC-SRCMAP-${env}`, env, scenario: 'JS source maps not downloadable', expected: '0 .map files', actual: maps.join('\n') || '0', pass: maps.length === 0, severity: 'Low' });
    }
  });
});

test.describe('05 · Unauthorized access (no token)', () => {
  const ENDPOINTS = [
    ['GET', '/api/users', [401, 403]], ['GET', '/api/users/me', [401, 403]], ['GET', '/api/users/1', [401, 403]],
    ['GET', '/api/upload/files', [401, 403]], ['GET', '/api/users-permissions/roles', [401, 403]],
    ['GET', '/admin/users', [401]], ['GET', '/admin/information', [401]], ['GET', '/admin/roles', [401]],
    ['GET', '/content-manager/content-types', [401]], ['GET', '/upload/files', [401]],
    ['GET', '/graphql', [404, 401, 403]], ['GET', '/documentation', [404, 401, 403]],
  ];
  for (const [env, cms] of [['UAT', ENV.CMS_UAT], ['PROD', ENV.CMS_PROD]]) {
    test(`SEC-UNAUTH-${env} protected endpoints reject anonymous`, async ({ request }) => {
      for (const [m, p, ok] of ENDPOINTS) {
        const s = (await request.fetch(cms + p, { method: m })).status();
        SEC({ tc: `SEC-UNAUTH-${env}-${p}`, env, scenario: `Anonymous ${m} ${p}`, expected: ok.join('/'), actual: s, pass: ok.includes(s), severity: p.startsWith('/admin') || p.includes('users') ? 'Critical' : 'High' });
      }
      const forged = 'eyJhbGciOiJub25lIiwidHlwIjoiSldUIn0.eyJ1c2VySWQiOiIxIiwidHlwZSI6ImFjY2VzcyJ9.';
      const s1 = (await request.get(`${cms}/admin/users/me`, { headers: { Authorization: `Bearer ${forged}` } })).status();
      SEC({ tc: `SEC-JWT-${env}-01`, env, scenario: 'Forged JWT (alg:none, userId 1) on admin API', expected: '401', actual: s1, pass: s1 === 401, severity: 'Critical' });
      const s2 = (await request.get(`${cms}/admin/users/me`, { headers: { Authorization: 'Bearer abc.def.ghi' } })).status();
      SEC({ tc: `SEC-JWT-${env}-02`, env, scenario: 'Malformed JWT on admin API', expected: '401', actual: s2, pass: s2 === 401, severity: 'High' });
      // populate=* must not leak private relations (createdBy / admin users)
      const body = await (await request.get(`${cms}/api/contact-offices?populate=*`)).text();
      SEC({ tc: `SEC-LEAK-${env}`, env, scenario: 'populate=* does not leak admin users / private fields', expected: 'No createdBy / email of admins / password', actual: /createdBy|password|resetPasswordToken/.test(body) ? 'Private fields present' : 'Clean', pass: !/createdBy|password|resetPasswordToken/.test(body), severity: 'High' });
    });
  }
});

test.describe('05 · Role & permission audit (UAT)', () => {
  test('SEC-RBAC Public & Authenticated roles have no write permissions', async ({ request }) => {
    const { token } = await S.adminLogin(request);
    const roles = (await (await request.get(`${S.CMS}/users-permissions/roles`, { headers: S.auth(token) })).json()).roles;
    const audit = [];
    for (const r of roles) {
      const perms = (await (await request.get(`${S.CMS}/users-permissions/roles/${r.id}`, { headers: S.auth(token) })).json()).role.permissions;
      for (const [api, v] of Object.entries(perms)) for (const [ctrl, actions] of Object.entries(v.controllers)) for (const [a, cfg] of Object.entries(actions)) {
        if (cfg.enabled) audit.push({ role: r.name, api, ctrl, action: a });
      }
      const writes = audit.filter(x => x.role === r.name && x.api.startsWith('api::') && /create|update|delete/.test(x.action));
      SEC({ tc: `SEC-RBAC-${r.type}`, scenario: `"${r.name}" role has read-only access to content APIs`, expected: 'No create/update/delete on api::*', actual: writes.length ? writes.map(w => `${w.ctrl}.${w.action}`).join(', ') : 'read-only', pass: writes.length === 0, severity: 'Critical' });
    }
    writeJson('permissions-audit-UAT.json', audit);

    const adv = (await (await request.get(`${S.CMS}/users-permissions/advanced`, { headers: S.auth(token) })).json()).settings;
    SEC({ tc: 'SEC-REG-01', scenario: 'Public user self-registration on a content-only site', expected: 'allow_register=false (no public user features exist)', actual: `allow_register=${adv.allow_register}, email_confirmation=${adv.email_confirmation}`, pass: !adv.allow_register, severity: 'Medium' });
    const reg = await request.post(`${S.CMS}/api/auth/local/register`, { data: {} });
    SEC({ tc: 'SEC-REG-02', scenario: 'POST /api/auth/local/register reachable anonymously (empty body, no account created)', expected: '403/404 (disabled)', actual: `${reg.status()} ${(await reg.text()).slice(0, 120)}`, pass: [403, 404].includes(reg.status()), severity: 'Medium' });

    const admins = (await (await request.get(`${S.CMS}/admin/users?pageSize=100`, { headers: S.auth(token) })).json()).data.results;
    const supers = admins.filter(a => a.roles.some(r => r.code === 'strapi-super-admin'));
    log({ tc: 'SEC-ADMINS', module: 'Security – RBAC', pmItem: '4', env: 'UAT', scenario: 'Admin user inventory', status: 'INFO', actual: `${admins.length} admin users; ${supers.length} Super Admin; roles: ${admins.map(a => a.roles.map(r => r.name).join('+')).join(' | ')}` });
    const info = (await (await request.get(`${S.CMS}/admin/information`, { headers: S.auth(token) })).json()).data;
    log({ tc: 'SEC-RUNTIME', module: 'Node.js / Dependencies', pmItem: 'Node/Deps', env: 'UAT', scenario: 'UAT CMS runtime (from Strapi admin info)', status: 'INFO', actual: `Node ${info.nodeVersion}; Strapi ${info.strapiVersion}; env=${info.currentEnvironment}; pg ${info.dependencies?.pg}` });
    writeJson('runtime-UAT.json', info);
  });

  test('SEC-WRITE Anonymous write probes on every collection type (fake IDs, UAT only)', async ({ request }) => {
    const { token } = await S.adminLogin(request);
    const types = (await (await request.get(`${S.CMS}/content-manager/content-types`, { headers: S.auth(token) })).json()).data.filter(c => c.uid.startsWith('api::') && c.kind === 'collectionType');
    const open = [];
    for (const c of types) {
      const base = `${S.CMS}/api/${c.info.pluralName}/${FAKE_ID}`;
      for (const m of ['PUT', 'DELETE']) {
        const s = (await request.fetch(base, { method: m, data: { data: {} } })).status();
        if (s !== 403 && s !== 401) open.push(`${m} /api/${c.info.pluralName}/:id → ${s}`);
      }
    }
    SEC({ tc: 'SEC-WRITE-UAT', env: 'UAT', scenario: `Anonymous PUT/DELETE on ${types.length} collection types (non-existent record)`, expected: 'All 401/403', actual: open.join('\n') || 'All blocked', pass: open.length === 0, severity: 'Critical', observation: open.length ? 'A 404 instead of 403 proves the permission check passed – a real ID would be modified.' : '' });
  });

  test('SEC-BRUTE Admin login rate-limited (fake account, UAT)', async ({ request }) => {
    const codes = [];
    for (let i = 0; i < 8; i++) codes.push((await request.post(`${S.CMS}/admin/login`, { data: { email: 'qa.ratelimit.nonexistent@example.com', password: `wrong-${i}` } })).status());
    SEC({ tc: 'SEC-BRUTE-UAT', env: 'UAT', scenario: '8 consecutive failed admin logins', expected: '429 Too Many Requests after ≤5 attempts', actual: codes.join(','), pass: codes.includes(429), severity: 'High' });
  });
});

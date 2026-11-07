// Thin Strapi 5 admin-API client used for verification + guaranteed cleanup. Creds come ONLY from env vars.
const { ENV } = require('../data/routes');
const CMS = ENV.CMS_UAT;

function creds() {
  const email = process.env.STRAPI_EMAIL, password = process.env.STRAPI_PASSWORD;
  if (!email || !password) throw new Error('Set STRAPI_EMAIL and STRAPI_PASSWORD env vars');
  return { email, password };
}
// Strapi rate-limits /admin/login (429). Back off and retry so the harness never mistakes throttling for an app failure.
async function adminLogin(request, attempts = 8) {
  for (let i = 0; i < attempts; i++) {
    const res = await request.post(`${CMS}/admin/login`, { data: creds() });
    if (res.status() === 429) { await new Promise(r => setTimeout(r, 45_000)); continue; }
    const body = await res.json();
    return { status: res.status(), token: body?.data?.token, body };
  }
  throw new Error('Admin login still rate-limited (429) after retries');
}
const auth = t => ({ Authorization: `Bearer ${t}` });
const CT = uid => `${CMS}/content-manager/collection-types/${uid}`;

async function findByName(request, token, uid, needle) {
  const res = await request.get(`${CT(uid)}?pageSize=100&filters[$and][0][name][$contains]=${encodeURIComponent(needle)}`, { headers: auth(token) });
  return (await res.json()).results || [];
}
async function deleteDoc(request, token, uid, documentId) {
  return (await request.delete(`${CT(uid)}/${documentId}`, { headers: auth(token) })).status();
}
async function listUploads(request, token, needle) {
  const res = await request.get(`${CMS}/upload/files?pageSize=100&filters[$and][0][name][$contains]=${encodeURIComponent(needle)}`, { headers: auth(token) });
  const b = await res.json();
  return b.results || b || [];
}
async function deleteUpload(request, token, id) {
  return (await request.delete(`${CMS}/upload/files/${id}`, { headers: auth(token) })).status();
}
module.exports = { CMS, creds, adminLogin, auth, findByName, deleteDoc, listUploads, deleteUpload };

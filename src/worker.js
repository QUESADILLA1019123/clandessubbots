// Panel MixyBot — Cloudflare Worker + D1.
// Habla con el host de subbots (Cafirexos) por /api/host/sync, reparte códigos de vinculación
// y sirve el panel web. NO corre bots; solo coordina y muestra.
import { BASE } from './schema.js';

/* ───────────── utilidades ───────────── */
const J = (o, status = 200) => new Response(JSON.stringify(o), { status, headers: { 'content-type': 'application/json', 'access-control-allow-origin': '*' } });
const bad = (m, s = 400) => J({ error: m }, s);
const now = () => Date.now();
const str = (v, n = 200) => (v == null ? '' : String(v)).slice(0, n);
const int = (v) => { const n = parseInt(v, 10); return Number.isFinite(n) ? n : 0; };
const digits = (v) => String(v || '').replace(/\D/g, '');

async function sha(s) {
  const b = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(String(s)));
  return [...new Uint8Array(b)].map((x) => x.toString(16).padStart(2, '0')).join('').slice(0, 16);
}

// D1 helpers
const all = async (env, sql, ...a) => (await env.DB.prepare(sql).bind(...a).all()).results || [];
const one = async (env, sql, ...a) => (await env.DB.prepare(sql).bind(...a).first()) || null;
const run = (env, sql, ...a) => env.DB.prepare(sql).bind(...a).run();

let schemaReady = false;
async function ensureSchema(env) {
  if (schemaReady) return;
  for (const sql of BASE) await env.DB.prepare(sql).run();
  schemaReady = true;
}

const metaGet = async (env, k, d = null) => { const r = await one(env, `SELECT v FROM meta WHERE k=?`, k); return r ? r.v : d; };
const metaSet = (env, k, v) => run(env, `INSERT INTO meta(k,v) VALUES(?,?) ON CONFLICT(k) DO UPDATE SET v=excluded.v`, k, String(v));

/* ───────────── host ↔ panel ───────────── */
// El host manda: { version, capacity, running, mem, bots:[report], acks:[] }
// El panel responde: { next, settings, bots:[{id,name,number,want,pairSeq}], actions:[] }
async function hostSync(req, env) {
  const auth = (req.headers.get('authorization') || '').replace(/^Bearer\s+/i, '').trim();
  if (!env.HOST_KEY || auth !== env.HOST_KEY) return bad('llave de host inválida', 401);
  const b = await req.json().catch(() => ({}));
  const hid = await sha(auth);
  await run(env, `INSERT INTO hosts(id,version,capacity,running,mem,last_seen) VALUES(?,?,?,?,?,?)
    ON CONFLICT(id) DO UPDATE SET version=excluded.version,capacity=excluded.capacity,running=excluded.running,mem=excluded.mem,last_seen=excluded.last_seen`,
    hid, str(b.version, 20), int(b.capacity), int(b.running), str(JSON.stringify(b.mem || {}), 400), now());

  // Guardar lo que reportó cada subbot
  for (const r of Array.isArray(b.bots) ? b.bots : []) {
    const id = int(r.id); if (!id) continue;
    const exists = await one(env, `SELECT id FROM subbots WHERE id=?`, id);
    if (!exists) continue; // el panel solo conoce los que él creó
    const code = r.state === 'pairing' ? str(r.code, 16) : null;
    await run(env, `UPDATE subbots SET state=?, code=?, code_at=?, groups=?, users=?, err=?, connected_at=?, last_report=? WHERE id=?`,
      str(r.state, 20), code, code ? int(r.codeAt) || now() : null,
      Array.isArray(r.groups) ? r.groups.length : int(r.groups),
      int(r.users), str(r.err, 200) || null,
      r.state === 'connected' ? (int(r.connectedAt) || now()) : null,
      now(), id);
    // si el host confirmó que lo borró, lo quitamos
    if (r.state === 'deleted') await run(env, `DELETE FROM subbots WHERE id=?`, id);
  }

  // Lo que el panel quiere de cada subbot
  const rows = await all(env, `SELECT id,name,number,want,pair_seq FROM subbots`);
  const bots = rows.map((x) => ({ id: x.id, name: x.name || '', number: x.number, want: x.want, pairSeq: x.pair_seq }));
  return J({ next: 8000, settings: { light: true }, bots, actions: [] });
}

/* ───────────── público: pedir código ───────────── */
// POST /api/pair { number } → crea/reusa el subbot y pide código nuevo
async function pair(req, env) {
  const b = await req.json().catch(() => ({}));
  const number = digits(b.number);
  if (number.length < 10 || number.length > 15) return bad('Número inválido. Ponlo completo con lada.');
  let sub = await one(env, `SELECT * FROM subbots WHERE number=?`, number);
  if (!sub) {
    // id nuevo: timestamp corto + aleatorio, único
    const id = (now() % 1e9) + Math.floor(Math.random() * 1000);
    await run(env, `INSERT INTO subbots(id,number,name,want,pair_seq,state,created) VALUES(?,?,?,?,?,?,?)`,
      id, number, str(b.name, 40), 'run', 1, 'unlinked', now());
    sub = await one(env, `SELECT * FROM subbots WHERE id=?`, id);
  } else {
    await run(env, `UPDATE subbots SET want='run', pair_seq=pair_seq+1, code=NULL, code_at=NULL WHERE id=?`, sub.id);
  }
  return J({ ok: true, id: sub.id, number, estado: 'pidiendo', msg: 'Pidiendo código… espéralo unos segundos.' });
}

// GET /api/sub?number= o ?id= → estado + código (para hacer poll)
async function subStatus(req, env, url) {
  const number = digits(url.searchParams.get('number'));
  const id = int(url.searchParams.get('id'));
  const sub = id ? await one(env, `SELECT * FROM subbots WHERE id=?`, id)
    : number ? await one(env, `SELECT * FROM subbots WHERE number=?`, number) : null;
  if (!sub) return J({ found: false });
  const fresh = sub.code && (now() - (sub.code_at || 0) < 2 * 60_000);
  return J({
    found: true, id: sub.id, number: sub.number, state: sub.state,
    code: sub.state === 'pairing' && fresh ? sub.code : null,
    connected: sub.state === 'connected', groups: sub.groups, err: sub.err || null,
  });
}

/* ───────────── público: stats ───────────── */
async function stats(env) {
  const r = await one(env, `SELECT
      COUNT(*) total,
      SUM(CASE WHEN state='connected' THEN 1 ELSE 0 END) conectados,
      COALESCE(SUM(CASE WHEN state='connected' THEN groups ELSE 0 END),0) grupos,
      COALESCE(SUM(CASE WHEN state='connected' THEN users ELSE 0 END),0) usuarios
    FROM subbots`);
  const h = await one(env, `SELECT COALESCE(SUM(capacity),0) capacity, MAX(last_seen) seen FROM hosts`);
  const base = int(await metaGet(env, 'usuarios_base', 0)); // por si quieres sumar un piso fijo
  return J({
    usuarios: int(r?.usuarios) + base,
    grupos: int(r?.grupos),
    bots: int(r?.conectados),
    total_subbots: int(r?.total),
    capacidad: int(h?.capacity),
    host_online: h?.seen ? (now() - h.seen < 60_000) : false,
  });
}

/* ───────────── router ───────────── */
export default {
  async fetch(req, env) {
    await ensureSchema(env);
    const url = new URL(req.url);
    const p = url.pathname;
    const M = req.method;
    if (M === 'OPTIONS') return new Response(null, { headers: { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': '*' } });

    try {
      if (p === '/api/host/sync' && M === 'POST') return await hostSync(req, env);
      if (p === '/api/pair' && M === 'POST') return await pair(req, env);
      if (p === '/api/sub' && M === 'GET') return await subStatus(req, env, url);
      if (p === '/api/stats' && M === 'GET') return await stats(env);
      // la web (index.html y demás) la sirve el binding ASSETS
      if (env.ASSETS) return env.ASSETS.fetch(req);
      return new Response('MixyBot panel', { headers: { 'content-type': 'text/plain' } });
    } catch (e) {
      return bad('error: ' + (e && e.message || e), 500);
    }
  },
};

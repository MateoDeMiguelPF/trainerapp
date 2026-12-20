// TrainerApp: sirve la web (carpeta public/) y envía avisos al celular (Web Push).
// POST /api/push con la sesión del usuario. Supabase decide a quién puede avisar
// (un cliente solo al entrenador; el entrenador a sus clientes).

const enc = new TextEncoder();
const b64u = {
  enc: (buf) => btoa(String.fromCharCode(...new Uint8Array(buf))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, ''),
  dec: (s) => Uint8Array.from(atob(String(s).replace(/-/g, '+').replace(/_/g, '/') + '==='.slice((String(s).length + 3) % 4)), (c) => c.charCodeAt(0)),
};
const concat = (...parts) => {
  const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
  let o = 0;
  for (const p of parts) { out.set(p, o); o += p.length; }
  return out;
};
async function hkdf(salt, ikm, info, len) {
  const key = await crypto.subtle.importKey('raw', ikm, 'HKDF', false, ['deriveBits']);
  return new Uint8Array(await crypto.subtle.deriveBits({ name: 'HKDF', hash: 'SHA-256', salt, info }, key, len * 8));
}

// Firma VAPID (RFC 8292)
export async function vapidHeader(endpoint, publicKey, privateD, subject) {
  const pub = b64u.dec(publicKey);
  const jwk = { kty: 'EC', crv: 'P-256', x: b64u.enc(pub.slice(1, 33)), y: b64u.enc(pub.slice(33, 65)), d: privateD, ext: true };
  const key = await crypto.subtle.importKey('jwk', jwk, { name: 'ECDSA', namedCurve: 'P-256' }, false, ['sign']);
  const head = b64u.enc(enc.encode(JSON.stringify({ typ: 'JWT', alg: 'ES256' })));
  const body = b64u.enc(enc.encode(JSON.stringify({ aud: new URL(endpoint).origin, exp: Math.floor(Date.now() / 1000) + 12 * 3600, sub: subject })));
  const sig = await crypto.subtle.sign({ name: 'ECDSA', hash: 'SHA-256' }, key, enc.encode(head + '.' + body));
  return `vapid t=${head}.${body}.${b64u.enc(sig)}, k=${publicKey}`;
}

// Cifrado del mensaje (RFC 8291, aes128gcm)
export async function encryptPayload(p256dh, authSecret, payload) {
  const uaPub = b64u.dec(p256dh);
  const auth = b64u.dec(authSecret);
  const local = await crypto.subtle.generateKey({ name: 'ECDH', namedCurve: 'P-256' }, true, ['deriveBits']);
  const asPub = new Uint8Array(await crypto.subtle.exportKey('raw', local.publicKey));
  const uaKey = await crypto.subtle.importKey('raw', uaPub, { name: 'ECDH', namedCurve: 'P-256' }, false, []);
  const shared = new Uint8Array(await crypto.subtle.deriveBits({ name: 'ECDH', public: uaKey }, local.privateKey, 256));
  const ikm = await hkdf(auth, shared, concat(enc.encode('WebPush: info\0'), uaPub, asPub), 32);
  const salt = crypto.getRandomValues(new Uint8Array(16));
  const cek = await hkdf(salt, ikm, enc.encode('Content-Encoding: aes128gcm\0'), 16);
  const nonce = await hkdf(salt, ikm, enc.encode('Content-Encoding: nonce\0'), 12);
  const key = await crypto.subtle.importKey('raw', cek, 'AES-GCM', false, ['encrypt']);
  const data = concat(enc.encode(payload), new Uint8Array([2]));
  const cipher = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv: nonce }, key, data));
  const header = new Uint8Array(21 + asPub.length);
  header.set(salt, 0);
  new DataView(header.buffer).setUint32(16, 4096);
  header[20] = asPub.length;
  header.set(asPub, 21);
  return concat(header, cipher);
}

export async function sendPush(sub, payload, env) {
  const body = await encryptPayload(sub.p256dh, sub.auth, payload);
  const res = await fetch(sub.endpoint, {
    method: 'POST',
    headers: {
      Authorization: await vapidHeader(sub.endpoint, env.VAPID_PUBLIC, env.VAPID_PRIVATE, env.VAPID_SUBJECT),
      'Content-Encoding': 'aes128gcm',
      'Content-Type': 'application/octet-stream',
      TTL: '86400',
      Urgency: 'high',
    },
    body,
  });
  return res.status;
}

const json = (o, status = 200) => new Response(JSON.stringify(o), { status, headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' } });
const clip = (s, n) => String(s || '').replace(/\s+/g, ' ').trim().slice(0, n);

async function rpc(env, auth, name, args) {
  const r = await fetch(`${env.SUPABASE_URL}/rest/v1/rpc/${name}`, {
    method: 'POST',
    headers: { apikey: env.SUPABASE_KEY, Authorization: auth, 'Content-Type': 'application/json' },
    body: JSON.stringify(args),
  });
  if (!r.ok) throw new Error(`${name}: ${r.status}`);
  return r.status === 204 ? null : r.json();
}

async function handlePush(request, env) {
  if (request.method !== 'POST') return json({ error: 'method' }, 405);
  if (!env.VAPID_PRIVATE) return json({ error: 'Falta la clave VAPID_PRIVATE en Cloudflare' }, 503);
  const auth = request.headers.get('Authorization') || '';
  if (!/^Bearer \S+$/.test(auth)) return json({ error: 'auth' }, 401);
  let msg;
  try { msg = await request.json(); } catch (e) { return json({ error: 'json' }, 400); }
  const to = msg.to === 'all' || msg.to === 'trainer' ? msg.to : Array.isArray(msg.to) ? msg.to.slice(0, 500).map(String) : 'trainer';
  const payload = JSON.stringify({ title: clip(msg.title, 80) || 'TrainerApp', body: clip(msg.body, 240), url: /^\/[^/]/.test(msg.url || '') || msg.url === '/' ? clip(msg.url, 200) : '/', tag: clip(msg.tag, 60) });
  let subs;
  try { subs = await rpc(env, auth, 'push_targets', { p_to: to }); } catch (e) { return json({ error: String(e.message) }, 403); }
  const gone = [];
  const results = await Promise.allSettled((subs || []).map(async (s) => {
    const st = await sendPush(s, payload, env);
    if (st === 404 || st === 410) gone.push(s.endpoint);
    return st;
  }));
  if (gone.length) { try { await rpc(env, auth, 'push_gone', { p_endpoints: gone }); } catch (e) {} }
  return json({ sent: results.filter((r) => r.status === 'fulfilled' && r.value < 300).length, total: results.length });
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    if (url.pathname === '/api/push') return handlePush(request, env);
    return env.ASSETS.fetch(request);
  },
};

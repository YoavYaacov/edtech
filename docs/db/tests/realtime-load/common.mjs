import { createRequire } from 'node:module';
import crypto from 'node:crypto';
import fs from 'node:fs';
import pg from 'pg';
const require = createRequire('/home/user/edtech/package.json');
export const { RealtimeClient } = require('@supabase/realtime-js');
import WS from 'ws';
export const SECRET = (process.env.RT_SECRET ?? fs.readFileSync('/tmp/rt_secret', 'utf8')).trim();
const b64 = (o) => Buffer.from(JSON.stringify(o)).toString('base64url');
export function jwt(sub, role = 'authenticated') {
  const h = b64({ alg: 'HS256', typ: 'JWT' });
  const p = b64({ sub, role, aud: 'authenticated', exp: Math.floor(Date.now() / 1000) + 3600, iat: Math.floor(Date.now() / 1000) });
  const s = crypto.createHmac('sha256', SECRET).update(`${h}.${p}`).digest('base64url');
  return `${h}.${p}.${s}`;
}
export const anonKey = () => jwt(undefined, 'anon');
export function client(sub) {
  const c = new RealtimeClient('ws://realtime-dev.localhost:4000/socket', { params: { apikey: anonKey() }, transport: WS, heartbeatIntervalMs: 15000 });
  if (sub) c.setAuth(jwt(sub));
  return c;
}
export const db = () => new pg.Client({ host: '127.0.0.1', port: 54322, user: 'supabase_admin', password: 'postgres', database: 'postgres' });
// run SQL as an authenticated user (like a PostgREST RPC call)
export async function asUser(cl, sub, sql, params = []) {
  await cl.query('begin');
  try {
    await cl.query("select set_config('request.jwt.claims', $1, true), set_config('request.jwt.claim.sub', $2, true)", [JSON.stringify({ sub, role: 'authenticated' }), sub]);
    await cl.query('set local role authenticated');
    const r = await cl.query(sql, params);
    await cl.query('commit');
    return r.rows[0] ? Object.values(r.rows[0])[0] : null;
  } catch (e) { await cl.query('rollback'); throw e; }
}
export const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

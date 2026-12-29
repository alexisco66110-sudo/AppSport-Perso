// Relais Garmin : la clé reste sur Vercel, l'app n'envoie que son code d'accès.
// Variables à créer dans Vercel : GARMIN_PERSONAL_API_KEY et APP_CODE.
import { createHash, timingSafeEqual } from 'node:crypto';

const BASE = 'https://personal.connectapi.garmin.com';
const TOKEN = '/personalapitoken-service/personal-api/personal-api-key/token';
const LIST = '/activitylist-service/activities/search/activities';
const PAGE = 100;
const MAX_PAGES = 5;

let token = null; // { value, until } : réutilisé tant que l'instance reste chaude

const reply = (status, body) => Response.json(body, { status, headers: { 'Cache-Control': 'no-store' } });
const same = (a, b) => timingSafeEqual(createHash('sha256').update(a).digest(), createHash('sha256').update(b).digest());

async function getToken(key, fresh = false) {
  if (!fresh && token && token.until > Date.now()) return token.value;
  const r = await fetch(BASE + TOKEN, { method: 'POST', headers: { Accept: '*/*', Authorization: `ApiKey ${key}` }, signal: AbortSignal.timeout(20000) });
  if (!r.ok) throw Object.assign(new Error('token'), { status: r.status });
  const value = (await r.text()).trim();
  let exp = 0;
  try { exp = JSON.parse(Buffer.from(value.split('.')[1], 'base64url')).exp * 1000; } catch { /* durée inconnue */ }
  token = { value, until: exp ? exp - 36e5 : 0 };
  return value;
}

async function listPage(key, start, since) {
  const url = `${BASE}${LIST}?${new URLSearchParams({ start, limit: PAGE, startDate: since })}`;
  const call = async (t) => fetch(url, { headers: { Accept: 'application/json', Authorization: `Bearer ${t}` }, signal: AbortSignal.timeout(20000) });
  let r = await call(await getToken(key));
  if (r.status === 401) r = await call(await getToken(key, true));
  if (!r.ok) throw Object.assign(new Error('list'), { status: r.status });
  const data = r.status === 204 ? [] : await r.json();
  if (!Array.isArray(data)) throw Object.assign(new Error('format'), { status: 502 });
  return data;
}

const pos = (v) => (typeof v === 'number' && Number.isFinite(v) && v > 0 ? v : null);
// On ne renvoie que ce que l'app affiche : ni position GPS, ni profil.
export const slim = (a) => ({
  id: String(a.activityId ?? ''),
  name: typeof a.activityName === 'string' ? a.activityName.slice(0, 80) : '',
  type: a.activityType?.typeKey || '',
  start: a.startTimeLocal || '',
  seconds: pos(a.duration),
  meters: pos(a.distance),
  kcal: pos(a.calories),
  hr: pos(a.averageHR),
});

export async function GET(request) {
  const key = process.env.GARMIN_PERSONAL_API_KEY?.trim();
  const code = process.env.APP_CODE?.trim();
  if (!key || !code || code.length < 12) return reply(503, { error: 'setup' });
  if (!same(request.headers.get('x-app-code') || '', code)) return reply(401, { error: 'code' });
  const since = new URL(request.url).searchParams.get('since') || '';
  if (!/^\d{4}-\d{2}-\d{2}$/.test(since)) return reply(400, { error: 'since' });
  try {
    const all = [];
    for (let i = 0; i < MAX_PAGES; i++) {
      const page = await listPage(key, i * PAGE, since);
      all.push(...page);
      if (page.length < PAGE) break;
    }
    return reply(200, { activities: all.map(slim).filter((a) => a.id && a.start && a.seconds) });
  } catch (err) {
    console.error('garmin', err.message, err.status || '');
    if (err.status === 401 || err.status === 403) return reply(502, { error: 'key' });
    if (err.status === 429) return reply(429, { error: 'busy' });
    return reply(502, { error: 'garmin' });
  }
}

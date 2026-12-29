import test from 'node:test';
import assert from 'node:assert/strict';
import { GET } from '../api/garmin.js';
import { merge, sportFor, toWorkout } from '../js/garmin.js';

const jwt = `h.${Buffer.from(JSON.stringify({ exp: Date.now() / 1000 + 86400 })).toString('base64url')}.s`;
const act = { activityId: 7, activityName: 'Muscu', activityType: { typeKey: 'strength_training' }, startTimeLocal: '2026-12-29 18:45:00', duration: 3661.2, distance: 0, calories: 402.4, averageHR: 121, startLatitude: 42.5, ownerFullName: 'X' };
const req = (code, q = 'since=2026-01-01') => new Request(`https://x.test/api/garmin?${q}`, { headers: code ? { 'x-app-code': code } : {} });
let calls = [];
let list = () => Response.json([act]);
globalThis.fetch = async (url, o = {}) => { calls.push([url, o]); return url.endsWith('/token') ? new Response(jwt) : list(url, o); };
const errors = console.error; console.error = () => {};
test.after(() => { console.error = errors; });

test('refuse sans réglages, sans code, avec un mauvais code', async () => {
  assert.equal((await GET(req('x'))).status, 503);
  process.env.GARMIN_PERSONAL_API_KEY = 'secret-key'; process.env.APP_CODE = 'court';
  assert.equal((await GET(req('court'))).status, 503);
  process.env.APP_CODE = 'un-code-assez-long';
  assert.equal((await GET(req())).status, 401);
  assert.equal((await GET(req('mauvais'))).status, 401);
  assert.equal((await GET(req('un-code-assez-long', 'since=a'))).status, 400);
  assert.equal(calls.length, 0);
});
test('renvoie des séances sans position ni nom, et ne divulgue pas la clé', async () => {
  const r = await GET(req('un-code-assez-long')); const text = await r.text();
  assert.equal(r.status, 200); assert.equal(r.headers.get('cache-control'), 'no-store');
  assert.ok(!/42\.5|ownerFullName|secret-key|h\./.test(text));
  assert.equal(calls[0][1].headers.Authorization, 'ApiKey secret-key');
  assert.equal(calls[1][1].headers.Authorization, `Bearer ${jwt}`);
});
test('redemande un jeton après un 401, et signale une clé refusée', async () => {
  let n = 0; list = () => (n++ ? Response.json([]) : new Response('', { status: 401 }));
  assert.equal((await GET(req('un-code-assez-long'))).status, 200);
  list = () => new Response('', { status: 403 });
  assert.deepEqual(await (await GET(req('un-code-assez-long'))).json(), { error: 'key' });
});
test('sports, conversion et fusion', () => {
  assert.deepEqual(['soccer', 'trail_running', 'indoor_cycling', 'lap_swimming', 'boxing', 'golf'].map(sportFor), ['football', 'course', 'velo', 'natation', 'kickboxing', 'autre']);
  const g = toWorkout({ id: '7', type: 'strength_training', start: act.startTimeLocal, seconds: 3661, meters: null, kcal: 402.4, hr: 121 });
  assert.deepEqual([g.type, g.duration, g.burn, g.date], ['muscu', 61, 402, '2026-12-29']);
  const mine = { id: 'a', date: '2026-12-29', type: 'muscu', duration: 45, exercises: [1], note: 'ok' };
  const [m] = merge([g], [mine]);
  assert.deepEqual([m.id, m.duration, m.burn, m.note, m.exercises.length], ['a', 61, 402, 'ok', 1]);
  assert.equal(merge([g], [m]).length, 0); assert.equal(merge([g], [], ['7']).length, 0); assert.equal(merge([g, g], []).length, 1);
});

// Synchronisation Garmin : lit /api/garmin, puis ajoute ou complète les séances.
import { addDays, dayKey } from './data.js';

const KEY = 'followsports-garmin'; // code d'accès et dernière synchro : reste sur ce téléphone, jamais exporté
const load = () => { try { return JSON.parse(localStorage.getItem(KEY)) || {}; } catch { return {}; } };
const save = (patch) => { try { localStorage.setItem(KEY, JSON.stringify({ ...load(), ...patch })); } catch { /* stockage indisponible */ } };
export const garminInfo = load;
export const setCode = (code) => save({ code, last: null });
export const skipActivity = (id, skip) => {
  const set = new Set(load().skip || []);
  if (skip) set.add(id); else set.delete(id);
  save({ skip: [...set] });
};

const RULES = [
  [/strength|weight_?lift/, 'muscu'], [/soccer|football/, 'football'], [/box|martial|mma|muay/, 'kickboxing'],
  [/hiit/, 'hiit'], [/yoga|pilates/, 'yoga'], [/swim/, 'natation'], [/walk|hik/, 'marche'],
  [/run/, 'course'], [/cycl|bik|ride/, 'velo'],
];
export const sportFor = (key) => RULES.find(([re]) => re.test(key))?.[1] || 'autre';

export function toWorkout(a, hasSport = () => true) {
  const date = String(a.start).slice(0, 10);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || !(a.seconds > 0)) return null;
  const type = sportFor(a.type);
  const at = Date.parse(String(a.start).slice(0, 19).replace(' ', 'T'));
  return {
    id: `garmin-${a.id}`, garminId: String(a.id), date, type: hasSport(type) ? type : 'autre', intensity: 'mid',
    duration: Math.min(Math.max(Math.round(a.seconds / 60), 1), 1440),
    distance: a.meters >= 100 ? Math.round(a.meters / 10) / 100 : null, load: null,
    burn: a.kcal ? Math.round(a.kcal) : null, hr: a.hr ? Math.round(a.hr) : null,
    title: type === 'autre' ? String(a.name || '').trim().slice(0, 40) : '', createdAt: at || Date.now(),
  };
}

// Une séance déjà saisie à la main le même jour, dans le même sport, est complétée au lieu d'être doublée.
export function merge(incoming, workouts, skip = []) {
  const known = new Set(workouts.map((w) => w.garminId).filter(Boolean));
  const used = new Set();
  const out = [];
  incoming.forEach((g) => {
    if (!g || known.has(g.garminId) || skip.includes(g.garminId)) return;
    known.add(g.garminId);
    const mine = workouts.find((w) => !w.garminId && !w.demo && !used.has(w.id) && w.date === g.date && w.type === g.type);
    if (!mine) { out.push(g); return; }
    used.add(mine.id);
    out.push({ ...mine, garminId: g.garminId, duration: g.duration, distance: g.distance || mine.distance, burn: g.burn, hr: g.hr });
  });
  return out;
}

const ERRORS = {
  code: 'Code d’accès refusé', setup: 'Réglages Vercel incomplets', key: 'Clé Garmin refusée ou expirée',
  busy: 'Garmin est saturé, réessaie plus tard', garmin: 'Garmin ne répond pas, réessaie plus tard',
};
export async function fetchGarmin(now = new Date()) {
  const { code, last } = load();
  const since = dayKey(addDays(last ? new Date(last) : now, last ? -7 : -365));
  let r;
  try {
    r = await fetch(`api/garmin?since=${since}`, { headers: { 'x-app-code': code || '' }, cache: 'no-store' });
  } catch { throw new Error('Pas de connexion'); }
  let body = null;
  try { body = await r.json(); } catch { /* réponse non JSON */ }
  if (!r.ok || !Array.isArray(body?.activities)) throw new Error(ERRORS[body?.error] || 'Serveur Garmin introuvable');
  return body.activities;
}
export const markSynced = () => save({ last: Date.now() });

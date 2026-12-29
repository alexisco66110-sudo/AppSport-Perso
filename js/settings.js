// Réglages par défaut et contrôle des réglages importés.
import { DEFAULT_SPORTS, ICONS, EFFORTS, BUILTIN } from './sports.js';
import { TONES } from './coach.js';

export const CARDS = {
  coach: 'Message du jour', week: 'Cette semaine', next: 'Prochaine séance', weight: 'Poids',
  goal: 'Compte à rebours', streak: 'Série de semaines', recent: 'Dernières activités',
};
// [nom, couleur, texte posé dessus]. Les teintes reprennent celles des disques de musculation.
export const ACCENTS = {
  neutral: ['Neutre', 'var(--ink)', null], brick: ['Rouge', '#b9473d', '#ffffff'], blue20: ['Bleu', '#3f6ca8', '#ffffff'],
  yellow: ['Jaune', '#d6a93c', '#1b1d1f'], pine: ['Vert', '#3b7a58', '#ffffff'],
};
export const DEFAULTS = {
  goalSessions: 4, goalMinutes: 150, goalDays: 4, direction: 'lose', theme: 'dark', accent: 'neutral',
  targetWeight: null, event: null, rest: 90, lead: 30, tone: 'fun', own: [], plan: [],
  sports: DEFAULT_SPORTS, cards: Object.keys(CARDS).map((id) => ({ id, on: true })),
};

const str = (v, max) => (typeof v === 'string' ? v.trim().slice(0, max) : '');
const int = (v, a, b) => (Number.isFinite(v) && v >= a && v <= b ? Math.round(v) : undefined);
const arr = (v) => (Array.isArray(v) ? v : []);
const isDay = (s) => typeof s === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(s);

export function cleanSettings(r) {
  if (!r || typeof r !== 'object') return {};
  const out = {
    goalSessions: int(r.goalSessions, 1, 99), goalMinutes: int(r.goalMinutes, 1, 9999), goalDays: int(r.goalDays, 1, 7),
    direction: ['lose', 'keep', 'gain'].includes(r.direction) ? r.direction : undefined,
    theme: ['dark', 'light'].includes(r.theme) ? r.theme : undefined,
    accent: Object.hasOwn(ACCENTS, r.accent) ? r.accent : undefined,
    tone: r.tone === 'off' || Object.hasOwn(TONES, r.tone) ? r.tone : undefined,
    rest: int(r.rest, 5, 900), lead: int(r.lead, 0, 1440),
  };
  if (typeof r.targetWeight === 'number' && r.targetWeight >= 20 && r.targetWeight <= 400) out.targetWeight = r.targetWeight;
  if (r.event && isDay(r.event.date) && str(r.event.name, 40)) out.event = { name: str(r.event.name, 40), date: r.event.date };
  if (Array.isArray(r.own)) out.own = r.own.map((s) => str(s, 140)).filter(Boolean).slice(0, 50);
  if (Array.isArray(r.sports)) {
    const seen = new Set();
    const sports = r.sports.filter((s) => s && /^[\w-]{1,60}$/.test(s.id) && str(s.name, 24) && !seen.has(s.id) && seen.add(s.id)).map((s) => ({
      id: s.id, name: str(s.name, 24), icon: Object.hasOwn(ICONS, s.icon) ? s.icon : 'autre',
      ...(s.sets === true ? { sets: true } : {}), ...(s.off === true ? { off: true } : {}),
      ...(BUILTIN.has(s.id) ? {} : { effort: Object.hasOwn(EFFORTS, s.effort) ? s.effort : 'mid' }),
    }));
    DEFAULT_SPORTS.forEach((d) => { if (!seen.has(d.id)) sports.push(d); });
    out.sports = sports;
  }
  if (Array.isArray(r.plan)) {
    out.plan = r.plan.filter((s) => s && /^[\w-]{1,60}$/.test(s.id) && Number.isInteger(s.day) && s.day >= 0 && s.day < 7 && str(s.title, 40)).slice(0, 60).map((s) => ({
      id: s.id, day: s.day, title: str(s.title, 40), sport: /^[\w-]{1,60}$/.test(s.sport) ? s.sport : 'autre',
      time: /^([01]\d|2[0-3]):[0-5]\d$/.test(s.time) ? s.time : '',
      program: arr(s.program).filter((e) => e && str(e.name, 60)).slice(0, 30).map((e) => ({ name: str(e.name, 60), sets: int(e.sets, 1, 20) || 3, reps: int(e.reps, 1, 999) || 10 })),
    }));
  }
  if (Array.isArray(r.cards)) out.cards = cleanCards(r.cards);
  return Object.fromEntries(Object.entries(out).filter(([, v]) => v !== undefined));
}
// Garde l'ordre choisi et ajoute les cartes créées par une mise à jour.
export function cleanCards(cards) {
  const seen = new Set();
  const list = arr(cards).filter((c) => c && Object.hasOwn(CARDS, c.id) && !seen.has(c.id) && seen.add(c.id)).map((c) => ({ id: c.id, on: c.on !== false }));
  Object.keys(CARDS).forEach((id) => { if (!seen.has(id)) list.push({ id, on: true }); });
  return list;
}
export function cleanExercises(list) {
  return arr(list).filter((e) => e && str(e.name, 60)).slice(0, 40).map((e) => ({
    name: str(e.name, 60),
    sets: arr(e.sets).filter((s) => s && int(s.reps, 1, 999)).slice(0, 40).map((s) => ({ reps: Math.round(s.reps), kg: Number.isFinite(s.kg) && s.kg > 0 && s.kg < 2000 ? s.kg : null })),
  })).filter((e) => e.sets.length);
}

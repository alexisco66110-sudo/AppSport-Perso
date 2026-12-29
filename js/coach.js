// Calculs purs : planning, décompte, série de semaines, records, messages, export calendrier.
import { dayKey, parseDay, addDays, diffDays, startOfWeek, pad2 } from './data.js';

export const DAYS = ['Lundi', 'Mardi', 'Mercredi', 'Jeudi', 'Vendredi', 'Samedi', 'Dimanche'];
export const weekday = (d) => (d.getDay() + 6) % 7;

/* ---------- Planning et décompte ---------- */
export const slotsOn = (plan, day) => plan.filter((s) => s.day === day).sort((a, b) => (a.time || '99').localeCompare(b.time || '99'));

const slotDate = (day, time) => {
  const [h, m] = (time || '00:00').split(':').map(Number);
  return new Date(day.getFullYear(), day.getMonth(), day.getDate(), h, m);
};

// Prochain créneau pas encore fait. Une séance notée le jour même valide un créneau du même sport.
export function nextSlot(plan, workouts, now = new Date()) {
  const today = parseDay(dayKey(now));
  for (let i = 0; i <= 7; i++) {
    const day = addDays(today, i);
    const done = i === 0 ? workouts.filter((w) => w.date === dayKey(day)).map((w) => w.type) : [];
    for (const slot of slotsOn(plan, weekday(day))) {
      const k = done.indexOf(slot.sport);
      if (k >= 0) { done.splice(k, 1); continue; }
      const at = slotDate(day, slot.time);
      return { slot, day, at, inDays: i, late: i === 0 && !!slot.time && at < now };
    }
  }
  return null;
}

export function countdown(next, now = new Date()) {
  if (next.late) return { big: 'C’est l’heure', small: `Prévue à ${next.slot.time.replace(':', ' h ')}` };
  const hour = next.slot.time ? ` à ${next.slot.time.replace(':', ' h ')}` : '';
  const min = Math.ceil((next.at - now) / 6e4);
  if (next.inDays === 0 && !next.slot.time) return { big: 'Aujourd’hui', small: 'Quand tu veux' };
  if (next.slot.time && min < 24 * 60) {
    const big = min < 60 ? `${min} min` : `${Math.floor(min / 60)} h ${pad2(min % 60)}`;
    return { big, small: `${next.inDays ? 'Demain' : 'Aujourd’hui'}${hour}` };
  }
  return { big: `J-${next.inDays}`, small: `${next.inDays === 1 ? 'Demain' : DAYS[next.slot.day]}${hour}` };
}

export const daysUntil = (date, now = new Date()) => diffDays(parseDay(date), parseDay(dayKey(now)));

/* ---------- Série de semaines réussies ---------- */
export function weekStreak(workouts, goal, now = new Date()) {
  const count = new Map();
  workouts.forEach((w) => {
    const k = dayKey(startOfWeek(parseDay(w.date)));
    count.set(k, (count.get(k) || 0) + 1);
  });
  const monday = startOfWeek(now);
  const ok = (i) => (count.get(dayKey(addDays(monday, -7 * i))) || 0) >= goal;
  let current = ok(0) ? 1 : 0;
  for (let i = 1; ok(i); i++) current += 1;
  let best = 0;
  let run = 0;
  const first = [...count.keys()].sort()[0];
  if (first) {
    for (let d = parseDay(first); d <= monday; d = addDays(d, 7)) {
      run = (count.get(dayKey(d)) || 0) >= goal ? run + 1 : 0;
      best = Math.max(best, run);
    }
  }
  const last = Array.from({ length: 8 }, (_, i) => ok(7 - i));
  return { current, best, last, thisWeek: ok(0) };
}

/* ---------- Exercices et records ---------- */
export const exKey = (name) => name.trim().toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/\s+/g, ' ');
const better = (a, b) => !b || a.kg > b.kg || (a.kg === b.kg && a.reps > b.reps);

export function records(workouts) {
  const map = new Map();
  [...workouts].sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : 0)).forEach((w) => (w.exercises || []).forEach((ex) => ex.sets.forEach((s) => {
    const k = exKey(ex.name);
    if (better({ kg: s.kg || 0, reps: s.reps }, map.get(k))) map.set(k, { name: ex.name, kg: s.kg || 0, reps: s.reps, date: w.date });
  })));
  return map;
}
// Records battus : il faut déjà avoir fait l'exercice une fois avant.
export function beaten(workout, others) {
  const before = records(others);
  return [...records([workout])].filter(([k, r]) => before.has(k) && better(r, before.get(k))).map(([, r]) => r);
}
export function lastExercise(workouts, name, exceptId) {
  const k = exKey(name);
  if (!k) return null;
  const w = workouts.filter((o) => o.id !== exceptId && (o.exercises || []).some((e) => exKey(e.name) === k))
    .sort((a, b) => (a.date === b.date ? (b.createdAt || 0) - (a.createdAt || 0) : a.date < b.date ? 1 : -1))[0];
  return w ? w.exercises.find((e) => exKey(e.name) === k) : null;
}
export const volume = (w) => (w.exercises || []).reduce((t, e) => t + e.sets.reduce((s, x) => s + x.reps * (x.kg || 0), 0), 0);

// « Développé couché 4x8 » par ligne <-> [{ name, sets, reps }]
export function parseProgram(text) {
  return text.split('\n').map((l) => l.trim()).filter(Boolean).slice(0, 30).map((l) => {
    const m = l.match(/^(.*?)[\s:,-]*(\d{1,2})\s*[x×*]\s*(\d{1,3})$/i);
    return m && m[1].trim()
      ? { name: m[1].trim().slice(0, 60), sets: Math.min(Math.max(+m[2], 1), 20), reps: Math.max(+m[3], 1) }
      : { name: l.slice(0, 60), sets: 3, reps: 10 };
  });
}
export const programText = (p = []) => p.map((e) => `${e.name} ${e.sets}x${e.reps}`).join('\n');

/* ---------- Messages ---------- */
export const TONES = { soft: 'Gentil', fun: 'Moqueur', coach: 'Coach' };
const LINES = {
  soft: {
    first: ['Première séance quand tu veux. Même 10 minutes, ça compte.', 'Tout commence par une petite séance.'],
    done: ['Séance faite. Tu peux être fier de toi.', 'Bien joué, profite de ta récup.', 'Encore une de faite, beau travail.'],
    week: ['Objectif de la semaine atteint. Bravo !', 'Semaine réussie, tu peux souffler.'],
    soon: ['{seance} aujourd’hui. Tu vas t’en sortir très bien.', 'C’est le jour de {seance}. Vas-y à ton rythme.'],
    late: ['{seance} t’attend encore. Même une version courte suffit.', 'Un peu de retard, aucun souci : la journée n’est pas finie.'],
    ok: ['Bonne récup. La prochaine séance n’en sera que meilleure.', 'Tu es dans le rythme, continue comme ça.'],
    lazy: ['{n} jours de pause. Une petite séance pour te remettre dedans ?', 'Ton corps est reposé, c’est le bon moment.'],
    long: ['Ça fait {n} jours. On reprend en douceur ?', 'Une reprise, ça commence par une seule séance.'],
    lost: ['Content de te revoir. On repart tranquille ?', 'Peu importe la pause : aujourd’hui, c’est un nouveau départ.'],
    remind: ['{seance} : tu vas te sentir bien après', '{seance} : c’est ton moment', '{seance} : même 20 minutes, ça compte'],
  },
  fun: {
    first: ['Zéro séance. Techniquement, tu ne peux que progresser.', 'L’app est installée. C’est déjà du sport pour ton pouce.'],
    done: ['Séance faite. Ton canapé est en deuil.', 'Bravo. Tu as officiellement le droit de le raconter à tout le monde.', 'Transpiration validée. La douche, maintenant.'],
    week: ['Objectif atteint. Même tes excuses sont au chômage.', 'Semaine bouclée. Ton canapé demande le divorce.'],
    soon: ['{seance} aujourd’hui. Non, « demain » n’est pas une réponse.', '{seance} au programme. Tes baskets sont déjà au courant.', 'Rappel : {seance} aujourd’hui. Chercher ses écouteurs 20 minutes ne compte pas comme échauffement.'],
    late: ['{seance} t’attend. Elle commence à parler de toi à ses copines.', 'Tu es en retard. Ton canapé, lui, est toujours à l’heure.'],
    ok: ['Jour de repos. Le seul exercice que tu maîtrises à 100 %.', 'Tes muscles poussent. Enfin, en théorie.'],
    lazy: ['{n} jours sans sport. Tes haltères ont demandé de tes nouvelles.', '{n} jours. Le canapé commence à prendre ta forme.', 'Porter les courses en un seul voyage, ce n’est pas une séance.'],
    long: ['{n} jours. Tes baskets se sont inscrites sur Vinted.', 'Tes haltères ont créé un groupe de soutien.'],
    lost: ['{n} jours. On allait signaler ta disparition.', '{n} jours. Tes baskets ont refait leur vie.', '{n} jours. À ce stade, ce n’est plus du repos, c’est une retraite.', 'Tiens, un revenant. {n} jours, quand même.'],
    remind: ['{seance} : ton canapé survivra sans toi', '{seance} : tes baskets s’impatientent', '{seance} : l’excuse du jour est refusée', '{seance} : debout, légende'],
  },
  coach: {
    first: ['On commence quand ? Maintenant. Merci, bonne question.', 'Zéro séance au compteur. On corrige ça.'],
    done: ['Séance faite. Bien. On remet ça.', 'Travail fait. Récupère, mange, dors.', 'Propre. C’est ça que je veux voir.'],
    week: ['Objectif atteint. Je n’ai rien à dire, et c’est rare.', 'Semaine carrée. On garde le niveau.'],
    soon: ['{seance} aujourd’hui. Pas de débat.', '{seance}. Tu prépares ton sac, tu y vas.', 'Aujourd’hui : {seance}. On ne négocie pas.'],
    late: ['Tu es en retard. {seance}, maintenant !', 'L’heure est passée. {seance}. Bouge !'],
    ok: ['Repos accepté. Pas prolongé.', 'Récupère bien. Demain, je te surveille.'],
    lazy: ['{n} jours ! C’est une pause ou une démission ?', '{n} jours sans rien. Je ne suis pas en colère, je suis très en colère.'],
    long: ['{n} jours ! J’ai vu des statues plus actives.', '{n} jours. Lace tes chaussures. Tout de suite.'],
    lost: ['{n} jours ! Allez, on repart de zéro. Une séance. Aujourd’hui.', 'Te revoilà. Pas de discours, on s’y remet.'],
    remind: ['{seance} : pas de débat', '{seance} : bouge-toi !', '{seance} : zéro excuse', '{seance} : j’attends'],
  },
};

export function coachMood({ workouts, plan, goal, now = new Date() }) {
  const today = dayKey(now);
  const past = workouts.filter((w) => w.date <= today);
  const next = nextSlot(plan, workouts, now);
  const vars = { seance: next?.slot.title || '', n: 0 };
  if (!past.length) return { mood: 'first', vars };
  const last = past.reduce((m, w) => (w.date > m ? w.date : m), '');
  vars.n = -daysUntil(last, now);
  const monday = dayKey(startOfWeek(now));
  if (vars.n === 0) return { mood: past.filter((w) => w.date >= monday).length >= goal ? 'week' : 'done', vars };
  if (next?.inDays === 0) return { mood: next.late ? 'late' : 'soon', vars };
  if (past.filter((w) => w.date >= monday).length >= goal) return { mood: 'week', vars };
  return { mood: vars.n <= 2 ? 'ok' : vars.n <= 6 ? 'lazy' : vars.n <= 20 ? 'long' : 'lost', vars };
}
const fill = (t, vars) => {
  const s = t.replace(/\{seance\}/g, vars.seance || 'Ta séance').replace(/\{n\}/g, vars.n);
  return s[0].toUpperCase() + s.slice(1);
};
export function coachLine({ tone, own = [], turn = 0, now = new Date(), ...ctx }) {
  const { mood, vars } = coachMood({ ...ctx, now });
  const pool = [...(LINES[tone] || LINES.fun)[mood], ...own];
  const seed = now.getFullYear() * 372 + now.getMonth() * 31 + now.getDate();
  return fill(pool[(seed + turn) % pool.length], vars);
}
export const toneSample = (tone) => fill(LINES[tone].lazy[0], { n: 4 });

/* ---------- Export calendrier : l'iPhone affiche les rappels sans serveur ---------- */
const icsText = (s) => s.replace(/\\/g, '\\\\').replace(/\r?\n/g, '\\n').replace(/([,;])/g, '\\$1');
const icsStamp = (d) => `${d.getFullYear()}${pad2(d.getMonth() + 1)}${pad2(d.getDate())}T${pad2(d.getHours())}${pad2(d.getMinutes())}00`;
const fold = (line) => line.match(/.{1,36}/gu).join('\r\n ');
export const ICS_WEEKS = 8;
export function buildIcs({ plan, tone, lead = 30, now = new Date() }) {
  const lines = (LINES[tone] || LINES.fun).remind;
  const out = ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//FollowSports//FR', 'CALSCALE:GREGORIAN'];
  let count = 0;
  plan.filter((s) => s.time).forEach((s, i) => {
    let day = addDays(parseDay(dayKey(now)), (s.day - weekday(now) + 7) % 7);
    if (slotDate(day, s.time) <= now) day = addDays(day, 7);
    for (let w = 0; w < ICS_WEEKS; w++, day = addDays(day, 7)) {
      const start = slotDate(day, s.time);
      out.push('BEGIN:VEVENT', `UID:fs-${s.id}-${dayKey(day)}@followsports`, `DTSTAMP:${now.toISOString().replace(/[-:]|\.\d+/g, '')}`,
        `DTSTART:${icsStamp(start)}`, `DTEND:${icsStamp(new Date(start.getTime() + 36e5))}`,
        `SUMMARY:${icsText(fill(lines[(w + i) % lines.length], { seance: s.title }))}`);
      if (s.program?.length) out.push(`DESCRIPTION:${icsText(programText(s.program))}`);
      out.push('BEGIN:VALARM', 'ACTION:DISPLAY', 'DESCRIPTION:Séance', `TRIGGER:-PT${lead}M`, 'END:VALARM', 'END:VEVENT');
      count += 1;
    }
  });
  out.push('END:VCALENDAR');
  return { text: `${out.map(fold).join('\r\n')}\r\n`, count };
}

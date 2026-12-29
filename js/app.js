// FollowSports : logique de l'application (onglets, vues, feuille d'ajout, réglages, export/import).
import * as db from './db.js';
import { Odometer, confetti, installSpring, reduced } from './anim.js';
import { WeightChart, BarChart, Rings, drawSpark } from './charts.js';
import {
  dayKey, parseDay, fmtNum, fmtSigned, longDate, relativeDay,
  weightModel, sportModel, rangeBounds, rangeStats, weekStats, currentWeight, demoData,
} from './data.js';
import { INTENSITIES, MET, kcal, metFor, usesSpeed, weightOn } from './calories.js';
import { activeSports, hasSport, setSports, sportOf } from './sports.js';
import { beaten, coachLine, countdown, daysUntil, lastExercise, nextSlot, records, volume, weekStreak } from './coach.js';
import { ACCENTS, CARDS, DEFAULTS, cleanCards, cleanExercises, cleanSettings } from './settings.js';
import { startRest } from './timer.js';
import { initPages } from './pages.js';
import { fetchGarmin, garminInfo, markSynced, merge, skipActivity, toWorkout } from './garmin.js';

const $ = (s, root = document) => root.querySelector(s);
const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

const SCALE_ICON = '<svg viewBox="0 0 24 24"><rect x="3.5" y="4" width="17" height="16" rx="5"/><path d="M8 9.2a5.6 5.6 0 0 1 8 0l-2.4 2.3h-3.2z"/></svg>';

const state = {
  weights: [], workouts: [], settings: { ...DEFAULTS },
  tab: 0, range: 'month', histFilter: 'all', histLimit: 60,
};

/* ---------- Réglages et thème ---------- */
function applyTheme() {
  const t = state.settings.theme;
  document.documentElement.dataset.theme = t;
  $('meta[name="theme-color"]').content = t === 'light' ? '#EEF0F6' : '#07080C';
  const [, hex, rgb] = ACCENTS[state.settings.accent] || ACCENTS.red;
  const st = document.documentElement.style;
  ['--accent', '--c-weight', '--c-brand-a', '--c-brand-b'].forEach((v) => st.setProperty(v, hex));
  st.setProperty('--accent-rgb', rgb);
}
async function saveSetting(key, value) {
  state.settings[key] = value;
  await db.put('settings', { key, value });
}

/* ---------- Vues ---------- */
const od = {};
['w-current', 'rings-pct', 't-sessions', 't-minutes', 's-avg', 's-min', 's-max', 's-minutes', 's-sessions'].forEach((id) => { od[id] = new Odometer($(`#${id}`)); });

const RING_DEFS = [
  { key: 'sessions', name: 'Séances', a: 'var(--accent)', b: 'var(--accent)', unit: '' },
  { key: 'minutes', name: 'Minutes', a: 'var(--ring-2)', b: 'var(--ring-2)', unit: ' min' },
  { key: 'days', name: 'Jours actifs', a: '#8E8E96', b: '#8E8E96', unit: '' },
];
const rings = new Rings($('#rings'), RING_DEFS);
const weightChart = new WeightChart($('#weight-chart'));
const sportChart = new BarChart($('#sport-chart'), {
  onOpen: (b) => { sportChart.clearPick(); openSessionsPage(b.from, b.to, b.title); },
});

function renderToday(animate = true) {
  const now = new Date();
  $('#today-date').textContent = longDate(dayKey(now)).replace(' ', ' · ');
  const hasAny = state.weights.length || state.workouts.length;
  const cur = currentWeight(state.weights);
  const shown = applyCards();
  $('#hero').hidden = !cur || !shown.has('weight');
  $('#hero-empty').hidden = !!hasAny;
  renderCoach();
  renderNext();
  renderEvent();
  renderStreak();

  if (cur) {
    od['w-current'].set(fmtNum(cur.value, 1), { roll: animate });
    const box = $('#w-delta');
    if (cur.delta == null) {
      box.hidden = true;
      $('#w-badge').hidden = true;
    } else {
      box.hidden = false;
      const d = Math.round(cur.delta * 10) / 10;
      box.dataset.dir = d > 0 ? 'up' : d < 0 ? 'down' : 'flat';
      box.dataset.tone = deltaTone(d);
      $('#w-delta-text').textContent = `${fmtSigned(d)} kg sur ${cur.since} j`;
      $('#w-badge').hidden = false;
      $('#w-badge').textContent = d > 0 ? 'En hausse' : d < 0 ? 'En baisse' : 'Stable';
    }
    drawSpark($('#w-spark'), cur.spark.map((p) => p.value));
    const target = state.settings.targetWeight;
    const age = daysUntil(cur.date) * -1;
    const info = [];
    if (target) info.push(Math.abs(target - cur.value) < 0.05 ? `Objectif ${fmtNum(target, 1)} kg atteint` : `Objectif ${fmtNum(target, 1)} kg · écart ${fmtNum(Math.abs(target - cur.value), 1)} kg`);
    if (age > 2) info.push(`Pesée du ${longDate(cur.date).toLowerCase()}`);
    $('#w-info').textContent = info.join(' · ');
    $('#w-info').hidden = !info.length;
  }

  const week = weekStats(state.workouts, now);
  const s = state.settings;
  const vals = { sessions: [week.sessions, s.goalSessions], minutes: [week.minutes, s.goalMinutes], days: [week.activeDays, s.goalDays] };
  rings.set(RING_DEFS.map((r) => vals[r.key][0] / vals[r.key][1]), {
    fromZero: animate,
    label: `Objectif de la semaine : ${week.sessions} séances sur ${s.goalSessions}, ${week.minutes} minutes sur ${s.goalMinutes}, ${week.activeDays} jours actifs sur ${s.goalDays}`,
  });
  $('#ring-legend').innerHTML = RING_DEFS.map((r) => `
    <li><i style="background:${r.a}"></i><span class="rl-name">${r.name}</span>
    <span class="rl-val">${fmtNum(vals[r.key][0])}<small> / ${fmtNum(vals[r.key][1])}${r.unit}</small></span></li>`).join('');
  const ratios = RING_DEFS.map((r) => Math.min(vals[r.key][0] / vals[r.key][1], 1));
  od['rings-pct'].set(fmtNum(Math.round((ratios.reduce((a, b) => a + b, 0) / ratios.length) * 100)), { roll: animate });
  const left = 7 - ((now.getDay() + 6) % 7) - 1;
  $('#rings-days').textContent = left === 0 ? 'Dernier jour' : `${left} j restant${left > 1 ? 's' : ''}`;

  const blockCount = Math.min(s.goalSessions, 10);
  renderBlocks($('#t-sessions-blocks'), Math.round((week.sessions / s.goalSessions) * blockCount), blockCount);
  renderBlocks($('#t-minutes-blocks'), Math.round((week.minutes / s.goalMinutes) * 8), 8);
  od['t-sessions'].set(fmtNum(week.sessions), { roll: animate, delay: 80 });
  od['t-minutes'].set(fmtNum(week.minutes), { roll: animate, delay: 140 });
  $('#t-sessions-foot').textContent = `Sem. dernière : ${fmtNum(week.prevSessions)}`;
  $('#t-minutes-foot').textContent = `Sem. dernière : ${fmtNum(week.prevMinutes)}`;

  const recent = allEntries().slice(0, 4);
  $('#recent-card').hidden = !recent.length || !shown.has('recent');
  $('#recent').innerHTML = recent.map((e) => rowHtml(e, true)).join('');
}

// Ordre et visibilité des cartes choisis dans les réglages.
function applyCards() {
  const cards = cleanCards(state.settings.cards);
  const view = $('#view-today');
  cards.forEach(({ id, on }) => view.querySelectorAll(`[data-card="${id}"]`).forEach((el) => { view.append(el); el.hidden = !on; }));
  return new Set(cards.filter((c) => c.on).map((c) => c.id));
}
const cardOn = (id) => cleanCards(state.settings.cards).find((c) => c.id === id).on;

let coachTurn = 0;
function renderCoach() {
  const { tone, own, plan, goalSessions } = state.settings;
  $('#coach').hidden = tone === 'off' || !cardOn('coach');
  if (tone !== 'off') $('#coach-text').textContent = coachLine({ tone, own, plan, goal: goalSessions, workouts: state.workouts, turn: coachTurn });
}
function renderNext() {
  const { plan } = state.settings;
  const next = nextSlot(plan, state.workouts);
  $('#next').hidden = !cardOn('next');
  $('#next-empty').hidden = !!next;
  $('#next-full').hidden = !next;
  if (!next) return;
  const c = countdown(next);
  $('#next-ico').innerHTML = sportOf(next.slot.sport).svg;
  $('#next-title').textContent = next.slot.title;
  $('#next-when').textContent = c.small;
  $('#next-count').textContent = c.big;
  $('#next').classList.toggle('late', next.late);
  $('#next-start').hidden = next.inDays > 0;
  $('#next-start').onclick = () => openAdd('workout', null, next.slot);
}
function renderEvent() {
  const ev = state.settings.event;
  const n = ev ? daysUntil(ev.date) : -1;
  $('#event').hidden = !cardOn('goal') || n < 0;
  if (n < 0) return;
  $('#event-count').textContent = n === 0 ? 'Jour J' : `J-${n}`;
  $('#event-name').textContent = ev.name;
  $('#event-date').textContent = longDate(ev.date);
}
function renderStreak() {
  const s = weekStreak(state.workouts, state.settings.goalSessions);
  $('#streak').hidden = !cardOn('streak');
  $('#streak-n').textContent = fmtNum(s.current);
  $('#streak-unit').textContent = `semaine${s.current > 1 ? 's' : ''} d’affilée`;
  $('#streak-foot').textContent = `Record : ${fmtNum(s.best)} · Objectif : ${state.settings.goalSessions} séance${state.settings.goalSessions > 1 ? 's' : ''} par semaine`;
  $('#streak-weeks').innerHTML = s.last.map((on, i) => `<i class="block${on ? ' on' : ''}" style="--i:${i}"></i>`).join('');
}
$('#coach').addEventListener('click', () => { coachTurn += 1; renderCoach(); });
$('#next-plan').addEventListener('click', () => pages.openPlan());
$('#next-all').addEventListener('click', () => pages.openPlan());
setInterval(() => { if (!document.hidden && state.tab === 0) renderNext(); }, 15000);

function renderRecords() {
  const list = [...records(state.workouts).values()].sort((a, b) => (a.date < b.date ? 1 : -1));
  $('#records-card').hidden = !list.length;
  $('#records').innerHTML = list.map((r) => `<li class="rec"><span><b>${esc(r.name)}</b><small>${esc(relativeDay(r.date))}</small></span><strong>${setText(r)}</strong></li>`).join('');
}
const kgText = (v) => fmtNum(v, Number.isInteger(v) ? 0 : Number.isInteger(v * 10) ? 1 : 2);
const setText = (s) => (s.kg ? `${s.reps} × ${kgText(s.kg)} kg` : `${s.reps} rép.`);

function renderBlocks(host, filled, total) {
  host.innerHTML = Array.from({ length: total }, (_, i) => `<i class="block${i < filled ? ' on' : ''}" style="--i:${i}"></i>`).join('');
}

function deltaTone(d) {
  const dir = state.settings.direction;
  if (Math.abs(d) < 0.05) return 'flat';
  if (dir === 'lose') return d < 0 ? 'good' : 'bad';
  if (dir === 'gain') return d > 0 ? 'good' : 'bad';
  return Math.abs(d) <= 0.5 ? 'good' : 'bad';
}

function renderProgress(mode = 'draw') {
  const { weights, workouts, range } = state;
  const st = rangeStats(weights, workouts, range);
  const roll = mode === 'draw';
  const w = (v) => (v == null ? '–' : fmtNum(v, 1));
  od['s-avg'].set(w(st.avg), { roll });
  od['s-min'].set(w(st.min), { roll, delay: 40 });
  od['s-max'].set(w(st.max), { roll, delay: 80 });
  od['s-minutes'].set(fmtNum(st.minutes), { roll });
  od['s-sessions'].set(fmtNum(st.sessions), { roll, delay: 40 });
  $('#sport-more-label').textContent = st.sessions ? `Voir ${st.sessions > 1 ? `les ${fmtNum(st.sessions)} séances` : 'la séance'}` : 'Aucune séance sur cette période';
  $('#sport-more').disabled = !st.sessions;
  renderRecords();
  weightChart.set(weightModel(weights, range), mode);
  sportChart.set(sportModel(workouts, range), mode);
}

function allEntries() {
  const list = [
    ...state.weights.map((w) => ({ kind: 'weight', ...w })),
    ...state.workouts.map((w) => ({ kind: 'workout', ...w })),
  ];
  return list.sort((a, b) => (a.date === b.date ? (b.createdAt || 0) - (a.createdAt || 0) : a.date < b.date ? 1 : -1));
}

function rowHtml(e, showDay = false) {
  const day = showDay ? relativeDay(e.date) : '';
  if (e.kind === 'weight') {
    return `<li><button class="row press" data-kind="weight" data-id="${esc(e.id)}">
      <span class="row-ico w">${SCALE_ICON}</span>
      <span class="row-main"><div class="row-title">Pesée</div>${day ? `<div class="row-sub">${esc(day)}</div>` : ''}</span>
      <span class="row-val">${fmtNum(e.value, 1)} kg</span></button></li>`;
  }
  const { name, svg: icon } = sportOf(e.type);
  const burn = kcal(e, state.weights);
  const parts = [];
  if (day) parts.push(day);
  if (e.distance) parts.push(`${fmtNum(e.distance, e.distance % 1 ? 1 : 0)} km`);
  if (e.exercises?.length) parts.push(`${e.exercises.length} exercice${e.exercises.length > 1 ? 's' : ''}`);
  if (e.load) parts.push(`${fmtNum(e.load, e.load % 1 ? 1 : 0)} kg`);
  return `<li><button class="row press" data-kind="workout" data-id="${esc(e.id)}">
    <span class="row-ico">${icon}</span>
    <span class="row-main"><div class="row-title">${esc(name)}</div>${parts.length ? `<div class="row-sub">${esc(parts.join(' · '))}</div>` : ''}</span>
    <span class="row-val">${fmtNum(e.duration)} min${burn != null ? `<small>≈ ${fmtNum(burn)} kcal</small>` : ''}</span></button></li>`;
}

function groupedHtml(entries) {
  const groups = [];
  entries.forEach((e) => {
    const g = groups[groups.length - 1];
    if (g && g.date === e.date) g.items.push(e);
    else groups.push({ date: e.date, items: [e] });
  });
  return groups.map((g, i) => `
    <h3 class="hist-day">${esc(relativeDay(g.date))}</h3>
    <div class="card hist-group" style="--i:${Math.min(i, 10)}"><ul class="rows">${g.items.map((e) => rowHtml(e)).join('')}</ul></div>`).join('');
}

function renderHistory() {
  const f = state.histFilter;
  const entries = allEntries().filter((e) => f === 'all' || e.kind === f);
  const host = $('#history');
  if (!entries.length) {
    host.innerHTML = '<article class="card"><p class="empty-line">Rien pour l’instant. Touche le bouton + pour commencer.</p></article>';
    return;
  }
  const shown = entries.slice(0, state.histLimit);
  host.innerHTML = groupedHtml(shown)
    + (entries.length > shown.length ? '<div class="more-wrap"><button class="btn press" id="hist-more">Afficher plus</button></div>' : '');
}

function replayEntrance(view) {
  view.classList.remove('entering');
  void view.offsetWidth;
  view.classList.add('entering');
}

function enterTab(i) {
  const view = VIEWS[i];
  replayEntrance(view);
  if (i === 0) renderToday(true);
  if (i === 1) renderProgress('draw');
  if (i === 2) renderHistory();
  refreshPages();
}

/* ---------- Onglets et balayage ---------- */
const views = $('#views');
const VIEWS = [$('#view-today'), $('#view-progress'), $('#view-history')];
const tabs = [...document.querySelectorAll('.tab')];
const rootStyle = document.documentElement.style;

function goTab(i, { force = false } = {}) {
  if (i === state.tab && !force) return;
  state.tab = i;
  rootStyle.setProperty('--tab', i);
  tabs.forEach((t, n) => t.setAttribute('aria-selected', String(n === i)));
  VIEWS.forEach((v, n) => { v.inert = n !== i; });
  enterTab(i);
}
tabs.forEach((t) => t.addEventListener('click', () => {
  const i = Number(t.dataset.tab);
  if (i === state.tab) VIEWS[i].scrollTo({ top: 0, behavior: reduced() ? 'auto' : 'smooth' });
  else goTab(i);
}));

(function swipe() {
  let startX = 0; let startY = 0; let id = null; let dragging = false; let width = 1;
  views.addEventListener('pointerdown', (e) => {
    if (e.pointerType !== 'touch' || e.target.closest('.chart, .seg, input')) return;
    id = e.pointerId; startX = e.clientX; startY = e.clientY; dragging = false; width = innerWidth;
  });
  views.addEventListener('pointermove', (e) => {
    if (e.pointerId !== id) return;
    const dx = e.clientX - startX;
    const dy = e.clientY - startY;
    if (!dragging) {
      if (Math.abs(dx) < 12 || Math.abs(dx) < Math.abs(dy) * 1.3) return;
      dragging = true;
      views.classList.add('dragging');
    }
    const atEdge = (state.tab === 0 && dx > 0) || (state.tab === 2 && dx < 0);
    views.style.setProperty('--drag', `${atEdge ? dx * 0.25 : dx}px`);
  });
  const end = (e) => {
    if (e.pointerId !== id) return;
    id = null;
    if (!dragging) return;
    dragging = false;
    views.classList.remove('dragging');
    const dx = e.clientX - startX;
    views.style.setProperty('--drag', '0px');
    if (e.type === 'pointerup' && Math.abs(dx) > width * 0.22) {
      const next = state.tab + (dx < 0 ? 1 : -1);
      if (next >= 0 && next <= 2) goTab(next);
    }
  };
  views.addEventListener('pointerup', end);
  views.addEventListener('pointercancel', end);
})();

/* ---------- Contrôles segmentés ---------- */
function bindSeg(seg, value, onChange) {
  const btns = [...seg.querySelectorAll('button')];
  seg.style.setProperty('--n', btns.length);
  const select = (v) => {
    const idx = btns.findIndex((b) => b.dataset.value === v);
    seg.style.setProperty('--idx', idx);
    btns.forEach((b, i) => b.setAttribute('aria-selected', String(i === idx)));
  };
  select(value);
  btns.forEach((b) => b.addEventListener('click', () => {
    if (b.getAttribute('aria-selected') === 'true') return;
    select(b.dataset.value);
    onChange(b.dataset.value);
  }));
}
bindSeg($('#range'), state.range, (v) => { state.range = v; renderProgress('morph'); });
bindSeg($('#hist-filter'), state.histFilter, (v) => {
  state.histFilter = v; state.histLimit = 60;
  renderHistory();
  replayEntrance(VIEWS[2]);
});

/* ---------- Feuille ---------- */
const sheet = $('#sheet');
const scrim = $('#scrim');
const body = $('#sheet-body');
let lastFocus = null;

function openSheet(render) {
  lastFocus = document.activeElement;
  body.innerHTML = '';
  render(body);
  $('#success').classList.remove('show');
  sheet.hidden = false;
  scrim.hidden = false;
  void sheet.offsetWidth;
  sheet.classList.add('open');
  scrim.classList.add('open');
  sheet.setAttribute('tabindex', '-1');
  sheet.focus({ preventScroll: true });
}
function closeSheet() {
  document.activeElement?.blur?.();
  sheet.classList.remove('open');
  scrim.classList.remove('open');
  sheet.style.removeProperty('--sheet-y');
  setTimeout(() => {
    if (sheet.classList.contains('open')) return;
    sheet.hidden = true;
    scrim.hidden = true;
    body.innerHTML = '';
  }, reduced() ? 0 : 320);
  lastFocus?.focus?.({ preventScroll: true });
}
scrim.addEventListener('click', closeSheet);
document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && sheet.classList.contains('open')) closeSheet(); });

(function dragSheet() {
  const grab = $('#grab');
  let y0 = 0; let t0 = 0; let dy = 0; let on = false;
  grab.addEventListener('pointerdown', (e) => {
    on = true; y0 = e.clientY; t0 = e.timeStamp; dy = 0;
    grab.setPointerCapture(e.pointerId);
    sheet.classList.add('dragging');
  });
  grab.addEventListener('pointermove', (e) => {
    if (!on) return;
    dy = Math.max(0, e.clientY - y0);
    sheet.style.setProperty('--sheet-y', `${dy}px`);
  });
  const up = (e) => {
    if (!on) return;
    on = false;
    sheet.classList.remove('dragging');
    const speed = dy / Math.max(e.timeStamp - t0, 1);
    if (dy > 120 || speed > 0.7) closeSheet();
    else sheet.style.removeProperty('--sheet-y');
  };
  grab.addEventListener('pointerup', up);
  grab.addEventListener('pointercancel', up);
})();

// Le clavier iOS réduit le visualViewport : on remonte le contenu de la feuille d'autant.
window.visualViewport?.addEventListener('resize', () => {
  const kb = Math.max(0, innerHeight - visualViewport.height - visualViewport.offsetTop);
  sheet.style.setProperty('--kb', `${kb}px`);
});

const parseNum = (s) => {
  const v = parseFloat(String(s).replace(',', '.').replace(/\s/g, ''));
  return Number.isFinite(v) ? v : null;
};

function formError(root, msg, field) {
  $('.form-error', root).textContent = msg;
  if (field) { field.classList.remove('shake'); void field.offsetWidth; field.classList.add('shake'); }
}

function openAdd(kind = 'weight', entry = null, slot = null) {
  openSheet((root) => {
    root.innerHTML = `
      <h2 class="sheet-title">${entry ? 'Modifier' : 'Ajouter'}</h2>
      ${entry ? '' : `<div class="seg seg-solid" id="add-kind">
        <span class="seg-thumb"></span>
        <button class="press" data-value="weight">Poids</button>
        <button class="press" data-value="workout">Séance</button>
      </div>`}
      <div id="add-panel"></div>`;
    let current = kind;
    const panel = $('#add-panel', root);
    const paint = (dir = 0) => {
      panel.innerHTML = '';
      const inner = document.createElement('div');
      inner.className = 'sheet-panel';
      inner.style.setProperty('--from', `${dir * 26}px`);
      panel.append(inner);
      if (current === 'weight') weightForm(inner, entry); else workoutForm(inner, entry, slot);
    };
    if (!entry) bindSeg($('#add-kind', root), kind, (v) => { current = v; paint(v === 'workout' ? 1 : -1); });
    paint();
  });
}

function dateField(value) {
  return `<div class="field"><label for="f-date">Date</label><input id="f-date" type="date" value="${esc(value)}" max="${dayKey()}"></div>`;
}
function footButtons(entry) {
  return `<p class="form-error" role="alert"></p>
    <button class="btn btn-primary btn-block press" id="f-save">${entry ? 'Enregistrer les modifications' : 'Enregistrer'}</button>
    ${entry ? '<button class="btn btn-block btn-danger press" id="f-delete">Supprimer</button>' : ''}`;
}

function weightForm(root, entry) {
  const last = currentWeight(state.weights);
  const initial = entry ? entry.value : last ? last.value : 75;
  root.innerHTML = `
    <div class="stepper">
      <button class="press" id="w-minus" aria-label="Moins 100 grammes">−</button>
      <div class="stepper-val"><input id="f-weight" inputmode="decimal" autocomplete="off" aria-label="Poids en kilos" value="${fmtNum(initial, 1)}"><span>kg</span></div>
      <button class="press" id="w-plus" aria-label="Plus 100 grammes">+</button>
    </div>
    ${dateField(entry ? entry.date : dayKey())}
    ${footButtons(entry)}`;
  const input = $('#f-weight', root);
  const step = (d) => {
    const v = (parseNum(input.value) ?? initial) + d;
    input.value = fmtNum(Math.max(0, Math.round(v * 10) / 10), 1);
    navigator.vibrate?.(4);
  };
  $('#w-minus', root).onclick = () => step(-0.1);
  $('#w-plus', root).onclick = () => step(0.1);
  $('#f-save', root).onclick = async (e) => {
    const value = parseNum(input.value);
    const date = $('#f-date', root).value;
    if (value == null || value < 20 || value > 400) return formError(root, 'Indique un poids entre 20 et 400 kg.', input);
    if (!date) return formError(root, 'Choisis une date.', $('#f-date', root));
    const rec = entry
      ? { ...strip(entry), value: Math.round(value * 10) / 10, date }
      : { id: db.newId(), value: Math.round(value * 10) / 10, date, createdAt: Date.now() };
    await commit('weights', rec, e.currentTarget);
  };
  if (entry) $('#f-delete', root).onclick = () => deleteEntry('weights', entry);
}

// Brouillon de la séance en cours : rien n'est perdu si l'app se ferme entre deux séries.
const DRAFT = 'followsports-draft';
const readDraft = () => {
  try {
    const d = JSON.parse(localStorage.getItem(DRAFT));
    return d && Date.now() - d.at < 18 * 36e5 ? d : null;
  } catch { return null; }
};
const writeDraft = (d) => { try { if (d) localStorage.setItem(DRAFT, JSON.stringify({ ...d, at: Date.now() })); else localStorage.removeItem(DRAFT); } catch { /* stockage indisponible */ } };

function workoutForm(root, entry, slot) {
  const lastW = [...state.workouts].sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0))[0];
  const saved = entry ? null : readDraft();
  const draft = saved && (!slot || saved.slot === slot.id) ? saved : null;
  const sports = activeSports();
  if (entry && !sports.some((s) => s.id === entry.type)) sports.push(sportOf(entry.type));
  const known = (id) => sports.some((s) => s.id === id);
  let type = [entry?.type, draft?.type, slot?.sport, lastW?.type].find((t) => t && known(t)) || sports[0]?.id || 'autre';
  let intensity = entry?.intensity || draft?.intensity || 'mid';
  const initial = entry?.duration || draft?.duration || lastW?.duration || 30;
  const src = entry || draft || {};
  const title = entry ? entry.title : draft ? draft.title : slot?.title;
  const slotId = draft?.slot || slot?.id;

  // Champs gardés en texte pendant la saisie, convertis à l'enregistrement.
  const toText = (v) => (v == null || v === '' ? '' : String(v).replace('.', ','));
  const lastSets = (name) => lastExercise(state.workouts, name, entry?.id)?.sets;
  let exs = (src.exercises || slot?.program?.map((p) => {
    const before = lastSets(p.name);
    return { name: p.name, sets: Array.from({ length: p.sets }, (_, i) => ({ reps: p.reps, kg: before ? (before[i] || before.at(-1)).kg : null })) };
  }) || []).map((x) => ({ name: x.name, sets: x.sets.map((s) => ({ reps: toText(s.reps), kg: toText(s.kg) })) }));
  const usesSets = () => !!sportOf(type).sets || exs.length > 0;

  root.innerHTML = `
    ${draft ? '<div class="draft"><span>Séance en cours reprise</span><button class="press" id="f-reset">Repartir de zéro</button></div>' : ''}
    <div class="type-grid" id="f-types">${sports.map((s) => `<button class="type-tile press" data-type="${esc(s.id)}" aria-pressed="${s.id === type}">${sportOf(s.id).svg}<span>${esc(s.name)}</span></button>`).join('')}</div>
    <div class="stepper">
      <button class="press" id="d-minus" aria-label="Moins 5 minutes">−</button>
      <div class="stepper-val"><input class="short" id="f-duration" inputmode="numeric" autocomplete="off" aria-label="Durée en minutes" value="${esc(toText(initial))}"><span>min</span></div>
      <button class="press" id="d-plus" aria-label="Plus 5 minutes">+</button>
    </div>
    <div class="seg seg-solid" id="f-intensity" aria-label="Intensité">
      <span class="seg-thumb"></span>
      ${Object.entries(INTENSITIES).map(([k, n]) => `<button class="press" data-value="${k}">${n}</button>`).join('')}
    </div>
    <div id="f-exs"></div>
    <div class="field-pair" id="f-pair">
      <div class="field"><label for="f-distance">Distance</label><input id="f-distance" inputmode="decimal" autocomplete="off" placeholder="–" value="${esc(toText(src.distance))}"><em>km</em></div>
      <div class="field"><label for="f-load">Charge</label><input id="f-load" inputmode="decimal" autocomplete="off" placeholder="–" value="${esc(toText(src.load))}"><em>kg</em></div>
    </div>
    ${dateField(src.date || dayKey())}
    <div class="field"><label for="f-title">Nom</label><input id="f-title" maxlength="40" autocomplete="off" placeholder="Facultatif" value="${esc(title || '')}"></div>
    <textarea class="area" id="f-note" maxlength="500" placeholder="Note : sensations, douleur, idée pour la prochaine fois…" aria-label="Note">${esc(src.note || '')}</textarea>
    <p class="estimate" id="f-est"></p>
    ${footButtons(entry)}`;
  const chips = $('#f-types', root);
  const input = $('#f-duration', root);
  const exBox = $('#f-exs', root);
  const val = (id) => $(id, root).value;

  const estimate = () => {
    const d = { type, intensity, duration: parseNum(input.value), date: val('#f-date') || dayKey(), distance: usesSets() ? null : parseNum(val('#f-distance')) };
    const burn = kcal(d, state.weights);
    $('#f-est', root).textContent = burn == null
      ? 'Ajoute une pesée pour estimer les calories.'
      : `≈ ${fmtNum(burn)} kcal estimées · MET ${fmtNum(metFor(d), 1)}`;
  };
  let touched = !!draft || !!slot;
  const keep = () => {
    if (entry || !touched) return;
    writeDraft({ type, intensity, duration: parseNum(input.value), distance: val('#f-distance'), load: val('#f-load'), date: val('#f-date'), title: val('#f-title'), note: val('#f-note'), exercises: exs, slot: slotId });
  };
  const changed = () => { touched = true; estimate(); keep(); };

  const hint = (name) => {
    const sets = lastSets(name);
    return sets ? `La dernière fois : ${sets.map(setText).join(', ')}` : '';
  };
  const names = [...records(state.workouts).values()].map((r) => r.name);
  const paintEx = () => {
    $('#f-pair', root).hidden = usesSets();
    exBox.innerHTML = !usesSets() ? '' : `
      <datalist id="ex-names">${names.map((n) => `<option value="${esc(n)}"></option>`).join('')}</datalist>
      ${exs.map((x, i) => `<div class="ex" data-i="${i}">
        <div class="ex-top"><input data-f="name" list="ex-names" maxlength="60" autocomplete="off" placeholder="Nom de l’exercice" aria-label="Nom de l’exercice" value="${esc(x.name)}"><button class="ex-x press" data-a="del-ex" aria-label="Retirer l’exercice">✕</button></div>
        <p class="ex-last">${esc(hint(x.name))}</p>
        ${x.sets.map((s, j) => `<div class="ex-set" data-j="${j}"><span>${j + 1}</span>
          <label><input data-f="reps" inputmode="numeric" autocomplete="off" placeholder="10" aria-label="Répétitions, série ${j + 1}" value="${esc(s.reps)}"><em>rép.</em></label>
          <label><input data-f="kg" inputmode="decimal" autocomplete="off" placeholder="–" aria-label="Charge, série ${j + 1}" value="${esc(s.kg)}"><em>kg</em></label>
          <button class="ex-x press" data-a="del-set" aria-label="Retirer la série ${j + 1}">✕</button></div>`).join('')}
        <div class="ex-btns"><button class="btn press" data-a="add-set">+ Série</button><button class="btn press" data-a="rest">Repos ${state.settings.rest} s</button></div>
      </div>`).join('')}
      <button class="btn btn-block ex-add press" data-a="add-ex">+ Exercice</button>`;
  };
  exBox.addEventListener('input', (e) => {
    const box = e.target.closest('.ex');
    const f = e.target.dataset.f;
    if (!box || !f) return;
    const x = exs[box.dataset.i];
    if (f === 'name') { x.name = e.target.value; $('.ex-last', box).textContent = hint(x.name); } else x.sets[e.target.closest('.ex-set').dataset.j][f] = e.target.value;
    changed();
  });
  // La charge saisie se recopie sur les séries suivantes encore vides.
  exBox.addEventListener('change', (e) => {
    if (e.target.dataset.f !== 'kg' || !e.target.value.trim()) return;
    const box = e.target.closest('.ex');
    const from = Number(e.target.closest('.ex-set').dataset.j);
    exs[box.dataset.i].sets.forEach((s, j) => {
      if (j <= from || s.kg.trim()) return;
      s.kg = e.target.value;
      box.querySelector(`[data-j="${j}"] [data-f="kg"]`).value = s.kg;
    });
    changed();
  });
  exBox.addEventListener('click', (e) => {
    const act = e.target.closest('[data-a]')?.dataset.a;
    if (!act) return;
    if (act === 'rest') { startRest(state.settings.rest); return; }
    const i = Number(e.target.closest('.ex')?.dataset.i);
    if (act === 'add-ex') exs.push({ name: '', sets: [{ reps: '10', kg: '' }] });
    if (act === 'del-ex') exs.splice(i, 1);
    if (act === 'add-set') exs[i].sets.push({ ...(exs[i].sets.at(-1) || { reps: '10', kg: '' }) });
    if (act === 'del-set') { exs[i].sets.splice(Number(e.target.closest('.ex-set').dataset.j), 1); if (!exs[i].sets.length) exs.splice(i, 1); }
    paintEx();
    changed();
    if (act === 'add-ex') $('.ex:last-of-type [data-f="name"]', exBox)?.focus();
  });

  chips.addEventListener('click', (e) => {
    const b = e.target.closest('.type-tile');
    if (!b) return;
    type = b.dataset.type;
    chips.querySelectorAll('.type-tile').forEach((c) => c.setAttribute('aria-pressed', String(c === b)));
    paintEx();
    changed();
  });
  bindSeg($('#f-intensity', root), intensity, (v) => { intensity = v; changed(); });
  ['#f-duration', '#f-distance', '#f-load', '#f-date', '#f-title', '#f-note'].forEach((s) => $(s, root).addEventListener('input', changed));
  const step = (d) => {
    const v = (parseNum(input.value) ?? initial) + d;
    input.value = String(Math.max(5, Math.round(v / 5) * 5));
    navigator.vibrate?.(4);
    changed();
  };
  paintEx();
  estimate();
  $('#d-minus', root).onclick = () => step(-5);
  $('#d-plus', root).onclick = () => step(5);
  if (draft) $('#f-reset', root).onclick = () => { writeDraft(null); workoutFormAgain(root, slot); };
  $('#f-save', root).onclick = async (e) => {
    const button = e.currentTarget;
    const duration = parseNum(input.value);
    const date = val('#f-date');
    const distRaw = usesSets() ? '' : val('#f-distance').trim();
    const loadRaw = val('#f-load').trim();
    const distance = distRaw ? parseNum(distRaw) : null;
    const load = loadRaw ? parseNum(loadRaw) : null;
    if (duration == null || duration < 1 || duration > 1440) return formError(root, 'Indique une durée entre 1 et 1 440 minutes.', input);
    if (distRaw && (distance == null || distance < 0)) return formError(root, 'La distance doit être un nombre.', $('#f-distance', root));
    if (loadRaw && (load == null || load < 0)) return formError(root, 'La charge doit être un nombre.', $('#f-load', root));
    if (!date) return formError(root, 'Choisis une date.', $('#f-date', root));
    for (const [i, x] of exs.entries()) {
      const box = exBox.querySelector(`.ex[data-i="${i}"]`);
      if (!x.name.trim()) return formError(root, 'Donne un nom à chaque exercice, ou retire-le.', box);
      if (x.sets.some((s) => !(parseNum(s.reps) >= 1 && parseNum(s.reps) <= 999))) return formError(root, `${x.name} : indique les répétitions de chaque série.`, box);
      if (x.sets.some((s) => s.kg.trim() && !(parseNum(s.kg) >= 0 && parseNum(s.kg) < 2000))) return formError(root, `${x.name} : une charge n’est pas valide.`, box);
    }
    const exercises = cleanExercises(exs.map((x) => ({ name: x.name, sets: x.sets.map((s) => ({ reps: parseNum(s.reps), kg: parseNum(s.kg) })) })));
    const base = {
      type, intensity, duration: Math.round(duration), distance: distance || null, load: load || null, date,
      title: val('#f-title').trim(), note: val('#f-note').trim(), exercises,
    };
    const rec = entry ? { ...strip(entry), ...base } : { id: db.newId(), createdAt: Date.now(), ...base };
    const won = entry ? [] : beaten(rec, state.workouts);
    if (!await commit('workouts', rec, button)) return undefined;
    if (!entry) writeDraft(null);
    if (won.length) setTimeout(() => showToast(won.length === 1 ? `Record : ${won[0].name}, ${setText(won[0])}` : `${won.length} records battus !`), 1300);
    return undefined;
  };
  if (entry) $('#f-delete', root).onclick = () => deleteEntry('workouts', entry);
}
function workoutFormAgain(root, slot) {
  const fresh = root.cloneNode(false);
  root.replaceWith(fresh);
  workoutForm(fresh, null, slot);
}

const strip = ({ kind, ...rest }) => rest;

async function commit(store, rec, button) {
  button.disabled = true;
  const list = state[store];
  const i = list.findIndex((r) => r.id === rec.id);
  try {
    await db.put(store, rec);
  } catch {
    button.disabled = false;
    showToast('Enregistrement impossible, réessaie');
    return false;
  }
  if (i >= 0) list[i] = rec; else list.push(rec);
  celebrate(button);
  return true;
}

function celebrate(button) {
  const success = $('#success');
  success.classList.add('show');
  navigator.vibrate?.([8, 40, 12]);
  const disc = $('.success-disc', success).getBoundingClientRect();
  setTimeout(() => confetti($('#confetti'), disc.left + disc.width / 2, disc.top + disc.height / 2), reduced() ? 0 : 140);
  setTimeout(() => {
    closeSheet();
    button.disabled = false;
    enterTab(state.tab);
  }, reduced() ? 500 : 1000);
}

async function deleteEntry(store, entry) {
  const rec = strip(entry);
  await db.remove(store, rec.id);
  if (rec.garminId) skipActivity(rec.garminId, true);
  state[store] = state[store].filter((r) => r.id !== rec.id);
  closeSheet();
  enterTab(state.tab);
  showToast('Entrée supprimée', 'Annuler', async () => {
    await db.put(store, rec);
    if (rec.garminId) skipActivity(rec.garminId, false);
    state[store].push(rec);
    enterTab(state.tab);
  });
}

function openEntry(kind, id) {
  const entry = (kind === 'weight' ? state.weights : state.workouts).find((r) => r.id === id);
  if (entry) openAdd(kind, entry);
}
document.addEventListener('click', (e) => {
  if (e.target.closest('#hist-more')) {
    state.histLimit += 60;
    renderHistory();
    return;
  }
  const row = e.target.closest('.row');
  if (row?.dataset.kind === 'workout') openWorkoutPage(row.dataset.id);
  else if (row) openEntry(row.dataset.kind, row.dataset.id);
});

$('#fab').addEventListener('click', () => openAdd('weight'));
$('#empty-add').addEventListener('click', () => openAdd('weight'));
$('#empty-demo').addEventListener('click', loadDemo);
$('#open-settings').addEventListener('click', openSettings);

/* ---------- Pages détaillées ---------- */
const pagesHost = $('#pages');
const pageStack = [];

function syncPageInert() {
  const open = pageStack.length > 0;
  views.inert = open;
  $('.dock').inert = open;
  pageStack.forEach((p, i) => {
    p.el.inert = i !== pageStack.length - 1;
    p.el.classList.toggle('covered', i !== pageStack.length - 1);
  });
}

function pushPage({ eyebrow, title, render }) {
  const el = document.createElement('section');
  el.className = 'page entering';
  el.setAttribute('aria-label', title);
  el.innerHTML = `
    <header class="page-head">
      <button class="icon-btn press page-back" aria-label="Retour"><svg viewBox="0 0 24 24"><path d="M14.5 5.5 8 12l6.5 6.5"/></svg></button>
      <div class="page-title"><p class="eyebrow">${esc(eyebrow)}</p><h1>${esc(title)}</h1></div>
    </header>
    <div class="page-body"></div>`;
  const page = { el, render, opener: document.activeElement };
  if (render($('.page-body', el), true) === false) return;
  $('.page-back', el).onclick = popPage;
  bindEdgeSwipe(el);
  pagesHost.append(el);
  pageStack.push(page);
  syncPageInert();
  void el.offsetWidth;
  el.classList.add('open');
  $('.page-back', el).focus({ preventScroll: true });
}

function popPage() {
  const page = pageStack.pop();
  if (!page) return;
  syncPageInert();
  page.el.classList.remove('open');
  page.el.style.removeProperty('--page-x');
  setTimeout(() => page.el.remove(), reduced() ? 0 : 340);
  if (page.opener?.isConnected) page.opener.focus({ preventScroll: true });
}

// Après un ajout, une modification ou une suppression.
function refreshPages() {
  [...pageStack].forEach((page) => {
    if (!pageStack.includes(page)) return;
    if (page.render($('.page-body', page.el), false) === false) {
      pageStack.splice(pageStack.indexOf(page), 1);
      page.el.remove();
    }
  });
  syncPageInert();
}

// Balayage depuis le bord gauche pour revenir en arrière.
function bindEdgeSwipe(el) {
  let id = null; let x0 = 0;
  el.addEventListener('pointerdown', (e) => {
    if (e.pointerType === 'touch' && e.clientX < 28) { id = e.pointerId; x0 = e.clientX; el.classList.add('dragging'); }
  });
  el.addEventListener('pointermove', (e) => {
    if (e.pointerId === id) el.style.setProperty('--page-x', `${Math.max(0, e.clientX - x0)}px`);
  });
  const end = (e) => {
    if (e.pointerId !== id) return;
    id = null;
    el.classList.remove('dragging');
    if (e.type === 'pointerup' && e.clientX - x0 > innerWidth * 0.3) popPage();
    else el.style.removeProperty('--page-x');
  };
  el.addEventListener('pointerup', end);
  el.addEventListener('pointercancel', end);
}

document.addEventListener('keydown', (e) => {
  if (e.key === 'Escape' && !sheet.classList.contains('open') && pageStack.length) popPage();
});

function setOdometer(el, text, roll) {
  new Odometer(el).set(text, { roll });
}

function openSessionsPage(from, to, label) {
  pushPage({
    eyebrow: label,
    title: 'Séances',
    render(body, first) {
      const list = allEntries().filter((e) => e.kind === 'workout' && e.date >= from && e.date <= to);
      if (!list.length) {
        body.innerHTML = '<article class="card"><p class="empty-line">Plus aucune séance sur cette période.</p></article>';
        return true;
      }
      const minutes = list.reduce((s, w) => s + w.duration, 0);
      const burns = list.map((w) => kcal(w, state.weights)).filter((v) => v != null);
      const byType = new Map();
      list.forEach((w) => {
        const key = hasSport(w.type) ? w.type : 'autre';
        const t = byType.get(key) || { count: 0, minutes: 0 };
        t.count += 1; t.minutes += w.duration;
        byType.set(key, t);
      });
      const types = [...byType.entries()].sort((a, b) => b[1].minutes - a[1].minutes);
      body.innerHTML = `
        <div class="stat-row page-stats rise">
          <div><p class="label">Séances</p><span class="num num-md" data-od="${fmtNum(list.length)}"></span></div>
          <div><p class="label">Minutes</p><span class="num num-md" data-od="${fmtNum(minutes)}"></span></div>
          <div><p class="label">≈ Kcal</p><span class="num num-md" data-od="${burns.length ? fmtNum(burns.reduce((a, b) => a + b, 0)) : '–'}"></span></div>
        </div>
        <article class="card rise" style="--i:1">
          <div class="card-head"><h2>Par sport</h2><span class="muted">minutes</span></div>
          <ul class="split">${types.map(([k, t], i) => `
            <li><span class="split-name"><span class="split-ico">${sportOf(k).svg}</span>${esc(sportOf(k).name)}<small>${fmtNum(t.count)} séance${t.count > 1 ? 's' : ''}</small></span>
            <b>${fmtNum(t.minutes)}</b>
            <span class="split-track"><i style="--p:${(t.minutes / types[0][1].minutes).toFixed(3)};--i:${i}"></i></span></li>`).join('')}</ul>
        </article>
        ${groupedHtml(list)}`;
      body.querySelectorAll('[data-od]').forEach((n) => setOdometer(n, n.dataset.od, first));
      return true;
    },
  });
}

const hoursText = (min) => (min / 60).toLocaleString('fr-FR', { maximumFractionDigits: 2 });
const paceText = (min, km) => {
  const total = Math.round((min / km) * 60);
  return `${Math.floor(total / 60)}:${String(total % 60).padStart(2, '0')}`;
};

function workoutCells(w, burn) {
  const cells = [[w.burn ? 'Calories' : '≈ Calories', burn != null ? fmtNum(burn) : '–', 'kcal']];
  if (!w.burn) cells.push(['Intensité', usesSpeed(w) ? 'Selon vitesse' : INTENSITIES[w.intensity] || INTENSITIES.mid, '']);
  if (w.distance) {
    cells.push(['Distance', fmtNum(w.distance, w.distance % 1 ? 1 : 0), 'km']);
    if (w.type === 'course' || w.type === 'marche') cells.push(['Allure', paceText(w.duration, w.distance), '/km']);
    else cells.push(['Vitesse', fmtNum(w.distance / (w.duration / 60), 1), 'km/h']);
  }
  if (w.hr) cells.push(['Cœur moyen', fmtNum(w.hr), 'bpm']);
  if (w.load) cells.push(['Charge', fmtNum(w.load, w.load % 1 ? 1 : 0), 'kg']);
  return cells;
}

function previousWorkout(w) {
  return state.workouts
    .filter((o) => o.id !== w.id && o.type === w.type && (o.date < w.date || (o.date === w.date && (o.createdAt || 0) < (w.createdAt || 0))))
    .sort((a, b) => (a.date === b.date ? (b.createdAt || 0) - (a.createdAt || 0) : a.date < b.date ? 1 : -1))[0];
}

function compareRows(w, prev) {
  const rows = [['Durée', w.duration - prev.duration, 'min', 0]];
  const a = kcal(w, state.weights);
  const b = kcal(prev, state.weights);
  if (a != null && b != null) rows.push(['Calories', a - b, 'kcal', 0]);
  if (w.distance && prev.distance) rows.push(['Distance', w.distance - prev.distance, 'km', 1]);
  if (w.load && prev.load) rows.push(['Charge', w.load - prev.load, 'kg', 1]);
  return rows.map(([name, d, unit, dec]) => `<li><span>${name}</span><b>${Math.abs(d) < 0.05 ? '=' : `${fmtSigned(d, dec)} ${unit}`}</b></li>`).join('');
}

function openWorkoutPage(id) {
  const initial = state.workouts.find((r) => r.id === id);
  if (!initial) return;
  const { name } = sportOf(initial.type);
  pushPage({
    eyebrow: longDate(initial.date),
    title: initial.title || name,
    render(body, first) {
      const w = state.workouts.find((r) => r.id === id);
      if (!w) return false;
      const burn = kcal(w, state.weights);
      const kg = weightOn(state.weights, w.date);
      const prev = previousWorkout(w);
      const icon = sportOf(w.type).svg;
      const vol = volume(w);
      body.innerHTML = `
        <article class="card detail-hero rise">
          <span class="detail-ico">${icon}</span>
          <p class="label">Durée</p>
          <div class="big-line"><span class="num num-xl" data-od="${fmtNum(w.duration)}"></span><span class="unit">min</span></div>
        </article>
        <div class="detail-grid rise" style="--i:1">${workoutCells(w, burn).map(([label, val, unit]) => `
          <div class="card detail-cell"><p class="label">${label}</p><p class="detail-val">${val}${unit ? ` <small>${unit}</small>` : ''}</p></div>`).join('')}</div>
        ${w.exercises?.length ? `<article class="card rise" style="--i:2">
          <div class="card-head"><h2>Exercices</h2>${vol ? `<span class="muted">${fmtNum(Math.round(vol))} kg soulevés</span>` : ''}</div>
          <ul class="ex-view">${w.exercises.map((x) => `<li><b>${esc(x.name)}</b><span>${x.sets.map((s) => `<i>${setText(s)}</i>`).join('')}</span></li>`).join('')}</ul>
        </article>` : ''}
        ${w.note ? `<article class="card rise" style="--i:2"><div class="card-head"><h2>Note</h2></div><p class="note-text">${esc(w.note)}</p></article>` : ''}
        ${burn != null && !w.burn ? `<article class="card rise" style="--i:2">
          <div class="card-head"><h2>Calcul des calories</h2></div>
          <p class="formula">${fmtNum(metFor(w), 1)} MET × ${fmtNum(kg, 1)} kg × ${hoursText(w.duration)} h</p>
          <p class="foot">Estimation moyenne, pas une mesure.</p>
        </article>` : ''}
        ${prev ? `<article class="card rise" style="--i:3">
          <div class="card-head"><h2>Séance précédente</h2></div>
          <ul class="rows">${rowHtml({ kind: 'workout', ...prev }, true)}</ul>
          <ul class="compare">${compareRows(w, prev)}</ul>
        </article>` : ''}
        <button class="btn btn-block press rise" style="--i:4" id="page-edit">Modifier la séance</button>`;
      $('#page-edit', body).onclick = () => openAdd('workout', state.workouts.find((r) => r.id === id));
      body.querySelectorAll('[data-od]').forEach((n) => setOdometer(n, n.dataset.od, first));
      return true;
    },
  });
}

$('#sport-more').addEventListener('click', () => {
  const { from, to, label } = rangeBounds(state.range);
  openSessionsPage(from, to, label);
});

/* ---------- Toast ---------- */
const toastEl = $('#toast');
let toastTimer;
function showToast(msg, action, onAction) {
  clearTimeout(toastTimer);
  toastEl.textContent = msg;
  if (action) {
    const b = document.createElement('button');
    b.textContent = action;
    b.onclick = () => { toastEl.classList.remove('show'); onAction(); };
    toastEl.append(b);
  }
  toastEl.classList.add('show');
  toastTimer = setTimeout(() => toastEl.classList.remove('show'), action ? 5000 : 2800);
}

/* ---------- Réglages, export, import ---------- */
function openSettings() {
  const s = state.settings;
  const hasDemo = state.weights.some((w) => w.demo) || state.workouts.some((w) => w.demo);
  openSheet((root) => {
    root.innerHTML = `
      <h2 class="sheet-title">Réglages</h2>
      <p class="set-title">Personnaliser</p>
      <div class="set-group">
        <button class="set-btn" data-page="openPlan">Mon planning</button>
        <button class="set-btn" data-page="openSports">Mes sports</button>
        <button class="set-btn" data-page="openHome">Écran d’accueil</button>
        <button class="set-btn" data-page="openMessages">Messages</button>
        <button class="set-btn" data-page="openGarmin">Montre Garmin</button>
      </div>
      <p class="set-title">Objectifs de la semaine</p>
      <div class="set-group">
        <div class="field"><label for="g-s">Séances</label><input id="g-s" inputmode="numeric" value="${s.goalSessions}"></div>
        <div class="field"><label for="g-m">Minutes</label><input id="g-m" inputmode="numeric" value="${s.goalMinutes}"></div>
        <div class="field"><label for="g-d">Jours actifs</label><input id="g-d" inputmode="numeric" value="${s.goalDays}"></div>
      </div>
      <p class="set-title">Objectif de poids</p>
      <div class="seg seg-solid" id="set-dir">
        <span class="seg-thumb"></span>
        <button class="press" data-value="lose">Perdre</button>
        <button class="press" data-value="keep">Maintenir</button>
        <button class="press" data-value="gain">Prendre</button>
      </div>
      <div class="set-group"><div class="field"><label for="g-w">Poids visé</label><input id="g-w" inputmode="decimal" placeholder="–" value="${s.targetWeight ? fmtNum(s.targetWeight, 1) : ''}"><em>kg</em></div></div>
      <p class="set-title">Compte à rebours</p>
      <div class="set-group">
        <div class="field"><label for="ev-n">Nom</label><input id="ev-n" maxlength="40" autocomplete="off" placeholder="Match, course…" value="${esc(s.event?.name || '')}"></div>
        <div class="field"><label for="ev-d">Date</label><input id="ev-d" type="date" value="${esc(s.event?.date || '')}"></div>
      </div>
      <p class="set-title">Séances de muscu</p>
      <div class="set-group"><div class="field"><label for="g-r">Repos entre les séries</label><input id="g-r" inputmode="numeric" value="${s.rest}"><em>s</em></div></div>
      <p class="set-title">Apparence</p>
      <div class="seg seg-solid" id="set-theme">
        <span class="seg-thumb"></span>
        <button class="press" data-value="dark">Sombre</button>
        <button class="press" data-value="light">Clair</button>
      </div>
      <div class="swatches" id="set-accent">${Object.entries(ACCENTS).map(([k, [n, hex]]) => `<button class="press" data-accent="${k}" aria-label="${n}" aria-pressed="${k === s.accent}" style="--sw:${hex}"></button>`).join('')}</div>
      <p class="set-title">Comprendre</p>
      <div class="set-group"><button class="set-btn" id="open-guide">Guide des calories</button></div>
      <p class="set-title">Mes données</p>
      <div class="set-group">
        <button class="set-btn" id="do-export">Exporter en JSON</button>
        <button class="set-btn" id="do-import">Importer un fichier JSON</button>
        ${hasDemo ? '<button class="set-btn" id="do-undemo">Retirer les données de démo</button>' : '<button class="set-btn" id="do-demo">Charger des données de démo</button>'}
        <button class="set-btn btn-danger" id="do-wipe">Tout effacer</button>
      </div>
      <p class="set-note">Tes données restent sur cet iPhone. Supprimer l’app de l’écran d’accueil les efface : exporte-les régulièrement.</p>`;
    const num = (id, key, min = 1, max = key === 'goalDays' ? 7 : 9999) => {
      $(id, root).addEventListener('change', (e) => {
        const v = Math.round(parseNum(e.target.value) ?? 0);
        if (v < min || v > max) { e.target.value = state.settings[key]; return; }
        e.target.value = v;
        saveSetting(key, v);
        if (state.tab === 0) renderToday(false);
      });
    };
    num('#g-s', 'goalSessions'); num('#g-m', 'goalMinutes'); num('#g-d', 'goalDays');
    num('#g-r', 'rest', 5, 900);
    $('#g-w', root).addEventListener('change', (e) => {
      const v = parseNum(e.target.value);
      const ok = v != null && v >= 20 && v <= 400;
      if (e.target.value.trim() && !ok) { showToast('Indique un poids entre 20 et 400 kg'); e.target.value = state.settings.targetWeight ? fmtNum(state.settings.targetWeight, 1) : ''; return; }
      saveSetting('targetWeight', ok ? Math.round(v * 10) / 10 : null);
      if (state.tab === 0) renderToday(false);
    });
    const saveEvent = () => {
      const name = $('#ev-n', root).value.trim();
      const date = $('#ev-d', root).value;
      saveSetting('event', date ? { name: name || 'Objectif', date } : null);
      if (state.tab === 0) renderEvent();
    };
    $('#ev-n', root).addEventListener('change', saveEvent);
    $('#ev-d', root).addEventListener('change', saveEvent);
    $('#set-accent', root).addEventListener('click', (e) => {
      const b = e.target.closest('button');
      if (!b) return;
      saveSetting('accent', b.dataset.accent);
      applyTheme();
      root.querySelectorAll('#set-accent button').forEach((x) => x.setAttribute('aria-pressed', String(x === b)));
    });
    root.querySelectorAll('[data-page]').forEach((b) => { b.onclick = () => { closeSheet(); pages[b.dataset.page](); }; });
    bindSeg($('#set-dir', root), s.direction, (v) => { saveSetting('direction', v); if (state.tab === 0) renderToday(false); });
    bindSeg($('#set-theme', root), s.theme, (v) => { saveSetting('theme', v); applyTheme(); });
    $('#open-guide', root).onclick = openGuide;
    $('#do-export', root).onclick = exportData;
    $('#do-import', root).onclick = () => $('#import-file').click();
    $('#do-wipe', root).onclick = wipeAll;
    if (hasDemo) $('#do-undemo', root).onclick = removeDemo;
    else $('#do-demo', root).onclick = loadDemo;
  });
}

function openGuide() {
  const last = currentWeight(state.weights);
  const kg = last ? last.value : 75;
  openSheet((root) => {
    root.innerHTML = `
      <h2 class="sheet-title">Guide des calories</h2>
      <p class="set-note guide-note">Calories brûlées par heure pour ${fmtNum(kg, 1)} kg${last ? '' : ' (poids d’exemple)'}, repos inclus.</p>
      <table class="guide">
        <thead><tr><th scope="col">Sport</th>${Object.values(INTENSITIES).map((n) => `<th scope="col">${n}</th>`).join('')}</tr></thead>
        <tbody>${activeSports().map(({ id, name: n }) => `<tr><th scope="row">${esc(n)}</th>${['low', 'mid', 'high'].map((i) => `<td>${fmtNum(Math.round((MET[id] || MET.autre)[i][0] * kg))}</td>`).join('')}</tr>`).join('')}</tbody>
      </table>
      <p class="set-note guide-note">Calcul : MET × poids (kg) × durée (h). Si tu saisis une distance en course, vélo ou marche, la vitesse réelle remplace l’intensité.</p>
      <p class="set-note guide-note">C’est une moyenne, pas une mesure : ton chiffre réel peut être assez différent. Valeurs issues du <a href="https://pacompendium.com/" target="_blank" rel="noopener">Compendium of Physical Activities 2024</a>, sauf pour les sports que tu as ajoutés (approximation).</p>`;
  });
}

async function exportData() {
  const payload = {
    app: 'elan', version: 2, exportedAt: new Date().toISOString(),
    weights: state.weights, workouts: state.workouts, settings: state.settings,
  };
  const name = `followsports-${dayKey()}.json`;
  const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
  await shareFile(blob, name);
}

async function shareFile(blob, name) {
  const file = new File([blob], name, { type: blob.type });
  if (navigator.canShare?.({ files: [file] })) {
    try {
      await navigator.share({ files: [file], title: name });
    } catch (err) {
      if (err.name !== 'AbortError') showToast('Partage impossible');
    }
    return;
  }
  const link = document.createElement('a');
  link.href = URL.createObjectURL(blob);
  link.download = name;
  link.click();
  setTimeout(() => URL.revokeObjectURL(link.href), 2000);
  showToast('Fichier exporté');
}

const validDay = (s) => typeof s === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(s) && !Number.isNaN(parseDay(s).getTime());
const posOrNull = (v) => (typeof v === 'number' && Number.isFinite(v) && v > 0 ? v : null);

function sanitizeWeight(r) {
  if (!r || typeof r.id !== 'string' || !validDay(r.date)) return null;
  if (typeof r.value !== 'number' || !(r.value >= 20 && r.value <= 400)) return null;
  return { id: r.id, date: r.date, value: r.value, createdAt: Number(r.createdAt) || parseDay(r.date).getTime(), ...(r.demo ? { demo: true } : {}) };
}
function sanitizeWorkout(r) {
  if (!r || typeof r.id !== 'string' || !validDay(r.date)) return null;
  if (typeof r.duration !== 'number' || !(r.duration >= 1 && r.duration <= 1440)) return null;
  const exercises = cleanExercises(r.exercises);
  const text = (v, max) => (typeof v === 'string' ? v.trim().slice(0, max) : '');
  return {
    ...(exercises.length ? { exercises } : {}),
    ...(text(r.title, 40) ? { title: text(r.title, 40) } : {}),
    ...(text(r.note, 500) ? { note: text(r.note, 500) } : {}),
    id: r.id, date: r.date, duration: r.duration, type: hasSport(r.type) ? r.type : 'autre',
    intensity: INTENSITIES[r.intensity] ? r.intensity : 'mid',
    distance: posOrNull(r.distance), load: posOrNull(r.load),
    ...(/^\d{1,20}$/.test(r.garminId) ? { garminId: String(r.garminId) } : {}),
    ...(posOrNull(r.burn) ? { burn: r.burn } : {}), ...(posOrNull(r.hr) ? { hr: r.hr } : {}),
    createdAt: Number(r.createdAt) || parseDay(r.date).getTime(), ...(r.demo ? { demo: true } : {}),
  };
}

$('#import-file').addEventListener('change', async (e) => {
  const file = e.target.files[0];
  e.target.value = '';
  if (!file) return;
  try {
    const data = JSON.parse(await file.text());
    if (data.app !== 'elan' || !Array.isArray(data.weights) || !Array.isArray(data.workouts)) throw new Error('format');
    const settings = cleanSettings(data.settings);
    if (settings.sports) {
      // Les sports déjà créés sur cet iPhone restent, sinon leurs séances perdraient leur nom.
      const ids = new Set(settings.sports.map((s) => s.id));
      settings.sports.push(...state.settings.sports.filter((s) => !ids.has(s.id)));
      setSports(settings.sports);
    }
    const weights = data.weights.map(sanitizeWeight).filter(Boolean);
    const workouts = data.workouts.map(sanitizeWorkout).filter(Boolean);
    await db.put('weights', ...weights);
    await db.put('workouts', ...workouts);
    await db.put('settings', ...Object.entries(settings).map(([key, value]) => ({ key, value })));
    await loadState();
    applyTheme();
    closeSheet();
    enterTab(state.tab);
    showToast(`${weights.length + workouts.length} entrées importées`);
  } catch {
    setSports(state.settings.sports);
    showToast('Ce fichier n’est pas un export FollowSports valide');
  }
});

async function loadDemo() {
  const { weights, workouts } = demoData(db.newId);
  await db.put('weights', ...weights);
  await db.put('workouts', ...workouts);
  await loadState();
  if (sheet.classList.contains('open')) closeSheet();
  enterTab(state.tab);
  showToast('Données de démo chargées');
}

async function removeDemo() {
  await db.remove('weights', ...state.weights.filter((w) => w.demo).map((w) => w.id));
  await db.remove('workouts', ...state.workouts.filter((w) => w.demo).map((w) => w.id));
  await loadState();
  closeSheet();
  enterTab(state.tab);
  showToast('Données de démo retirées');
}

async function wipeAll() {
  if (!confirm('Effacer toutes les pesées et séances ? Cette action est définitive.')) return;
  await db.clear('weights', 'workouts');
  await loadState();
  closeSheet();
  enterTab(state.tab);
  showToast('Données effacées');
}

/* ---------- Démarrage ---------- */
async function loadState() {
  const [weights, workouts, settings] = await Promise.all([db.getAll('weights'), db.getAll('workouts'), db.getAll('settings')]);
  state.weights = weights;
  state.workouts = workouts;
  state.settings = { ...DEFAULTS, ...cleanSettings(Object.fromEntries(settings.map((s) => [s.key, s.value]))) };
  setSports(state.settings.sports);
}

/* ---------- Garmin ---------- */
let syncing = null;
// Un seul appel à la fois, même si l'utilisateur appuie pendant la synchro automatique.
function syncGarmin() {
  syncing ??= (async () => {
    const list = await fetchGarmin();
    const recs = merge(list.map((a) => toWorkout(a, hasSport)), state.workouts, garminInfo().skip);
    if (recs.length) {
      await db.put('workouts', ...recs);
      const ids = new Set(recs.map((w) => w.id));
      state.workouts = [...state.workouts.filter((w) => !ids.has(w.id)), ...recs];
    }
    markSynced();
    return recs.length;
  })().finally(() => { syncing = null; });
  return syncing;
}
const busy = () => sheet.classList.contains('open') || pageStack.length > 0;
async function autoSync() {
  const { code, last } = garminInfo();
  if (!code || !navigator.onLine || Date.now() - (last || 0) < 30 * 6e4) return;
  try {
    const n = await syncGarmin();
    if (n && !busy()) { enterTab(state.tab); showToast(`${n} séance${n > 1 ? 's' : ''} Garmin ajoutée${n > 1 ? 's' : ''}`); }
  } catch { /* la page Garmin affiche l'erreur quand on synchronise à la main */ }
}

const pages = initPages({
  $, esc, state, db, saveSetting, pushPage, openSheet, closeSheet, showToast, shareFile, formError,
  refresh: () => enterTab(state.tab), syncGarmin,
});

// iOS 26 : une app installée peut recevoir une fenêtre plus courte que l'écran, d'où une bande noire en bas.
function fixViewport() {
  const standalone = navigator.standalone === true;
  const gap = standalone && innerHeight > innerWidth ? screen.height - innerHeight : 0;
  document.documentElement.style.setProperty('--gap-b', `${gap > 0 && gap <= 100 ? gap : 0}px`);
}

async function boot() {
  fixViewport();
  addEventListener('resize', fixViewport);
  installSpring();
  document.addEventListener('touchstart', () => {}, { passive: true }); // active :active sur iOS
  await loadState();
  applyTheme();
  goTab(0, { force: true });
  navigator.storage?.persist?.();
  autoSync();

  // Au retour dans l'app : la date a pu changer et les compteurs rejouent.
  let hiddenAt = 0;
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) { hiddenAt = Date.now(); return; }
    autoSync();
    if (Date.now() - hiddenAt > 60000 && !sheet.classList.contains('open')) enterTab(state.tab);
  });

  const isLocal = ['localhost', '127.0.0.1'].includes(location.hostname);
  if ('serviceWorker' in navigator && (!isLocal || location.search.includes('sw=1'))) {
    navigator.serviceWorker.register('sw.js').catch(() => {});
  }
}
boot();

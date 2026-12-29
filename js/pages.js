// Pages de personnalisation : planning, sports, accueil, messages.
import { BUILTIN, EFFORTS, ICONS, activeSports, allSports, setSports, sportOf } from './sports.js';
import { DAYS, ICS_WEEKS, TONES, buildIcs, parseProgram, programText, slotsOn, toneSample, weekday } from './coach.js';
import { CARDS, cleanCards } from './settings.js';
import { garminInfo, setCode } from './garmin.js';

const PLUS = '<span aria-hidden="true">+</span>';
const arrow = (d) => `<svg viewBox="0 0 24 24"><path d="${d}"/></svg>`;
const UP = arrow('M6 15l6-6 6 6');
const DOWN = arrow('M6 9l6 6 6-6');

// Modèle de départ, entièrement modifiable ensuite.
const TEMPLATE = [
  [1, 'Upper force', 'muscu', 'Développé couché haltères 4x6\nRowing incliné 4x8\nTractions supination 4x6\nFace pull 3x15'],
  [2, 'Bras et épaules', 'muscu', 'Curl haltères 3x10\nExtension triceps poulie 3x12\nÉlévations latérales 4x15'],
  [3, 'Football', 'football', ''],
  [5, 'Lower', 'muscu', 'Squat 4x8\nSoulevé de terre roumain 3x10\nFentes 3x10\nMollets 4x15'],
  [6, 'Upper volume', 'muscu', 'Développé incliné haltères 4x10\nTirage horizontal 4x12\nÉlévations latérales 4x15\nCurl marteau 3x12'],
];

export function initPages({ $, esc, state, db, saveSetting, pushPage, openSheet, closeSheet, showToast, shareFile, formError, refresh, syncGarmin }) {
  const finish = () => { closeSheet(); refresh(); };

  /* ---------- Planning ---------- */
  function openPlan() {
    pushPage({
      eyebrow: 'Chaque semaine',
      title: 'Mon planning',
      render(body) {
        const { plan, lead } = state.settings;
        body.innerHTML = `
          ${plan.length ? '' : '<article class="card"><p class="empty-line">Ajoute tes séances jour par jour, ou pars d’un modèle à modifier : 4 séances de muscu et un foot.</p><button class="btn btn-primary btn-block press" id="plan-model">Partir du modèle</button></article>'}
          ${DAYS.map((d, i) => `<article class="card day${i === weekday(new Date()) ? ' today' : ''}">
            <div class="day-head"><h2>${d}</h2><button class="add-round press" data-add="${i}" aria-label="Ajouter une séance le ${d.toLowerCase()}">${PLUS}</button></div>
            ${slotsOn(plan, i).length ? `<ul class="rows">${slotsOn(plan, i).map((s) => `<li><button class="row press" data-slot="${esc(s.id)}">
              <span class="row-ico">${sportOf(s.sport).svg}</span><span class="row-main"><span class="row-title">${esc(s.title)}</span>${s.program.length ? `<span class="row-sub">${esc(s.program.map((p) => p.name).join(', '))}</span>` : ''}</span>
              <span class="row-val">${s.time ? s.time.replace(':', ' h ') : ''}</span></button></li>`).join('')}</ul>` : ''}</article>`).join('')}
          ${plan.length ? `<article class="card"><div class="card-head"><h2>Rappels sur l’iPhone</h2></div>
            <p class="set-note">Ajoute ${ICS_WEEKS} semaines de séances à ton calendrier, avec un titre marrant et une alerte avant chacune. Si tu changes ton planning ensuite, supprime les anciens événements avant de recommencer.</p>
            <div class="field"><label for="p-lead">Alerte avant</label><input id="p-lead" inputmode="numeric" value="${lead}"><em>min</em></div>
            <button class="btn btn-block press" id="plan-ics">Ajouter au calendrier</button></article>` : ''}`;
        const model = $('#plan-model', body);
        if (model) model.onclick = async () => {
          await saveSetting('plan', TEMPLATE.map(([day, title, sport, text]) => ({ id: db.newId(), day, title, sport, time: '18:30', program: parseProgram(text) })));
          refresh();
        };
        body.onclick = (e) => {
          const add = e.target.closest('[data-add]');
          const row = e.target.closest('[data-slot]');
          if (add) editSlot(null, Number(add.dataset.add));
          if (row) editSlot(plan.find((s) => s.id === row.dataset.slot));
        };
        if (plan.length) {
          $('#p-lead', body).onchange = (e) => {
            const v = parseInt(e.target.value, 10);
            if (v >= 0 && v <= 1440) saveSetting('lead', v); else e.target.value = state.settings.lead;
          };
          $('#plan-ics', body).onclick = async () => {
            const { text, count } = buildIcs({ plan: state.settings.plan, tone: state.settings.tone, lead: state.settings.lead });
            if (!count) { showToast('Mets une heure à tes séances d’abord'); return; }
            await shareFile(new Blob([text], { type: 'text/calendar' }), 'followsports.ics');
          };
        }
        return true;
      },
    });
  }

  function editSlot(slot, day = 0) {
    const s = slot || { title: '', sport: activeSports()[0]?.id || 'autre', day, time: '18:30', program: [] };
    const options = activeSports();
    if (!options.some((o) => o.id === s.sport)) options.push(sportOf(s.sport));
    openSheet((root) => {
      root.innerHTML = `
        <h2 class="sheet-title">${slot ? 'Modifier la séance' : 'Nouvelle séance'}</h2>
        <div class="field"><label for="s-title">Nom</label><input id="s-title" maxlength="40" autocomplete="off" placeholder="Upper, foot…" value="${esc(s.title)}"></div>
        <div class="field"><label for="s-sport">Sport</label><select id="s-sport">${options.map((o) => `<option value="${esc(o.id)}"${o.id === s.sport ? ' selected' : ''}>${esc(o.name)}</option>`).join('')}</select></div>
        <div class="field"><label for="s-day">Jour</label><select id="s-day">${DAYS.map((d, i) => `<option value="${i}"${i === s.day ? ' selected' : ''}>${d}</option>`).join('')}</select></div>
        <div class="field"><label for="s-time">Heure</label><input id="s-time" type="time" value="${esc(s.time)}"></div>
        <label class="area-label" for="s-prog">Exercices, un par ligne (facultatif)</label>
        <textarea class="area" id="s-prog" rows="5" placeholder="Développé couché 4x8&#10;Rowing 4x10">${esc(programText(s.program))}</textarea>
        <p class="form-error" role="alert"></p>
        <button class="btn btn-primary btn-block press" id="s-save">Enregistrer</button>
        ${slot ? '<button class="btn btn-block btn-danger press" id="s-del">Supprimer</button>' : ''}`;
      $('#s-save', root).onclick = async () => {
        const sport = $('#s-sport', root).value;
        const next = {
          id: slot?.id || db.newId(), day: Number($('#s-day', root).value), sport, time: $('#s-time', root).value,
          title: $('#s-title', root).value.trim() || sportOf(sport).name, program: parseProgram($('#s-prog', root).value),
        };
        const { plan } = state.settings;
        await saveSetting('plan', slot ? plan.map((x) => (x.id === slot.id ? next : x)) : [...plan, next]);
        finish();
      };
      if (slot) $('#s-del', root).onclick = async () => {
        await saveSetting('plan', state.settings.plan.filter((x) => x.id !== slot.id));
        finish();
        showToast('Séance retirée du planning');
      };
    });
  }

  /* ---------- Sports ---------- */
  async function saveSports(list) {
    await saveSetting('sports', list);
    setSports(list);
  }
  const move = (list, i, d) => { const l = [...list]; [l[i], l[i + d]] = [l[i + d], l[i]]; return l; };
  const orderRow = (i, n, main, label, on, off) => `<li class="${on ? '' : 'off'}" data-i="${i}">${main}
    <button class="mini press" data-m="-1" aria-label="Monter ${label}"${i === 0 ? ' disabled' : ''}>${UP}</button>
    <button class="mini press" data-m="1" aria-label="Descendre ${label}"${i === n - 1 ? ' disabled' : ''}>${DOWN}</button>
    <button class="switch" role="switch" aria-checked="${on}" aria-label="Afficher ${label}"${off || ''}></button></li>`;

  function openSports() {
    pushPage({
      eyebrow: 'Personnaliser',
      title: 'Mes sports',
      render(body) {
        const list = allSports();
        body.innerHTML = `
          <article class="card"><ul class="order">${list.map((s, i) => orderRow(i, list.length, `<button class="row press" style="flex:1;min-width:0;padding:4px 0" data-edit="1"><span class="row-ico">${sportOf(s.id).svg}</span><span class="row-title">${esc(s.name)}</span></button>`, esc(s.name), !s.off)).join('')}</ul></article>
          <button class="btn btn-primary btn-block press" id="sp-add">Ajouter un sport</button>
          <p class="set-note">Touche un sport pour changer son nom ou son icône. Un sport masqué reste dans ton historique.</p>`;
        $('#sp-add', body).onclick = () => editSport(null);
        $('.order', body).onclick = async (e) => {
          const li = e.target.closest('li');
          if (!li) return;
          const i = Number(li.dataset.i);
          const m = e.target.closest('[data-m]');
          if (m) await saveSports(move(list, i, Number(m.dataset.m)));
          else if (e.target.closest('.switch')) {
            if (!list[i].off && activeSports().length === 1) { showToast('Garde au moins un sport'); return; }
            await saveSports(list.map((s, k) => (k === i ? { ...s, off: !s.off } : s)));
          } else { if (e.target.closest('[data-edit]')) editSport(list[i]); return; }
          refresh();
        };
        return true;
      },
    });
  }

  function editSport(sport) {
    const s = sport || { name: '', icon: 'autre', effort: 'mid' };
    const custom = !sport || !BUILTIN.has(sport.id);
    let { icon } = s;
    openSheet((root) => {
      root.innerHTML = `
        <h2 class="sheet-title">${sport ? 'Modifier le sport' : 'Nouveau sport'}</h2>
        <div class="field"><label for="sp-name">Nom</label><input id="sp-name" maxlength="24" autocomplete="off" placeholder="Padel, boxe…" value="${esc(s.name)}"></div>
        <p class="area-label">Icône</p>
        <div class="icon-grid">${Object.entries(ICONS).map(([k, v]) => `<button class="press" data-icon="${k}" aria-label="Icône ${k}" aria-pressed="${k === icon}">${v}</button>`).join('')}</div>
        ${custom ? `<div class="field"><label for="sp-effort">Effort, pour les calories</label><select id="sp-effort">${Object.entries(EFFORTS).map(([k, [n]]) => `<option value="${k}"${k === s.effort ? ' selected' : ''}>${n}</option>`).join('')}</select></div>` : ''}
        <div class="field"><label for="sp-sets">Noter les séries</label><select id="sp-sets"><option value="">Non</option><option value="1"${s.sets ? ' selected' : ''}>Oui</option></select></div>
        <p class="form-error" role="alert"></p>
        <button class="btn btn-primary btn-block press" id="sp-save">Enregistrer</button>`;
      $('.icon-grid', root).onclick = (e) => {
        const b = e.target.closest('button');
        if (!b) return;
        icon = b.dataset.icon;
        root.querySelectorAll('[data-icon]').forEach((x) => x.setAttribute('aria-pressed', String(x === b)));
      };
      $('#sp-save', root).onclick = async () => {
        const name = $('#sp-name', root).value.trim();
        if (!name) { formError(root, 'Donne un nom à ce sport.', $('#sp-name', root)); return; }
        const next = { id: sport?.id || db.newId(), name, icon };
        if ($('#sp-sets', root).value) next.sets = true;
        if (sport?.off) next.off = true;
        if (custom) next.effort = $('#sp-effort', root).value;
        const list = allSports();
        await saveSports(sport ? list.map((x) => (x.id === sport.id ? next : x)) : [next, ...list]);
        finish();
      };
    });
  }

  /* ---------- Accueil ---------- */
  function openHome() {
    pushPage({
      eyebrow: 'Personnaliser',
      title: 'Écran d’accueil',
      render(body) {
        const cards = cleanCards(state.settings.cards);
        body.innerHTML = `<article class="card"><ul class="order">${cards.map((c, i) => orderRow(i, cards.length, `<span class="row-title">${CARDS[c.id]}</span>`, CARDS[c.id], c.on)).join('')}</ul></article>
          <p class="set-note">Le compte à rebours apparaît quand tu as choisi une date dans les réglages.</p>`;
        $('.order', body).onclick = async (e) => {
          const li = e.target.closest('li');
          const m = e.target.closest('[data-m]');
          if (!li || !(m || e.target.closest('.switch'))) return;
          const i = Number(li.dataset.i);
          await saveSetting('cards', m ? move(cards, i, Number(m.dataset.m)) : cards.map((c, k) => (k === i ? { ...c, on: !c.on } : c)));
          refresh();
        };
        return true;
      },
    });
  }

  /* ---------- Messages ---------- */
  function openMessages() {
    pushPage({
      eyebrow: 'Personnaliser',
      title: 'Messages',
      render(body) {
        const { tone, own } = state.settings;
        const all = { ...TONES, off: 'Aucun' };
        body.innerHTML = `
          <div class="seg seg-solid" style="--n:4;--idx:${Object.keys(all).indexOf(tone)}" id="m-tone"><span class="seg-thumb"></span>${Object.entries(all).map(([k, n]) => `<button class="press" data-value="${k}" aria-selected="${k === tone}">${n}</button>`).join('')}</div>
          ${tone === 'off' ? '' : `<article class="card"><p class="label">Exemple</p><p class="coach-text">${esc(toneSample(tone))}</p></article>`}
          <label class="area-label" for="m-own">Tes propres messages, un par ligne</label>
          <textarea class="area" id="m-own" rows="6" placeholder="Allez, encore une !">${esc(own.join('\n'))}</textarea>
          <button class="btn btn-primary btn-block press" id="m-save">Enregistrer mes messages</button>
          <p class="set-note">Écris {n} pour le nombre de jours sans sport, et {seance} pour ta prochaine séance.</p>`;
        const read = () => $('#m-own', body).value.split('\n').map((l) => l.trim().slice(0, 140)).filter(Boolean).slice(0, 50);
        $('#m-tone', body).onclick = async (e) => {
          const v = e.target.closest('button')?.dataset.value;
          if (!v || v === tone) return;
          await saveSetting('own', read());
          await saveSetting('tone', v);
          refresh();
        };
        $('#m-save', body).onclick = async () => { await saveSetting('own', read()); refresh(); showToast('Messages enregistrés'); };
        return true;
      },
    });
  }

  /* ---------- Garmin ---------- */
  function openGarmin() {
    pushPage({
      eyebrow: 'Synchronisation',
      title: 'Montre Garmin',
      render(body) {
        const { code, last } = garminInfo();
        const when = last ? new Date(last).toLocaleString('fr-FR', { day: 'numeric', month: 'long', hour: '2-digit', minute: '2-digit' }) : 'jamais';
        body.innerHTML = `
          <article class="card"><p class="label">Dernière synchro</p><p class="coach-text">${esc(when)}</p></article>
          <div class="field"><label for="g-code">Code d’accès</label><input id="g-code" type="password" autocomplete="off" placeholder="APP_CODE" value="${esc(code || '')}"></div>
          <p class="form-error" role="alert"></p>
          <button class="btn btn-primary btn-block press" id="g-sync">Synchroniser</button>
          <p class="set-note">Entre ici le code APP_CODE choisi dans Vercel, jamais ta clé Garmin. Ensuite, tes séances arrivent à l’ouverture de l’app. Une séance déjà notée le même jour, dans le même sport, est complétée avec les données de la montre.</p>
          ${code ? '<button class="btn btn-block btn-danger press" id="g-off">Déconnecter</button>' : ''}`;
        $('#g-sync', body).onclick = async (e) => {
          const button = e.currentTarget;
          const value = $('#g-code', body).value.trim();
          if (!value) { formError(body, 'Entre ton code d’accès.', $('#g-code', body)); return; }
          if (value !== code) setCode(value);
          button.disabled = true;
          button.textContent = 'Synchronisation…';
          try {
            const n = await syncGarmin();
            refresh();
            showToast(n ? `${n} séance${n > 1 ? 's' : ''} mise${n > 1 ? 's' : ''} à jour` : 'Rien de nouveau');
          } catch (err) {
            button.disabled = false;
            button.textContent = 'Synchroniser';
            formError(body, `${err.message}.`);
          }
        };
        if (code) $('#g-off', body).onclick = () => { setCode(''); refresh(); showToast('Garmin déconnecté'); };
        return true;
      },
    });
  }

  return { openPlan, openSports, openHome, openMessages, openGarmin };
}

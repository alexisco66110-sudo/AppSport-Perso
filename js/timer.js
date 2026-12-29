// Minuteur de repos flottant. Il se base sur l'heure de fin : il reste juste si l'app passe en arrière-plan.
let audio; let endAt = 0; let tick; let el; let lock;

function beep() {
  if (!audio) return;
  [0, 0.22, 0.44].forEach((t, i) => {
    const o = audio.createOscillator();
    const g = audio.createGain();
    o.frequency.value = i === 2 ? 1175 : 880;
    g.gain.setValueAtTime(0.25, audio.currentTime + t);
    g.gain.exponentialRampToValueAtTime(0.001, audio.currentTime + t + 0.18);
    o.connect(g).connect(audio.destination);
    o.start(audio.currentTime + t); o.stop(audio.currentTime + t + 0.2);
  });
}
const clock = (s) => `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;

export function stopRest() {
  clearInterval(tick);
  endAt = 0;
  el?.classList.remove('show', 'over');
  lock?.release?.().catch(() => {});
  lock = null;
}
export function startRest(seconds) {
  el ??= document.getElementById('rest');
  // iOS n'autorise le son qu'après un appui : le contexte est créé ici.
  try { audio ??= new (window.AudioContext || window.webkitAudioContext)(); audio.resume(); } catch { audio = null; }
  navigator.wakeLock?.request('screen').then((l) => { if (endAt) lock = l; else l.release(); }).catch(() => {});
  clearInterval(tick);
  endAt = Date.now() + seconds * 1000;
  el.innerHTML = '<span class="rest-label">Repos</span><b role="timer"></b><button class="press" data-r="more">+15 s</button><button class="press" data-r="stop" aria-label="Arrêter le repos">✕</button>';
  const out = el.querySelector('b');
  el.onclick = (e) => {
    const r = e.target.closest('button')?.dataset.r;
    if (r === 'stop') stopRest();
    if (r === 'more') { endAt = Math.max(endAt, Date.now()) + 15000; el.classList.remove('over'); paint(); }
  };
  let rung = false;
  function paint() {
    const left = Math.ceil((endAt - Date.now()) / 1000);
    if (left > 0) { rung = false; out.textContent = clock(left); return; }
    out.textContent = 'Go !';
    el.classList.add('over');
    if (!rung) { rung = true; beep(); navigator.vibrate?.([80, 60, 80]); }
    if (left < -8) stopRest();
  }
  el.classList.remove('over');
  el.classList.add('show');
  paint();
  tick = setInterval(paint, 250);
}

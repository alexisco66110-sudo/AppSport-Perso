// Sports modifiables : liste par défaut, icônes et niveaux d'effort des sports ajoutés.
import { MET } from './calories.js';

const svg = (d) => `<svg viewBox="0 0 24 24">${d}</svg>`;
export const ICONS = {
  course: svg('<circle cx="14.5" cy="4.5" r="1.8"/><path d="M6 11l3.5-3.5 4 1.5-2.5 5 3.5 2.5V21"/><path d="M11 14.5 9 18H5"/><path d="M13.5 9l2.5 3H20"/>'),
  muscu: svg('<path d="M8 8v8M16 8v8M8 12h8M4.5 9.5v5M19.5 9.5v5"/>'),
  kickboxing: svg('<path d="M7 20v-4.5C5.2 14 4.5 12 4.5 10A5.5 5.5 0 0 1 10 4.5h3A5.5 5.5 0 0 1 18.5 10c0 2.5-1 4-2.5 5.5V20z"/><path d="M7 17.5h9M4.5 10.5c2 .2 3.5 1 4 3"/>'),
  football: svg('<circle cx="12" cy="12" r="8.5"/><path d="M12 8.2l3.6 2.6-1.4 4.3H9.8l-1.4-4.3z"/><path d="M12 8.2V3.5M15.6 10.8l4.4-1.5M14.2 15.1l2.7 3.8M9.8 15.1l-2.7 3.8M8.4 10.8 4 9.3"/>'),
  velo: svg('<circle cx="6" cy="16.5" r="3.5"/><circle cx="18" cy="16.5" r="3.5"/><path d="M6 16.5 9.5 9.5h6L18 16.5M9.5 9.5l3 7H6M15.5 9.5 15 6.5h-2.5"/>'),
  natation: svg('<circle cx="16.5" cy="7" r="1.8"/><path d="M5 12l5-3.5 3 2.5"/><path d="M3 16c1.5 0 1.5 1 3 1s1.5-1 3-1 1.5 1 3 1 1.5-1 3-1 1.5 1 3 1"/>'),
  marche: svg('<circle cx="12.5" cy="4.5" r="1.8"/><path d="M12 8.5 9 11v3.5M12 8.5l1 5.5-2.5 7M13 14l3 7M12.5 9l3.5 3"/>'),
  yoga: svg('<circle cx="12" cy="5" r="1.8"/><path d="M12 8.5V14M12 9.5 7 13M12 9.5l5 3.5M12 14l-6.5 5h13z"/>'),
  hiit: svg('<path d="M13 3 5.5 13.5H11l-1 7.5 8-11h-5.5z"/>'),
  raquette: svg('<ellipse cx="14.5" cy="8.5" rx="5" ry="5.8" transform="rotate(40 14.5 8.5)"/><path d="M10.5 13.2 4.5 20"/><circle cx="19" cy="18" r="1.6"/>'),
  montagne: svg('<path d="M3 19 9.5 7l4 7 2-3L21 19z"/><path d="M7.8 10.2l1.7 1.3 1.6-1.4"/>'),
  coeur: svg('<path d="M12 19.5S4 14.8 4 9.3A4.3 4.3 0 0 1 12 7a4.3 4.3 0 0 1 8 2.3c0 5.5-8 10.2-8 10.2z"/>'),
  chrono: svg('<circle cx="12" cy="13.5" r="7"/><path d="M12 13.5V9.5M10 3.5h4M12 3.5v3"/>'),
  autre: svg('<path d="M12 4l2 5.5 5.5 2-5.5 2L12 19l-2-5.5-5.5-2 5.5-2z"/>'),
};

export const DEFAULT_SPORTS = [
  { id: 'muscu', name: 'Muscu', icon: 'muscu', sets: true },
  { id: 'football', name: 'Football', icon: 'football' },
  { id: 'kickboxing', name: 'Kick boxing', icon: 'kickboxing' },
  { id: 'course', name: 'Course', icon: 'course' },
  { id: 'velo', name: 'Vélo', icon: 'velo' },
  { id: 'natation', name: 'Natation', icon: 'natation' },
  { id: 'marche', name: 'Marche', icon: 'marche' },
  { id: 'yoga', name: 'Yoga', icon: 'yoga' },
  { id: 'hiit', name: 'HIIT', icon: 'hiit' },
  { id: 'autre', name: 'Autre', icon: 'autre' },
];
export const BUILTIN = new Set(DEFAULT_SPORTS.map((s) => s.id));

// Dépense approximative d'un sport ajouté à la main (MET léger, modéré, intense).
export const EFFORTS = { soft: ['Doux', [2.5, 3.5, 5]], mid: ['Moyen', [4, 6, 8]], hard: ['Costaud', [6, 8, 10.5]] };

let list = DEFAULT_SPORTS;
export function setSports(sports) {
  list = sports?.length ? sports : DEFAULT_SPORTS;
  list.forEach((s) => {
    if (BUILTIN.has(s.id)) return;
    const [low, mid, high] = (EFFORTS[s.effort] || EFFORTS.mid)[1];
    MET[s.id] = { low: [low], mid: [mid], high: [high] };
  });
}
export const allSports = () => list;
export const activeSports = () => list.filter((s) => !s.off);
export const hasSport = (id) => list.some((s) => s.id === id);
export function sportOf(id) {
  const s = list.find((x) => x.id === id) || list.find((x) => x.id === 'autre') || DEFAULT_SPORTS[9];
  return { ...s, svg: ICONS[s.icon] || ICONS.autre };
}

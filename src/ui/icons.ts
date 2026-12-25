/**
 * Original engraved icon set for Tabletop Realms.
 * Single colour (currentColor), 24×24 viewBox, ~1.7px line weight with the occasional solid accent —
 * drawn to read like the stamped glyphs on a deluxe board game's tokens.
 */

const p = (d: string, extra = ''): string => `<path d="${d}"${extra}/>`;
const f = (d: string): string => `<path d="${d}" fill="currentColor" stroke="none"/>`;
const soft = (d: string): string => p(d, ' opacity=".55"');
const ring = (cx: number, cy: number, r: number, extra = ''): string => `<circle cx="${cx}" cy="${cy}" r="${r}"${extra}/>`;
const dot = (cx: number, cy: number, r = 1.1): string => `<circle cx="${cx}" cy="${cy}" r="${r}" fill="currentColor" stroke="none"/>`;
const oval = (cx: number, cy: number, rx: number, ry: number, extra = ''): string => `<ellipse cx="${cx}" cy="${cy}" rx="${rx}" ry="${ry}"${extra}/>`;

const SHIELD = 'M12 3l7.5 2.6v5.9c0 4.6-3 8-7.5 9.5-4.5-1.5-7.5-4.9-7.5-9.5V5.6z';
const HEX = 'M12 2.8l8 4.6v9.2l-8 4.6-8-4.6V7.4z';

const ICONS: Record<string, string> = {
  // ───────────── abilities ─────────────
  sword: p('M20 4l-.6 3.8-8.9 8.9-3.2-3.2 8.9-8.9z') + soft('M17.4 6.6L9.9 14.1') + p('M5.5 11.5l7 7M8 16l-3 3') + dot(4.1, 19.9, 1.3),
  'shield-bash': p('M10 4l6 2.1v5.4c0 3.8-2.4 6.6-6 8-3.6-1.4-6-4.2-6-8V6.1z') + soft('M10 7.5v8.5') + p('M19 8l2.5-1.5M19.6 12H22M19 16l2.5 1.5'),
  guard: p(SHIELD) + p('M8.5 9.3l3.5 2.6 3.5-2.6M8.5 13l3.5 2.6 3.5-2.6'),
  charge: p('M3 12h12M10.5 6l6.5 6-6.5 6M3 8h4M3 16h4M21 5v14'),
  bolt: p('M13.5 2.5L5.5 13.5H11l-1.5 8L18 10h-5.5z'),
  fire: p('M12 2.5c1 3.5 5.5 6 5.5 11.5a5.5 5.5 0 0 1-11 0c0-2.2 1-3.8 2.2-5 .3 1.8 1.2 2.8 2.3 3 .2-3.5-.5-6.5 1-9.5z') + soft('M12 20c-1.4 0-2.3-1-2.3-2.3 0-1.4 1.3-2.1 2.3-3.6 1 1.5 2.3 2.2 2.3 3.6 0 1.3-.9 2.3-2.3 2.3z'),
  frost: p('M12 2.5v19M3.8 7.25l16.4 9.5M20.2 7.25L3.8 16.75') + p('M9.8 4.6L12 6.8l2.2-2.2M9.8 19.4L12 17.2l2.2 2.2M17.3 6.4l-.8 3 3 .8M19.5 13.8l-3 .8.8 3M6.7 6.4l.8 3-3 .8M4.5 13.8l3 .8-.8 3'),
  barrier: p(HEX) + soft('M12 7.6l3.8 2.2v4.4L12 16.4l-3.8-2.2V9.8z') + p('M12 2.8v4.8M4 7.4l4.2 2.4M20 7.4l-4.2 2.4M12 16.4v4.8'),
  arrow: p('M5.5 18.5L19 5M13.5 5H19v5.5M8 16H4.5M8 16v3.5M10.8 13.2H7.3M10.8 13.2v3.5'),
  pierce: p('M2.5 12h18M17.5 8.5L21 12l-3.5 3.5') + oval(7.5, 12, 2, 5.6) + oval(13, 12, 1.6, 4.2, ' opacity=".6"'),
  step: p('M4 17.5c1-5.5 5-9 12.5-9M12.5 4.5l4.5 4-4.5 4') + soft('M8 20.5c.6-2.2 1.8-4 3.5-5.5') + dot(18.5, 15.5, 1) + dot(15.5, 18.5, 1),
  multishot: p('M5 19L19 5M15 5h4v4M5 19l4.5-13M7 8.3l2.5-2.3 2.2 2.6M5 19l13-4.5M15.7 17l2.3-2.5-2.6-2.2'),
  heal: p('M9.5 4h5v5.5H20v5h-5.5V20h-5v-5.5H4v-5h5.5z'),
  bless: oval(12, 4.8, 5, 1.8) + p('M12 8.5l1.6 4 4.4 1.5-4.4 1.5-1.6 4-1.6-4L6 14l4.4-1.5z'),
  radiant: ring(12, 10, 3.2) + p('M12 2.5V5M5.6 4.6l1.8 1.8M18.4 4.6l-1.8 1.8M3.5 10H6M18 10h2.5M7.3 14.7l-1.8 1.8M16.7 14.7l1.8 1.8M12 15v6.5'),
  restore: ring(12, 12, 9, ' stroke-dasharray="4.2 2.9"') + p('M12 8v8M8 12h8'),
  // enemy abilities
  dagger: p('M12 2.5c1.6 3 2.3 6.5 2.3 11h-4.6c0-4.5.7-8 2.3-11zM8 13.5h8M12 13.5V19') + dot(12, 20.4, 1.3),
  javelin: p('M3.5 20.5L16 8M14.5 4.5l5.5-1-1 5.5-3.3.3zM6 14l-2.5-.5M10 18l.5 2.5'),
  axe: p('M5 20.5L15.5 6.5M12.3 6.3c2.5-3 6.5-3 8.7-.3.3 3.7-1.8 6.6-5.3 7.5z'),
  howl: p('M3 7l7 5-7 5M3 7c1.5 3 1.5 7 0 10') + p('M13 7.5l1.5 2.2L13 12l1.5 2.3L13 16.5M17.5 5l2 3.5-2 3.5 2 3.5-2 3.5'),
  thorn: p('M4.5 20.5c1.5-5.5 3.5-9 9-11 2.6-1 4.6-2.8 5.5-6') + f('M7.2 14.8L3.5 12.3l4.9.3zM10.8 11L10 6.5l3 3.4zM15.3 8.8l4.2 2.4-5-.2zM8.5 16.3l3.3 3.2-4.2-1.1z'),
  root: p('M12 3v8M12 11c0 4-5 4-6 9.5M12 11c0 4 5 4 6 9.5M12 13v8.5') + soft('M8.8 15.2c-2-.2-3.6.6-4.8 2M15.2 15.2c2-.2 3.6.6 4.8 2'),
  fist: p('M6 9.5a2.5 2.5 0 0 1 2.5-2.5h7a2.5 2.5 0 0 1 2.5 2.5V14a5.5 5.5 0 0 1-5.5 5.5h-2A4.5 4.5 0 0 1 6 15zM10 7v5M14 7v5M6 12h8.5a1.8 1.8 0 0 1 1.8 1.8') + soft('M4 4.5l1.5 1.5M12 2.5v2M20 4.5L18.5 6'),
  beam: ring(6, 12, 3.2) + dot(6, 12, 1) + p('M10.5 12H22M10 9.5L21 6.5M10 14.5l11 3'),
  quake: p('M2 14h6l2-3.5 3 6.5 2-4.5 1.5 1.5H22M12 3v4M6.5 5l2 3M17.5 5l-2 3') + soft('M5 18h3M11 20.5h2M16 18h3'),
  stun: p('M11 12a1 1 0 1 0 2 0 3 3 0 1 0-6 0 5 5 0 1 0 10 0 7 7 0 1 0-14 0') + p('M19.5 3.5v3M18 5h3'),
  mark: ring(12, 12, 6.8) + p('M12 2v4.5M12 17.5V22M2 12h4.5M17.5 12H22') + dot(12, 12, 1.5),
  core: ring(12, 12, 8.8) + p('M12 6.5l4 5.5-4 5.5-4-5.5z') + dot(12, 12, 1.2),
  // ───────────── items ─────────────
  potion: p('M9.5 3h5M10.5 3v5.3a6.5 6.5 0 1 0 3 0V3') + p('M6.2 14.5c2-1.3 3.7.9 5.8 0s3.8-1.3 5.8 0') + dot(10.5, 17.6, 0.9),
  vial: p('M9.5 3h5M10.3 3v6.2L6.7 17.3A2.6 2.6 0 0 0 9 21h6a2.6 2.6 0 0 0 2.3-3.7L13.7 9.2V3M8.3 14h7.4'),
  cake: p('M4 13c0-3 3.5-5 8-5s8 2 8 5v4c0 1.6-3.5 3-8 3s-8-1.4-8-3z') + p('M4 13c1.8 2 3.8.6 5.3 2.1s3 .4 4.5-.6 3.7 1 6.2-1.5') + p('M12 4.5V8') + dot(12, 3.6, 1.1),
  whetstone: p('M3 14.5l9-4 9 4-9 4zM3 14.5V17l9 4 9-4v-2.5M12 18.5V21') + p('M15 4l1 2.5M19 3.5l-.5 3M11 3.5l2 2'),
  charm: p('M12 10c-2-4-6-5-7-3s1 5 7 3zM12 10c2-4 6-5 7-3s-1 5-7 3zM12 10l-3 10.5 3-2.5 3 2.5z'),
  book: p('M5 5.5A2.5 2.5 0 0 1 7.5 3H19v15H7.5A2.5 2.5 0 0 0 5 20.5zM5 20.5A2.5 2.5 0 0 0 7.5 21H19v-3') + p('M9.5 7.5h5.5M9.5 11h3.5'),
  key: ring(8, 8, 4.2) + p('M11 11l9.5 9.5M16 16l2.5-2.5M18.8 18.8l2-2') + dot(8, 8, 1),
  seed: p('M12 21c-3.5 0-6-2.5-6-5.8 0-3 2.5-5.2 6-5.2s6 2.2 6 5.2c0 3.3-2.5 5.8-6 5.8zM12 10V6.5M12 6.5c0-2.2 1.5-3.7 4-3.7 0 2.6-1.5 4.1-4 3.7zM12 8.5c-.3-1.6-1.5-2.6-3.5-2.6 0 2 1.3 3.1 3.5 2.6z') + soft('M9.5 14c-.8.8-1 2-.5 3.2'),
  scroll: p('M4 5h16M4 19h16M6.5 5v14M17.5 5v14', ' stroke-width="1.7"') + p('M9.5 9h5M9.5 12h5M9.5 15h3') + dot(4, 5, 1.2) + dot(20, 5, 1.2) + dot(4, 19, 1.2) + dot(20, 19, 1.2),
  bracer: p('M8 4h8l1.5 16.5h-11zM7.6 8.5h8.8M7.1 16h9.8') + p('M12 10.3l1.8 2-1.8 2-1.8-2z'),
  lantern: p('M10 3.5a2 2 0 0 1 4 0M12 5.5V7M8.5 7h7l1.5 2.5v8L15.5 20h-7L7 17.5v-8zM7 9.5h10M7 17.5h10M9.5 20v1.5h5V20') + f('M12 11.2c1 1.1 1.7 1.9 1.7 3a1.7 1.7 0 0 1-3.4 0c0-1.1.7-1.9 1.7-3z'),
  // ───────────── UI glyphs ─────────────
  heart: p('M12 20.5S4 15.6 4 9.8A4.3 4.3 0 0 1 12 7.6a4.3 4.3 0 0 1 8 2.2c0 5.8-8 10.7-8 10.7z'),
  shield: p(SHIELD) + soft('M12 6.5v11'),
  boot: p('M9 3h5.5v8.5l4.7 2.8a2.5 2.5 0 0 1 1.3 2.2V20H6v-5.5L9 12zM6 17h14.5'),
  ap: p('M12 2.5l6.5 9.5-6.5 9.5L5.5 12z') + f('M12 8.2l2.6 3.8-2.6 3.8L9.4 12z'),
  d20: p('M12 2.5l8.2 4.75v9.5L12 21.5l-8.2-4.75v-9.5z') + p('M7 9.5h10L12 18zM12 2.5L7 9.5M12 2.5l5 7M3.8 7.25L7 9.5M20.2 7.25L17 9.5M3.8 16.75L7 9.5M20.2 16.75L17 9.5M3.8 16.75L12 18l8.2-1.25M12 18v3.5', ' stroke-width="1.2"'),
  d6: `<rect x="4" y="4" width="16" height="16" rx="3.2"/>` + dot(8.6, 8.6, 1.2) + dot(15.4, 8.6, 1.2) + dot(12, 12, 1.2) + dot(8.6, 15.4, 1.2) + dot(15.4, 15.4, 1.2),
  gear: ring(12, 12, 3.3) + p('M10.3 3h3.4l.5 2.6 1.7.7 1.6-1.6 1.8 1.8-1.6 1.6.7 1.7 2.6.5v3.4l-2.6.5-.7 1.7 1.6 1.6-1.8 1.8-1.6-1.6-1.7.7-.5 2.6h-3.4l-.5-2.6-1.7-.7-1.6 1.6-1.8-1.8 1.6-1.6-.7-1.7L3 13.7v-3.4l2.6-.5.7-1.7-1.6-1.6 1.8-1.8 1.6 1.6 1.7-.7z'),
  pause: `<rect x="6.5" y="5" width="3.6" height="14" rx="1"/><rect x="13.9" y="5" width="3.6" height="14" rx="1"/>`,
  play: p('M8 5l11 7-11 7z'),
  close: p('M6 6l12 12M18 6L6 18'),
  check: p('M5 12.5l4.5 4.5L19 7.5'),
  cross: ring(12, 12, 9) + p('M8.5 8.5l7 7M15.5 8.5l-7 7'),
  'chevron-left': p('M14.5 5.5L8 12l6.5 6.5'),
  'chevron-right': p('M9.5 5.5L16 12l-6.5 6.5'),
  'chevron-up': p('M5.5 14.5L12 8l6.5 6.5'),
  'chevron-down': p('M5.5 9.5L12 16l6.5-6.5'),
  camera: p('M4 8h3.5L9 5.5h6L16.5 8H20a1.5 1.5 0 0 1 1.5 1.5v8A1.5 1.5 0 0 1 20 19H4a1.5 1.5 0 0 1-1.5-1.5v-8A1.5 1.5 0 0 1 4 8z') + ring(12, 13.2, 3.3),
  eye: p('M2.5 12S6 5.5 12 5.5 21.5 12 21.5 12 18 18.5 12 18.5 2.5 12 2.5 12z') + ring(12, 12, 2.8) + dot(12, 12, 1),
  bag: p('M5 9h14l1 10a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2zM9 9V7a3 3 0 0 1 6 0v2M5 13c2.3 1.6 4.6 2.3 7 2.3s4.7-.7 7-2.3M12 14.5v2.5'),
  flag: p('M6 21.5V3M6 4h12l-3 4 3 4H6'),
  skull: p('M12 3a7.5 7.5 0 0 0-7.5 7.5c0 2.6 1.3 4.6 3 5.8V19a1 1 0 0 0 1 1h7a1 1 0 0 0 1-1v-2.7c1.7-1.2 3-3.2 3-5.8A7.5 7.5 0 0 0 12 3zM10.5 17v3M13.5 17v3') + ring(9, 11, 1.7) + ring(15, 11, 1.7),
  hourglass: p('M6.5 3h11M6.5 21h11M7.5 3v3.5c0 2.5 4.5 3.5 4.5 5.5s-4.5 3-4.5 5.5V21M16.5 3v3.5c0 2.5-4.5 3.5-4.5 5.5s4.5 3 4.5 5.5V21') + soft('M10 18.5h4'),
  save: p('M12 3v11.5M7.5 10l4.5 4.5 4.5-4.5M4 16.5V19a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-2.5'),
  load: p('M12 15V3.5M7.5 8L12 3.5 16.5 8M4 16.5V19a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-2.5'),
  restart: p('M5 4.5v5h5M5.1 9.5a7.5 7.5 0 1 1-.5 4.5'),
  home: p('M3.5 11.5L12 4l8.5 7.5M6 9.5V20h12V9.5M10 20v-5.5h4V20'),
  volume: p('M4 9.5h3.5L12 5.5v13l-4.5-4H4zM15.5 9a4.5 4.5 0 0 1 0 6M18 6.5a8 8 0 0 1 0 11'),
  music: p('M9 18V5.5l10-2V16') + oval(6.8, 18, 2.2, 1.9) + oval(16.8, 16, 2.2, 1.9),
  speaker: p('M4 5.5h16a1.5 1.5 0 0 1 1.5 1.5v8.5A1.5 1.5 0 0 1 20 17h-8l-4.5 4v-4H4a1.5 1.5 0 0 1-1.5-1.5V7A1.5 1.5 0 0 1 4 5.5z') + dot(8, 11.3, 1) + dot(12, 11.3, 1) + dot(16, 11.3, 1),
  sparkles: p('M10 5.5l1.7 5.3 5.3 1.7-5.3 1.7-1.7 5.3-1.7-5.3L3 12.5l5.3-1.7zM18 2.5l.8 2.3 2.2.7-2.2.8-.8 2.2-.8-2.2-2.2-.8 2.2-.7z') + dot(18.5, 18, 1),
  map: p('M3.5 6L9 4l6 2 5.5-2v14L15 20l-6-2-5.5 2zM9 4v14M15 6v14'),
  hand: p('M8 13V6a1.5 1.5 0 0 1 3 0v5M11 10.5V4.5a1.5 1.5 0 0 1 3 0v6M14 10.5V6a1.5 1.5 0 0 1 3 0v6.5M17 9.5a1.5 1.5 0 0 1 3 0V15a6.5 6.5 0 0 1-6.5 6.5h-1.2a6 6 0 0 1-4.6-2.2L4.3 15a1.6 1.6 0 0 1 2.4-2.1L8 14.3'),
  swords: p('M4.5 3.5L16 15M4.5 3.5h3M4.5 3.5v3M19.5 3.5L8 15M19.5 3.5h-3M19.5 3.5v3M13 18l5-5M11 18l-5-5M16 16l3.3 3.3M8 16l-3.3 3.3') + dot(20.2, 20.2, 1.2) + dot(3.8, 20.2, 1.2),
  crown: p('M4.5 15.5L3 7l5 4 4-6.5 4 6.5 5-4-1.5 8.5zM4.5 19h15'),
  // extras used by the interface
  warn: p('M12 3.5l9.5 16.5h-19zM12 10v4.5') + dot(12, 17, 1),
  info: ring(12, 12, 9) + p('M12 11v5.5') + dot(12, 7.8, 1.1),
  grid: p('M4 4h16v16H4zM4 9.3h16M4 14.7h16M9.3 4v16M14.7 4v16'),
  feather: p('M19.5 4.5c-6-1-11 2.5-12.5 9l-2.5 6M19.5 4.5c.5 5-2 9.5-7.5 11H8.3M12 9.5l-5 5'),
  coin: ring(12, 12, 8.5) + p('M12 7.5v9M14.5 9.5c-.5-1-1.5-1.5-2.5-1.5-1.5 0-2.5.8-2.5 2s1 1.7 2.5 2 2.5.8 2.5 2-1 2-2.5 2c-1.2 0-2.2-.6-2.7-1.6'),
  swap: p('M4 8h14M14.5 4.5L18 8l-3.5 3.5M20 16H6M9.5 12.5L6 16l3.5 3.5'),
  unknown: p('M12 3.5l7 8.5-7 8.5-7-8.5z') + dot(12, 12, 1.4),
};

const ALIAS: Record<string, string> = {
  // status ids
  burning: 'fire', chilled: 'frost', slowed: 'root', stunned: 'stun', shielded: 'barrier', blessed: 'bless',
  marked: 'mark', guarding: 'guard', evasive: 'step', exposed: 'core',
  // friendly synonyms
  armor: 'shield', armour: 'shield', move: 'boot', target: 'mark', dice: 'd20', log: 'scroll', menu: 'pause',
  settings: 'gear', inventory: 'bag', objective: 'flag', secret: 'eye', loot: 'bag', quest: 'scroll',
  follow: 'boot', defend: 'shield', focus: 'mark', stayBack: 'step', healFirst: 'heal', bash: 'shield-bash',
};

export const ICON_NAMES: readonly string[] = Object.keys(ICONS);

/** Inline SVG markup for an icon. Without `size` the glyph is 1em square and follows the font size. */
export function icon(name: string, size?: number): string {
  const body = ICONS[name] ?? ICONS[ALIAS[name] ?? ''] ?? ICONS.unknown;
  const dim = size ? `width="${size}" height="${size}"` : 'width="1em" height="1em"';
  return `<svg class="tr-icon" ${dim} viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false">${body}</svg>`;
}

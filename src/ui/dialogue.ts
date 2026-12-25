/** Dialogue (lower-third parchment with typewriter text) and choice prompts. */
import type { ChoiceView, DialogueView, HudModel } from './api';
import { cls, esc, h, isOpen, keyed, open, rich, setAttr, setHtml, setText, signed, toPct } from './dom';
import { icon } from './icons';
import { ring, type UiCtx } from './parts';

export interface DialogueUi {
  el: HTMLElement;
  update(m: HudModel): void;
  /** a dialogue line or a choice is on screen */
  isOpen(): boolean;
  isChoice(): boolean;
  /** complete the typewriter, or move on if it is already complete */
  advance(): void;
  /** number-key selection; true if handled */
  chooseKey(n: number): boolean;
  dispose(): void;
}

interface Seg { t: string; em: boolean }
function parseSegs(text: string): Seg[] {
  const out: Seg[] = [];
  const re = /\*([^*\n]+)\*/g;
  let last = 0, m: RegExpExecArray | null;
  while ((m = re.exec(text))) {
    if (m.index > last) out.push({ t: text.slice(last, m.index), em: false });
    out.push({ t: m[1], em: true });
    last = m.index + m[0].length;
  }
  if (last < text.length) out.push({ t: text.slice(last), em: false });
  return out;
}
function segsHtml(segs: Seg[], from: number, to: number): string {
  let pos = 0, s = '';
  for (const seg of segs) {
    const a = Math.max(from, pos), b = Math.min(to, pos + seg.t.length);
    if (b > a) { const part = esc(seg.t.slice(a - pos, b - pos)); s += seg.em ? `<em>${part}</em>` : part; }
    pos += seg.t.length;
  }
  return s;
}

export function createDialogue(ctx: UiCtx): DialogueUi {
  const { handlers } = ctx;

  // ───────── dialogue ─────────
  const portrait = ring('tr-dlg-ring');
  const nameEl = h('h3', 'tr-dlg-name');
  const titleEl = h('span', 'tr-dlg-title');
  const shown = h('span');
  const rest = h('span', 'tr-dlg-rest', { 'aria-hidden': 'true' });
  const textEl = h('p', 'tr-dlg-text', { 'aria-hidden': 'true' }, shown, rest);
  const sr = h('p', 'tr-sr', { 'aria-live': 'polite' });
  const counter = h('span', 'tr-dlg-count');
  const next = h('button', 'tr-dlg-next', { type: 'button', 'aria-label': 'Continue (Space)' }, h('span', null, { text: 'Continue' }), h('span', 'tr-key', { text: 'Space' }), h('i', null, { html: icon('chevron-right') }));
  const dlg = h('section', 'tr-dlg tr-parch', { 'aria-label': 'Dialogue', 'data-open': 'false' },
    h('div', 'tr-dlg-portrait', null, portrait.el),
    h('div', 'tr-dlg-main', null, h('header', 'tr-dlg-head', null, nameEl, titleEl), textEl, sr, h('footer', 'tr-dlg-foot', null, counter, next)));
  const catcher = h('div', 'tr-dlg-catch', { 'data-open': 'false' });

  let lineKey = '';
  let segs: Seg[] = [];
  let total = 0;
  let revealed = 0;
  let raf = 0;
  let lastT = 0;

  const paint = (): void => {
    const n = Math.floor(revealed);
    shown.innerHTML = segsHtml(segs, 0, n);
    rest.innerHTML = segsHtml(segs, n, total);
    cls(dlg, 'is-typing', n < total);
  };
  const tick = (t: number): void => {
    const dt = Math.min(0.1, (t - lastT) / 1000); lastT = t;
    const s = ctx.settings();
    // pause a touch on punctuation so lines breathe
    const ch = segsText.charAt(Math.max(0, Math.floor(revealed) - 1));
    const slow = ch === '.' || ch === '!' || ch === '?' || ch === '…' ? 0.22 : ch === ',' || ch === ';' || ch === '—' ? 0.5 : 1;
    revealed = Math.min(total, revealed + dt * 58 * Math.max(0.5, s.animSpeed) * slow);
    paint();
    raf = revealed < total ? requestAnimationFrame(tick) : 0;
  };
  let segsText = '';

  function updateDialogue(d: DialogueView | null): void {
    open(dlg, !!d); open(catcher, !!d);
    if (!d) { lineKey = ''; if (raf) { cancelAnimationFrame(raf); raf = 0; } return; }
    const narrator = d.team === 'narrator';
    cls(dlg, 'is-narrator', narrator);
    dlg.dataset.team = d.team;
    if (d.mood) dlg.dataset.mood = d.mood; else delete dlg.dataset.mood;
    if (!narrator) portrait.set(d.portrait ?? '', d.speaker, d.team);
    setText(nameEl, narrator ? '' : d.speaker);
    setText(titleEl, narrator ? '' : d.title ?? '');
    setText(counter, d.count > 1 ? `${d.index + 1} / ${d.count}` : '');
    const key = `${d.speaker}|${d.index}|${d.count}|${d.text}`;
    if (key !== lineKey) {
      lineKey = key;
      segs = parseSegs(d.text);
      segsText = segs.map((s) => s.t).join('');
      total = segsText.length;
      const s = ctx.settings();
      const instant = s.reducedMotion || (typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches);
      revealed = instant ? total : 0;
      sr.textContent = narrator ? d.text.replace(/\*/g, '') : `${d.speaker}: ${d.text.replace(/\*/g, '')}`;
      dlg.classList.remove('is-fresh'); void dlg.offsetWidth; dlg.classList.add('is-fresh');
      paint();
      if (raf) cancelAnimationFrame(raf);
      lastT = performance.now();
      raf = revealed < total ? requestAnimationFrame(tick) : 0;
    }
  }

  function advance(): void {
    if (!isOpen(dlg)) return;
    if (revealed < total) { revealed = total; if (raf) { cancelAnimationFrame(raf); raf = 0; } paint(); return; }
    handlers.advanceDialogue();
  }
  catcher.addEventListener('click', advance);
  dlg.addEventListener('click', (e) => { e.stopPropagation(); advance(); });

  // ───────── choice ─────────
  const chPortrait = ring('tr-choice-ring');
  const chSpeaker = h('span', 'tr-choice-speaker');
  const chPrompt = h('p', 'tr-choice-prompt');
  const chList = h('ol', 'tr-choice-list');
  const choice = h('section', 'tr-choice tr-parch', { role: 'group', 'aria-label': 'Decision', 'data-open': 'false' },
    h('header', 'tr-choice-head', null, chPortrait.el, h('div', null, null, chSpeaker, chPrompt)),
    h('div', 'tr-rule tr-rule--ink', null, h('i')), chList);
  let curChoice: ChoiceView | null = null;
  type Opt = ChoiceView['options'][number];

  function updateChoice(c: ChoiceView | null): void {
    open(choice, !!c);
    curChoice = c;
    if (!c) return;
    const hasPortrait = !!c.portrait;
    chPortrait.el.hidden = !hasPortrait;
    if (hasPortrait) chPortrait.set(c.portrait!, c.speaker ?? '', 'neutral');
    setText(chSpeaker, c.speaker ?? '');
    chSpeaker.hidden = !c.speaker;
    setHtml(chPrompt, rich(c.prompt));
    keyed<Opt>(chList, c.options, (_o, i) => String(i),
      (_o, i) => {
        const b = h('button', 'tr-opt', { type: 'button', 'data-i': i }, h('i', 'tr-opt-num', { text: String(i + 1) }), h('span', 'tr-opt-text', null, h('b'), h('small')), h('span', 'tr-check'));
        return h('li', null, null, b);
      },
      (li, o, i) => {
        const b = li.firstElementChild as HTMLButtonElement;
        const text = b.children[1];
        setHtml(text.children[0], rich(o.label));
        setHtml(text.children[1], o.hint ? rich(o.hint) : '');
        (text.children[1] as HTMLElement).hidden = !o.hint;
        const badge = b.children[2] as HTMLElement;
        badge.hidden = !o.check;
        if (o.check) setHtml(badge, `${icon('d20')}<b>${esc(o.check.stat)} ${signed(o.check.modifier)}</b><span>DC ${o.check.dc}</span><em>${toPct(o.check.chance)}%</em>`);
        b.disabled = !o.enabled;
        cls(b, 'is-off', !o.enabled);
        setAttr(b, 'aria-keyshortcuts', String(i + 1));
        setAttr(b, 'aria-label', `${i + 1}. ${o.label.replace(/\*/g, '')}${o.hint ? `. ${o.hint.replace(/\*/g, '')}` : ''}${o.check ? `. ${o.check.stat} check, difficulty ${o.check.dc}, ${toPct(o.check.chance)} percent chance` : ''}${o.enabled ? '' : ' (unavailable)'}`);
      });
  }
  chList.addEventListener('click', (e) => {
    const b = (e.target as Element).closest<HTMLButtonElement>('.tr-opt');
    if (!b || b.disabled) return;
    handlers.choose(Number(b.dataset.i));
  });

  const el = h('div', 'tr-layer tr-dlg-layer', null, catcher, dlg, choice);

  return {
    el,
    update(m): void {
      updateDialogue(m.dialogue);
      updateChoice(m.dialogue ? null : m.choice);
    },
    isOpen: () => isOpen(dlg) || isOpen(choice),
    isChoice: () => isOpen(choice),
    advance,
    chooseKey(n): boolean {
      if (!isOpen(choice) || !curChoice) return false;
      const o = curChoice.options[n - 1];
      if (!o) return true;
      if (o.enabled) handlers.choose(n - 1);
      return true;
    },
    dispose(): void { if (raf) cancelAnimationFrame(raf); },
  };
}

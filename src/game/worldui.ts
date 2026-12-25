import * as THREE from 'three';
import type { CameraRig } from './camera';

/**
 * World-anchored DOM: overhead health plates, floating combat text, speech bubbles and narration.
 * Lives in its own layer under the HUD so the UI module never needs to know about 3D projection.
 */
const CSS = `
.wu{position:absolute;inset:0;pointer-events:none;overflow:hidden;font-family:'Cormorant Garamond',Georgia,serif;z-index:5}
.wu-plate{position:absolute;left:0;top:0;transform:translate(-50%,-100%);will-change:transform;transition:opacity .25s;display:flex;flex-direction:column;align-items:center;gap:2px}
.wu-bar{width:52px;height:6px;border-radius:4px;background:rgba(12,9,8,.78);box-shadow:0 0 0 1px rgba(214,178,110,.55),0 2px 6px rgba(0,0,0,.5);overflow:hidden;position:relative}
.wu-bar i{position:absolute;inset:0;transform-origin:left;background:linear-gradient(#f0c46a,#c98f2f);transition:transform .35s cubic-bezier(.2,.8,.2,1)}
.wu-bar b{position:absolute;inset:0;transform-origin:left;background:#fff;opacity:.55;transition:transform .9s .15s}
.wu-plate.enemy .wu-bar{box-shadow:0 0 0 1px rgba(214,110,96,.6),0 2px 6px rgba(0,0,0,.5)}
.wu-plate.enemy .wu-bar i{background:linear-gradient(#e8695a,#a8332c)}
.wu-plate.boss .wu-bar{width:96px;height:8px}
.wu-pips{display:flex;gap:2px;height:6px}
.wu-pips u{width:6px;height:6px;border-radius:50%;background:#7fd6a0;box-shadow:0 0 4px currentColor}
.wu-pips u.bad{background:#ff8a6a}
.wu-float{position:absolute;left:0;top:0;font:700 22px Cinzel,serif;color:#fff;text-shadow:0 2px 0 rgba(0,0,0,.65),0 0 10px rgba(0,0,0,.6);white-space:nowrap;will-change:transform,opacity}
.wu-float.damage{color:#ffd9c8}.wu-float.crit{color:#ffd76a;font-size:32px;text-shadow:0 2px 0 #5a2a00,0 0 18px rgba(255,180,60,.9)}
.wu-float.heal{color:#a8f0b8}.wu-float.miss{color:#cfd6e0;font-size:17px;font-style:italic;font-weight:600}
.wu-float.status{color:#cfe6ff;font-size:15px}.wu-float.info{color:#f4e6c4;font-size:16px}.wu-float.block{color:#a8ccff;font-size:17px}
.wu-bark{position:absolute;left:0;top:0;max-width:230px;transform:translate(-50%,-100%);padding:7px 13px 8px;border-radius:14px 14px 14px 4px;font:600 italic 17px/1.2 'Cormorant Garamond',Georgia,serif;color:#2c1d10;
 background:linear-gradient(#f6ecd4,#e6d5b0);box-shadow:0 6px 18px rgba(0,0,0,.45),inset 0 0 0 1px rgba(120,84,40,.45);opacity:0;transition:opacity .25s;text-align:center}
.wu-bark.enemy{background:linear-gradient(#f0dcd4,#dcb8a8);color:#3a1410}
.wu-bark.show{opacity:1}
.wu-narr{position:absolute;left:50%;bottom:19%;transform:translateX(-50%);max-width:min(760px,72vw);padding:10px 26px 12px;text-align:center;font:600 italic 21px/1.3 'Cormorant Garamond',Georgia,serif;color:#f6ead0;
 background:radial-gradient(ellipse at center,rgba(14,10,8,.82),rgba(14,10,8,.55) 70%,rgba(14,10,8,0));text-shadow:0 1px 2px #000;opacity:0;transition:opacity .5s}
.wu-narr.show{opacity:1}
.wu.hidden .wu-plate,.wu.hidden .wu-bark{opacity:0!important}
`;
type Anchor = () => THREE.Vector3;
interface Plate { el: HTMLElement; fill: HTMLElement; ghost: HTMLElement; pips: HTMLElement; anchor: Anchor; visible: boolean }
interface Floater { el: HTMLElement; pos: THREE.Vector3; t: number; dur: number; dx: number }
interface Bark { el: HTMLElement; anchor: Anchor; t: number; dur: number }

export class WorldUi {
  readonly root: HTMLElement;
  private plates = new Map<string, Plate>();
  private floats: Floater[] = [];
  private barks = new Map<string, Bark>();
  private narr: HTMLElement; private narrT = 0;
  private v = new THREE.Vector3();
  showNumbers = true; showBarks = true;

  constructor(parent: HTMLElement, private rig: CameraRig) {
    if (!document.getElementById('wu-css')) { const st = document.createElement('style'); st.id = 'wu-css'; st.textContent = CSS; document.head.appendChild(st); }
    this.root = document.createElement('div'); this.root.className = 'wu'; parent.appendChild(this.root);
    this.narr = document.createElement('div'); this.narr.className = 'wu-narr'; this.root.appendChild(this.narr);
  }
  setHidden(on: boolean): void { this.root.classList.toggle('hidden', on); }

  plate(id: string, anchor: Anchor, o: { team: string; boss?: boolean }): void {
    if (this.plates.has(id)) return;
    const el = document.createElement('div'); el.className = `wu-plate ${o.team === 'enemies' ? 'enemy' : ''} ${o.boss ? 'boss' : ''}`;
    el.innerHTML = '<div class="wu-pips"></div><div class="wu-bar"><b></b><i></i></div>';
    el.style.opacity = '0'; this.root.appendChild(el);
    this.plates.set(id, { el, fill: el.querySelector('i')!, ghost: el.querySelector('b')!, pips: el.querySelector('.wu-pips')!, anchor, visible: false });
  }
  setPlate(id: string, hpFrac: number, statuses: { good: boolean }[], visible: boolean): void {
    const p = this.plates.get(id); if (!p) return;
    const f = `scaleX(${Math.max(0, Math.min(1, hpFrac)).toFixed(3)})`;
    p.fill.style.transform = f; p.ghost.style.transform = f;
    const sig = statuses.map((s) => (s.good ? 'g' : 'b')).join('');
    if (p.pips.dataset.sig !== sig) { p.pips.dataset.sig = sig; p.pips.innerHTML = statuses.map((s) => `<u class="${s.good ? '' : 'bad'}"></u>`).join(''); }
    p.visible = visible; p.el.style.opacity = visible ? '1' : '0';
  }
  removePlate(id: string): void { const p = this.plates.get(id); if (p) { p.el.remove(); this.plates.delete(id); } }
  clearPlates(): void { for (const id of [...this.plates.keys()]) this.removePlate(id); for (const b of this.barks.values()) b.el.remove(); this.barks.clear(); }

  float(pos: THREE.Vector3, text: string, kind: 'damage' | 'crit' | 'heal' | 'miss' | 'status' | 'info' | 'block' = 'damage'): void {
    if (!this.showNumbers && (kind === 'damage' || kind === 'heal' || kind === 'crit')) return;
    const el = document.createElement('div'); el.className = `wu-float ${kind}`; el.textContent = text; el.style.opacity = '0'; this.root.appendChild(el);   // invisible until the first update has placed it
    const stack = this.floats.filter((f) => f.pos.distanceToSquared(pos) < 0.3 && f.t < 0.35).length;
    this.floats.push({ el, pos: pos.clone().add(new THREE.Vector3(0, stack * 0.22, 0)), t: 0, dur: kind === 'crit' ? 1.6 : 1.2, dx: (Math.random() - 0.5) * 26 });
  }
  bark(id: string, anchor: Anchor, text: string, team: string, seconds = 2.6): void {
    if (!this.showBarks) return;
    this.barks.get(id)?.el.remove();
    // speech bubbles of figures standing close together would overlap: the newer line takes over
    const here = this.rig.project(anchor(), new THREE.Vector3());
    for (const [oid, o] of this.barks) { if (oid === id) continue; const p = this.rig.project(o.anchor(), new THREE.Vector3()); if (Math.abs(p.x - here.x) < 260 && Math.abs(p.y - here.y) < 90) o.t = Math.max(o.t, o.dur - 0.05); }
    const el = document.createElement('div'); el.className = `wu-bark ${team === 'enemies' ? 'enemy' : ''}`; el.textContent = text; el.style.transform = 'translate(-9999px,0)'; this.root.appendChild(el);
    requestAnimationFrame(() => el.classList.add('show'));
    this.barks.set(id, { el, anchor, t: 0, dur: seconds + text.length * 0.035 });
  }
  clearNarration(): void { this.narrT = 0; this.narr.classList.remove('show'); }
  narrate(text: string, seconds = 4.5): void { this.narr.textContent = text; this.narr.classList.add('show'); this.narrT = seconds + text.length * 0.03; }

  update(dt: number): void {
    const v = this.v;
    for (const p of this.plates.values()) {
      if (!p.visible) continue;
      this.rig.project(p.anchor(), v);
      p.el.style.transform = v.z > 1 ? 'translate(-9999px,0)' : `translate(${v.x.toFixed(1)}px,${v.y.toFixed(1)}px) translate(-50%,-100%)`;
    }
    for (let i = this.floats.length - 1; i >= 0; i--) {
      const f = this.floats[i]; f.t += dt; const k = f.t / f.dur;
      if (k >= 1) { f.el.remove(); this.floats.splice(i, 1); continue; }
      this.rig.project(f.pos, v);
      const rise = (1 - Math.pow(1 - k, 2.2)) * 54, pop = k < 0.12 ? 0.6 + (k / 0.12) * 0.55 : 1.15 - Math.min(0.15, (k - 0.12) * 0.6);
      f.el.style.transform = `translate(${(v.x + f.dx * k).toFixed(1)}px,${(v.y - rise).toFixed(1)}px) translate(-50%,-50%) scale(${pop.toFixed(3)})`;
      f.el.style.opacity = k > 0.7 ? String(1 - (k - 0.7) / 0.3) : '1';
    }
    for (const [id, b] of this.barks) {
      b.t += dt;
      if (b.t > b.dur) { b.el.classList.remove('show'); if (b.t > b.dur + 0.3) { b.el.remove(); this.barks.delete(id); } continue; }
      this.rig.project(b.anchor(), v);
      b.el.style.transform = v.z > 1 ? 'translate(-9999px,0)' : `translate(${v.x.toFixed(1)}px,${(v.y - 14).toFixed(1)}px) translate(-50%,-100%)`;
    }
    if (this.narrT > 0) { this.narrT -= dt; if (this.narrT <= 0) this.narr.classList.remove('show'); }
  }
}

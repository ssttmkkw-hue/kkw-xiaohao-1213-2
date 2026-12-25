import * as THREE from 'three';

/**
 * Physical character cards lying on the table in front of the board: painted portrait, name and role.
 * The acting hero's card lifts off the table; a fallen hero's card is turned sideways, as players do at a real table.
 */
export interface CardInfo { id: string; name: string; role: string; portrait: string; accent: string }
interface Card { id: string; mesh: THREE.Mesh; home: THREE.Vector3; rot: number; lift: number; turn: number; wantLift: number; wantTurn: number }

const W = 2.1, H = 2.95;

function paint(info: CardInfo, tex: THREE.CanvasTexture): void {
  const c = tex.image as HTMLCanvasElement, g = c.getContext('2d')!, w = c.width, h = c.height;
  const bg = g.createLinearGradient(0, 0, 0, h); bg.addColorStop(0, '#cdb88a'); bg.addColorStop(1, '#ad9463');
  g.fillStyle = bg; g.fillRect(0, 0, w, h);
  for (let i = 0; i < 900; i++) { g.fillStyle = `rgba(90,60,30,${Math.random() * 0.05})`; g.fillRect(Math.random() * w, Math.random() * h, 2 + Math.random() * 5, 1 + Math.random() * 2); }
  g.strokeStyle = '#8a6a2c'; g.lineWidth = 10; g.strokeRect(14, 14, w - 28, h - 28);
  g.strokeStyle = info.accent; g.lineWidth = 4; g.strokeRect(26, 26, w - 52, h - 52);
  const cx = w / 2, cy = h * 0.4, r = w * 0.33;
  g.fillStyle = '#1b1512'; g.beginPath(); g.arc(cx, cy, r, 0, Math.PI * 2); g.fill();
  g.lineWidth = 8; g.strokeStyle = '#b08a3a'; g.beginPath(); g.arc(cx, cy, r + 4, 0, Math.PI * 2); g.stroke();
  g.fillStyle = '#2c1d10'; g.textAlign = 'center';
  g.font = '700 38px Cinzel, Georgia, serif'; g.fillText(info.name.toUpperCase(), cx, h * 0.79, w - 70);
  g.font = 'italic 600 30px "Cormorant Garamond", Georgia, serif'; g.fillStyle = '#5a4020'; g.fillText(info.role, cx, h * 0.87, w - 70);
  g.fillStyle = info.accent; g.beginPath(); g.moveTo(cx, h * 0.905); g.lineTo(cx + 12, h * 0.925); g.lineTo(cx, h * 0.945); g.lineTo(cx - 12, h * 0.925); g.closePath(); g.fill();
  tex.needsUpdate = true;
  if (!info.portrait) return;
  const img = new Image();
  img.onload = () => { g.save(); g.beginPath(); g.arc(cx, cy, r, 0, Math.PI * 2); g.clip(); g.drawImage(img, cx - r, cy - r, r * 2, r * 2); g.restore(); tex.needsUpdate = true; };
  img.src = info.portrait;
}

export class HeroCards {
  readonly group = new THREE.Group();
  private cards: Card[] = [];
  private back = new THREE.MeshStandardMaterial({ color: '#3a2418', roughness: 0.8 });

  constructor(anchor: THREE.Vector3) { this.group.name = 'heroCards'; this.group.position.copy(anchor); }

  set(list: CardInfo[]): void {
    for (const c of this.cards) { c.mesh.removeFromParent(); c.mesh.geometry.dispose(); const m = (c.mesh.material as THREE.Material[])[4] as THREE.MeshStandardMaterial; m.map?.dispose(); m.dispose(); }
    this.cards = [];
    list.forEach((info, i) => {
      const canvas = document.createElement('canvas'); canvas.width = 420; canvas.height = 590;
      const tex = new THREE.CanvasTexture(canvas); tex.colorSpace = THREE.SRGBColorSpace; tex.anisotropy = 8;
      paint(info, tex);
      const face = new THREE.MeshStandardMaterial({ map: tex, color: '#b9b2a6', roughness: 0.78 });   // paper under candle-light: keep it below white
      const edge = new THREE.MeshStandardMaterial({ color: '#a8966c', roughness: 0.85 });
      // box faces: +x −x +y −y +z −z → the card lies flat, artwork on +y
      const mesh = new THREE.Mesh(new THREE.BoxGeometry(W, 0.03, H), [edge, edge, face, this.back, edge, edge]);
      mesh.castShadow = true; mesh.receiveShadow = true;
      const k = i - (list.length - 1) / 2, rot = -k * 0.07 + (((i * 7919) % 13) / 13 - 0.5) * 0.05;
      const home = new THREE.Vector3(k * (W + 0.35), 0.02 + i * 0.002, Math.abs(k) * 0.16);
      mesh.position.copy(home); mesh.rotation.y = rot;
      this.group.add(mesh);
      this.cards.push({ id: info.id, mesh, home, rot, lift: 0, turn: 0, wantLift: 0, wantTurn: 0 });
    });
  }
  /** active: the card to raise (or null); downed: cards to turn sideways */
  state(active: string | null, downed: string[]): void { for (const c of this.cards) { c.wantLift = c.id === active ? 1 : 0; c.wantTurn = downed.includes(c.id) ? 1 : 0; } }

  update(dt: number, time: number): void {
    const a = 1 - Math.exp(-dt * 7);
    for (const c of this.cards) {
      c.lift += (c.wantLift - c.lift) * a; c.turn += (c.wantTurn - c.turn) * a;
      c.mesh.position.set(c.home.x, c.home.y + c.lift * (0.32 + Math.sin(time * 2.2) * 0.03), c.home.z - c.lift * 0.25);
      c.mesh.rotation.set(-c.lift * 0.3, c.rot + c.turn * (Math.PI / 2), 0);
    }
  }
}

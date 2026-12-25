/**
 * Dice workbench (dev/dice.html).
 *
 * Humans: drag the hovering dice and let go to throw them; the buttons roll presets.
 * Machines (headless screenshots / verification), URL parameters:
 *   dice=d20:17,d8:5[:style]   dice and the values they must show        style=ivory|sapphire|obsidian|ember|moonstone
 *   t=1.2        render the throw at playback time t (seconds)           settled=1   jump to the end of the throw
 *   held=1       render the dice hovering "in hand"                      quick=1     quick mode (dice pop in)
 *   close=1      close-up camera on the dice (close=2: even closer)      top=1       camera straight above
 *   hl=crit|fumble|success|fail&hlt=0.3   highlight, rendered at hlt seconds
 *   seed=7  power=0.6  dir=x,z  rot=30 (tray yaw, degrees)  pos=x,z (tray position)  speed=1
 *   test=200     run N rolls per die type through the real DiceSystem and report the result in window.__result
 * `window.__ready` is set once the requested frame has been rendered.
 */
import '@fontsource/cinzel/700.css';
import * as THREE from 'three';
import { DICE_STYLE_NAMES, type DiceStyle, DiceSystem, type DieRequest, type DieType, createDiceTray, preloadDice } from '../render/dice';

declare global {
  interface Window {
    __ready?: boolean;
    __result?: unknown;
    __dice?: DiceSystem;
  }
}

const params = new URLSearchParams(location.search);
const num = (k: string, d: number) => (params.has(k) ? Number(params.get(k)) : d);
const SIDES: Record<DieType, number> = { d4: 4, d6: 6, d8: 8, d10: 10, d12: 12, d20: 20 };
const isStyle = (s: string | null | undefined): s is DiceStyle => !!s && (DICE_STYLE_NAMES as string[]).includes(s);

function parseDice(spec: string, fallback: DiceStyle): DieRequest[] {
  return spec.split(',').filter(Boolean).map((part) => {
    const [die, value, style] = part.split(':');
    const d = (die in SIDES ? die : 'd20') as DieType;
    return { die: d, value: value ? Number(value) : 1 + Math.floor(Math.random() * SIDES[d]), style: isStyle(style) ? style : fallback };
  });
}

// ───────────────────────────── scene ─────────────────────────────

function makeEnvironment(renderer: THREE.WebGLRenderer): THREE.Texture {
  // a dim, warm room: amber lamp glow overhead, a cool window to one side, a few candle points
  const scene = new THREE.Scene();
  const sky = new THREE.Mesh(
    new THREE.SphereGeometry(20, 32, 16),
    new THREE.ShaderMaterial({
      side: THREE.BackSide,
      uniforms: {},
      vertexShader: 'varying vec3 vDir; void main(){ vDir = normalize(position); gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }',
      fragmentShader: `varying vec3 vDir;
        void main(){
          float h = vDir.y;
          vec3 floorC = vec3(0.045, 0.028, 0.018);
          vec3 wall = vec3(0.16, 0.105, 0.065);
          vec3 ceil = vec3(0.30, 0.215, 0.14);
          vec3 c = mix(floorC, wall, smoothstep(-0.5, 0.05, h));
          c = mix(c, ceil, smoothstep(0.1, 0.9, h));
          gl_FragColor = vec4(c, 1.0);
        }`,
    }),
  );
  scene.add(sky);
  const panel = (w: number, h: number, color: number, intensity: number, pos: [number, number, number]) => {
    const m = new THREE.Mesh(new THREE.PlaneGeometry(w, h), new THREE.MeshBasicMaterial({ color: new THREE.Color(color).multiplyScalar(intensity), side: THREE.DoubleSide }));
    m.position.set(...pos);
    m.lookAt(0, 0, 0);
    scene.add(m);
  };
  panel(9, 6, 0xffd9a0, 7.5, [3.5, 9, 2.5]); // hanging lamp (key)
  panel(5, 8, 0xa8c8ff, 2.6, [-10, 3.5, -3]); // window
  panel(6, 3, 0xffb070, 1.6, [2, 2.5, 10]); // hearth glow behind the viewer
  panel(1.2, 1.2, 0xffc46a, 12, [7, 2.2, -6]); // candles
  panel(1.0, 1.0, 0xffc46a, 12, [-5, 2.0, 7]);
  panel(0.8, 0.8, 0xfff0d0, 16, [-3, 7, -6]);
  const pmrem = new THREE.PMREMGenerator(renderer);
  const rt = pmrem.fromScene(scene, 0.035);
  pmrem.dispose();
  scene.traverse((o) => {
    const m = o as THREE.Mesh;
    if (m.geometry) m.geometry.dispose();
  });
  return rt.texture;
}

function makeTable(): THREE.Mesh {
  const W = 1024, H = 1024;
  const c = document.createElement('canvas');
  c.width = W;
  c.height = H;
  const ctx = c.getContext('2d')!;
  ctx.fillStyle = '#4a2f1b';
  ctx.fillRect(0, 0, W, H);
  let s = 12345;
  const rnd = () => {
    s = (Math.imul(s, 1664525) + 1013904223) >>> 0;
    return s / 4294967296;
  };
  // planks with long grain strokes
  const planks = 5;
  for (let p = 0; p < planks; p++) {
    const y0 = (p / planks) * H;
    const tone = 0.85 + rnd() * 0.3;
    ctx.fillStyle = `rgb(${74 * tone}, ${47 * tone}, ${27 * tone})`;
    ctx.fillRect(0, y0, W, H / planks);
    for (let i = 0; i < 260; i++) {
      const y = y0 + rnd() * (H / planks);
      ctx.strokeStyle = rnd() < 0.5 ? `rgba(20,10,4,${0.05 + rnd() * 0.12})` : `rgba(150,100,60,${0.04 + rnd() * 0.08})`;
      ctx.lineWidth = 0.6 + rnd() * 1.6;
      ctx.beginPath();
      ctx.moveTo(0, y);
      const wob = rnd() * 6;
      ctx.bezierCurveTo(W * 0.3, y + (rnd() - 0.5) * wob, W * 0.7, y + (rnd() - 0.5) * wob, W, y + (rnd() - 0.5) * wob);
      ctx.stroke();
    }
    ctx.fillStyle = 'rgba(10,5,2,0.7)';
    ctx.fillRect(0, y0, W, 2.5);
  }
  const map = new THREE.CanvasTexture(c);
  map.colorSpace = THREE.SRGBColorSpace;
  map.wrapS = map.wrapT = THREE.RepeatWrapping;
  map.repeat.set(3, 3);
  map.anisotropy = 8;
  const mesh = new THREE.Mesh(new THREE.PlaneGeometry(40, 40), new THREE.MeshStandardMaterial({ map, roughness: 0.62, metalness: 0 }));
  mesh.rotation.x = -Math.PI / 2;
  mesh.receiveShadow = true;
  return mesh;
}

async function main(): Promise<void> {
  const shot = params.has('t') || params.has('settled') || params.has('held') || params.has('test') || params.has('quick') || params.has('hl') || params.has('shot');
  if (shot) document.body.classList.add('shot');

  const renderer = new THREE.WebGLRenderer({ antialias: true, preserveDrawingBuffer: true });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
  renderer.setSize(window.innerWidth, window.innerHeight);
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = num('exposure', 1.05);
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFShadowMap;
  document.body.prepend(renderer.domElement);

  const scene = new THREE.Scene();
  scene.background = new THREE.Color(0x0d0a07);
  scene.environment = makeEnvironment(renderer);
  scene.environmentIntensity = num('env', 0.85);
  scene.add(makeTable());

  const key = new THREE.DirectionalLight(0xffd9a8, num('key', 2.6));
  key.position.set(3.2, 7.5, 2.6);
  key.castShadow = true;
  key.shadow.mapSize.set(2048, 2048);
  key.shadow.camera.left = -4.5;
  key.shadow.camera.right = 4.5;
  key.shadow.camera.top = 4;
  key.shadow.camera.bottom = -4;
  key.shadow.camera.near = 1;
  key.shadow.camera.far = 20;
  key.shadow.bias = -0.0004;
  key.shadow.normalBias = 0.012;
  key.shadow.radius = 5;
  scene.add(key);
  const fill = new THREE.DirectionalLight(0x9db8ff, 0.5);
  fill.position.set(-5, 4, -2);
  scene.add(fill);
  scene.add(new THREE.HemisphereLight(0xffe8c8, 0x2a1a10, 0.25));

  const tray = createDiceTray();
  tray.group.rotation.y = THREE.MathUtils.degToRad(num('rot', 0));
  if (params.has('pos')) {
    const [x, z] = params.get('pos')!.split(',').map(Number);
    tray.group.position.set(x || 0, 0, z || 0);
  }
  scene.add(tray.group);

  const camera = new THREE.PerspectiveCamera(34, window.innerWidth / window.innerHeight, 0.05, 100);
  const camTarget = new THREE.Vector3().copy(tray.group.position).add(new THREE.Vector3(0, 0.2, 0));
  const setWide = () => {
    camera.fov = 34;
    camera.position.copy(camTarget).add(new THREE.Vector3(0, 5.6, 5.4));
    camera.lookAt(camTarget);
    camera.updateProjectionMatrix();
  };
  setWide();
  if (params.has('top')) {
    camera.position.copy(camTarget).add(new THREE.Vector3(0, 9, 0.01));
    camera.lookAt(camTarget);
  }

  await document.fonts.ready;
  await document.fonts.load('700 40px Cinzel');
  const baseStyle: DiceStyle = isStyle(params.get('style')) ? (params.get('style') as DiceStyle) : 'ivory';
  await preloadDice(['d20'], [baseStyle]);

  const impacts: { kind: string; strength: number }[] = [];
  const dice = new DiceSystem({
    parent: scene,
    tray,
    seed: params.has('seed') ? num('seed', 1) : undefined,
    onImpact: (e) => impacts.push({ kind: e.kind, strength: +e.strength.toFixed(2) }),
  });
  dice.speed = num('speed', 1);
  dice.setViewer(camera.position);
  window.__dice = dice;

  const hud = document.getElementById('hud')!;
  const render = () => renderer.render(scene, camera);
  const frames = async (n: number) => {
    for (let i = 0; i < n; i++) {
      render();
      await new Promise((r) => requestAnimationFrame(() => r(null)));
    }
  };

  const closeUp = (level: number) => {
    // frame the dice from a low three-quarter angle
    const box = new THREE.Box3();
    let seen = 0;
    const focus = params.has('focus') ? num('focus', 0) : -1;
    scene.traverse((o) => {
      if (!o.name.startsWith('die-d')) return;
      if (focus < 0 || focus === seen) box.expandByObject(o);
      seen++;
    });
    if (box.isEmpty()) return;
    const c = box.getCenter(new THREE.Vector3());
    const size = Math.max(0.5, box.getSize(new THREE.Vector3()).length());
    const dist = size * (level >= 2 ? 1.15 : 1.9) + 0.6;
    const el = THREE.MathUtils.degToRad(num('el', 48)), az = THREE.MathUtils.degToRad(num('az', 12));
    camera.fov = 30;
    camera.position.set(c.x + Math.sin(az) * Math.cos(el) * dist, c.y + Math.sin(el) * dist, c.z + Math.cos(az) * Math.cos(el) * dist);
    camera.lookAt(c);
    camera.updateProjectionMatrix();
  };

  const throwParams = () => {
    const p: { dir?: { x: number; z: number }; power?: number } = {};
    if (params.has('dir')) {
      const [x, z] = params.get('dir')!.split(',').map(Number);
      p.dir = { x, z };
    }
    if (params.has('power')) p.power = num('power', 0.6);
    return p;
  };

  // ───────────── automated result test through the real DiceSystem ─────────────
  if (params.has('test')) {
    const N = num('test', 200);
    const types: DieType[] = ['d4', 'd6', 'd8', 'd10', 'd12', 'd20'];
    const report: Record<string, unknown> = {};
    let seed = 99;
    const rnd = () => {
      seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
      return seed / 4294967296;
    };
    const simMs: number[] = [];
    for (const t of types) {
      let pass = 0, attempts = 0, maxMs = 0, dur = 0, imp = 0;
      for (let r = 0; r < N; r++) {
        const count = 1 + (r % 4);
        const req: DieRequest[] = Array.from({ length: count }, () => ({ die: t, value: 1 + Math.floor(rnd() * SIDES[t]), style: baseStyle }));
        tray.group.rotation.y = rnd() * Math.PI * 2;
        const a = rnd() * Math.PI * 2;
        let done = false;
        impacts.length = 0;
        const p = dice.roll(req, { dir: { x: Math.cos(a), z: Math.sin(a) }, power: rnd() }).then(() => (done = true));
        attempts += dice.lastSim.attempts;
        maxMs = Math.max(maxMs, dice.lastSim.ms);
        simMs.push(dice.lastSim.ms);
        dur += dice.lastSim.duration;
        let guard = 0;
        while (!done && guard++ < 2000) {
          dice.update(1 / 30);
          await Promise.resolve();
        }
        await p;
        imp += impacts.length;
        const shown = dice.readTopValues();
        if (shown.length === count && shown.every((v, i) => v === req[i].value)) pass++;
        else console.warn('MISMATCH', t, JSON.stringify(req), JSON.stringify(shown));
      }
      report[t] = { pass, of: N, avgAttempts: +(attempts / N).toFixed(2), maxSimMs: +maxMs.toFixed(1), avgDuration: +(dur / N).toFixed(2), impactsPerRoll: +(imp / N).toFixed(1) };
    }
    simMs.sort((a, b) => a - b);
    report.simMs = { median: +simMs[Math.floor(simMs.length / 2)].toFixed(1), p95: +simMs[Math.floor(simMs.length * 0.95)].toFixed(1), max: +simMs[simMs.length - 1].toFixed(1) };
    // quick mode must show the right faces too
    let quickPass = 0;
    for (let r = 0; r < 120; r++) {
      const t = types[r % types.length];
      const req: DieRequest[] = Array.from({ length: 1 + (r % 3) }, () => ({ die: t, value: 1 + Math.floor(rnd() * SIDES[t]), style: baseStyle }));
      let done = false;
      const p = dice.quick(req).then(() => (done = true));
      let guard = 0;
      while (!done && guard++ < 200) {
        dice.update(1 / 30);
        await Promise.resolve();
      }
      await p;
      const shown = dice.readTopValues();
      if (shown.every((v, i) => v === req[i].value)) quickPass++;
    }
    report.quick = { pass: quickPass, of: 120 };
    window.__result = report;
    document.body.classList.remove('shot');
    hud.textContent = JSON.stringify(report, null, 1);
    tray.group.rotation.y = 0;
    dice.clear();
    await frames(2);
    window.__ready = true;
    return;
  }

  // ───────────── static frames for screenshots ─────────────
  if (shot) {
    const req = parseDice(params.get('dice') ?? 'd20:20', baseStyle);
    const step = async (seconds: number) => {
      let left = seconds;
      while (left > 1e-6) {
        const dt = Math.min(1 / 120, left);
        dice.update(dt);
        left -= dt;
      }
      await Promise.resolve();
    };
    if (params.has('held')) {
      dice.prepare(req);
      await step(num('held', 1));
    } else if (params.has('quick')) {
      void dice.quick(req);
      await step(num('quick', 1));
    } else {
      void dice.roll(req, throwParams());
      const t = params.has('settled') ? 6 : num('t', 1);
      await step((0.17 + t) / dice.speed);
    }
    if (params.has('hl')) {
      dice.highlight(params.get('hl') as 'crit');
      await step(num('hlt', 0.3));
    }
    if (params.has('close')) closeUp(num('close', 1));
    hud.textContent = `sim ${dice.lastSim.ms.toFixed(1)} ms · attempts ${dice.lastSim.attempts} · ${dice.lastSim.duration.toFixed(2)} s · shows ${dice.readTopValues().join(', ')} · impacts ${impacts.length}`;
    window.__result = { shows: dice.readTopValues(), sim: dice.lastSim, impacts: impacts.length };
    await frames(3);
    window.__ready = true;
    return;
  }

  // ───────────── interactive ─────────────
  const bar = document.getElementById('bar')!;
  let style: DiceStyle = baseStyle;
  let current = 'd20';
  const presets = ['d20', 'd20,d8', 'd6,d6', 'd4,d6,d8,d10', 'd10,d10', 'd12,d20,d20,d20'];
  const randomReq = (spec: string) => parseDice(spec, style);
  const addButton = (label: string, fn: () => void) => {
    const b = document.createElement('button');
    b.textContent = label;
    b.onclick = fn;
    bar.appendChild(b);
  };
  let lastReq: DieRequest[] = [];
  const hold = (spec: string) => {
    current = spec;
    lastReq = randomReq(spec);
    setWide();
    dice.prepare(lastReq);
  };
  const afterRoll = () => {
    const v = dice.readTopValues();
    const first = lastReq[0];
    if (first.die === 'd20' && first.value === 20) dice.highlight('crit', [0]);
    else if (first.die === 'd20' && first.value === 1) dice.highlight('fumble', [0]);
    hud.textContent = `asked ${lastReq.map((r) => `${r.die}:${r.value}`).join(' ')} → shows ${v.join(', ')}\nsim ${dice.lastSim.ms.toFixed(1)} ms · ${dice.lastSim.attempts} attempt(s) · ${dice.lastSim.duration.toFixed(2)} s · ${impacts.length} impacts\ndrag the dice to throw · click the felt to roll again`;
    impacts.length = 0;
  };
  for (const p of presets) addButton(p.replace(/,/g, ' + '), () => hold(p));
  const sel = document.createElement('select');
  for (const s of DICE_STYLE_NAMES) sel.add(new Option(s, s, s === style, s === style));
  sel.onchange = () => {
    style = sel.value as DiceStyle;
    hold(current);
  };
  bar.appendChild(sel);
  addButton('quick', () => {
    lastReq = randomReq(current);
    void dice.quick(lastReq).then(afterRoll);
  });
  addButton('crit!', () => {
    lastReq = [{ die: 'd20', value: 20, style }];
    void dice.roll(lastReq).then(afterRoll);
  });
  addButton('fumble', () => {
    lastReq = [{ die: 'd20', value: 1, style }];
    void dice.roll(lastReq).then(afterRoll);
  });
  addButton('close-up', () => closeUp(1));
  addButton('wide', setWide);

  const ray = new THREE.Raycaster();
  const ndc = new THREE.Vector2();
  const plane = new THREE.Plane(new THREE.Vector3(0, 1, 0), -1.3);
  const hit = new THREE.Vector3();
  let dragging = false;
  const trail: { x: number; z: number; t: number }[] = [];
  const pointer = (e: PointerEvent) => {
    ndc.set((e.clientX / window.innerWidth) * 2 - 1, -(e.clientY / window.innerHeight) * 2 + 1);
    ray.setFromCamera(ndc, camera);
  };
  renderer.domElement.addEventListener('pointerdown', (e) => {
    pointer(e);
    if (dice.hitTestHeld(ray)) {
      dragging = true;
      trail.length = 0;
      renderer.domElement.setPointerCapture(e.pointerId);
    } else if (!dice.busy) {
      hold(current);
    }
  });
  renderer.domElement.addEventListener('pointermove', (e) => {
    if (!dragging) return;
    pointer(e);
    if (ray.ray.intersectPlane(plane, hit)) {
      dice.moveHeld(hit);
      trail.push({ x: hit.x, z: hit.z, t: performance.now() });
      if (trail.length > 8) trail.shift();
    }
  });
  renderer.domElement.addEventListener('pointerup', () => {
    if (!dragging) return;
    dragging = false;
    let dir: { x: number; z: number } | undefined;
    let power = 0.5;
    if (trail.length >= 2) {
      const a = trail[0], b = trail[trail.length - 1];
      const dt = Math.max(16, b.t - a.t) / 1000;
      const vx = (b.x - a.x) / dt, vz = (b.z - a.z) / dt;
      const sp = Math.hypot(vx, vz);
      if (sp > 0.4) {
        dir = { x: vx, z: vz };
        power = Math.min(1, sp / 9);
      }
    }
    void dice.release({ dir, power }).then(afterRoll);
  });
  window.addEventListener('resize', () => {
    renderer.setSize(window.innerWidth, window.innerHeight);
    camera.aspect = window.innerWidth / window.innerHeight;
    camera.updateProjectionMatrix();
  });

  hold(current);
  hud.textContent = 'drag the dice and let go to throw them';
  let last = performance.now();
  const loop = () => {
    const now = performance.now();
    dice.update(Math.min(0.05, (now - last) / 1000));
    last = now;
    render();
    requestAnimationFrame(loop);
  };
  loop();
  window.__ready = true;
}

void main();

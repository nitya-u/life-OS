"use client";
import { useEffect, useRef } from "react";
import * as THREE from "three";
import { RoomEnvironment } from "three/examples/jsm/environments/RoomEnvironment.js";
import { RoundedBoxGeometry } from "three/examples/jsm/geometries/RoundedBoxGeometry.js";

/**
 * The landing hero, told in one take: the parts of a busy life float apart, each
 * with its own backlog. Threads reach out from each one to a single core, they
 * draw in and settle into one calm orbit, and their backlogs turn into ticks.
 * Afterwards small pulses keep flowing along the threads into the core.
 *
 * Kept light for phones: ~10 sprites, one line mesh, one points mesh, capped
 * pixel ratio, and the loop pauses off-screen or in a background tab.
 */

type Item = { label: string; count: string };
const ITEMS: Item[] = [
  { label: "Email", count: "43" },
  { label: "Calendar", count: "6" },
  { label: "Slack", count: "18" },
  { label: "ClickUp", count: "27" },
  { label: "Whoop", count: "1" },
  { label: "Bank", count: "9" },
  { label: "Invoices", count: "5" },
  { label: "Meals", count: "3" },
  { label: "Workouts", count: "2" },
  { label: "Renewals", count: "4" },
];
const PHONE_ITEMS = ["Email", "Calendar", "Slack", "ClickUp", "Whoop", "Bank", "Invoices", "Meals"];

const INK = "#f3efe7";
const WARN = "#ff6b5a";
const OK = "#4fd1c5";
const WARM = "#ffb35c";

const clamp01 = (x: number) => Math.max(0, Math.min(1, x));
const easeInOutCubic = (x: number) => (x < 0.5 ? 4 * x * x * x : 1 - Math.pow(-2 * x + 2, 3) / 2);
const easeOutBack = (x: number) => 1 + 2.2 * Math.pow(x - 1, 3) + 1.2 * Math.pow(x - 1, 2);

/** A chip: label plus a backlog badge (before) or a tick (after). Drawn at 2x for crisp text. */
function chipTexture(label: string, badge: string | null, fontFamily: string) {
  const scale = 2;
  const font = `500 ${30 * scale}px ${fontFamily}`;
  const probe = document.createElement("canvas").getContext("2d")!;
  probe.font = font;
  const textW = probe.measureText(label).width;
  const padX = 26 * scale;
  const dot = 34 * scale;
  const h = 72 * scale;
  const w = Math.ceil(padX + textW + 18 * scale + dot + 20 * scale);
  const canvas = document.createElement("canvas");
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext("2d")!;
  const r = h / 2;
  ctx.beginPath();
  ctx.roundRect(2, 2, w - 4, h - 4, r);
  ctx.fillStyle = "rgba(22,22,22,0.92)";
  ctx.fill();
  ctx.lineWidth = 2 * scale;
  ctx.strokeStyle = badge === null ? "rgba(79,209,197,0.55)" : "rgba(255,255,255,0.16)";
  ctx.stroke();
  ctx.font = font;
  ctx.fillStyle = INK;
  ctx.textBaseline = "middle";
  ctx.fillText(label, padX, h / 2 + 1);
  const cx = w - 20 * scale - dot / 2;
  const cy = h / 2;
  ctx.beginPath();
  ctx.arc(cx, cy, dot / 2, 0, Math.PI * 2);
  ctx.fillStyle = badge === null ? OK : WARN;
  ctx.fill();
  if (badge === null) {
    ctx.strokeStyle = "#062b27";
    ctx.lineWidth = 3.5 * scale;
    ctx.lineCap = "round";
    ctx.lineJoin = "round";
    ctx.beginPath();
    ctx.moveTo(cx - 7 * scale, cy + 0.5 * scale);
    ctx.lineTo(cx - 2 * scale, cy + 5.5 * scale);
    ctx.lineTo(cx + 8 * scale, cy - 5.5 * scale);
    ctx.stroke();
  } else {
    ctx.fillStyle = "#1a0703";
    ctx.font = `700 ${(badge.length > 1 ? 17 : 19) * scale}px ${fontFamily}`;
    ctx.textAlign = "center";
    ctx.fillText(badge, cx, cy + 1);
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  return { tex, aspect: w / h };
}

/** The core's face: the Life OS mark and "One list". */
function coreTexture(fontFamily: string) {
  const s = 512;
  const canvas = document.createElement("canvas");
  canvas.width = s;
  canvas.height = s;
  const ctx = canvas.getContext("2d")!;
  ctx.fillStyle = "#f3efe7";
  ctx.fillRect(0, 0, s, s);
  // Logo (same geometry as Logo.tsx), centred in the upper part.
  ctx.save();
  ctx.translate(s / 2, s * 0.4);
  const k = 0.17;
  ctx.scale(k, k);
  ctx.translate(-877, -887);
  ctx.strokeStyle = "#111";
  ctx.lineWidth = 46;
  ctx.beginPath();
  ctx.moveTo(415, 1318);
  ctx.lineTo(415, 457);
  ctx.lineTo(1339, 457);
  ctx.lineTo(1339, 1318);
  ctx.moveTo(611, 666);
  ctx.lineTo(611, 1297);
  ctx.lineTo(1143, 1297);
  ctx.lineTo(1143, 666);
  ctx.stroke();
  ctx.restore();
  ctx.fillStyle = "#111";
  ctx.font = `600 50px ${fontFamily}`;
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.fillText("One list", s / 2, s * 0.76);
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  return tex;
}

export default function HeroScene({ onReady }: { onReady?: () => void }) {
  const canvasRef = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    let disposed = false;
    let cleanup = () => {};

    // Wait for the page font so chip labels match the page.
    document.fonts.ready.then(() => {
      if (disposed) return;
      cleanup = build(canvas, onReady) ?? (() => {});
    });
    return () => {
      disposed = true;
      cleanup();
    };
  }, [onReady]);

  return <canvas ref={canvasRef} className="block h-full w-full" aria-hidden="true" />;
}

function build(canvas: HTMLCanvasElement, onReady?: () => void) {
  let renderer: THREE.WebGLRenderer;
  try {
    renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true, powerPreference: "high-performance" });
  } catch {
    return; // No WebGL: the hero keeps its text and gradient.
  }
  const small = window.matchMedia("(max-width: 768px)").matches;
  const reduceMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  const pixelRatio = Math.min(window.devicePixelRatio || 1, small ? 1.75 : 2);
  renderer.setPixelRatio(pixelRatio);
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  const fontFamily = getComputedStyle(document.body).fontFamily || "system-ui, sans-serif";

  const scene = new THREE.Scene();
  const pmrem = new THREE.PMREMGenerator(renderer);
  const envTexture = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
  scene.environment = envTexture;
  pmrem.dispose();

  const camera = new THREE.PerspectiveCamera(34, 1, 0.1, 100);
  camera.position.set(0, 0, 9);

  const stage = new THREE.Group();
  const world = new THREE.Group(); // turned by the pointer
  stage.add(world);
  scene.add(stage);

  // ---- Core ----
  const coreGeo = new RoundedBoxGeometry(1, 1, 1, 5, 0.16);
  const faceTex = coreTexture(fontFamily);
  const plain = new THREE.MeshPhysicalMaterial({ color: INK, roughness: 0.25, clearcoat: 1, clearcoatRoughness: 0.1 });
  const face = new THREE.MeshPhysicalMaterial({ map: faceTex, roughness: 0.3, clearcoat: 1, clearcoatRoughness: 0.12 });
  // RoundedBoxGeometry groups: +x, -x, +y, -y, +z, -z
  const core = new THREE.Mesh(coreGeo, [plain, plain, plain, plain, face, plain]);
  core.scale.setScalar(0.001);
  world.add(core);

  const haloGeo = new THREE.PlaneGeometry(3.2, 3.2);
  const haloMat = new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    uniforms: { uOn: { value: 0 } },
    vertexShader: `varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }`,
    fragmentShader: `uniform float uOn; varying vec2 vUv; void main(){ float d = length(vUv-0.5); float a = smoothstep(0.5,0.0,d); gl_FragColor = vec4(1.0,0.62,0.32, a*a*0.35*uOn); }`,
  });
  const halo = new THREE.Mesh(haloGeo, haloMat);
  halo.position.z = -0.8;
  world.add(halo);

  // ---- Chips ----
  const items = small ? ITEMS.filter((i) => PHONE_ITEMS.includes(i.label)) : ITEMS;
  const n = items.length;
  const chipHeight = small ? 0.3 : 0.26;
  const rand = (a: number, b: number) => a + Math.random() * (b - a);
  type Chip = {
    sprite: THREE.Sprite;
    before: THREE.Texture;
    after: THREE.Texture;
    aspect: number;
    chaos: THREE.Vector3;
    drift: THREE.Vector3;
    angle: number;
    delay: number;
    settled: boolean;
  };
  const textures: THREE.Texture[] = [];
  const chips: Chip[] = items.map((item, i) => {
    const before = chipTexture(item.label, item.count, fontFamily);
    const after = chipTexture(item.label, null, fontFamily);
    textures.push(before.tex, after.tex);
    const mat = new THREE.SpriteMaterial({ map: before.tex, transparent: true, opacity: 0, depthWrite: false });
    const sprite = new THREE.Sprite(mat);
    sprite.scale.set(chipHeight * before.aspect, chipHeight, 1);
    world.add(sprite);
    // Scatter evenly-ish so chips don't pile up: jittered angular sectors.
    const a = (i / n) * Math.PI * 2 + rand(-0.25, 0.25);
    const rx = small ? rand(0.8, 1.6) : rand(1.3, 2.5);
    const ry = small ? rand(0.5, 1.2) : rand(0.7, 1.8);
    const chaos = new THREE.Vector3(Math.cos(a) * rx, Math.sin(a) * ry, rand(-1.4, 1.2));
    return {
      sprite,
      before: before.tex,
      after: after.tex,
      aspect: before.aspect,
      chaos,
      drift: new THREE.Vector3(rand(0, 6.28), rand(0, 6.28), rand(0, 6.28)),
      angle: (i / n) * Math.PI * 2,
      delay: i * 0.09,
      settled: false,
    };
  });

  // ---- Threads (one line per chip, core <- chip) and pulses along them ----
  const linePos = new Float32Array(n * 2 * 3);
  const lineGeo = new THREE.BufferGeometry();
  lineGeo.setAttribute("position", new THREE.BufferAttribute(linePos, 3));
  const lineMat = new THREE.LineBasicMaterial({ color: WARM, transparent: true, opacity: 0.35, depthWrite: false });
  const lines = new THREE.LineSegments(lineGeo, lineMat);
  lines.frustumCulled = false;
  world.add(lines);

  const pulsesPer = 2;
  const pulsePos = new Float32Array(n * pulsesPer * 3);
  const pulseGeo = new THREE.BufferGeometry();
  pulseGeo.setAttribute("position", new THREE.BufferAttribute(pulsePos, 3));
  const pulseMat = new THREE.PointsMaterial({
    color: WARM,
    size: 0.09,
    transparent: true,
    opacity: 0,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    map: (() => {
      const c = document.createElement("canvas");
      c.width = c.height = 64;
      const g = c.getContext("2d")!;
      const grd = g.createRadialGradient(32, 32, 0, 32, 32, 32);
      grd.addColorStop(0, "rgba(255,255,255,1)");
      grd.addColorStop(0.35, "rgba(255,200,140,0.9)");
      grd.addColorStop(1, "rgba(255,160,80,0)");
      g.fillStyle = grd;
      g.fillRect(0, 0, 64, 64);
      const t = new THREE.CanvasTexture(c);
      textures.push(t);
      return t;
    })(),
  });
  const pulses = new THREE.Points(pulseGeo, pulseMat);
  pulses.frustumCulled = false;
  world.add(pulses);

  // ---- Layout ----
  let ring = { rx: 2.5, ry: 1.0 };
  let raf = 0;
  let running = false;
  let firstFrame = true;
  let elapsed = reduceMotion ? 100 : 0;

  const resize = () => {
    const parent = canvas.parentElement!;
    const w = parent.clientWidth;
    const h = parent.clientHeight;
    renderer.setSize(w, h, false);
    const aspect = w / h;
    camera.aspect = aspect;
    const tanHalf = Math.tan((camera.fov * Math.PI) / 360);
    if (aspect >= 1.15) {
      camera.position.z = 9;
      const halfW = tanHalf * 9 * aspect;
      // Sit right of the headline, with room for the widest chip at the ring's edge.
      stage.position.set(Math.min(halfW - 2.7, 1.8), 0, 0);
      ring = { rx: 1.9, ry: 1.05 };
    } else {
      // Portrait: fit the ring's width, place it in the upper part, headline below.
      camera.position.z = Math.max(9, 1.8 / Math.max(aspect, 0.4) / tanHalf);
      const halfH = tanHalf * camera.position.z;
      stage.position.set(0, halfH * 0.4, 0);
      ring = { rx: 1.25, ry: 0.9 };
    }
    camera.updateProjectionMatrix();
    if (reduceMotion && !firstFrame) renderer.render(scene, camera);
  };
  const ro = new ResizeObserver(resize);
  ro.observe(canvas.parentElement!);
  resize();

  // ---- Input ----
  const target = { x: 0, y: 0 };
  const current = { x: 0, y: 0 };
  const onPointer = (e: PointerEvent) => {
    target.x = (e.clientX / window.innerWidth) * 2 - 1;
    target.y = (e.clientY / window.innerHeight) * 2 - 1;
  };
  const onTilt = (e: DeviceOrientationEvent) => {
    if (e.gamma == null || e.beta == null) return;
    target.x = Math.max(-1, Math.min(1, e.gamma / 35));
    target.y = Math.max(-1, Math.min(1, (e.beta - 45) / 35));
  };
  window.addEventListener("pointermove", onPointer, { passive: true });
  window.addEventListener("deviceorientation", onTilt, { passive: true });

  // ---- Timeline ----
  // 0.2-1.4 chips appear scattered, each with its backlog
  // 1.8-3.0 threads reach from each chip to the core, core appears
  // 3.0-5.0 chips are drawn into one orbit; each backlog becomes a tick on arrival
  // 5.0+    calm orbit, pulses flow in along the threads
  const T_APPEAR = 0.2;
  const T_THREADS = 1.8;
  const T_GATHER = 3.0;
  const GATHER_LEN = 1.6;
  const T_FLOW = 4.6;

  const clock = new THREE.Clock();
  const tmp = new THREE.Vector3();
  const orbitPos = new THREE.Vector3();
  let orbitSpin = 0;

  const frame = () => {
    const dt = Math.min(clock.getDelta(), 0.05);
    elapsed += dt;
    const t = elapsed;

    // Core
    const coreIn = easeOutBack(clamp01((t - T_THREADS) / 0.9));
    const breathe = 1 + Math.sin(t * 1.6) * 0.015 * clamp01(t - T_FLOW);
    core.scale.setScalar(Math.max(0.001, coreIn * 0.82 * breathe));
    core.rotation.y = Math.sin(t * 0.4) * 0.35;
    core.rotation.x = Math.sin(t * 0.3) * 0.12;
    haloMat.uniforms.uOn.value = clamp01((t - T_GATHER) / 1.5);

    if (t > T_FLOW) orbitSpin += dt * 0.09;

    chips.forEach((c, i) => {
      const mat = c.sprite.material as THREE.SpriteMaterial;
      mat.opacity = clamp01((t - T_APPEAR - c.delay) / 0.6);
      // Scattered position with a restless drift.
      const restless = 1 - clamp01((t - T_GATHER) / 1.2);
      tmp.set(
        c.chaos.x + Math.sin(t * 0.7 + c.drift.x) * 0.12 * restless,
        c.chaos.y + Math.sin(t * 0.9 + c.drift.y) * 0.1 * restless,
        c.chaos.z + Math.sin(t * 0.5 + c.drift.z) * 0.15 * restless,
      );
      // Orbit position: an ellipse around the core, front chips lower and nearer.
      const a = c.angle + orbitSpin;
      orbitPos.set(Math.cos(a) * ring.rx, Math.sin(a) * ring.ry, -Math.sin(a) * 0.9);
      const g = easeInOutCubic(clamp01((t - T_GATHER - c.delay) / GATHER_LEN));
      c.sprite.position.lerpVectors(tmp, orbitPos, g);
      if (g > 0.97 && !c.settled) {
        c.settled = true;
        mat.map = c.after;
        mat.needsUpdate = true;
      }
      const pop = c.settled ? 1 + 0.12 * Math.max(0, 1 - (t - (T_GATHER + c.delay + GATHER_LEN)) * 3) : 1;
      c.sprite.scale.set(chipHeight * c.aspect * pop, chipHeight * pop, 1);

      // Thread grows from chip toward the core.
      const grow = easeInOutCubic(clamp01((t - T_THREADS - c.delay * 0.6) / 0.9));
      const p = c.sprite.position;
      linePos.set([p.x, p.y, p.z], i * 6);
      linePos.set([p.x + (0 - p.x) * grow, p.y + (0 - p.y) * grow, p.z + (0 - p.z) * grow], i * 6 + 3);

      // Pulses travel chip -> core once everything has settled.
      for (let k = 0; k < pulsesPer; k++) {
        const u = (t * 0.55 + i * 0.37 + k / pulsesPer) % 1;
        pulsePos.set([p.x * (1 - u), p.y * (1 - u), p.z * (1 - u)], (i * pulsesPer + k) * 3);
      }
    });
    lineGeo.attributes.position.needsUpdate = true;
    pulseGeo.attributes.position.needsUpdate = true;
    lineMat.opacity = 0.32 - 0.12 * clamp01((t - T_FLOW) / 1.5);
    pulseMat.opacity = clamp01((t - T_FLOW) / 1.2);

    current.x += (target.x - current.x) * 0.05;
    current.y += (target.y - current.y) * 0.05;
    world.rotation.y = current.x * 0.35;
    world.rotation.x = current.y * 0.18;

    renderer.render(scene, camera);
    if (firstFrame) {
      firstFrame = false;
      onReady?.();
    }
    if (running && !reduceMotion) raf = requestAnimationFrame(frame);
  };

  const start = () => {
    if (running) return;
    running = true;
    clock.getDelta();
    raf = requestAnimationFrame(frame);
  };
  const stop = () => {
    running = false;
    cancelAnimationFrame(raf);
  };

  let onScreen = true;
  const io = new IntersectionObserver(([entry]) => {
    onScreen = entry.isIntersecting;
    if (onScreen && !document.hidden) start();
    else stop();
  });
  io.observe(canvas);
  const onVisibility = () => (document.hidden || !onScreen ? stop() : start());
  document.addEventListener("visibilitychange", onVisibility);
  start();

  return () => {
    stop();
    io.disconnect();
    ro.disconnect();
    document.removeEventListener("visibilitychange", onVisibility);
    window.removeEventListener("pointermove", onPointer);
    window.removeEventListener("deviceorientation", onTilt);
    chips.forEach((c) => c.sprite.material.dispose());
    textures.forEach((t) => t.dispose());
    faceTex.dispose();
    [coreGeo, haloGeo, lineGeo, pulseGeo].forEach((g) => g.dispose());
    [plain, face, haloMat, lineMat, pulseMat].forEach((m) => m.dispose());
    envTexture.dispose();
    renderer.dispose();
  };
}

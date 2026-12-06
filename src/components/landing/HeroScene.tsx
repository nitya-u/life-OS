"use client";
import { useEffect, useRef } from "react";
import * as THREE from "three";
import { RoomEnvironment } from "three/examples/jsm/environments/RoomEnvironment.js";
import { RoundedBoxGeometry } from "three/examples/jsm/geometries/RoundedBoxGeometry.js";

/**
 * The landing hero: Nitya's mark as glossy 3D beams that assemble on load, with
 * coloured streams (mail, calendar, health, money) spiralling into its core.
 * Particles move on the GPU, the loop pauses off-screen, and pixel ratio is capped
 * so it stays smooth on a phone.
 */

// Logo paths in SVG units (see Logo.tsx): an open arch and a U inside it.
const STROKE = 40;
const DEPTH = 78;
const OUTER: [number, number, number, number][] = [
  [415, 457, 415, 1318],
  [415, 457, 1339, 457],
  [1339, 457, 1339, 1318],
];
const INNER: [number, number, number, number][] = [
  [611, 666, 611, 1297],
  [611, 1297, 1143, 1297],
  [1143, 666, 1143, 1297],
];
const CX = 877;
const CY = 887;
const UNIT = 1 / 440;

const STREAM_COLOURS = ["#ffb35c", "#ff6b5a", "#4fd1c5", "#cfe3ff", "#ffffff"];

const VERT = /* glsl */ `
uniform float uTime;
uniform float uPixelRatio;
uniform float uIntro;
attribute vec4 aSeed;
attribute vec3 aColor;
varying vec3 vColor;
varying float vAlpha;
void main() {
  float life = fract(aSeed.w + uTime * aSeed.z);
  float r = mix(aSeed.y, 0.12, life * life);
  float ang = aSeed.x + life * 5.4;
  float lift = (fract(aSeed.w * 7.31) - 0.5) * 1.6 * (1.0 - life);
  vec3 p = vec3(cos(ang) * r, lift + sin(ang * 3.0 + aSeed.w * 20.0) * 0.06 * r, sin(ang) * r);
  vec4 mv = modelViewMatrix * vec4(p, 1.0);
  gl_Position = projectionMatrix * mv;
  gl_PointSize = mix(5.5, 1.6, life) * uPixelRatio * (7.0 / -mv.z);
  vColor = aColor;
  vAlpha = smoothstep(0.0, 0.12, life) * (1.0 - smoothstep(0.82, 1.0, life)) * uIntro;
}`;

const FRAG = /* glsl */ `
varying vec3 vColor;
varying float vAlpha;
void main() {
  float d = length(gl_PointCoord - 0.5);
  float a = smoothstep(0.5, 0.0, d);
  gl_FragColor = vec4(vColor, a * vAlpha * 0.9);
}`;

const easeOutExpo = (x: number) => (x >= 1 ? 1 : 1 - Math.pow(2, -10 * x));

export default function HeroScene({ onReady }: { onReady?: () => void }) {
  const canvasRef = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    let renderer: THREE.WebGLRenderer;
    try {
      renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true, powerPreference: "high-performance" });
    } catch {
      return; // No WebGL: the static logo behind the canvas stays.
    }

    const small = window.matchMedia("(max-width: 768px)").matches;
    const reduceMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    const pixelRatio = Math.min(window.devicePixelRatio || 1, small ? 1.5 : 2);
    renderer.setPixelRatio(pixelRatio);
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.05;

    const scene = new THREE.Scene();
    const pmrem = new THREE.PMREMGenerator(renderer);
    const envTexture = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
    scene.environment = envTexture;
    pmrem.dispose();

    const camera = new THREE.PerspectiveCamera(32, 1, 0.1, 100);
    camera.position.set(0, 0, 8);

    const key = new THREE.DirectionalLight("#ffd7a8", 2.2);
    key.position.set(3, 4, 5);
    const rim = new THREE.DirectionalLight("#4fd1c5", 3);
    rim.position.set(-4, -1, -4);
    scene.add(key, rim);

    // ---- The mark ----
    const stage = new THREE.Group(); // positioned per layout
    const mark = new THREE.Group(); // rotated by pointer + idle
    stage.add(mark);
    scene.add(stage);

    const outerMat = new THREE.MeshPhysicalMaterial({
      color: "#f3efe7",
      roughness: 0.16,
      metalness: 0.05,
      clearcoat: 1,
      clearcoatRoughness: 0.08,
    });
    const innerMat = new THREE.MeshPhysicalMaterial({
      color: "#ffb35c",
      emissive: "#ff6a2b",
      emissiveIntensity: 0.55,
      roughness: 0.22,
      metalness: 0.35,
      clearcoat: 1,
    });

    type Beam = { mesh: THREE.Mesh; from: THREE.Vector3; fromRot: THREE.Euler; to: THREE.Vector3; delay: number };
    const beams: Beam[] = [];
    const geometries: THREE.BufferGeometry[] = [];
    const addBeams = (segs: typeof OUTER, mat: THREE.Material, baseDelay: number) => {
      segs.forEach(([x1, y1, x2, y2], i) => {
        const w = (Math.abs(x2 - x1) + STROKE) * UNIT;
        const h = (Math.abs(y2 - y1) + STROKE) * UNIT;
        const geo = new RoundedBoxGeometry(w, h, DEPTH * UNIT, 3, 0.018);
        geometries.push(geo);
        const mesh = new THREE.Mesh(geo, mat);
        const to = new THREE.Vector3(((x1 + x2) / 2 - CX) * UNIT, -((y1 + y2) / 2 - CY) * UNIT, 0);
        const dir = new THREE.Vector3(Math.random() - 0.5, Math.random() - 0.5, Math.random() * 0.6 + 0.4).normalize();
        const from = to.clone().addScaledVector(dir, 4 + Math.random() * 2);
        const fromRot = new THREE.Euler((Math.random() - 0.5) * 3, (Math.random() - 0.5) * 3, (Math.random() - 0.5) * 2);
        mesh.position.copy(reduceMotion ? to : from);
        if (!reduceMotion) mesh.rotation.copy(fromRot);
        mark.add(mesh);
        beams.push({ mesh, from, fromRot, to, delay: baseDelay + i * 0.12 });
      });
    };
    addBeams(OUTER, outerMat, 0.1);
    addBeams(INNER, innerMat, 0.55);

    // A soft glow card behind the U.
    const glowGeo = new THREE.PlaneGeometry(2.2, 2.2);
    const glowMat = new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      uniforms: { uIntro: { value: reduceMotion ? 1 : 0 } },
      vertexShader: `varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }`,
      fragmentShader: `uniform float uIntro; varying vec2 vUv; void main(){ float d = length(vUv - 0.5); float a = smoothstep(0.5, 0.0, d); gl_FragColor = vec4(1.0, 0.55, 0.25, a * a * 0.55 * uIntro); }`,
    });
    const glow = new THREE.Mesh(glowGeo, glowMat);
    glow.position.set(0, -0.35, -0.4);
    mark.add(glow);

    // ---- Streams flowing into the core ----
    const count = small ? 1100 : 2200;
    const seeds = new Float32Array(count * 4);
    const colours = new Float32Array(count * 3);
    const palette = STREAM_COLOURS.map((c) => new THREE.Color(c));
    for (let i = 0; i < count; i++) {
      seeds[i * 4] = Math.random() * Math.PI * 2;
      seeds[i * 4 + 1] = 1.6 + Math.pow(Math.random(), 0.7) * 2.8;
      seeds[i * 4 + 2] = 0.03 + Math.random() * 0.06;
      seeds[i * 4 + 3] = Math.random();
      const c = palette[Math.floor(Math.random() * palette.length)];
      colours.set([c.r, c.g, c.b], i * 3);
    }
    const streamGeo = new THREE.BufferGeometry();
    streamGeo.setAttribute("position", new THREE.BufferAttribute(new Float32Array(count * 3), 3));
    streamGeo.setAttribute("aSeed", new THREE.BufferAttribute(seeds, 4));
    streamGeo.setAttribute("aColor", new THREE.BufferAttribute(colours, 3));
    const streamMat = new THREE.ShaderMaterial({
      vertexShader: VERT,
      fragmentShader: FRAG,
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      uniforms: { uTime: { value: 0 }, uPixelRatio: { value: pixelRatio }, uIntro: { value: reduceMotion ? 1 : 0 } },
    });
    const streams = new THREE.Points(streamGeo, streamMat);
    streams.frustumCulled = false;
    streams.rotation.x = 0.42;
    streams.position.set(0, -0.3, -0.6);
    stage.add(streams);

    let raf = 0;
    let running = false;
    let readySent = false;
    let elapsed = 0;

    // ---- Layout ----
    const resize = () => {
      const parent = canvas.parentElement!;
      const w = parent.clientWidth;
      const h = parent.clientHeight;
      renderer.setSize(w, h, false);
      const aspect = w / h;
      camera.aspect = aspect;
      if (aspect >= 1.15) {
        // Desktop: mark sits right of the headline.
        camera.position.z = 8;
        stage.position.set(Math.min(1.9, aspect * 0.95), 0.05, 0);
        stage.scale.setScalar(1);
      } else {
        // Phone / portrait: mark in the upper half, text below.
        camera.position.z = 8 / Math.max(aspect, 0.5) * 0.62;
        stage.position.set(0, 0.95 / Math.max(aspect, 0.5) * 0.62, 0);
        stage.scale.setScalar(0.82);
      }
      camera.updateProjectionMatrix();
      if (reduceMotion && readySent) renderer.render(scene, camera);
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
      target.x = Math.max(-1, Math.min(1, e.gamma / 30));
      target.y = Math.max(-1, Math.min(1, (e.beta - 45) / 30));
    };
    window.addEventListener("pointermove", onPointer, { passive: true });
    window.addEventListener("deviceorientation", onTilt, { passive: true });

    // ---- Loop ----
    const clock = new THREE.Clock();

    const frame = () => {
      const dt = Math.min(clock.getDelta(), 0.05);
      elapsed += dt;
      const t = elapsed;

      for (const b of beams) {
        const p = reduceMotion ? 1 : easeOutExpo(Math.max(0, Math.min(1, (t - b.delay) / 1.6)));
        b.mesh.position.lerpVectors(b.from, b.to, p);
        b.mesh.rotation.set(b.fromRot.x * (1 - p), b.fromRot.y * (1 - p), b.fromRot.z * (1 - p));
      }
      const intro = reduceMotion ? 1 : Math.min(1, Math.max(0, (t - 0.9) / 1.4));
      streamMat.uniforms.uIntro.value = intro;
      glowMat.uniforms.uIntro.value = intro;
      streamMat.uniforms.uTime.value = t;

      current.x += (target.x - current.x) * 0.05;
      current.y += (target.y - current.y) * 0.05;
      const idle = reduceMotion ? 0 : 1;
      mark.rotation.y = Math.sin(t * 0.35) * 0.32 * idle + current.x * 0.45;
      mark.rotation.x = Math.sin(t * 0.27) * 0.06 * idle + current.y * 0.22;
      mark.position.y = Math.sin(t * 0.9) * 0.05 * idle;
      streams.rotation.y = current.x * 0.25;

      renderer.render(scene, camera);
      if (!readySent) {
        readySent = true;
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
      geometries.forEach((g) => g.dispose());
      glowGeo.dispose();
      streamGeo.dispose();
      [outerMat, innerMat, glowMat, streamMat].forEach((m) => m.dispose());
      envTexture.dispose();
      renderer.dispose();
    };
  }, [onReady]);

  return <canvas ref={canvasRef} className="block h-full w-full" aria-hidden="true" />;
}

import * as THREE_NS from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { DRACOLoader } from 'three/examples/jsm/loaders/DRACOLoader.js';
import { clone as cloneSkeleton } from 'three/examples/jsm/utils/SkeletonUtils.js';
import {
  detectInitialLanguage,
  persistLanguage,
  translate as i18nTranslate,
  isSupportedLang,
  DEFAULT_LANG,
  LANGUAGES
} from './i18n.js';
/** @type {any} */
const THREE = THREE_NS;
const SkeletonUtils = { clone: cloneSkeleton };

export function initWizardChess() {
    // =========================================================================
    // Localization
    // =========================================================================
    let currentLang = detectInitialLanguage();

    function t(key, vars) {
      return i18nTranslate(currentLang, key, vars);
    }

    function pieceLabel(type) {
      const label = i18nTranslate(currentLang, `piece.${type}`);
      return label || t('piece.unknown');
    }

    function getLanguage() {
      return currentLang;
    }

    // =========================================================================
    // Constants & Board Coordinates
    // =========================================================================
    const PIECE_TYPES = ['pawn', 'rook', 'knight', 'bishop', 'queen', 'king'];
    const PIECE_VALUES = { pawn: 100, knight: 320, bishop: 330, rook: 500, queen: 900, king: 20000 };
    const BOARD_SQ_SIZE = 0.34;
    const BOARD_SURFACE_Y = 0.775;

    function boardToWorld(r, c) {
      return new THREE.Vector3(
        (c - 3.5) * BOARD_SQ_SIZE,
        BOARD_SURFACE_Y,
        (r - 3.5) * BOARD_SQ_SIZE
      );
    }

    function easeInOutCubic(x) {
      return x < 0.5 ? 4 * x * x * x : 1 - Math.pow(-2 * x + 2, 3) / 2;
    }

    function easeOutCubic(x) {
      return 1 - Math.pow(1 - x, 3);
    }

    // =========================================================================
    // Scene, Camera, Renderer, and Cathedral Lighting
    // =========================================================================
    const container = document.getElementById('canvas-container') || document.getElementById('viewport-container');
    if (container) container.innerHTML = '';
    const isAutomatedTest = Boolean(
      navigator.webdriver || new URLSearchParams(window.location.search).get('autotest') === '1'
    );
    const renderer = new THREE.WebGLRenderer({
      antialias: true,
      powerPreference: 'high-performance',
      preserveDrawingBuffer: isAutomatedTest
    });
    renderer.setSize(window.innerWidth, window.innerHeight);
    renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    renderer.shadowMap.autoUpdate = false;
    renderer.shadowMap.needsUpdate = true;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.24;
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    container.appendChild(renderer.domElement);

    const scene = new THREE.Scene();
    scene.background = new THREE.Color(0x0a0e27);
    scene.fog = new THREE.FogExp2(0x0a0e27, 0.015);

    // Storage access guarded against private-mode / disabled-storage exceptions
    function readStorage(key) {
      try { return localStorage.getItem(key); } catch (err) { return null; }
    }
    function writeStorage(key, value) {
      try { localStorage.setItem(key, value); } catch (err) {}
    }

    // ---- Dual scene: castle (cathedral GLB) vs starfield (procedural) ----
    let cathedralRoot = null;
    let cathedralLoaded = false;
    let cathedralError = null;
    let sceneMode = readStorage('wizardchess.scene') === 'starfield' ? 'starfield' : 'castle';
    let qualityLevel = 'medium';

    function createNebulaTexture() {
      const canvas = document.createElement('canvas');
      canvas.width = 256;
      canvas.height = 256;
      const ctx = canvas.getContext('2d');
      const grad = ctx.createRadialGradient(128, 128, 4, 128, 128, 128);
      grad.addColorStop(0.0, 'rgba(255, 255, 255, 0.85)');
      grad.addColorStop(0.35, 'rgba(255, 255, 255, 0.28)');
      grad.addColorStop(0.7, 'rgba(255, 255, 255, 0.07)');
      grad.addColorStop(1.0, 'rgba(255, 255, 255, 0.0)');
      ctx.fillStyle = grad;
      ctx.fillRect(0, 0, 256, 256);
      const tex = new THREE.CanvasTexture(canvas);
      tex.colorSpace = THREE.SRGBColorSpace;
      return tex;
    }

    // ---- Quality tiers: render scale, shadows, and starfield density/detail ----
    const QUALITY_LEVELS = ['ultra-low', 'low', 'medium-low', 'medium', 'medium-high', 'high', 'ultra'];
    const QUALITY_PRESETS = {
      'ultra-low':  { pixelRatio: 1,    shadows: false, stars: 400,  nebulae: 1, galaxies: 1, galaxyScale: 0.6,  meteors: 2, comets: 1, detail: false },
      'low':        { pixelRatio: 1,    shadows: false, stars: 700,  nebulae: 1, galaxies: 1, galaxyScale: 0.75, meteors: 3, comets: 1, detail: false },
      'medium-low': { pixelRatio: 1.25, shadows: true,  stars: 1100, nebulae: 2, galaxies: 2, galaxyScale: 0.85, meteors: 4, comets: 2, detail: false },
      'medium':     { pixelRatio: 1.5,  shadows: true,  stars: 1700, nebulae: 3, galaxies: 3, galaxyScale: 1.0,  meteors: 5, comets: 2, detail: false },
      'medium-high':{ pixelRatio: 1.75, shadows: true,  stars: 2300, nebulae: 3, galaxies: 3, galaxyScale: 1.15, meteors: 6, comets: 2, detail: true  },
      'high':       { pixelRatio: 2,    shadows: true,  stars: 3000, nebulae: 3, galaxies: 3, galaxyScale: 1.3,  meteors: 7, comets: 3, detail: true  },
      'ultra':      { pixelRatio: 2,    shadows: true,  stars: 4000, nebulae: 4, galaxies: 6, galaxyScale: 1.5,  meteors: 12, comets: 4, detail: true, farStars: 2000, ultraFarStars: 2500, clusters: 6, globulars: 3, planets: 4, ringedPlanets: 2, distantGalaxies: 24, binaryStars: 6, motes: 60, emissionNebulae: 2, milkyWay: true, accretion: 220, supernovae: 3, twinkle: true, twinkleCount: 56, fireballs: 4, dustScale: 0.4, doubleTail: true }
    };
    const DEFAULT_QUALITY = 'medium';
    function resolveQualityLevel(raw) {
      return QUALITY_LEVELS.includes(raw) ? raw : DEFAULT_QUALITY;
    }
    function disposeObject3D(root) {
      root.traverse((o) => {
        if (o.geometry) o.geometry.dispose();
        if (o.material) {
          const ms = Array.isArray(o.material) ? o.material : [o.material];
          for (const m of ms) { if (m.map && !m.map.userData?.shared) m.map.dispose(); m.dispose(); }
        }
      });
    }
    qualityLevel = resolveQualityLevel(readStorage('wizardchess.quality'));

    function randGaussian() {
      let u = 0;
      let v = 0;
      while (u === 0) u = Math.random();
      while (v === 0) v = Math.random();
      return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v);
    }

    function createTailTexture() {
      const canvas = document.createElement('canvas');
      canvas.width = 256;
      canvas.height = 32;
      const ctx = canvas.getContext('2d');
      const grad = ctx.createLinearGradient(0, 0, 256, 0);
      grad.addColorStop(0.0, 'rgba(255, 255, 255, 0.95)');
      grad.addColorStop(0.25, 'rgba(255, 255, 255, 0.35)');
      grad.addColorStop(1.0, 'rgba(255, 255, 255, 0.0)');
      ctx.fillStyle = grad;
      ctx.fillRect(0, 0, 256, 32);
      const tex = new THREE.CanvasTexture(canvas);
      tex.colorSpace = THREE.SRGBColorSpace;
      return tex;
    }

    // Shared singleton sky textures: the same radial/linear gradient is reused by
    // every sprite so quality switches do not re-bake and re-upload duplicate canvases.
    let _nebulaTex = null;
    let _tailTex = null;
    function getNebulaTex() {
      if (!_nebulaTex) {
        _nebulaTex = createNebulaTexture();
        _nebulaTex.userData.shared = true;
      }
      return _nebulaTex;
    }
    function getTailTex() {
      if (!_tailTex) {
        _tailTex = createTailTexture();
        _tailTex.userData.shared = true;
      }
      return _tailTex;
    }

    function buildGalaxy(def, pointScale = 1) {
      const { center, radius, inner, outer, tiltX, tiltZ, spin } = def;
      const points = Math.max(120, Math.round(def.points * pointScale));
      const pos = new Float32Array(points * 3);
      const col = new Float32Array(points * 3);
      const cInner = new THREE.Color(inner);
      const cOuter = new THREE.Color(outer);
      const arms = 2;
      for (let i = 0; i < points; i++) {
        const t = Math.pow(Math.random(), 0.6);
        const arm = i % arms;
        const ang = arm * (Math.PI * 2 / arms) + t * spin + randGaussian() * 0.12;
        const r = radius * (0.12 + 0.88 * t);
        const x = r * Math.cos(ang);
        const z = r * Math.sin(ang);
        const y = randGaussian() * 0.3 * (1.1 - t * 0.6);
        pos[i * 3] = x;
        pos[i * 3 + 1] = y;
        pos[i * 3 + 2] = z;
        const c = cInner.clone().lerp(cOuter, t);
        const bright = (1 - t * 0.35) * (0.7 + Math.random() * 0.5);
        col[i * 3] = c.r * bright;
        col[i * 3 + 1] = c.g * bright;
        col[i * 3 + 2] = c.b * bright;
      }
      const geo = new THREE.BufferGeometry();
      geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
      geo.setAttribute('color', new THREE.BufferAttribute(col, 3));
      const mat = new THREE.PointsMaterial({
        size: 0.18,
        vertexColors: true,
        transparent: true,
        opacity: 1.0,
        depthWrite: false,
        sizeAttenuation: true
      });
      const disk = new THREE.Points(geo, mat);
      const coreMat = new THREE.SpriteMaterial({
        map: getNebulaTex(),
        color: inner,
        transparent: true,
        opacity: 0.9,
        depthWrite: false,
        blending: THREE.AdditiveBlending
      });
      const core = new THREE.Sprite(coreMat);
      core.scale.set(radius * 0.5, radius * 0.5, 1);
      const group = new THREE.Group();
      group.add(disk);
      group.add(core);
      group.position.fromArray(center);
      group.rotation.x = tiltX;
      group.rotation.z = tiltZ;
      return group;
    }

    function buildDustBand(count) {
      const pos = new Float32Array(count * 3);
      const col = new Float32Array(count * 3);
      const palette = [
        new THREE.Color(0xffffff),
        new THREE.Color(0x7ce8ff),
        new THREE.Color(0xe040fb)
      ];
      for (let i = 0; i < count; i++) {
        const ang = Math.random() * Math.PI * 2;
        const r = 24 + randGaussian() * 3;
        pos[i * 3] = Math.cos(ang) * r;
        pos[i * 3 + 1] = Math.sin(ang) * 7 + randGaussian() * 1.6;
        pos[i * 3 + 2] = Math.sin(ang) * r;
        const c = palette[Math.floor(Math.random() * palette.length)];
        const dim = 0.35 + Math.random() * 0.45;
        col[i * 3] = c.r * dim;
        col[i * 3 + 1] = c.g * dim;
        col[i * 3 + 2] = c.b * dim;
      }
      const geo = new THREE.BufferGeometry();
      geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
      geo.setAttribute('color', new THREE.BufferAttribute(col, 3));
      const mat = new THREE.PointsMaterial({
        size: 0.12,
        vertexColors: true,
        transparent: true,
        opacity: 0.8,
        depthWrite: false,
        sizeAttenuation: true
      });
      return new THREE.Points(geo, mat);
    }

    function buildFarStars(count) {
      const pos = new Float32Array(count * 3);
      const col = new Float32Array(count * 3);
      const palette = [
        new THREE.Color(0xffffff),
        new THREE.Color(0x7ce8ff),
        new THREE.Color(0x4dd0e1)
      ];
      for (let i = 0; i < count; i++) {
        const r = 48 + Math.random() * 14;
        const theta = Math.random() * Math.PI * 2;
        const phi = Math.acos(2 * Math.random() - 1);
        pos[i * 3] = r * Math.sin(phi) * Math.cos(theta);
        pos[i * 3 + 1] = r * Math.cos(phi) * 0.85;
        pos[i * 3 + 2] = r * Math.sin(phi) * Math.sin(theta);
        const c = palette[Math.floor(Math.random() * palette.length)];
        const dim = 0.25 + Math.random() * 0.35;
        col[i * 3] = c.r * dim;
        col[i * 3 + 1] = c.g * dim;
        col[i * 3 + 2] = c.b * dim;
      }
      const geo = new THREE.BufferGeometry();
      geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
      geo.setAttribute('color', new THREE.BufferAttribute(col, 3));
      const mat = new THREE.PointsMaterial({
        size: 0.11,
        vertexColors: true,
        transparent: true,
        opacity: 0.8,
        depthWrite: false,
        sizeAttenuation: true
      });
      return new THREE.Points(geo, mat);
    }

    function buildStarCluster(def) {
      const { center, count, radius, color } = def;
      const pos = new Float32Array(count * 3);
      const col = new Float32Array(count * 3);
      const cCore = new THREE.Color(color);
      const cWhite = new THREE.Color(0xffffff);
      for (let i = 0; i < count; i++) {
        const gx = randGaussian() * radius;
        const gy = randGaussian() * radius * 0.7;
        const gz = randGaussian() * radius;
        pos[i * 3] = center[0] + gx;
        pos[i * 3 + 1] = center[1] + gy;
        pos[i * 3 + 2] = center[2] + gz;
        const t = Math.min(1, Math.sqrt(gx * gx + gy * gy + gz * gz) / radius);
        const c = cCore.clone().lerp(cWhite, 1 - t);
        const dim = 0.6 + Math.random() * 0.4;
        col[i * 3] = c.r * dim;
        col[i * 3 + 1] = c.g * dim;
        col[i * 3 + 2] = c.b * dim;
      }
      const geo = new THREE.BufferGeometry();
      geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
      geo.setAttribute('color', new THREE.BufferAttribute(col, 3));
      const mat = new THREE.PointsMaterial({
        size: 0.14,
        vertexColors: true,
        transparent: true,
        opacity: 0.95,
        depthWrite: false,
        sizeAttenuation: true
      });
      const group = new THREE.Group();
      group.add(new THREE.Points(geo, mat));
      const coreMat = new THREE.SpriteMaterial({
        map: getNebulaTex(),
        color: color,
        transparent: true,
        opacity: 0.5,
        depthWrite: false,
        blending: THREE.AdditiveBlending
      });
      const core = new THREE.Sprite(coreMat);
      core.scale.set(radius * 1.2, radius * 1.2, 1);
      group.add(core);
      group.position.fromArray(center);
      return group;
    }

    function buildPlanet(def, tex) {
      const mat = new THREE.SpriteMaterial({
        map: tex,
        color: def.color,
        transparent: true,
        opacity: 0.5,
        depthWrite: false,
        blending: THREE.AdditiveBlending
      });
      const sp = new THREE.Sprite(mat);
      sp.position.fromArray(def.pos);
      sp.scale.set(def.scale, def.scale, 1);
      return sp;
    }

    function buildTwinkleStars(count, tex) {
      const list = [];
      const palette = [0xffffff, 0x7ce8ff, 0xe040fb];
      for (let i = 0; i < count; i++) {
        const r = 32 + Math.random() * 18;
        const theta = Math.random() * Math.PI * 2;
        const phi = Math.acos(2 * Math.random() - 1);
        const mat = new THREE.SpriteMaterial({
          map: tex,
          color: palette[Math.floor(Math.random() * palette.length)],
          transparent: true,
          opacity: 0.7,
          depthWrite: false,
          blending: THREE.AdditiveBlending
        });
        const sp = new THREE.Sprite(mat);
        sp.position.set(
          r * Math.sin(phi) * Math.cos(theta),
          r * Math.cos(phi) * 0.85,
          r * Math.sin(phi) * Math.sin(theta)
        );
        const s = 0.22 + Math.random() * 0.18;
        sp.scale.set(s, s, 1);
        sp.userData = { phase: Math.random() * Math.PI * 2, speed: 1 + Math.random() * 2, base: 0.5 + Math.random() * 0.4 };
        list.push(sp);
      }
      return list;
    }

    // ---- Globular cluster: dense spherical core thinning outward (ultra) ----
    function buildGlobularCluster(def) {
      const { center, count, radius, color } = def;
      const pos = new Float32Array(count * 3);
      const col = new Float32Array(count * 3);
      const cEdge = new THREE.Color(color);
      const cCore = new THREE.Color(0xffffff);
      for (let i = 0; i < count; i++) {
        // exponential radial fall-off -> bright concentrated core
        const r = radius * Math.pow(Math.random(), 2.4);
        const theta = Math.random() * Math.PI * 2;
        const phi = Math.acos(2 * Math.random() - 1);
        const gx = r * Math.sin(phi) * Math.cos(theta);
        const gy = r * Math.cos(phi);
        const gz = r * Math.sin(phi) * Math.sin(theta);
        pos[i * 3] = center[0] + gx;
        pos[i * 3 + 1] = center[1] + gy;
        pos[i * 3 + 2] = center[2] + gz;
        const t = Math.min(1, r / radius);
        const c = cEdge.clone().lerp(cCore, 1 - t);
        const dim = (1 - t * 0.5) * (0.6 + Math.random() * 0.4);
        col[i * 3] = c.r * dim;
        col[i * 3 + 1] = c.g * dim;
        col[i * 3 + 2] = c.b * dim;
      }
      const geo = new THREE.BufferGeometry();
      geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
      geo.setAttribute('color', new THREE.BufferAttribute(col, 3));
      const mat = new THREE.PointsMaterial({
        size: 0.13,
        vertexColors: true,
        transparent: true,
        opacity: 0.95,
        depthWrite: false,
        sizeAttenuation: true
      });
      const group = new THREE.Group();
      group.add(new THREE.Points(geo, mat));
      const coreMat = new THREE.SpriteMaterial({
        map: getNebulaTex(),
        color: 0xfff3d6,
        transparent: true,
        opacity: 0.55,
        depthWrite: false,
        blending: THREE.AdditiveBlending
      });
      const core = new THREE.Sprite(coreMat);
      core.scale.set(radius * 0.8, radius * 0.8, 1);
      group.add(core);
      group.position.fromArray(center);
      return group;
    }

    // ---- Ringed planet with an orbiting moon (ultra) ----
    function buildRingedPlanet(def, tex) {
      const group = new THREE.Group();
      const bodyMat = new THREE.SpriteMaterial({
        map: tex,
        color: def.color,
        transparent: true,
        opacity: 0.85,
        depthWrite: false,
        blending: THREE.AdditiveBlending
      });
      const body = new THREE.Sprite(bodyMat);
      body.scale.set(def.scale, def.scale, 1);
      group.add(body);

      const ringGeo = new THREE.RingGeometry(def.scale * 1.25, def.scale * 2.1, 48);
      const ringMat = new THREE.MeshBasicMaterial({
        color: def.ringColor,
        transparent: true,
        opacity: 0.35,
        side: THREE.DoubleSide,
        depthWrite: false,
        blending: THREE.AdditiveBlending
      });
      const ring = new THREE.Mesh(ringGeo, ringMat);
      ring.rotation.x = Math.PI / 2 - (def.tilt || 0.35);
      ring.rotation.z = def.tilt || 0.35;
      group.add(ring);

      const moonMat = new THREE.SpriteMaterial({
        map: tex,
        color: def.moonColor || 0xffffff,
        transparent: true,
        opacity: 0.8,
        depthWrite: false,
        blending: THREE.AdditiveBlending
      });
      const moon = new THREE.Sprite(moonMat);
      const moonScale = def.moonScale || 0.32;
      moon.scale.set(moonScale, moonScale, 1);
      group.add(moon);

      group.position.fromArray(def.pos);
      group.userData.moon = moon;
      group.userData.moonOrbit = def.moonOrbit || def.scale * 2.6;
      group.userData.moonSpeed = def.moonSpeed || 0.5;
      group.userData.moonPhase = Math.random() * Math.PI * 2;
      moon.position.set(
        Math.cos(group.userData.moonPhase) * group.userData.moonOrbit,
        0.3 * Math.sin(group.userData.moonPhase * 2),
        Math.sin(group.userData.moonPhase) * group.userData.moonOrbit
      );
      return group;
    }

    // ---- Milky Way band: tilted dense star belt with soft glow backdrop (ultra) ----
    function buildMilkyWay() {
      const group = new THREE.Group();
      const count = 900;
      const pos = new Float32Array(count * 3);
      const col = new Float32Array(count * 3);
      // belt plane basis: tilted around X then Z
      const normal = new THREE.Vector3(0.35, 1, 0.18).normalize();
      const u = new THREE.Vector3(1, 0, 0).cross(normal).normalize();
      const v = normal.clone().cross(u).normalize();
      const center = new THREE.Vector3(0, 0, -6);
      const beltR = 26;
      const palette = [
        new THREE.Color(0xffffff),
        new THREE.Color(0x7ce8ff),
        new THREE.Color(0x4dd0e1),
        new THREE.Color(0xe040fb)
      ];
      for (let i = 0; i < count; i++) {
        const ang = Math.random() * Math.PI * 2;
        const r = beltR + randGaussian() * 2.2;
        const thick = randGaussian() * 2.6;
        const px = center.x + (u.x * Math.cos(ang) + v.x * Math.sin(ang)) * r + normal.x * thick;
        const py = center.y + (u.y * Math.cos(ang) + v.y * Math.sin(ang)) * r + normal.y * thick;
        const pz = center.z + (u.z * Math.cos(ang) + v.z * Math.sin(ang)) * r + normal.z * thick;
        pos[i * 3] = px;
        pos[i * 3 + 1] = py;
        pos[i * 3 + 2] = pz;
        const c = palette[Math.floor(Math.random() * palette.length)];
        const dim = 0.3 + Math.random() * 0.5;
        col[i * 3] = c.r * dim;
        col[i * 3 + 1] = c.g * dim;
        col[i * 3 + 2] = c.b * dim;
      }
      const geo = new THREE.BufferGeometry();
      geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
      geo.setAttribute('color', new THREE.BufferAttribute(col, 3));
      const mat = new THREE.PointsMaterial({
        size: 0.12,
        vertexColors: true,
        transparent: true,
        opacity: 0.85,
        depthWrite: false,
        sizeAttenuation: true
      });
      const belt = new THREE.Points(geo, mat);
      group.add(belt);

      const glowDefs = [
        { color: 0x2a3570, scale: 46, opacity: 0.22, pos: [0, 0, -10] },
        { color: 0x4dd0e1, scale: 30, opacity: 0.10, pos: [-8, 4, -12] },
        { color: 0xe040fb, scale: 26, opacity: 0.08, pos: [9, -3, -12] }
      ];
      for (const g of glowDefs) {
        const gmat = new THREE.SpriteMaterial({
          map: getNebulaTex(),
          color: g.color,
          transparent: true,
          opacity: g.opacity,
          depthWrite: false,
          blending: THREE.AdditiveBlending
        });
        const gsp = new THREE.Sprite(gmat);
        gsp.position.fromArray(g.pos);
        gsp.scale.set(g.scale, g.scale, 1);
        group.add(gsp);
      }
      group.userData.belt = belt;
      return group;
    }

    // ---- Tiny distant background galaxies scattered across deep space (ultra) ----
    function buildDistantGalaxies(count, tex) {
      const list = [];
      const palette = [0x7ce8ff, 0xe040fb, 0xffffff, 0xfff3d6];
      for (let i = 0; i < count; i++) {
        const r = 40 + Math.random() * 18;
        const theta = Math.random() * Math.PI * 2;
        const phi = Math.acos(2 * Math.random() - 1);
        const mat = new THREE.SpriteMaterial({
          map: tex,
          color: palette[Math.floor(Math.random() * palette.length)],
          transparent: true,
          opacity: 0.35 + Math.random() * 0.35,
          depthWrite: false,
          blending: THREE.AdditiveBlending
        });
        const sp = new THREE.Sprite(mat);
        sp.position.set(
          r * Math.sin(phi) * Math.cos(theta),
          r * Math.cos(phi) * 0.85,
          r * Math.sin(phi) * Math.sin(theta)
        );
        const s = 0.15 + Math.random() * 0.25;
        sp.scale.set(s * (1.3 + Math.random() * 0.8), s, 1);
        list.push(sp);
      }
      return list;
    }

    // ---- Binary star systems: two bright stars orbiting a common core (ultra) ----
    function buildBinaryStars(count, tex) {
      const list = [];
      const paletteA = [0xffffff, 0x7ce8ff, 0xfff3d6];
      const paletteB = [0xe040fb, 0x4dd0e1, 0xb98cff];
      for (let i = 0; i < count; i++) {
        const r = 30 + Math.random() * 16;
        const theta = Math.random() * Math.PI * 2;
        const phi = Math.acos(2 * Math.random() - 1);
        const center = new THREE.Vector3(
          r * Math.sin(phi) * Math.cos(theta),
          r * Math.cos(phi) * 0.85,
          r * Math.sin(phi) * Math.sin(theta)
        );
        const matA = new THREE.SpriteMaterial({ map: tex, color: paletteA[i % paletteA.length], transparent: true, opacity: 0.95, depthWrite: false, blending: THREE.AdditiveBlending });
        const matB = new THREE.SpriteMaterial({ map: tex, color: paletteB[i % paletteB.length], transparent: true, opacity: 0.9, depthWrite: false, blending: THREE.AdditiveBlending });
        const a = new THREE.Sprite(matA);
        const b = new THREE.Sprite(matB);
        const sA = 0.24 + Math.random() * 0.12;
        const sB = 0.18 + Math.random() * 0.1;
        a.scale.set(sA, sA, 1);
        b.scale.set(sB, sB, 1);
        const orbitR = 0.35 + Math.random() * 0.35;
        const phase = Math.random() * Math.PI * 2;
        const ox = Math.cos(phase) * orbitR;
        const oz = Math.sin(phase) * orbitR;
        a.position.set(center.x + ox, center.y, center.z + oz);
        b.position.set(center.x - ox, center.y, center.z - oz);
        list.push({
          a, b, center,
          orbitR,
          speed: 0.6 + Math.random() * 0.8,
          phase
        });
      }
      return list;
    }

    // ---- Foreground drifting dust motes for parallax depth (ultra) ----
    function buildForegroundMotes(count) {
      const pos = new Float32Array(count * 3);
      const vel = new Float32Array(count * 3);
      for (let i = 0; i < count; i++) {
        const r = 9 + Math.random() * 9;
        const theta = Math.random() * Math.PI * 2;
        const phi = Math.acos(2 * Math.random() - 1);
        pos[i * 3] = r * Math.sin(phi) * Math.cos(theta);
        pos[i * 3 + 1] = r * Math.cos(phi) * 0.8;
        pos[i * 3 + 2] = r * Math.sin(phi) * Math.sin(theta);
        vel[i * 3] = (Math.random() - 0.5) * 0.35;
        vel[i * 3 + 1] = (Math.random() - 0.5) * 0.25;
        vel[i * 3 + 2] = (Math.random() - 0.5) * 0.35;
      }
      const geo = new THREE.BufferGeometry();
      geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
      const mat = new THREE.PointsMaterial({
        size: 0.07,
        color: 0x9fdcff,
        transparent: true,
        opacity: 0.5,
        depthWrite: false,
        sizeAttenuation: true
      });
      const points = new THREE.Points(geo, mat);
      points.userData.vel = vel;
      return points;
    }

    // ---- Multi-cloud emission nebula with embedded bright stars (ultra) ----
    function buildEmissionNebula(def, tex) {
      const group = new THREE.Group();
      const cloudScales = [1, 0.68, 0.45];
      const cloudOpacity = [def.opacity, def.opacity * 0.8, def.opacity * 0.6];
      const offsets = [[0, 0, 0], [0.35, -0.2, 0.1], [-0.3, 0.25, -0.05]];
      for (let ci = 0; ci < def.colors.length; ci++) {
        const cmat = new THREE.SpriteMaterial({
          map: tex,
          color: def.colors[ci],
          transparent: true,
          opacity: cloudOpacity[ci],
          depthWrite: false,
          blending: THREE.AdditiveBlending
        });
        const csp = new THREE.Sprite(cmat);
        csp.position.fromArray(offsets[ci]);
        csp.scale.set(def.scale * cloudScales[ci], def.scale * cloudScales[ci], 1);
        group.add(csp);
      }
      const starCount = 7;
      for (let si = 0; si < starCount; si++) {
        const smat = new THREE.SpriteMaterial({
          map: tex,
          color: 0xffffff,
          transparent: true,
          opacity: 0.7,
          depthWrite: false,
          blending: THREE.AdditiveBlending
        });
        const ssp = new THREE.Sprite(smat);
        ssp.position.set(
          (Math.random() - 0.5) * def.scale * 0.6,
          (Math.random() - 0.5) * def.scale * 0.6,
          (Math.random() - 0.5) * 0.3
        );
        const ss = 0.1 + Math.random() * 0.12;
        ssp.scale.set(ss, ss, 1);
        group.add(ssp);
      }
      group.position.fromArray(def.pos);
      return group;
    }

    // ---- Ultra-distant extremely faint star shell (ultra) ----
    function buildUltraFarStars(count) {
      const pos = new Float32Array(count * 3);
      const col = new Float32Array(count * 3);
      const palette = [
        new THREE.Color(0xffffff),
        new THREE.Color(0x7ce8ff),
        new THREE.Color(0xb98cff)
      ];
      for (let i = 0; i < count; i++) {
        const r = 55 + Math.random() * 18;
        const theta = Math.random() * Math.PI * 2;
        const phi = Math.acos(2 * Math.random() - 1);
        pos[i * 3] = r * Math.sin(phi) * Math.cos(theta);
        pos[i * 3 + 1] = r * Math.cos(phi) * 0.85;
        pos[i * 3 + 2] = r * Math.sin(phi) * Math.sin(theta);
        const c = palette[Math.floor(Math.random() * palette.length)];
        const dim = 0.10 + Math.random() * 0.16;
        col[i * 3] = c.r * dim;
        col[i * 3 + 1] = c.g * dim;
        col[i * 3 + 2] = c.b * dim;
      }
      const geo = new THREE.BufferGeometry();
      geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
      geo.setAttribute('color', new THREE.BufferAttribute(col, 3));
      const mat = new THREE.PointsMaterial({
        size: 0.09,
        vertexColors: true,
        transparent: true,
        opacity: 0.7,
        depthWrite: false,
        sizeAttenuation: true
      });
      return new THREE.Points(geo, mat);
    }

    // ---- Gravitational accretion disk: stars slowly spiral inward to a core (ultra) ----
    function buildAccretion(def, tex) {
      const group = new THREE.Group();
      const innerR = def.innerR || 0.6;
      const outerR = def.outerR || 6.0;
      const states = [];
      const pos = new Float32Array(def.count * 3);
      const col = new Float32Array(def.count * 3);
      const cInner = new THREE.Color(0xfff3d6);
      const cMid = new THREE.Color(0x4dd0e1);
      const cOuter = new THREE.Color(0xe040fb);
      for (let i = 0; i < def.count; i++) {
        const r = innerR + Math.random() * (outerR - innerR);
        const angle = Math.random() * Math.PI * 2;
        states.push({
          r,
          angle,
          speed: 0.28 / Math.sqrt(Math.max(r, 0.4)),
          infall: 0.006 + Math.random() * 0.006,
          thick: randGaussian() * 0.35 * (r / outerR)
        });
        pos[i * 3] = Math.cos(angle) * r;
        pos[i * 3 + 1] = states[i].thick;
        pos[i * 3 + 2] = Math.sin(angle) * r;
        const t = (r - innerR) / (outerR - innerR);
        let cr, cg, cb;
        if (t < 0.5) {
          const k = t * 2;
          cr = cInner.r + (cMid.r - cInner.r) * k;
          cg = cInner.g + (cMid.g - cInner.g) * k;
          cb = cInner.b + (cMid.b - cInner.b) * k;
        } else {
          const k = (t - 0.5) * 2;
          cr = cMid.r + (cOuter.r - cMid.r) * k;
          cg = cMid.g + (cOuter.g - cMid.g) * k;
          cb = cMid.b + (cOuter.b - cMid.b) * k;
        }
        const bright = (1 - t * 0.45) * 0.9;
        col[i * 3] = cr * bright;
        col[i * 3 + 1] = cg * bright;
        col[i * 3 + 2] = cb * bright;
      }
      const geo = new THREE.BufferGeometry();
      geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
      geo.setAttribute('color', new THREE.BufferAttribute(col, 3));
      const mat = new THREE.PointsMaterial({
        size: 0.13,
        vertexColors: true,
        transparent: true,
        opacity: 0.95,
        depthWrite: false,
        sizeAttenuation: true
      });
      const disk = new THREE.Points(geo, mat);
      group.add(disk);

      // dense dark core with a bright additive halo
      const coreMat = new THREE.SpriteMaterial({
        map: tex,
        color: 0x05071a,
        transparent: true,
        opacity: 0.95,
        depthWrite: false
      });
      const core = new THREE.Sprite(coreMat);
      core.scale.set(innerR * 1.4, innerR * 1.4, 1);
      group.add(core);

      const haloMat = new THREE.SpriteMaterial({
        map: tex,
        color: def.haloColor || 0x4dd0e1,
        transparent: true,
        opacity: 0.5,
        depthWrite: false,
        blending: THREE.AdditiveBlending
      });
      const halo = new THREE.Sprite(haloMat);
      halo.scale.set(innerR * 3.2, innerR * 3.2, 1);
      group.add(halo);

      group.position.fromArray(def.center);
      group.rotation.x = def.tiltX || 0.5;
      group.rotation.z = def.tiltZ || -0.2;
      group.userData.disk = disk;
      group.userData.states = states;
      group.userData.core = core;
      group.userData.halo = halo;
      group.userData.innerR = innerR;
      group.userData.outerR = outerR;
      group.userData.cInner = cInner;
      group.userData.cMid = cMid;
      group.userData.cOuter = cOuter;
      return group;
    }

    // ---- Occasional distant supernova flash: long wait, brief bright burst (ultra) ----
    function buildSupernovae(count, tex) {
      const list = [];
      for (let i = 0; i < count; i++) {
        const r = 34 + Math.random() * 20;
        const theta = Math.random() * Math.PI * 2;
        const phi = Math.acos(2 * Math.random() - 1);
        const mat = new THREE.SpriteMaterial({
          map: tex,
          color: i % 2 === 0 ? 0xffffff : 0x7ce8ff,
          transparent: true,
          opacity: 0,
          depthWrite: false,
          blending: THREE.AdditiveBlending
        });
        const sp = new THREE.Sprite(mat);
        sp.position.set(
          r * Math.sin(phi) * Math.cos(theta),
          r * Math.cos(phi) * 0.85,
          r * Math.sin(phi) * Math.sin(theta)
        );
        const baseScale = 0.3 + Math.random() * 0.2;
        sp.scale.set(baseScale, baseScale, 1);
        sp.userData = { state: 'wait', life: 0, wait: 4 + Math.random() * 10, maxLife: 1.4 + Math.random() * 0.8, baseScale };
        list.push(sp);
      }
      return list;
    }

    function createStarfieldGroup(preset) {
      const group = new THREE.Group();
      const p = preset || QUALITY_PRESETS[DEFAULT_QUALITY];
      const nebulaTex = getNebulaTex();
      const tailTex = getTailTex();

      // ---- Background star shell ----
      const positions = new Float32Array(p.stars * 3);
      const colors = new Float32Array(p.stars * 3);
      const palette = [
        new THREE.Color(0xffffff),
        new THREE.Color(0x7ce8ff),
        new THREE.Color(0x4dd0e1),
        new THREE.Color(0xe040fb)
      ];
      for (let i = 0; i < p.stars; i++) {
        const r = 30 + Math.random() * 26;
        const theta = Math.random() * Math.PI * 2;
        const phi = Math.acos(2 * Math.random() - 1);
        positions[i * 3] = r * Math.sin(phi) * Math.cos(theta);
        positions[i * 3 + 1] = r * Math.cos(phi) * 0.85;
        positions[i * 3 + 2] = r * Math.sin(phi) * Math.sin(theta);
        const c = palette[Math.floor(Math.random() * palette.length)];
        const dim = 0.55 + Math.random() * 0.45;
        colors[i * 3] = c.r * dim;
        colors[i * 3 + 1] = c.g * dim;
        colors[i * 3 + 2] = c.b * dim;
      }
      const starGeo = new THREE.BufferGeometry();
      starGeo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
      starGeo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
      const starMat = new THREE.PointsMaterial({
        size: 0.17,
        vertexColors: true,
        transparent: true,
        opacity: 0.95,
        depthWrite: false,
        sizeAttenuation: true
      });
      group.add(new THREE.Points(starGeo, starMat));

      // ---- Fine dust band (high-detail tiers only) ----
      const dustScale = p.dustScale || 0.25;
      if (p.detail) {
        group.add(buildDustBand(Math.round(p.stars * dustScale)));
      }

      // ---- Distant faint star shell (ultra) ----
      if (p.farStars) {
        group.add(buildFarStars(p.farStars));
      }

      // ---- Ultra-distant extremely faint star shell (ultra) ----
      if (p.ultraFarStars) {
        group.add(buildUltraFarStars(p.ultraFarStars));
      }

      const nebulae = [];
      const nebulaDefs = [
        { color: 0x4dd0e1, pos: [-15, 7, -24], scale: 28, opacity: 0.20 },
        { color: 0xe040fb, pos: [16, 4, -20], scale: 25, opacity: 0.18 },
        { color: 0x2a3570, pos: [0, -7, -28], scale: 32, opacity: 0.28 },
        { color: 0x7ce8ff, pos: [-6, -11, -26], scale: 22, opacity: 0.16 }
      ];
      for (let ni = 0; ni < Math.min(p.nebulae, nebulaDefs.length); ni++) {
        const n = nebulaDefs[ni];
        const mat = new THREE.SpriteMaterial({
          map: nebulaTex,
          color: n.color,
          transparent: true,
          opacity: n.opacity,
          depthWrite: false,
          blending: THREE.AdditiveBlending
        });
        const sp = new THREE.Sprite(mat);
        sp.position.fromArray(n.pos);
        sp.scale.set(n.scale, n.scale, 1);
        sp.userData.baseOpacity = n.opacity;
        sp.userData.phase = Math.random() * Math.PI * 2;
        nebulae.push(sp);
        group.add(sp);
      }

      // ---- Spiral galaxies (point-cloud disks, warm core -> neon rim) ----
      const galaxies = [];
      const galaxyDefs = [
        { center: [-18, 9, -30], radius: 9.0, points: 1400, inner: 0xfff3d6, outer: 0x4dd0e1, tiltX: 0.5, tiltZ: -0.25, spin: 3.2 },
        { center: [19, -3, -28], radius: 7.5, points: 1100, inner: 0xfff3d6, outer: 0xe040fb, tiltX: -0.35, tiltZ: 0.4, spin: -3.0 },
        { center: [2, 13, -34], radius: 4.5, points: 600, inner: 0xffffff, outer: 0x7ce8ff, tiltX: 0.2, tiltZ: 0.1, spin: 2.4 },
        { center: [-6, -10, -33], radius: 5.0, points: 700, inner: 0xffffff, outer: 0x4dd0e1, tiltX: 0.4, tiltZ: -0.3, spin: -2.6 },
        { center: [-22, -6, -31], radius: 4.0, points: 500, inner: 0xfff3d6, outer: 0xe040fb, tiltX: -0.4, tiltZ: 0.2, spin: 2.8 },
        { center: [14, 11, -33], radius: 3.6, points: 450, inner: 0xffffff, outer: 0x7ce8ff, tiltX: 0.3, tiltZ: -0.15, spin: -2.2 }
      ];
      for (let g = 0; g < Math.min(p.galaxies, galaxyDefs.length); g++) {
        const galaxy = buildGalaxy(galaxyDefs[g], p.galaxyScale);
        galaxies.push(galaxy);
        group.add(galaxy);
      }

      // ---- Meteor pool: bright head + fading tail, spawn on a timer ----
      const meteors = [];
      const fireballCount = p.fireballs || 0;
      for (let i = 0; i < p.meteors; i++) {
        const fireball = i < fireballCount;
        const headMat = new THREE.SpriteMaterial({ map: nebulaTex, color: 0xffffff, transparent: true, opacity: 0, depthWrite: false, blending: THREE.AdditiveBlending });
        const head = new THREE.Sprite(headMat);
        head.scale.set(fireball ? 1.2 : 0.7, fireball ? 1.2 : 0.7, 1);
        const tailMat = new THREE.SpriteMaterial({ map: tailTex, color: fireball ? 0xfff3d6 : 0x7ce8ff, transparent: true, opacity: 0, depthWrite: false, blending: THREE.AdditiveBlending });
        const tail = new THREE.Sprite(tailMat);
        tail.scale.set(fireball ? 6.0 : 4.2, fireball ? 0.5 : 0.3, 1);
        head.visible = false;
        tail.visible = false;
        group.add(head);
        group.add(tail);
        meteors.push({ head, tail, fireball, active: false, life: 0, maxLife: 1, vel: new THREE.Vector3(), wait: Math.random() * 4 });
      }

      // ---- Comets: soft coma + long faint tail on a slow orbit ----
      const comets = [];
      const cometDefs = [
        { cx: 0, cy: 10, cz: -32, orbitR: 10, speed: 0.05, phase: 0, color: 0x7ce8ff, tailColor: 0x4dd0e1 },
        { cx: -12, cy: -1, cz: -30, orbitR: 9, speed: -0.04, phase: 2.1, color: 0xffffff, tailColor: 0xe040fb },
        { cx: 11, cy: 3, cz: -31, orbitR: 8, speed: 0.045, phase: 4.0, color: 0x7ce8ff, tailColor: 0xe040fb },
        { cx: -4, cy: -8, cz: -30, orbitR: 10, speed: -0.038, phase: 5.2, color: 0xfff3d6, tailColor: 0x7ce8ff }
      ];
      for (let c = 0; c < Math.min(p.comets, cometDefs.length); c++) {
        const cdef = cometDefs[c];
        const headMat = new THREE.SpriteMaterial({ map: nebulaTex, color: cdef.color, transparent: true, opacity: 0.95, depthWrite: false, blending: THREE.AdditiveBlending });
        const head = new THREE.Sprite(headMat);
        head.scale.set(1.2, 1.2, 1);
        const tailMat = new THREE.SpriteMaterial({ map: tailTex, color: cdef.tailColor, transparent: true, opacity: 0.45, depthWrite: false, blending: THREE.AdditiveBlending });
        const tail = new THREE.Sprite(tailMat);
        tail.scale.set(6.5, 0.65, 1);
        group.add(head);
        group.add(tail);
        let tail2 = null;
        if (p.doubleTail) {
          const tail2Mat = new THREE.SpriteMaterial({ map: tailTex, color: 0xffffff, transparent: true, opacity: 0.18, depthWrite: false, blending: THREE.AdditiveBlending });
          tail2 = new THREE.Sprite(tail2Mat);
          tail2.scale.set(8.5, 1.0, 1);
          group.add(tail2);
        }
        comets.push({ head, tail, tail2, ...cdef, angle: cdef.phase });
      }

      // ---- Open star clusters (ultra) ----
      const clusters = [];
      const clusterDefs = [
        { center: [-10, 12, -32], count: 90, radius: 1.6, color: 0x7ce8ff },
        { center: [12, -8, -30], count: 80, radius: 1.4, color: 0xe040fb },
        { center: [20, 8, -33], count: 70, radius: 1.3, color: 0xffffff },
        { center: [-20, -2, -29], count: 80, radius: 1.5, color: 0x4dd0e1 },
        { center: [4, -13, -31], count: 70, radius: 1.2, color: 0xffffff },
        { center: [-3, 6, -30], count: 75, radius: 1.3, color: 0xb98cff }
      ];
      for (let ci = 0; ci < Math.min(p.clusters || 0, clusterDefs.length); ci++) {
        const cluster = buildStarCluster(clusterDefs[ci]);
        clusters.push(cluster);
        group.add(cluster);
      }

      // ---- Distant colored planets (ultra) ----
      const planets = [];
      const planetDefs = [
        { pos: [-24, 6, -27], scale: 2.0, color: 0x4dd0e1 },
        { pos: [23, -9, -29], scale: 1.7, color: 0xe040fb },
        { pos: [8, 15, -31], scale: 1.5, color: 0xfff3d6 },
        { pos: [-14, -13, -28], scale: 1.6, color: 0x7ce8ff }
      ];
      for (let pi = 0; pi < Math.min(p.planets || 0, planetDefs.length); pi++) {
        const planet = buildPlanet(planetDefs[pi], nebulaTex);
        planets.push(planet);
        group.add(planet);
      }

      // ---- Globular clusters (ultra) ----
      const globulars = [];
      const globularDefs = [
        { center: [-16, -10, -32], count: 120, radius: 1.5, color: 0x7ce8ff },
        { center: [18, 10, -33], count: 110, radius: 1.4, color: 0xfff3d6 },
        { center: [0, -16, -30], count: 100, radius: 1.3, color: 0xe040fb }
      ];
      for (let gi = 0; gi < Math.min(p.globulars || 0, globularDefs.length); gi++) {
        const glob = buildGlobularCluster(globularDefs[gi]);
        globulars.push(glob);
        group.add(glob);
      }

      // ---- Ringed planets with moons (ultra) ----
      const ringedPlanets = [];
      const ringedDefs = [
        { pos: [-26, -8, -26], scale: 1.8, color: 0x4dd0e1, ringColor: 0x7ce8ff, tilt: 0.4, moonColor: 0xffffff, moonOrbit: 4.6 },
        { pos: [25, 12, -28], scale: 1.5, color: 0xe040fb, ringColor: 0xfff3d6, tilt: -0.3, moonColor: 0x7ce8ff, moonOrbit: 3.8 }
      ];
      for (let ri = 0; ri < Math.min(p.ringedPlanets || 0, ringedDefs.length); ri++) {
        const rp = buildRingedPlanet(ringedDefs[ri], nebulaTex);
        ringedPlanets.push(rp);
        group.add(rp);
      }

      // ---- Milky Way belt (ultra) ----
      let milkyWay = null;
      if (p.milkyWay) {
        milkyWay = buildMilkyWay();
        group.add(milkyWay);
      }

      // ---- Tiny distant background galaxies (ultra) ----
      const distantGalaxies = buildDistantGalaxies(p.distantGalaxies || 0, nebulaTex);
      for (const sp of distantGalaxies) group.add(sp);

      // ---- Binary star systems (ultra) ----
      const binaryStars = buildBinaryStars(p.binaryStars || 0, nebulaTex);
      for (const bs of binaryStars) { group.add(bs.a); group.add(bs.b); }

      // ---- Foreground drifting dust motes (ultra) ----
      let motes = null;
      if (p.motes) {
        motes = buildForegroundMotes(p.motes);
        group.add(motes);
      }

      // ---- Multi-cloud emission nebulae (ultra) ----
      const emissionNebulae = [];
      const emissionDefs = [
        { pos: [-20, 2, -26], scale: 16, opacity: 0.22, colors: [0x4dd0e1, 0x7ce8ff, 0xe040fb] },
        { pos: [20, -4, -27], scale: 15, opacity: 0.20, colors: [0xe040fb, 0x4dd0e1, 0xb98cff] }
      ];
      for (let ei = 0; ei < Math.min(p.emissionNebulae || 0, emissionDefs.length); ei++) {
        const en = buildEmissionNebula(emissionDefs[ei], nebulaTex);
        emissionNebulae.push(en);
        group.add(en);
      }

      // ---- Gravitational accretion disk (ultra) ----
      let accretion = null;
      if (p.accretion) {
        accretion = buildAccretion(
          { center: [0, 2, -34], count: p.accretion, innerR: 0.6, outerR: 6.0, haloColor: 0x4dd0e1, tiltX: 0.5, tiltZ: -0.2 },
          nebulaTex
        );
        group.add(accretion);
      }

      // ---- Occasional supernova flashes (ultra) ----
      const supernovae = buildSupernovae(p.supernovae || 0, nebulaTex);
      for (const sp of supernovae) group.add(sp);

      // ---- Twinkling bright stars (ultra) ----
      const twinkles = p.twinkle ? buildTwinkleStars(p.twinkleCount || 42, nebulaTex) : [];
      for (const sp of twinkles) group.add(sp);

      group.userData.galaxies = galaxies;
      group.userData.meteors = meteors;
      group.userData.comets = comets;
      group.userData.clusters = clusters;
      group.userData.planets = planets;
      group.userData.nebulae = nebulae;
      group.userData.globulars = globulars;
      group.userData.ringedPlanets = ringedPlanets;
      group.userData.milkyWay = milkyWay;
      group.userData.distantGalaxies = distantGalaxies;
      group.userData.binaryStars = binaryStars;
      group.userData.motes = motes;
      group.userData.emissionNebulae = emissionNebulae;
      group.userData.accretion = accretion;
      group.userData.supernovae = supernovae;
      group.userData.twinkles = twinkles;
      group.userData.preset = { ...p };
      group.visible = false;
      return group;
    }

    let starfieldGroup = createStarfieldGroup(QUALITY_PRESETS[qualityLevel]);
    scene.add(starfieldGroup);

    function updateStarfieldBodies(dt) {
      const bodies = starfieldGroup.userData;
      if (bodies.galaxies) {
        for (const g of bodies.galaxies) g.rotation.y += dt * 0.02;
      }

      if (bodies.meteors) {
        for (const m of bodies.meteors) {
          if (!m.active) {
            m.wait -= dt;
            if (m.wait > 0) continue;
            m.head.position.set(
              (Math.random() - 0.5) * 44,
              -4 + Math.random() * 18,
              -18 - Math.random() * 16
            );
            m.vel.set(
              (Math.random() - 0.5) * 2,
              -0.25 - Math.random() * 0.35,
              (Math.random() - 0.5) * 0.4
            )
              .normalize()
              .multiplyScalar(10 + Math.random() * 8);
            m.life = 0;
            m.maxLife = m.fireball ? 1.1 + Math.random() * 0.7 : 0.7 + Math.random() * 0.6;
            m.active = true;
            m.head.visible = true;
            m.tail.visible = true;
            continue;
          }
          m.life += dt;
          m.head.position.addScaledVector(m.vel, dt);
          const k = Math.min(1, m.life / m.maxLife);
          const fade = Math.sin(k * Math.PI);
          m.head.material.opacity = fade * (m.fireball ? 1.0 : 0.85);
          m.tail.position.copy(m.head.position).addScaledVector(m.vel, -0.22);
          m.tail.material.rotation = Math.atan2(m.vel.y, m.vel.x);
          m.tail.material.opacity = fade * (m.fireball ? 0.9 : 0.7);
          if (m.life >= m.maxLife) {
            m.active = false;
            m.wait = 1.5 + Math.random() * 4;
            m.head.visible = false;
            m.tail.visible = false;
          }
        }
      }

      if (bodies.comets) {
        for (const c of bodies.comets) {
          c.angle += c.speed * dt;
          const x = c.cx + Math.cos(c.angle) * c.orbitR;
          const z = c.cz + Math.sin(c.angle) * c.orbitR;
          const y = c.cy + Math.sin(c.angle * 2 + c.phase) * 1.2;
          c.head.position.set(x, y, z);
          const dir = Math.sign(c.speed) || 1;
          const tx = -Math.sin(c.angle) * dir;
          const tz = Math.cos(c.angle) * dir;
          c.tail.position.set(x - tx * 2.2, y, z - tz * 2.2);
          if (c.tail2) {
            c.tail2.position.set(x - tx * 3.2, y + 0.15, z - tz * 3.2);
          }
        }
      }

      if (bodies.twinkles) {
        for (const s of bodies.twinkles) {
          s.userData.phase += dt * s.userData.speed;
          s.material.opacity = s.userData.base * (0.65 + 0.35 * Math.sin(s.userData.phase));
        }
      }

      // ---- Nebula breathing ----
      if (bodies.nebulae) {
        for (const n of bodies.nebulae) {
          n.userData.phase += dt * 0.4;
          n.material.opacity = n.userData.baseOpacity * (0.85 + 0.15 * Math.sin(n.userData.phase));
        }
      }

      // ---- Binary stars orbit their common core ----
      if (bodies.binaryStars) {
        for (const bs of bodies.binaryStars) {
          bs.phase += bs.speed * dt;
          const ox = Math.cos(bs.phase) * bs.orbitR;
          const oz = Math.sin(bs.phase) * bs.orbitR;
          bs.a.position.set(bs.center.x + ox, bs.center.y, bs.center.z + oz);
          bs.b.position.set(bs.center.x - ox, bs.center.y, bs.center.z - oz);
        }
      }

      // ---- Ringed planet moons ----
      if (bodies.ringedPlanets) {
        for (const rp of bodies.ringedPlanets) {
          const ud = rp.userData;
          ud.moonPhase += ud.moonSpeed * dt;
          ud.moon.position.set(
            Math.cos(ud.moonPhase) * ud.moonOrbit,
            0.3 * Math.sin(ud.moonPhase * 2),
            Math.sin(ud.moonPhase) * ud.moonOrbit
          );
        }
      }

      // ---- Foreground motes drift and wrap ----
      if (bodies.motes) {
        const pts = bodies.motes;
        const attr = pts.geometry.attributes.position;
        const vel = pts.userData.vel;
        for (let i = 0; i < attr.count; i++) {
          let x = attr.getX(i) + vel[i * 3] * dt;
          let y = attr.getY(i) + vel[i * 3 + 1] * dt;
          let z = attr.getZ(i) + vel[i * 3 + 2] * dt;
          const len = Math.sqrt(x * x + y * y + z * z);
          if (len > 20 || len < 7) {
            vel[i * 3] *= -1;
            vel[i * 3 + 1] *= -1;
            vel[i * 3 + 2] *= -1;
          }
          attr.setXYZ(i, x, y, z);
        }
        attr.needsUpdate = true;
      }

      // ---- Milky Way belt slow rotation ----
      if (bodies.milkyWay) {
        bodies.milkyWay.rotation.y += dt * 0.005;
      }

      // ---- Accretion disk: stars slowly spiral inward to the core ----
      if (bodies.accretion) {
        const acc = bodies.accretion;
        const ud = acc.userData;
        const posAttr = ud.disk.geometry.attributes.position;
        const colAttr = ud.disk.geometry.attributes.color;
        const { innerR, outerR, cInner, cMid, cOuter } = ud;
        for (let i = 0; i < ud.states.length; i++) {
          const s = ud.states[i];
          s.angle += s.speed * dt;
          s.r -= s.infall * dt;
          if (s.r < innerR) {
            s.r = outerR;
            s.angle = Math.random() * Math.PI * 2;
          }
          posAttr.setXYZ(i, Math.cos(s.angle) * s.r, s.thick, Math.sin(s.angle) * s.r);
          const t = (s.r - innerR) / (outerR - innerR);
          let cr, cg, cb;
          if (t < 0.5) {
            const k = t * 2;
            cr = cInner.r + (cMid.r - cInner.r) * k;
            cg = cInner.g + (cMid.g - cInner.g) * k;
            cb = cInner.b + (cMid.b - cInner.b) * k;
          } else {
            const k = (t - 0.5) * 2;
            cr = cMid.r + (cOuter.r - cMid.r) * k;
            cg = cMid.g + (cOuter.g - cMid.g) * k;
            cb = cMid.b + (cOuter.b - cMid.b) * k;
          }
          const bright = (1 - t * 0.45) * 0.9;
          colAttr.setXYZ(i, cr * bright, cg * bright, cb * bright);
        }
        posAttr.needsUpdate = true;
        colAttr.needsUpdate = true;
        ud.t = (ud.t || 0) + dt;
        ud.halo.material.opacity = 0.5 + 0.12 * Math.sin(ud.t * 2);
      }

      // ---- Supernova flash lifecycle ----
      if (bodies.supernovae) {
        for (const sn of bodies.supernovae) {
          const ud = sn.userData;
          ud.life += dt;
          if (ud.state === 'wait') {
            sn.material.opacity = 0;
            if (ud.life >= ud.wait) {
              ud.state = 'burst';
              ud.life = 0;
              ud.maxLife = 1.4 + Math.random() * 0.8;
            }
          } else {
            const k = Math.min(1, ud.life / ud.maxLife);
            const fade = Math.sin(k * Math.PI);
            sn.material.opacity = fade * 0.95;
            const sc = ud.baseScale * (1 + k * 1.6);
            sn.scale.set(sc, sc, 1);
            if (k >= 1) {
              ud.state = 'wait';
              ud.life = 0;
              ud.wait = 6 + Math.random() * 12;
              sn.scale.set(ud.baseScale, ud.baseScale, 1);
            }
          }
        }
      }
    }

    function setSceneMode(mode) {
      sceneMode = mode === 'starfield' ? 'starfield' : 'castle';
      writeStorage('wizardchess.scene', sceneMode);
      if (cathedralRoot) cathedralRoot.visible = sceneMode === 'castle';
      starfieldGroup.visible = sceneMode === 'starfield';
      scene.fog = new THREE.FogExp2(0x0a0e27, sceneMode === 'starfield' ? 0.008 : 0.015);
      document.getElementById('btn-scene-castle')?.classList.toggle('active', sceneMode === 'castle');
      document.getElementById('btn-scene-star')?.classList.toggle('active', sceneMode === 'starfield');
      try {
        window.dispatchEvent(new CustomEvent('wizardchess:scenemodechange', { detail: { mode: sceneMode } }));
      } catch (err) {}
      return sceneMode;
    }
    function getSceneMode() { return sceneMode; }

    function applyQualityRenderSettings(preset) {
      renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, preset.pixelRatio));
      renderer.shadowMap.enabled = preset.shadows;
      renderer.shadowMap.needsUpdate = true;
      scene.traverse((o) => {
        if (o.material) {
          const ms = Array.isArray(o.material) ? o.material : [o.material];
          for (const m of ms) m.needsUpdate = true;
        }
      });
    }

    function setQualityLevel(level) {
      const next = resolveQualityLevel(level);
      qualityLevel = next;
      const preset = QUALITY_PRESETS[next];
      writeStorage('wizardchess.quality', next);

      applyQualityRenderSettings(preset);

      const wasVisible = starfieldGroup.visible;
      scene.remove(starfieldGroup);
      disposeObject3D(starfieldGroup);
      starfieldGroup = createStarfieldGroup(preset);
      starfieldGroup.visible = wasVisible;
      scene.add(starfieldGroup);

      try {
        window.dispatchEvent(new CustomEvent('wizardchess:qualitychange', { detail: { quality: next, preset } }));
      } catch (err) {}
      return next;
    }
    function getQualityLevel() { return qualityLevel; }

    setSceneMode(sceneMode);
    applyQualityRenderSettings(QUALITY_PRESETS[qualityLevel]);

    // Self-contained Cathedral PMREM Environment (inspired by three-gpu-pathtracer & realism-effects)
    function createCathedralPMREMEnvironment(glRenderer) {
      const pmremGen = new THREE.PMREMGenerator(glRenderer);
      pmremGen.compileEquirectangularShader();
      const envScene = new THREE.Scene();
      envScene.background = new THREE.Color(0x141838);
      const boxGeo = new THREE.BoxGeometry(1, 1, 1);
      const addPanel = (colorHex, intensity, pos, scl) => {
        const mat = new THREE.MeshBasicMaterial({
          color: new THREE.Color(colorHex).multiplyScalar(intensity)
        });
        const m = new THREE.Mesh(boxGeo, mat);
        m.position.fromArray(pos);
        m.scale.fromArray(scl);
        envScene.add(m);
      };
      // Upper starlight & nebula light panels
      addPanel(0x4dd0e1, 2.4, [0, 9.5, -12.0], [10.0, 2.0, 1.5]);
      addPanel(0xe040fb, 2.2, [0, 9.5, 12.0], [10.0, 2.0, 1.5]);
      addPanel(0x7ce8ff, 1.8, [-9.0, 6.5, 0.0], [1.2, 4.5, 16.0]);
      addPanel(0x7ce8ff, 1.8, [9.0, 6.5, 0.0], [1.2, 4.5, 16.0]);
      // Cyan / magenta twin glow & deep-space floor bounce panels
      addPanel(0x4dd0e1, 3.2, [-4.5, 1.6, 0.0], [2.2, 2.2, 4.0]);
      addPanel(0xe040fb, 3.2, [4.5, 1.6, 0.0], [2.2, 2.2, 4.0]);
      addPanel(0x1a1f3d, 0.9, [0, -4.0, 0.0], [16.0, 1.0, 24.0]);
      const envTex = pmremGen.fromScene(envScene, 0.04).texture;
      boxGeo.dispose();
      pmremGen.dispose();
      return envTex;
    }

    scene.environment = createCathedralPMREMEnvironment(renderer);
    if ('environmentIntensity' in scene) {
      scene.environmentIntensity = 0.24;
    }

    const camera = new THREE.PerspectiveCamera(40, window.innerWidth / window.innerHeight, 0.22, 65);
    camera.position.set(0, 2.22, 2.72);

    const orbitControls = new OrbitControls(camera, renderer.domElement);
    orbitControls.enableDamping = true;
    orbitControls.dampingFactor = 0.16;
    orbitControls.maxPolarAngle = Math.PI * 0.88;
    orbitControls.minPolarAngle = 0.05;
    orbitControls.minDistance = 0.95;
    orbitControls.maxDistance = 36.0;
    orbitControls.target.set(0, 0.85, -0.15);
    orbitControls.update();

    // =========================================================================
    // Feature 5: Hold Shift + Mouse Drag (Left=Rotate, Right=Pan) Axis Lock (X or Y)
    // =========================================================================
    let isShiftKeyDown = false;
    const shiftDragState = {
      active: false,
      startX: 0,
      startY: 0,
      lockedAxis: null // 'x' | 'y' | null
    };

    window.addEventListener('keydown', (e) => {
      if (e.key === 'Shift') isShiftKeyDown = true;
    });
    window.addEventListener('keyup', (e) => {
      if (e.key === 'Shift') {
        isShiftKeyDown = false;
        shiftDragState.lockedAxis = null;
      }
    });

    // Capture pointerdown BEFORE OrbitControls so Shift+LeftClick stays ROTATE (instead of OrbitControls' default Shift->PAN swap)
    renderer.domElement.addEventListener(
      'pointerdown',
      (e) => {
        shiftDragState.active = true;
        shiftDragState.startX = e.clientX;
        shiftDragState.startY = e.clientY;
        shiftDragState.lockedAxis = null;
        if (e.shiftKey) {
          isShiftKeyDown = true;
          if (e.button === 0) {
            try {
              Object.defineProperty(e, 'shiftKey', {
                get: () => false,
                configurable: true
              });
            } catch (err) {}
          }
        }
      },
      { capture: true }
    );

    window.addEventListener('pointerup', () => {
      shiftDragState.active = false;
      shiftDragState.lockedAxis = null;
    });

    const origHandleMouseMoveRotate = orbitControls._handleMouseMoveRotate.bind(orbitControls);
    orbitControls._handleMouseMoveRotate = function (event) {
      if (event.shiftKey || isShiftKeyDown) {
        const dx = Math.abs(event.clientX - shiftDragState.startX);
        const dy = Math.abs(event.clientY - shiftDragState.startY);
        if (!shiftDragState.lockedAxis && (dx > 2 || dy > 2)) {
          shiftDragState.lockedAxis = dx >= dy ? 'x' : 'y';
        }
        if (shiftDragState.lockedAxis === 'x') {
          return origHandleMouseMoveRotate({
            clientX: event.clientX,
            clientY: this._rotateStart.y
          });
        } else if (shiftDragState.lockedAxis === 'y') {
          return origHandleMouseMoveRotate({
            clientX: this._rotateStart.x,
            clientY: event.clientY
          });
        }
      } else {
        shiftDragState.lockedAxis = null;
      }
      return origHandleMouseMoveRotate(event);
    };

    const origHandleMouseMovePan = orbitControls._handleMouseMovePan.bind(orbitControls);
    orbitControls._handleMouseMovePan = function (event) {
      if (event.shiftKey || isShiftKeyDown) {
        const dx = Math.abs(event.clientX - shiftDragState.startX);
        const dy = Math.abs(event.clientY - shiftDragState.startY);
        if (!shiftDragState.lockedAxis && (dx > 2 || dy > 2)) {
          shiftDragState.lockedAxis = dx >= dy ? 'x' : 'y';
        }
        if (shiftDragState.lockedAxis === 'x') {
          return origHandleMouseMovePan({
            clientX: event.clientX,
            clientY: this._panStart.y
          });
        } else if (shiftDragState.lockedAxis === 'y') {
          return origHandleMouseMovePan({
            clientX: this._panStart.x,
            clientY: event.clientY
          });
        }
      } else {
        shiftDragState.lockedAxis = null;
      }
      return origHandleMouseMovePan(event);
    };

    // Cool starlight key / rim / fill lighting over the deep-space board
    const hemiLight = new THREE.HemisphereLight(0x9fd8ff, 0x141838, 0.62);
    scene.add(hemiLight);

    const keyLight = new THREE.DirectionalLight(0xbfe9ff, 2.55);
    keyLight.position.set(3.8, 8.5, 4.2);
    keyLight.castShadow = true;
    keyLight.shadow.mapSize.width = 2048;
    keyLight.shadow.mapSize.height = 2048;
    keyLight.shadow.camera.near = 1.0;
    keyLight.shadow.camera.far = 22.0;
    const d = 3.2;
    keyLight.shadow.camera.left = -d;
    keyLight.shadow.camera.right = d;
    keyLight.shadow.camera.top = d;
    keyLight.shadow.camera.bottom = -d;
    keyLight.shadow.bias = -0.0005;
    scene.add(keyLight);

    // Subtle directional rim/fill (kept low so opposing directional lights never cancel normal-map mortar shadows)
    const rimLight = new THREE.DirectionalLight(0xe040fb, 0.72);
    rimLight.position.set(-4.5, 6.0, -6.5);
    scene.add(rimLight);

    const southFillLight = new THREE.DirectionalLight(0x4dd0e1, 0.52);
    southFillLight.position.set(4.2, 5.8, 7.5);
    scene.add(southFillLight);

    // Twin cyan / magenta glow point lights flanking the board
    const brazierCoords = [
      { pos: [-3.65, 1.08, 0.00], baseIntensity: 4.35, dist: 18.0, color: 0x4dd0e1 },
      { pos: [3.65, 1.08, 0.00], baseIntensity: 4.35, dist: 18.0, color: 0xe040fb }
    ];
    const brazierLights = [];
    for (const cfg of brazierCoords) {
      const pLight = new THREE.PointLight(cfg.color, cfg.baseIntensity, cfg.dist, 1.40);
      pLight.position.set(cfg.pos[0], cfg.pos[1], cfg.pos[2]);
      pLight.userData.baseIntensity = cfg.baseIntensity;
      scene.add(pLight);
      brazierLights.push(pLight);
    }

    // Realistic Gaseous GLSL Brazier Flames & Soft Warm Firelight Glow (zero bouncing shapes)
    const brazierFireUniforms = [];
    const brazierGlowSprites = [];

    function createSoftGlowTexture() {
      const canvas = document.createElement('canvas');
      canvas.width = 256;
      canvas.height = 256;
      const ctx = canvas.getContext('2d');
      const grad = ctx.createRadialGradient(128, 128, 2, 128, 128, 128);
      grad.addColorStop(0.0, 'rgba(124, 232, 255, 0.88)');
      grad.addColorStop(0.18, 'rgba(77, 208, 225, 0.50)');
      grad.addColorStop(0.45, 'rgba(77, 208, 225, 0.18)');
      grad.addColorStop(0.75, 'rgba(224, 64, 251, 0.06)');
      grad.addColorStop(1.0, 'rgba(0, 0, 0, 0.0)');
      ctx.fillStyle = grad;
      ctx.fillRect(0, 0, 256, 256);
      const tex = new THREE.CanvasTexture(canvas);
      tex.colorSpace = THREE.SRGBColorSpace;
      return tex;
    }

    // Strip the 14 tiny static icosphere spark balls baked above Opt8_Brazier_Flame_Mid (y > 1.26, height < 0.10)
    // while preserving 100% of the sculpted flame tongues (which start at y = 0.59..0.61)
    function stripIcosphereSparksFromFlameGeometry(geometry) {
      if (!geometry || !geometry.attributes || !geometry.attributes.position) return;
      const pos = geometry.attributes.position;
      if (geometry.index) {
        const idx = geometry.index.array;
        for (let i = 0; i < idx.length; i += 3) {
          const i0 = idx[i];
          const i1 = idx[i + 1];
          const i2 = idx[i + 2];
          const y0 = pos.getY(i0);
          const y1 = pos.getY(i1);
          const y2 = pos.getY(i2);
          const minY = Math.min(y0, y1, y2);
          if (minY > 1.25) {
            idx[i] = 0;
            idx[i + 1] = 0;
            idx[i + 2] = 0;
          }
        }
        geometry.index.needsUpdate = true;
      } else {
        for (let i = 0; i < pos.count; i += 3) {
          const y0 = pos.getY(i);
          const y1 = pos.getY(i + 1);
          const y2 = pos.getY(i + 2);
          if (Math.min(y0, y1, y2) > 1.25) {
            pos.setXYZ(i, 0, 0, 0);
            pos.setXYZ(i + 1, 0, 0, 0);
            pos.setXYZ(i + 2, 0, 0, 0);
          }
        }
        pos.needsUpdate = true;
      }
    }

    // =========================================================================
    // Cathedral Room Boundary Clamping (Floor, Ceiling, Side & End Walls)
    // & Solid Cylindrical Column Collision / Circumferential Sliding Solver
    // =========================================================================
    const CATHEDRAL_BOUNDS = {
      minX: -6.65,
      maxX: 6.65,
      minY: 0.34,
      maxY: 8.85,
      minZ: -18.10,
      maxZ: 18.10
    };

    // 12 freestanding columns spread wider across the nave; the 4 columns closest to the chessboard (z = +/-2.20)
    // have been removed to create a grand 13.70m open Atrium around the altar and centered fire braziers
    const CATHEDRAL_COLUMN_ROWS = [
      { z: -16.65, xAbs: 4.25 },
      { z: -11.85, xAbs: 4.25 },
      { z: -6.85,  xAbs: 4.65 },
      { z: 6.85,   xAbs: 4.65 },
      { z: 11.85,  xAbs: 4.25 },
      { z: 16.65,  xAbs: 4.25 }
    ];
    const CATHEDRAL_SOLID_PILLARS = [
      ...CATHEDRAL_COLUMN_ROWS.flatMap(({ z, xAbs }) => [
        { x: -xAbs, z, r: 0.86, maxY: 9.65, isColumn: true },
        { x: xAbs,  z, r: 0.86, maxY: 9.65, isColumn: true }
      ]),
      { x: -3.65, z: 0.00, r: 0.68, maxY: 1.95, isColumn: false },
      { x: 3.65,  z: 0.00, r: 0.68, maxY: 1.95, isColumn: false }
    ];

    function clampPointToCathedralRoom(pt, isTarget = false) {
      const margin = isTarget ? 0.15 : 0.0;
      pt.x = Math.max(CATHEDRAL_BOUNDS.minX - margin, Math.min(CATHEDRAL_BOUNDS.maxX + margin, pt.x));
      pt.z = Math.max(CATHEDRAL_BOUNDS.minZ - margin, Math.min(CATHEDRAL_BOUNDS.maxZ + margin, pt.z));
      // Account for the sloped side-aisle ceiling vault outside x = +/-4.15
      const aisleDrop = Math.max(0, Math.abs(pt.x) - 4.15) * 0.55;
      const localMaxY = Math.min(CATHEDRAL_BOUNDS.maxY, 9.05 - aisleDrop);
      const localMinY = isTarget ? 0.20 : CATHEDRAL_BOUNDS.minY;
      pt.y = Math.max(localMinY, Math.min(localMaxY, pt.y));
    }

    function enforceCathedralBoundsAndSolidColumns(prevPos, curPos, targetPos) {
      clampPointToCathedralRoom(targetPos, true);
      clampPointToCathedralRoom(curPos, false);

      if (isAnimatingMove) {
        if (Math.abs(curPos.x) < 2.48 && Math.abs(curPos.z) < 2.38) {
          curPos.y = Math.max(curPos.y, BOARD_SURFACE_Y + 0.30);
        }
        return;
      }

      const x0 = prevPos ? prevPos.x : curPos.x;
      const z0 = prevPos ? prevPos.z : curPos.z;
      let x1 = curPos.x;
      let z1 = curPos.z;
      const moveDx = x1 - x0;
      const moveDz = z1 - z0;
      const moveLenSq = moveDx * moveDx + moveDz * moveDz;
      const moveLen = Math.sqrt(moveLenSq);
      const isContinuousStep = Boolean(prevPos) && moveLen > 1e-5 && moveLen < 8.0;

      for (const p of CATHEDRAL_SOLID_PILLARS) {
        if (curPos.y > p.maxY) continue;

        let tClosest = 1.0;
        if (isContinuousStep) {
          tClosest = ((p.x - x0) * moveDx + (p.z - z0) * moveDz) / moveLenSq;
          tClosest = Math.max(0.0, Math.min(1.0, tClosest));
        }
        const cxSeg = x0 + moveDx * tClosest;
        const czSeg = z0 + moveDz * tClosest;
        const dSeg = isContinuousStep ? Math.hypot(cxSeg - p.x, czSeg - p.z) : Infinity;
        const dEnd = Math.hypot(x1 - p.x, z1 - p.z);

        if (dSeg < p.r || dEnd < p.r) {
          if (typeof window.__wizardChessTelemetry === 'object' && window.__wizardChessTelemetry && p.isColumn) {
            window.__wizardChessTelemetry.columnDeflections = (window.__wizardChessTelemetry.columnDeflections || 0) + 1;
          }

          if (isContinuousStep) {
            // Smooth tangential circumferential slide around the column
            const startAng = Math.atan2(z0 - p.z, x0 - p.x);
            const endAng = Math.atan2(z1 - p.z, x1 - p.x);
            let deltaAng = endAng - startAng;
            while (deltaAng > Math.PI) deltaAng -= Math.PI * 2;
            while (deltaAng < -Math.PI) deltaAng += Math.PI * 2;

            // Project step onto unit tangent at startAng; if pushing dead-on into column center, bias toward center aisle
            const tanX = -Math.sin(startAng);
            const tanZ = Math.cos(startAng);
            let tangMove = moveDx * tanX + moveDz * tanZ;
            if (Math.abs(tangMove) < moveLen * 0.18) {
              const aisleSign = (p.x >= 0 ? -1 : 1) * Math.sign(moveDz || 1);
              tangMove = (tangMove >= 0 ? 1 : aisleSign || 1) * moveLen * 0.65;
            }
            const arcStep = Math.sign(deltaAng || tangMove || 1) * Math.max(Math.abs(deltaAng), Math.min(Math.PI * 0.35, Math.abs(tangMove) / p.r));
            const newAng = startAng + arcStep;
            x1 = p.x + Math.cos(newAng) * p.r;
            z1 = p.z + Math.sin(newAng) * p.r;
          } else {
            const radX = x1 - p.x;
            const radZ = z1 - p.z;
            const radLen = Math.hypot(radX, radZ);
            if (radLen > 1e-4) {
              x1 = p.x + (radX / radLen) * p.r;
              z1 = p.z + (radZ / radLen) * p.r;
            } else {
              x1 = p.x + (p.x >= 0 ? -p.r : p.r);
              z1 = p.z;
            }
          }
        }
      }

      // Solid Black Marble Altar (4.40m x 4.20m slab + pedestal) & Chessboard collision
      // Prevents the camera from passing down through either the chessboard OR the surrounding black marble altar rim
      const ALTAR_TOP_Y = 0.722;
      const ALTAR_HALF_X = 2.48; // 2.22m black marble slab half-width + 0.26m camera frustum near-clip margin
      const ALTAR_HALF_Z = 2.38; // 2.12m black marble slab half-depth + 0.26m camera frustum near-clip margin
      const BOARD_HALF_XZ = 1.66;
      if (Math.abs(targetPos.x) < 2.36 && Math.abs(targetPos.z) < 2.26) {
        const minTargetY =
          Math.abs(targetPos.x) < 1.56 && Math.abs(targetPos.z) < 1.56
            ? BOARD_SURFACE_Y + 0.05
            : ALTAR_TOP_Y + 0.05;
        if (targetPos.y < minTargetY) {
          targetPos.y = minTargetY;
        }
      }
      if (Math.abs(x1) < ALTAR_HALF_X && Math.abs(z1) < ALTAR_HALF_Z) {
        const isOverChessboard = Math.abs(x1) < BOARD_HALF_XZ && Math.abs(z1) < BOARD_HALF_XZ;
        const solidAltarTopY = isOverChessboard ? (BOARD_SURFACE_Y + 0.25) : (ALTAR_TOP_Y + 0.28); // 1.035m on board, 1.002m on black marble altar
        if (curPos.y < solidAltarTopY) {
          const wasInsideAltarFootprint =
            Boolean(prevPos) &&
            Math.abs(x0) < ALTAR_HALF_X - 0.005 &&
            Math.abs(z0) < ALTAR_HALF_Z - 0.005;
          const wasAboveAltarSlab =
            wasInsideAltarFootprint ||
            (Boolean(prevPos) && prevPos.y >= ALTAR_TOP_Y - 0.04) ||
            curPos.y >= ALTAR_TOP_Y - 0.10;
          if (wasAboveAltarSlab) {
            curPos.y = Math.max(curPos.y, solidAltarTopY);
          } else {
            const penX = ALTAR_HALF_X - Math.abs(x1);
            const penZ = ALTAR_HALF_Z - Math.abs(z1);
            if (penX < penZ) {
              x1 = (x1 >= 0 ? 1 : -1) * ALTAR_HALF_X;
            } else {
              z1 = (z1 >= 0 ? 1 : -1) * ALTAR_HALF_Z;
            }
          }
        }
      }

      // Solid Marble & Obsidian Chess Pieces collision during manual camera movement
      // (Bypassed when isAnimatingMove is true so automated duel/attack camera choreography never gets pinned between statues)
      if (
        !isAnimatingMove &&
        curPos.y < BOARD_SURFACE_Y + 0.85 &&
        typeof boardState === 'object' &&
        Array.isArray(boardState)
      ) {
        const pieceRad = 0.185;
        for (let r = 0; r < 8; r++) {
          const row = boardState[r];
          if (!row) continue;
          for (let c = 0; c < 8; c++) {
            const pc = row[c];
            if (!pc || !pc.mesh || !pc.mesh.parent) continue;
            const px = pc.mesh.position.x;
            const pz = pc.mesh.position.z;
            const pieceH = (typeof PIECE_HEIGHTS === 'object' && PIECE_HEIGHTS[pc.type]) ? PIECE_HEIGHTS[pc.type] : 0.42;
            const pieceTopY = pc.mesh.position.y + pieceH + 0.10;
            if (curPos.y >= pieceTopY) continue;

            let tPiece = 1.0;
            if (isContinuousStep) {
              tPiece = ((px - x0) * moveDx + (pz - z0) * moveDz) / moveLenSq;
              tPiece = Math.max(0.0, Math.min(1.0, tPiece));
            }
            const cxP = x0 + moveDx * tPiece;
            const czP = z0 + moveDz * tPiece;
            const dSegP = isContinuousStep ? Math.hypot(cxP - px, czP - pz) : Infinity;
            const dEndP = Math.hypot(x1 - px, z1 - pz);

            if (dSegP < pieceRad || dEndP < pieceRad) {
              if (
                prevPos &&
                prevPos.y >= pieceTopY - 0.08 &&
                Math.hypot(x0 - px, z0 - pz) < pieceRad * 0.85
              ) {
                curPos.y = Math.max(curPos.y, pieceTopY);
              } else {
                const radX = x1 - px;
                const radZ = z1 - pz;
                const radLen = Math.hypot(radX, radZ);
                if (radLen > 1e-4) {
                  x1 = px + (radX / radLen) * pieceRad;
                  z1 = pz + (radZ / radLen) * pieceRad;
                } else {
                  x1 = px + pieceRad;
                }
              }
            }
          }
        }
      }

      curPos.x = x1;
      curPos.z = z1;
      clampPointToCathedralRoom(curPos, false);

      // Update minimum column clearance telemetry across all 12 freestanding columns
      if (typeof window.__wizardChessTelemetry === 'object' && window.__wizardChessTelemetry) {
        let minClear = Infinity;
        for (const p of CATHEDRAL_SOLID_PILLARS) {
          if (!p.isColumn) continue;
          const d = Math.hypot(curPos.x - p.x, curPos.z - p.z);
          if (d < minClear) minClear = d;
        }
        window.__wizardChessTelemetry.lastColumnClearance = Number(minClear.toFixed(3));
        if (
          window.__wizardChessTelemetry.minColumnClearance === undefined ||
          minClear < window.__wizardChessTelemetry.minColumnClearance
        ) {
          window.__wizardChessTelemetry.minColumnClearance = Number(minClear.toFixed(3));
        }
      }
    }

    function createSculptedFlameTongueShader(cfg) {
      const uniforms = {
        uTime: { value: 0 },
        uZMin: { value: cfg.zMin },
        uZMax: { value: cfg.zMax },
        uLayerSeed: { value: cfg.layerSeed },
        uStrength: { value: cfg.strength },
        uOpacity: { value: cfg.opacity },
        uBaseColor: { value: new THREE.Color(...cfg.baseColor) },
        uMidColor: { value: new THREE.Color(...cfg.midColor) },
        uTipColor: { value: new THREE.Color(...cfg.tipColor) }
      };
      brazierFireUniforms.push(uniforms);

      return new THREE.ShaderMaterial({
        uniforms,
        vertexShader: `
          uniform float uTime;
          uniform float uZMin;
          uniform float uZMax;
          uniform float uLayerSeed;
          varying vec3 vLocalPos;
          varying vec3 vWorldPos;
          varying vec3 vWorldNormal;
          varying float vHeightNorm;

          void main() {
            vec3 pos = position;
            float h = clamp((pos.y - uZMin) / max(0.01, uZMax - uZMin), 0.0, 1.0);
            vHeightNorm = h;

            // Each brazier is centered at X = +/- 3.65, Z = 0.65 in local mesh space (world Z = 0.00)
            vec2 bCenter = vec2(sign(pos.x) * 3.65, 0.65);
            vec2 relXZ = vec2(pos.x, pos.z) - bCenter;

            // Distinct phase per sculpted tongue & fire layer so all 27 tongues dance independently
            float tonguePhase = relXZ.x * 14.0 + relXZ.y * 12.0 + uLayerSeed * 1.9;
            float sway = pow(h, 1.05);

            // Multi-frequency upward-propagating lateral flame wave (pinned at h = 0 in the logs)
            float waveX = sin(pos.y * 4.6 - uTime * 6.4 + tonguePhase) * 0.088
                        + cos(pos.y * 8.2 - uTime * 9.8 + tonguePhase * 1.35) * 0.048;
            float waveZ = cos(pos.y * 4.3 - uTime * 5.9 + tonguePhase * 1.15) * 0.088
                        + sin(pos.y * 7.8 - uTime * 9.1 + tonguePhase * 0.85) * 0.048;

            // Swirling thermal vortex twist + radial breathing around each brazier bowl
            float twistAngle = sin(uTime * 4.2 + pos.y * 4.5 + uLayerSeed) * 0.30 * sway;
            float cA = cos(twistAngle);
            float sA = sin(twistAngle);
            vec2 twistedXZ = vec2(relXZ.x * cA - relXZ.y * sA, relXZ.x * sA + relXZ.y * cA);
            float radialPulse = 1.0 + sin(uTime * 5.2 - h * 4.0 + tonguePhase) * 0.14 * sway;

            pos.x = bCenter.x + twistedXZ.x * radialPulse + waveX * sway;
            pos.z = bCenter.y + twistedXZ.y * radialPulse + waveZ * sway;

            // Active vertical flame-tongue licking (base h = 0 stays strictly anchored at uZMin)
            float lickStretch = 1.0 + (
              sin(uTime * 5.8 + tonguePhase * 1.3) * 0.22 +
              cos(uTime * 9.2 - tonguePhase * 0.9) * 0.12
            ) * smoothstep(0.05, 0.85, h);
            pos.y = uZMin + (pos.y - uZMin) * lickStretch;

            vLocalPos = pos;
            vec4 worldPosition = modelMatrix * vec4(pos, 1.0);
            vWorldPos = worldPosition.xyz;
            vWorldNormal = normalize(mat3(modelMatrix) * normal);
            gl_Position = projectionMatrix * viewMatrix * worldPosition;
          }
        `,
        fragmentShader: `
          uniform float uTime;
          uniform float uZMin;
          uniform float uZMax;
          uniform float uLayerSeed;
          uniform float uStrength;
          uniform float uOpacity;
          uniform vec3 uBaseColor;
          uniform vec3 uMidColor;
          uniform vec3 uTipColor;
          varying vec3 vLocalPos;
          varying vec3 vWorldPos;
          varying vec3 vWorldNormal;
          varying float vHeightNorm;

          float hash3(vec3 p) {
            p = fract(p * vec3(443.897, 441.423, 437.195));
            p += dot(p, p.yzx + 19.19);
            return fract((p.x + p.y) * p.z);
          }

          float noise3(vec3 p) {
            vec3 i = floor(p);
            vec3 f = fract(p);
            f = f * f * (3.0 - 2.0 * f);
            return mix(
              mix(
                mix(hash3(i + vec3(0.0, 0.0, 0.0)), hash3(i + vec3(1.0, 0.0, 0.0)), f.x),
                mix(hash3(i + vec3(0.0, 1.0, 0.0)), hash3(i + vec3(1.0, 1.0, 0.0)), f.x),
                f.y
              ),
              mix(
                mix(hash3(i + vec3(0.0, 0.0, 1.0)), hash3(i + vec3(1.0, 0.0, 1.0)), f.x),
                mix(hash3(i + vec3(0.0, 1.0, 1.0)), hash3(i + vec3(1.0, 1.0, 1.0)), f.x),
                f.y
              ),
              f.z
            );
          }

          void main() {
            float h = clamp(vHeightNorm, 0.0, 1.0);
            vec3 V = normalize(cameraPosition - vWorldPos);
            vec3 N = normalize(vWorldNormal);

            // Real-time port of Cycles LayerWeight.Facing^2.4 gaseous feathering
            float facing = clamp(abs(dot(N, V)), 0.0, 1.0);
            float powFacing = pow(facing, 2.25);

            // Fast upward-convecting 3D flame turbulence that actively carves the flame tips
            float n1 = noise3(vec3(vLocalPos.x * 5.4, vLocalPos.y * 4.8 - uTime * 6.8, vLocalPos.z * 5.4 + uLayerSeed));
            float n2 = noise3(vec3(vLocalPos.x * 10.2 + 1.9, vLocalPos.y * 8.5 - uTime * 10.5, vLocalPos.z * 10.2 - uLayerSeed));
            float shimmer = mix(n1, n2, 0.45);

            // Dynamic tip erosion so flame tongues visibly lick up and recede
            float erodedH = clamp(h + (shimmer - 0.48) * 0.42 * smoothstep(0.08, 0.85, h), 0.0, 1.0);

            // Combine eroded height and (1.0 - facing) so grazing edges shift toward fiery orange-crimson
            float heatCoord = clamp(erodedH + (1.0 - facing) * 0.36 + (shimmer - 0.5) * 0.22, 0.0, 1.0);
            vec3 col = mix(uBaseColor, uMidColor, smoothstep(0.0, 0.45, heatCoord));
            col = mix(col, uTipColor, smoothstep(0.45, 0.90, heatCoord));

            float zAlpha = mix(0.96, 0.72, smoothstep(0.0, 0.68, erodedH)) * (1.0 - smoothstep(0.64, 0.98, erodedH));
            float baseSoft = smoothstep(0.0, 0.06, h);
            float flickerPulse = 0.76 + 0.48 * shimmer;
            float alpha = clamp(zAlpha * baseSoft * powFacing * uOpacity * flickerPulse, 0.0, 1.0);
            if (alpha < 0.004) discard;

            gl_FragColor = vec4(col * uStrength, alpha);
          }
        `,
        transparent: true,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
        side: THREE.DoubleSide
      });
    }

    function createCharredEmberLogsShader() {
      const uniforms = {
        uTime: { value: 0 }
      };
      brazierFireUniforms.push(uniforms);

      return new THREE.ShaderMaterial({
        uniforms,
        vertexShader: `
          varying vec3 vLocalPos;
          varying vec3 vWorldNormal;
          void main() {
            vLocalPos = position;
            vWorldNormal = normalize(mat3(modelMatrix) * normal);
            gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
          }
        `,
        fragmentShader: `
          uniform float uTime;
          varying vec3 vLocalPos;
          varying vec3 vWorldNormal;

          float hash3(vec3 p) {
            p = fract(p * vec3(443.897, 441.423, 437.195));
            p += dot(p, p.yzx + 19.19);
            return fract((p.x + p.y) * p.z);
          }

          float noise3(vec3 p) {
            vec3 i = floor(p);
            vec3 f = fract(p);
            f = f * f * (3.0 - 2.0 * f);
            return mix(
              mix(
                mix(hash3(i + vec3(0.0, 0.0, 0.0)), hash3(i + vec3(1.0, 0.0, 0.0)), f.x),
                mix(hash3(i + vec3(0.0, 1.0, 0.0)), hash3(i + vec3(1.0, 1.0, 0.0)), f.x),
                f.y
              ),
              mix(
                mix(hash3(i + vec3(0.0, 0.0, 1.0)), hash3(i + vec3(1.0, 0.0, 1.0)), f.x),
                mix(hash3(i + vec3(0.0, 1.0, 1.0)), hash3(i + vec3(1.0, 1.0, 1.0)), f.x),
                f.y
              ),
              f.z
            );
          }

          void main() {
            // Dark charred timber bark (#0B0807) fissured with glowing incandescent 2200K orange cracks & glowing coal bed base
            float nCrack = noise3(vLocalPos * 18.0);
            float nFine = noise3(vLocalPos * 38.0 + vec3(0.0, uTime * 0.25, 0.0));
            float pulse = 0.88 + 0.12 * sin(uTime * 2.3 + vLocalPos.x * 4.0 + vLocalPos.z * 4.0);

            // Lower coal cone (y < 0.59) vs upper charred logs (y >= 0.59)
            float isCoalBed = 1.0 - smoothstep(0.56, 0.61, vLocalPos.y);
            float crackMask = smoothstep(0.68, 0.88, nCrack * 0.7 + nFine * 0.3);
            float underGlow = clamp(-vWorldNormal.y * 0.45 + 0.35, 0.0, 1.0) * smoothstep(0.72, 0.56, vLocalPos.y);

            vec3 charBark = vec3(0.035, 0.025, 0.050);
            vec3 emberOrange = vec3(0.30, 0.92, 1.0) * 1.45 * pulse;
            vec3 hotCoal = vec3(0.88, 0.36, 1.0) * 1.65 * pulse;

            float emberWeight = clamp(isCoalBed * (0.45 + 0.55 * nFine) + crackMask * 0.85 + underGlow * 0.45, 0.0, 1.0);
            vec3 col = mix(charBark, emberOrange, emberWeight);
            col = mix(col, hotCoal, smoothstep(0.72, 0.96, emberWeight));

            gl_FragColor = vec4(col, 1.0);
          }
        `
      });
    }

    function createBrazierWarmGlowHalos() {
      const glowTex = createSoftGlowTexture();
      const brazierCenters = [
        { x: -3.65, y: 0.56, z: 0.00, seed: 1.3, color: 0x7ce8ff, halo: 0x4dd0e1 },
        { x: 3.65, y: 0.56, z: 0.00, seed: 5.8, color: 0xf0a6ff, halo: 0xe040fb }
      ];

      for (const b of brazierCenters) {
        // Layer 1: Inner cyan / magenta core glow halo centered in the flame body
        const coreGlowMat = new THREE.SpriteMaterial({
          map: glowTex,
          color: b.color,
          transparent: true,
          opacity: 0.42,
          depthWrite: false,
          blending: THREE.AdditiveBlending
        });
        const coreSprite = new THREE.Sprite(coreGlowMat);
        coreSprite.position.set(b.x, b.y + 0.28, b.z);
        coreSprite.scale.set(1.15, 1.25, 1.0);
        coreSprite.userData = { baseOpacity: 0.42, seed: b.seed };
        scene.add(coreSprite);
        brazierGlowSprites.push(coreSprite);

        // Layer 2: Wide, soft atmospheric cyan / magenta glow halo bathing the surrounding air & ironwork
        const haloGlowMat = new THREE.SpriteMaterial({
          map: glowTex,
          color: b.halo,
          transparent: true,
          opacity: 0.28,
          depthWrite: false,
          blending: THREE.AdditiveBlending
        });
        const haloSprite = new THREE.Sprite(haloGlowMat);
        haloSprite.position.set(b.x, b.y + 0.38, b.z);
        haloSprite.scale.set(2.45, 2.30, 1.0);
        haloSprite.userData = { baseOpacity: 0.28, seed: b.seed + 2.1 };
        scene.add(haloSprite);
        brazierGlowSprites.push(haloSprite);
      }
    }

    createBrazierWarmGlowHalos();

    // Consolidated Window Point Lights (4 side-aisle + 2 end-wall lights instead of 22 separate PointLights;
    // fine local window & column raking relief is evaluated analytically in applyCathedralStoneRealismShader)
    for (const wz of [-8.8, 8.2]) {
      for (const sideSign of [-1, 1]) {
        const winLight = new THREE.PointLight(0x4dd0e1, 4.2, 16.5, 1.35);
        winLight.position.set(sideSign * 5.3, 4.1, wz);
        scene.add(winLight);
      }
    }
    const northWinLight = new THREE.PointLight(0x7ce8ff, 6.4, 20.0, 1.30);
    northWinLight.position.set(0, 5.2, -18.2);
    scene.add(northWinLight);

    const southWinLight = new THREE.PointLight(0xe040fb, 6.4, 20.0, 1.30);
    southWinLight.position.set(0, 5.2, 18.2);
    scene.add(southWinLight);

    // Impact Flash Light (kept visible=true with intensity=0 when idle so Three.js never recompiles shaders mid-attack!)
    const impactFlashLight = new THREE.PointLight(0x7ce8ff, 0, 6.0, 1.5);
    impactFlashLight.visible = true;
    scene.add(impactFlashLight);

    // =========================================================================
    // Materials for White & Black Sculpted Stone Chess Pieces
    // =========================================================================
    const whitePieceMat = new THREE.MeshStandardMaterial({
      color: 0xe8f1ff,
      roughness: 0.34,
      metalness: 0.06
    });

    const blackPieceMat = new THREE.MeshStandardMaterial({
      color: 0x1a1433,
      roughness: 0.28,
      metalness: 0.24
    });

    const goldTrimMat = new THREE.MeshStandardMaterial({
      color: 0x4dd0e1,
      roughness: 0.26,
      metalness: 0.86
    });

    const forgedSteelMat = new THREE.MeshStandardMaterial({
      color: 0xc7d4f5,
      roughness: 0.20,
      metalness: 0.88,
      emissive: 0x141838,
      emissiveIntensity: 0.25
    });

    // =========================================================================
    // Asset Loading (Cathedral GLB + 12 Rigged Piece GLBs)
    // =========================================================================
    const gltfLoader = new GLTFLoader();
    // Cathedral geometry is Draco-compressed; decoder files live in public/draco/
    // and are fetched lazily only when a KHR_draco_mesh_compression primitive is parsed.
    const dracoLoader = new DRACOLoader();
    dracoLoader.setDecoderPath('./draco/');
    gltfLoader.setDRACOLoader(dracoLoader);
    const pieceTemplates = {};
    const activeMixers = [];
    const shatterDebris = [];
    const clock = new THREE.Clock();

    const boardGroup = new THREE.Group();
    scene.add(boardGroup);
    const squareHighlightsGroup = new THREE.Group();
    scene.add(squareHighlightsGroup);
    const boardSquareMeshes = [];

    function buildChessBoardGrid() {
      const tileH = 0.036;
      const sqGeo = new THREE.BoxGeometry(BOARD_SQ_SIZE * 0.985, tileH, BOARD_SQ_SIZE * 0.985);
      const lightSqMat = new THREE.MeshStandardMaterial({
        color: 0xbae6fd,
        roughness: 0.38,
        metalness: 0.06
      });
      const darkSqMat = new THREE.MeshStandardMaterial({
        color: 0x0f172a,
        roughness: 0.28,
        metalness: 0.18
      });

      for (let r = 0; r < 8; r++) {
        for (let c = 0; c < 8; c++) {
          const isLight = (r + c) % 2 === 0;
          const sqMesh = new THREE.Mesh(sqGeo, isLight ? lightSqMat : darkSqMat);
          const pos = boardToWorld(r, c);
          sqMesh.position.set(pos.x, BOARD_SURFACE_Y - tileH * 0.5, pos.z);
          sqMesh.receiveShadow = true;
          sqMesh.userData = { r, c, isSquare: true };
          boardGroup.add(sqMesh);
          boardSquareMeshes.push(sqMesh);
        }
      }

      // Sculpted Golden Border Frame around the 8x8 tiles on top of the Obsidian Altar
      const halfB = 4.0 * BOARD_SQ_SIZE;
      const rimW = 0.06;
      const rimH = 0.042;
      const horizGeo = new THREE.BoxGeometry(halfB * 2 + rimW * 2, rimH, rimW);
      const vertGeo = new THREE.BoxGeometry(rimW, rimH, halfB * 2);
      for (const s of [-1, 1]) {
        const hBar = new THREE.Mesh(horizGeo, goldTrimMat);
        hBar.position.set(0, BOARD_SURFACE_Y - rimH * 0.45, s * (halfB + rimW * 0.5));
        hBar.receiveShadow = true;
        boardGroup.add(hBar);

        const vBar = new THREE.Mesh(vertGeo, goldTrimMat);
        vBar.position.set(s * (halfB + rimW * 0.5), BOARD_SURFACE_Y - rimH * 0.45, 0);
        vBar.receiveShadow = true;
        boardGroup.add(vBar);
      }
    }

    buildChessBoardGrid();

    // =========================================================================
    // Native Baked Wall/Column Stone (Original Ashlar) & Floor Stone (Abbey Flagstone)
    // =========================================================================
    const WALL_STONE_LOOKS = [
      {
        name: 'Original Ashlar',
        fullName: 'Original Ashlar',
        useOriginalBaked: true,
        roughness: 0.78,
        normalScale: 1.18,
        colNormalScale: 1.06
      }
    ];

    const FLOOR_STONE_LOOKS = [
      {
        name: 'Abbey Flagstone',
        fullName: 'Abbey Flagstone',
        useOriginalBaked: true,
        roughness: 0.80,
        metalness: 0.02,
        normalScale: 1.18
      }
    ];

    let currentWallStoneLookIdx = 0;
    let currentFloorStoneLookIdx = 0;
    const cathedralWallMats = [];
    const cathedralColumnMats = [];
    const cathedralFloorMats = [];

    // Precomputed 128x128 tileable micro-chisel grain DataTexture (replaces 32 per-pixel 3D hashes every frame)
    const stoneMicroGrainTex = (() => {
      const size = 128;
      const data = new Uint8Array(size * size * 4);
      const fract = (v) => v - Math.floor(v);
      const hash2 = (x, y, s) => fract(Math.sin(x * 127.1 + y * 311.7 + s * 74.7) * 43758.5453);
      const smoothNoise = (u, v, period, seed) => {
        const gx = u * period;
        const gy = v * period;
        const x0 = Math.floor(gx) % period;
        const y0 = Math.floor(gy) % period;
        const x1 = (x0 + 1) % period;
        const y1 = (y0 + 1) % period;
        const fx = gx - Math.floor(gx);
        const fy = gy - Math.floor(gy);
        const sx = fx * fx * (3 - 2 * fx);
        const sy = fy * fy * (3 - 2 * fy);
        const n00 = hash2(x0, y0, seed);
        const n10 = hash2(x1, y0, seed);
        const n01 = hash2(x0, y1, seed);
        const n11 = hash2(x1, y1, seed);
        return (n00 + (n10 - n00) * sx) * (1 - sy) + (n01 + (n11 - n01) * sx) * sy;
      };
      for (let y = 0; y < size; y++) {
        const v = y / size;
        for (let x = 0; x < size; x++) {
          const u = x / size;
          const mG1 = smoothNoise(u, v, 24, 1.7);
          const mG2 = smoothNoise(u, v, 64, 7.3);
          const idx = (y * size + x) * 4;
          data[idx] = Math.max(0, Math.min(255, Math.round(mG1 * 255)));
          data[idx + 1] = Math.max(0, Math.min(255, Math.round(mG2 * 255)));
          data[idx + 2] = Math.max(0, Math.min(255, Math.round((0.5 + (mG1 - mG2) * 0.7) * 255)));
          data[idx + 3] = 255;
        }
      }
      const tex = new THREE.DataTexture(data, size, size, THREE.RGBAFormat);
      tex.wrapS = THREE.RepeatWrapping;
      tex.wrapT = THREE.RepeatWrapping;
      tex.magFilter = THREE.LinearFilter;
      tex.minFilter = THREE.LinearMipmapLinearFilter;
      tex.generateMipmaps = true;
      tex.needsUpdate = true;
      return tex;
    })();

    // =========================================================================
    // Realism Stone Shader Enhancement (inspired by 0beqz/realism-effects HBAO/HBIL
    // & gkjohnson/three-gpu-pathtracer Cavity Micro-Occlusion + Specular Occlusion)
    // =========================================================================
    function applyCathedralStoneRealismShader(mat, isFloor = false) {
      if (!mat || mat.userData.hasRealismStoneShader) return;
      mat.userData.hasRealismStoneShader = true;
      mat.customProgramCacheKey = () => (isFloor ? 'cathedral-floor-realism-v3' : 'cathedral-stone-realism-v3');

      mat.onBeforeCompile = (shader) => {
        shader.uniforms.uCavityStrength = { value: isFloor ? 0.58 : 0.72 };
        shader.uniforms.uMicroDetailStrength = { value: isFloor ? 0.14 : 0.18 };
        shader.uniforms.uFireBounceStrength = { value: isFloor ? 0.16 : 0.24 };
        shader.uniforms.uMicroGrainMap = { value: stoneMicroGrainTex };

        shader.vertexShader = shader.vertexShader.replace(
          '#include <common>',
          `#include <common>
          varying vec3 vStoneWorldPos;`
        );
        shader.vertexShader = shader.vertexShader.replace(
          '#include <worldpos_vertex>',
          `#include <worldpos_vertex>
          vStoneWorldPos = (modelMatrix * vec4(transformed, 1.0)).xyz;`
        );

        shader.fragmentShader = shader.fragmentShader.replace(
          '#include <common>',
          `#include <common>
          varying vec3 vStoneWorldPos;
          uniform float uCavityStrength;
          uniform float uMicroDetailStrength;
          uniform float uFireBounceStrength;
          uniform sampler2D uMicroGrainMap;`
        );

        // Extract normal-map slope magnitude for Mortar/Crevice Cavity AO & Specular Micro-Occlusion,
        // plus precomputed tileable micro-chisel grain lookup (zero per-pixel 3D hash loops!).
        shader.fragmentShader = shader.fragmentShader.replace(
          '#include <normal_fragment_maps>',
          `float stoneCavityAO = 1.0;
          #include <normal_fragment_maps>
          #ifdef USE_NORMALMAP_TANGENTSPACE
            vec2 rawNrmXY = texture2D(normalMap, vNormalMapUv).xy * 2.0 - 1.0;
            float slopeSq = dot(rawNrmXY, rawNrmXY);
            stoneCavityAO = clamp(1.0 - slopeSq * uCavityStrength, 0.36, 1.0);
          #endif
          vec2 microUv = (vStoneWorldPos.xz + vStoneWorldPos.xy * 0.618) * 0.85;
          vec3 mgSample = texture2D(uMicroGrainMap, microUv).rgb - 0.5;
          float mG1 = mgSample.r;
          float mG2 = mgSample.g;
          vec3 microPerturb = vec3(mG1, mG2, mgSample.b) * uMicroDetailStrength;
          normal = normalize(normal + microPerturb * 0.22);
          diffuseColor.rgb *= mix(0.92, 1.07, clamp(0.5 + (mG1 * 0.65 + mG2 * 0.35), 0.0, 1.0));
          diffuseColor.rgb *= mix(1.0, stoneCavityAO, 0.68);
          roughnessFactor = clamp(roughnessFactor + (1.0 - stoneCavityAO) * 0.34 - mG1 * 0.06, 0.14, 0.99);`
        );

        // Add Horizon-Based Indirect Bounce (HBIL) from the twin fire cauldrons & upper lancet windows,
        // and apply Specular Micro-Occlusion in mortar crevices so grooves never have plastic shine.
        shader.fragmentShader = shader.fragmentShader.replace(
          '#include <lights_fragment_end>',
          `#include <lights_fragment_end>
          reflectedLight.directDiffuse *= mix(1.0, stoneCavityAO, 0.45);
          reflectedLight.indirectDiffuse *= stoneCavityAO;
          reflectedLight.directSpecular *= stoneCavityAO * stoneCavityAO;
          reflectedLight.indirectSpecular *= stoneCavityAO * stoneCavityAO;

          // Physical multi-bounce warm firelight GI from the twin atrium braziers & flanking columns
          vec3 toBrazierL = vec3(-3.65, 1.35, 0.0) - vStoneWorldPos;
          vec3 toBrazierR = vec3(3.65, 1.35, 0.0) - vStoneWorldPos;
          float distSqL = dot(toBrazierL, toBrazierL) + 2.6;
          float distSqR = dot(toBrazierR, toBrazierR) + 2.6;
          vec3 wNormal = inverseTransformDirection(normal, viewMatrix);
          float bounceL = max(0.0, dot(wNormal, normalize(toBrazierL)) * 0.65 + 0.35) / distSqL;
          float bounceR = max(0.0, dot(wNormal, normalize(toBrazierR)) * 0.65 + 0.35) / distSqR;
          vec3 fireBounceGI = (vec3(0.30, 0.82, 0.95) * bounceL + vec3(0.88, 0.36, 1.0) * bounceR) * 5.2 * uFireBounceStrength * stoneCavityAO;

          // Analytic raking window-sill & end-wall grazing light (replaces 14 static PointLights at zero BRDF cost)
          vec3 toSideWin = vec3(sign(vStoneWorldPos.x) * 6.8, 3.8, vStoneWorldPos.z) - vStoneWorldPos;
          float sideWinDistSq = dot(toSideWin, toSideWin) + 3.2;
          float sideWinGraze = max(0.0, dot(wNormal, normalize(toSideWin)) * 0.75 + 0.25) / sideWinDistSq;
          vec3 windowGrazeGI = vec3(0.84, 0.89, 0.96) * sideWinGraze * 0.95 * stoneCavityAO;
          reflectedLight.indirectDiffuse += (fireBounceGI + windowGrazeGI) * diffuseColor.rgb;`
        );
      };
      mat.needsUpdate = true;
    }

    function setWallStoneLook() {
      currentWallStoneLookIdx = 0;
      const cfg = WALL_STONE_LOOKS[0];

      for (const mat of cathedralWallMats) {
        mat.map = mat.userData.origMap || mat.map;
        mat.normalMap = mat.userData.origNormalMap || mat.normalMap;
        mat.roughnessMap = mat.userData.origRoughnessMap || mat.roughnessMap;
        mat.emissiveMap = mat.userData.origEmissiveMap || null;
        mat.emissiveIntensity = 0.08;
        mat.roughness = cfg.roughness;
        mat.metalness = 0.02;
        if ('envMapIntensity' in mat) mat.envMapIntensity = 0.45;
        if (mat.color) mat.color.setRGB(0.93, 0.94, 1.0);
        if (mat.normalScale) mat.normalScale.set(cfg.normalScale, cfg.normalScale);
        mat.needsUpdate = true;
      }

      for (const mat of cathedralColumnMats) {
        mat.map = mat.userData.origMap || mat.map;
        mat.normalMap = mat.userData.origNormalMap || mat.normalMap;
        mat.roughnessMap = mat.userData.origRoughnessMap || mat.roughnessMap;
        mat.emissiveMap = mat.userData.origEmissiveMap || null;
        mat.emissiveIntensity = 0.08;
        mat.roughness = cfg.roughness;
        mat.metalness = 0.02;
        if ('envMapIntensity' in mat) mat.envMapIntensity = 0.48;
        if (mat.color) mat.color.setRGB(0.93, 0.94, 1.0);
        if (mat.normalScale) mat.normalScale.set(cfg.colNormalScale, cfg.colNormalScale);
        mat.needsUpdate = true;
      }

      return { index: 0, name: cfg.name, fullName: cfg.fullName };
    }

    function setFloorStoneLook() {
      currentFloorStoneLookIdx = 0;
      const cfg = FLOOR_STONE_LOOKS[0];

      for (const mat of cathedralFloorMats) {
        mat.map = mat.userData.origMap || mat.map;
        mat.normalMap = mat.userData.origNormalMap || mat.normalMap;
        mat.roughnessMap = mat.userData.origRoughnessMap || mat.roughnessMap;
        mat.emissiveMap = mat.userData.origEmissiveMap || null;
        mat.emissiveIntensity = 0.06;
        mat.roughness = cfg.roughness;
        mat.metalness = cfg.metalness;
        if (mat.color) mat.color.setRGB(0.89, 0.90, 0.99);
        if ('envMapIntensity' in mat) mat.envMapIntensity = 0.36;
        if (mat.normalScale) mat.normalScale.set(cfg.normalScale, cfg.normalScale);
        mat.needsUpdate = true;
      }

      return { index: 0, name: cfg.name, fullName: cfg.fullName };
    }

    function nextWallStoneLook() {
      return setWallStoneLook(0);
    }
    function prevWallStoneLook() {
      return setWallStoneLook(0);
    }
    function nextFloorStoneLook() {
      return setFloorStoneLook(0);
    }
    function prevFloorStoneLook() {
      return setFloorStoneLook(0);
    }

    async function loadAllAssets() {
      const loaderBar = document.getElementById('loader-bar');
      const loaderText = document.getElementById('loader-text');
      const totalItems = PIECE_TYPES.length + 1;

      async function loadGltfModel(baseName) {
        let arrayBuffer = null;
        const decodeB64 = async () => {
          const resB64 = await fetch(`./assets/glb/${baseName}.glb.gz.b64`);
          if (!resB64.ok) return null;
          const b64Text = (await resB64.text()).trim();
          if (b64Text.length <= 64) return null;
          const binStr = atob(b64Text);
          const gzBytes = new Uint8Array(binStr.length);
          for (let i = 0; i < binStr.length; i++) {
            gzBytes[i] = binStr.charCodeAt(i);
          }
          const ds = new DecompressionStream('gzip');
          const stream = new Blob([gzBytes]).stream().pipeThrough(ds);
          return await new Response(stream).arrayBuffer();
        };

        for (let attempt = 0; attempt < 2 && !arrayBuffer; attempt++) {
          try {
            arrayBuffer = await decodeB64();
          } catch (e) {
            arrayBuffer = null;
          }
        }

        if (!arrayBuffer) {
          const resGlb = await fetch(`./assets/glb/${baseName}.glb`);
          if (!resGlb.ok) throw new Error(`Failed to fetch ${baseName}`);
          arrayBuffer = await resGlb.arrayBuffer();
        }

        return new Promise((resolve, reject) => {
          gltfLoader.parse(arrayBuffer, './assets/glb/', (gltf) => resolve(gltf), (err) => reject(err));
        });
      }
      let loadedCount = 0;

      function bumpProgress(label) {
        loadedCount++;
        const pct = Math.min(100, Math.round((loadedCount / totalItems) * 100));
        if (loaderBar) loaderBar.style.width = `${pct}%`;
        if (loaderText) loaderText.textContent = label;
      }

      // Instantiate custom GLSL shaders for the 3 sculpted brazier flame layers & charred ember logs
      const flameCoreShader = createSculptedFlameTongueShader({
        baseColor: [0.78, 0.97, 1.0],
        midColor: [0.30, 0.82, 0.95],
        tipColor: [0.45, 0.85, 1.0],
        strength: 1.85,
        opacity: 0.92,
        zMin: 0.60,
        zMax: 1.64,
        layerSeed: 0.0
      });
      const flameMidShader = createSculptedFlameTongueShader({
        baseColor: [0.72, 0.85, 1.0],
        midColor: [0.36, 0.62, 1.0],
        tipColor: [0.62, 0.40, 1.0],
        strength: 1.35,
        opacity: 0.82,
        zMin: 0.60,
        zMax: 1.52,
        layerSeed: 2.1
      });
      const flameOuterShader = createSculptedFlameTongueShader({
        baseColor: [0.62, 0.36, 1.0],
        midColor: [0.88, 0.36, 1.0],
        tipColor: [0.45, 0.10, 0.62],
        strength: 0.95,
        opacity: 0.68,
        zMin: 0.60,
        zMax: 1.36,
        layerSeed: 4.4
      });
      const charredEmberLogsShader = createCharredEmberLogsShader();

      // 1. Load Native Full-Height Cathedral Environment (shifted by z = -0.65 so the Obsidian Altar is centered at 0, 0.7215, 0)
      const maxAniso = renderer.capabilities.getMaxAnisotropy() || 8;
      await new Promise((resolve) => {
        loadGltfModel('option8_cathedral').then(
          (gltf) => {
            cathedralRoot = gltf.scene;
            cathedralRoot.position.set(0, 0, -0.65);

            cathedralRoot.traverse((child) => {
              if (!child.isMesh) return;
              child.receiveShadow = true;
              const meshName = child.name || '';
              const mNameFirst = (Array.isArray(child.material) ? child.material[0]?.name : child.material?.name) || '';

              if (meshName.includes('Brazier_Flame_Core') || mNameFirst.includes('Flame_Core')) {
                child.material = flameCoreShader;
                child.castShadow = false;
                child.receiveShadow = false;
                child.renderOrder = 12;
                return;
              }
              if (meshName.includes('Brazier_Flame_Mid') || mNameFirst.includes('Flame_Mid')) {
                stripIcosphereSparksFromFlameGeometry(child.geometry);
                child.material = flameMidShader;
                child.castShadow = false;
                child.receiveShadow = false;
                child.renderOrder = 11;
                return;
              }
              if (meshName.includes('Brazier_Flame_Outer') || mNameFirst.includes('Flame_Outer')) {
                child.material = flameOuterShader;
                child.castShadow = false;
                child.receiveShadow = false;
                child.renderOrder = 10;
                return;
              }
              if (meshName.includes('Embers_Logs') || mNameFirst.includes('Ember')) {
                child.material = charredEmberLogsShader;
                child.castShadow = false;
                child.receiveShadow = false;
                return;
              }

              // Only the central Obsidian Altar casts real-time directional shadows;
              // cathedral columns/walls/ceiling and twin braziers use baked 3D Chiaroscuro & BVH ray-traced AO
              // so they never project clipped or directional shadows across the floor.
              const isShadowCasterProp =
                meshName.includes('Obsidian_Altar') ||
                meshName.includes('Altar_Golden_Runes');

              const mats = Array.isArray(child.material) ? child.material : [child.material];
              for (const mat of mats) {
                if (!mat) continue;
                const mName = mat.name || '';
                const isAmberGlass =
                  mName.includes('Amber') ||
                  mName.includes('Narthex_Amber') ||
                  meshName.includes('Narthex_Amber');
                const isGlass =
                  isAmberGlass ||
                  mName.includes('Glass') ||
                  mName.includes('Lancet') ||
                  mName.includes('Rose') ||
                  meshName.includes('Glass') ||
                  meshName.includes('Window');
                const isRay = mName.includes('GodRay') || meshName.includes('GodRay');

                for (const texKey of ['map', 'normalMap', 'roughnessMap', 'metalnessMap', 'emissiveMap']) {
                  if (mat[texKey]) {
                    mat[texKey].anisotropy = maxAniso;
                    mat[texKey].needsUpdate = true;
                  }
                }

                // Preserve native 1024x1024 GLB-baked textures before any look switching
                if (!mat.userData.origCaptured) {
                  mat.userData.origCaptured = true;
                  mat.userData.origMap = mat.map || null;
                  mat.userData.origNormalMap = mat.normalMap || null;
                  mat.userData.origRoughnessMap = mat.roughnessMap || null;
                  mat.userData.origEmissiveMap = mat.emissiveMap || null;
                }

                if (mat.normalMap && mat.normalScale) {
                  const isDoorMat = mName.includes('Oak') || mName.includes('Door') || meshName.includes('Door');
                  const nScale = isDoorMat ? 1.05 : 1.15;
                  mat.normalScale.set(nScale, nScale);
                }

                if (isAmberGlass) {
                  mat.vertexColors = false;
                  mat.color = new THREE.Color(0xf0a6ff);
                  mat.emissive = new THREE.Color(0xe040fb);
                  mat.emissiveIntensity = 2.45;
                  mat.roughness = 0.15;
                  mat.metalness = 0.0;
                  mat.side = THREE.DoubleSide;
                  child.castShadow = false;
                } else if (isGlass) {
                  mat.vertexColors = false;
                  mat.color = new THREE.Color(0xbae6fd);
                  mat.emissive = new THREE.Color(0x4dd0e1);
                  mat.emissiveIntensity = 2.65;
                  mat.roughness = 0.15;
                  mat.metalness = 0.0;
                  mat.side = THREE.DoubleSide;
                  child.castShadow = false;
                } else if (isRay) {
                  child.visible = false;
                  child.castShadow = false;
                  child.receiveShadow = false;
                } else {
                  if (mat.map) {
                    mat.vertexColors = true;
                  }
                  child.castShadow = isShadowCasterProp;

                  // Register Wall, Column/Arch/Plinth, and Floor stone materials for live 6-look switching & Realism Shader
                  if (mName.includes('Floor') || mName.includes('Flagstone') || meshName.includes('Floor')) {
                    applyCathedralStoneRealismShader(mat, true);
                    if (!cathedralFloorMats.includes(mat)) cathedralFloorMats.push(mat);
                  } else if (
                    mName.includes('Column_Stone') ||
                    mName.includes('Tracery') ||
                    meshName.includes('Plinth') ||
                    meshName.includes('Tracery')
                  ) {
                    applyCathedralStoneRealismShader(mat, false);
                    if (!cathedralColumnMats.includes(mat)) cathedralColumnMats.push(mat);
                  } else if (
                    mName.includes('Gothic_Ashlar') ||
                    mName.includes('Ashlar') ||
                    mName.includes('Vault') ||
                    meshName.includes('Cathedral_Stone')
                  ) {
                    applyCathedralStoneRealismShader(mat, false);
                    if (!cathedralWallMats.includes(mat)) cathedralWallMats.push(mat);
                  }
                }
                mat.needsUpdate = true;
              }
            });

            // Initialize default Look 1/6 (Original Ashlar & Abbey Flagstone) on Wall/Column Stone and Floor Stone
            setWallStoneLook(0);
            setFloorStoneLook(0);
            scene.add(cathedralRoot);
            cathedralLoaded = true;
            cathedralError = null;
            setSceneMode(sceneMode);

            bumpProgress(t('loading.cathedral'));
            resolve();
          },
          (err) => {
            cathedralError = (err && (err.message || String(err))) || 'Unknown cathedral load error';
            console.warn('Cathedral GLB load warning:', err);
            bumpProgress(t('loading.cathedralDone'));
            resolve();
          }
        );
      });

      // 2. Load 6 Sculpted & Rigged Chess Piece Models (shared between White & Black with PBR materials)
      for (const type of PIECE_TYPES) {
        await new Promise((resolve) => {
          loadGltfModel(`${type}_white`).then(
            (gltf) => {
              const toRemove = [];
              gltf.scene.traverse((child) => {
                const nm = child.name || '';
                if (nm.includes('Icosphere') || nm.includes('glTF_not_exported')) {
                  child.visible = false;
                  toRemove.push(child);
                }
              });
              for (const rem of toRemove) {
                if (rem.parent) rem.parent.remove(rem);
              }

              const tpl = {
                scene: gltf.scene,
                animations: gltf.animations || []
              };
              pieceTemplates[`${type}_w`] = tpl;
              pieceTemplates[`${type}_b`] = tpl;
              bumpProgress(t('loading.pieceSummon', { piece: pieceLabel(type) }));
              resolve();
            },
            (err) => {
              console.warn(`Piece load warning (${type}):`, err);
              bumpProgress(t('loading.pieceLoaded', { piece: pieceLabel(type) }));
              resolve();
            }
          );
        });
      }

      document.getElementById('loading-overlay')?.classList.add('hidden');
    }

    // =========================================================================
    // Chess Game State, Complete Move Rules, and AI Engine
    // =========================================================================
    let boardState = Array.from({ length: 8 }, () => Array(8).fill(null));
    const inBounds = (nr, nc) => nr >= 0 && nr < 8 && nc >= 0 && nc < 8;
    let currentTurn = 'w';
    let selectedSquare = null;
    let validMoves = [];
    let isAnimatingMove = false;
    let gameOver = false;
    let capturedByWhite = 0;
    let capturedByBlack = 0;

    // Mode & Player Configuration
    let playerColor = 'w';   // 'w' | 'b' | 'spectator'
    let aiAutoPlay = true;
    let aiTimer = null;
    let whiteAiId = readStorage('wizardchess.autoWhite') || 'amateur';
    let blackAiId = readStorage('wizardchess.autoBlack') || 'amateur';
    const startAutoPlay = readStorage('wizardchess.autoplay') === 'auto';
    // Restore mode synchronously so the React HUD reads the persisted auto state on mount
    let gameMode = startAutoPlay ? 'auto' : 'single'; // 'single' | 'multi' | 'auto'
    const AUTO_SPEEDS = ['slow', 'normal', 'fast'];
    const AUTO_SPEED_MULTIPLIER = { slow: 1.6, normal: 1, fast: 0.45 };
    const savedSpeed = readStorage('wizardchess.autoSpeed');
    let autoSpeed = AUTO_SPEEDS.includes(savedSpeed) ? savedSpeed : 'normal';
    // Session-only spectator pause; intentionally not persisted so a reload resumes spectating
    let autoPaused = false;

    // Multiplayer State
    let roomCode = null;
    let playerToken = readStorage('wizard_chess_token') || '';
    let roomEventSource = null;
    let roomPollTimer = null;
    let appliedMoveSeq = 0;
    let appliedResetCount = 0;

    // Camera Animation & Telemetry State
    const cameraTelemetry = {
      lastAttackSamples: [],
      attackCount: 0,
      maxStepDelta: 0,
      columnDeflections: 0,
      minColumnClearance: Infinity,
      lastColumnClearance: Infinity
    };
    window.__wizardChessTelemetry = cameraTelemetry;

    let activeCamTransition = null; // { startPos, endPos, startTarget, endTarget, elapsed, duration }

    function flushOrbitControlsDamping() {
      const wasDamping = orbitControls.enableDamping;
      orbitControls.enableDamping = false;
      orbitControls.update();
      enforceCathedralBoundsAndSolidColumns(null, camera.position, orbitControls.target);
      camera.lookAt(orbitControls.target);
      orbitControls.enableDamping = wasDamping;
    }

    function smoothCameraTo(targetPos, targetLookAt, duration = 0.75) {
      flushOrbitControlsDamping();
      const clampedPos = targetPos.clone();
      const clampedLook = targetLookAt.clone();
      enforceCathedralBoundsAndSolidColumns(clampedPos, clampedPos, clampedLook);
      activeCamTransition = {
        startPos: camera.position.clone(),
        endPos: clampedPos,
        startTarget: orbitControls.target.clone(),
        endTarget: clampedLook,
        elapsed: 0,
        duration: Math.max(0.05, duration)
      };
    }

    function setCameraForSide(color, immediate = false) {
      // White sits at +Z looking toward -Z (across the Obsidian Altar down the Cathedral Nave & Rose Window)
      // Black sits at -Z looking toward +Z (across the Obsidian Altar toward the South Narthex Royal Amber Triptych)
      const zSign = color === 'b' ? -1 : 1;
      const desiredPos = new THREE.Vector3(0, 2.22, zSign * 2.72);
      const desiredTarget = new THREE.Vector3(0, 0.85, zSign * -0.15);
      if (immediate) {
        activeCamTransition = null;
        camera.position.copy(desiredPos);
        orbitControls.target.copy(desiredTarget);
        flushOrbitControlsDamping();
      } else {
        smoothCameraTo(desiredPos, desiredTarget, 0.8);
      }
    }

    function instantiatePiece(type, color, r, c) {
      const tpl = pieceTemplates[`${type}_${color}`];
      let root;
      let mixer = null;
      const actions = {};

      if (tpl && tpl.scene) {
        root = SkeletonUtils.clone(tpl.scene);
        const primaryMat = color === 'w' ? whitePieceMat : blackPieceMat;
        root.traverse((child) => {
          const nm = child.name || '';
          if (nm.includes('Icosphere') || nm.includes('glTF_not_exported')) {
            child.visible = false;
            return;
          }
          if (child.isMesh) {
            const mName = child.material?.name || '';
            if (mName.includes('Gold') || mName.includes('Trim') || mName.includes('Bronze') || mName.includes('Glow')) {
              child.material = goldTrimMat;
            } else if (mName.includes('Steel')) {
              child.material = forgedSteelMat;
            } else {
              child.material = primaryMat;
            }
            child.castShadow = true;
            child.receiveShadow = true;
          }
        });
        mixer = new THREE.AnimationMixer(root);
        for (const clip of tpl.animations) {
          actions[clip.name] = mixer.clipAction(clip);
        }
        activeMixers.push(mixer);
      } else {
        root = new THREE.Mesh(
          new THREE.CylinderGeometry(0.1, 0.14, 0.42, 16),
          color === 'w' ? whitePieceMat : blackPieceMat
        );
      }

      const worldPos = boardToWorld(r, c);
      root.position.copy(worldPos);
      const scale = BOARD_SQ_SIZE;
      root.scale.set(scale, scale, scale);
      // White (at +Z, r=6,7) faces -Z (Math.PI); Black (at -Z, r=0,1) faces +Z (0)
      root.rotation.y = color === 'w' ? Math.PI : 0;
      scene.add(root);

      const pieceObj = {
        type,
        color,
        r,
        c,
        mesh: root,
        mixer,
        actions,
        currentAction: null,
        hasMoved: false
      };

      root.traverse((child) => {
        child.userData.piece = pieceObj;
      });

      playPieceClip(pieceObj, 'Idle', true, 0);
      return pieceObj;
    }

    // Exact per-piece Attack keyframe synchronization (24 fps Blender clips, zero overhead suspension freeze):
    // - All 6 pieces wind up smoothly through Frame 8..10 (0.29s..0.38s), launch their weapon strike at Frame 9..10 (0.35s..0.38s),
    //   make physical weapon contact at Frame 15 (0.58s..0.60s), and drive through the opponent at Frame 19.5..20 (0.76s..0.79s) before shatter burst!
    const ATTACK_SYNC_PROFILES = {
      pawn:   { timeScale: 1.15, swingStartClip: 0.36, contactClip: 0.60, blowClip: 0.78, maxLunge: 0.095 },
      king:   { timeScale: 1.10, swingStartClip: 0.34, contactClip: 0.56, blowClip: 0.75, maxLunge: 0.080 },
      queen:  { timeScale: 1.08, swingStartClip: 0.35, contactClip: 0.58, blowClip: 0.77, maxLunge: 0.065 },
      rook:   { timeScale: 1.06, swingStartClip: 0.35, contactClip: 0.58, blowClip: 0.77, maxLunge: 0.055 },
      knight: { timeScale: 1.08, swingStartClip: 0.35, contactClip: 0.58, blowClip: 0.77, maxLunge: 0.060 },
      bishop: { timeScale: 1.08, swingStartClip: 0.35, contactClip: 0.58, blowClip: 0.77, maxLunge: 0.065 }
    };

    function playPieceClip(piece, clipKeyword, loop = true, fadeSeconds = 0.18) {
      if (!piece || !piece.actions) return;
      const lowerKw = clipKeyword.toLowerCase();
      const key = Object.keys(piece.actions).find((k) =>
        k.toLowerCase().includes(lowerKw)
      );
      if (!key) return;
      const nextAction = piece.actions[key];
      const isIdle = lowerKw.includes('idle');
      const isAttack = lowerKw.includes('attack');
      if (piece.currentAction && piece.currentAction !== nextAction) {
        piece.currentAction.fadeOut(fadeSeconds);
      }
      nextAction.reset();
      nextAction.setLoop(loop ? THREE.LoopRepeat : THREE.LoopOnce, loop ? Infinity : 1);
      nextAction.clampWhenFinished = !loop;
      if (isAttack) {
        const prof = ATTACK_SYNC_PROFILES[piece.type] || ATTACK_SYNC_PROFILES.queen;
        nextAction.timeScale = prof.timeScale;
      } else {
        // Deliberate, weighty stone stride and idle breathing (another 10% slower than 0.90)
        nextAction.timeScale = 0.81;
      }
      if (isIdle && (!fadeSeconds || fadeSeconds <= 0.01)) {
        // Stagger initial idle phase per board square so the 32 pieces breathe organically out of lockstep
        nextAction.time = ((piece.r * 5 + piece.c * 3) % 16) * 0.11;
      }
      nextAction.fadeIn(fadeSeconds).play();
      piece.currentAction = nextAction;
      if (piece.mixer) {
        piece.mixer.update(0.016);
      }
      renderer.shadowMap.needsUpdate = true;
    }

    function clearAllPieces() {
      for (let r = 0; r < 8; r++) {
        for (let c = 0; c < 8; c++) {
          if (boardState[r][c] && boardState[r][c].mesh) {
            scene.remove(boardState[r][c].mesh);
          }
          boardState[r][c] = null;
        }
      }
      activeMixers.length = 0;
    }

    // Scripted Chess Notation & Step-Through Choreography State (Features 3a, 3b, 3c)
    let scriptedGameActive = false;
    let scriptDeviated = false;
    let scriptMoves = [];
    let scriptCursor = 0;
    let moveHistory = [];
    let preMoveHighlightTask = null;
    let activeDuelSavedCam = null;
    let effectsEnabled = readStorage('wizardchess.effects') !== 'off';
    let reviewingHistoryIndex = null;
    let liveReviewBackupSnapshot = null;
    let focusedHistoryIndex = null;
    let checkmateState = {
      active: false,
      bannerVisible: false,
      defeatedColor: null,
      winnerColor: null,
      kingFallAngleDeg: 0,
      phase: 'none'
    };
    let drawState = { active: false, reason: null };

    const SAN_FILES = 'abcdefgh';
    const SAN_PIECE_LETTER = {
      king: 'K',
      queen: 'Q',
      rook: 'R',
      bishop: 'B',
      knight: 'N',
      pawn: ''
    };

    function squareCoordsToAlgebraic(r, c) {
      return `${SAN_FILES[c] || ''}${8 - r}`;
    }

    function formatMoveToSAN(piece, fromR, fromC, toR, toC, isCapture, promotionType = 'queen') {
      if (!piece) return '';
      if (piece.type === 'king' && fromR === toR && Math.abs(toC - fromC) === 2) {
        return toC > fromC ? 'O-O' : 'O-O-O';
      }

      const destSq = squareCoordsToAlgebraic(toR, toC);
      const fromFile = SAN_FILES[fromC] || '';
      const fromRank = String(8 - fromR);

      if (piece.type === 'pawn') {
        let san = isCapture ? `${fromFile}x${destSq}` : destSq;
        if (toR === 0 || toR === 7) {
          const promoChar = SAN_PIECE_LETTER[promotionType] || 'Q';
          san += `=${promoChar}`;
        }
        return san;
      }

      const pieceChar = SAN_PIECE_LETTER[piece.type] || '';
      const ambiguous = [];
      for (let r = 0; r < 8; r++) {
        for (let c = 0; c < 8; c++) {
          if (r === fromR && c === fromC) continue;
          const other = boardState[r][c];
          if (other && other.color === piece.color && other.type === piece.type) {
            const otherMoves = getLegalMovesForPiece(r, c);
            if (otherMoves.some((m) => m.r === toR && m.c === toC)) {
              ambiguous.push({ r, c });
            }
          }
        }
      }

      let disambig = '';
      if (ambiguous.length > 0) {
        const sameFile = ambiguous.some((p) => p.c === fromC);
        const sameRank = ambiguous.some((p) => p.r === fromR);
        if (!sameFile) {
          disambig = fromFile;
        } else if (!sameRank) {
          disambig = fromRank;
        } else {
          disambig = `${fromFile}${fromRank}`;
        }
      }

      return `${pieceChar}${disambig}${isCapture ? 'x' : ''}${destSq}`;
    }

    function getMoveHistory() {
      const targetInsightIdx =
        reviewingHistoryIndex !== null
          ? reviewingHistoryIndex
          : focusedHistoryIndex !== null && focusedHistoryIndex >= 0 && focusedHistoryIndex < moveHistory.length
            ? focusedHistoryIndex
            : null;
      return {
        moves: moveHistory.map((entry, idx) => ({
          index: idx,
          moveNumber: Math.floor(idx / 2) + 1,
          color: entry.move.color,
          pieceType: entry.move.pieceType,
          san: entry.move.san || `${squareCoordsToAlgebraic(entry.move.fromR, entry.move.fromC)}-${squareCoordsToAlgebraic(entry.move.toR, entry.move.toC)}`,
          fromSq: entry.move.fromSq || squareCoordsToAlgebraic(entry.move.fromR, entry.move.fromC),
          toSq: entry.move.toSq || squareCoordsToAlgebraic(entry.move.toR, entry.move.toC),
          capture: Boolean(entry.move.capture),
          ready: Boolean(entry.postSnapshot)
        })),
        reviewingIndex: reviewingHistoryIndex,
        focusedIndex: focusedHistoryIndex,
        activeInsight: targetInsightIdx !== null ? analyzeHistoryMove(targetInsightIdx) : null
      };
    }

    function notifyMoveHistoryUI() {
      try {
        window.dispatchEvent(new CustomEvent('wizardchess:historychange', { detail: getMoveHistory() }));
      } catch (err) {}
    }

    function setEffectsEnabled(enabled) {
      effectsEnabled = Boolean(enabled);
      writeStorage('wizardchess.effects', effectsEnabled ? 'on' : 'off');
      if (!effectsEnabled) {
        for (const d of shatterDebris) {
          if (d.mesh) scene.remove(d.mesh);
        }
        shatterDebris.length = 0;
        impactFlashLight.intensity = 0;
      }
      try {
        window.dispatchEvent(new CustomEvent('wizardchess:effectschange', { detail: { enabled: effectsEnabled } }));
      } catch (err) {}
      return effectsEnabled;
    }

    function getEffectsEnabled() {
      return effectsEnabled;
    }

    function clearCheckmateSequence() {
      checkmateState.active = false;
      checkmateState.bannerVisible = false;
      checkmateState.defeatedColor = null;
      checkmateState.winnerColor = null;
      checkmateState.kingFallAngleDeg = 0;
      checkmateState.phase = 'none';
      drawState.active = false;
      drawState.reason = null;
      const replayBtn = document.getElementById('btn-checkmate-replay');
      if (replayBtn) replayBtn.style.display = '';
      const crownEl = document.getElementById('checkmate-crown');
      if (crownEl) crownEl.textContent = '';
      const titleEl = document.getElementById('checkmate-title');
      if (titleEl) titleEl.textContent = '';
      const subEl = document.getElementById('checkmate-subtitle');
      if (subEl) subEl.textContent = '';
      const overlay = document.getElementById('checkmate-overlay');
      if (overlay) {
        overlay.classList.remove('visible');
      }
    }

    function captureBoardSnapshot() {
      return {
        currentTurn,
        gameOver,
        capturedByWhite,
        capturedByBlack,
        scriptCursor,
        scriptedGameActive,
        scriptDeviated,
        cells: boardState.map((row) =>
          row.map((p) => (p ? { type: p.type, color: p.color, hasMoved: Boolean(p.hasMoved) } : null))
        )
      };
    }

    function restoreBoardSnapshot(snap, options = {}) {
      if (!snap) return false;
      const isReview = Boolean(options.isReview);
      if (aiTimer) {
        clearTimeout(aiTimer);
        aiTimer = null;
      }
      preMoveHighlightTask = null;
      activeMoveTweens.length = 0;
      clearCheckmateSequence();
      for (const d of shatterDebris) {
        if (d.mesh) scene.remove(d.mesh);
      }
      shatterDebris.length = 0;
      impactFlashLight.intensity = 0;
      impactFlashLight.visible = true;
      if (activeDuelSavedCam) {
        camera.position.copy(activeDuelSavedCam.pos);
        orbitControls.target.copy(activeDuelSavedCam.target);
        activeDuelSavedCam = null;
      }
      orbitControls.enabled = true;
      orbitControls.update();

      clearAllPieces();
      clearSquareHighlights();
      selectedSquare = null;
      validMoves = [];
      isAnimatingMove = false;
      currentTurn = snap.currentTurn;
      gameOver = snap.gameOver;
      capturedByWhite = snap.capturedByWhite;
      capturedByBlack = snap.capturedByBlack;
      if (typeof snap.scriptCursor === 'number') {
        scriptCursor = snap.scriptCursor;
      }
      if (typeof snap.scriptedGameActive === 'boolean') {
        scriptedGameActive = snap.scriptedGameActive;
      }
      if (typeof snap.scriptDeviated === 'boolean') {
        scriptDeviated = snap.scriptDeviated;
      }

      for (let r = 0; r < 8; r++) {
        for (let c = 0; c < 8; c++) {
          const cell = snap.cells[r][c];
          if (cell) {
            const inst = instantiatePiece(cell.type, cell.color, r, c);
            inst.hasMoved = Boolean(cell.hasMoved);
            boardState[r][c] = inst;
          }
        }
      }

      renderer.shadowMap.needsUpdate = true;
      if (!isReview) {
        updateTurnUI();
        if (typeof updateScriptBarUI === 'function') updateScriptBarUI();
      }
      return true;
    }

    function showHistoryMoveHighlight(fromR, fromC, toR, toC, isCapture = false) {
      clearSquareHighlights();
      const fromPos = boardToWorld(fromR, fromC);
      const toPos = boardToWorld(toR, toC);

      const fromGeo = new THREE.RingGeometry(0.11, 0.15, 32);
      fromGeo.rotateX(-Math.PI / 2);
      const fromMat = new THREE.MeshBasicMaterial({
        color: 0x4dd0e1,
        transparent: true,
        opacity: 0.9,
        side: THREE.DoubleSide
      });
      const fromMesh = new THREE.Mesh(fromGeo, fromMat);
      fromMesh.position.set(fromPos.x, BOARD_SURFACE_Y + 0.011, fromPos.z);
      squareHighlightsGroup.add(fromMesh);

      const toGeo = new THREE.RingGeometry(0.115, 0.16, 32);
      toGeo.rotateX(-Math.PI / 2);
      const toMat = new THREE.MeshBasicMaterial({
        color: isCapture ? 0xff5277 : 0x4dd0e1,
        transparent: true,
        opacity: 0.95,
        side: THREE.DoubleSide
      });
      const toMesh = new THREE.Mesh(toGeo, toMat);
      toMesh.position.set(toPos.x, BOARD_SURFACE_Y + 0.012, toPos.z);
      squareHighlightsGroup.add(toMesh);

      const dx = toPos.x - fromPos.x;
      const dz = toPos.z - fromPos.z;
      const len = Math.hypot(dx, dz);
      if (len > 0.05) {
        const beamGeo = new THREE.PlaneGeometry(0.042, Math.max(0.04, len - 0.24));
        beamGeo.rotateX(-Math.PI / 2);
        const beamMat = new THREE.MeshBasicMaterial({
          color: isCapture ? 0xe040fb : 0x7ce8ff,
          transparent: true,
          opacity: 0.55,
          side: THREE.DoubleSide
        });
        const beamMesh = new THREE.Mesh(beamGeo, beamMat);
        beamMesh.position.set((fromPos.x + toPos.x) * 0.5, BOARD_SURFACE_Y + 0.01, (fromPos.z + toPos.z) * 0.5);
        beamMesh.rotation.y = Math.atan2(dx, dz);
        squareHighlightsGroup.add(beamMesh);
      }
    }

    function focusCameraOnMove(move) {
      if (!move) return;
      const fromPos = boardToWorld(move.fromR, move.fromC);
      const toPos = boardToWorld(move.toR, move.toC);
      const mid = fromPos.clone().lerp(toPos, 0.5);
      const lookAt = new THREE.Vector3(mid.x, BOARD_SURFACE_Y + 0.16, mid.z);
      const zSign = move.color === 'b' ? -1 : 1;
      const xShift = mid.x >= 0 ? -0.68 : 0.68;
      const camPos = new THREE.Vector3(
        mid.x + xShift,
        BOARD_SURFACE_Y + 1.48,
        mid.z + zSign * 1.68
      );
      smoothCameraTo(camPos, lookAt, 0.72);
    }

    function exitHistoryReview(restoreCamera = false) {
      if (reviewingHistoryIndex === null) {
        focusedHistoryIndex = null;
        clearSquareHighlights();
        notifyMoveHistoryUI();
        return false;
      }
      const backup = liveReviewBackupSnapshot;
      reviewingHistoryIndex = null;
      liveReviewBackupSnapshot = null;
      focusedHistoryIndex = null;
      if (backup) {
        restoreBoardSnapshot(backup, { isReview: false });
      } else {
        clearSquareHighlights();
        updateTurnUI();
      }
      if (restoreCamera) {
        setCameraForSide(playerCamSide, false);
      }
      notifyMoveHistoryUI();
      maybeScheduleAIMove();
      return true;
    }

    function inspectHistoryMove(index) {
      if (isAnimatingMove) return false;
      if (typeof index !== 'number' || index < 0 || index >= moveHistory.length) return false;
      const entry = moveHistory[index];
      if (!entry || !entry.move) return false;

      const isLatest = index === moveHistory.length - 1;
      if (!isLatest && entry.postSnapshot) {
        if (reviewingHistoryIndex === null) {
          liveReviewBackupSnapshot = captureBoardSnapshot();
          if (aiTimer) {
            clearTimeout(aiTimer);
            aiTimer = null;
          }
        }
        reviewingHistoryIndex = index;
        focusedHistoryIndex = index;
        restoreBoardSnapshot(entry.postSnapshot, { isReview: true });
        showHistoryMoveHighlight(
          entry.move.fromR,
          entry.move.fromC,
          entry.move.toR,
          entry.move.toC,
          entry.move.capture
        );
        focusCameraOnMove(entry.move);

        const turnDot = document.getElementById('turn-dot');
        const turnText = document.getElementById('turn-text');
        const capturedTray = document.getElementById('captured-tray');
        if (turnDot) turnDot.className = 'turn-dot' + (entry.move.color === 'b' ? ' black' : '');
        if (turnText) turnText.textContent = t('status.reviewMove', { n: index + 1, san: entry.move.san });
        if (capturedTray) {
          if (capturedByWhite > 0 || capturedByBlack > 0) {
            capturedTray.textContent = t('status.captured', { w: capturedByWhite, b: capturedByBlack });
          } else {
            capturedTray.textContent = '';
          }
        }
        notifyMoveHistoryUI();
        return true;
      }

      if (reviewingHistoryIndex !== null) {
        const backup = liveReviewBackupSnapshot;
        reviewingHistoryIndex = null;
        liveReviewBackupSnapshot = null;
        if (backup) {
          restoreBoardSnapshot(backup, { isReview: false });
        }
      }
      focusedHistoryIndex = index;
      showHistoryMoveHighlight(
        entry.move.fromR,
        entry.move.fromC,
        entry.move.toR,
        entry.move.toC,
        entry.move.capture
      );
      focusCameraOnMove(entry.move);
      notifyMoveHistoryUI();
      maybeScheduleAIMove();
      return true;
    }

    function resetChessBoard(orientCamera = true, preserveScript = false) {
      if (aiTimer) {
        clearTimeout(aiTimer);
        aiTimer = null;
      }
      preMoveHighlightTask = null;
      activeMoveTweens.length = 0;
      clearCheckmateSequence();
      if (activeDuelSavedCam) {
        camera.position.copy(activeDuelSavedCam.pos);
        orbitControls.target.copy(activeDuelSavedCam.target);
        activeDuelSavedCam = null;
      }
      orbitControls.enabled = true;
      clearAllPieces();
      clearSquareHighlights();
      selectedSquare = null;
      validMoves = [];
      currentTurn = 'w';
      isAnimatingMove = false;
      gameOver = false;
      capturedByWhite = 0;
      capturedByBlack = 0;
      moveHistory = [];
      reviewingHistoryIndex = null;
      liveReviewBackupSnapshot = null;
      focusedHistoryIndex = null;
      scriptDeviated = false;
      if (!preserveScript) {
        scriptCursor = 0;
      }

      const backRow = ['rook', 'knight', 'bishop', 'queen', 'king', 'bishop', 'knight', 'rook'];
      for (let c = 0; c < 8; c++) {
        boardState[7][c] = instantiatePiece(backRow[c], 'w', 7, c);
        boardState[6][c] = instantiatePiece('pawn', 'w', 6, c);
        boardState[1][c] = instantiatePiece('pawn', 'b', 1, c);
        boardState[0][c] = instantiatePiece(backRow[c], 'b', 0, c);
      }

      if (orientCamera) {
        const viewSide = playerColor === 'b' ? 'b' : 'w';
        playerCamSide = viewSide;
        setActiveCamButton('btn-cam-player');
        setCameraForSide(viewSide, false);
      }

      renderer.shadowMap.needsUpdate = true;
      updateTurnUI();
      notifyMoveHistoryUI();
      if (typeof updateScriptBarUI === 'function') updateScriptBarUI();
      maybeScheduleAIMove();
    }

    // =========================================================================
    // Legal Chess Move Generation (Including Check Filtering)
    // =========================================================================
    function getPseudoMovesForPiece(r, c, board = boardState) {
      const piece = board[r][c];
      if (!piece) return [];
      const moves = [];
      const { type, color } = piece;
      const dir = color === 'w' ? -1 : 1;

      const addMove = (nr, nc) => {
        if (!inBounds(nr, nc)) return false;
        const target = board[nr][nc];
        if (!target) {
          moves.push({ r: nr, c: nc, capture: false });
          return true;
        } else if (target.color !== color) {
          moves.push({ r: nr, c: nc, capture: true });
          return false;
        }
        return false;
      };

      if (type === 'pawn') {
        if (inBounds(r + dir, c) && !board[r + dir][c]) {
          moves.push({ r: r + dir, c, capture: false });
          const startRow = color === 'w' ? 6 : 1;
          if (r === startRow && !board[r + dir * 2][c]) {
            moves.push({ r: r + dir * 2, c, capture: false });
          }
        }
        for (const dc of [-1, 1]) {
          if (inBounds(r + dir, c + dc)) {
            const target = board[r + dir][c + dc];
            if (target && target.color !== color) {
              moves.push({ r: r + dir, c: c + dc, capture: true });
            }
          }
        }
      } else if (type === 'knight') {
        const jumps = [[-2,-1],[-2,1],[-1,-2],[-1,2],[1,-2],[1,2],[2,-1],[2,1]];
        for (const [dr, dc] of jumps) addMove(r + dr, c + dc);
      } else if (type === 'king') {
        for (let dr = -1; dr <= 1; dr++) {
          for (let dc = -1; dc <= 1; dc++) {
            if (dr !== 0 || dc !== 0) addMove(r + dr, c + dc);
          }
        }
      } else {
        const dirs = [];
        if (type === 'rook' || type === 'queen') dirs.push([-1,0],[1,0],[0,-1],[0,1]);
        if (type === 'bishop' || type === 'queen') dirs.push([-1,-1],[-1,1],[1,-1],[1,1]);
        for (const [dr, dc] of dirs) {
          for (let step = 1; step < 8; step++) {
            if (!addMove(r + dr * step, c + dc * step)) break;
          }
        }
      }
      return moves;
    }

    function isKingInCheck(color, board = boardState) {
      let kingR = -1;
      let kingC = -1;
      for (let r = 0; r < 8; r++) {
        for (let c = 0; c < 8; c++) {
          const p = board[r][c];
          if (p && p.color === color && p.type === 'king') {
            kingR = r;
            kingC = c;
            break;
          }
        }
      }
      if (kingR === -1) return true;
      const oppColor = color === 'w' ? 'b' : 'w';
      for (let r = 0; r < 8; r++) {
        for (let c = 0; c < 8; c++) {
          const p = board[r][c];
          if (p && p.color === oppColor) {
            const oppMoves = getPseudoMovesForPiece(r, c, board);
            if (oppMoves.some((m) => m.r === kingR && m.c === kingC)) {
              return true;
            }
          }
        }
      }
      return false;
    }

    function getLegalMovesForPiece(r, c) {
      const piece = boardState[r][c];
      if (!piece) return [];
      const pseudo = getPseudoMovesForPiece(r, c, boardState);
      const legal = [];
      for (const m of pseudo) {
        const savedTarget = boardState[m.r][m.c];
        boardState[m.r][m.c] = piece;
        boardState[r][c] = null;
        const inCheck = isKingInCheck(piece.color, boardState);
        boardState[r][c] = piece;
        boardState[m.r][m.c] = savedTarget;
        if (!inCheck) legal.push(m);
      }

      // Castling (Kingside O-O to c=6, Queenside O-O-O to c=2)
      const homeRow = piece.color === 'w' ? 7 : 0;
      if (
        piece.type === 'king' &&
        !piece.hasMoved &&
        r === homeRow &&
        c === 4 &&
        !isKingInCheck(piece.color, boardState)
      ) {
        // Kingside (O-O: King e->g [4->6], Rook h->f [7->5])
        const kRook = boardState[homeRow][7];
        if (
          kRook &&
          kRook.type === 'rook' &&
          kRook.color === piece.color &&
          !kRook.hasMoved &&
          !boardState[homeRow][5] &&
          !boardState[homeRow][6]
        ) {
          boardState[homeRow][5] = piece;
          boardState[homeRow][4] = null;
          const checkF = isKingInCheck(piece.color, boardState);
          boardState[homeRow][6] = piece;
          boardState[homeRow][5] = null;
          const checkG = isKingInCheck(piece.color, boardState);
          boardState[homeRow][4] = piece;
          boardState[homeRow][6] = null;
          if (!checkF && !checkG) {
            legal.push({ r: homeRow, c: 6, capture: false, castle: 'k', rookFromC: 7, rookToC: 5 });
          }
        }
        // Queenside (O-O-O: King e->c [4->2], Rook a->d [0->3])
        const qRook = boardState[homeRow][0];
        if (
          qRook &&
          qRook.type === 'rook' &&
          qRook.color === piece.color &&
          !qRook.hasMoved &&
          !boardState[homeRow][1] &&
          !boardState[homeRow][2] &&
          !boardState[homeRow][3]
        ) {
          boardState[homeRow][3] = piece;
          boardState[homeRow][4] = null;
          const checkD = isKingInCheck(piece.color, boardState);
          boardState[homeRow][2] = piece;
          boardState[homeRow][3] = null;
          const checkC = isKingInCheck(piece.color, boardState);
          boardState[homeRow][4] = piece;
          boardState[homeRow][2] = null;
          if (!checkD && !checkC) {
            legal.push({ r: homeRow, c: 2, capture: false, castle: 'q', rookFromC: 0, rookToC: 3 });
          }
        }
      }

      return legal;
    }

    function getAllLegalMoves(color) {
      const all = [];
      for (let r = 0; r < 8; r++) {
        for (let c = 0; c < 8; c++) {
          const p = boardState[r][c];
          if (p && p.color === color) {
            const moves = getLegalMovesForPiece(r, c);
            for (const m of moves) {
              all.push({ fromR: r, fromC: c, toR: m.r, toC: m.c, capture: m.capture });
            }
          }
        }
      }
      return all;
    }

    // =========================================================================
    // Square Highlights
    // =========================================================================
    function clearSquareHighlights() {
      while (squareHighlightsGroup.children.length > 0) {
        squareHighlightsGroup.remove(squareHighlightsGroup.children[0]);
      }
    }

    function showSquareHighlights(r, c, moves) {
      clearSquareHighlights();
      const selGeo = new THREE.RingGeometry(0.115, 0.155, 32);
      selGeo.rotateX(-Math.PI / 2);
      const selMat = new THREE.MeshBasicMaterial({ color: 0x7ce8ff, side: THREE.DoubleSide });
      const selMesh = new THREE.Mesh(selGeo, selMat);
      const selPos = boardToWorld(r, c);
      selMesh.position.set(selPos.x, BOARD_SURFACE_Y + 0.01, selPos.z);
      squareHighlightsGroup.add(selMesh);

      for (const m of moves) {
        const pos = boardToWorld(m.r, m.c);
        if (m.capture) {
          const capGeo = new THREE.RingGeometry(0.12, 0.16, 32);
          capGeo.rotateX(-Math.PI / 2);
          const capMat = new THREE.MeshBasicMaterial({ color: 0xff5277, side: THREE.DoubleSide });
          const capMesh = new THREE.Mesh(capGeo, capMat);
          capMesh.position.set(pos.x, BOARD_SURFACE_Y + 0.012, pos.z);
          squareHighlightsGroup.add(capMesh);
        } else {
          const dotGeo = new THREE.CircleGeometry(0.06, 24);
          dotGeo.rotateX(-Math.PI / 2);
          const dotMat = new THREE.MeshBasicMaterial({
            color: 0x4dd0e1,
            transparent: true,
            opacity: 0.85,
            side: THREE.DoubleSide
          });
          const dotMesh = new THREE.Mesh(dotGeo, dotMat);
          dotMesh.position.set(pos.x, BOARD_SURFACE_Y + 0.01, pos.z);
          squareHighlightsGroup.add(dotMesh);
        }
      }
    }

    // =========================================================================
    // Stone Shatter Debris Physics (Shared VBO to avoid mid-attack GPU buffer allocation)
    // =========================================================================
    const sharedShardGeo = new THREE.DodecahedronGeometry(1, 0);

    function spawnStoneShatter(worldPos, color) {
      if (!effectsEnabled) return;
      const mat = color === 'w' ? whitePieceMat : blackPieceMat;
      for (let i = 0; i < 32; i++) {
        const sz = 0.024 + Math.random() * 0.048;
        const frag = new THREE.Mesh(sharedShardGeo, mat);
        frag.scale.setScalar(sz);
        frag.position.set(
          worldPos.x + (Math.random() - 0.5) * 0.16,
          worldPos.y + 0.10 + Math.random() * 0.28,
          worldPos.z + (Math.random() - 0.5) * 0.16
        );
        frag.castShadow = true;
        scene.add(frag);
        shatterDebris.push({
          mesh: frag,
          baseScale: sz,
          vel: new THREE.Vector3(
            (Math.random() - 0.5) * 2.2,
            1.2 + Math.random() * 2.0,
            (Math.random() - 0.5) * 2.2
          ),
          rotVel: new THREE.Vector3(
            Math.random() * 9,
            Math.random() * 9,
            Math.random() * 9
          ),
          life: 2.2
        });
      }
      impactFlashLight.position.set(worldPos.x, worldPos.y + 0.4, worldPos.z);
      impactFlashLight.intensity = 7.5;
    }

    // =========================================================================
    // Concrete 3D Piece Dimensions & Anti-Clipping Collision Constants
    // =========================================================================
    const PIECE_HEIGHTS = {
      pawn: 0.36,
      rook: 0.46,
      knight: 0.50,
      bishop: 0.51,
      queen: 0.55,
      king: 0.59
    };
    const MIN_PIECE_SEP = 0.318; // Stone pedestal diameter is ~0.29m; 0.318m enforces a solid concrete gap
    const MELEE_STANDOFF = 0.36; // Optimal melee standoff (1.06 squares) so sword blades visibly bridge the gap and cleave into defender before burst

    // =========================================================================
    // Smooth Attack Camera & Move Execution Choreography
    // =========================================================================
    function executeChessMove(fromR, fromC, toR, toC, options = {}) {
      if (reviewingHistoryIndex !== null) return false;
      const piece = boardState[fromR]?.[fromC];
      if (!piece || isAnimatingMove || gameOver) return false;
      if (piece.color !== currentTurn) return false;

      const targetOnDest = boardState[toR]?.[toC];
      // Strictly forbid friendly fire (a piece can never move onto or attack a piece of the same color)
      if (targetOnDest && targetOnDest.color === piece.color) {
        return false;
      }

      if (!options.fromRemote) {
        const legalForPiece = getLegalMovesForPiece(fromR, fromC);
        if (!legalForPiece.some((m) => m.r === toR && m.c === toC)) {
          return false;
        }
      }

      if (preMoveHighlightTask) {
        preMoveHighlightTask = null;
      }

      const promotionChoice = options.promotion || 'queen';
      const baseSan = formatMoveToSAN(
        piece,
        fromR,
        fromC,
        toR,
        toC,
        Boolean(targetOnDest),
        promotionChoice
      );

      // Save board state snapshot (including pre-move scriptCursor & scriptDeviated) so Left Arrow / [ can step backward & re-record
      const historyEntry = {
        snapshot: captureBoardSnapshot(),
        postSnapshot: null,
        move: {
          color: piece.color,
          pieceType: piece.type,
          fromR,
          fromC,
          toR,
          toC,
          fromSq: squareCoordsToAlgebraic(fromR, fromC),
          toSq: squareCoordsToAlgebraic(toR, toC),
          capture: Boolean(targetOnDest),
          promotion: promotionChoice,
          san: baseSan
        }
      };
      moveHistory.push(historyEntry);
      focusedHistoryIndex = moveHistory.length - 1;
      notifyMoveHistoryUI();

      // Advance scriptCursor if executing a scripted move or a manual move matching the script;
      // otherwise mark scriptDeviated = true and exit scriptedGameActive so the user takes over cleanly
      if (options.fromScript) {
        scriptCursor = Math.min(scriptMoves.length, scriptCursor + 1);
      } else if (!scriptDeviated && scriptCursor < scriptMoves.length) {
        const expected = scriptMoves[scriptCursor];
        if (
          expected &&
          expected.fromR === fromR &&
          expected.fromC === fromC &&
          expected.toR === toR &&
          expected.toC === toC
        ) {
          scriptCursor = Math.min(scriptMoves.length, scriptCursor + 1);
        } else {
          scriptDeviated = true;
          scriptedGameActive = false;
        }
      } else if (scriptMoves.length > 0) {
        scriptDeviated = true;
        scriptedGameActive = false;
      }
      if (typeof updateScriptBarUI === 'function') updateScriptBarUI();

      const captured = targetOnDest;
      const isCapture = Boolean(captured);
      const useCinematicCapture = isCapture && effectsEnabled;
      isAnimatingMove = true;
      activeCamTransition = null;
      clearSquareHighlights();
      selectedSquare = null;
      validMoves = [];

      // Broadcast to multiplayer room (cloud API + static BroadcastChannel/localStorage fallback)
      if (gameMode === 'multi' && roomCode && !options.fromRemote) {
        sendMultiplayerMove({
          playerToken,
          color: piece.color,
          from: { r: fromR, c: fromC },
          to: { r: toR, c: toC },
          promotion: 'queen'
        });
      }

      const startPos = boardToWorld(fromR, fromC);
      const endPos = boardToWorld(toR, toC);
      const dx = endPos.x - startPos.x;
      const dz = endPos.z - startPos.z;
      const dist = Math.hypot(dx, dz) || 1;
      const dirX = dx / dist;
      const dirZ = dz / dist;
      const moveHeading = Math.atan2(dx, dz);
      piece.mesh.rotation.y = moveHeading;
      playPieceClip(piece, 'Move', true, 0.10);

      // Detect Castling (King moves 2 files horizontally: e1->g1/c1 or e8->g8/c8) and animate the Rook simultaneously
      const isCastling = piece.type === 'king' && fromR === toR && Math.abs(toC - fromC) === 2;
      const castleRookFromC = isCastling ? (toC > fromC ? 7 : 0) : -1;
      const castleRookToC = isCastling ? (toC > fromC ? 5 : 3) : -1;
      const castleRook = isCastling ? boardState[fromR][castleRookFromC] : null;
      const castleRookStartPos = castleRook ? boardToWorld(fromR, castleRookFromC) : null;
      const castleRookEndPos = castleRook ? boardToWorld(fromR, castleRookToC) : null;
      if (castleRook && castleRook.mesh) {
        const rDx = castleRookEndPos.x - castleRookStartPos.x;
        const rDz = castleRookEndPos.z - castleRookStartPos.z;
        castleRook.mesh.rotation.y = Math.atan2(rDx, rDz);
        playPieceClip(castleRook, 'Move', true, 0.10);
      }

      // Defending enemy statue turns to face the incoming attacker shield-to-shield
      if (useCinematicCapture && captured && captured.mesh) {
        captured.mesh.rotation.y = Math.atan2(-dx, -dz);
      }

      // Full Concrete Standoff Distance for Melee Strike (0.36m for multi-square captures, scaled to 0.76*dist for 1-square captures so attacker always steps forward)
      const stopOffset = useCinematicCapture ? Math.min(MELEE_STANDOFF, dist * 0.76) : 0;
      const strikePos = new THREE.Vector3(
        endPos.x - dirX * stopOffset,
        BOARD_SURFACE_Y,
        endPos.z - dirZ * stopOffset
      );

      // Collect all bystander pieces (both friendly and enemy) on the board for concrete collision avoidance
      const bystanders = [];
      for (let r = 0; r < 8; r++) {
        for (let c = 0; c < 8; c++) {
          const other = boardState[r][c];
          if (other && other !== piece && other !== captured && other.mesh) {
            bystanders.push({
              piece: other,
              homePos: boardToWorld(r, c),
              height: PIECE_HEIGHTS[other.type] || 0.45
            });
          }
        }
      }

      // Pre-analyze Knight path vs bystanders so Knights cleanly skirt single blockers or vault high over walls
      const segDx = (useCinematicCapture ? strikePos.x : endPos.x) - startPos.x;
      const segDz = (useCinematicCapture ? strikePos.z : endPos.z) - startPos.z;
      const segLen = Math.hypot(segDx, segDz) || 0.001;
      const segUx = segDx / segLen;
      const segUz = segDz / segLen;
      const segPerpX = -segUz;
      const segPerpZ = segUx;

      let knightLateralSign = 0;
      let knightVaultPeak = 0;
      if (piece.type === 'knight') {
        let blockedPosSide = false;
        let blockedNegSide = false;
        let maxBlockerHeight = 0;
        for (const b of bystanders) {
          const relX = b.homePos.x - startPos.x;
          const relZ = b.homePos.z - startPos.z;
          const proj = relX * segUx + relZ * segUz;
          if (proj > 0.04 && proj < segLen - 0.04) {
            const signedPerp = relX * segPerpX + relZ * segPerpZ;
            if (Math.abs(signedPerp) < MIN_PIECE_SEP) {
              if (signedPerp >= 0) blockedPosSide = true;
              if (signedPerp <= 0) blockedNegSide = true;
              if (b.height > maxBlockerHeight) maxBlockerHeight = b.height;
            }
          }
        }
        if (blockedPosSide && !blockedNegSide) {
          knightLateralSign = -1; // Skirt cleanly around the open -perp channel
        } else if (blockedNegSide && !blockedPosSide) {
          knightLateralSign = 1;  // Skirt cleanly around the open +perp channel
        } else if (blockedPosSide && blockedNegSide) {
          // Solid wall of pieces across both L-channels: vault high above the tallest blocker's crown/helmet
          knightVaultPeak = maxBlockerHeight + 0.09;
        }
      }

      function resetBystandersToHome() {
        for (const b of bystanders) {
          b.piece.mesh.position.copy(b.homePos);
        }
      }

      // Concrete 3D Trajectory Solver: enforces zero mesh intersection against all friendly & enemy bystanders
      const isDiagonalSlide =
        Math.abs(toR - fromR) === Math.abs(toC - fromC) &&
        Math.abs(toR - fromR) >= 1 &&
        piece.type !== 'knight';

      function applyConcreteTrajectory(u, fromVec, toVec) {
        const ease = isCapture ? (0.28 * u + 0.72 * easeInOutCubic(u)) : easeInOutCubic(u);
        let bx = fromVec.x + (toVec.x - fromVec.x) * ease;
        let bz = fromVec.z + (toVec.z - fromVec.z) * ease;
        let by = BOARD_SURFACE_Y;

        const archSin = Math.sin(u * Math.PI);

        if (piece.type === 'knight') {
          if (knightLateralSign !== 0) {
            // Curve horizontally through the open L-corridor
            bx += segPerpX * knightLateralSign * 0.165 * archSin;
            bz += segPerpZ * knightLateralSign * 0.165 * archSin;
            by = BOARD_SURFACE_Y + archSin * 0.06;
          } else if (knightVaultPeak > 0) {
            // Broad, high stone-steed vault that clears the full height of blocking pieces
            by = BOARD_SURFACE_Y + Math.pow(archSin, 0.65) * knightVaultPeak;
          } else {
            by = BOARD_SURFACE_Y + archSin * 0.06;
          }
        }

        // Check every bystander (friendly or enemy) for concrete 3D non-penetration
        const effectiveMinSep = isDiagonalSlide ? 0.262 : MIN_PIECE_SEP;
        for (const b of bystanders) {
          const hx = b.homePos.x;
          const hz = b.homePos.z;
          const dHomeX = bx - hx;
          const dHomeZ = bz - hz;
          const dHome = Math.hypot(dHomeX, dHomeZ);

          // If the moving piece is already vertically above this bystander's top + 2.5cm margin, no horizontal push needed
          if (by >= BOARD_SURFACE_Y + b.height + 0.025) {
            b.piece.mesh.position.copy(b.homePos);
            continue;
          }

          // When squeezing diagonally between adjacent pieces, bystanders subtly yield outward within their square
          if (dHome < 0.36 && dHome > 0.001 && knightVaultPeak === 0) {
            const yieldProx = Math.max(0, (0.36 - dHome) / 0.36) * archSin;
            const yieldDist = Math.min(0.068, yieldProx * 0.082);
            b.piece.mesh.position.set(
              hx - (dHomeX / dHome) * yieldDist,
              BOARD_SURFACE_Y,
              hz - (dHomeZ / dHome) * yieldDist
            );
          } else {
            b.piece.mesh.position.copy(b.homePos);
          }

          // Hard concrete cylinder separation against bystander's instantaneous position
          const curBx = b.piece.mesh.position.x;
          const curBz = b.piece.mesh.position.z;
          const sepX = bx - curBx;
          const sepZ = bz - curBz;
          const sepDist = Math.hypot(sepX, sepZ);

          if (sepDist < effectiveMinSep) {
            if (piece.type === 'knight' && knightVaultPeak > 0) {
              // Ensure Knight pedestal bottom clears the blocker's crown/helmet
              by = Math.max(by, BOARD_SURFACE_Y + b.height + 0.03);
            } else if (sepDist > 0.0001) {
              const push = effectiveMinSep - sepDist;
              bx += (sepX / sepDist) * push;
              bz += (sepZ / sepDist) * push;
            } else {
              bx += segPerpX * effectiveMinSep;
              bz += segPerpZ * effectiveMinSep;
            }
          }
        }

        piece.mesh.position.set(bx, by, bz);
      }

      // Save Player Camera State for Smooth Eased Entry & Return
      const savedCamPos = camera.position.clone();
      const savedTarget = orbitControls.target.clone();

      // Calculate Optimal Unobstructed 3/4 Duel Camera Angle
      const midPoint = new THREE.Vector3(
        (strikePos.x + endPos.x) * 0.5,
        BOARD_SURFACE_Y + 0.32,
        (strikePos.z + endPos.z) * 0.5
      );

      // Score both perpendicular sides for foreground bystander occlusion across both mid and close camera poses
      const perpA = new THREE.Vector3(-dirZ, 0, dirX);
      const perpB = new THREE.Vector3(dirZ, 0, -dirX);
      const camFromMid = new THREE.Vector3().subVectors(savedCamPos, midPoint);
      const prefPerp = camFromMid.dot(perpA) >= 0 ? perpA : perpB;
      const altPerp = prefPerp === perpA ? perpB : perpA;

      function scoreDuelPerpOcclusion(perpVec) {
        let penalty = 0;
        const probes = [
          { perpMul: 1.24, dirMul: -0.34 },
          { perpMul: 0.92, dirMul: 0.14 }
        ];
        for (const pr of probes) {
          const camX = midPoint.x + perpVec.x * pr.perpMul + dirX * pr.dirMul;
          const camZ = midPoint.z + perpVec.z * pr.perpMul + dirZ * pr.dirMul;
          const rayX = midPoint.x - camX;
          const rayZ = midPoint.z - camZ;
          const rayLenSq = Math.max(0.0001, rayX * rayX + rayZ * rayZ);
          for (const b of bystanders) {
            const bPos = b.piece && b.piece.mesh ? b.piece.mesh.position : b.homePos;
            if (!bPos) continue;
            const px = bPos.x - camX;
            const pz = bPos.z - camZ;
            const t = (px * rayX + pz * rayZ) / rayLenSq;
            if (t > 0.10 && t < 0.98) {
              const cx = camX + rayX * t;
              const cz = camZ + rayZ * t;
              const distB = Math.hypot(bPos.x - cx, bPos.z - cz);
              if (distB < 0.44) {
                penalty += (0.44 - distB) * 12.0;
              }
            }
          }
        }
        return penalty;
      }

      const chosenPerp =
        scoreDuelPerpOcclusion(prefPerp) > scoreDuelPerpOcclusion(altPerp) + 0.25 ? altPerp : prefPerp;

      // Continuous Quadratic Bezier 3/4 orbit-and-dolly arc (savedCamPos -> duelCamMid -> duelCamClose)
      // so the attack camera glides in a single unbroken C-infinity sweep across approach + strike without ever stalling at tApproach
      const duelCamMid = new THREE.Vector3(
        midPoint.x + chosenPerp.x * 1.34 - dirX * 0.44,
        BOARD_SURFACE_Y + 0.96,
        midPoint.z + chosenPerp.z * 1.34 - dirZ * 0.44
      );
      const duelCamClose = new THREE.Vector3(
        midPoint.x + chosenPerp.x * 0.92 + dirX * 0.18,
        BOARD_SURFACE_Y + 0.74,
        midPoint.z + chosenPerp.z * 0.92 + dirZ * 0.18
      );
      const duelTargetStart = new THREE.Vector3(
        strikePos.x + dirX * 0.10,
        BOARD_SURFACE_Y + 0.34,
        strikePos.z + dirZ * 0.10
      );
      const duelTargetEnd = new THREE.Vector3(
        endPos.x - dirX * 0.05,
        BOARD_SURFACE_Y + 0.30,
        endPos.z - dirZ * 0.05
      );

      function evalQuadraticBezier(outVec, p0, p1, p2, t) {
        const inv = 1 - t;
        const c0 = inv * inv;
        const c1 = 2 * inv * t;
        const c2 = t * t;
        outVec.set(
          c0 * p0.x + c1 * p1.x + c2 * p2.x,
          c0 * p0.y + c1 * p1.y + c2 * p2.y,
          c0 * p0.z + c1 * p1.z + c2 * p2.z
        );
      }

      if (useCinematicCapture) {
        activeDuelSavedCam = {
          pos: savedCamPos.clone(),
          target: savedTarget.clone()
        };
        orbitControls.enabled = false;
        cameraTelemetry.lastAttackSamples = [];
        cameraTelemetry.attackCount += 1;
        cameraTelemetry.maxStepDelta = 0;
        cameraTelemetry.minCombatSeparation = Infinity;
      } else {
        cameraTelemetry.lastSpaceMoveSamples = [];
      }

      // Distance-scaled piece movement duration (slowed by ~12-18% + scaled per square so 4-5 space Bishop/Rook/Queen glides feel weighty and unhurried):
      // - 1 square move: 0.64s
      // - 4-5 square move: 1.10s - 1.29s
      const squaresMoved = Math.max(1, Math.hypot(toR - fromR, toC - fromC));
      const stdMoveDuration = Number((0.64 + Math.max(0, squaresMoved - 1) * 0.14).toFixed(3));
      const atkProfile = ATTACK_SYNC_PROFILES[piece.type] || ATTACK_SYNC_PROFILES.queen;
      const SWING_START_CLIP_TIME = atkProfile.swingStartClip;
      const CONTACT_CLIP_TIME = atkProfile.contactClip; // Weapon physically strikes defender, triggering flash & flinch
      const BLOW_CLIP_TIME = atkProfile.blowClip;       // After visible weapon impact, defender explodes into stone shards
      const tApproach = useCinematicCapture
        ? Number((0.66 + Math.max(0, squaresMoved - 1) * 0.125).toFixed(3))
        : stdMoveDuration;
      const tContact = useCinematicCapture ? (tApproach + CONTACT_CLIP_TIME / atkProfile.timeScale) : stdMoveDuration;
      const tImpact = useCinematicCapture ? (tApproach + BLOW_CLIP_TIME / atkProfile.timeScale) : stdMoveDuration;
      const tStrikeDone = useCinematicCapture ? (tImpact + 0.48) : stdMoveDuration;
      // Slower, distance-aware post-attack camera return (~1.30s - 1.60s instead of 0.64s)
      const camReturnDist = savedCamPos.distanceTo(duelCamClose);
      const returnDuration = useCinematicCapture ? Number((1.18 + Math.min(0.42, camReturnDist * 0.10)).toFixed(3)) : 0;
      const totalDuration = useCinematicCapture ? (tStrikeDone + returnDuration) : stdMoveDuration;

      if (!useCinematicCapture) {
        cameraTelemetry.lastSpaceMoveDuration = stdMoveDuration;
        cameraTelemetry.lastSquaresMoved = Number(squaresMoved.toFixed(3));
      } else {
        cameraTelemetry.lastCaptureTiming = {
          pieceType: piece.type,
          squaresMoved: Number(squaresMoved.toFixed(3)),
          tApproach: Number(tApproach.toFixed(3)),
          tContact: Number(tContact.toFixed(3)),
          tImpact: Number(tImpact.toFixed(3)),
          tStrikeDone: Number(tStrikeDone.toFixed(3)),
          returnDuration: Number(returnDuration.toFixed(3)),
          totalDuration: Number(totalDuration.toFixed(3))
        };
      }

      let elapsed = 0;
      let attackAnimStarted = false;
      let defenderFlinchTriggered = false;
      let shatterTriggered = false;
      let impactActualTime = tImpact;
      const postShatterPiecePos = strikePos.clone();
      const postStrikePiecePos = strikePos.clone();
      let prevCamPos = camera.position.clone();
      let prevPiecePos = piece.mesh.position.clone();

      function finishMove() {
        resetBystandersToHome();
        boardState[fromR][fromC] = null;
        boardState[toR][toC] = piece;
        piece.r = toR;
        piece.c = toC;
        piece.hasMoved = true;

        if (isCastling && castleRook) {
          boardState[fromR][castleRookFromC] = null;
          boardState[fromR][castleRookToC] = castleRook;
          castleRook.r = fromR;
          castleRook.c = castleRookToC;
          castleRook.hasMoved = true;
          if (castleRook.mesh) {
            castleRook.mesh.position.copy(castleRookEndPos);
            castleRook.mesh.rotation.y = castleRook.color === 'w' ? Math.PI : 0;
          }
          playPieceClip(castleRook, 'Idle', true, 0.18);
        }

        // Pawn Promotion to Queen
        if (piece.type === 'pawn' && (toR === 0 || toR === 7)) {
          scene.remove(piece.mesh);
          const promoted = instantiatePiece('queen', piece.color, toR, toC);
          promoted.hasMoved = true;
          boardState[toR][toC] = promoted;
        } else {
          piece.mesh.position.copy(endPos);
          piece.mesh.rotation.y = piece.color === 'w' ? Math.PI : 0;
          playPieceClip(piece, 'Idle', true, 0.18);
        }

        if (isCapture) {
          if (captured && captured.mesh && captured.mesh.parent) {
            scene.remove(captured.mesh);
          }
          if (piece.color === 'w') capturedByWhite += 1;
          else capturedByBlack += 1;
          if (useCinematicCapture) {
            activeDuelSavedCam = null;
            camera.position.copy(savedCamPos);
            orbitControls.target.copy(savedTarget);
            orbitControls.enabled = true;
            orbitControls.update();
          }
        }

        currentTurn = currentTurn === 'w' ? 'b' : 'w';
        isAnimatingMove = false;

        const nextInCheck = isKingInCheck(currentTurn, boardState);
        const nextLegalMoves = getAllLegalMoves(currentTurn);
        if (nextLegalMoves.length === 0) {
          if (nextInCheck) {
            historyEntry.move.san = `${baseSan}#`;
          }
          gameOver = true;
        } else if (nextInCheck) {
          historyEntry.move.san = `${baseSan}+`;
        }
        historyEntry.postSnapshot = captureBoardSnapshot();
        focusedHistoryIndex = moveHistory.length - 1;

        updateTurnUI();
        notifyMoveHistoryUI();
        maybeScheduleAIMove();
      }

      function stepMove(dt) {
        elapsed += dt;

        if (!useCinematicCapture) {
          const u = Math.min(1, elapsed / totalDuration);
          applyConcreteTrajectory(u, startPos, endPos);
          if (isCapture && !shatterTriggered && u >= 0.85 && captured && captured.mesh) {
            shatterTriggered = true;
            scene.remove(captured.mesh);
          }
          if (isCastling && castleRook && castleRook.mesh) {
            const rEase = easeInOutCubic(u);
            castleRook.mesh.position.set(
              castleRookStartPos.x + (castleRookEndPos.x - castleRookStartPos.x) * rEase,
              BOARD_SURFACE_Y + Math.sin(u * Math.PI) * 0.05,
              castleRookStartPos.z + (castleRookEndPos.z - castleRookStartPos.z) * rEase
            );
          }
          const pDelta = piece.mesh.position.distanceTo(prevPiecePos);
          prevPiecePos.copy(piece.mesh.position);
          cameraTelemetry.lastSpaceMoveSamples.push({
            t: Number(elapsed.toFixed(3)),
            u: Number(u.toFixed(3)),
            piecePos: [
              Number(piece.mesh.position.x.toFixed(3)),
              Number(piece.mesh.position.y.toFixed(3)),
              Number(piece.mesh.position.z.toFixed(3))
            ],
            pieceStep: Number(pDelta.toFixed(4))
          });
          if (u >= 1) {
            finishMove();
            return true;
          }
          return false;
        }

        // Capture Sequence with Continuous C-infinity Quadratic Bezier Camera & Zero-Freeze Piece Choreography
        let phaseName = 'approach';
        if (elapsed <= tStrikeDone) {
          // Single unbroken C-infinity camera arc across both approach and strike (never stops at tApproach!)
          const uActive = Math.min(1, elapsed / tStrikeDone);
          const sActive = 0.38 * uActive + 0.62 * easeInOutCubic(uActive);
          evalQuadraticBezier(camera.position, savedCamPos, duelCamMid, duelCamClose, sActive);
          evalQuadraticBezier(orbitControls.target, savedTarget, duelTargetStart, duelTargetEnd, sActive);

          if (elapsed <= tApproach) {
            // Phase 1: Smooth Glide-In to Concrete Standoff Position
            phaseName = 'approach';
            const u = Math.min(1, elapsed / tApproach);
            applyConcreteTrajectory(u, startPos, strikePos);
          } else {
            // Phase 2: Rigged Attack (Continuous Stalk -> Physical Weapon Impact -> Shatter Burst -> Follow-Through Advance)
            phaseName = 'strike';
            if (!attackAnimStarted) {
              attackAnimStarted = true;
              playPieceClip(piece, 'Attack', false, 0.08);
            }

            // Keep any bystanders immediately adjacent to strikePos yielded slightly outward during the weapon swing
            for (const b of bystanders) {
              const dxB = strikePos.x - b.homePos.x;
              const dzB = strikePos.z - b.homePos.z;
              const dB = Math.hypot(dxB, dzB);
              if (dB < 0.42 && dB > 0.001) {
                const yieldDist = ((0.42 - dB) / 0.42) * 0.068;
                b.piece.mesh.position.set(
                  b.homePos.x - (dxB / dB) * yieldDist,
                  BOARD_SURFACE_Y,
                  b.homePos.z - (dzB / dB) * yieldDist
                );
              } else {
                b.piece.mesh.position.copy(b.homePos);
              }
            }

            const atkClipTime = (elapsed - tApproach) * atkProfile.timeScale;

            // Keep attacker continuously moving forward during wind-up stalk, downward strike, and post-shatter follow-through
            if (!shatterTriggered && captured && captured.mesh) {
              const stalkLead = 0.028;
              let lungeOffset = 0;
              if (atkClipTime < SWING_START_CLIP_TIME) {
                const windupProgress = Math.min(1, atkClipTime / Math.max(0.05, SWING_START_CLIP_TIME));
                lungeOffset = windupProgress * stalkLead;
              } else {
                const slashPhase = Math.min(
                  1,
                  (atkClipTime - SWING_START_CLIP_TIME) / Math.max(0.05, BLOW_CLIP_TIME - SWING_START_CLIP_TIME)
                );
                lungeOffset =
                  stalkLead + Math.sin(slashPhase * Math.PI * 0.85) * Math.max(0.018, atkProfile.maxLunge - stalkLead);
              }
              piece.mesh.position.set(
                strikePos.x + dirX * lungeOffset,
                BOARD_SURFACE_Y,
                strikePos.z + dirZ * lungeOffset
              );
              if (atkClipTime < CONTACT_CLIP_TIME) {
                captured.mesh.position.copy(endPos);
              } else {
                // Weapon makes physical impact on defender before defender bursts
                const shoveProgress = Math.min(
                  1,
                  (atkClipTime - CONTACT_CLIP_TIME) / Math.max(0.04, BLOW_CLIP_TIME - CONTACT_CLIP_TIME)
                );
                const shoveDist = shoveProgress * 0.045;
                captured.mesh.position.set(
                  endPos.x + dirX * shoveDist,
                  BOARD_SURFACE_Y,
                  endPos.z + dirZ * shoveDist
                );
              }

              const curSep = piece.mesh.position.distanceTo(captured.mesh.position);
              if (curSep < (cameraTelemetry.minCombatSeparation ?? Infinity)) {
                cameraTelemetry.minCombatSeparation = Number(curSep.toFixed(3));
              }
            }

            // Contact: weapon physically strikes defender
            if (
              !defenderFlinchTriggered &&
              (atkClipTime >= CONTACT_CLIP_TIME || elapsed >= tContact + 0.06)
            ) {
              defenderFlinchTriggered = true;
              if (captured) {
                playPieceClip(captured, 'Shatter', false, 0.04);
                impactFlashLight.position.set(
                  endPos.x - dirX * 0.08,
                  BOARD_SURFACE_Y + 0.28,
                  endPos.z - dirZ * 0.08
                );
                impactFlashLight.intensity = 4.5;
              }
            }

            // Blow Burst: after visible weapon impact & follow-through, defender explodes into stone shards!
            if (!shatterTriggered && (atkClipTime >= BLOW_CLIP_TIME || elapsed >= tImpact + 0.06)) {
              shatterTriggered = true;
              impactActualTime = elapsed;
              postShatterPiecePos.copy(piece.mesh.position);
              if (captured && captured.mesh) {
                const shatterOrigin = captured.mesh.position.clone();
                scene.remove(captured.mesh);
                spawnStoneShatter(shatterOrigin, captured.color);
              }
            }

            // Immediately after shattering defender, attacker smoothly begins advancing toward endPos (no post-impact freeze!)
            if (shatterTriggered) {
              const postStrikeSpan = Math.max(0.08, tStrikeDone - impactActualTime);
              const uFollow = Math.min(1, Math.max(0, (elapsed - impactActualTime) / postStrikeSpan));
              piece.mesh.position.lerpVectors(postShatterPiecePos, endPos, uFollow * 0.38);
              postStrikePiecePos.copy(piece.mesh.position);
            }

            // Subtle damped perpendicular impact vibration right when the blow shatters the defender
            if (shatterTriggered && elapsed >= impactActualTime && elapsed <= impactActualTime + 0.26) {
              const shakeProgress = (elapsed - impactActualTime) / 0.26;
              const decay = (1 - shakeProgress) * (1 - shakeProgress);
              const amp = 0.024 * decay;
              camera.position.y += Math.sin(shakeProgress * Math.PI * 8) * amp;
            }
          }
        } else {
          // Phase 3: Complete Advance onto Captured Square & Smooth Unhurried Camera Ease-Back
          phaseName = 'return';
          const uReturn = Math.min(1, (elapsed - tStrikeDone) / Math.max(0.1, totalDuration - tStrikeDone));
          const easeRet = easeInOutCubic(uReturn);
          const pieceAdvanceBlend = 0.35 * uReturn + 0.65 * easeRet;

          piece.mesh.position.lerpVectors(postStrikePiecePos, endPos, pieceAdvanceBlend);
          camera.position.lerpVectors(duelCamClose, savedCamPos, easeRet);
          orbitControls.target.lerpVectors(duelTargetEnd, savedTarget, easeRet);
        }

        camera.lookAt(orbitControls.target);

        const stepDelta = camera.position.distanceTo(prevCamPos);
        const pieceStepDelta = piece.mesh.position.distanceTo(prevPiecePos);
        if (stepDelta > cameraTelemetry.maxStepDelta) {
          cameraTelemetry.maxStepDelta = stepDelta;
        }
        prevCamPos.copy(camera.position);
        prevPiecePos.copy(piece.mesh.position);

        cameraTelemetry.lastAttackSamples.push({
          t: Number(elapsed.toFixed(3)),
          phase: phaseName,
          camStep: Number(stepDelta.toFixed(4)),
          pieceStep: Number(pieceStepDelta.toFixed(4)),
          pos: [
            Number(camera.position.x.toFixed(3)),
            Number(camera.position.y.toFixed(3)),
            Number(camera.position.z.toFixed(3))
          ],
          target: [
            Number(orbitControls.target.x.toFixed(3)),
            Number(orbitControls.target.y.toFixed(3)),
            Number(orbitControls.target.z.toFixed(3))
          ],
          piecePos: [
            Number(piece.mesh.position.x.toFixed(3)),
            Number(piece.mesh.position.y.toFixed(3)),
            Number(piece.mesh.position.z.toFixed(3))
          ]
        });

        if (elapsed >= totalDuration) {
          finishMove();
          return true;
        }
        return false;
      }

      activeMoveTweens.push(stepMove);
      return true;
    }

    const activeMoveTweens = [];

    // =========================================================================
    // Single-Player Tactical AI — 7 Difficulty Tiers & Tactical Profiles
    // =========================================================================
    const AI_DIFFICULTY_LEVELS = [
      {
        id: 'rookie',
        tier: 1,
        elo: 120,
        depth: 1,
        quiescenceDepth: 0,
        captureWeight: 0.5,
        hangAwareness: 0.05,
        pstWeight: 0.02,
        checkBonus: 10,
        aggressionWeight: 0.35,
        jitter: 260,
        blunderChance: 0.45,
        thinkDelayMs: 360,
        maxThinkMs: 25,
        maxNodes: 1000
      },
      {
        id: 'scout',
        tier: 2,
        elo: 260,
        depth: 1,
        quiescenceDepth: 0,
        captureWeight: 0.62,
        hangAwareness: 0.12,
        pstWeight: 0.08,
        checkBonus: 14,
        aggressionWeight: 0.42,
        jitter: 220,
        blunderChance: 0.35,
        thinkDelayMs: 390,
        maxThinkMs: 35,
        maxNodes: 1500
      },
      {
        id: 'novice',
        tier: 3,
        elo: 400,
        depth: 1,
        quiescenceDepth: 0,
        captureWeight: 0.72,
        hangAwareness: 0.18,
        pstWeight: 0.15,
        checkBonus: 18,
        aggressionWeight: 0.5,
        jitter: 185,
        blunderChance: 0.28,
        thinkDelayMs: 420,
        maxThinkMs: 40,
        maxNodes: 2000
      },
      {
        id: 'apprentice',
        tier: 4,
        elo: 750,
        depth: 1,
        quiescenceDepth: 0,
        captureWeight: 1.25,
        hangAwareness: 0.42,
        pstWeight: 0.4,
        checkBonus: 35,
        aggressionWeight: 0.85,
        jitter: 88,
        blunderChance: 0.1,
        thinkDelayMs: 460,
        maxThinkMs: 50,
        maxNodes: 3000
      },
      {
        id: 'amateur',
        tier: 5,
        elo: 1100,
        depth: 1,
        quiescenceDepth: 0,
        captureWeight: 1.15,
        hangAwareness: 0.85,
        pstWeight: 0.75,
        checkBonus: 42,
        aggressionWeight: 1.0,
        jitter: 26,
        blunderChance: 0,
        thinkDelayMs: 520,
        maxThinkMs: 65,
        maxNodes: 4000
      },
      {
        id: 'club',
        tier: 6,
        elo: 1450,
        depth: 2,
        quiescenceDepth: 0,
        captureWeight: 1.0,
        hangAwareness: 1.0,
        pstWeight: 0.85,
        checkBonus: 25,
        aggressionWeight: 1.08,
        jitter: 22,
        blunderChance: 0,
        thinkDelayMs: 540,
        maxThinkMs: 95,
        maxNodes: 7500
      },
      {
        id: 'expert',
        tier: 7,
        elo: 1750,
        depth: 2,
        quiescenceDepth: 1,
        captureWeight: 1.0,
        hangAwareness: 1.0,
        pstWeight: 1.0,
        checkBonus: 28,
        aggressionWeight: 1.0,
        jitter: 9,
        blunderChance: 0,
        thinkDelayMs: 560,
        maxThinkMs: 135,
        maxNodes: 12000
      },
      {
        id: 'master',
        tier: 8,
        elo: 2050,
        depth: 3,
        quiescenceDepth: 0,
        captureWeight: 1.0,
        hangAwareness: 1.0,
        pstWeight: 1.12,
        checkBonus: 34,
        aggressionWeight: 1.15,
        jitter: 5,
        blunderChance: 0,
        thinkDelayMs: 580,
        maxThinkMs: 180,
        maxNodes: 18000
      },
      {
        id: 'grandmaster',
        tier: 9,
        elo: 2400,
        depth: 3,
        quiescenceDepth: 2,
        captureWeight: 1.0,
        hangAwareness: 1.0,
        pstWeight: 1.25,
        checkBonus: 38,
        aggressionWeight: 1.2,
        jitter: 1.5,
        blunderChance: 0,
        thinkDelayMs: 600,
        maxThinkMs: 260,
        maxNodes: 26000
      },
      {
        id: 'legend',
        tier: 10,
        elo: 2650,
        depth: 4,
        quiescenceDepth: 2,
        captureWeight: 1.0,
        hangAwareness: 1.0,
        pstWeight: 1.3,
        checkBonus: 40,
        aggressionWeight: 1.25,
        jitter: 1.0,
        blunderChance: 0,
        thinkDelayMs: 620,
        maxThinkMs: 320,
        maxNodes: 36000
      },
      {
        id: 'oracle',
        tier: 11,
        elo: 2900,
        depth: 5,
        quiescenceDepth: 3,
        captureWeight: 1.0,
        hangAwareness: 1.0,
        pstWeight: 1.4,
        checkBonus: 44,
        aggressionWeight: 1.3,
        jitter: 0.4,
        blunderChance: 0,
        thinkDelayMs: 650,
        maxThinkMs: 420,
        maxNodes: 55000
      }
    ];

    let aiDifficultyId = 'amateur';

    function aiLevelStrings(id) {
      return {
        name: t(`ai.level.${id}.name`),
        shortName: t(`ai.level.${id}.short`),
        styleTag: t(`ai.level.${id}.style`),
        tacticalHint: t(`ai.level.${id}.hint`)
      };
    }

    function getAIDifficultyProfile(id = aiDifficultyId) {
      return (
        AI_DIFFICULTY_LEVELS.find((lvl) => lvl.id === id) ||
        AI_DIFFICULTY_LEVELS.find((lvl) => lvl.id === 'amateur') ||
        AI_DIFFICULTY_LEVELS[Math.floor(AI_DIFFICULTY_LEVELS.length / 2)]
      );
    }

    function getSideAiProfile(color) {
      let id = aiDifficultyId;
      if (gameMode === 'auto') id = color === 'w' ? whiteAiId : blackAiId;
      return getAIDifficultyProfile(id);
    }

    function getAIDifficulty() {
      const profile = getAIDifficultyProfile();
      return {
        id: profile.id,
        tier: profile.tier,
        elo: profile.elo,
        ...aiLevelStrings(profile.id)
      };
    }

    function setAIDifficulty(id) {
      const found = AI_DIFFICULTY_LEVELS.find((lvl) => lvl.id === id);
      if (!found) return getAIDifficulty();
      aiDifficultyId = found.id;
      const summary = getAIDifficulty();
      try {
        window.dispatchEvent(new CustomEvent('wizardchess:aidifficultychange', { detail: summary }));
      } catch (err) {}
      return summary;
    }

    function sideAiSummary(color) {
      const profile = getSideAiProfile(color);
      return { id: profile.id, tier: profile.tier, elo: profile.elo, ...aiLevelStrings(profile.id) };
    }

    function getAutoPlayState() {
      return {
        mode: gameMode,
        whiteAiId,
        blackAiId,
        autoSpeed,
        autoPaused,
        playerColor,
        white: sideAiSummary('w'),
        black: sideAiSummary('b')
      };
    }

    function dispatchAutoPlayChange() {
      try {
        window.dispatchEvent(new CustomEvent('wizardchess:autoplaychange', { detail: getAutoPlayState() }));
      } catch (err) {}
    }

    function setAutoPlayMode(enabled) {
      stopMultiplayerSync();
      scriptedGameActive = false;
      gameMode = enabled ? 'auto' : 'single';
      autoPaused = false;
      roomCode = null;
      if (whiteAiId === blackAiId) {
        whiteAiId = aiDifficultyId;
        blackAiId = aiDifficultyId;
      }
      writeStorage('wizardchess.autoplay', gameMode);
      resetChessBoard(true, false);
      dispatchAutoPlayChange();
      return getAutoPlayState();
    }

    function setSideAIDifficulty(color, id) {
      const found = AI_DIFFICULTY_LEVELS.find((lvl) => lvl.id === id);
      if (!found) return getAutoPlayState();
      if (color === 'w') {
        whiteAiId = found.id;
        writeStorage('wizardchess.autoWhite', found.id);
      } else {
        blackAiId = found.id;
        writeStorage('wizardchess.autoBlack', found.id);
      }
      // Note: per-side auto levels must not overwrite the single-player AI difficulty.
      dispatchAutoPlayChange();
      if (gameMode === 'auto') maybeScheduleAIMove();
      return getAutoPlayState();
    }

    function setAutoSpeed(speed) {
      if (!AUTO_SPEEDS.includes(speed)) return getAutoPlayState();
      autoSpeed = speed;
      writeStorage('wizardchess.autoSpeed', speed);
      dispatchAutoPlayChange();
      if (gameMode === 'auto') maybeScheduleAIMove();
      return getAutoPlayState();
    }

    function setAutoPaused(paused) {
      if (gameMode !== 'auto') return getAutoPlayState();
      autoPaused = Boolean(paused);
      if (autoPaused) {
        if (aiTimer) {
          clearTimeout(aiTimer);
          aiTimer = null;
        }
      } else {
        maybeScheduleAIMove();
      }
      updateTurnUI();
      dispatchAutoPlayChange();
      return getAutoPlayState();
    }

    // Piece-Square Tables (oriented for White: row 0 = rank 8, row 7 = rank 1)
    const AI_PST = {
      pawn: [
        [0, 0, 0, 0, 0, 0, 0, 0],
        [50, 50, 50, 50, 50, 50, 50, 50],
        [10, 10, 20, 30, 30, 20, 10, 10],
        [5, 5, 10, 27, 27, 10, 5, 5],
        [0, 0, 0, 24, 24, 0, 0, 0],
        [5, -5, -10, 0, 0, -10, -5, 5],
        [5, 10, 10, -20, -20, 10, 10, 5],
        [0, 0, 0, 0, 0, 0, 0, 0]
      ],
      knight: [
        [-50, -40, -30, -30, -30, -30, -40, -50],
        [-40, -20, 0, 0, 0, 0, -20, -40],
        [-30, 0, 10, 15, 15, 10, 0, -30],
        [-30, 5, 15, 20, 20, 15, 5, -30],
        [-30, 0, 15, 20, 20, 15, 0, -30],
        [-30, 5, 10, 15, 15, 10, 5, -30],
        [-40, -20, 0, 5, 5, 0, -20, -40],
        [-50, -40, -30, -30, -30, -30, -40, -50]
      ],
      bishop: [
        [-20, -10, -10, -10, -10, -10, -10, -20],
        [-10, 0, 0, 0, 0, 0, 0, -10],
        [-10, 0, 6, 10, 10, 6, 0, -10],
        [-10, 6, 6, 12, 12, 6, 6, -10],
        [-10, 0, 10, 12, 12, 10, 0, -10],
        [-10, 10, 10, 10, 10, 10, 10, -10],
        [-10, 5, 0, 0, 0, 0, 5, -10],
        [-20, -10, -10, -10, -10, -10, -10, -20]
      ],
      rook: [
        [0, 0, 0, 0, 0, 0, 0, 0],
        [5, 10, 10, 10, 10, 10, 10, 5],
        [-5, 0, 0, 0, 0, 0, 0, -5],
        [-5, 0, 0, 0, 0, 0, 0, -5],
        [-5, 0, 0, 0, 0, 0, 0, -5],
        [-5, 0, 0, 0, 0, 0, 0, -5],
        [-5, 0, 0, 0, 0, 0, 0, -5],
        [0, 0, 0, 6, 6, 0, 0, 0]
      ],
      queen: [
        [-20, -10, -10, -5, -5, -10, -10, -20],
        [-10, 0, 0, 0, 0, 0, 0, -10],
        [-10, 0, 5, 5, 5, 5, 0, -10],
        [-5, 0, 5, 5, 5, 5, 0, -5],
        [0, 0, 5, 5, 5, 5, 0, -5],
        [-10, 5, 5, 5, 5, 5, 0, -10],
        [-10, 0, 5, 0, 0, 0, 0, -10],
        [-20, -10, -10, -5, -5, -10, -10, -20]
      ],
      king: [
        [-30, -40, -40, -50, -50, -40, -40, -30],
        [-30, -40, -40, -50, -50, -40, -40, -30],
        [-30, -40, -40, -50, -50, -40, -40, -30],
        [-30, -40, -40, -50, -50, -40, -40, -30],
        [-20, -30, -30, -40, -40, -30, -30, -20],
        [-10, -20, -20, -20, -20, -20, -20, -10],
        [20, 20, 0, 0, 0, 0, 20, 20],
        [20, 30, 10, 0, 0, 10, 30, 20]
      ]
    };

    function cloneBoardForAI(srcBoard) {
      const clone = Array.from({ length: 8 }, () => Array(8).fill(null));
      for (let r = 0; r < 8; r++) {
        for (let c = 0; c < 8; c++) {
          const p = srcBoard[r][c];
          if (p) {
            clone[r][c] = { type: p.type, color: p.color, hasMoved: Boolean(p.hasMoved) };
          }
        }
      }
      return clone;
    }

    function getVirtualLegalMovesAll(color, vBoard, capturesOnly = false) {
      const all = [];
      for (let r = 0; r < 8; r++) {
        for (let c = 0; c < 8; c++) {
          const piece = vBoard[r][c];
          if (!piece || piece.color !== color) continue;
          const pseudo = getPseudoMovesForPiece(r, c, vBoard);
          for (const m of pseudo) {
            if (capturesOnly && !m.capture && !(piece.type === 'pawn' && (m.r === 0 || m.r === 7))) {
              continue;
            }
            const savedTarget = vBoard[m.r][m.c];
            vBoard[m.r][m.c] = piece;
            vBoard[r][c] = null;
            const inCheck = isKingInCheck(color, vBoard);
            vBoard[r][c] = piece;
            vBoard[m.r][m.c] = savedTarget;
            if (!inCheck) {
              all.push({ fromR: r, fromC: c, toR: m.r, toC: m.c, capture: Boolean(m.capture) });
            }
          }

          if (!capturesOnly && piece.type === 'king' && !piece.hasMoved) {
            const homeRow = color === 'w' ? 7 : 0;
            if (r === homeRow && c === 4 && !isKingInCheck(color, vBoard)) {
              const kRook = vBoard[homeRow][7];
              if (
                kRook &&
                kRook.type === 'rook' &&
                kRook.color === color &&
                !kRook.hasMoved &&
                !vBoard[homeRow][5] &&
                !vBoard[homeRow][6]
              ) {
                vBoard[homeRow][5] = piece;
                vBoard[homeRow][4] = null;
                const checkF = isKingInCheck(color, vBoard);
                vBoard[homeRow][6] = piece;
                vBoard[homeRow][5] = null;
                const checkG = isKingInCheck(color, vBoard);
                vBoard[homeRow][4] = piece;
                vBoard[homeRow][6] = null;
                if (!checkF && !checkG) {
                  all.push({ fromR: homeRow, fromC: 4, toR: homeRow, toC: 6, capture: false, castle: 'k' });
                }
              }
              const qRook = vBoard[homeRow][0];
              if (
                qRook &&
                qRook.type === 'rook' &&
                qRook.color === color &&
                !qRook.hasMoved &&
                !vBoard[homeRow][1] &&
                !vBoard[homeRow][2] &&
                !vBoard[homeRow][3]
              ) {
                vBoard[homeRow][3] = piece;
                vBoard[homeRow][4] = null;
                const checkD = isKingInCheck(color, vBoard);
                vBoard[homeRow][2] = piece;
                vBoard[homeRow][3] = null;
                const checkC = isKingInCheck(color, vBoard);
                vBoard[homeRow][4] = piece;
                vBoard[homeRow][2] = null;
                if (!checkD && !checkC) {
                  all.push({ fromR: homeRow, fromC: 4, toR: homeRow, toC: 2, capture: false, castle: 'q' });
                }
              }
            }
          }
        }
      }
      return all;
    }

    function applyVirtualMove(vBoard, m) {
      const piece = vBoard[m.fromR][m.fromC];
      const captured = vBoard[m.toR][m.toC];
      const undo = {
        m,
        piece,
        captured,
        prevType: piece.type,
        prevHasMoved: piece.hasMoved,
        rookFromC: -1,
        rookToC: -1,
        rookPiece: null,
        rookPrevHasMoved: false
      };

      vBoard[m.fromR][m.fromC] = null;
      vBoard[m.toR][m.toC] = piece;
      piece.hasMoved = true;

      if (piece.type === 'pawn' && (m.toR === 0 || m.toR === 7)) {
        piece.type = 'queen';
      } else if (piece.type === 'king' && m.fromR === m.toR && Math.abs(m.toC - m.fromC) === 2) {
        const isKingside = m.toC > m.fromC;
        const rFrom = isKingside ? 7 : 0;
        const rTo = isKingside ? 5 : 3;
        const rook = vBoard[m.fromR][rFrom];
        if (rook) {
          undo.rookFromC = rFrom;
          undo.rookToC = rTo;
          undo.rookPiece = rook;
          undo.rookPrevHasMoved = rook.hasMoved;
          vBoard[m.fromR][rFrom] = null;
          vBoard[m.fromR][rTo] = rook;
          rook.hasMoved = true;
        }
      }

      return undo;
    }

    function undoVirtualMove(vBoard, undo) {
      const { m, piece, captured } = undo;
      piece.type = undo.prevType;
      piece.hasMoved = undo.prevHasMoved;
      vBoard[m.fromR][m.fromC] = piece;
      vBoard[m.toR][m.toC] = captured;
      if (undo.rookPiece) {
        undo.rookPiece.hasMoved = undo.rookPrevHasMoved;
        vBoard[m.fromR][undo.rookToC] = null;
        vBoard[m.fromR][undo.rookFromC] = undo.rookPiece;
      }
    }

    function evaluateVirtualBoard(vBoard, aiColor, cfg) {
      let score = 0;
      const pstMul = cfg.pstWeight ?? 1.0;
      const aggrMul = cfg.aggressionWeight ?? 1.0;

      for (let r = 0; r < 8; r++) {
        for (let c = 0; c < 8; c++) {
          const p = vBoard[r][c];
          if (!p) continue;
          const baseVal = PIECE_VALUES[p.type] || 0;
          const pstRow = p.color === 'w' ? r : 7 - r;
          const pstVal = (AI_PST[p.type]?.[pstRow]?.[c] || 0) * pstMul;
          const advanceRank = p.color === 'w' ? 7 - r : r;
          const forwardBonus = p.type !== 'king' ? advanceRank * 1.8 * (aggrMul - 0.85) : 0;
          const totalPieceVal = baseVal + pstVal + forwardBonus;
          score += p.color === aiColor ? totalPieceVal : -totalPieceVal;
        }
      }

      return score;
    }

    const CORE_CENTER_SQUARES = new Set(['d4', 'e4', 'd5', 'e5']);
    const EXTENDED_CENTER_SQUARES = new Set(['c4', 'f4', 'c5', 'f5', 'c3', 'f3', 'c6', 'f6']);

    function getPieceControlSquares(r, c, board) {
      const piece = board[r]?.[c];
      if (!piece) return [];
      const squares = [];
      const { type, color } = piece;

      if (type === 'pawn') {
        const dir = color === 'w' ? -1 : 1;
        for (const dc of [-1, 1]) {
          const nr = r + dir;
          const nc = c + dc;
          if (inBounds(nr, nc)) squares.push({ r: nr, c: nc });
        }
      } else if (type === 'knight') {
        const jumps = [
          [-2, -1], [-2, 1], [-1, -2], [-1, 2],
          [1, -2], [1, 2], [2, -1], [2, 1]
        ];
        for (const [dr, dc] of jumps) {
          const nr = r + dr;
          const nc = c + dc;
          if (inBounds(nr, nc)) squares.push({ r: nr, c: nc });
        }
      } else if (type === 'king') {
        for (let dr = -1; dr <= 1; dr++) {
          for (let dc = -1; dc <= 1; dc++) {
            if (dr === 0 && dc === 0) continue;
            const nr = r + dr;
            const nc = c + dc;
            if (inBounds(nr, nc)) squares.push({ r: nr, c: nc });
          }
        }
      } else {
        const dirs = [];
        if (type === 'rook' || type === 'queen') dirs.push([-1, 0], [1, 0], [0, -1], [0, 1]);
        if (type === 'bishop' || type === 'queen') dirs.push([-1, -1], [-1, 1], [1, -1], [1, 1]);
        for (const [dr, dc] of dirs) {
          for (let step = 1; step < 8; step++) {
            const nr = r + dr * step;
            const nc = c + dc * step;
            if (!inBounds(nr, nc)) break;
            squares.push({ r: nr, c: nc });
            if (board[nr][nc]) break;
          }
        }
      }

      return squares;
    }

    function getControllersOfSquare(targetR, targetC, sideColor, board) {
      const controllers = [];
      for (let r = 0; r < 8; r++) {
        for (let c = 0; c < 8; c++) {
          const p = board[r][c];
          if (!p || p.color !== sideColor) continue;
          const controlled = getPieceControlSquares(r, c, board);
          if (controlled.some((sq) => sq.r === targetR && sq.c === targetC)) {
            controllers.push({
              r,
              c,
              type: p.type,
              value: PIECE_VALUES[p.type] || 0
            });
          }
        }
      }
      controllers.sort((a, b) => a.value - b.value);
      return controllers;
    }

    function analyzeHistoryMove(index) {
      if (typeof index !== 'number' || index < 0 || index >= moveHistory.length) return null;
      const entry = moveHistory[index];
      if (!entry || !entry.move || !entry.snapshot || !entry.snapshot.cells) return null;
      if (entry.insight && entry.postSnapshot) {
        return entry.insight;
      }

      const { move } = entry;
      const moverColor = move.color;
      const oppColor = moverColor === 'w' ? 'b' : 'w';
      const { fromR, fromC, toR, toC } = move;
      const fromSq = move.fromSq || squareCoordsToAlgebraic(fromR, fromC);
      const toSq = move.toSq || squareCoordsToAlgebraic(toR, toC);
      const pieceName = pieceLabel(move.pieceType);
      const preBoard = cloneBoardForAI(entry.snapshot.cells);
      const postBoard = entry.postSnapshot
        ? cloneBoardForAI(entry.postSnapshot.cells)
        : (() => {
            const tmp = cloneBoardForAI(entry.snapshot.cells);
            applyVirtualMove(tmp, { fromR, fromC, toR, toC });
            if (move.pieceType === 'pawn' && (toR === 0 || toR === 7) && tmp[toR][toC]) {
              tmp[toR][toC].type = move.promotion || 'queen';
            }
            return tmp;
          })();

      const movedPrePiece = preBoard[fromR]?.[fromC];
      const movedPostPiece = postBoard[toR]?.[toC];
      const movedVal = PIECE_VALUES[movedPostPiece?.type || move.pieceType] || 100;
      const capturedPiece = move.capture ? preBoard[toR]?.[toC] : null;
      const capturedName = capturedPiece ? pieceLabel(capturedPiece.type) : null;
      const capturedVal = capturedPiece ? PIECE_VALUES[capturedPiece.type] || 100 : 0;

      const isCastling = move.pieceType === 'king' && fromR === toR && Math.abs(toC - fromC) === 2;
      const isKingsideCastle = isCastling && toC > fromC;
      const isPromotion = move.pieceType === 'pawn' && (toR === 0 || toR === 7);
      const promoName = pieceLabel(move.promotion || 'queen');

      const wasInCheck = isKingInCheck(moverColor, preBoard);
      const gaveCheck = isKingInCheck(oppColor, postBoard);
      const oppLegalMoves = getVirtualLegalMovesAll(oppColor, postBoard, false);
      const isCheckmate = gaveCheck && oppLegalMoves.length === 0;
      const isStalemate = !gaveCheck && oppLegalMoves.length === 0;

      // Engine evaluation connected to wizardChessEngine's evaluateVirtualBoard
      const evalCfg = { pstWeight: 1.0, aggressionWeight: 1.0 };
      const preEvalMover = evaluateVirtualBoard(preBoard, moverColor, evalCfg);
      const postEvalStaticMover = evaluateVirtualBoard(postBoard, moverColor, evalCfg);
      let tacticalEvalMover = postEvalStaticMover;
      if (isCheckmate) {
        tacticalEvalMover = 20000;
      } else if (isStalemate) {
        tacticalEvalMover = 0;
      } else if (oppLegalMoves.length > 0) {
        let worstForMover = Infinity;
        for (const om of oppLegalMoves) {
          const undo = applyVirtualMove(postBoard, om);
          const replyScore = evaluateVirtualBoard(postBoard, moverColor, evalCfg);
          undoVirtualMove(postBoard, undo);
          if (replyScore < worstForMover) worstForMover = replyScore;
        }
        if (Number.isFinite(worstForMover)) {
          tacticalEvalMover = worstForMover;
        }
      }

      const evalShiftPawns = Number(((tacticalEvalMover - preEvalMover) / 100).toFixed(1));
      const whiteEvalPawns = isCheckmate
        ? moverColor === 'w'
          ? 99
          : -99
        : Number(((moverColor === 'w' ? tacticalEvalMover : -tacticalEvalMover) / 100).toFixed(1));

      let evalLabel = t('insight.evalEqual');
      if (isCheckmate) {
        evalLabel = t('insight.evalMate', { winner: moverColor === 'w' ? t('status.sideWhite') : t('status.sideBlack') });
      } else if (isStalemate) {
        evalLabel = t('insight.evalStalemate');
      } else if (whiteEvalPawns >= 0.35) {
        evalLabel = t('insight.evalWhiteAdv', { p: whiteEvalPawns.toFixed(1) });
      } else if (whiteEvalPawns <= -0.35) {
        evalLabel = t('insight.evalBlackAdv', { p: Math.abs(whiteEvalPawns).toFixed(1) });
      }

      // Find enemy & friendly kings for key-square detection
      let myKingPos = null;
      let oppKingPos = null;
      for (let r = 0; r < 8; r++) {
        for (let c = 0; c < 8; c++) {
          const p = postBoard[r][c];
          if (p?.type === 'king') {
            if (p.color === moverColor) myKingPos = { r, c };
            else oppKingPos = { r, c };
          }
        }
      }

      // 1. Detect defended threats (friendly pieces or vulnerable key squares like c7/f7/c2/f2)
      const keySquaresForMover = new Set(
        moverColor === 'w' ? ['c2', 'f2', 'd2', 'e2'] : ['c7', 'f7', 'd7', 'e7']
      );
      const defendedTargets = [];
      for (let r = 0; r < 8; r++) {
        for (let c = 0; c < 8; c++) {
          if (r === fromR && c === fromC) continue;
          const sqName = squareCoordsToAlgebraic(r, c);
          const prePiece = preBoard[r][c];
          const postPiece = postBoard[r][c];
          const oppAttPre = getControllersOfSquare(r, c, oppColor, preBoard);
          if (oppAttPre.length === 0) continue;

          const myDefPre = getControllersOfSquare(r, c, moverColor, preBoard);
          const oppAttPost = getControllersOfSquare(r, c, oppColor, postBoard);
          const myDefPost = getControllersOfSquare(r, c, moverColor, postBoard);

          if (prePiece && prePiece.color === moverColor && postPiece && postPiece.color === moverColor) {
            const pieceVal = PIECE_VALUES[prePiece.type] || 100;
            const wasInDanger = myDefPre.length < oppAttPre.length || oppAttPre[0].value < pieceVal;
            const improved = myDefPost.length > myDefPre.length || oppAttPost.length < oppAttPre.length;
            if (wasInDanger && improved) {
              defendedTargets.push({
                sq: sqName,
                pieceName: pieceLabel(prePiece.type),
                priority: pieceVal + (oppAttPost.length < oppAttPre.length ? 80 : 40),
                neutralized: oppAttPost.length < oppAttPre.length
              });
            }
          } else if (!prePiece && (keySquaresForMover.has(sqName) || (myKingPos && Math.abs(r - myKingPos.r) <= 1 && Math.abs(c - myKingPos.c) <= 1))) {
            const wasWeak = myDefPre.length < oppAttPre.length;
            const nowProtected = myDefPost.length >= oppAttPost.length || oppAttPost.length < oppAttPre.length;
            if (wasWeak && nowProtected) {
              defendedTargets.push({
                sq: sqName,
                pieceName: null,
                priority: keySquaresForMover.has(sqName) ? 210 : 170,
                neutralized: oppAttPost.length < oppAttPre.length
              });
            }
          }
        }
      }
      defendedTargets.sort((a, b) => b.priority - a.priority);

      // 2. Detect if moved piece escaped an enemy threat
      const oppAttFromPre = getControllersOfSquare(fromR, fromC, oppColor, preBoard);
      const myDefFromPre = getControllersOfSquare(fromR, fromC, moverColor, preBoard);
      const oppAttToPost = getControllersOfSquare(toR, toC, oppColor, postBoard);
      const myDefToPost = getControllersOfSquare(toR, toC, moverColor, postBoard);
      const wasOriginThreatened =
        oppAttFromPre.length > 0 &&
        (myDefFromPre.length < oppAttFromPre.length || oppAttFromPre[0].value < movedVal);
      const isDestSafe =
        oppAttToPost.length === 0 ||
        (myDefToPost.length >= oppAttToPost.length && oppAttToPost[0].value >= movedVal);
      const escapedThreat = wasOriginThreatened && isDestSafe;

      // 3. Detect new threats & double attacks (forks)
      const directControlAfter = getPieceControlSquares(toR, toC, postBoard);
      const newThreats = [];
      for (const sq of directControlAfter) {
        const target = postBoard[sq.r][sq.c];
        if (!target || target.color !== oppColor) continue;
        const targetVal = PIECE_VALUES[target.type] || 100;
        const oppDefenders = getControllersOfSquare(sq.r, sq.c, oppColor, postBoard);
        if (target.type === 'king' || targetVal > movedVal || oppDefenders.length === 0 || targetVal >= 320) {
          newThreats.push({
            sq: squareCoordsToAlgebraic(sq.r, sq.c),
            pieceName: pieceLabel(target.type),
            type: target.type,
            value: targetVal,
            undefended: oppDefenders.length === 0
          });
        }
      }
      newThreats.sort((a, b) => b.value - a.value);

      // 4. Detect hanging/risky destination
      const isHangingMove =
        !isCheckmate &&
        oppAttToPost.length > 0 &&
        (myDefToPost.length === 0 || oppAttToPost[0].value + 50 < movedVal);

      // 5. Positional cues
      const isDevelopment =
        (move.pieceType === 'knight' || move.pieceType === 'bishop') &&
        !movedPrePiece?.hasMoved &&
        (fromR === 0 || fromR === 7);
      const isCoreCenter = CORE_CENTER_SQUARES.has(toSq);
      const isExtCenter = EXTENDED_CENTER_SQUARES.has(toSq);
      let isOpenFileRook = false;
      if (move.pieceType === 'rook') {
        let friendlyPawnsOnFile = 0;
        for (let rr = 0; rr < 8; rr++) {
          const fp = postBoard[rr][toC];
          if (fp && fp.color === moverColor && fp.type === 'pawn') friendlyPawnsOnFile++;
        }
        isOpenFileRook = friendlyPawnsOnFile === 0;
      }

      // Build concise tactical observations (localized at render time)
      const observations = [];
      let badgeKey = 'stable';
      let badgeTone = 'blue';

      if (isCheckmate) {
        badgeKey = 'mate';
        badgeTone = 'gold';
        observations.push(t('insight.tplMate', { piece: pieceName, sq: toSq }));
      } else if (isStalemate) {
        badgeKey = 'stalemate';
        badgeTone = 'blue';
        observations.push(t('insight.tplStalemate'));
      } else {
        if (wasInCheck) {
          badgeKey = 'escape';
          badgeTone = 'emerald';
          observations.push(t('insight.tplEscapeCheck'));
        }

        if (isCastling) {
          badgeKey = 'castle';
          badgeTone = 'emerald';
          observations.push(
            t('insight.tplCastle', {
              side: t(isKingsideCastle ? 'insight.tplCastleKingside' : 'insight.tplCastleQueenside')
            })
          );
        }

        if (isPromotion) {
          badgeKey = 'promotion';
          badgeTone = 'gold';
          observations.push(t('insight.tplPromotion', { sq: toSq, promo: promoName }));
        }

        if (gaveCheck) {
          const kingAttackers = oppKingPos
            ? getControllersOfSquare(oppKingPos.r, oppKingPos.c, moverColor, postBoard)
            : [];
          if (kingAttackers.length >= 2) {
            badgeKey = 'doubleCheck';
            badgeTone = 'gold';
            observations.push(t('insight.tplDoubleCheck'));
          } else {
            if (badgeKey === 'stable') {
              badgeKey = 'strongCheck';
              badgeTone = 'gold';
            }
            observations.push(t('insight.tplCheck', { piece: pieceName, sq: toSq }));
          }
        }

        if (defendedTargets.length > 0) {
          const topDef = defendedTargets[0];
          if (badgeKey === 'stable') {
            badgeKey = 'defense';
            badgeTone = 'emerald';
          }
          if (topDef.pieceName) {
            observations.push(
              t('insight.tplDefend', {
                verb: t(topDef.neutralized ? 'insight.verbNeutralize' : 'insight.verbDefend'),
                sq: topDef.sq,
                piece: topDef.pieceName
              })
            );
          } else {
            observations.push(t('insight.tplDefendSq', { sq: topDef.sq }));
          }
        } else if (escapedThreat) {
          if (badgeKey === 'stable') {
            badgeKey = 'flexibleEscape';
            badgeTone = 'emerald';
          }
          observations.push(t('insight.tplEscape', { piece: pieceName, from: fromSq }));
        }

        if (capturedPiece) {
          if (capturedVal > movedVal || oppAttToPost.length === 0) {
            if (badgeKey === 'stable') {
              badgeKey = 'gain';
              badgeTone = 'gold';
            }
            observations.push(t('insight.tplCaptureGain', { sq: toSq, piece: capturedName }));
          } else if (capturedVal === movedVal) {
            observations.push(t('insight.tplExchange', { sq: toSq, piece: capturedName }));
          } else {
            observations.push(t('insight.tplSacrifice', { sq: toSq, piece: pieceName, captured: capturedName }));
          }
        }

        const valuableTargets = newThreats.filter((th) => th.type !== 'king');
        if (gaveCheck && valuableTargets.length >= 1) {
          badgeKey = 'forkCheck';
          badgeTone = 'gold';
          observations.push(
            t('insight.tplForkCheck', { sq: valuableTargets[0].sq, piece: valuableTargets[0].pieceName })
          );
        } else if (valuableTargets.length >= 2) {
          badgeKey = 'doubleThreat';
          badgeTone = 'gold';
          observations.push(
            t('insight.tplDoubleThreat', {
              sq1: valuableTargets[0].sq,
              p1: valuableTargets[0].pieceName,
              sq2: valuableTargets[1].sq,
              p2: valuableTargets[1].pieceName
            })
          );
        } else if (valuableTargets.length === 1 && !isHangingMove) {
          const tgt = valuableTargets[0];
          if (badgeKey === 'stable' && (tgt.undefended || tgt.value > movedVal)) {
            badgeKey = 'pressure';
            badgeTone = 'gold';
          }
          observations.push(
            t('insight.tplPressure', {
              sq: toSq,
              tgtSq: tgt.sq,
              tgtPiece: tgt.pieceName,
              suffix: tgt.undefended ? t('insight.undefendedSuffix') : ''
            })
          );
        }

        if (isDevelopment) {
          observations.push(t('insight.tplDevelop', { piece: pieceName, sq: toSq }));
        } else if (isCoreCenter) {
          observations.push(t('insight.tplCenter', { sq: toSq }));
        } else if (isOpenFileRook) {
          observations.push(t('insight.tplOpenFile', { sq: toSq }));
        } else if (isExtCenter && observations.length === 0) {
          observations.push(t('insight.tplOutpost', { sq: toSq }));
        }

        if (isHangingMove) {
          badgeKey = 'risk';
          badgeTone = 'danger';
          observations.push(t('insight.tplRisk', { sq: toSq, piece: pieceName }));
        } else if (evalShiftPawns <= -2.2 && !capturedPiece) {
          badgeKey = 'risk';
          badgeTone = 'danger';
          observations.push(t('insight.tplRiskCounter'));
        }
      }

      if (observations.length === 0) {
        observations.push(t('insight.tplDefault', { piece: pieceName, from: fromSq, to: toSq }));
      }

      const insight = {
        index,
        moveNumber: Math.floor(index / 2) + 1,
        color: moverColor,
        san: move.san || `${fromSq}-${toSq}`,
        fromSq,
        toSq,
        badge: t(`insight.badge.${badgeKey}`),
        badgeKey,
        badgeTone,
        summary: observations[0],
        details: observations.slice(1, 3),
        evalScore: whiteEvalPawns,
        evalLabel,
        deltaPawns: evalShiftPawns
      };

      if (entry.postSnapshot) {
        entry.insight = insight;
      }
      return insight;
    }

    function orderMovesForAI(moves, vBoard) {
      return moves.sort((a, b) => {
        const pieceA = vBoard[a.fromR][a.fromC];
        const targetA = vBoard[a.toR][a.toC];
        const pieceB = vBoard[b.fromR][b.fromC];
        const targetB = vBoard[b.toR][b.toC];

        const scoreA =
          (targetA ? (PIECE_VALUES[targetA.type] || 0) * 10 - (PIECE_VALUES[pieceA?.type] || 0) : 0) +
          (pieceA?.type === 'pawn' && (a.toR === 0 || a.toR === 7) ? 8000 : 0) +
          (a.castle ? 600 : 0);
        const scoreB =
          (targetB ? (PIECE_VALUES[targetB.type] || 0) * 10 - (PIECE_VALUES[pieceB?.type] || 0) : 0) +
          (pieceB?.type === 'pawn' && (b.toR === 0 || b.toR === 7) ? 8000 : 0) +
          (b.castle ? 600 : 0);
        return scoreB - scoreA;
      });
    }

    function quiescenceSearch(vBoard, alpha, beta, maximizing, sideToMove, aiColor, cfg, ctx, qDepth) {
      ctx.nodes += 1;
      const standPat = evaluateVirtualBoard(vBoard, aiColor, cfg);
      if (qDepth <= 0 || ctx.nodes >= ctx.maxNodes || performance.now() > ctx.deadline) {
        return standPat;
      }

      if (maximizing) {
        if (standPat >= beta) return beta;
        if (standPat > alpha) alpha = standPat;
      } else {
        if (standPat <= alpha) return alpha;
        if (standPat < beta) beta = standPat;
      }

      const tacticalMoves = orderMovesForAI(getVirtualLegalMovesAll(sideToMove, vBoard, true), vBoard);
      const nextColor = sideToMove === 'w' ? 'b' : 'w';

      if (maximizing) {
        let best = standPat;
        for (const m of tacticalMoves) {
          const undo = applyVirtualMove(vBoard, m);
          const val = quiescenceSearch(vBoard, alpha, beta, false, nextColor, aiColor, cfg, ctx, qDepth - 1);
          undoVirtualMove(vBoard, undo);
          if (val > best) best = val;
          if (val > alpha) alpha = val;
          if (beta <= alpha || ctx.nodes >= ctx.maxNodes || performance.now() > ctx.deadline) break;
        }
        return best;
      } else {
        let best = standPat;
        for (const m of tacticalMoves) {
          const undo = applyVirtualMove(vBoard, m);
          const val = quiescenceSearch(vBoard, alpha, beta, true, nextColor, aiColor, cfg, ctx, qDepth - 1);
          undoVirtualMove(vBoard, undo);
          if (val < best) best = val;
          if (val < beta) beta = val;
          if (beta <= alpha || ctx.nodes >= ctx.maxNodes || performance.now() > ctx.deadline) break;
        }
        return best;
      }
    }

    function alphaBetaSearch(vBoard, depth, alpha, beta, maximizing, sideToMove, aiColor, cfg, ctx) {
      ctx.nodes += 1;
      if (depth <= 0 || ctx.nodes >= ctx.maxNodes || performance.now() > ctx.deadline) {
        if (cfg.quiescenceDepth > 0 && depth <= 0 && ctx.nodes < ctx.maxNodes && performance.now() <= ctx.deadline) {
          return quiescenceSearch(vBoard, alpha, beta, maximizing, sideToMove, aiColor, cfg, ctx, cfg.quiescenceDepth);
        }
        return evaluateVirtualBoard(vBoard, aiColor, cfg);
      }

      const moves = orderMovesForAI(getVirtualLegalMovesAll(sideToMove, vBoard, false), vBoard);
      if (moves.length === 0) {
        if (isKingInCheck(sideToMove, vBoard)) {
          return sideToMove === aiColor ? -(100000 + depth * 100) : (100000 + depth * 100);
        }
        return 0;
      }

      const nextColor = sideToMove === 'w' ? 'b' : 'w';
      if (maximizing) {
        let best = -Infinity;
        for (const m of moves) {
          const undo = applyVirtualMove(vBoard, m);
          const val = alphaBetaSearch(vBoard, depth - 1, alpha, beta, false, nextColor, aiColor, cfg, ctx);
          undoVirtualMove(vBoard, undo);
          if (val > best) best = val;
          if (val > alpha) alpha = val;
          if (beta <= alpha || ctx.nodes >= ctx.maxNodes || performance.now() > ctx.deadline) break;
        }
        return best;
      } else {
        let best = Infinity;
        for (const m of moves) {
          const undo = applyVirtualMove(vBoard, m);
          const val = alphaBetaSearch(vBoard, depth - 1, alpha, beta, true, nextColor, aiColor, cfg, ctx);
          undoVirtualMove(vBoard, undo);
          if (val < best) best = val;
          if (val < beta) beta = val;
          if (beta <= alpha || ctx.nodes >= ctx.maxNodes || performance.now() > ctx.deadline) break;
        }
        return best;
      }
    }

    function chooseSmartAIMove(color) {
      const legalMoves = getAllLegalMoves(color);
      if (legalMoves.length === 0) return null;

      const cfg = getSideAiProfile(color);

      // Occasional pure intuitive blunder for Novice / Apprentice tiers
      if (cfg.blunderChance > 0 && Math.random() < cfg.blunderChance) {
        return legalMoves[Math.floor(Math.random() * legalMoves.length)];
      }

      const oppColor = color === 'w' ? 'b' : 'w';

      // Depth 1 tiers (Novice, Apprentice, Amateur): fast single-ply heuristic tuned by tier
      if (cfg.depth <= 1) {
        let bestScore = -Infinity;
        let bestCandidates = [];

        for (const m of legalMoves) {
          const piece = boardState[m.fromR][m.fromC];
          const target = boardState[m.toR][m.toC];
          let score = 0;

          if (target) {
            score += PIECE_VALUES[target.type] * cfg.captureWeight - PIECE_VALUES[piece.type] * 0.08;
          }

          const pstRowFrom = color === 'w' ? m.fromR : 7 - m.fromR;
          const pstRowTo = color === 'w' ? m.toR : 7 - m.toR;
          const pstDelta =
            ((AI_PST[piece.type]?.[pstRowTo]?.[m.toC] || 0) -
              (AI_PST[piece.type]?.[pstRowFrom]?.[m.fromC] || 0)) *
            cfg.pstWeight;
          score += pstDelta;

          const centerDist = Math.abs(3.5 - m.toR) + Math.abs(3.5 - m.toC);
          score += (7 - centerDist) * 6 * cfg.pstWeight;

          if (piece.type === 'pawn') {
            const advance = color === 'w' ? 6 - m.toR : m.toR - 1;
            score += advance * 10 * cfg.aggressionWeight;
            if (m.toR === 0 || m.toR === 7) score += 780;
          }

          boardState[m.toR][m.toC] = piece;
          boardState[m.fromR][m.fromC] = null;
          if (isKingInCheck(oppColor, boardState)) {
            score += cfg.checkBonus;
          }

          if (cfg.hangAwareness > 0) {
            for (let rr = 0; rr < 8; rr++) {
              let threatened = false;
              for (let cc = 0; cc < 8; cc++) {
                const opp = boardState[rr][cc];
                if (opp && opp.color === oppColor) {
                  const oppMoves = getPseudoMovesForPiece(rr, cc, boardState);
                  if (oppMoves.some((om) => om.r === m.toR && om.c === m.toC)) {
                    score -= PIECE_VALUES[piece.type] * 0.78 * cfg.hangAwareness;
                    threatened = true;
                    break;
                  }
                }
              }
              if (threatened) break;
            }
          }

          boardState[m.fromR][m.fromC] = piece;
          boardState[m.toR][m.toC] = target;

          score += (Math.random() - 0.5) * cfg.jitter;

          if (score > bestScore + 1) {
            bestScore = score;
            bestCandidates = [m];
          } else if (Math.abs(score - bestScore) <= 1) {
            bestCandidates.push(m);
          }
        }

        return bestCandidates[Math.floor(Math.random() * bestCandidates.length)] || legalMoves[0];
      }

      // Depth 2-3 tiers (Club, Expert, Master, Grandmaster): Virtual Alpha-Beta Minimax
      const vBoard = cloneBoardForAI(boardState);
      const orderedRoot = orderMovesForAI(
        legalMoves.map((m) => ({ ...m })),
        vBoard
      );
      const ctx = {
        nodes: 0,
        maxNodes: cfg.maxNodes,
        deadline: performance.now() + cfg.maxThinkMs
      };

      let bestScore = -Infinity;
      let bestMoves = [];
      let alpha = -Infinity;
      const beta = Infinity;

      for (const m of orderedRoot) {
        const undo = applyVirtualMove(vBoard, m);
        let score = alphaBetaSearch(vBoard, cfg.depth - 1, alpha, beta, false, oppColor, color, cfg, ctx);
        if (isKingInCheck(oppColor, vBoard)) {
          score += cfg.checkBonus * 0.35;
        }
        undoVirtualMove(vBoard, undo);

        score += (Math.random() - 0.5) * cfg.jitter;

        if (score > bestScore + 0.5) {
          bestScore = score;
          bestMoves = [m];
        } else if (Math.abs(score - bestScore) <= 0.5) {
          bestMoves.push(m);
        }
        if (score > alpha) alpha = score;
        if (ctx.nodes >= ctx.maxNodes || performance.now() > ctx.deadline) break;
      }

      return bestMoves[Math.floor(Math.random() * bestMoves.length)] || orderedRoot[0];
    }

    function triggerAIMoveNow() {
      if (reviewingHistoryIndex !== null) {
        exitHistoryReview(false);
      }
      if (isAnimatingMove || gameOver) return false;
      if (gameMode === 'auto' && autoPaused) return false;
      const chosen = chooseSmartAIMove(currentTurn);
      if (!chosen) return false;
      return executeChessMove(chosen.fromR, chosen.fromC, chosen.toR, chosen.toC);
    }

    function maybeScheduleAIMove() {
      if (aiTimer) {
        clearTimeout(aiTimer);
        aiTimer = null;
      }
      if (gameOver || isAnimatingMove || preMoveHighlightTask) return;
      if (scriptedGameActive) return;
      if (!aiAutoPlay || gameMode === 'multi') return;
      if (gameMode === 'auto' && autoPaused) return;
      // Save battery: do not queue AI moves while the tab is hidden; resumed on visibilitychange
      if (document.hidden) return;

      const isAuto = gameMode === 'auto';
      const aiColor = playerColor === 'w' ? 'b' : 'w';
      if (!isAuto && currentTurn !== aiColor) return;

      const baseDelay = getSideAiProfile(currentTurn).thinkDelayMs || 540;
      const delayMs = isAuto
        ? baseDelay * (AUTO_SPEED_MULTIPLIER[autoSpeed] || 1)
        : baseDelay;
      aiTimer = setTimeout(() => {
        aiTimer = null;
        if (document.hidden) return;
        if (
          !scriptedGameActive &&
          !isAnimatingMove &&
          !gameOver &&
          (isAuto || currentTurn === aiColor)
        ) {
          triggerAIMoveNow();
        }
      }, delayMs);
    }

    document.addEventListener('visibilitychange', () => {
      if (!document.hidden) maybeScheduleAIMove();
    });

    // =========================================================================
    // Feature 3 (3a, 3b, 3c): Chess Notation Parser & Step-Through Choreography
    // =========================================================================
    function createInitialVirtualBoard() {
      const b = Array.from({ length: 8 }, () => Array(8).fill(null));
      const backRow = ['rook', 'knight', 'bishop', 'queen', 'king', 'bishop', 'knight', 'rook'];
      for (let c = 0; c < 8; c++) {
        b[7][c] = { type: backRow[c], color: 'w', hasMoved: false };
        b[6][c] = { type: 'pawn', color: 'w', hasMoved: false };
        b[1][c] = { type: 'pawn', color: 'b', hasMoved: false };
        b[0][c] = { type: backRow[c], color: 'b', hasMoved: false };
      }
      return b;
    }

    function getVirtualLegalMovesForSquare(r, c, vBoard) {
      const piece = vBoard[r][c];
      if (!piece) return [];
      const pseudo = getPseudoMovesForPiece(r, c, vBoard);
      const legal = [];
      for (const m of pseudo) {
        const savedTarget = vBoard[m.r][m.c];
        vBoard[m.r][m.c] = piece;
        vBoard[r][c] = null;
        const inCheck = isKingInCheck(piece.color, vBoard);
        vBoard[r][c] = piece;
        vBoard[m.r][m.c] = savedTarget;
        if (!inCheck) legal.push(m);
      }
      return legal;
    }

    function parseNotationToMoves(notationText) {
      const cleaned = String(notationText || '')
        .replace(/\[[^\]]*\]/g, ' ')
        .replace(/\{[^}]*\}/g, ' ')
        .replace(/;[^\n]*/g, ' ')
        .replace(/\([^)]*\)/g, ' ');

      const rawTokens = cleaned
        .split(/\s+/)
        .map((t) => t.replace(/^\d+\.+/g, '').trim())
        .filter((t) => t && !/^(1-0|0-1|1\/2-1\/2|\*|\d+\.?)$/.test(t));

      const vBoard = createInitialVirtualBoard();
      let turn = 'w';
      const parsedMoves = [];
      const promoMap = { q: 'queen', r: 'rook', b: 'bishop', n: 'knight' };
      const sanPieceMap = { N: 'knight', B: 'bishop', R: 'rook', Q: 'queen', K: 'king', P: 'pawn' };

      for (const rawTok of rawTokens) {
        let tok = rawTok.replace(/[+#!?]+$/g, '');
        if (!tok) continue;

        let matched = null;

        // 1. Castling (O-O / 0-0 / O-O-O / 0-0-0)
        if (/^(O-O-O|0-0-0|O-O|0-0)$/i.test(tok)) {
          const isQueenside = tok.length >= 5;
          const kr = turn === 'w' ? 7 : 0;
          const fromC = 4;
          const toC = isQueenside ? 2 : 6;
          if (vBoard[kr][fromC] && vBoard[kr][fromC].type === 'king') {
            matched = {
              fromR: kr,
              fromC,
              toR: kr,
              toC,
              pieceType: 'king',
              capture: false,
              promotion: null,
              castling: isQueenside ? 'q' : 'k'
            };
          }
        }

        // 2. Coordinate / UCI notation (e.g. e2e4, e2-e4, e4xd5, g1f3, e7e8q)
        if (!matched) {
          const uciMatch = tok.match(/^([a-h])([1-8])[-x]?([a-h])([1-8])(?:=?([qrbnQRBN]))?$/);
          if (uciMatch) {
            const fromC = uciMatch[1].charCodeAt(0) - 97;
            const fromR = 8 - parseInt(uciMatch[2], 10);
            const toC = uciMatch[3].charCodeAt(0) - 97;
            const toR = 8 - parseInt(uciMatch[4], 10);
            const promoChar = uciMatch[5] ? uciMatch[5].toLowerCase() : null;
            const p = vBoard[fromR]?.[fromC];
            if (p && p.color === turn) {
              matched = {
                fromR,
                fromC,
                toR,
                toC,
                pieceType: p.type,
                capture: Boolean(vBoard[toR]?.[toC]),
                promotion: promoChar ? promoMap[promoChar] : null
              };
            }
          }
        }

        // 3. Standard Algebraic Notation (SAN: e4, exd5, Nf3, Nc6, Bc4, Qxd5, Nbd7, R1e2, e8=Q)
        if (!matched) {
          let promotion = null;
          const promoEq = tok.match(/=([QRBNqrbn])$/);
          if (promoEq) {
            promotion = promoMap[promoEq[1].toLowerCase()] || 'queen';
            tok = tok.slice(0, -2);
          }

          let pieceType = 'pawn';
          let rest = tok;
          if (/^[NBRQK]/.test(rest)) {
            pieceType = sanPieceMap[rest[0]];
            rest = rest.slice(1);
          } else if (/^P/.test(rest)) {
            pieceType = 'pawn';
            rest = rest.slice(1);
          }

          const destMatch = rest.match(/([a-h])([1-8])$/);
          if (destMatch) {
            const toC = destMatch[1].charCodeAt(0) - 97;
            const toR = 8 - parseInt(destMatch[2], 10);
            const prefix = rest.slice(0, rest.length - 2).replace(/x/g, '');

            let disambigC = null;
            let disambigR = null;
            for (const ch of prefix) {
              if (ch >= 'a' && ch <= 'h') disambigC = ch.charCodeAt(0) - 97;
              else if (ch >= '1' && ch <= '8') disambigR = 8 - parseInt(ch, 10);
            }

            const candidates = [];
            for (let r = 0; r < 8; r++) {
              for (let c = 0; c < 8; c++) {
                const p = vBoard[r][c];
                if (!p || p.color !== turn || p.type !== pieceType) continue;
                if (disambigC !== null && c !== disambigC) continue;
                if (disambigR !== null && r !== disambigR) continue;
                const legals = getVirtualLegalMovesForSquare(r, c, vBoard);
                const hit = legals.find((m) => m.r === toR && m.c === toC);
                if (hit) {
                  candidates.push({
                    fromR: r,
                    fromC: c,
                    toR,
                    toC,
                    pieceType,
                    capture: Boolean(hit.capture || vBoard[toR][toC]),
                    promotion
                  });
                }
              }
            }
            if (candidates.length > 0) {
              matched = candidates[0];
            }
          }
        }

        if (!matched) {
          console.warn('Could not parse notation token:', rawTok);
          break;
        }

        const movingPiece = vBoard[matched.fromR][matched.fromC];
        vBoard[matched.fromR][matched.fromC] = null;
        if (matched.castling) {
          const kr = matched.fromR;
          if (matched.castling === 'k') {
            vBoard[kr][5] = vBoard[kr][7];
            vBoard[kr][7] = null;
          } else {
            vBoard[kr][3] = vBoard[kr][0];
            vBoard[kr][0] = null;
          }
        }
        const finalType =
          matched.promotion ||
          (movingPiece.type === 'pawn' && (matched.toR === 0 || matched.toR === 7)
            ? 'queen'
            : movingPiece.type);
        vBoard[matched.toR][matched.toC] = {
          type: finalType,
          color: turn,
          hasMoved: true
        };

        parsedMoves.push({
          index: parsedMoves.length,
          ply: parsedMoves.length + 1,
          moveNumber: Math.floor(parsedMoves.length / 2) + 1,
          color: turn,
          san: rawTok,
          fromR: matched.fromR,
          fromC: matched.fromC,
          toR: matched.toR,
          toC: matched.toC,
          pieceType: matched.pieceType,
          capture: matched.capture,
          promotion: matched.promotion || 'queen'
        });

        turn = turn === 'w' ? 'b' : 'w';
      }

      return parsedMoves;
    }

    function updateScriptBarUI() {
      const label = document.getElementById('script-step-label');
      const statusMsg = document.getElementById('script-status-msg');
      const prevBtn = document.getElementById('btn-script-prev');
      const nextBtn = document.getElementById('btn-script-next');

      const total = scriptMoves.length;
      if (label) {
        if (total === 0) {
          label.textContent = t('script.step', { n: moveHistory.length });
        } else if (scriptDeviated) {
          label.textContent = t('script.takeover', { n: moveHistory.length });
        } else if (scriptCursor < total) {
          const nextSan = scriptMoves[scriptCursor].san;
          label.textContent = t('script.progress', { cur: scriptCursor, total, next: nextSan });
        } else {
          label.textContent = t('script.done', { total });
        }
      }
      if (prevBtn) {
        prevBtn.disabled = moveHistory.length === 0 && !preMoveHighlightTask && !isAnimatingMove;
      }
      if (nextBtn) {
        nextBtn.disabled = gameOver || (!scriptDeviated && total > 0 && scriptCursor >= total && !preMoveHighlightTask);
      }
      if (statusMsg && total > 0) {
        if (scriptDeviated) {
          statusMsg.textContent = t('script.takeoverMsg', { n: moveHistory.length });
        } else {
          statusMsg.textContent = t('script.loaded', { total, cur: scriptCursor });
        }
      }
    }

    const DEFAULT_DIRECTOR_NOTATION =
      '1. e4 d5 2. exd5 Qxd5 3. Nc3 Qd8 4. d4 c6 5. Bc4 h6 6. Nf3 Bg4 7. Bxf7+ Kxf7 8. Ne5+ Ke8 9. Qxg4 Nf6 10. Qg6#';

    function loadNotationScript(notationStr, options = {}) {
      const parsed = parseNotationToMoves(notationStr);
      scriptMoves = parsed;
      scriptCursor = 0;
      scriptDeviated = false;
      scriptedGameActive = parsed.length > 0;
      const inputEl = document.getElementById('input-notation');
      if (inputEl && notationStr) {
        inputEl.value = notationStr;
      }
      resetChessBoard(Boolean(options.orientCamera), true);
      updateScriptBarUI();
      return {
        ok: parsed.length > 0,
        count: parsed.length,
        moves: parsed
      };
    }

    function completeCurrentMoveImmediately() {
      if (preMoveHighlightTask) {
        const mv = preMoveHighlightTask.move;
        const fromScriptFlag = Boolean(preMoveHighlightTask.fromScript);
        preMoveHighlightTask = null;
        executeChessMove(mv.fromR, mv.fromC, mv.toR, mv.toC, { fromScript: fromScriptFlag });
      }
      let safety = 0;
      while (activeMoveTweens.length > 0 && safety < 200) {
        safety++;
        for (let i = activeMoveTweens.length - 1; i >= 0; i--) {
          const done = activeMoveTweens[i](0.05);
          if (done) activeMoveTweens.splice(i, 1);
        }
      }
    }

    function isScriptMoveLegalOnCurrentBoard(mv) {
      if (!mv) return false;
      const piece = boardState[mv.fromR]?.[mv.fromC];
      if (!piece || piece.color !== currentTurn) return false;
      const destPiece = boardState[mv.toR]?.[mv.toC];
      if (destPiece && destPiece.color === piece.color) return false;
      const legals = getLegalMovesForPiece(mv.fromR, mv.fromC);
      return legals.some((m) => m.r === mv.toR && m.c === mv.toC);
    }

    function stepScriptForward() {
      if (gameOver) return false;

      // If a move animation or pre-move highlight is currently running, finish it cleanly before advancing
      if (isAnimatingMove || preMoveHighlightTask) {
        completeCurrentMoveImmediately();
        if (gameOver) return false;
        if (!scriptDeviated && scriptMoves.length > 0 && scriptCursor >= scriptMoves.length) return false;
      }

      // If no notation script has been loaded yet and no moves have been played, parse the default script in #input-notation
      if (scriptMoves.length === 0 && moveHistory.length === 0) {
        const defaultPgn =
          document.getElementById('input-notation')?.value || DEFAULT_DIRECTOR_NOTATION;
        loadNotationScript(defaultPgn, { orientCamera: false });
      }

      if (aiTimer) {
        clearTimeout(aiTimer);
        aiTimer = null;
      }

      // Determine whether the next scripted move is still valid on the current board
      let nextMove = null;
      let isFromScript = false;
      if (!scriptDeviated && scriptCursor < scriptMoves.length) {
        const candidate = scriptMoves[scriptCursor];
        if (isScriptMoveLegalOnCurrentBoard(candidate)) {
          nextMove = candidate;
          isFromScript = true;
          scriptedGameActive = true;
        } else {
          scriptDeviated = true;
          scriptedGameActive = false;
        }
      }

      // If the user took over and deviated from the script, Next ] cleanly executes a smart legal move for currentTurn
      if (!nextMove) {
        if (!scriptDeviated && scriptMoves.length > 0 && scriptCursor >= scriptMoves.length) {
          return false;
        }
        const aiFallback = chooseSmartAIMove(currentTurn);
        if (!aiFallback) return false;
        nextMove = {
          fromR: aiFallback.fromR,
          fromC: aiFallback.fromC,
          toR: aiFallback.toR,
          toC: aiFallback.toC,
          color: currentTurn
        };
        isFromScript = false;
      }

      const chkHighlight = document.getElementById('chk-premove-highlight');
      const chkBoth = document.getElementById('chk-premove-both');
      const showPreHighlight = chkHighlight ? chkHighlight.checked : true;
      const highlightBothSides = chkBoth ? chkBoth.checked : false;

      // Feature 3c: When triggering moves for the player's side (or both sides if toggled),
      // first show selecting the piece and its legal destination squares before executing the move!
      if (showPreHighlight && (nextMove.color === playerColor || highlightBothSides)) {
        selectedSquare = { r: nextMove.fromR, c: nextMove.fromC };
        validMoves = getLegalMovesForPiece(nextMove.fromR, nextMove.fromC);
        showSquareHighlights(nextMove.fromR, nextMove.fromC, validMoves);
        preMoveHighlightTask = {
          move: nextMove,
          fromScript: isFromScript,
          elapsedSim: 0,
          startWallMs: performance.now(),
          duration: 0.62
        };
        updateScriptBarUI();
        return true;
      }

      return executeChessMove(nextMove.fromR, nextMove.fromC, nextMove.toR, nextMove.toC, {
        fromScript: isFromScript
      });
    }

    function stepScriptBackward() {
      if (preMoveHighlightTask) {
        preMoveHighlightTask = null;
        clearSquareHighlights();
        selectedSquare = null;
        validMoves = [];
        updateScriptBarUI();
        return true;
      }

      if (moveHistory.length === 0) {
        return false;
      }

      const lastEntry = moveHistory.pop();
      reviewingHistoryIndex = null;
      liveReviewBackupSnapshot = null;
      focusedHistoryIndex = moveHistory.length > 0 ? moveHistory.length - 1 : null;
      restoreBoardSnapshot(lastEntry.snapshot);
      notifyMoveHistoryUI();
      return true;
    }

    // =========================================================================
    // Feature 1: Toggle All On-Screen UI Off/On for Clean Cinematic Recording
    // =========================================================================
    function toggleUI(forceHidden) {
      const shouldHide =
        typeof forceHidden === 'boolean'
          ? forceHidden
          : !document.body.classList.contains('cinematic-ui-hidden');
      document.body.classList.toggle('cinematic-ui-hidden', shouldHide);
      const btnHide = document.getElementById('btn-hide-ui');
      if (btnHide) {
        btnHide.textContent = shouldHide ? t('actions.showUI') : t('actions.hideUI');
      }
      return shouldHide;
    }

    // =========================================================================
    // Feature 4: Video-Game Style WASD + R/F Translation & Arrow-Key Rotation
    // with Configurable Speed (Default 10%) & Smooth Ease-In / Ease-Out
    // =========================================================================
    const heldCameraKeys = new Set();
    const CAM_MOVE_KEY_CODES = new Set([
      'KeyW',
      'KeyA',
      'KeyS',
      'KeyD',
      'KeyR',
      'KeyF',
      'ArrowUp',
      'ArrowDown',
      'ArrowLeft',
      'ArrowRight'
    ]);
    let cameraKeySpeedPct = 35;
    let cameraRotSpeedPct = 35;
    const keyMoveVelocity = new THREE.Vector3(0, 0, 0);
    const keyRotVelocity = { yaw: 0, pitch: 0 };

    function setCameraKeySpeedPercent(pct) {
      const clamped = Math.max(1, Math.min(200, Math.round(Number(pct) || 10)));
      cameraKeySpeedPct = clamped;
      const sliderEl = document.getElementById('input-cam-speed');
      const valEl = document.getElementById('cam-speed-val');
      if (sliderEl && Number(sliderEl.value) !== clamped) {
        sliderEl.value = String(clamped);
      }
      if (valEl) {
        valEl.textContent = `${clamped}%`;
      }
      return cameraKeySpeedPct;
    }

    function setCameraRotSpeedPercent(pct) {
      const clamped = Math.max(1, Math.min(200, Math.round(Number(pct) || 10)));
      cameraRotSpeedPct = clamped;
      const sliderEl = document.getElementById('input-rot-speed');
      const valEl = document.getElementById('rot-speed-val');
      if (sliderEl && Number(sliderEl.value) !== clamped) {
        sliderEl.value = String(clamped);
      }
      if (valEl) {
        valEl.textContent = `${clamped}%`;
      }
      return cameraRotSpeedPct;
    }

    const camSpeedSliderEl = document.getElementById('input-cam-speed');
    if (camSpeedSliderEl) {
      camSpeedSliderEl.addEventListener('input', (e) => {
        setCameraKeySpeedPercent(e.target.value);
      });
      camSpeedSliderEl.addEventListener('change', (e) => {
        setCameraKeySpeedPercent(e.target.value);
      });
    }

    const rotSpeedSliderEl = document.getElementById('input-rot-speed');
    if (rotSpeedSliderEl) {
      rotSpeedSliderEl.addEventListener('input', (e) => {
        setCameraRotSpeedPercent(e.target.value);
      });
      rotSpeedSliderEl.addEventListener('change', (e) => {
        setCameraRotSpeedPercent(e.target.value);
      });
    }

    function isTypingInInput(el) {
      if (!el) return false;
      const tag = (el.tagName || '').toUpperCase();
      if (tag === 'TEXTAREA' || el.isContentEditable) return true;
      if (tag === 'INPUT') {
        const type = (el.type || '').toLowerCase();
        return type !== 'range' && type !== 'checkbox' && type !== 'button';
      }
      return false;
    }

    window.addEventListener('keydown', (e) => {
      if (isTypingInInput(document.activeElement)) return;
      if (e.ctrlKey || e.metaKey || e.altKey) return;

      if (CAM_MOVE_KEY_CODES.has(e.code)) {
        e.preventDefault();
        heldCameraKeys.add(e.code);
        return;
      }

      if (e.code === 'KeyH' || e.code === 'KeyU') {
        e.preventDefault();
        toggleUI();
      }

      if (e.code === 'KeyP' && gameMode === 'auto') {
        e.preventDefault();
        setAutoPaused(!autoPaused);
      }

      if (e.code === 'Digit1' || e.code === 'Numpad1') {
        e.preventDefault();
        setCameraPreset('player');
      } else if (e.code === 'Digit2' || e.code === 'Numpad2') {
        e.preventDefault();
        setCameraPreset('top');
      } else if (e.code === 'Digit3' || e.code === 'Numpad3') {
        e.preventDefault();
        setCameraPreset('side');
      } else if (e.code === 'Digit4' || e.code === 'Numpad4') {
        e.preventDefault();
        setCameraPreset('wide');
      }

      if (e.code === 'BracketLeft' && scriptedGameActive) {
        e.preventDefault();
        stepScriptBackward();
      } else if (e.code === 'BracketRight' && scriptedGameActive) {
        e.preventDefault();
        stepScriptForward();
      }
    });

    window.addEventListener('keyup', (e) => {
      if (CAM_MOVE_KEY_CODES.has(e.code)) {
        heldCameraKeys.delete(e.code);
      }
    });

    window.addEventListener('blur', () => {
      heldCameraKeys.clear();
    });

    // =========================================================================
    // Feature 7: Checkmate Rigged King Fall-Over Animation & Cathedral Overlay
    // =========================================================================
    function spawnKingFallImpact(worldPos, color) {
      if (!effectsEnabled) return;
      const mat = color === 'w' ? whitePieceMat : blackPieceMat;
      for (let i = 0; i < 18; i++) {
        const sz = 0.015 + Math.random() * 0.028;
        const geo = new THREE.DodecahedronGeometry(sz, 0);
        const frag = new THREE.Mesh(geo, mat);
        frag.position.set(
          worldPos.x + (Math.random() - 0.5) * 0.14,
          BOARD_SURFACE_Y + 0.04 + Math.random() * 0.10,
          worldPos.z + (Math.random() - 0.5) * 0.14
        );
        frag.castShadow = true;
        scene.add(frag);
        shatterDebris.push({
          mesh: frag,
          vel: new THREE.Vector3(
            (Math.random() - 0.5) * 1.45,
            0.65 + Math.random() * 1.25,
            (Math.random() - 0.5) * 1.45
          ),
          rotVel: new THREE.Vector3(
            Math.random() * 8,
            Math.random() * 8,
            Math.random() * 8
          ),
          life: 1.65
        });
      }
      impactFlashLight.position.set(worldPos.x, BOARD_SURFACE_Y + 0.35, worldPos.z);
      impactFlashLight.intensity = 6.2;
    }

    function showCheckmateBanner(winnerColor, defeatedColor) {
      const overlay = document.getElementById('checkmate-overlay');
      const crownEl = document.getElementById('checkmate-crown');
      const titleEl = document.getElementById('checkmate-title');
      const subEl = document.getElementById('checkmate-subtitle');

      const winnerName = winnerColor === 'w' ? t('status.sideWhite') : t('status.sideBlack');
      const defeatedName = defeatedColor === 'w' ? t('status.sideWhite') : t('status.sideBlack');

      if (crownEl) crownEl.textContent = winnerColor === 'w' ? '♔' : '♚';
      if (titleEl) titleEl.textContent = t('checkmate.title');
      if (subEl) {
        subEl.textContent = t('checkmate.subtitle', { winner: winnerName, defeated: defeatedName });
      }
      drawState.active = false;
      drawState.reason = null;
      const replayBtn = document.getElementById('btn-checkmate-replay');
      if (replayBtn) replayBtn.style.display = '';
      if (overlay) {
        overlay.classList.add('visible');
      }
      checkmateState.bannerVisible = true;
    }

    function showDrawBanner(reason) {
      const overlay = document.getElementById('checkmate-overlay');
      const crownEl = document.getElementById('checkmate-crown');
      const titleEl = document.getElementById('checkmate-title');
      const subEl = document.getElementById('checkmate-subtitle');
      const replayBtn = document.getElementById('btn-checkmate-replay');

      drawState.active = true;
      drawState.reason = reason;
      if (crownEl) crownEl.textContent = '½';
      if (titleEl) titleEl.textContent = t('draw.title');
      if (subEl) {
        subEl.textContent =
          reason === 'stalemate'
            ? t('draw.stalemateSub', {
                side: currentTurn === 'w' ? t('status.sideWhite') : t('status.sideBlack')
              })
            : t('draw.materialSub');
      }
      if (replayBtn) replayBtn.style.display = 'none';
      if (overlay) overlay.classList.add('visible');
      checkmateState.bannerVisible = true;
    }

    function isInsufficientMaterial() {
      const minors = [];
      for (let r = 0; r < 8; r++) {
        for (let c = 0; c < 8; c++) {
          const p = boardState[r][c];
          if (!p || p.type === 'king') continue;
          if (p.type === 'pawn' || p.type === 'rook' || p.type === 'queen') return false;
          minors.push({ type: p.type, color: p.color, sq: (r + c) % 2 });
        }
      }
      if (minors.length <= 1) return true; // K vs K, K+B vs K, K+N vs K
      if (
        minors.length === 2 &&
        minors[0].type === 'bishop' &&
        minors[1].type === 'bishop' &&
        minors[0].color !== minors[1].color &&
        minors[0].sq === minors[1].sq
      ) {
        return true; // same-color-square bishops cannot mate
      }
      return false;
    }

    function triggerCheckmateSequence(defeatedColor = currentTurn, winnerColor = null) {
      const actualWinner = winnerColor || (defeatedColor === 'w' ? 'b' : 'w');

      // Find the defeated King on the board
      let kingPiece = null;
      let kingR = -1;
      let kingC = -1;
      for (let r = 0; r < 8; r++) {
        for (let c = 0; c < 8; c++) {
          const p = boardState[r][c];
          if (p && p.type === 'king' && p.color === defeatedColor) {
            kingPiece = p;
            kingR = r;
            kingC = c;
            break;
          }
        }
      }

      checkmateState.active = true;
      checkmateState.defeatedColor = defeatedColor;
      checkmateState.winnerColor = actualWinner;
      checkmateState.kingFallAngleDeg = 0;
      checkmateState.phase = 'stagger';

      if (!kingPiece || !kingPiece.mesh) {
        showCheckmateBanner(actualWinner, defeatedColor);
        return false;
      }

      // Find the checkmating attacker piece so the King falls away from the blow or into the clearest open square
      let attackerPos = null;
      if (moveHistory.length > 0) {
        const lastMv = moveHistory[moveHistory.length - 1].move;
        if (lastMv) {
          attackerPos = boardToWorld(lastMv.toR, lastMv.toC);
        }
      }
      if (!attackerPos) {
        for (let r = 0; r < 8; r++) {
          for (let c = 0; c < 8; c++) {
            const p = boardState[r][c];
            if (p && p.color === actualWinner) {
              const moves = getPseudoMovesForPiece(r, c, boardState);
              if (moves.some((m) => m.r === kingR && m.c === kingC)) {
                attackerPos = boardToWorld(r, c);
                break;
              }
            }
          }
        }
      }

      const homePos = boardToWorld(kingR, kingC);
      const forwardDirZ = defeatedColor === 'b' ? 1 : -1;

      // Evaluate 16 candidate fall directions around the King to pick the clearest open path on the board
      let bestDirX = 0.24;
      let bestDirZ = forwardDirZ * 0.97;
      let bestScore = -Infinity;

      const awayFromAttacker = attackerPos
        ? new THREE.Vector2(homePos.x - attackerPos.x, homePos.z - attackerPos.z).normalize()
        : new THREE.Vector2(0.25, forwardDirZ).normalize();

      for (let i = 0; i < 16; i++) {
        const ang = (i / 16) * Math.PI * 2;
        const dx = Math.cos(ang);
        const dz = Math.sin(ang);

        // Check where the King's crown (0.50m from base) lands in board coordinates
        const tipWorldX = homePos.x + dx * 0.44;
        const tipWorldZ = homePos.z + dz * 0.44;
        const tipC = Math.round(tipWorldX / BOARD_SQ_SIZE + 3.5);
        const tipR = Math.round(tipWorldZ / BOARD_SQ_SIZE + 3.5);

        let score = 0;
        // Prefer staying inside the 8x8 board surface
        if (tipR >= 0 && tipR < 8 && tipC >= 0 && tipC < 8) {
          score += 40;
          const occ = boardState[tipR]?.[tipC];
          if (!occ) {
            score += 65; // Open square for the fallen King's body & crown!
          } else if (occ !== kingPiece) {
            score -= 50;
          }
        } else {
          score -= 35;
        }

        // Prefer falling away from the attacker's blow or forward-diagonally toward the center
        score += (dx * awayFromAttacker.x + dz * awayFromAttacker.y) * 18;
        score += dz * forwardDirZ * 14;

        if (score > bestScore) {
          bestScore = score;
          bestDirX = dx;
          bestDirZ = dz;
        }
      }

      const fallLen = Math.hypot(bestDirX, bestDirZ) || 1;
      const fallDirX = bestDirX / fallLen;
      const fallDirZ = bestDirZ / fallLen;

      // Highlight the defeated King's square with a crimson-and-gold Checkmate ring
      clearSquareHighlights();
      const outerRingGeo = new THREE.RingGeometry(0.135, 0.175, 36);
      outerRingGeo.rotateX(-Math.PI / 2);
      const outerRingMat = new THREE.MeshBasicMaterial({ color: 0xff5277, side: THREE.DoubleSide });
      const outerRing = new THREE.Mesh(outerRingGeo, outerRingMat);
      outerRing.position.set(homePos.x, BOARD_SURFACE_Y + 0.012, homePos.z);
      squareHighlightsGroup.add(outerRing);

      const innerRingGeo = new THREE.RingGeometry(0.10, 0.125, 36);
      innerRingGeo.rotateX(-Math.PI / 2);
      const innerRingMat = new THREE.MeshBasicMaterial({ color: 0x7ce8ff, side: THREE.DoubleSide });
      const innerRing = new THREE.Mesh(innerRingGeo, innerRingMat);
      innerRing.position.set(homePos.x, BOARD_SURFACE_Y + 0.014, homePos.z);
      squareHighlightsGroup.add(innerRing);

      // Pause the King's idle mixer so its stone statue mesh pivots cleanly as a rigid monument
      if (kingPiece.currentAction) {
        kingPiece.currentAction.paused = true;
      }

      // Face the King toward the checkmating attacker (or forward) before toppling
      const baseYaw = attackerPos
        ? Math.atan2(attackerPos.x - homePos.x, attackerPos.z - homePos.z)
        : (defeatedColor === 'w' ? Math.PI : 0);
      const qBaseFacing = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), baseYaw);
      // Right-handed horizontal axis perpendicular to fallDir so +angle pitches the King's crown toward (fallDirX, 0, fallDirZ)
      const tiltAxis = new THREE.Vector3(fallDirZ, 0, -fallDirX).normalize();
      const qTilt = new THREE.Quaternion();

      // Smoothly frame the checkmate on the board if the user isn't manually flying the camera with WASD
      if (heldCameraKeys.size === 0) {
        const camSideX = homePos.x >= 0 ? -1.35 : 1.35;
        const camSideZ = homePos.z + forwardDirZ * 1.45;
        smoothCameraTo(
          new THREE.Vector3(homePos.x + camSideX, BOARD_SURFACE_Y + 1.15, camSideZ),
          new THREE.Vector3(
            homePos.x + fallDirX * 0.22,
            BOARD_SURFACE_Y + 0.18,
            homePos.z + fallDirZ * 0.22
          ),
          0.95
        );
      }

      const RIM_RADIUS = 0.135;    // Pedestal bottom rim radius so the lower edge stays grounded on the board
      const MAX_FALL_RAD = 1.50;   // 86 degrees: King lies fallen on its side across the board tiles
      const tStagger = 0.36;
      const tImpact = 1.12;
      const tTotal = 1.82;

      let elapsed = 0;
      let impactTriggered = false;
      let bannerShown = false;

      function applyKingTopplePose(thetaRad, shudderRoll = 0) {
        const clampedTheta = Math.max(-0.15, Math.min(1.55, thetaRad));
        checkmateState.kingFallAngleDeg = Number(((clampedTheta * 180) / Math.PI).toFixed(1));

        const px = homePos.x + fallDirX * RIM_RADIUS * (1 - Math.cos(clampedTheta));
        const py = BOARD_SURFACE_Y + RIM_RADIUS * Math.sin(Math.max(0, clampedTheta));
        const pz = homePos.z + fallDirZ * RIM_RADIUS * (1 - Math.cos(clampedTheta));
        kingPiece.mesh.position.set(px, py, pz);

        qTilt.setFromAxisAngle(tiltAxis, clampedTheta);
        if (Math.abs(shudderRoll) > 1e-4) {
          const qShudder = new THREE.Quaternion().setFromAxisAngle(
            new THREE.Vector3(fallDirX, 0, fallDirZ),
            shudderRoll
          );
          qTilt.multiply(qShudder);
        }
        kingPiece.mesh.quaternion.copy(qTilt).multiply(qBaseFacing);
      }

      function stepKingFall(dt) {
        if (!checkmateState.active || !kingPiece.mesh) return true;
        elapsed += dt;

        if (!bannerShown && elapsed >= 0.48) {
          bannerShown = true;
          showCheckmateBanner(actualWinner, defeatedColor);
        }

        if (elapsed <= tStagger) {
          // Phase 1: Royal Stagger & Tremor as the checkmate blow echoes through the King statue
          checkmateState.phase = 'stagger';
          const u = elapsed / tStagger;
          const shudder = Math.sin(u * Math.PI * 6) * 0.065 * (1 - u * 0.3);
          const initialLean = u * u * 0.12;
          applyKingTopplePose(initialLean, shudder);
        } else if (elapsed <= tImpact) {
          // Phase 2: Accelerating Gravity Topple around the stone pedestal rim (0.12 rad -> 1.50 rad = 86 deg)
          checkmateState.phase = 'topple';
          const u = Math.min(1, (elapsed - tStagger) / (tImpact - tStagger));
          const gravCurve = Math.pow(u, 2.25);
          const theta = 0.12 + (MAX_FALL_RAD - 0.12) * gravCurve;
          applyKingTopplePose(theta, 0);
        } else {
          // Phase 3: Heavy Stone Impact, Crown Shard Burst & Damped Restitution Bounce
          checkmateState.phase = 'impact';
          if (!impactTriggered) {
            impactTriggered = true;
            const crownImpactPos = new THREE.Vector3(
              homePos.x + fallDirX * 0.45,
              BOARD_SURFACE_Y,
              homePos.z + fallDirZ * 0.45
            );
            spawnKingFallImpact(crownImpactPos, defeatedColor);
          }

          const uBounce = Math.min(1, (elapsed - tImpact) / (tTotal - tImpact));
          const bounceAmp = 0.13 * Math.pow(1 - uBounce, 1.85);
          const theta = MAX_FALL_RAD - Math.abs(Math.sin(uBounce * Math.PI * 2.0)) * bounceAmp;
          applyKingTopplePose(theta, 0);

          // Subtle damped camera tremor when the heavy stone King crashes onto the altar board
          if (elapsed <= tImpact + 0.28) {
            const sProg = (elapsed - tImpact) / 0.28;
            const decay = (1 - sProg) * (1 - sProg);
            camera.position.y += Math.cos(sProg * Math.PI * 8) * 0.022 * decay;
          }
        }

        if (elapsed >= tTotal) {
          applyKingTopplePose(MAX_FALL_RAD, 0);
          checkmateState.phase = 'fallen';
          if (!bannerShown) {
            showCheckmateBanner(actualWinner, defeatedColor);
          }
          return true;
        }
        return false;
      }

      activeMoveTweens.push(stepKingFall);
      return true;
    }

    // =========================================================================
    // UI & Turn Status Updates
    // =========================================================================
    function updateTurnUI() {
      const turnDot = document.getElementById('turn-dot');
      const turnText = document.getElementById('turn-text');
      const modeBadge = document.getElementById('mode-badge');
      const btnAiMove = document.getElementById('btn-ai-move');
      const btnSideToggle = document.getElementById('btn-side-toggle');
      const roomPill = document.getElementById('room-pill');
      const capturedTray = document.getElementById('captured-tray');

      turnDot.className = 'turn-dot' + (currentTurn === 'b' ? ' black' : '');

      const legalMoves = getAllLegalMoves(currentTurn);
      const inCheck = isKingInCheck(currentTurn, boardState);

      if (legalMoves.length === 0) {
        gameOver = true;
        if (inCheck) {
          const winnerSide = currentTurn === 'w' ? 'b' : 'w';
          if (turnText) {
            turnText.textContent = t('status.checkmateWon', {
              winner: winnerSide === 'w' ? t('status.sideWhite') : t('status.sideBlack')
            });
          }
          if (!checkmateState.active) {
            triggerCheckmateSequence(currentTurn, currentTurn === 'w' ? 'b' : 'w');
          }
        } else {
          if (turnText) {
            turnText.textContent = t('status.stalemate');
          }
          if (reviewingHistoryIndex === null && !checkmateState.bannerVisible && !drawState.active) {
            showDrawBanner('stalemate');
          }
        }
      } else if (isInsufficientMaterial()) {
        gameOver = true;
        if (turnText) {
          turnText.textContent = t('status.drawMaterial');
        }
        if (reviewingHistoryIndex === null && !checkmateState.bannerVisible && !drawState.active) {
          showDrawBanner('material');
        }
      } else {
        const turnLabel = currentTurn === 'w' ? t('status.turnWhite') : t('status.turnBlack');
        const aiColor = playerColor === 'w' ? 'b' : 'w';
        const isAiTurn =
          !scriptedGameActive &&
          (gameMode === 'auto' || (gameMode === 'single' && currentTurn === aiColor));
        if (turnText) {
          if (inCheck) {
            turnText.textContent = turnLabel + t('status.check');
          } else if (gameMode === 'auto' && autoPaused) {
            turnText.textContent = turnLabel + ' — ' + t('status.autoPaused');
          } else if (isAiTurn) {
            turnText.textContent = turnLabel + t('status.aiThinking');
          } else {
            turnText.textContent = turnLabel;
          }
        }
      }

      if (modeBadge) {
        modeBadge.textContent =
          gameMode === 'auto'
            ? t('status.modeAuto')
            : playerColor === 'w'
              ? t('status.modeWhite')
              : t('status.modeBlack');
      }
      if (btnAiMove) {
        btnAiMove.style.display = gameMode === 'auto' ? 'none' : 'inline-flex';
      }
      if (btnSideToggle) {
        btnSideToggle.style.display = gameMode === 'auto' ? 'none' : 'inline-flex';
        btnSideToggle.textContent = playerColor === 'w' ? t('status.sideToBlack') : t('status.sideToWhite');
      }
      if (roomPill) {
        roomPill.style.display = 'none';
      }

      if (capturedTray) {
        if (capturedByWhite > 0 || capturedByBlack > 0) {
          capturedTray.textContent = t('status.captured', { w: capturedByWhite, b: capturedByBlack });
        } else {
          capturedTray.textContent = '';
        }
      }
      if (typeof updateScriptBarUI === 'function') updateScriptBarUI();
    }

    // =========================================================================
    // Raycasting & Board Interaction
    // =========================================================================
    const raycaster = new THREE.Raycaster();
    const pointer = new THREE.Vector2();
    let pointerDownPos = { x: 0, y: 0 };

    renderer.domElement.addEventListener('pointerdown', (e) => {
      pointerDownPos = { x: e.clientX, y: e.clientY };
    });

    renderer.domElement.addEventListener('pointerup', (e) => {
      const moveDist = Math.hypot(e.clientX - pointerDownPos.x, e.clientY - pointerDownPos.y);
      if (moveDist > 6) return;
      if (reviewingHistoryIndex !== null) return;
      if (isAnimatingMove || gameOver) return;

      // Auto (AI vs AI) is spectator-only: no manual piece selection.
      if (gameMode === 'auto') return;
      // Enforce turn ownership in Multiplayer, and in Single Player only block while AI auto-move timer is actively pending
      if (gameMode === 'multi' && currentTurn !== playerColor) return;
      if (!scriptedGameActive && gameMode === 'single' && currentTurn !== playerColor && aiTimer !== null) return;

      const rect = renderer.domElement.getBoundingClientRect();
      pointer.x = ((e.clientX - rect.left) / rect.width) * 2 - 1;
      pointer.y = -((e.clientY - rect.top) / rect.height) * 2 + 1;

      raycaster.setFromCamera(pointer, camera);

      const pieceMeshes = [];
      for (let r = 0; r < 8; r++) {
        for (let c = 0; c < 8; c++) {
          if (boardState[r][c] && boardState[r][c].mesh) {
            pieceMeshes.push(boardState[r][c].mesh);
          }
        }
      }

      const hits = raycaster.intersectObjects([...pieceMeshes, ...boardSquareMeshes], true);
      if (hits.length === 0) {
        if (preMoveHighlightTask) preMoveHighlightTask = null;
        clearSquareHighlights();
        selectedSquare = null;
        validMoves = [];
        return;
      }

      let clickedR = -1;
      let clickedC = -1;
      let obj = hits[0].object;
      while (obj) {
        if (obj.userData && obj.userData.piece) {
          clickedR = obj.userData.piece.r;
          clickedC = obj.userData.piece.c;
          break;
        }
        if (obj.userData && obj.userData.isSquare) {
          clickedR = obj.userData.r;
          clickedC = obj.userData.c;
          break;
        }
        obj = obj.parent;
      }

      if (clickedR === -1) return;

      // Cancel any pending scripted pre-move highlight timer when the user manually interacts with the board
      if (preMoveHighlightTask) {
        preMoveHighlightTask = null;
      }

      if (selectedSquare) {
        const move = validMoves.find(
          (m) =>
            (m.r === clickedR && m.c === clickedC) ||
            (m.castle && m.r === clickedR && m.rookFromC === clickedC)
        );
        if (move) {
          executeChessMove(selectedSquare.r, selectedSquare.c, move.r, move.c);
          return;
        }
      }

      const clickedPiece = boardState[clickedR][clickedC];
      if (clickedPiece && clickedPiece.color === currentTurn) {
        selectedSquare = { r: clickedR, c: clickedC };
        validMoves = getLegalMovesForPiece(clickedR, clickedC);
        showSquareHighlights(clickedR, clickedC, validMoves);
      } else {
        clearSquareHighlights();
        selectedSquare = null;
        validMoves = [];
      }
    });

    // =========================================================================
    // Multiplayer Room Synchronization (Same-Origin API + Static Site Fallback)
    // =========================================================================
    const CLOUD_MP_API_BASE = '';
    const isStaticHost =
      window.location.hostname.includes('zipline') ||
      window.location.hostname.includes('github.io') ||
      window.location.protocol === 'file:';

    let staticBroadcastChannel = null;
    try {
      if (typeof BroadcastChannel !== 'undefined') {
        staticBroadcastChannel = new BroadcastChannel('wizard_chess_mp_channel');
        staticBroadcastChannel.onmessage = (ev) => {
          const msg = ev.data;
          if (msg && msg.type === 'room_state' && msg.room && msg.room.code === roomCode) {
            applyRemoteRoomState(msg.room);
          }
        };
      }
    } catch (e) {}

    window.addEventListener('storage', (ev) => {
      if (ev.key === `wizard_chess_room_${roomCode}` && ev.newValue) {
        try {
          applyRemoteRoomState(JSON.parse(ev.newValue));
        } catch (e) {}
      }
    });

    function getStaticRoom(code) {
      try {
        const raw = readStorage(`wizard_chess_room_${code}`);
        return raw ? JSON.parse(raw) : null;
      } catch (e) {
        return null;
      }
    }

    function saveAndBroadcastStaticRoom(room) {
      try {
        writeStorage(`wizard_chess_room_${room.code}`, JSON.stringify(room));
      } catch (e) {}
      try {
        if (staticBroadcastChannel) {
          staticBroadcastChannel.postMessage({ type: 'room_state', room });
        }
      } catch (e) {}
    }

    function ensurePlayerToken() {
      if (!playerToken) {
        playerToken = 'tok_' + Math.random().toString(36).slice(2, 12) + Date.now().toString(36);
        try {
          writeStorage('wizard_chess_token', playerToken);
        } catch (e) {}
      }
      return playerToken;
    }

    async function mpApiRequest(apiPath, options = {}) {
      const bases = isStaticHost
        ? (CLOUD_MP_API_BASE ? [CLOUD_MP_API_BASE] : [])
        : (CLOUD_MP_API_BASE ? ['', CLOUD_MP_API_BASE] : ['']);
      for (const base of bases) {
        try {
          const res = await fetch(`${base}${apiPath}`, options);
          if (res.ok) {
            const ct = res.headers.get('content-type') || '';
            if (ct.includes('application/json')) {
              return await res.json();
            }
          }
        } catch (e) {}
      }
      return null;
    }

    async function sendMultiplayerMove(movePayload) {
      if (!roomCode) return;
      // 1. Update static local/BroadcastChannel room store immediately
      const stRoom = getStaticRoom(roomCode);
      if (stRoom) {
        stRoom.moves = stRoom.moves || [];
        stRoom.moves.push({
          seq: stRoom.moves.length + 1,
          color: movePayload.color,
          from: movePayload.from,
          to: movePayload.to,
          promotion: movePayload.promotion || 'queen',
          ts: Date.now()
        });
        stRoom.turn = movePayload.color === 'w' ? 'b' : 'w';
        stRoom.updatedAt = Date.now();
        saveAndBroadcastStaticRoom(stRoom);
      }
      // 2. Also broadcast to cloud/local room API if reachable
      await mpApiRequest(`/api/rooms/${roomCode}/move`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(movePayload)
      });
    }

    function stopMultiplayerSync() {
      if (roomEventSource) {
        roomEventSource.close();
        roomEventSource = null;
      }
      if (roomPollTimer) {
        clearInterval(roomPollTimer);
        roomPollTimer = null;
      }
    }

    function applyRemoteRoomState(room) {
      if (!room) return;
      const statusEl = document.getElementById('hud-room-status');
      const bothReady = room.whiteJoined && room.blackJoined;
      if (statusEl) {
        statusEl.textContent = bothReady ? t('mp.connected') : t('mp.waiting');
      }
      const mpMsg = document.getElementById('mp-status-msg');
      if (mpMsg && roomCode) {
        mpMsg.textContent = bothReady
          ? t('mp.roomReady', { code: room.code })
          : t('mp.roomWaiting', { code: room.code });
      }

      if (room.resetCount > appliedResetCount) {
        appliedResetCount = room.resetCount;
        appliedMoveSeq = 0;
        resetChessBoard(false);
      }

      if (Array.isArray(room.moves) && room.moves.length > appliedMoveSeq) {
        const tryApplyNext = () => {
          if (isAnimatingMove) {
            setTimeout(tryApplyNext, 120);
            return;
          }
          if (appliedMoveSeq >= room.moves.length) return;
          const nextMove = room.moves[appliedMoveSeq];
          appliedMoveSeq = nextMove.seq || (appliedMoveSeq + 1);
          const pieceAtFrom = boardState[nextMove.from.r]?.[nextMove.from.c];
          if (pieceAtFrom) {
            executeChessMove(
              nextMove.from.r,
              nextMove.from.c,
              nextMove.to.r,
              nextMove.to.c,
              { fromRemote: true }
            );
          }
          if (appliedMoveSeq < room.moves.length) {
            setTimeout(tryApplyNext, 250);
          }
        };
        tryApplyNext();
      }
    }

    function startMultiplayerSync(code) {
      stopMultiplayerSync();
      roomCode = code;

      if (!isStaticHost) {
        try {
          roomEventSource = new EventSource(`/api/rooms/${code}/events`);
          roomEventSource.onmessage = (ev) => {
            try {
              const data = JSON.parse(ev.data);
              if (data.room) applyRemoteRoomState(data.room);
            } catch (e) {}
          };
        } catch (e) {}
      }

      roomPollTimer = setInterval(async () => {
        if (gameMode !== 'multi' || !roomCode) return;
        const data = await mpApiRequest(
          `/api/rooms/${roomCode}/state?playerToken=${encodeURIComponent(playerToken)}`
        );
        if (data && data.ok && data.room) {
          saveAndBroadcastStaticRoom(data.room);
          applyRemoteRoomState(data.room);
          return;
        }
        const stRoom = getStaticRoom(roomCode);
        if (stRoom) {
          applyRemoteRoomState(stRoom);
        }
      }, 1500);
    }

    async function createMultiplayerRoom(preferredColor) {
      const mpMsg = document.getElementById('mp-status-msg');
      mpMsg.textContent = t('mp.creatingRoom');
      ensurePlayerToken();

      let data = await mpApiRequest('/api/rooms/create', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ preferredColor, playerToken })
      });

      // Pure static fallback if neither local nor remote server is reachable
      if (!data || !data.ok) {
        const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
        let genCode = '';
        for (let i = 0; i < 4; i++) {
          genCode += chars[Math.floor(Math.random() * chars.length)];
        }
        const side = preferredColor === 'b' ? 'b' : 'w';
        const staticRoom = {
          code: genCode,
          status: 'waiting',
          whiteJoined: side === 'w',
          blackJoined: side === 'b',
          turn: 'w',
          moves: [],
          resetCount: 0,
          updatedAt: Date.now()
        };
        saveAndBroadcastStaticRoom(staticRoom);
        data = {
          ok: true,
          code: genCode,
          color: side,
          playerToken,
          room: staticRoom
        };
      } else if (data.room) {
        saveAndBroadcastStaticRoom(data.room);
      }

      playerToken = data.playerToken;
      try {
        writeStorage('wizard_chess_token', playerToken);
      } catch (e) {}
      scriptedGameActive = false;
      gameMode = 'multi';
      playerColor = data.color;
      roomCode = data.code;
      appliedMoveSeq = 0;
      appliedResetCount = data.room.resetCount || 0;

      document.getElementById('modal-room-code').textContent = roomCode;
      document.getElementById('room-created-panel').style.display = 'block';

      resetChessBoard(true);
      startMultiplayerSync(roomCode);
      applyRemoteRoomState(data.room);
      window.history.replaceState({}, '', `?room=${roomCode}`);
    }

    async function joinMultiplayerRoom(codeInput) {
      const code = String(codeInput || '').trim().toUpperCase();
      const mpMsg = document.getElementById('mp-status-msg');
      if (!code) {
        mpMsg.textContent = t('mp.enterCode');
        return false;
      }
      mpMsg.textContent = t('mp.joiningRoom', { code });
      ensurePlayerToken();

      let data = await mpApiRequest('/api/rooms/join', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ code, playerToken })
      });

      if (!data || !data.ok) {
        let stRoom = getStaticRoom(code);
        if (!stRoom) {
          stRoom = {
            code,
            status: 'playing',
            whiteJoined: true,
            blackJoined: true,
            turn: 'w',
            moves: [],
            resetCount: 0,
            updatedAt: Date.now()
          };
        } else {
          if (!stRoom.whiteJoined) stRoom.whiteJoined = true;
          else if (!stRoom.blackJoined) stRoom.blackJoined = true;
          stRoom.status = stRoom.whiteJoined && stRoom.blackJoined ? 'playing' : 'waiting';
          stRoom.updatedAt = Date.now();
        }
        const assignedColor = !stRoom.blackJoined ? 'w' : 'b';
        saveAndBroadcastStaticRoom(stRoom);
        data = {
          ok: true,
          code,
          color: assignedColor,
          playerToken,
          room: stRoom
        };
      } else if (data.room) {
        saveAndBroadcastStaticRoom(data.room);
      }

      playerToken = data.playerToken;
      try {
        writeStorage('wizard_chess_token', playerToken);
      } catch (e) {}
      scriptedGameActive = false;
      gameMode = 'multi';
      playerColor = data.color;
      roomCode = data.code;
      appliedMoveSeq = 0;
      appliedResetCount = data.room.resetCount || 0;

      resetChessBoard(true);
      startMultiplayerSync(roomCode);
      applyRemoteRoomState(data.room);
      window.history.replaceState({}, '', `?room=${roomCode}`);
      closeLobbyModal();
      return true;
    }

    // =========================================================================
    // Camera Presets & HUD Controls
    // =========================================================================
    const camButtons = [
      'btn-cam-player',
      'btn-cam-top',
      'btn-cam-side',
      'btn-cam-wide'
    ];

    function setActiveCamButton(activeId) {
      for (const id of camButtons) {
        const el = document.getElementById(id);
        if (el) {
          el.classList.toggle('active', id === activeId);
          el.setAttribute('aria-pressed', id === activeId ? 'true' : 'false');
        }
      }
    }

    let playerCamSide = 'w';     // toggles 'w' (White) <-> 'b' (Black) on repeat click of Player Cam
    let overheadCamSide = 'w';   // toggles 'w' (White) <-> 'b' (Black) on repeat click of Overhead
    let sideCamSide = 'east';    // toggles 'east' (+X) <-> 'west' (-X) on repeat click of Side
    let cathedralWideSide = 'north'; // toggles 'north' (Rose Window) <-> 'south' (Narthex Triptych) on repeat click of Cathedral

    function setCameraPose(posArr, targetArr) {
      activeCamTransition = null;
      if (Array.isArray(posArr) && posArr.length === 3) {
        camera.position.set(posArr[0], posArr[1], posArr[2]);
      }
      if (Array.isArray(targetArr) && targetArr.length === 3) {
        orbitControls.target.set(targetArr[0], targetArr[1], targetArr[2]);
      }
      enforceCathedralBoundsAndSolidColumns(null, camera.position, orbitControls.target);
      flushOrbitControlsDamping();
    }

    function setCameraPreset(preset) {
      if (preset === 'player') {
        const wasPlayerActive = document.getElementById('btn-cam-player')?.classList.contains('active');
        if (wasPlayerActive) {
          playerCamSide = playerCamSide === 'w' ? 'b' : 'w';
        } else {
          playerCamSide = playerColor === 'b' ? 'b' : 'w';
        }
        setActiveCamButton('btn-cam-player');
        setCameraForSide(playerCamSide, false);
      } else if (preset === 'top') {
        const wasTopActive = document.getElementById('btn-cam-top')?.classList.contains('active');
        if (wasTopActive) {
          overheadCamSide = overheadCamSide === 'w' ? 'b' : 'w';
        } else {
          overheadCamSide = playerColor === 'b' ? 'b' : 'w';
        }
        setActiveCamButton('btn-cam-top');
        const zSign = overheadCamSide === 'b' ? -1 : 1;
        smoothCameraTo(new THREE.Vector3(0, 6.85, zSign * 3.65), new THREE.Vector3(0, 0.78, 0), 0.75);
      } else if (preset === 'side') {
        const wasSideActive = document.getElementById('btn-cam-side')?.classList.contains('active');
        if (wasSideActive) {
          sideCamSide = sideCamSide === 'east' ? 'west' : 'east';
        } else {
          sideCamSide = 'east';
        }
        setActiveCamButton('btn-cam-side');
        const xSign = sideCamSide === 'west' ? -1 : 1;
        smoothCameraTo(new THREE.Vector3(xSign * 2.85, 1.85, 0), new THREE.Vector3(0, 0.84, 0), 0.75);
      } else if (preset === 'wide') {
        const wasWideActive = document.getElementById('btn-cam-wide')?.classList.contains('active');
        if (wasWideActive) {
          cathedralWideSide = cathedralWideSide === 'north' ? 'south' : 'north';
        } else {
          cathedralWideSide = playerColor === 'b' ? 'south' : 'north';
        }
        setActiveCamButton('btn-cam-wide');
        if (cathedralWideSide === 'south') {
          // Black's wide Cathedral perspective looking South toward the Narthex Triptych (chessboard centered in frame)
          smoothCameraTo(new THREE.Vector3(0, 2.55, -6.65), new THREE.Vector3(0, 1.95, 2.50), 0.85);
        } else {
          // White's wide Cathedral perspective looking North toward the Rose Window (chessboard centered in frame)
          smoothCameraTo(new THREE.Vector3(0, 2.55, 6.65), new THREE.Vector3(0, 1.95, -2.50), 0.85);
        }
      } else if (preset === 'white_backdrop') {
        smoothCameraTo(new THREE.Vector3(0, 2.35, -3.10), new THREE.Vector3(0, 2.20, 8.50), 0.85);
      } else if (preset === 'vaults') {
        smoothCameraTo(new THREE.Vector3(-1.60, 2.65, 3.20), new THREE.Vector3(2.20, 7.60, -9.50), 0.85);
      } else if (preset === 'side_windows') {
        smoothCameraTo(new THREE.Vector3(-1.40, 2.30, 0.60), new THREE.Vector3(5.20, 4.10, -5.80), 0.85);
      } else if (preset === 'back_windows') {
        smoothCameraTo(new THREE.Vector3(0, 3.40, -7.80), new THREE.Vector3(0, 4.60, -18.10), 0.85);
      } else if (preset === 'rear_windows') {
        smoothCameraTo(new THREE.Vector3(0, 3.40, 7.80), new THREE.Vector3(0, 4.60, 18.10), 0.85);
      }
    }

    document.getElementById('btn-cam-player')?.addEventListener('click', () => setCameraPreset('player'));
    document.getElementById('btn-cam-top')?.addEventListener('click', () => setCameraPreset('top'));
    document.getElementById('btn-cam-side')?.addEventListener('click', () => setCameraPreset('side'));
    document.getElementById('btn-cam-wide')?.addEventListener('click', () => setCameraPreset('wide'));
    document.getElementById('btn-scene-castle')?.addEventListener('click', () => setSceneMode('castle'));
    document.getElementById('btn-scene-star')?.addEventListener('click', () => setSceneMode('starfield'));
    document.getElementById('btn-hide-ui')?.addEventListener('click', () => toggleUI());

    document.getElementById('btn-script-modal')?.addEventListener('click', () => openLobbyModal('script'));
    document.getElementById('btn-script-prev')?.addEventListener('click', () => stepScriptBackward());
    document.getElementById('btn-script-next')?.addEventListener('click', () => stepScriptForward());

    document.getElementById('btn-ai-move')?.addEventListener('click', () => {
      if (gameMode === 'auto') return;
      triggerAIMoveNow();
    });

    document.getElementById('btn-side-toggle')?.addEventListener('click', () => {
      if (gameMode !== 'single') return;
      playerColor = playerColor === 'w' ? 'b' : 'w';
      resetChessBoard(true, scriptedGameActive);
    });

    document.getElementById('btn-reset')?.addEventListener('click', async () => {
      if (gameMode === 'multi' && roomCode) {
        const stRoom = getStaticRoom(roomCode);
        if (stRoom) {
          stRoom.moves = [];
          stRoom.turn = 'w';
          stRoom.resetCount = (stRoom.resetCount || 0) + 1;
          stRoom.updatedAt = Date.now();
          saveAndBroadcastStaticRoom(stRoom);
          applyRemoteRoomState(stRoom);
        }
        await mpApiRequest(`/api/rooms/${roomCode}/reset`, { method: 'POST' });
      } else {
        resetChessBoard(true, false);
      }
    });

    // =========================================================================
    // Lobby & Director Script Modal Interactions
    // =========================================================================
    const lobbyModal = document.getElementById('lobby-modal');
    let selectedSpColor = 'w';
    let selectedMpColor = 'w';

    function openLobbyModal(tab = null) {
      lobbyModal?.classList.add('open');
      if (tab === 'multi') switchLobbyTab('multi');
      else if (tab === 'script') switchLobbyTab('script');
      else if (tab === 'single') switchLobbyTab('single');
    }

    function closeLobbyModal() {
      lobbyModal?.classList.remove('open');
    }

    function switchLobbyTab(tab) {
      const isSingle = tab === 'single';
      const isMulti = tab === 'multi';
      const isScript = tab === 'script';
      document.getElementById('tab-single').classList.toggle('active', isSingle);
      document.getElementById('tab-multi').classList.toggle('active', isMulti);
      document.getElementById('tab-script').classList.toggle('active', isScript);
      document.getElementById('panel-single').style.display = isSingle ? 'block' : 'none';
      document.getElementById('panel-multi').style.display = isMulti ? 'block' : 'none';
      document.getElementById('panel-script').style.display = isScript ? 'block' : 'none';
    }

    document.getElementById('btn-lobby')?.addEventListener('click', () => openLobbyModal());
    document.getElementById('btn-close-lobby')?.addEventListener('click', closeLobbyModal);
    document.getElementById('tab-single')?.addEventListener('click', () => switchLobbyTab('single'));
    document.getElementById('tab-multi')?.addEventListener('click', () => switchLobbyTab('multi'));
    document.getElementById('tab-script')?.addEventListener('click', () => switchLobbyTab('script'));

    document.getElementById('btn-preset-scandi')?.addEventListener('click', () => {
      document.getElementById('input-notation').value = DEFAULT_DIRECTOR_NOTATION;
    });
    document.getElementById('btn-preset-italian')?.addEventListener('click', () => {
      document.getElementById('input-notation').value =
        '1. e4 e5 2. Nf3 Nc6 3. Bc4 Bc5 4. c3 Nf6 5. d4 exd4 6. cxd4 Bb4+';
    });
    document.getElementById('btn-preset-scholar')?.addEventListener('click', () => {
      document.getElementById('input-notation').value =
        '1. e4 e5 2. Bc4 Nc6 3. Qh5 Nf6 4. Qxf7#';
    });

    document.getElementById('btn-load-notation')?.addEventListener('click', () => {
      const val = document.getElementById('input-notation').value;
      const res = loadNotationScript(val, { orientCamera: false });
      if (res.ok) {
        closeLobbyModal();
      } else {
        document.getElementById('script-status-msg').textContent =
          t('mp.invalidNotation');
      }
    });

    document.getElementById('pick-sp-white')?.addEventListener('click', () => {
      selectedSpColor = 'w';
      document.getElementById('pick-sp-white').classList.add('selected');
      document.getElementById('pick-sp-black').classList.remove('selected');
    });
    document.getElementById('pick-sp-black')?.addEventListener('click', () => {
      selectedSpColor = 'b';
      document.getElementById('pick-sp-black').classList.add('selected');
      document.getElementById('pick-sp-white').classList.remove('selected');
    });

    document.getElementById('btn-start-single')?.addEventListener('click', () => {
      stopMultiplayerSync();
      scriptedGameActive = false;
      gameMode = 'single';
      roomCode = null;
      playerColor = selectedSpColor;
      window.history.replaceState({}, '', window.location.pathname);
      closeLobbyModal();
      resetChessBoard(true);
    });

    document.getElementById('pick-mp-white')?.addEventListener('click', () => {
      selectedMpColor = 'w';
      document.getElementById('pick-mp-white').classList.add('selected');
      document.getElementById('pick-mp-black').classList.remove('selected');
    });
    document.getElementById('pick-mp-black')?.addEventListener('click', () => {
      selectedMpColor = 'b';
      document.getElementById('pick-mp-black').classList.add('selected');
      document.getElementById('pick-mp-white').classList.remove('selected');
    });

    document.getElementById('btn-create-room')?.addEventListener('click', () => {
      createMultiplayerRoom(selectedMpColor);
    });

    document.getElementById('btn-enter-created-room')?.addEventListener('click', () => {
      closeLobbyModal();
    });

    document.getElementById('btn-copy-code')?.addEventListener('click', () => {
      if (!roomCode) return;
      navigator.clipboard?.writeText(roomCode);
      document.getElementById('mp-status-msg').textContent = t('mp.copiedCode', { code: roomCode });
    });

    document.getElementById('btn-copy-link')?.addEventListener('click', () => {
      if (!roomCode) return;
      const inviteUrl = `${window.location.origin}${window.location.pathname}?room=${roomCode}`;
      navigator.clipboard?.writeText(inviteUrl);
      document.getElementById('mp-status-msg').textContent = t('mp.copiedLink');
    });

    document.getElementById('room-pill')?.addEventListener('click', () => {
      openLobbyModal('multi');
    });

    document.getElementById('btn-join-room')?.addEventListener('click', () => {
      const val = document.getElementById('input-room-code').value;
      joinMultiplayerRoom(val);
    });

    document.getElementById('input-room-code')?.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') {
        joinMultiplayerRoom(e.target.value);
      }
    });

    document.getElementById('btn-checkmate-stepback')?.addEventListener('click', () => {
      stepScriptBackward();
    });
    document.getElementById('btn-checkmate-replay')?.addEventListener('click', () => {
      const defCol = checkmateState.defeatedColor || currentTurn;
      const winCol = checkmateState.winnerColor || (defCol === 'w' ? 'b' : 'w');
      triggerCheckmateSequence(defCol, winCol);
    });
    document.getElementById('btn-checkmate-newgame')?.addEventListener('click', () => {
      resetChessBoard(true, false);
    });
    document.getElementById('btn-checkmate-dismiss')?.addEventListener('click', () => {
      const overlay = document.getElementById('checkmate-overlay');
      if (overlay) overlay.classList.remove('visible');
      checkmateState.bannerVisible = false;
    });

    // =========================================================================
    // Localization refresh & programmatic language switch
    // =========================================================================
    function refreshLocalizedUI() {
      updateTurnUI();
      if (typeof updateScriptBarUI === 'function') updateScriptBarUI();
      const btnHide = document.getElementById('btn-hide-ui');
      if (btnHide) {
        btnHide.textContent = document.body.classList.contains('cinematic-ui-hidden')
          ? t('actions.showUI')
          : t('actions.hideUI');
      }
      if (checkmateState.bannerVisible && checkmateState.winnerColor && checkmateState.defeatedColor) {
        showCheckmateBanner(checkmateState.winnerColor, checkmateState.defeatedColor);
      } else if (checkmateState.bannerVisible && drawState.active) {
        showDrawBanner(drawState.reason);
      }
      try {
        window.dispatchEvent(new CustomEvent('wizardchess:aidifficultychange', { detail: getAIDifficulty() }));
      } catch (err) {}
      notifyMoveHistoryUI();
    }

    function setLanguage(lang) {
      currentLang = isSupportedLang(lang) ? lang : DEFAULT_LANG;
      persistLanguage(currentLang);
      for (const entry of moveHistory) entry.insight = null;
      refreshLocalizedUI();
      try {
        window.dispatchEvent(new CustomEvent('wizardchess:languagechange', { detail: { lang: currentLang } }));
      } catch (err) {}
      return getLanguage();
    }

    // =========================================================================
    // Programmatic API for Automated Verification & Camera Inspection
    // =========================================================================
    window.wizardChess = {
      setCameraPreset,
      setCameraPose,
      setCameraLook: setCameraPose,
      setCameraKeySpeedPercent,
      setCameraRotSpeedPercent,
      setWallStoneLook,
      nextWallStoneLook,
      prevWallStoneLook,
      setFloorStoneLook,
      nextFloorStoneLook,
      prevFloorStoneLook,
      WALL_STONE_LOOKS,
      FLOOR_STONE_LOOKS,
      holdCameraKey: (code, down = true) => {
        if (down) heldCameraKeys.add(code);
        else heldCameraKeys.delete(code);
      },
      executeChessMove,
      triggerAIMoveNow,
      resetChessBoard,
      openLobbyModal,
      closeLobbyModal,
      toggleUI,
      setLanguage,
      getLanguage,
      LANGUAGES,
      setEffectsEnabled,
      getEffectsEnabled,
      setSceneMode,
      getSceneMode,
      setQualityLevel,
      getQualityLevel,
      QUALITY_LEVELS,
      get AI_DIFFICULTY_LEVELS() {
        return AI_DIFFICULTY_LEVELS.map((lvl) => ({
          id: lvl.id,
          tier: lvl.tier,
          elo: lvl.elo,
          ...aiLevelStrings(lvl.id)
        }));
      },
      setAIDifficulty,
      getAIDifficulty,
      setAutoPlayMode,
      getAutoPlayState,
      setSideAIDifficulty,
      setAutoSpeed,
      setAutoPaused,
      getMoveHistory,
      inspectHistoryMove,
      exitHistoryReview,
      analyzeHistoryMove,
      loadNotation: (pgn, opts) => loadNotationScript(pgn, opts),
      stepScriptForward,
      stepScriptBackward,
      triggerCheckmateSequence,
      testColumnCollisionSlide: (startArr, endArr, steps = 20) => {
        activeCamTransition = null;
        camera.position.set(startArr[0], startArr[1], startArr[2]);
        const path = [];
        for (let i = 1; i <= steps; i++) {
          const u = i / steps;
          const prev = camera.position.clone();
          camera.position.set(
            startArr[0] + (endArr[0] - startArr[0]) * u,
            startArr[1] + (endArr[1] - startArr[1]) * u,
            startArr[2] + (endArr[2] - startArr[2]) * u
          );
          enforceCathedralBoundsAndSolidColumns(prev, camera.position, orbitControls.target);
          path.push(camera.position.toArray().map((v) => Number(v.toFixed(3))));
        }
        renderer.render(scene, camera);
        return path;
      },
      setSinglePlayerSide: (color) => {
        stopMultiplayerSync();
        scriptedGameActive = false;
        gameMode = 'single';
        playerColor = color === 'b' ? 'b' : 'w';
        resetChessBoard(true);
      },
      setupCustomScenario: (pieces, turn = 'w') => {
        stopMultiplayerSync();
        if (aiTimer) {
          clearTimeout(aiTimer);
          aiTimer = null;
        }
        activeMoveTweens.length = 0;
        isAnimatingMove = false;
        gameOver = false;
        scriptedGameActive = false;
        scriptDeviated = false;
        preMoveHighlightTask = null;
        clearCheckmateSequence();
        clearSquareHighlights();
        clearAllPieces();
        for (const p of pieces) {
          const inst = instantiatePiece(p.type, p.color, p.r, p.c);
          inst.hasMoved = Boolean(p.hasMoved);
          boardState[p.r][p.c] = inst;
        }
        currentTurn = turn;
        moveHistory = [];
        reviewingHistoryIndex = null;
        liveReviewBackupSnapshot = null;
        focusedHistoryIndex = null;
        updateTurnUI();
        notifyMoveHistoryUI();
        renderer.render(scene, camera);
      },
      triggerDemoCapture: () => {
        // Set up an immediate pawn capture (e4 x d5) and execute it
        resetChessBoard(true);
        // Move White e2->e4 and Black d7->d5 immediately on boardState, then animate White e4xd5
        const wp = boardState[6][4];
        boardState[6][4] = null;
        boardState[4][4] = wp;
        wp.r = 4; wp.c = 4;
        wp.mesh.position.copy(boardToWorld(4, 4));

        const bp = boardState[1][3];
        boardState[1][3] = null;
        boardState[3][3] = bp;
        bp.r = 3; bp.c = 3;
        bp.mesh.position.copy(boardToWorld(3, 3));

        currentTurn = 'w';
        return executeChessMove(4, 4, 3, 3);
      },
      getState: () => ({
        gameMode,
        whiteAiId,
        blackAiId,
        autoSpeed,
        autoPaused,
        scriptedGameActive,
        scriptDeviated,
        scriptMovesCount: scriptMoves.length,
        scriptCursor,
        moveHistoryCount: moveHistory.length,
        preMoveHighlightActive: Boolean(preMoveHighlightTask),
        selectedSquare,
        validMovesCount: validMoves.length,
        highlightMeshCount: squareHighlightsGroup.children.length,
        uiHidden: document.body.classList.contains('cinematic-ui-hidden'),
        playerColor,
        currentTurn,
        roomCode,
        isAnimatingMove,
        gameOver,
        effectsEnabled,
        sceneMode,
        quality: qualityLevel,
        cathedralVisible: cathedralRoot ? cathedralRoot.visible : null,
        cathedralLoaded,
        cathedralError,
        starfieldVisible: starfieldGroup.visible,
        starfieldBodies: {
          galaxies: (starfieldGroup.userData.galaxies || []).length,
          meteors: (starfieldGroup.userData.meteors || []).length,
          comets: (starfieldGroup.userData.comets || []).length,
          activeMeteors: (starfieldGroup.userData.meteors || []).filter((m) => m.active).length,
          stars: starfieldGroup.userData.preset?.stars ?? null,
          nebulae: starfieldGroup.userData.preset?.nebulae ?? null,
          detail: Boolean(starfieldGroup.userData.preset?.detail),
          farStars: starfieldGroup.userData.preset?.farStars ?? 0,
          ultraFarStars: starfieldGroup.userData.preset?.ultraFarStars ?? 0,
          clusters: (starfieldGroup.userData.clusters || []).length,
          globulars: (starfieldGroup.userData.globulars || []).length,
          planets: (starfieldGroup.userData.planets || []).length,
          ringedPlanets: (starfieldGroup.userData.ringedPlanets || []).length,
          distantGalaxies: (starfieldGroup.userData.distantGalaxies || []).length,
          binaryStars: (starfieldGroup.userData.binaryStars || []).length,
          motes: starfieldGroup.userData.preset?.motes ?? 0,
          emissionNebulae: (starfieldGroup.userData.emissionNebulae || []).length,
          milkyWay: Boolean(starfieldGroup.userData.milkyWay),
          accretion: starfieldGroup.userData.preset?.accretion ?? 0,
          supernovae: (starfieldGroup.userData.supernovae || []).length,
          twinkles: (starfieldGroup.userData.twinkles || []).length,
          fireballs: (starfieldGroup.userData.meteors || []).filter((m) => m.fireball).length
        },
        reviewingHistoryIndex,
        checkmateState: { ...checkmateState },
        capturedByWhite,
        capturedByBlack,
        cameraPos: camera.position.toArray(),
        cameraTarget: orbitControls.target.toArray(),
        playerCamSide,
        overheadCamSide,
        sideCamSide,
        cathedralWideSide,
        cameraKeySpeedPct,
        cameraRotSpeedPct,
        wallStoneLookIndex: currentWallStoneLookIdx,
        wallStoneLookName: WALL_STONE_LOOKS[currentWallStoneLookIdx]?.name || '',
        floorStoneLookIndex: currentFloorStoneLookIdx,
        floorStoneLookName: FLOOR_STONE_LOOKS[currentFloorStoneLookIdx]?.name || '',
        floorMaterialRoughness: cathedralFloorMats[0]?.roughness ?? null,
        floorMaterialMetalness: cathedralFloorMats[0]?.metalness ?? null,
        keyMoveVelocity: keyMoveVelocity.toArray().map((v) => Number(v.toFixed(4))),
        keyRotVelocity: {
          yaw: Number(keyRotVelocity.yaw.toFixed(4)),
          pitch: Number(keyRotVelocity.pitch.toFixed(4))
        },
        cathedralBounds: CATHEDRAL_BOUNDS,
        solidColumnsCount: CATHEDRAL_SOLID_PILLARS.filter((p) => p.isColumn).length,
        brazierPillars: CATHEDRAL_SOLID_PILLARS.filter((p) => !p.isColumn),
        telemetry: cameraTelemetry
      }),
      captureScreenshot: async (filename) => {
        renderer.render(scene, camera);
        const outCanvas = document.createElement('canvas');
        outCanvas.width = renderer.domElement.width;
        outCanvas.height = renderer.domElement.height;
        const ctx = outCanvas.getContext('2d');
        ctx.drawImage(renderer.domElement, 0, 0);

        const scale = outCanvas.width / window.innerWidth;

        // Draw Gothic Cathedral Checkmate Banner if active
        if (checkmateState.bannerVisible) {
          ctx.save();
          ctx.scale(scale, scale);
          const bw = 560;
          const bh = 168;
          const bx = (window.innerWidth - bw) / 2;
          const by = 84;

          ctx.fillStyle = 'rgba(18, 18, 50, 0.94)';
          ctx.strokeStyle = 'rgba(77, 208, 225, 0.88)';
          ctx.lineWidth = 2;
          ctx.beginPath();
          ctx.roundRect(bx, by, bw, bh, 6);
          ctx.fill();
          ctx.stroke();

          ctx.strokeStyle = 'rgba(77, 208, 225, 0.38)';
          ctx.lineWidth = 1;
          ctx.beginPath();
          ctx.roundRect(bx + 6, by + 6, bw - 12, bh - 12, 4);
          ctx.stroke();

          ctx.textAlign = 'center';
          ctx.fillStyle = 'rgba(77, 208, 225, 0.88)';
          ctx.font = '600 12px Georgia, serif';
          ctx.fillText(t('checkmate.ornament'), window.innerWidth / 2, by + 28);

          ctx.fillStyle = '#7ce8ff';
          ctx.font = '26px serif';
          const crownChar = checkmateState.winnerColor === 'b' ? '♚' : '♔';
          ctx.fillText(crownChar, window.innerWidth / 2, by + 56);

          ctx.fillStyle = '#7ce8ff';
          ctx.font = 'bold 40px Georgia, serif';
          ctx.fillText(t('checkmate.title'), window.innerWidth / 2, by + 102);

          ctx.strokeStyle = 'rgba(77, 208, 225, 0.65)';
          ctx.beginPath();
          ctx.moveTo(bx + 90, by + 116);
          ctx.lineTo(bx + bw - 90, by + 116);
          ctx.stroke();

          const subTxt =
            document.getElementById('checkmate-subtitle')?.textContent ||
            t('checkmate.subtitle', { winner: t('status.sideWhite'), defeated: t('status.sideBlack') });
          ctx.fillStyle = '#eaf2ff';
          ctx.font = 'bold 14px Georgia, serif';
          ctx.fillText(subTxt, window.innerWidth / 2, by + 142);
          ctx.restore();
        }

        // Only draw HUD summary bar if UI is NOT hidden by cinematic mode
        if (!document.body.classList.contains('cinematic-ui-hidden')) {
          ctx.save();
          ctx.scale(scale, scale);
          ctx.fillStyle = 'rgba(18, 18, 50, 0.82)';
          ctx.strokeStyle = 'rgba(77, 208, 225, 0.45)';
          ctx.lineWidth = 1.5;
          ctx.beginPath();
          ctx.roundRect(16, 16, 520, 42, 10);
          ctx.fill();
          ctx.stroke();

          ctx.fillStyle = '#4dd0e1';
          ctx.font = 'bold 13px Inter, sans-serif';
          ctx.fillText(t('canvas.brand'), 30, 42);

          const turnStr = document.getElementById('turn-text')?.textContent || '';
          const modeStr = document.getElementById('mode-badge')?.textContent || '';
          ctx.fillStyle = '#eaf2ff';
          ctx.font = '600 13px Inter, sans-serif';
          ctx.fillText(`${turnStr}   |   ${modeStr}`, 155, 42);

          if (lobbyModal?.classList.contains('open')) {
            ctx.fillStyle = 'rgba(10, 14, 32, 0.72)';
            ctx.fillRect(0, 0, window.innerWidth, window.innerHeight);
            const cw = 440;
            const ch = 290;
            const cx = (window.innerWidth - cw) / 2;
            const cy = (window.innerHeight - ch) / 2;
            ctx.fillStyle = 'rgba(20, 24, 56, 0.96)';
            ctx.strokeStyle = '#4dd0e1';
            ctx.lineWidth = 2;
            ctx.beginPath();
            ctx.roundRect(cx, cy, cw, ch, 16);
            ctx.fill();
            ctx.stroke();

            ctx.fillStyle = '#4dd0e1';
            ctx.font = 'bold 18px Inter, sans-serif';
            ctx.fillText(t('canvas.lobbyTitle'), cx + 28, cy + 42);

            ctx.fillStyle = '#9aa0c0';
            ctx.font = '13px Inter, sans-serif';
            ctx.fillText(t('canvas.lobbyShare'), cx + 28, cy + 82);

            ctx.fillStyle = '#7ce8ff';
            ctx.font = 'bold 38px monospace';
            ctx.fillText(roomCode || '----', cx + 150, cy + 138);

            ctx.fillStyle = '#4dd0e1';
            ctx.font = '600 14px Inter, sans-serif';
            ctx.fillText(t('canvas.lobbyCreate'), cx + 42, cy + 195);

            ctx.fillStyle = '#eaf2ff';
            ctx.font = '13px Inter, sans-serif';
            ctx.fillText(t('canvas.lobbyHost', { side: playerColor === 'w' ? t('status.sideWhite') : t('status.sideBlack') }), cx + 48, cy + 240);
          }
          ctx.restore();
        }

        const dataUrl = outCanvas.toDataURL('image/png');
        const res = await fetch('/api/upload-screenshot', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ image: dataUrl, filename })
        });
        return res.json();
      }
    };

    window.wizardChess.stepBy = (seconds, steps = 24) => {
      const subDt = seconds / steps;
      for (let i = 0; i < steps; i++) {
        stepScene(subDt, false);
      }
      renderer.render(scene, camera);
    };

    // =========================================================================
    // Main Animation Loop
    // =========================================================================
    let elapsedTotal = 0;
    function stepScene(dt, doRender = true) {
      elapsedTotal += dt;
      const prevCamPos = camera.position.clone();

      for (const mixer of activeMixers) {
        mixer.update(dt);
      }

      // Feature 3c: Advance pre-move piece selection & valid-squares highlight beat before executing scripted move
      if (preMoveHighlightTask && !isAnimatingMove) {
        preMoveHighlightTask.elapsedSim += dt;
        const wallElapsed = (performance.now() - preMoveHighlightTask.startWallMs) / 1000;
        if (
          preMoveHighlightTask.elapsedSim >= preMoveHighlightTask.duration ||
          wallElapsed >= preMoveHighlightTask.duration
        ) {
          const mv = preMoveHighlightTask.move;
          const fromScriptFlag = Boolean(preMoveHighlightTask.fromScript);
          preMoveHighlightTask = null;
          executeChessMove(mv.fromR, mv.fromC, mv.toR, mv.toC, { fromScript: fromScriptFlag });
        }
      }

      for (let i = activeMoveTweens.length - 1; i >= 0; i--) {
        const done = activeMoveTweens[i](dt);
        if (done) activeMoveTweens.splice(i, 1);
      }

      // Feature 4: Video-game style WASD + R/F camera translation AND Arrow-key camera rotation
      // with separate UI-configurable Move Speed & Rot Speed (both default 10%) and smooth ease-in / ease-out velocity damping
      if (!isAnimatingMove) {
        const moveSpeedScale = cameraKeySpeedPct / 100;
        const rotSpeedScale = cameraRotSpeedPct / 100;
        const maxMoveSpeed = 3.2 * moveSpeedScale; // 0.32 m/s at default 10%
        const maxVertSpeed = 2.6 * moveSpeedScale; // 0.26 m/s at default 10%
        const maxRotSpeed = 1.2 * rotSpeedScale;   // 0.12 rad/s at default 10%

        const forward = new THREE.Vector3().subVectors(orbitControls.target, camera.position);
        forward.y = 0;
        if (forward.lengthSq() < 1e-6) {
          camera.getWorldDirection(forward);
          forward.y = 0;
        }
        forward.normalize();
        const right = new THREE.Vector3(-forward.z, 0, forward.x).normalize();

        const horizDir = new THREE.Vector3(0, 0, 0);
        if (heldCameraKeys.has('KeyW')) horizDir.add(forward);
        if (heldCameraKeys.has('KeyS')) horizDir.sub(forward);
        if (heldCameraKeys.has('KeyD')) horizDir.add(right);
        if (heldCameraKeys.has('KeyA')) horizDir.sub(right);
        if (horizDir.lengthSq() > 1e-6) horizDir.normalize();

        const desiredMoveVel = horizDir.multiplyScalar(maxMoveSpeed);
        if (heldCameraKeys.has('KeyR')) desiredMoveVel.y += maxVertSpeed;
        if (heldCameraKeys.has('KeyF')) desiredMoveVel.y -= maxVertSpeed;

        let desiredYawVel = 0;
        let desiredPitchVel = 0;
        if (heldCameraKeys.has('ArrowLeft')) desiredYawVel += maxRotSpeed;
        if (heldCameraKeys.has('ArrowRight')) desiredYawVel -= maxRotSpeed;
        if (heldCameraKeys.has('ArrowUp')) desiredPitchVel += maxRotSpeed;
        if (heldCameraKeys.has('ArrowDown')) desiredPitchVel -= maxRotSpeed;

        // Smooth ease-in when keys are pressed and smooth ease-out when keys are released
        const easeAlpha = 1 - Math.exp(-Math.max(0.001, dt) * 7.5);
        keyMoveVelocity.lerp(desiredMoveVel, easeAlpha);
        keyRotVelocity.yaw += (desiredYawVel - keyRotVelocity.yaw) * easeAlpha;
        keyRotVelocity.pitch += (desiredPitchVel - keyRotVelocity.pitch) * easeAlpha;

        if (keyMoveVelocity.lengthSq() < 1e-8 && desiredMoveVel.lengthSq() === 0) {
          keyMoveVelocity.set(0, 0, 0);
        }
        if (Math.abs(keyRotVelocity.yaw) < 1e-5 && desiredYawVel === 0) keyRotVelocity.yaw = 0;
        if (Math.abs(keyRotVelocity.pitch) < 1e-5 && desiredPitchVel === 0) keyRotVelocity.pitch = 0;

        const hasActiveMove = keyMoveVelocity.lengthSq() > 0;
        const hasActiveRot = keyRotVelocity.yaw !== 0 || keyRotVelocity.pitch !== 0;

        if (hasActiveMove || hasActiveRot) {
          activeCamTransition = null;

          if (hasActiveMove) {
            const moveDelta = keyMoveVelocity.clone().multiplyScalar(dt);
            const beforeMovePos = camera.position.clone();
            camera.position.add(moveDelta);
            enforceCathedralBoundsAndSolidColumns(beforeMovePos, camera.position, orbitControls.target);
            const actualMoveDelta = camera.position.clone().sub(beforeMovePos);
            orbitControls.target.add(actualMoveDelta);
          }

          if (hasActiveRot) {
            const lookOffset = new THREE.Vector3().subVectors(orbitControls.target, camera.position);
            const dist = Math.max(0.5, lookOffset.length());
            const dir = lookOffset.normalize();
            let yaw = Math.atan2(dir.x, dir.z);
            let pitch = Math.asin(Math.max(-0.98, Math.min(0.98, dir.y)));

            yaw += keyRotVelocity.yaw * dt;
            pitch = Math.max(-1.35, Math.min(1.35, pitch + keyRotVelocity.pitch * dt));

            const cosP = Math.cos(pitch);
            const newOffset = new THREE.Vector3(
              Math.sin(yaw) * cosP * dist,
              Math.sin(pitch) * dist,
              Math.cos(yaw) * cosP * dist
            );
            orbitControls.target.copy(camera.position).add(newOffset);
          }

          if (heldCameraKeys.size > 0) {
            document
              .querySelectorAll('#btn-cam-player, #btn-cam-wide, #btn-cam-top, #btn-cam-side')
              .forEach((b) => b.classList.remove('active'));
          }
        }
      }

      if (activeCamTransition && !isAnimatingMove) {
        activeCamTransition.elapsed += dt;
        const u = Math.min(1, activeCamTransition.elapsed / activeCamTransition.duration);
        const ease = easeInOutCubic(u);
        camera.position.lerpVectors(activeCamTransition.startPos, activeCamTransition.endPos, ease);
        orbitControls.target.lerpVectors(activeCamTransition.startTarget, activeCamTransition.endTarget, ease);
        enforceCathedralBoundsAndSolidColumns(prevCamPos, camera.position, orbitControls.target);
        camera.lookAt(orbitControls.target);
        if (u >= 1) {
          activeCamTransition = null;
          flushOrbitControlsDamping();
        }
      } else if (orbitControls.enabled && !isAnimatingMove) {
        orbitControls.update();
        enforceCathedralBoundsAndSolidColumns(prevCamPos, camera.position, orbitControls.target);
        camera.lookAt(orbitControls.target);
      } else if (isAnimatingMove) {
        enforceCathedralBoundsAndSolidColumns(prevCamPos, camera.position, orbitControls.target);
        camera.lookAt(orbitControls.target);
      }

      if (impactFlashLight.intensity > 0) {
        impactFlashLight.intensity = Math.max(0, impactFlashLight.intensity - dt * 28);
      }

      for (let i = shatterDebris.length - 1; i >= 0; i--) {
        const d = shatterDebris[i];
        d.life -= dt;
        if (d.life <= 0) {
          scene.remove(d.mesh);
          shatterDebris.splice(i, 1);
          continue;
        }
        d.vel.y -= 9.8 * dt;
        d.mesh.position.addScaledVector(d.vel, dt);
        if (d.mesh.position.y < BOARD_SURFACE_Y + 0.03) {
          d.mesh.position.y = BOARD_SURFACE_Y + 0.03;
          d.vel.y *= -0.35;
          d.vel.x *= 0.72;
          d.vel.z *= 0.72;
        }
        // Bounce flying stone shards off intact pieces on the board so all statues feel solid
        if (d.mesh.position.y < BOARD_SURFACE_Y + 0.48) {
          for (let r = 0; r < 8; r++) {
            for (let c = 0; c < 8; c++) {
              const p = boardState[r][c];
              if (p && p.mesh) {
                const rx = d.mesh.position.x - p.mesh.position.x;
                const rz = d.mesh.position.z - p.mesh.position.z;
                const rDist = Math.hypot(rx, rz);
                if (rDist < 0.165 && rDist > 0.0001) {
                  const nx = rx / rDist;
                  const nz = rz / rDist;
                  d.mesh.position.x = p.mesh.position.x + nx * 0.165;
                  d.mesh.position.z = p.mesh.position.z + nz * 0.165;
                  const vn = d.vel.x * nx + d.vel.z * nz;
                  if (vn < 0) {
                    d.vel.x -= 1.55 * vn * nx;
                    d.vel.z -= 1.55 * vn * nz;
                  }
                }
              }
            }
          }
        }
        d.mesh.rotation.x += d.rotVel.x * dt;
        d.mesh.rotation.y += d.rotVel.y * dt;
        d.mesh.rotation.z += d.rotVel.z * dt;
        if (d.life < 0.5) {
          const s = Math.max(0.01, d.life * 2);
          d.mesh.scale.setScalar((d.baseScale || 0.036) * s);
        }
      }

      // Slow drift for the procedural starfield shell
      if (starfieldGroup.visible) {
        starfieldGroup.rotation.y += dt * 0.008;
        updateStarfieldBodies(dt);
      }

      // Advance volumetric GLSL brazier flames & active warm firelight flicker
      for (let i = 0; i < brazierFireUniforms.length; i++) {
        brazierFireUniforms[i].uTime.value = elapsedTotal;
      }
      for (let i = 0; i < brazierGlowSprites.length; i++) {
        const sp = brazierGlowSprites[i];
        const baseOp = sp.userData.baseOpacity || 0.4;
        const seed = sp.userData.seed || 0;
        sp.material.opacity =
          baseOp +
          Math.sin(elapsedTotal * 5.2 + seed) * 0.045 +
          Math.cos(elapsedTotal * 8.4 + seed * 1.3) * 0.025;
      }
      for (let i = 0; i < brazierLights.length; i++) {
        const baseInt = brazierLights[i].userData.baseIntensity || 3.2;
        brazierLights[i].intensity =
          baseInt +
          Math.sin(elapsedTotal * 5.6 + i * 1.7) * 0.28 +
          Math.cos(elapsedTotal * 9.1 + i) * 0.16;
      }

      if (isAnimatingMove || activeMoveTweens.length > 0 || shatterDebris.length > 0 || checkmateState.active) {
        renderer.shadowMap.needsUpdate = true;
      }

      if (doRender) {
        renderer.render(scene, camera);
      }
    }

    let manualStepMode = false;
    window.wizardChess.setManualStepMode = (v) => {
      manualStepMode = Boolean(v);
    };

    function animate() {
      if (!navigator.webdriver && !manualStepMode) {
        requestAnimationFrame(animate);
      }
      if (manualStepMode) return;
      const dt = Math.min(clock.getDelta(), 0.1);
      stepScene(dt || 0.016, true);
    }

    window.addEventListener('resize', () => {
      camera.aspect = window.innerWidth / window.innerHeight;
      camera.updateProjectionMatrix();
      renderer.setSize(window.innerWidth, window.innerHeight);
    });


    // Startup sequence (Standalone Single-Player AI Studio Applet)
    (async () => {
      await loadAllAssets();
      const params = new URLSearchParams(window.location.search);
      const urlSide = params.get('side');
      if (urlSide === 'b' || urlSide === 'black') {
        playerColor = 'b';
      }
      const validAiIds = new Set(AI_DIFFICULTY_LEVELS.map((l) => l.id));
      if (!validAiIds.has(whiteAiId)) whiteAiId = 'amateur';
      if (!validAiIds.has(blackAiId)) blackAiId = 'amateur';
      if (startAutoPlay) gameMode = 'auto';
      resetChessBoard(true, true);
      if (navigator.webdriver) {
        window.wizardChess.stepBy(0.9, 15);
      } else {
        animate();
      }
    })();
}

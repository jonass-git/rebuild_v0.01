/**
 * VILLA PINAR — Procedural PBR Material Library & Custom GLSL Shaders
 * Implements sRGB baseColor maps + Linear normalMap/roughnessMap + Pre-cached Palettes + GLSL Water & Atmosphere
 */

import * as THREE from 'three';
import gsap from 'gsap';
import { MATERIAL_PALETTES } from './worldData.js';

function createCanvas(w = 512, h = 512) {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  return c;
}

function makeTexture(canvas, isColor = true, repeatX = 1, repeatY = 1) {
  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(repeatX, repeatY);
  tex.colorSpace = isColor ? THREE.SRGBColorSpace : THREE.NoColorSpace;
  tex.anisotropy = 4;
  tex.needsUpdate = true;
  return tex;
}

const pbrTextureLoader = new THREE.TextureLoader();

/**
 * Load optimized PBR texture maps from assets/materials/<slug>/
 */
export function loadPbrSet(slug, options = {}) {
  const {
    ext = 'webp',
    repeat = [1, 1],
    anisotropy = 4,
    maps = ['albedo', 'normal', 'roughness'],
    flipY = true,
    aoChannel = 1,
    onError = null
  } = options;

  const [rx, ry] = Array.isArray(repeat) ? repeat : [repeat, repeat];
  const cappedAnisotropy = Math.min(Number.isFinite(anisotropy) ? anisotropy : 4, 4);

  const loadMap = (name, isColor) => {
    const url = new URL(`../assets/materials/${slug}/${name}.${ext}`, import.meta.url).href;
    const tex = pbrTextureLoader.load(
      url,
      (loaded) => {
        loaded.needsUpdate = true;
      },
      undefined,
      (err) => {
        console.error(`[PBR] Failed to load texture: ${url}`, err);
        if (typeof onError === 'function') onError(url, err);
      }
    );
    tex.wrapS = THREE.RepeatWrapping;
    tex.wrapT = THREE.RepeatWrapping;
    tex.repeat.set(rx, ry);
    tex.colorSpace = isColor ? THREE.SRGBColorSpace : THREE.NoColorSpace;
    tex.anisotropy = cappedAnisotropy;
    tex.flipY = flipY;
    return tex;
  };

  const set = {};
  if (maps.includes('albedo')) set.map = loadMap('albedo', true);
  if (maps.includes('normal')) set.normalMap = loadMap('normal', false);
  if (maps.includes('roughness')) set.roughnessMap = loadMap('roughness', false);
  if (maps.includes('metalness')) set.metalnessMap = loadMap('metalness', false);
  if (maps.includes('ao')) {
    set.aoMap = loadMap('ao', false);
    set.aoMap.channel = aoChannel;
  }
  return set;
}

/**
 * 1. Wide-Plank Wood PBR Maps (Diffuse, Normal, Roughness)
 */
function generateWoodMaps(baseHex = '#c0905e', repeatX = 4, repeatY = 4, planks = 4) {
  const w = 512, h = 512;
  const diffC = createCanvas(w, h);
  const normC = createCanvas(w, h);
  const roughC = createCanvas(w, h);
  const dCtx = diffC.getContext('2d');
  const nCtx = normC.getContext('2d');
  const rCtx = roughC.getContext('2d');

  dCtx.fillStyle = baseHex;
  dCtx.fillRect(0, 0, w, h);

  nCtx.fillStyle = 'rgb(128,128,255)';
  nCtx.fillRect(0, 0, w, h);

  rCtx.fillStyle = 'rgb(140,140,140)';
  rCtx.fillRect(0, 0, w, h);

  const plankH = h / planks;

  for (let p = 0; p < planks; p++) {
    const y0 = p * plankH;
    const shade = (p % 2 === 0 ? 1 : -1) * 6;
    dCtx.fillStyle = shade > 0 ? 'rgba(255,245,230,0.06)' : 'rgba(30,15,5,0.06)';
    dCtx.fillRect(0, y0, w, plankH);

    for (let i = 0; i < 80; i++) {
      const gy = y0 + (i / 80) * plankH;
      const alpha = 0.03 + (Math.sin(i * 1.7 + p) * 0.5 + 0.5) * 0.05;
      dCtx.strokeStyle = i % 3 === 0 ? `rgba(55,30,10,${alpha})` : `rgba(255,235,205,${alpha * 0.55})`;
      dCtx.lineWidth = 1 + (i % 2);
      dCtx.beginPath();
      dCtx.moveTo(0, gy);
      for (let x = 0; x <= w; x += 32) {
        const wave = Math.sin(x * 0.025 + i * 0.3 + p * 2.1) * 2.0;
        dCtx.lineTo(x, gy + wave);
      }
      dCtx.stroke();

      rCtx.strokeStyle = i % 2 === 0 ? 'rgba(165,165,165,0.16)' : 'rgba(115,115,115,0.16)';
      rCtx.beginPath();
      rCtx.moveTo(0, gy);
      rCtx.lineTo(w, gy);
      rCtx.stroke();
    }

    // Horizontal plank groove
    dCtx.fillStyle = 'rgba(35,18,6,0.42)';
    dCtx.fillRect(0, y0, w, 2);
    nCtx.fillStyle = 'rgb(128,90,245)';
    nCtx.fillRect(0, y0, w, 2);
    nCtx.fillStyle = 'rgb(128,165,245)';
    nCtx.fillRect(0, y0 + 2, w, 2);
    rCtx.fillStyle = 'rgb(210,210,210)';
    rCtx.fillRect(0, y0, w, 3);

    // Staggered vertical plank joint
    const jointX = ((p * 173 + 90) % (w - 80)) + 40;
    dCtx.fillStyle = 'rgba(35,18,6,0.34)';
    dCtx.fillRect(jointX, y0, 2, plankH);
    nCtx.fillStyle = 'rgb(95,128,245)';
    nCtx.fillRect(jointX, y0, 2, plankH);
  }

  return {
    map: makeTexture(diffC, true, repeatX, repeatY),
    normalMap: makeTexture(normC, false, repeatX, repeatY),
    roughnessMap: makeTexture(roughC, false, repeatX, repeatY)
  };
}

/**
 * Vertical Cedar Slats Cladding Maps (for facade accent walls)
 */
function generateVerticalCladdingMaps(baseHex = '#9c6b3f', repeatX = 3, repeatY = 2) {
  const w = 512, h = 512;
  const diffC = createCanvas(w, h);
  const normC = createCanvas(w, h);
  const dCtx = diffC.getContext('2d');
  const nCtx = normC.getContext('2d');

  dCtx.fillStyle = baseHex;
  dCtx.fillRect(0, 0, w, h);
  nCtx.fillStyle = 'rgb(128,128,255)';
  nCtx.fillRect(0, 0, w, h);

  const slats = 16;
  const sw = w / slats;
  for (let s = 0; s < slats; s++) {
    const x0 = s * sw;
    dCtx.fillStyle = s % 2 === 0 ? 'rgba(255,235,205,0.06)' : 'rgba(40,20,5,0.08)';
    dCtx.fillRect(x0, 0, sw, h);

    // Shadowed vertical slat gap
    dCtx.fillStyle = 'rgba(28,14,4,0.55)';
    dCtx.fillRect(x0, 0, 3, h);
    nCtx.fillStyle = 'rgb(88,128,242)';
    nCtx.fillRect(x0, 0, 2, h);
    nCtx.fillStyle = 'rgb(168,128,242)';
    nCtx.fillRect(x0 + 2, 0, 2, h);
  }

  return {
    map: makeTexture(diffC, true, repeatX, repeatY),
    normalMap: makeTexture(normC, false, repeatX, repeatY)
  };
}

/**
 * 2. Board-Formed Concrete PBR Maps (Hormigón visto tableado)
 */
function generateBoardConcreteMaps(baseHex = '#a4a09a', repeatX = 2.8, repeatY = 1.6) {
  const w = 512, h = 512;
  const diffC = createCanvas(w, h);
  const normC = createCanvas(w, h);
  const roughC = createCanvas(w, h);
  const dCtx = diffC.getContext('2d');
  const nCtx = normC.getContext('2d');
  const rCtx = roughC.getContext('2d');

  dCtx.fillStyle = baseHex;
  dCtx.fillRect(0, 0, w, h);

  nCtx.fillStyle = 'rgb(128,128,255)';
  nCtx.fillRect(0, 0, w, h);

  rCtx.fillStyle = 'rgb(195,195,195)';
  rCtx.fillRect(0, 0, w, h);

  const boards = 8;
  const boardH = h / boards;

  for (let b = 0; b < boards; b++) {
    const y0 = b * boardH;
    const tone = (b % 3 - 1) * 7;
    dCtx.fillStyle = tone >= 0 ? `rgba(245,242,235,${0.05 + (b % 2) * 0.03})` : `rgba(60,58,54,0.06)`;
    dCtx.fillRect(0, y0, w, boardH);

    for (let g = 0; g < 26; g++) {
      const gy = y0 + (g / 26) * boardH;
      dCtx.strokeStyle = g % 2 === 0 ? 'rgba(70,68,64,0.07)' : 'rgba(235,232,226,0.06)';
      dCtx.lineWidth = 1.2;
      dCtx.beginPath();
      dCtx.moveTo(0, gy);
      for (let x = 0; x <= w; x += 32) {
        dCtx.lineTo(x, gy + Math.sin(x * 0.03 + b * 1.9 + g * 0.4) * 1.8);
      }
      dCtx.stroke();
    }

    dCtx.fillStyle = 'rgba(55,52,48,0.48)';
    dCtx.fillRect(0, y0, w, 2.5);
    nCtx.fillStyle = 'rgb(128,84,240)';
    nCtx.fillRect(0, y0, w, 2);
    nCtx.fillStyle = 'rgb(128,170,240)';
    nCtx.fillRect(0, y0 + 2, w, 2);
  }

  const holes = [
    [128, boardH * 1.5], [384, boardH * 1.5],
    [128, boardH * 4.5], [384, boardH * 4.5],
    [128, boardH * 6.5], [384, boardH * 6.5]
  ];
  holes.forEach(([hx, hy]) => {
    dCtx.fillStyle = 'rgba(48,45,42,0.52)';
    dCtx.beginPath();
    dCtx.arc(hx, hy, 5.2, 0, Math.PI * 2);
    dCtx.fill();

    nCtx.fillStyle = 'rgb(100,100,220)';
    nCtx.beginPath();
    nCtx.arc(hx, hy, 5.2, 0, Math.PI * 2);
    nCtx.fill();
  });

  return {
    map: makeTexture(diffC, true, repeatX, repeatY),
    normalMap: makeTexture(normC, false, repeatX, repeatY),
    roughnessMap: makeTexture(roughC, false, repeatX, repeatY)
  };
}

/**
 * Polished Concrete Garage Floor Maps (swirling mineral clouds + subtle expansion joints)
 */
function generatePolishedConcreteMaps(repeatX = 2.5, repeatY = 3.0) {
  const w = 512, h = 512;
  const diffC = createCanvas(w, h);
  const roughC = createCanvas(w, h);
  const dCtx = diffC.getContext('2d');
  const rCtx = roughC.getContext('2d');

  dCtx.fillStyle = '#6d7074';
  dCtx.fillRect(0, 0, w, h);

  rCtx.fillStyle = 'rgb(165,165,165)';
  rCtx.fillRect(0, 0, w, h);

  for (let i = 0; i < 36; i++) {
    const cx = (i * 113 + 37) % w;
    const cy = (i * 179 + 61) % h;
    const rad = 70 + (i % 5) * 28;
    const grd = dCtx.createRadialGradient(cx, cy, 5, cx, cy, rad);
    const bright = i % 2 === 0;
    grd.addColorStop(0, bright ? 'rgba(180,184,190,0.12)' : 'rgba(42,45,49,0.14)');
    grd.addColorStop(1, 'rgba(109,112,116,0)');
    dCtx.fillStyle = grd;
    dCtx.fillRect(0, 0, w, h);

    const rGrd = rCtx.createRadialGradient(cx, cy, 5, cx, cy, rad);
    rGrd.addColorStop(0, bright ? 'rgba(130,130,130,0.35)' : 'rgba(205,205,205,0.35)');
    rGrd.addColorStop(1, 'rgba(165,165,165,0)');
    rCtx.fillStyle = rGrd;
    rCtx.fillRect(0, 0, w, h);
  }

  // Subtle concrete saw-cut joints
  dCtx.strokeStyle = 'rgba(42,44,46,0.42)';
  dCtx.lineWidth = 2;
  dCtx.strokeRect(1, 1, w - 2, h - 2);

  return {
    map: makeTexture(diffC, true, repeatX, repeatY),
    roughnessMap: makeTexture(roughC, false, repeatX, repeatY)
  };
}

/**
 * 3. Veined Marble / Quartzite Maps (Taj Mahal / Calacatta / Emperador)
 */
function generateMarbleMaps(baseHex = '#f3ede2', veinHex = '#8c7e6d', repeatX = 1.6, repeatY = 1.6) {
  const w = 512, h = 512;
  const diffC = createCanvas(w, h);
  const roughC = createCanvas(w, h);
  const dCtx = diffC.getContext('2d');
  const rCtx = roughC.getContext('2d');

  dCtx.fillStyle = baseHex;
  dCtx.fillRect(0, 0, w, h);

  rCtx.fillStyle = 'rgb(56,56,56)';
  rCtx.fillRect(0, 0, w, h);

  for (let i = 0; i < 16; i++) {
    const grd = dCtx.createRadialGradient(
      (i * 97) % w, (i * 151) % h, 10,
      (i * 97) % w, (i * 151) % h, 160
    );
    grd.addColorStop(0, 'rgba(180,166,145,0.11)');
    grd.addColorStop(1, 'rgba(180,166,145,0)');
    dCtx.fillStyle = grd;
    dCtx.fillRect(0, 0, w, h);
  }

  for (let v = 0; v < 16; v++) {
    dCtx.strokeStyle = veinHex;
    dCtx.globalAlpha = v % 3 === 0 ? 0.42 : 0.2;
    dCtx.lineWidth = v % 4 === 0 ? 2.8 : 1.2;
    dCtx.beginPath();
    let x = (v * 63) % w;
    let y = 0;
    dCtx.moveTo(x, y);
    for (let step = 0; step < 32; step++) {
      x += 12 + Math.sin(step * 0.7 + v * 1.4) * 14;
      y += h / 32;
      dCtx.lineTo(x, y);
    }
    dCtx.stroke();
  }
  dCtx.globalAlpha = 1.0;

  return {
    map: makeTexture(diffC, true, repeatX, repeatY),
    roughnessMap: makeTexture(roughC, false, repeatX, repeatY)
  };
}

/**
 * 4. Travertine / Limestone Large-Format Tile PBR Maps
 */
function generateTravertineMaps(baseHex = '#dfd4c2', repeatX = 5, repeatY = 5) {
  const w = 512, h = 512;
  const diffC = createCanvas(w, h);
  const normC = createCanvas(w, h);
  const dCtx = diffC.getContext('2d');
  const nCtx = normC.getContext('2d');

  dCtx.fillStyle = baseHex;
  dCtx.fillRect(0, 0, w, h);

  nCtx.fillStyle = 'rgb(128,128,255)';
  nCtx.fillRect(0, 0, w, h);

  const cols = 2, rows = 2;
  const cw = w / cols, ch = h / rows;

  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      const x0 = c * cw, y0 = r * ch;
      dCtx.fillStyle = (r + c) % 2 === 0 ? 'rgba(255,250,242,0.07)' : 'rgba(90,78,62,0.05)';
      dCtx.fillRect(x0, y0, cw, ch);

      for (let s = 0; s < 38; s++) {
        const sy = y0 + (s / 38) * ch;
        dCtx.strokeStyle = s % 2 === 0 ? 'rgba(135,120,98,0.08)' : 'rgba(255,250,240,0.08)';
        dCtx.lineWidth = 1.4;
        dCtx.beginPath();
        dCtx.moveTo(x0, sy);
        dCtx.lineTo(x0 + cw, sy + Math.sin(s + c) * 3);
        dCtx.stroke();
      }

      dCtx.strokeStyle = 'rgba(95,84,70,0.36)';
      dCtx.lineWidth = 2;
      dCtx.strokeRect(x0 + 1, y0 + 1, cw - 2, ch - 2);

      nCtx.strokeStyle = 'rgb(112,112,240)';
      nCtx.lineWidth = 2;
      nCtx.strokeRect(x0 + 1, y0 + 1, cw - 2, ch - 2);
    }
  }

  return {
    map: makeTexture(diffC, true, repeatX, repeatY),
    normalMap: makeTexture(normC, false, repeatX, repeatY)
  };
}

/**
 * 5. Woven Bouclé / Jute Rug Normal & Diffuse Maps
 */
function generateTextileMaps(baseHex = '#cfc3b0', repeatX = 8, repeatY = 8) {
  const w = 256, h = 256;
  const diffC = createCanvas(w, h);
  const normC = createCanvas(w, h);
  const dCtx = diffC.getContext('2d');
  const nCtx = normC.getContext('2d');

  dCtx.fillStyle = baseHex;
  dCtx.fillRect(0, 0, w, h);

  nCtx.fillStyle = 'rgb(128,128,255)';
  nCtx.fillRect(0, 0, w, h);

  const step = 8;
  for (let y = 0; y < h; y += step) {
    for (let x = 0; x < w; x += step) {
      const odd = ((x + y) / step) % 2 === 0;
      dCtx.fillStyle = odd ? 'rgba(255,250,242,0.08)' : 'rgba(65,52,38,0.07)';
      dCtx.fillRect(x, y, step - 1, step - 1);

      nCtx.fillStyle = odd ? 'rgb(138,138,250)' : 'rgb(118,118,250)';
      nCtx.fillRect(x, y, step - 1, step - 1);
    }
  }

  return {
    map: makeTexture(diffC, true, repeatX, repeatY),
    normalMap: makeTexture(normC, false, repeatX, repeatY)
  };
}

/**
 * 6. Pool Mosaic / Ceramic Tile PBR Maps (Gresite turquesa cristalino)
 */
function generatePoolTileMaps(repeatX = 12, repeatY = 6) {
  const w = 256, h = 256;
  const diffC = createCanvas(w, h);
  const normC = createCanvas(w, h);
  const dCtx = diffC.getContext('2d');
  const nCtx = normC.getContext('2d');

  dCtx.fillStyle = '#1f8ea8';
  dCtx.fillRect(0, 0, w, h);
  nCtx.fillStyle = 'rgb(128,128,255)';
  nCtx.fillRect(0, 0, w, h);

  const cells = 8;
  const cs = w / cells;
  for (let r = 0; r < cells; r++) {
    for (let c = 0; c < cells; c++) {
      const hShift = ((r * 13 + c * 29) % 5) - 2;
      dCtx.fillStyle = `rgb(${28 + hShift * 4}, ${146 + hShift * 6}, ${176 + hShift * 5})`;
      dCtx.fillRect(c * cs + 1, r * cs + 1, cs - 2, cs - 2);
      nCtx.strokeStyle = 'rgb(108,108,240)';
      nCtx.lineWidth = 2;
      nCtx.strokeRect(c * cs + 1, r * cs + 1, cs - 2, cs - 2);
    }
  }

  return {
    map: makeTexture(diffC, true, repeatX, repeatY),
    normalMap: makeTexture(normC, false, repeatX, repeatY)
  };
}

/**
 * 7. Mediterranean Pine Bark & Pine Needles Foliage PBR Maps
 */
function generatePineBarkMaps() {
  const w = 256, h = 512;
  const diffC = createCanvas(w, h);
  const normC = createCanvas(w, h);
  const dCtx = diffC.getContext('2d');
  const nCtx = normC.getContext('2d');

  dCtx.fillStyle = '#5a3d2b';
  dCtx.fillRect(0, 0, w, h);
  nCtx.fillStyle = 'rgb(128,128,255)';
  nCtx.fillRect(0, 0, w, h);

  for (let i = 0; i < 64; i++) {
    const x = (i * 43) % w;
    const y = (i * 89) % h;
    const bw = 10 + (i % 4) * 5;
    const bh = 38 + (i % 5) * 18;
    dCtx.fillStyle = i % 3 === 0 ? '#74513a' : i % 2 === 0 ? '#493022' : '#654634';
    dCtx.fillRect(x, y, bw, bh);
    dCtx.strokeStyle = '#2d1c13';
    dCtx.lineWidth = 2;
    dCtx.strokeRect(x, y, bw, bh);

    nCtx.fillStyle = i % 2 === 0 ? 'rgb(148,128,245)' : 'rgb(108,128,245)';
    nCtx.fillRect(x, y, bw, bh);
  }

  return {
    map: makeTexture(diffC, true, 2, 4),
    normalMap: makeTexture(normC, false, 2, 4)
  };
}

function generatePineFoliageMaps() {
  const w = 256, h = 256;
  const diffC = createCanvas(w, h);
  const normC = createCanvas(w, h);
  const dCtx = diffC.getContext('2d');
  const nCtx = normC.getContext('2d');

  dCtx.fillStyle = '#2d4b29';
  dCtx.fillRect(0, 0, w, h);
  nCtx.fillStyle = 'rgb(128,128,255)';
  nCtx.fillRect(0, 0, w, h);

  const greens = ['#233e20', '#2f502a', '#3b6133', '#496e3b', '#1e351c'];
  for (let i = 0; i < 420; i++) {
    const cx = (i * 73) % w;
    const cy = (i * 137) % h;
    const ang = (i * 1.17) % (Math.PI * 2);
    const len = 10 + (i % 6) * 3;
    dCtx.strokeStyle = greens[i % greens.length];
    dCtx.lineWidth = 2.2;
    dCtx.beginPath();
    dCtx.moveTo(cx, cy);
    dCtx.lineTo(cx + Math.cos(ang) * len, cy + Math.sin(ang) * len);
    dCtx.stroke();

    nCtx.strokeStyle = i % 2 === 0 ? 'rgb(155,140,242)' : 'rgb(102,115,242)';
    nCtx.lineWidth = 2;
    nCtx.beginPath();
    nCtx.moveTo(cx, cy);
    nCtx.lineTo(cx + Math.cos(ang) * len, cy + Math.sin(ang) * len);
    nCtx.stroke();
  }

  return {
    map: makeTexture(diffC, true, 3, 3),
    normalMap: makeTexture(normC, false, 3, 3)
  };
}

function generateOrganicGroundMap(baseHex, accentA, accentB, repeatX = 16, repeatY = 16) {
  const w = 256, h = 256;
  const c = createCanvas(w, h);
  const ctx = c.getContext('2d');
  ctx.fillStyle = baseHex;
  ctx.fillRect(0, 0, w, h);

  for (let i = 0; i < 500; i++) {
    const x = (i * 67) % w;
    const y = (i * 113) % h;
    ctx.fillStyle = i % 2 === 0 ? accentA : accentB;
    ctx.globalAlpha = 0.28;
    ctx.fillRect(x, y, 3 + (i % 4), 2 + (i % 3));
  }
  ctx.globalAlpha = 1.0;
  return makeTexture(c, true, repeatX, repeatY);
}

/**
 * 8. Framed Minimalist Abstract Artwork (Living Room Concrete Wall)
 */
function generateAbstractArtTexture() {
  const w = 512, h = 640;
  const c = createCanvas(w, h);
  const ctx = c.getContext('2d');

  ctx.fillStyle = '#e8e1d5';
  ctx.fillRect(0, 0, w, h);

  const blocks = [
    { x: 40, y: 50, w: 190, h: 240, col: 'rgba(42,39,36,0.78)' },
    { x: 210, y: 110, w: 240, h: 280, col: 'rgba(196,182,162,0.65)' },
    { x: 70, y: 310, w: 220, h: 250, col: 'rgba(135,120,102,0.52)' },
    { x: 260, y: 360, w: 180, h: 210, col: 'rgba(32,30,28,0.82)' },
    { x: 140, y: 180, w: 180, h: 190, col: 'rgba(244,239,230,0.75)' }
  ];
  blocks.forEach((b) => {
    ctx.fillStyle = b.col;
    ctx.fillRect(b.x, b.y, b.w, b.h);
  });

  ctx.strokeStyle = 'rgba(25,23,20,0.7)';
  ctx.lineWidth = 4;
  ctx.beginPath();
  ctx.moveTo(60, 180);
  ctx.lineTo(440, 180);
  ctx.moveTo(235, 60);
  ctx.lineTo(235, 570);
  ctx.stroke();

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

// Pre-generated texture map sets per material palette so switching palettes updates real textures instantaneously
const paletteMapCache = {};

function ensurePaletteMaps(paletteId) {
  if (paletteMapCache[paletteId]) return paletteMapCache[paletteId];
  const p = MATERIAL_PALETTES[paletteId] || MATERIAL_PALETTES.moderno;
  const bundle = {
    woodFloor: generateWoodMaps(p.woodBase, 5, 5, 4),
    woodBeam: generateWoodMaps(p.beamColor, 2, 1, 2),
    woodWalnut: generateWoodMaps(p.woodDark, 3, 3, 4),
    veinedMarble: generateMarbleMaps(p.marbleBase, p.marbleVein, 1.6, 1.6),
    travertine: generateTravertineMaps(p.travertineBase, 5, 5),
    boucleSofa: generateTextileMaps(p.sofaColor, 10, 10),
    juteRug: generateTextileMaps(p.rugColor, 8, 8)
  };
  paletteMapCache[paletteId] = bundle;
  return bundle;
}

/**
 * Create the complete shared PBR material registry for Villa Pinar
 */
export function createMaterialLibrary() {
  const p = MATERIAL_PALETTES.moderno;
  const initMaps = ensurePaletteMaps('moderno');
  // Pre-warm Escandinavo & Warm Luxury textures once during boot to guarantee 0 frame stall on switch
  ensurePaletteMaps('escandinavo');
  ensurePaletteMaps('warmLuxury');

  const concreteMaps = loadPbrSet('concrete-planks', { repeat: [2.8, 1.6], anisotropy: 4 });
  const polishedConcreteMaps = generatePolishedConcreteMaps(2.5, 3.0);
  const claddingMaps = generateVerticalCladdingMaps('#9b6a3e', 3, 2);
  const poolTileMaps = generatePoolTileMaps(14, 7);
  const barkMaps = generatePineBarkMaps();
  const foliageMaps = generatePineFoliageMaps();
  const lawnMap = generateOrganicGroundMap('#415f31', '#53733e', '#324d25', 14, 14);
  const soilMap = generateOrganicGroundMap('#5c4835', '#735b43', '#423324', 28, 28);
  const artMap = generateAbstractArtTexture();

  const materials = {
    woodFloor: new THREE.MeshStandardMaterial({
      name: 'woodFloor',
      color: new THREE.Color('#ffffff'),
      map: initMaps.woodFloor.map,
      normalMap: initMaps.woodFloor.normalMap,
      normalScale: new THREE.Vector2(0.35, 0.35),
      roughnessMap: initMaps.woodFloor.roughnessMap,
      roughness: 0.44,
      metalness: 0.02
    }),
    woodBeam: new THREE.MeshStandardMaterial({
      name: 'woodBeam',
      color: new THREE.Color('#ffffff'),
      map: initMaps.woodBeam.map,
      normalMap: initMaps.woodBeam.normalMap,
      normalScale: new THREE.Vector2(0.3, 0.3),
      roughness: 0.52,
      metalness: 0.02
    }),
    woodWalnut: new THREE.MeshStandardMaterial({
      name: 'woodWalnut',
      color: new THREE.Color('#ffffff'),
      map: initMaps.woodWalnut.map,
      normalMap: initMaps.woodWalnut.normalMap,
      normalScale: new THREE.Vector2(0.3, 0.3),
      roughness: 0.42,
      metalness: 0.03
    }),
    woodCladding: new THREE.MeshStandardMaterial({
      name: 'woodCladding',
      color: new THREE.Color('#ffffff'),
      map: claddingMaps.map,
      normalMap: claddingMaps.normalMap,
      normalScale: new THREE.Vector2(0.65, 0.65),
      roughness: 0.58,
      metalness: 0.02
    }),
    boardConcrete: new THREE.MeshStandardMaterial({
      name: 'boardConcrete',
      color: new THREE.Color('#ffffff'),
      map: concreteMaps.map,
      normalMap: concreteMaps.normalMap,
      normalScale: new THREE.Vector2(0.55, 0.55),
      roughnessMap: concreteMaps.roughnessMap,
      roughness: 1.0,
      metalness: 0.0
    }),
    polishedConcrete: new THREE.MeshPhysicalMaterial({
      name: 'polishedConcrete',
      color: new THREE.Color('#ffffff'),
      map: polishedConcreteMaps.map,
      roughnessMap: polishedConcreteMaps.roughnessMap,
      roughness: 0.68,
      metalness: 0.03,
      clearcoat: 0.08,
      clearcoatRoughness: 0.45,
      envMapIntensity: 0.35
    }),
    wallPlaster: new THREE.MeshStandardMaterial({
      name: 'wallPlaster',
      color: new THREE.Color(p.wallColor),
      roughness: 0.84,
      metalness: 0.01
    }),
    limewashWall: new THREE.MeshStandardMaterial({
      name: 'limewashWall',
      color: new THREE.Color(p.limewashColor),
      normalMap: initMaps.boucleSofa.normalMap,
      normalScale: new THREE.Vector2(0.12, 0.12),
      roughness: 0.76,
      metalness: 0.01
    }),
    ceilingWhite: new THREE.MeshStandardMaterial({
      name: 'ceilingWhite',
      color: new THREE.Color('#f5f1ea'),
      roughness: 0.86,
      metalness: 0.0
    }),
    garageCeiling: new THREE.MeshStandardMaterial({
      name: 'garageCeiling',
      color: new THREE.Color('#2c2e32'),
      roughness: 0.64,
      metalness: 0.08
    }),
    veinedMarble: new THREE.MeshPhysicalMaterial({
      name: 'veinedMarble',
      color: new THREE.Color('#ffffff'),
      map: initMaps.veinedMarble.map,
      roughnessMap: initMaps.veinedMarble.roughnessMap,
      roughness: 0.2,
      metalness: 0.02,
      clearcoat: 0.38,
      clearcoatRoughness: 0.16
    }),
    travertine: new THREE.MeshStandardMaterial({
      name: 'travertine',
      color: new THREE.Color('#ffffff'),
      map: initMaps.travertine.map,
      normalMap: initMaps.travertine.normalMap,
      normalScale: new THREE.Vector2(0.35, 0.35),
      roughness: 0.62,
      metalness: 0.02
    }),
    boucleSofa: new THREE.MeshStandardMaterial({
      name: 'boucleSofa',
      color: new THREE.Color('#ffffff'),
      map: initMaps.boucleSofa.map,
      normalMap: initMaps.boucleSofa.normalMap,
      normalScale: new THREE.Vector2(0.45, 0.45),
      roughness: 0.88,
      metalness: 0.0
    }),
    accentFabric: new THREE.MeshStandardMaterial({
      name: 'accentFabric',
      color: new THREE.Color(p.accentFabric),
      normalMap: initMaps.boucleSofa.normalMap,
      normalScale: new THREE.Vector2(0.35, 0.35),
      roughness: 0.85,
      metalness: 0.0
    }),
    juteRug: new THREE.MeshStandardMaterial({
      name: 'juteRug',
      color: new THREE.Color('#ffffff'),
      map: initMaps.juteRug.map,
      normalMap: initMaps.juteRug.normalMap,
      normalScale: new THREE.Vector2(0.6, 0.6),
      roughness: 0.92,
      metalness: 0.0
    }),
    cognacLeather: new THREE.MeshPhysicalMaterial({
      name: 'cognacLeather',
      color: new THREE.Color(p.leatherColor),
      roughness: 0.38,
      metalness: 0.03,
      clearcoat: 0.16,
      clearcoatRoughness: 0.38
    }),
    sheerCurtain: new THREE.MeshPhysicalMaterial({
      name: 'sheerCurtain',
      color: new THREE.Color('#f1ece2'),
      transparent: true,
      opacity: 0.62,
      roughness: 0.88,
      side: THREE.DoubleSide,
      depthWrite: false
    }),
    matteBlackMetal: new THREE.MeshStandardMaterial({
      name: 'matteBlackMetal',
      color: new THREE.Color(p.metalFrame),
      roughness: 0.34,
      metalness: 0.78
    }),
    cabinetMatteDark: new THREE.MeshStandardMaterial({
      name: 'cabinetMatteDark',
      color: new THREE.Color(p.cabinetDark),
      roughness: 0.42,
      metalness: 0.16
    }),
    roofFascia: new THREE.MeshStandardMaterial({
      name: 'roofFascia',
      color: new THREE.Color('#222428'),
      roughness: 0.86,
      metalness: 0.12,
      envMapIntensity: 0.35
    }),
    architecturalGlass: new THREE.MeshPhysicalMaterial({
      name: 'architecturalGlass',
      color: new THREE.Color('#98c2d2'),
      transparent: true,
      opacity: 0.14,
      roughness: 0.06,
      metalness: 0.05,
      reflectivity: 0.65,
      side: THREE.DoubleSide,
      depthWrite: false
    }),
    mirrorSurface: new THREE.MeshStandardMaterial({
      name: 'mirrorSurface',
      color: new THREE.Color('#d8e4ec'),
      roughness: 0.02,
      metalness: 0.96,
      envMapIntensity: 1.4
    }),
    ceramicWhite: new THREE.MeshPhysicalMaterial({
      name: 'ceramicWhite',
      color: new THREE.Color('#f9f8f5'),
      roughness: 0.16,
      metalness: 0.02,
      clearcoat: 0.48
    }),
    ledWarmStrip: new THREE.MeshStandardMaterial({
      name: 'ledWarmStrip',
      color: new THREE.Color('#fff2d6'),
      emissive: new THREE.Color('#ffbe66'),
      emissiveIntensity: 0.72,
      roughness: 0.2
    }),
    ledCoolGarage: new THREE.MeshStandardMaterial({
      name: 'ledCoolGarage',
      color: new THREE.Color('#ffffff'),
      emissive: new THREE.Color('#eaf3ff'),
      emissiveIntensity: 0.9,
      roughness: 0.2
    }),
    poolTile: new THREE.MeshStandardMaterial({
      name: 'poolTile',
      color: new THREE.Color('#ffffff'),
      map: poolTileMaps.map,
      normalMap: poolTileMaps.normalMap,
      normalScale: new THREE.Vector2(0.25, 0.25),
      roughness: 0.28,
      metalness: 0.04
    }),
    abstractArt: new THREE.MeshStandardMaterial({
      name: 'abstractArt',
      map: artMap,
      roughness: 0.76,
      metalness: 0.0
    }),
    carStealthBlack: new THREE.MeshPhysicalMaterial({
      name: 'carStealthBlack',
      color: new THREE.Color('#1c1f24'),
      roughness: 0.36,
      metalness: 0.65,
      clearcoat: 0.25,
      clearcoatRoughness: 0.32
    }),
    carMetallicSilver: new THREE.MeshPhysicalMaterial({
      name: 'carMetallicSilver',
      color: new THREE.Color('#8e98a3'),
      roughness: 0.38,
      metalness: 0.72,
      clearcoat: 0.18,
      clearcoatRoughness: 0.32,
      envMapIntensity: 0.48
    }),
    carTaillightRed: new THREE.MeshStandardMaterial({
      name: 'carTaillightRed',
      color: new THREE.Color('#ff2b2b'),
      emissive: new THREE.Color('#ff1c1c'),
      emissiveIntensity: 1.35,
      roughness: 0.15
    }),
    pineBark: new THREE.MeshStandardMaterial({
      name: 'pineBark',
      color: new THREE.Color('#ffffff'),
      map: barkMaps.map,
      normalMap: barkMaps.normalMap,
      normalScale: new THREE.Vector2(0.7, 0.7),
      roughness: 0.92,
      metalness: 0.0
    }),
    pineNeedles: new THREE.MeshStandardMaterial({
      name: 'pineNeedles',
      color: new THREE.Color('#ffffff'),
      map: foliageMaps.map,
      normalMap: foliageMaps.normalMap,
      normalScale: new THREE.Vector2(0.45, 0.45),
      roughness: 0.82,
      metalness: 0.0
    }),
    pineShrubLight: new THREE.MeshStandardMaterial({
      name: 'pineShrubLight',
      color: new THREE.Color('#c8d8b0'),
      map: foliageMaps.map,
      roughness: 0.84,
      metalness: 0.0
    }),
    ornamentalGrass: new THREE.MeshStandardMaterial({
      name: 'ornamentalGrass',
      color: new THREE.Color('#a4ab6b'),
      roughness: 0.85,
      metalness: 0.0,
      side: THREE.DoubleSide
    }),
    lawnGrass: new THREE.MeshStandardMaterial({
      name: 'lawnGrass',
      color: new THREE.Color('#ffffff'),
      map: lawnMap,
      roughness: 0.9,
      metalness: 0.0
    }),
    pineSoil: new THREE.MeshStandardMaterial({
      name: 'pineSoil',
      color: new THREE.Color('#ffffff'),
      map: soilMap,
      roughness: 0.96,
      metalness: 0.0
    })
  };

  return materials;
}

/**
 * Smoothly transition materials + swap PBR maps between the 3 Interior Style Palettes
 */
export function applyMaterialPalette(materials, paletteId = 'moderno', animate = true) {
  const p = MATERIAL_PALETTES[paletteId] || MATERIAL_PALETTES.moderno;
  const maps = ensurePaletteMaps(p.id);
  const dur = animate ? 0.55 : 0;

  // Swap actual procedural PBR textures immediately for crisp, authentic style differentiation
  const swapMapSet = (mat, set) => {
    if (!mat || !set) return;
    if (set.map && mat.map !== set.map) {
      mat.map = set.map;
      mat.needsUpdate = true;
    }
    if (set.normalMap && mat.normalMap !== set.normalMap) {
      mat.normalMap = set.normalMap;
      mat.needsUpdate = true;
    }
    if (set.roughnessMap && mat.roughnessMap !== set.roughnessMap) {
      mat.roughnessMap = set.roughnessMap;
      mat.needsUpdate = true;
    }
  };

  swapMapSet(materials.woodFloor, maps.woodFloor);
  swapMapSet(materials.woodBeam, maps.woodBeam);
  swapMapSet(materials.woodWalnut, maps.woodWalnut);
  swapMapSet(materials.veinedMarble, maps.veinedMarble);
  swapMapSet(materials.travertine, maps.travertine);
  swapMapSet(materials.boucleSofa, maps.boucleSofa);
  swapMapSet(materials.juteRug, maps.juteRug);

  const tweenColor = (mat, hex) => {
    if (!mat || !mat.color) return;
    const target = new THREE.Color(hex);
    if (dur === 0) {
      mat.color.copy(target);
    } else {
      gsap.to(mat.color, {
        r: target.r,
        g: target.g,
        b: target.b,
        duration: dur,
        ease: 'power2.out'
      });
    }
  };

  tweenColor(materials.wallPlaster, p.wallColor);
  tweenColor(materials.limewashWall, p.limewashColor);
  tweenColor(materials.accentFabric, p.accentFabric);
  tweenColor(materials.cognacLeather, p.leatherColor);
  tweenColor(materials.cabinetMatteDark, p.cabinetDark);
  tweenColor(materials.matteBlackMetal, p.metalFrame);
}

/**
 * Custom GLSL Crystal-Clear Pool Water Shader (waves + caustics + Fresnel + sun reflection + night LED glow)
 */
export function createPoolWaterMaterial() {
  return new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
    uniforms: {
      uTime: { value: 0 },
      uSunDir: { value: new THREE.Vector3(0.4, 0.8, -0.4).normalize() },
      uSunColor: { value: new THREE.Color('#fff5e0') },
      uShallowColor: { value: new THREE.Color('#35b8d4') },
      uDeepColor: { value: new THREE.Color('#137794') },
      uNightGlow: { value: 0.15 }
    },
    vertexShader: /* glsl */ `
      uniform float uTime;
      varying vec3 vWorldPos;
      varying float vWaveHeight;

      vec2 wavedx(vec2 pos, vec2 dir, float freq, float t) {
        float x = dot(dir, pos) * freq + t;
        float w = exp(sin(x) - 1.0);
        float dx = w * cos(x);
        return vec2(w, -dx);
      }

      float getPoolWaves(vec2 p) {
        float iter = 0.0;
        float freq = 3.6;
        float weight = 1.0;
        float sumV = 0.0;
        float sumW = 0.0;
        for (int i = 0; i < 4; i++) {
          vec2 dir = vec2(sin(iter), cos(iter));
          vec2 res = wavedx(p, dir, freq, uTime * 1.65 + float(i) * 1.4);
          p += dir * res.y * weight * 0.2;
          sumV += res.x * weight;
          sumW += weight;
          weight *= 0.68;
          freq *= 1.28;
          iter += 1232.399963;
        }
        return (sumV / sumW - 0.45) * 0.015;
      }

      void main() {
        vec4 worldPosition = modelMatrix * vec4(position, 1.0);
        float h = getPoolWaves(worldPosition.xz);
        worldPosition.y += h;
        vWaveHeight = h;
        vWorldPos = worldPosition.xyz;
        gl_Position = projectionMatrix * viewMatrix * worldPosition;
      }
    `,
    fragmentShader: /* glsl */ `
      uniform float uTime;
      uniform vec3 uSunDir;
      uniform vec3 uSunColor;
      uniform vec3 uShallowColor;
      uniform vec3 uDeepColor;
      uniform float uNightGlow;

      varying vec3 vWorldPos;
      varying float vWaveHeight;

      float causticPattern(vec2 p, float t) {
        float c1 = sin(p.x * 3.1 + t + sin(p.y * 2.4 - t * 0.8));
        float c2 = cos(p.y * 3.3 - t * 1.1 + cos(p.x * 2.7 + t * 0.7));
        float net = abs(c1 + c2) * 0.5;
        return pow(1.0 - clamp(net, 0.0, 1.0), 3.0);
      }

      void main() {
        vec3 viewDir = normalize(cameraPosition - vWorldPos);
        float nx = cos(vWorldPos.x * 4.8 + uTime * 1.9) * 0.045 + sin(vWorldPos.z * 3.2 - uTime * 1.4) * 0.03;
        float nz = sin(vWorldPos.z * 4.6 - uTime * 1.7) * 0.045 + cos(vWorldPos.x * 3.0 + uTime * 1.3) * 0.03;
        vec3 normal = normalize(vec3(nx, 1.0, nz));

        float fresnel = 0.04 + 0.96 * pow(1.0 - max(0.0, dot(normal, viewDir)), 4.2);

        float caustics = causticPattern(vWorldPos.xz * 1.15, uTime * 0.95);
        vec3 waterCol = mix(uDeepColor, uShallowColor, 0.55 + vWaveHeight * 12.0);
        waterCol += vec3(0.22, 0.56, 0.64) * caustics * (0.4 + uNightGlow * 0.35);

        vec3 ledGlow = vec3(0.16, 0.86, 1.0) * uNightGlow * 0.32;

        vec3 halfVec = normalize(uSunDir + viewDir);
        float spec = pow(max(0.0, dot(normal, halfVec)), 110.0);
        vec3 skyReflect = mix(vec3(0.56, 0.8, 0.96), uSunColor, 0.32);

        vec3 finalColor = mix(waterCol + ledGlow, skyReflect, clamp(fresnel * 0.68, 0.0, 0.78)) + uSunColor * spec * 0.82;
        float alpha = mix(0.46, 0.78, clamp(fresnel, 0.0, 1.0));
        gl_FragColor = vec4(finalColor, alpha);
      }
    `
  });
}

/**
 * Custom GLSL Atmospheric Sky Dome Shader (Rayleigh/Mie Horizon + Sun Halo + Night Stars)
 */
export function createSkyDomeMaterial() {
  return new THREE.ShaderMaterial({
    side: THREE.BackSide,
    depthWrite: false,
    uniforms: {
      uSunDir: { value: new THREE.Vector3(0.5, 0.4, -0.5).normalize() },
      uZenithColor: { value: new THREE.Color('#2a395c') },
      uHorizonColor: { value: new THREE.Color('#f2a163') },
      uSunGlowColor: { value: new THREE.Color('#ffc270') },
      uNightFactor: { value: 0.3 }
    },
    vertexShader: /* glsl */ `
      varying vec3 vWorldDir;
      void main() {
        vec4 wp = modelMatrix * vec4(position, 1.0);
        vWorldDir = normalize(wp.xyz);
        gl_Position = projectionMatrix * viewMatrix * wp;
      }
    `,
    fragmentShader: /* glsl */ `
      uniform vec3 uSunDir;
      uniform vec3 uZenithColor;
      uniform vec3 uHorizonColor;
      uniform vec3 uSunGlowColor;
      uniform float uNightFactor;
      varying vec3 vWorldDir;

      float hash(vec3 p) {
        p = fract(p * 0.3183099 + 0.1);
        p *= 17.0;
        return fract(p.x * p.y * p.z * (p.x + p.y + p.z));
      }

      void main() {
        vec3 dir = normalize(vWorldDir);
        float y = clamp(dir.y, 0.0, 1.0);
        float horizonBlend = pow(1.0 - y, 2.2);

        vec3 sky = mix(uZenithColor, uHorizonColor, horizonBlend);

        float sunAmt = max(0.0, dot(dir, normalize(uSunDir)));
        float sunHalo = pow(sunAmt, 8.0) * 0.45 + pow(sunAmt, 64.0) * 0.62;
        float sunDisk = smoothstep(0.9985, 0.9996, sunAmt) * (1.0 - uNightFactor * 0.85);
        sky += uSunGlowColor * (sunHalo * (1.0 - uNightFactor * 0.6) + sunDisk * 1.4);

        if (uNightFactor > 0.45 && dir.y > 0.08) {
          float s = hash(floor(dir * 380.0));
          float star = smoothstep(0.9968, 0.9995, s) * ((uNightFactor - 0.45) * 1.8) * smoothstep(0.08, 0.35, dir.y);
          sky += vec3(0.85, 0.92, 1.0) * star;
        }

        gl_FragColor = vec4(sky, 1.0);
      }
    `
  });
}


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
const sourceTextureCache = new Map();
const textureVariantCache = new Map();
const sourceLoadWaiters = new Map();

/**
 * Load optimized PBR texture maps from assets/materials/<slug>/
 * Deduplicates TextureSource allocations via sourceTextureCache and shares matching variants.
 */
export function loadPbrSet(slug, options = {}) {
  const {
    ext = 'webp',
    repeat = [1, 1],
    rotation = 0,
    anisotropy = 4,
    maps = ['albedo', 'normal', 'roughness'],
    flipY = true,
    aoChannel = 1,
    onError = null
  } = options;

  const [rx, ry] = Array.isArray(repeat) ? repeat : [repeat, repeat];
  const cappedAnisotropy = Math.min(Number.isFinite(anisotropy) ? anisotropy : 4, 4);

  const loadMap = (name, isColor) => {
    const sourceKey = `${slug}:${name}:${ext}:${flipY}:${isColor}:${cappedAnisotropy}`;
    const variantKey = `${sourceKey}:${rx}:${ry}:${rotation}`;

    if (textureVariantCache.has(variantKey)) {
      return textureVariantCache.get(variantKey);
    }

    let baseTex = sourceTextureCache.get(sourceKey);
    if (!baseTex) {
      const url = new URL(`../assets/materials/${slug}/${name}.${ext}`, import.meta.url).href;
      const waiters = new Set();
      sourceLoadWaiters.set(sourceKey, waiters);

      baseTex = pbrTextureLoader.load(
        url,
        (loaded) => {
          loaded.needsUpdate = true;
          const pending = sourceLoadWaiters.get(sourceKey);
          if (pending) {
            for (const clone of pending) {
              clone.needsUpdate = true;
            }
            pending.clear();
          }
          sourceLoadWaiters.delete(sourceKey);
        },
        undefined,
        (err) => {
          sourceLoadWaiters.get(sourceKey)?.clear();
          sourceLoadWaiters.delete(sourceKey);
          console.error(`[PBR] Failed to load texture: ${url}`, err);
          if (typeof onError === 'function') onError(url, err);
        }
      );
      baseTex.wrapS = THREE.RepeatWrapping;
      baseTex.wrapT = THREE.RepeatWrapping;
      baseTex.colorSpace = isColor ? THREE.SRGBColorSpace : THREE.NoColorSpace;
      baseTex.anisotropy = cappedAnisotropy;
      baseTex.flipY = flipY;
      sourceTextureCache.set(sourceKey, baseTex);
    }

    const canReuseBase = !Array.from(textureVariantCache.values()).includes(baseTex);
    const tex = canReuseBase ? baseTex : baseTex.clone();
    if (!canReuseBase) {
      tex.wrapS = THREE.RepeatWrapping;
      tex.wrapT = THREE.RepeatWrapping;
      tex.colorSpace = baseTex.colorSpace;
      tex.anisotropy = cappedAnisotropy;
      tex.flipY = flipY;
      if (baseTex.image) {
        tex.needsUpdate = true;
      } else {
        sourceLoadWaiters.get(sourceKey)?.add(tex);
      }
    }

    tex.repeat.set(rx, ry);
    if (rotation !== 0) {
      tex.center.set(0.5, 0.5);
      tex.rotation = rotation;
    } else {
      tex.center.set(0, 0);
      tex.rotation = 0;
    }

    textureVariantCache.set(variantKey, tex);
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
 * Mediterranean Pine Needles Foliage PBR Maps (preserved procedural alpha/needle texture)
 */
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

/**
 * Framed Minimalist Abstract Artwork (Living Room Concrete Wall)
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

/**
 * Photometrically calibrated linear-space tints (color * GPUOpen sRGB albedoMap)
 * Preserves authentic luminance across all 8 architectural palettes without crushed blacks.
 */
const PBR_PALETTE_TINTS = {
  moderno: {
    boardConcrete: '#e6e1d8',
    woodFloor: '#ffe0b8',
    woodBeam: '#efc496',
    woodWalnut: '#9a653f',
    veinedMarble: '#fffaf2',
    travertine: '#fff5e6',
    boucleSofa: '#fffaf2',
    juteRug: '#f7e8d2',
    wallPlaster: '#fffbf2',
    limewashWall: '#f8f2e8',
    accentFabric: '#efe0cb',
    cognacLeather: '#ffd2aa',
    cabinetMatteDark: '#1c1d20',
    matteBlackMetal: '#17181b'
  },
  escandinavo: {
    boardConcrete: '#ffffff',
    woodFloor: '#ffffff',
    woodBeam: '#f7efe2',
    woodWalnut: '#e0c6a4',
    veinedMarble: '#f2f6fa',
    travertine: '#f5f6f8',
    boucleSofa: '#ffffff',
    juteRug: '#ffffff',
    wallPlaster: '#f2f6ff',
    limewashWall: '#ffffff',
    accentFabric: '#f8f5ef',
    cognacLeather: '#ffe8d4',
    cabinetMatteDark: '#363b40',
    matteBlackMetal: '#2a2e33'
  },
  warmLuxury: {
    boardConcrete: '#bdb5aa',
    woodFloor: '#b4825a',
    woodBeam: '#9c6d48',
    woodWalnut: '#683d22',
    veinedMarble: '#f5e6d3',
    travertine: '#e4cfb2',
    boucleSofa: '#f2e7d8',
    juteRug: '#dec3a2',
    wallPlaster: '#f2e5d2',
    limewashWall: '#e8dac6',
    accentFabric: '#d4b18e',
    cognacLeather: '#cc9470',
    cabinetMatteDark: '#141210',
    matteBlackMetal: '#2b221a'
  },
  japandi: {
    boardConcrete: '#ece4d7',
    woodFloor: '#f6ebd8',
    woodBeam: '#e8dac2',
    woodWalnut: '#d6c2a5',
    veinedMarble: '#f7f3eb',
    travertine: '#efe7da',
    boucleSofa: '#f5efe4',
    juteRug: '#e6dcc8',
    wallPlaster: '#f9f5ed',
    limewashWall: '#f1eadc',
    accentFabric: '#dcd3c4',
    cognacLeather: '#e0bc9b',
    cabinetMatteDark: '#2c2926',
    matteBlackMetal: '#252320'
  },
  industrial: {
    boardConcrete: '#a6a8ab',
    woodFloor: '#b4b2ae',
    woodBeam: '#c7a27e',
    woodWalnut: '#8d735b',
    veinedMarble: '#eceae4',
    travertine: '#cfc9be',
    boucleSofa: '#c9936d',
    juteRug: '#b5afa5',
    wallPlaster: '#c8c6c2',
    limewashWall: '#dedbd4',
    accentFabric: '#b07b58',
    cognacLeather: '#b87b52',
    cabinetMatteDark: '#6b727a',
    matteBlackMetal: '#484f57'
  },
  mediterraneo: {
    boardConcrete: '#f4ecdf',
    woodFloor: '#f2d3ad',
    woodBeam: '#e2bd92',
    woodWalnut: '#b88559',
    veinedMarble: '#f2e6d0',
    travertine: '#f6ead6',
    boucleSofa: '#fcf8ef',
    juteRug: '#ece0cc',
    wallPlaster: '#fdf9f1',
    limewashWall: '#f7f0e2',
    accentFabric: '#e8d8c2',
    cognacLeather: '#e5b186',
    cabinetMatteDark: '#2f2b27',
    matteBlackMetal: '#2a2622'
  },
  darkLuxury: {
    boardConcrete: '#8a8680',
    woodFloor: '#8c6142',
    woodBeam: '#785136',
    woodWalnut: '#593923',
    veinedMarble: '#ddd0be',
    travertine: '#b8aa96',
    boucleSofa: '#e2d9cd',
    juteRug: '#a39788',
    wallPlaster: '#96938e',
    limewashWall: '#84817c',
    accentFabric: '#a69887',
    cognacLeather: '#9c6344',
    cabinetMatteDark: '#3f3c40',
    matteBlackMetal: '#4a4035'
  },
  midCentury: {
    boardConcrete: '#d9cfc0',
    woodFloor: '#e5aa78',
    woodBeam: '#d69764',
    woodWalnut: '#9c5e36',
    veinedMarble: '#faf4ea',
    travertine: '#efe2ce',
    boucleSofa: '#ebe0cc',
    juteRug: '#dec9ac',
    wallPlaster: '#f7f0e4',
    limewashWall: '#eee4d3',
    accentFabric: '#d6ab7f',
    cognacLeather: '#d88652',
    cabinetMatteDark: '#24201c',
    matteBlackMetal: '#1d1b18'
  }
};

// Pre-warmed texture sets across all 8 presets so switching has zero HTTP requests or frame stalls
const paletteMapCache = {};

function ensurePaletteMapCaches() {
  if (!paletteMapCache.lightMarble) {
    paletteMapCache.lightMarble = loadPbrSet('cream-onyx', {
      repeat: [1, 1],
      anisotropy: 4,
      maps: ['albedo', 'normal', 'roughness']
    });
  }
  if (!paletteMapCache.darkMarble) {
    paletteMapCache.darkMarble = {
      ...loadPbrSet('marble-variable-color', {
        repeat: [1, 1],
        anisotropy: 4,
        maps: ['albedo', 'roughness']
      }),
      normalMap: paletteMapCache.lightMarble.normalMap
    };
  }
  if (!paletteMapCache.oakWood) {
    paletteMapCache.oakWood = loadPbrSet('pale-oak-solid-wood', {
      repeat: [1, 1],
      anisotropy: 4,
      maps: ['albedo', 'normal', 'roughness']
    });
  }
  if (!paletteMapCache.beechWood) {
    paletteMapCache.beechWood = loadPbrSet('european-beech-hardwood', {
      repeat: [1, 1],
      anisotropy: 4,
      maps: ['albedo', 'normal', 'roughness']
    });
  }
  if (!paletteMapCache.concretePlanks) {
    paletteMapCache.concretePlanks = loadPbrSet('concrete-planks', {
      repeat: [1, 1],
      anisotropy: 4,
      maps: ['albedo', 'normal', 'roughness']
    });
  }
  if (!paletteMapCache.concretePlain) {
    paletteMapCache.concretePlain = loadPbrSet('concrete-plain', {
      repeat: [1, 1],
      anisotropy: 4,
      maps: ['albedo', 'normal', 'roughness']
    });
  }
  if (!paletteMapCache.cleanPlaster) {
    paletteMapCache.cleanPlaster = loadPbrSet('th-clean-plaster', {
      repeat: [1, 1],
      anisotropy: 4,
      maps: ['albedo', 'normal', 'roughness']
    });
  }
  if (!paletteMapCache.grayPlaster) {
    paletteMapCache.grayPlaster = loadPbrSet('th-gray-plaster', {
      repeat: [1, 1],
      anisotropy: 4,
      maps: ['albedo', 'normal', 'roughness']
    });
  }
  if (!paletteMapCache.travertineTiles) {
    paletteMapCache.travertineTiles = loadPbrSet('th-beige-marble-tiles', {
      repeat: [1, 1],
      anisotropy: 4,
      maps: ['albedo', 'normal', 'roughness']
    });
  }
  if (!paletteMapCache.boucleFabric) {
    paletteMapCache.boucleFabric = loadPbrSet('porcelain-ramie-fabric', {
      repeat: [1, 1],
      anisotropy: 4,
      maps: ['albedo', 'normal', 'roughness']
    });
  }
  if (!paletteMapCache.linenFabric) {
    paletteMapCache.linenFabric = loadPbrSet('linen-hikari-fabric', {
      repeat: [1, 1],
      anisotropy: 4,
      maps: ['albedo', 'normal', 'roughness']
    });
  }
  if (!paletteMapCache.brownLeather) {
    paletteMapCache.brownLeather = loadPbrSet('th-brown-leather', {
      repeat: [1, 1],
      anisotropy: 4,
      maps: ['albedo', 'normal', 'roughness']
    });
  }
  if (!paletteMapCache.aluminumMatte) {
    paletteMapCache.aluminumMatte = loadPbrSet('aluminum-matte', {
      repeat: [1, 1],
      anisotropy: 4,
      maps: ['albedo', 'normal', 'roughness']
    });
  }
  if (!paletteMapCache.blackPlastic) {
    paletteMapCache.blackPlastic = {
      map: null,
      normalMap: loadPbrSet('black-plastic', {
        repeat: [1, 1],
        anisotropy: 4,
        maps: ['normal']
      }).normalMap,
      roughnessMap: null
    };
  }
  return paletteMapCache;
}

const PALETTE_PRESET_CONFIG = {
  moderno: {
    maps: {
      woodFloor: 'oakWood',
      woodBeam: 'oakWood',
      woodWalnut: 'beechWood',
      boardConcrete: 'concretePlanks',
      wallPlaster: 'grayPlaster',
      limewashWall: 'cleanPlaster',
      veinedMarble: 'lightMarble',
      travertine: 'travertineTiles',
      boucleSofa: 'boucleFabric',
      accentFabric: 'linenFabric',
      juteRug: 'linenFabric',
      cognacLeather: 'brownLeather',
      matteBlackMetal: 'aluminumMatte',
      cabinetMatteDark: 'blackPlastic'
    },
    scalars: {
      veinedMarble: { clearcoat: 0.38, clearcoatRoughness: 0.16, roughness: 1.0 },
      matteBlackMetal: { metalness: 0.78, roughness: 1.0 },
      cabinetMatteDark: { metalness: 0.16, roughness: 0.42 },
      cognacLeather: { clearcoat: 0.16, clearcoatRoughness: 0.38, roughness: 0.82 }
    }
  },
  escandinavo: {
    maps: {
      woodFloor: 'oakWood',
      woodBeam: 'oakWood',
      woodWalnut: 'beechWood',
      boardConcrete: 'concretePlanks',
      wallPlaster: 'grayPlaster',
      limewashWall: 'cleanPlaster',
      veinedMarble: 'lightMarble',
      travertine: 'travertineTiles',
      boucleSofa: 'boucleFabric',
      accentFabric: 'linenFabric',
      juteRug: 'linenFabric',
      cognacLeather: 'brownLeather',
      matteBlackMetal: 'aluminumMatte',
      cabinetMatteDark: 'blackPlastic'
    },
    scalars: {
      veinedMarble: { clearcoat: 0.38, clearcoatRoughness: 0.16, roughness: 1.0 },
      matteBlackMetal: { metalness: 0.78, roughness: 1.0 },
      cabinetMatteDark: { metalness: 0.16, roughness: 0.42 },
      cognacLeather: { clearcoat: 0.16, clearcoatRoughness: 0.38, roughness: 0.82 }
    }
  },
  warmLuxury: {
    maps: {
      woodFloor: 'oakWood',
      woodBeam: 'oakWood',
      woodWalnut: 'beechWood',
      boardConcrete: 'concretePlanks',
      wallPlaster: 'grayPlaster',
      limewashWall: 'cleanPlaster',
      veinedMarble: 'darkMarble',
      travertine: 'travertineTiles',
      boucleSofa: 'boucleFabric',
      accentFabric: 'linenFabric',
      juteRug: 'linenFabric',
      cognacLeather: 'brownLeather',
      matteBlackMetal: 'aluminumMatte',
      cabinetMatteDark: 'blackPlastic'
    },
    scalars: {
      veinedMarble: { clearcoat: 0.44, clearcoatRoughness: 0.14, roughness: 1.0 },
      matteBlackMetal: { metalness: 0.78, roughness: 1.0 },
      cabinetMatteDark: { metalness: 0.16, roughness: 0.42 },
      cognacLeather: { clearcoat: 0.20, clearcoatRoughness: 0.38, roughness: 0.80 }
    }
  },
  japandi: {
    maps: {
      woodFloor: 'oakWood',
      woodBeam: 'oakWood',
      woodWalnut: 'oakWood',
      boardConcrete: 'cleanPlaster',
      wallPlaster: 'cleanPlaster',
      limewashWall: 'cleanPlaster',
      veinedMarble: 'lightMarble',
      travertine: 'travertineTiles',
      boucleSofa: 'linenFabric',
      accentFabric: 'linenFabric',
      juteRug: 'linenFabric',
      cognacLeather: 'brownLeather',
      matteBlackMetal: 'aluminumMatte',
      cabinetMatteDark: 'blackPlastic'
    },
    scalars: {
      veinedMarble: { clearcoat: 0.18, clearcoatRoughness: 0.28, roughness: 1.0 },
      matteBlackMetal: { metalness: 0.72, roughness: 1.0 },
      cabinetMatteDark: { metalness: 0.12, roughness: 0.52 },
      cognacLeather: { clearcoat: 0.12, clearcoatRoughness: 0.38, roughness: 0.86 }
    }
  },
  industrial: {
    maps: {
      woodFloor: 'concretePlain',
      woodBeam: 'oakWood',
      woodWalnut: 'beechWood',
      boardConcrete: 'concretePlain',
      wallPlaster: 'concretePlain',
      limewashWall: 'cleanPlaster',
      veinedMarble: 'lightMarble',
      travertine: 'travertineTiles',
      boucleSofa: 'brownLeather',
      accentFabric: 'brownLeather',
      juteRug: 'linenFabric',
      cognacLeather: 'brownLeather',
      matteBlackMetal: 'aluminumMatte',
      cabinetMatteDark: 'aluminumMatte'
    },
    scalars: {
      veinedMarble: { clearcoat: 0.24, clearcoatRoughness: 0.24, roughness: 1.0 },
      matteBlackMetal: { metalness: 0.85, roughness: 0.55 },
      cabinetMatteDark: { metalness: 0.80, roughness: 0.58 },
      cognacLeather: { clearcoat: 0.22, clearcoatRoughness: 0.38, roughness: 0.78 }
    }
  },
  mediterraneo: {
    maps: {
      woodFloor: 'beechWood',
      woodBeam: 'beechWood',
      woodWalnut: 'beechWood',
      boardConcrete: 'cleanPlaster',
      wallPlaster: 'cleanPlaster',
      limewashWall: 'cleanPlaster',
      veinedMarble: 'travertineTiles',
      travertine: 'travertineTiles',
      boucleSofa: 'boucleFabric',
      accentFabric: 'linenFabric',
      juteRug: 'linenFabric',
      cognacLeather: 'brownLeather',
      matteBlackMetal: 'aluminumMatte',
      cabinetMatteDark: 'blackPlastic'
    },
    scalars: {
      veinedMarble: { clearcoat: 0.22, clearcoatRoughness: 0.26, roughness: 0.88 },
      matteBlackMetal: { metalness: 0.74, roughness: 1.0 },
      cabinetMatteDark: { metalness: 0.16, roughness: 0.45 },
      cognacLeather: { clearcoat: 0.16, clearcoatRoughness: 0.38, roughness: 0.82 }
    }
  },
  darkLuxury: {
    maps: {
      woodFloor: 'beechWood',
      woodBeam: 'beechWood',
      woodWalnut: 'beechWood',
      boardConcrete: 'grayPlaster',
      wallPlaster: 'grayPlaster',
      limewashWall: 'grayPlaster',
      veinedMarble: 'darkMarble',
      travertine: 'travertineTiles',
      boucleSofa: 'boucleFabric',
      accentFabric: 'linenFabric',
      juteRug: 'linenFabric',
      cognacLeather: 'brownLeather',
      matteBlackMetal: 'aluminumMatte',
      cabinetMatteDark: 'aluminumMatte'
    },
    scalars: {
      veinedMarble: { clearcoat: 0.48, clearcoatRoughness: 0.12, roughness: 0.92 },
      matteBlackMetal: { metalness: 0.84, roughness: 0.62 },
      cabinetMatteDark: { metalness: 0.75, roughness: 0.48 },
      cognacLeather: { clearcoat: 0.22, clearcoatRoughness: 0.38, roughness: 0.76 }
    }
  },
  midCentury: {
    maps: {
      woodFloor: 'beechWood',
      woodBeam: 'beechWood',
      woodWalnut: 'beechWood',
      boardConcrete: 'concretePlanks',
      wallPlaster: 'grayPlaster',
      limewashWall: 'cleanPlaster',
      veinedMarble: 'lightMarble',
      travertine: 'travertineTiles',
      boucleSofa: 'linenFabric',
      accentFabric: 'linenFabric',
      juteRug: 'linenFabric',
      cognacLeather: 'brownLeather',
      matteBlackMetal: 'aluminumMatte',
      cabinetMatteDark: 'blackPlastic'
    },
    scalars: {
      veinedMarble: { clearcoat: 0.34, clearcoatRoughness: 0.18, roughness: 1.0 },
      matteBlackMetal: { metalness: 0.78, roughness: 1.0 },
      cabinetMatteDark: { metalness: 0.16, roughness: 0.42 },
      cognacLeather: { clearcoat: 0.22, clearcoatRoughness: 0.32, roughness: 0.76 }
    }
  }
};

/**
 * Create the complete shared PBR material registry for Villa Pinar (36 named materials)
 */
export function createMaterialLibrary() {
  const tints = PBR_PALETTE_TINTS.moderno;
  const caches = ensurePaletteMapCaches();
  const marbleCaches = caches;

  const woodFloorMaps = caches.oakWood;
  const woodBeamMaps = caches.oakWood;
  const woodWalnutMaps = caches.beechWood;
  const woodCladdingMaps = caches.beechWood;

  const concretePlanksMaps = caches.concretePlanks;
  const polishedConcreteMaps = caches.concretePlain;
  const garageCeilingMaps = caches.concretePlain;

  const wallPlasterMaps = caches.grayPlaster;
  const ceilingPlasterMaps = caches.grayPlaster;
  const limewashWallMaps = caches.cleanPlaster;
  const travertineMaps = caches.travertineTiles;
  const boucleSofaMaps = caches.boucleFabric;

  const linenFabricMaps = caches.linenFabric;
  const accentFabricMaps = linenFabricMaps;
  const juteRugMaps = linenFabricMaps;
  const sheerCurtainMaps = linenFabricMaps;

  const cognacLeatherMaps = caches.brownLeather;

  const aluminumMatteMaps = caches.aluminumMatte;
  const matteBlackMetalMaps = aluminumMatteMaps;
  const roofFasciaMaps = aluminumMatteMaps;

  const cabinetPlasticMaps = caches.blackPlastic;
  const poolTileMaps = loadPbrSet('concrete-tiles', {
    repeat: [1, 1],
    anisotropy: 4,
    maps: ['albedo', 'normal']
  });

  const carPaintMaps = loadPbrSet('car-paint', {
    repeat: [2, 2],
    anisotropy: 4,
    maps: ['normal', 'roughness']
  });
  const carStealthMaps = carPaintMaps;
  const carSilverMaps = carPaintMaps;

  const barkMaps = loadPbrSet('bark-pine', {
    repeat: [2, 4],
    anisotropy: 4,
    maps: ['albedo', 'normal', 'roughness']
  });
  const lawnMaps = loadPbrSet('moss-ground', {
    repeat: [1, 1],
    anisotropy: 4,
    maps: ['albedo', 'normal', 'roughness']
  });
  const soilMaps = loadPbrSet('ground-leaves-cover', {
    repeat: [1, 1],
    anisotropy: 4,
    maps: ['albedo', 'normal', 'roughness']
  });

  const foliageMaps = generatePineFoliageMaps();
  const artMap = generateAbstractArtTexture();

  const materials = {
    woodFloor: new THREE.MeshStandardMaterial({
      name: 'woodFloor',
      color: new THREE.Color(tints.woodFloor),
      map: woodFloorMaps.map,
      normalMap: woodFloorMaps.normalMap,
      normalScale: new THREE.Vector2(0.35, 0.35),
      roughnessMap: woodFloorMaps.roughnessMap,
      roughness: 1.0,
      metalness: 0.0
    }),
    woodBeam: new THREE.MeshStandardMaterial({
      name: 'woodBeam',
      color: new THREE.Color(tints.woodBeam),
      map: woodBeamMaps.map,
      normalMap: woodBeamMaps.normalMap,
      normalScale: new THREE.Vector2(0.3, 0.3),
      roughnessMap: woodBeamMaps.roughnessMap,
      roughness: 1.0,
      metalness: 0.0
    }),
    woodWalnut: new THREE.MeshStandardMaterial({
      name: 'woodWalnut',
      color: new THREE.Color(tints.woodWalnut),
      map: woodWalnutMaps.map,
      normalMap: woodWalnutMaps.normalMap,
      normalScale: new THREE.Vector2(0.3, 0.3),
      roughnessMap: woodWalnutMaps.roughnessMap,
      roughness: 1.0,
      metalness: 0.0
    }),
    woodCladding: new THREE.MeshStandardMaterial({
      name: 'woodCladding',
      color: new THREE.Color('#d99a62'),
      map: woodCladdingMaps.map,
      normalMap: woodCladdingMaps.normalMap,
      normalScale: new THREE.Vector2(0.65, 0.65),
      roughnessMap: woodCladdingMaps.roughnessMap,
      roughness: 1.0,
      metalness: 0.0
    }),
    boardConcrete: new THREE.MeshStandardMaterial({
      name: 'boardConcrete',
      color: new THREE.Color(tints.boardConcrete),
      map: concretePlanksMaps.map,
      normalMap: concretePlanksMaps.normalMap,
      normalScale: new THREE.Vector2(0.55, 0.55),
      roughnessMap: concretePlanksMaps.roughnessMap,
      roughness: 1.0,
      metalness: 0.0
    }),
    polishedConcrete: new THREE.MeshPhysicalMaterial({
      name: 'polishedConcrete',
      color: new THREE.Color('#9fa3a8'),
      map: polishedConcreteMaps.map,
      normalMap: polishedConcreteMaps.normalMap,
      normalScale: new THREE.Vector2(0.28, 0.28),
      roughnessMap: polishedConcreteMaps.roughnessMap,
      roughness: 0.65,
      metalness: 0.03,
      clearcoat: 0.28,
      clearcoatRoughness: 0.22,
      envMapIntensity: 0.55
    }),
    wallPlaster: new THREE.MeshStandardMaterial({
      name: 'wallPlaster',
      color: new THREE.Color(tints.wallPlaster),
      map: wallPlasterMaps.map,
      normalMap: wallPlasterMaps.normalMap,
      normalScale: new THREE.Vector2(0.18, 0.18),
      roughnessMap: wallPlasterMaps.roughnessMap,
      roughness: 1.0,
      metalness: 0.0
    }),
    limewashWall: new THREE.MeshStandardMaterial({
      name: 'limewashWall',
      color: new THREE.Color(tints.limewashWall),
      map: limewashWallMaps.map,
      normalMap: limewashWallMaps.normalMap,
      normalScale: new THREE.Vector2(0.28, 0.28),
      roughnessMap: limewashWallMaps.roughnessMap,
      roughness: 1.0,
      metalness: 0.0
    }),
    ceilingWhite: new THREE.MeshStandardMaterial({
      name: 'ceilingWhite',
      color: new THREE.Color('#f5f1ea'),
      normalMap: ceilingPlasterMaps.normalMap,
      normalScale: new THREE.Vector2(0.1, 0.1),
      roughnessMap: ceilingPlasterMaps.roughnessMap,
      roughness: 1.0,
      metalness: 0.0
    }),
    garageCeiling: new THREE.MeshStandardMaterial({
      name: 'garageCeiling',
      color: new THREE.Color('#3e4146'),
      map: garageCeilingMaps.map,
      normalMap: garageCeilingMaps.normalMap,
      normalScale: new THREE.Vector2(0.2, 0.2),
      roughnessMap: garageCeilingMaps.roughnessMap,
      roughness: 0.95,
      metalness: 0.05,
      envMapIntensity: 0.35
    }),
    veinedMarble: new THREE.MeshPhysicalMaterial({
      name: 'veinedMarble',
      color: new THREE.Color(tints.veinedMarble),
      map: marbleCaches.lightMarble.map,
      normalMap: marbleCaches.lightMarble.normalMap,
      normalScale: new THREE.Vector2(0.25, 0.25),
      roughnessMap: marbleCaches.lightMarble.roughnessMap,
      roughness: 1.0,
      metalness: 0.02,
      clearcoat: 0.38,
      clearcoatRoughness: 0.16
    }),
    travertine: new THREE.MeshStandardMaterial({
      name: 'travertine',
      color: new THREE.Color(tints.travertine),
      map: travertineMaps.map,
      normalMap: travertineMaps.normalMap,
      normalScale: new THREE.Vector2(0.35, 0.35),
      roughnessMap: travertineMaps.roughnessMap,
      roughness: 0.85,
      metalness: 0.0
    }),
    boucleSofa: new THREE.MeshStandardMaterial({
      name: 'boucleSofa',
      color: new THREE.Color(tints.boucleSofa),
      map: boucleSofaMaps.map,
      normalMap: boucleSofaMaps.normalMap,
      normalScale: new THREE.Vector2(0.45, 0.45),
      roughnessMap: boucleSofaMaps.roughnessMap,
      roughness: 1.0,
      metalness: 0.0
    }),
    accentFabric: new THREE.MeshStandardMaterial({
      name: 'accentFabric',
      color: new THREE.Color(tints.accentFabric),
      map: accentFabricMaps.map,
      normalMap: accentFabricMaps.normalMap,
      normalScale: new THREE.Vector2(0.35, 0.35),
      roughnessMap: accentFabricMaps.roughnessMap,
      roughness: 1.0,
      metalness: 0.0
    }),
    juteRug: new THREE.MeshStandardMaterial({
      name: 'juteRug',
      color: new THREE.Color(tints.juteRug),
      map: juteRugMaps.map,
      normalMap: juteRugMaps.normalMap,
      normalScale: new THREE.Vector2(0.55, 0.55),
      roughnessMap: juteRugMaps.roughnessMap,
      roughness: 1.0,
      metalness: 0.0
    }),
    cognacLeather: new THREE.MeshPhysicalMaterial({
      name: 'cognacLeather',
      color: new THREE.Color(tints.cognacLeather),
      map: cognacLeatherMaps.map,
      normalMap: cognacLeatherMaps.normalMap,
      normalScale: new THREE.Vector2(0.45, 0.45),
      roughnessMap: cognacLeatherMaps.roughnessMap,
      roughness: 0.82,
      metalness: 0.0,
      clearcoat: 0.16,
      clearcoatRoughness: 0.38
    }),
    sheerCurtain: new THREE.MeshPhysicalMaterial({
      name: 'sheerCurtain',
      color: new THREE.Color('#f1ece2'),
      normalMap: sheerCurtainMaps.normalMap,
      normalScale: new THREE.Vector2(0.25, 0.25),
      roughnessMap: sheerCurtainMaps.roughnessMap,
      roughness: 1.0,
      metalness: 0.0,
      transparent: true,
      opacity: 0.62,
      side: THREE.DoubleSide,
      depthWrite: false
    }),
    matteBlackMetal: new THREE.MeshStandardMaterial({
      name: 'matteBlackMetal',
      color: new THREE.Color(tints.matteBlackMetal),
      map: matteBlackMetalMaps.map,
      normalMap: matteBlackMetalMaps.normalMap,
      normalScale: new THREE.Vector2(0.2, 0.2),
      roughnessMap: matteBlackMetalMaps.roughnessMap,
      roughness: 1.0,
      metalness: 0.78,
      envMapIntensity: 0.9
    }),
    cabinetMatteDark: new THREE.MeshStandardMaterial({
      name: 'cabinetMatteDark',
      color: new THREE.Color(tints.cabinetMatteDark),
      normalMap: cabinetPlasticMaps.normalMap,
      normalScale: new THREE.Vector2(0.18, 0.18),
      roughness: 0.42,
      metalness: 0.16
    }),
    roofFascia: new THREE.MeshStandardMaterial({
      name: 'roofFascia',
      color: new THREE.Color('#222428'),
      map: roofFasciaMaps.map,
      normalMap: roofFasciaMaps.normalMap,
      normalScale: new THREE.Vector2(0.2, 0.2),
      roughness: 0.86,
      metalness: 0.18,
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
      color: new THREE.Color('#28b4d4'),
      map: poolTileMaps.map,
      normalMap: poolTileMaps.normalMap,
      normalScale: new THREE.Vector2(0.3, 0.3),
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
      normalMap: carStealthMaps.normalMap,
      normalScale: new THREE.Vector2(0.08, 0.08),
      roughnessMap: carStealthMaps.roughnessMap,
      roughness: 0.95,
      metalness: 0.65,
      clearcoat: 0.25,
      clearcoatRoughness: 0.32
    }),
    carMetallicSilver: new THREE.MeshPhysicalMaterial({
      name: 'carMetallicSilver',
      color: new THREE.Color('#7c8691'),
      normalMap: carSilverMaps.normalMap,
      normalScale: new THREE.Vector2(0.08, 0.08),
      roughnessMap: carSilverMaps.roughnessMap,
      roughness: 1.0,
      metalness: 0.72,
      clearcoat: 0.18,
      clearcoatRoughness: 0.32,
      envMapIntensity: 0.40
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
      color: new THREE.Color('#e8d8cc'),
      map: barkMaps.map,
      normalMap: barkMaps.normalMap,
      normalScale: new THREE.Vector2(0.7, 0.7),
      roughnessMap: barkMaps.roughnessMap,
      roughness: 1.0,
      metalness: 0.0,
      envMapIntensity: 0.35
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
      color: new THREE.Color('#88b45c'),
      map: lawnMaps.map,
      normalMap: lawnMaps.normalMap,
      normalScale: new THREE.Vector2(0.45, 0.45),
      roughnessMap: lawnMaps.roughnessMap,
      roughness: 1.0,
      metalness: 0.0,
      envMapIntensity: 0.25
    }),
    pineSoil: new THREE.MeshStandardMaterial({
      name: 'pineSoil',
      color: new THREE.Color('#9e846c'),
      map: soilMaps.map,
      normalMap: soilMaps.normalMap,
      normalScale: new THREE.Vector2(0.5, 0.5),
      roughnessMap: soilMaps.roughnessMap,
      roughness: 1.0,
      metalness: 0.0,
      envMapIntensity: 0.25
    })
  };

  return materials;
}

/**
 * Smoothly transition materials + swap pre-cached PBR maps across all 8 Interior Style Palettes
 */
export function applyMaterialPalette(materials, paletteId = 'moderno', animate = true) {
  if (!materials) return;
  const p = MATERIAL_PALETTES[paletteId] || MATERIAL_PALETTES.moderno;
  const tints = PBR_PALETTE_TINTS[p.id] || PBR_PALETTE_TINTS.moderno;
  const presetCfg = PALETTE_PRESET_CONFIG[p.id] || PALETTE_PRESET_CONFIG.moderno;
  const caches = ensurePaletteMapCaches();
  const dur = animate ? 0.55 : 0;

  const swapMapSet = (mat, set) => {
    if (!mat || !set) return;
    let changed = false;
    for (const slot of ['map', 'normalMap', 'roughnessMap']) {
      const nextVal = set[slot] ?? null;
      if (mat[slot] !== nextVal) {
        mat[slot] = nextVal;
        changed = true;
      }
    }
    if (changed) mat.needsUpdate = true;
  };

  for (const [matKey, cacheKey] of Object.entries(presetCfg.maps)) {
    swapMapSet(materials[matKey], caches[cacheKey]);
  }

  const tweenColor = (mat, hex) => {
    if (!mat || !mat.color || !hex) return;
    const target = new THREE.Color(hex);
    gsap.killTweensOf(mat.color);
    if (dur === 0) {
      mat.color.copy(target);
    } else {
      gsap.to(mat.color, {
        r: target.r,
        g: target.g,
        b: target.b,
        duration: dur,
        ease: 'power2.out',
        overwrite: 'auto'
      });
    }
  };

  for (const [key, hex] of Object.entries(tints)) {
    tweenColor(materials[key], hex);
  }

  const tweenScalars = (mat, props) => {
    if (!mat || !props) return;
    gsap.killTweensOf(mat);
    if (dur === 0) {
      Object.assign(mat, props);
    } else {
      gsap.to(mat, {
        ...props,
        duration: dur,
        ease: 'power2.out',
        overwrite: 'auto'
      });
    }
  };

  for (const [matKey, scalarProps] of Object.entries(presetCfg.scalars)) {
    tweenScalars(materials[matKey], scalarProps);
  }

  if (materials.boardConcrete) {
    gsap.killTweensOf(materials.boardConcrete);
    materials.boardConcrete.roughness = 1.0;
    materials.boardConcrete.metalness = 0.0;
  }
}

const TEXTURE_SLOTS = [
  'map',
  'normalMap',
  'roughnessMap',
  'metalnessMap',
  'aoMap',
  'emissiveMap',
  'alphaMap',
  'envMap',
  'lightMap',
  'bumpMap',
  'displacementMap',
  'clearcoatMap',
  'clearcoatNormalMap',
  'clearcoatRoughnessMap'
];

/**
 * Dispose all materials and deduplicated textures (including shared foliage & pre-cached marble maps)
 */
export function disposeMaterialLibrary(materials) {
  const textures = new Set();
  const collectSet = (obj) => {
    if (!obj) return;
    for (const slot of TEXTURE_SLOTS) {
      if (obj[slot]?.isTexture) {
        textures.add(obj[slot]);
      }
    }
  };

  for (const mat of Object.values(materials || {})) {
    if (!mat) continue;
    gsap.killTweensOf(mat);
    if (mat.color) gsap.killTweensOf(mat.color);
    collectSet(mat);
  }
  for (const cached of Object.values(paletteMapCache)) {
    collectSet(cached);
  }
  for (const tex of sourceTextureCache.values()) {
    if (tex?.isTexture) textures.add(tex);
  }
  for (const tex of textureVariantCache.values()) {
    if (tex?.isTexture) textures.add(tex);
  }
  for (const tex of textures) {
    tex.dispose();
  }
  for (const key of Object.keys(paletteMapCache)) {
    delete paletteMapCache[key];
  }
  sourceTextureCache.clear();
  textureVariantCache.clear();
  sourceLoadWaiters.clear();
  for (const mat of Object.values(materials || {})) {
    if (mat?.isMaterial) {
      mat.dispose();
    }
  }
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


#!/usr/bin/env node
/**
 * Villa Pinar — GPUOpen Material Library Fetcher, Dynamic .mtlx Graph Evaluator & Sharp WebP Optimizer
 *
 * Downloads MIT Public Domain 1k 8b packages from https://api.matlib.gpuopen.com,
 * dynamically parses MaterialX (.mtlx) XML nodegraphs to determine exact texture files,
 * channel extraction indices (0=R, 1=G, 2=B, 3=A), and affine calibration ranges,
 * then outputs Three.js-ready WebP maps + manifest.json under assets/materials/<slug>/.
 */

import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { pathToFileURL } from 'node:url';
import sharp from 'sharp';

const API_BASE = 'https://api.matlib.gpuopen.com/api';

const CHANNEL_NAMES = ['red', 'green', 'blue', 'alpha'];

/**
 * 30-material MIT Public Domain catalog (19 active Villa Pinar slugs + 11 unused alternatives)
 */
export const CATALOG = [
  {
    slug: 'concrete-planks',
    keys: ['boardConcrete'],
    title: 'Concrete Planks',
    materialUuid: '6cd4dfac-0a7b-44c2-81f6-e70ad71d1171',
    packageUuid: 'f28ff446-4cf5-42f2-9527-178006ab9cb3',
    maxSize: 1024,
    milestone: 'M1'
  },
  {
    slug: 'concrete-plain',
    keys: ['polishedConcrete', 'garageCeiling'],
    title: 'Concrete Plain',
    materialUuid: '7ed0daf7-d43f-4bff-a720-b4abff1d8851',
    packageUuid: '776d4a11-c4b3-4a90-a1a5-0b9c0aa6a5ea',
    maxSize: 1024,
    milestone: 'M2'
  },
  {
    slug: 'concrete-tiles',
    keys: ['poolTile'],
    title: 'Concrete Tiles',
    materialUuid: 'ebfe7ed1-9aa3-4f9d-af2b-765faf848c60',
    packageUuid: '08cd4d15-89af-471e-adaf-51599dd3f46e',
    maxSize: 1024,
    milestone: 'M2'
  },
  {
    slug: 'pale-oak-solid-wood',
    keys: ['woodFloor', 'woodBeam'],
    title: 'Pale Oak Solid Wood',
    materialUuid: 'ca0978cd-367c-4ee8-9527-ace8bf030f99',
    packageUuid: '544b2e55-6425-4691-a483-c43cce1fdf48',
    maxSize: 1024,
    milestone: 'M2'
  },
  {
    slug: 'european-beech-hardwood',
    keys: ['woodCladding', 'woodWalnut'],
    title: 'European Beech Hardwood',
    materialUuid: 'ec63ffd7-32c7-4890-a76c-bc7eaad9639c',
    packageUuid: '2223ed34-56b2-4a2a-b9d2-0c35e5ea0b6f',
    maxSize: 1024,
    milestone: 'M2'
  },
  {
    slug: 'stack-bond-brown-wood',
    keys: [],
    title: 'Stack Bond Brown Wood',
    materialUuid: '4f60c9d9-8ab2-492a-84fa-1194f91431ba',
    packageUuid: '40eb5bed-5f28-4aa6-9083-f708d968ec03',
    maxSize: 1024,
    milestone: 'M2'
  },
  {
    slug: 'cream-onyx',
    keys: ['veinedMarble'],
    title: 'Cream Onyx',
    materialUuid: '7d7bcda7-97be-4594-99de-b0b6cf753a03',
    packageUuid: '6cf55861-0252-483c-b9d5-6130ca7a5943',
    maxSize: 1024,
    milestone: 'M2'
  },
  {
    slug: 'pale-pink-carrara-marble',
    keys: [],
    title: 'Pale Pink Carrara Marble',
    materialUuid: '2949ebe0-bbda-4ba8-839e-1b5733adb90b',
    packageUuid: 'a21a516f-58df-4963-9eb4-75a7c754fcb6',
    maxSize: 1024,
    milestone: 'M2'
  },
  {
    slug: 'lucia-black-marble',
    keys: [],
    title: 'Lucia Black Marble',
    materialUuid: 'd40f2ae8-5528-433d-9274-f1af7e285d52',
    packageUuid: 'febbfd24-553c-4677-a57e-8dd6883da462',
    maxSize: 1024,
    milestone: 'M2'
  },
  {
    slug: 'marble-variable-color',
    keys: ['veinedMarbleWarmLuxury'],
    title: 'Marble Variable Color',
    materialUuid: '24f8a9c2-439e-4650-8256-d2ab22ea7a30',
    packageUuid: '936fb969-53df-4621-8626-1b3bb793c9b1',
    maxSize: 1024,
    milestone: 'M4'
  },
  {
    slug: 'semper-marble-gold',
    keys: [],
    title: 'Semper Marble Gold',
    materialUuid: '522f455e-4564-49f5-8311-f197af0a2588',
    packageUuid: '52044165-afac-49c3-a568-60f13f773864',
    maxSize: 1024,
    milestone: 'M2'
  },
  {
    slug: 'travertine-marble',
    keys: [],
    title: 'Travertine Marble',
    materialUuid: '6d6bffde-9beb-47c3-85c2-439d062af8c5',
    packageUuid: '15c90a8a-f219-4867-a08d-28c7e8379273',
    maxSize: 1024,
    milestone: 'M2'
  },
  {
    slug: 'th-beige-marble-tiles',
    keys: ['travertine'],
    title: 'TH: Beige Marble Tiles',
    materialUuid: '6879f4ae-f67d-436e-b868-d6fb93f93b39',
    packageUuid: '4379ce01-c277-4e3f-a968-9de3197b34f3',
    maxSize: 1024,
    milestone: 'M2'
  },
  {
    slug: 'th-gray-plaster',
    keys: ['wallPlaster', 'ceilingWhite'],
    title: 'TH: Gray Plaster',
    materialUuid: '771b01a5-665a-4103-9323-72f37ec63d9f',
    packageUuid: 'ea24a8f8-56ae-48d1-ab9e-0d73f4d46520',
    maxSize: 1024,
    milestone: 'M2'
  },
  {
    slug: 'th-clean-plaster',
    keys: ['limewashWall'],
    title: 'TH: Clean Plaster',
    materialUuid: '21f76d75-6111-45ab-b471-427865c073b0',
    packageUuid: 'cc8b0579-edc8-47b5-af25-a5cb18c34c7c',
    maxSize: 1024,
    milestone: 'M2'
  },
  {
    slug: 'chunky-weave-cushion-fabric',
    keys: [],
    title: 'Chunky Weave Cushion Fabric',
    materialUuid: 'f522ab33-b302-416e-8f38-618dfd7d7b8b',
    packageUuid: 'bf3acf33-914c-4b28-8f1c-3c795e87f405',
    maxSize: 512,
    milestone: 'M2'
  },
  {
    slug: 'porcelain-ramie-fabric',
    keys: ['boucleSofa'],
    title: 'Porcelain Ramie Fabric',
    materialUuid: 'd4d199de-27ee-448b-86bd-1854f0e4be25',
    packageUuid: '7cdbdaf3-d0b8-4aa4-a1f8-ac33f7e79000',
    maxSize: 512,
    milestone: 'M2'
  },
  {
    slug: 'linen-hikari-fabric',
    keys: ['accentFabric', 'juteRug', 'sheerCurtain'],
    title: 'Linen Hikari Fabric',
    materialUuid: 'b996dcee-70d4-4d19-9974-48f0ce92f6d6',
    packageUuid: '7c6d66a3-c656-4b57-bffd-fb3d00608935',
    maxSize: 512,
    milestone: 'M2'
  },
  {
    slug: 'magnolia-curtain-fabric',
    keys: [],
    title: 'Magnolia Curtain Fabric',
    materialUuid: '3e3a415f-1529-4d4d-8909-5e35ae2ef68a',
    packageUuid: '3e9f4571-5c13-4d0e-9ffa-504c523389e3',
    maxSize: 512,
    milestone: 'M2'
  },
  {
    slug: 'th-brown-leather',
    keys: ['cognacLeather'],
    title: 'TH: Brown Leather',
    materialUuid: '2f568489-6b81-43ab-aa33-cc4f7e32fdce',
    packageUuid: 'd574d280-5440-4bf8-8f04-51592bd7d151',
    maxSize: 512,
    milestone: 'M2'
  },
  {
    slug: 'aluminum-matte',
    keys: ['matteBlackMetal', 'roofFascia'],
    title: 'Aluminum Matte',
    materialUuid: '5936d911-6aed-4197-9117-8eea7cf40d65',
    packageUuid: 'b156e1ec-a7ad-4dfd-a194-19e43befeaea',
    maxSize: 512,
    milestone: 'M2'
  },
  {
    slug: 'aluminum-brushed',
    keys: [],
    title: 'Aluminum Brushed',
    materialUuid: 'c12edfda-a5bd-4469-8147-4a6540a0a213',
    packageUuid: '8c72a069-d395-4e86-a838-b8e2401db29d',
    maxSize: 512,
    milestone: 'M2'
  },
  {
    slug: 'gun-metal',
    keys: [],
    title: 'Gun Metal',
    materialUuid: '9deaf864-9f7f-4e4a-9e8f-ade76c3229d2',
    packageUuid: '9c64888f-f62d-43ba-a180-baeedc1651bf',
    maxSize: 512,
    milestone: 'M2'
  },
  {
    slug: 'black-plastic',
    keys: ['cabinetMatteDark'],
    title: 'Black Plastic',
    materialUuid: 'a031933a-ae09-43f0-88fe-81a793aae4db',
    packageUuid: 'd849d4a8-8dd3-4a64-977c-9e95e0e8cea4',
    maxSize: 512,
    milestone: 'M2'
  },
  {
    slug: 'car-paint',
    keys: ['carStealthBlack', 'carMetallicSilver'],
    title: 'Car Paint',
    materialUuid: 'da6ec531-f5c1-4790-ac14-8a5c51d0314e',
    packageUuid: '0277e2a4-4205-4967-a9d7-a5482e71e1ba',
    maxSize: 512,
    milestone: 'M2'
  },
  {
    slug: 'glazed-mosaic-tiles',
    keys: [],
    title: 'Glazed Mosaic Tiles',
    materialUuid: '89aaa052-7cbd-4eee-8d4e-81a08c0ca4bd',
    packageUuid: 'f38e4ad8-366b-4728-a805-55f56fa38d91',
    maxSize: 1024,
    milestone: 'M2'
  },
  {
    slug: 'bark-pine',
    keys: ['pineBark'],
    title: 'Bark Pine',
    materialUuid: '6401c64f-5068-4302-a2d5-6e8193b03237',
    packageUuid: 'dd2424d8-77e9-416f-ab92-d82baaa0dd35',
    maxSize: 512,
    milestone: 'M2'
  },
  {
    slug: 'ground-leaves-cover',
    keys: ['pineSoil'],
    title: 'Ground Leaves Cover',
    materialUuid: '9d3f922d-16c5-4105-8650-6fc1deae098c',
    packageUuid: 'f8280be0-6bc4-4b75-a1b5-f4417f335f90',
    maxSize: 512,
    milestone: 'M2'
  },
  {
    slug: 'moss-ground',
    keys: ['lawnGrass'],
    title: 'Moss Ground',
    materialUuid: '79c866a3-0ec8-4102-bd2b-c18f92079a22',
    packageUuid: '403e0fa2-da61-4ba8-849f-bf7abf664b59',
    maxSize: 512,
    milestone: 'M2'
  },
  {
    slug: 'th-various-rocks-ground',
    keys: [],
    title: 'TH: Various Rocks Ground',
    materialUuid: '503f50b8-6db1-4d65-b209-8befd7942324',
    packageUuid: 'dc7d9f53-4a41-48e1-ae6d-e4dda12a6c18',
    maxSize: 512,
    milestone: 'M2'
  },
  {
    slug: 'sandstone',
    keys: [],
    title: 'Sandstone',
    materialUuid: 'db903b01-0018-487e-915c-558a6cd7f46c',
    packageUuid: 'e8e8b10a-53ea-4fa1-9d0c-14d1ee4d5d65',
    maxSize: 1024,
    milestone: 'M2'
  }
];

function parseArgs(argv) {
  const opts = {
    only: [],
    all: false,
    includeUnused: false,
    force: false,
    maxSize: 1024,
    outDir: 'assets/materials'
  };

  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === '--all') {
      opts.all = true;
    } else if (arg === '--include-unused') {
      opts.includeUnused = true;
    } else if (arg === '--force') {
      opts.force = true;
    } else if (arg === '--only' && argv[i + 1]) {
      const items = argv[++i].split(',').map((s) => s.trim()).filter(Boolean);
      opts.only.push(...items);
    } else if (arg === '--max-size' && argv[i + 1]) {
      opts.maxSize = Math.max(64, Number.parseInt(argv[++i], 10) || 1024);
    } else if (arg === '--out-dir' && argv[i + 1]) {
      opts.outDir = argv[++i];
    } else if (arg === '--help' || arg === '-h') {
      console.log(
        'Usage: node scripts/fetch-gpuopen-materials.mjs [--only <key|slug,...> | --all [--include-unused]] [--force] [--max-size 1024] [--out-dir assets/materials]'
      );
      process.exit(0);
    } else {
      throw new Error(`Unknown or incomplete CLI argument: ${arg}`);
    }
  }

  if (!opts.all && opts.only.length === 0) {
    throw new Error('Specify either --only <key|slug> or --all');
  }
  return opts;
}

function selectCatalogEntries(opts) {
  if (opts.all) {
    return opts.includeUnused
      ? [...CATALOG]
      : CATALOG.filter((item) => item.keys.length > 0);
  }
  const selected = [];
  const seen = new Set();
  for (const token of opts.only) {
    const lower = token.toLowerCase();
    const matches = CATALOG.filter(
      (item) =>
        item.slug.toLowerCase() === lower ||
        item.keys.some((k) => k.toLowerCase() === lower)
    );
    if (matches.length === 0) {
      throw new Error(`No catalog entry found matching "${token}"`);
    }
    for (const m of matches) {
      if (!seen.has(m.slug)) {
        seen.add(m.slug);
        selected.push(m);
      }
    }
  }
  return selected;
}

// ============================================================================
// Zero-dependency XML AST Parser for MaterialX (.mtlx)
// ============================================================================

function decodeXmlEntities(str) {
  return str
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&amp;/g, '&');
}

export function parseXml(xmlText) {
  const cleaned = xmlText
    .replace(/<\?[\s\S]*?\?>/g, '')
    .replace(/<!--[\s\S]*?-->/g, '');

  const root = { tag: '#root', attrs: {}, children: [] };
  const stack = [root];
  const tagRe = /<(\/?)([a-zA-Z0-9_:-]+)([^>]*?)(\/?)>/g;
  const attrRe = /([a-zA-Z0-9_:-]+)\s*=\s*(?:"([^"]*)"|'([^']*)')/g;

  let match;
  while ((match = tagRe.exec(cleaned)) !== null) {
    const [, closing, tag, rawAttrs, selfClosing] = match;
    if (closing) {
      if (stack.length > 1) stack.pop();
      continue;
    }

    const attrs = {};
    attrRe.lastIndex = 0;
    let aMatch;
    while ((aMatch = attrRe.exec(rawAttrs)) !== null) {
      attrs[aMatch[1]] = decodeXmlEntities(aMatch[2] ?? aMatch[3] ?? '');
    }

    const node = { tag, attrs, children: [] };
    stack[stack.length - 1].children.push(node);
    if (!selfClosing) {
      stack.push(node);
    }
  }
  return root;
}

function walkAst(node, fn) {
  fn(node);
  for (const child of node.children) {
    walkAst(child, fn);
  }
}

function findAll(root, predicate) {
  const results = [];
  walkAst(root, (n) => {
    if (predicate(n)) results.push(n);
  });
  return results;
}

function parseMtlxValue(raw, typeHint = '') {
  if (raw === undefined || raw === null) return null;
  const trimmed = String(raw).trim();
  if (typeHint === 'boolean' || trimmed === 'true' || trimmed === 'false') {
    return trimmed === 'true' ? 1 : 0;
  }
  if (trimmed.includes(',')) {
    const parts = trimmed.split(',').map((v) => Number.parseFloat(v.trim()));
    return parts.every(Number.isFinite) ? parts : trimmed;
  }
  const num = Number.parseFloat(trimmed);
  return Number.isFinite(num) && /^[-+]?(\d+(\.\d*)?|\.\d+)([eE][-+]?\d+)?$/.test(trimmed)
    ? num
    : trimmed;
}

function getInput(node, name) {
  return node.children.find((c) => c.tag === 'input' && c.attrs.name === name) || null;
}

function toScalarNumber(val) {
  if (typeof val === 'number') return val;
  if (Array.isArray(val) && val.length > 0) return val[0];
  return null;
}

function buildFileIndex(rootDir) {
  const files = [];
  const walk = (dir) => {
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) walk(full);
      else files.push(full);
    }
  };
  walk(rootDir);
  return files;
}

function resolveExtractedFile(relOrName, extractDir, allFiles) {
  if (!relOrName) return null;
  const normalized = relOrName.replace(/\\/g, '/').replace(/^\.\//, '');
  const exact = path.join(extractDir, normalized);
  if (fs.existsSync(exact)) return exact;

  const lowerNorm = normalized.toLowerCase();
  const baseLower = path.basename(normalized).toLowerCase();
  const byRel = allFiles.find(
    (f) => path.relative(extractDir, f).replace(/\\/g, '/').toLowerCase() === lowerNorm
  );
  if (byRel) return byRel;
  return allFiles.find((f) => path.basename(f).toLowerCase() === baseLower) || null;
}

function parseMaterialX(mtlxPath, extractDir) {
  const xmlText = fs.readFileSync(mtlxPath, 'utf8');
  const ast = parseXml(xmlText);
  const allFiles = buildFileIndex(extractDir);

  const mtlxRoot = ast.children.find((c) => c.tag === 'materialx') || ast;

  const surfaceMaterials = findAll(mtlxRoot, (n) => n.tag === 'surfacematerial');
  const shaderTypes = new Set(['standard_surface', 'open_pbr_surface', 'gltf_pbr']);
  const topNodes = new Map();
  const nodegraphs = new Map();

  for (const child of mtlxRoot.children) {
    if (child.attrs?.name) {
      if (child.tag === 'nodegraph') {
        nodegraphs.set(child.attrs.name, child);
      } else {
        topNodes.set(child.attrs.name, child);
      }
    }
  }

  let shaderNode = null;
  if (surfaceMaterials.length > 0) {
    const shaderInput = getInput(surfaceMaterials[0], 'surfaceshader');
    if (shaderInput?.attrs.nodename) {
      shaderNode = topNodes.get(shaderInput.attrs.nodename) || null;
    }
  }
  if (!shaderNode) {
    shaderNode = findAll(mtlxRoot, (n) => shaderTypes.has(n.tag))[0] || null;
  }
  if (!shaderNode) {
    throw new Error(`No surface shader found in ${path.basename(mtlxPath)}`);
  }

  const graphContextCache = new Map();
  function getGraphContext(ngName) {
    if (graphContextCache.has(ngName)) return graphContextCache.get(ngName);
    const ngNode = nodegraphs.get(ngName);
    if (!ngNode) return null;
    const nodes = new Map();
    const outputs = new Map();
    for (const child of ngNode.children) {
      if (child.tag === 'output' && child.attrs.name) {
        outputs.set(child.attrs.name, child);
      } else if (child.attrs.name) {
        nodes.set(child.attrs.name, child);
      }
    }
    const ctx = { nodes, outputs };
    graphContextCache.set(ngName, ctx);
    return ctx;
  }

  function evalInput(inputNode, ctx, channelRole, visited) {
    if (!inputNode) return null;
    const { value, nodegraph, output, nodename, type } = inputNode.attrs;

    if (value !== undefined && !nodegraph && !nodename) {
      return { kind: 'const', value: parseMtlxValue(value, type) };
    }
    if (nodegraph) {
      const targetCtx = getGraphContext(nodegraph);
      if (!targetCtx) return null;
      const outNode = targetCtx.outputs.get(output) || [...targetCtx.outputs.values()][0];
      if (!outNode) return null;
      if (outNode.attrs.nodename) {
        return evalNode(outNode.attrs.nodename, targetCtx, channelRole, visited);
      }
      if (outNode.attrs.value !== undefined) {
        return { kind: 'const', value: parseMtlxValue(outNode.attrs.value, outNode.attrs.type) };
      }
      return null;
    }
    if (nodename) {
      return evalNode(nodename, ctx, channelRole, visited);
    }
    return null;
  }

  function evalNode(nodeName, ctx, channelRole, visited = new Set()) {
    const visitKey = `${ctx ? 'ng' : 'top'}:${nodeName}:${channelRole}`;
    if (visited.has(visitKey)) return null;
    const nextVisited = new Set(visited);
    nextVisited.add(visitKey);

    const node = (ctx ? ctx.nodes.get(nodeName) : null) || topNodes.get(nodeName);
    if (!node) return null;

    const tag = node.tag;

    if (tag === 'constant') {
      const valInput = getInput(node, 'value');
      const raw = valInput ? valInput.attrs.value : node.attrs.value;
      return { kind: 'const', value: parseMtlxValue(raw, node.attrs.type) };
    }

    if (tag === 'dot' || tag === 'convert') {
      return evalInput(getInput(node, 'in'), ctx, channelRole, nextVisited);
    }

    if (tag === 'image' || tag === 'tiledimage') {
      const fileInput = getInput(node, 'file');
      const rawFile = fileInput?.attrs.value || '';
      const resolved = resolveExtractedFile(rawFile, extractDir, allFiles);
      const relFile = resolved
        ? path.relative(extractDir, resolved).replace(/\\/g, '/')
        : rawFile;
      return {
        kind: 'image',
        file: relFile,
        resolvedPath: resolved,
        channel: 0,
        scale: 1,
        offset: 0,
        clampLow: 0,
        clampHigh: 1,
        inverted: false,
        usage: node.attrs.GLSLFX_usage || '',
        note: null
      };
    }

    if (tag === 'extract') {
      const src = evalInput(getInput(node, 'in'), ctx, channelRole, nextVisited);
      const idxInput = getInput(node, 'index');
      const idx = Math.max(0, Math.min(3, Number.parseInt(idxInput?.attrs.value ?? '0', 10) || 0));
      if (!src) return null;
      if (src.kind === 'const') {
        const arr = Array.isArray(src.value) ? src.value : [src.value];
        return { kind: 'const', value: arr[idx] ?? arr[0] ?? 0 };
      }
      if (src.kind === 'image') {
        return { ...src, channel: idx };
      }
      return src;
    }

    if (tag === 'normalmap') {
      return evalInput(getInput(node, 'in'), ctx, channelRole, nextVisited);
    }

    if (tag === 'mix') {
      const fg = evalInput(getInput(node, 'fg'), ctx, channelRole, nextVisited);
      const bg = evalInput(getInput(node, 'bg'), ctx, channelRole, nextVisited);
      const mix = evalInput(getInput(node, 'mix'), ctx, channelRole, nextVisited);

      if (mix?.kind === 'const') {
        const m = toScalarNumber(mix.value);
        if (m !== null) {
          if (m <= 1e-6) return bg;
          if (m >= 1 - 1e-6) return fg;
          if (fg?.kind === 'const' && bg?.kind === 'const') {
            const f = toScalarNumber(fg.value);
            const b = toScalarNumber(bg.value);
            if (f !== null && b !== null) {
              return { kind: 'const', value: b * (1 - m) + f * m };
            }
          }
          if (bg?.kind === 'const' && fg?.kind === 'image') {
            const b = toScalarNumber(bg.value);
            if (b !== null) {
              return {
                ...fg,
                scale: fg.scale * m,
                offset: fg.offset * m + b * (1 - m)
              };
            }
          }
          if (fg?.kind === 'const' && bg?.kind === 'image') {
            const f = toScalarNumber(fg.value);
            if (f !== null) {
              return {
                ...bg,
                scale: bg.scale * (1 - m),
                offset: bg.offset * (1 - m) + f * m
              };
            }
          }
        }
      }

      if (fg?.kind === 'const' && bg?.kind === 'const' && mix?.kind === 'image') {
        const f = toScalarNumber(fg.value);
        const b = toScalarNumber(bg.value);
        if (f !== null && b !== null) {
          const newScale = (f - b) * mix.scale;
          const newOffset = b + (f - b) * mix.offset;
          return {
            ...mix,
            scale: newScale,
            offset: newOffset,
            inverted: mix.inverted || f < b
          };
        }
      }

      if (channelRole === 'normal') {
        if (bg?.kind === 'image' && !/bump/i.test(bg.file)) return bg;
        if (fg?.kind === 'image' && !/bump/i.test(fg.file)) return fg;
      }

      if (channelRole === 'albedo') {
        if (bg?.kind === 'image' && fg?.kind === 'const') return bg;
        if (fg?.kind === 'image' && bg?.kind === 'const') return fg;
        if (bg?.kind === 'image') return bg;
        if (fg?.kind === 'image') return fg;
      }

      return bg?.kind === 'image' ? bg : fg || bg;
    }

    if (tag === 'range' || tag === 'remap') {
      const src = evalInput(getInput(node, 'in'), ctx, channelRole, nextVisited);
      const inLow = toScalarNumber(evalInput(getInput(node, 'inlow'), ctx, channelRole, nextVisited)?.value) ?? 0;
      const inHigh = toScalarNumber(evalInput(getInput(node, 'inhigh'), ctx, channelRole, nextVisited)?.value) ?? 1;
      const outLow = toScalarNumber(evalInput(getInput(node, 'outlow'), ctx, channelRole, nextVisited)?.value) ?? 0;
      const outHigh = toScalarNumber(evalInput(getInput(node, 'outhigh'), ctx, channelRole, nextVisited)?.value) ?? 1;
      const span = inHigh - inLow || 1;
      const s = (outHigh - outLow) / span;
      const o = outLow - inLow * s;
      if (src?.kind === 'const') {
        const x = toScalarNumber(src.value) ?? 0;
        return { kind: 'const', value: o + s * x };
      }
      if (src?.kind === 'image') {
        return {
          ...src,
          scale: src.scale * s,
          offset: src.offset * s + o,
          inverted: src.inverted || s < 0
        };
      }
      return src;
    }

    if (tag === 'multiply' || tag === 'add' || tag === 'subtract') {
      const a = evalInput(getInput(node, 'in1'), ctx, channelRole, nextVisited);
      const b = evalInput(getInput(node, 'in2'), ctx, channelRole, nextVisited);
      if (a?.kind === 'const' && b?.kind === 'const') {
        const va = toScalarNumber(a.value) ?? 0;
        const vb = toScalarNumber(b.value) ?? 0;
        if (tag === 'multiply') return { kind: 'const', value: va * vb };
        if (tag === 'add') return { kind: 'const', value: va + vb };
        return { kind: 'const', value: va - vb };
      }
      if (a?.kind === 'image' && b?.kind === 'const') {
        const c = toScalarNumber(b.value) ?? 0;
        if (tag === 'multiply') return { ...a, scale: a.scale * c, offset: a.offset * c };
        if (tag === 'add') return { ...a, offset: a.offset + c };
        return { ...a, offset: a.offset - c };
      }
      if (a?.kind === 'const' && b?.kind === 'image') {
        const c = toScalarNumber(a.value) ?? 0;
        if (tag === 'multiply') return { ...b, scale: b.scale * c, offset: b.offset * c };
        if (tag === 'add') return { ...b, offset: b.offset + c };
        return { ...b, scale: -b.scale, offset: c - b.offset, inverted: !b.inverted };
      }
      if (a?.kind === 'image') {
        return {
          ...a,
          note: a.note || `Secondary <${tag}> term simplified to primary image channel`
        };
      }
      return b;
    }

    if (tag === 'clamp') {
      const src = evalInput(getInput(node, 'in'), ctx, channelRole, nextVisited);
      const low = toScalarNumber(evalInput(getInput(node, 'low'), ctx, channelRole, nextVisited)?.value) ?? 0;
      const high = toScalarNumber(evalInput(getInput(node, 'high'), ctx, channelRole, nextVisited)?.value) ?? 1;
      if (src?.kind === 'const') {
        const v = toScalarNumber(src.value) ?? 0;
        return { kind: 'const', value: Math.min(high, Math.max(low, v)) };
      }
      if (src?.kind === 'image') {
        return {
          ...src,
          clampLow: Math.max(src.clampLow, low),
          clampHigh: Math.min(src.clampHigh, high)
        };
      }
      return src;
    }

    if (tag === 'max') {
      const a = evalInput(getInput(node, 'in1'), ctx, channelRole, nextVisited);
      const b = evalInput(getInput(node, 'in2'), ctx, channelRole, nextVisited);
      if (a?.kind === 'image' && b?.kind === 'image') {
        if (
          a.file === b.file &&
          a.channel === b.channel &&
          a.scale === b.scale &&
          a.offset === b.offset
        ) {
          return a;
        }
        return {
          ...a,
          note: a.note || 'Multi-channel <max> blend simplified to primary channel'
        };
      }
      if (a?.kind === 'image') return a;
      if (b?.kind === 'image') return b;
      const va = toScalarNumber(a?.value) ?? 0;
      const vb = toScalarNumber(b?.value) ?? 0;
      return { kind: 'const', value: Math.max(va, vb) };
    }

    // Generic fallback for unrecognized passthrough nodes
    const fallbackIn = getInput(node, 'in') || getInput(node, 'fg') || getInput(node, 'bg');
    return fallbackIn ? evalInput(fallbackIn, ctx, channelRole, nextVisited) : null;
  }

  const shaderType = shaderNode.tag;
  const findShaderInput = (names) => {
    for (const n of names) {
      const inp = getInput(shaderNode, n);
      if (inp) return inp;
    }
    return null;
  };

  const albedoRes = evalInput(findShaderInput(['base_color']), null, 'albedo', new Set());
  const roughnessRes = evalInput(
    findShaderInput(shaderType === 'gltf_pbr' ? ['roughness', 'specular_roughness'] : ['specular_roughness', 'roughness']),
    null,
    'roughness',
    new Set()
  );
  const metalnessRes = evalInput(
    findShaderInput(shaderType === 'gltf_pbr' ? ['metallic', 'metalness'] : ['metalness', 'metallic']),
    null,
    'metalness',
    new Set()
  );
  const normalRes = evalInput(findShaderInput(['normal']), null, 'normal', new Set());
  const aoRes = evalInput(findShaderInput(['ambient_occlusion', 'occlusion']), null, 'ao', new Set());
  const coatRes = evalInput(findShaderInput(['coat', 'coat_weight', 'clearcoat']), null, 'coat', new Set());
  const coatRoughRes = evalInput(
    findShaderInput(['coat_roughness', 'clearcoat_roughness']),
    null,
    'coatRoughness',
    new Set()
  );

  return {
    shaderType,
    albedo: albedoRes,
    roughness: roughnessRes,
    metalness: metalnessRes,
    normal: normalRes,
    ao: aoRes,
    coat: coatRes,
    coatRoughness: coatRoughRes
  };
}

// ============================================================================
// GPUOpen API Fetch & Archive Handling
// ============================================================================

async function fetchJson(url) {
  const res = await fetch(url);
  if (!res.ok) {
    throw new Error(`HTTP ${res.status} fetching ${url}`);
  }
  return res.json();
}

async function resolveMaterialAndPackage(entry) {
  let matInfo = null;
  try {
    matInfo = await fetchJson(`${API_BASE}/materials/${entry.materialUuid}/`);
  } catch (err) {
    console.warn(`[warn] Material metadata lookup failed for ${entry.slug}: ${err.message}`);
  }

  let pkgUuid = entry.packageUuid;
  let pkgLabel = '1k 8b';
  let downloadUrl = `${API_BASE}/packages/${pkgUuid}/download/`;

  let res = await fetch(downloadUrl);
  if (res.status === 404 && matInfo?.packages?.length) {
    console.warn(`[warn] Package ${pkgUuid} returned 404 for ${entry.slug}; probing /api/materials packages...`);
    for (const pid of matInfo.packages) {
      try {
        const pkgMeta = await fetchJson(`${API_BASE}/packages/${pid}/`);
        if (pkgMeta.label === '1k 8b') {
          pkgUuid = pid;
          pkgLabel = pkgMeta.label;
          downloadUrl = pkgMeta.file_url || `${API_BASE}/packages/${pid}/download/`;
          res = await fetch(downloadUrl);
          if (res.ok) break;
        }
      } catch {
        // continue searching packages
      }
    }
  }

  if (!res.ok) {
    throw new Error(`Failed to download ${entry.slug} package (${res.status} ${res.statusText})`);
  }

  const buffer = Buffer.from(await res.arrayBuffer());
  return {
    buffer,
    pkgUuid,
    pkgLabel,
    license: matInfo?.license || 'MIT Public Domain',
    title: matInfo?.title || entry.title,
    mtlxFilename: matInfo?.mtlx_filename || null
  };
}

// ============================================================================
// Sharp Image Processing
// ============================================================================

async function processAlbedo(srcPath, outPath, maxSize) {
  await sharp(srcPath)
    .removeAlpha()
    .toColourspace('srgb')
    .resize(maxSize, maxSize, { fit: 'inside', withoutEnlargement: true })
    .webp({ quality: 85, effort: 4 })
    .toFile(outPath);

  const meta = await sharp(outPath).metadata();
  return { width: meta.width, height: meta.height };
}

async function processNormal(srcPath, outPath, maxSize) {
  await sharp(srcPath)
    .removeAlpha()
    .toColourspace('srgb')
    .resize(maxSize, maxSize, { fit: 'inside', withoutEnlargement: true })
    .webp({ quality: 88, effort: 4 })
    .toFile(outPath);

  const meta = await sharp(outPath).metadata();
  return { width: meta.width, height: meta.height };
}

export async function processCalibratedChannel(nodeRes, outPath, maxSize, { skipIfZero = false } = {}) {
  const srcPath = nodeRes.resolvedPath;
  const meta = await sharp(srcPath).metadata();
  const channelIndex = nodeRes.channel || 0;
  const isUshortInput = meta.depth === 'ushort';

  let pipeline = sharp(srcPath);
  if (isUshortInput) {
    pipeline = pipeline.toColourspace(meta.channels === 1 ? 'grey16' : 'rgb16');
  }

  const { data, info } = await pipeline
    .resize(maxSize, maxSize, { fit: 'inside', withoutEnlargement: true })
    .raw({ depth: isUshortInput ? 'ushort' : 'uchar' })
    .toBuffer({ resolveWithObject: true });

  const clampLow = Number.isFinite(nodeRes.clampLow) ? nodeRes.clampLow : 0;
  const clampHigh = Number.isFinite(nodeRes.clampHigh) ? nodeRes.clampHigh : 1;
  const scale = Number.isFinite(nodeRes.scale) ? nodeRes.scale : 1;
  const offset = Number.isFinite(nodeRes.offset) ? nodeRes.offset : 0;

  const pxCount = info.width * info.height;
  const srcStride = info.channels || 1;
  const safeCh = Math.min(channelIndex, srcStride - 1);
  const is16Bit = info.depth === 'ushort' || data.byteLength === pxCount * srcStride * 2;
  const samples = is16Bit
    ? new Uint16Array(data.buffer, data.byteOffset, data.byteLength / 2)
    : data;

  const rgb = Buffer.allocUnsafe(pxCount * 3);
  let minOut = 255;
  let maxOut = 0;

  if (!is16Bit) {
    const lut = new Uint8Array(256);
    for (let i = 0; i < 256; i++) {
      const norm = Math.min(clampHigh, Math.max(clampLow, offset + scale * (i / 255)));
      lut[i] = Math.round(norm * 255);
    }
    for (let j = 0; j < pxCount; j++) {
      const v = lut[samples[j * srcStride + safeCh]];
      if (v < minOut) minOut = v;
      if (v > maxOut) maxOut = v;
      const dst = j * 3;
      rgb[dst] = v;
      rgb[dst + 1] = v;
      rgb[dst + 2] = v;
    }
  } else {
    for (let j = 0; j < pxCount; j++) {
      const norm = Math.min(
        clampHigh,
        Math.max(clampLow, offset + scale * (samples[j * srcStride + safeCh] / 65535))
      );
      const v = Math.round(norm * 255);
      if (v < minOut) minOut = v;
      if (v > maxOut) maxOut = v;
      const dst = j * 3;
      rgb[dst] = v;
      rgb[dst + 1] = v;
      rgb[dst + 2] = v;
    }
  }

  const v0 = Math.min(clampHigh, Math.max(clampLow, offset));
  const v1 = Math.min(clampHigh, Math.max(clampLow, offset + scale));
  const range = [
    Number(Math.min(v0, v1).toFixed(4)),
    Number(Math.max(v0, v1).toFixed(4))
  ];

  if (skipIfZero && maxOut === 0) {
    return { width: info.width, height: info.height, range, minOut, maxOut, skipped: true };
  }

  await sharp(rgb, { raw: { width: info.width, height: info.height, channels: 3 } })
    .webp({ quality: 88, effort: 4 })
    .toFile(outPath);

  return { width: info.width, height: info.height, range, minOut, maxOut, skipped: false };
}

function findMtlxFile(extractDir, preferredName) {
  const all = buildFileIndex(extractDir);
  if (preferredName) {
    const exact = all.find(
      (f) => path.basename(f).toLowerCase() === preferredName.toLowerCase()
    );
    if (exact) return exact;
  }
  const mtlx = all.find((f) => f.toLowerCase().endsWith('.mtlx'));
  if (!mtlx) {
    throw new Error(`No .mtlx file found in extracted archive at ${extractDir}`);
  }
  return mtlx;
}

async function processCatalogEntry(entry, opts) {
  const targetDir = path.resolve(opts.outDir, entry.slug);
  const manifestPath = path.join(targetDir, 'manifest.json');

  if (!opts.force && fs.existsSync(manifestPath)) {
    console.log(`[skip] ${entry.slug} already exists (use --force to regenerate)`);
    return;
  }

  fs.mkdirSync(targetDir, { recursive: true });
  const tempParent = path.resolve(opts.outDir);
  const tempDir = fs.mkdtempSync(path.join(tempParent, `.tmp-${entry.slug}-`));

  try {
    console.log(`[fetch] ${entry.title} (${entry.slug})...`);
    const pkg = await resolveMaterialAndPackage(entry);

    const zipPath = path.join(tempDir, `${entry.slug}.zip`);
    const extractDir = path.join(tempDir, 'extracted');
    fs.mkdirSync(extractDir, { recursive: true });
    fs.writeFileSync(zipPath, pkg.buffer);

    execFileSync('tar', ['-xf', zipPath, '-C', extractDir], { stdio: 'pipe' });

    const mtlxPath = findMtlxFile(extractDir, pkg.mtlxFilename);
    const parsed = parseMaterialX(mtlxPath, extractDir);

    const maps = {
      albedo: null,
      normal: null,
      roughness: null,
      metalness: null,
      ao: null
    };

    let resolution = null;
    const effectiveMaxSize = Math.min(opts.maxSize, entry.maxSize || opts.maxSize);

    if (parsed.albedo?.kind === 'image' && parsed.albedo.resolvedPath) {
      resolution = await processAlbedo(
        parsed.albedo.resolvedPath,
        path.join(targetDir, 'albedo.webp'),
        effectiveMaxSize
      );
      maps.albedo = 'albedo.webp';
    }

    if (parsed.normal?.kind === 'image' && parsed.normal.resolvedPath) {
      const normalRes = await processNormal(
        parsed.normal.resolvedPath,
        path.join(targetDir, 'normal.webp'),
        effectiveMaxSize
      );
      maps.normal = 'normal.webp';
      if (!resolution) resolution = normalRes;
    }

    let roughnessSource = null;
    let roughnessRange = null;
    if (parsed.roughness?.kind === 'image' && parsed.roughness.resolvedPath) {
      const rOut = await processCalibratedChannel(
        parsed.roughness,
        path.join(targetDir, 'roughness.webp'),
        effectiveMaxSize
      );
      maps.roughness = 'roughness.webp';
      if (!resolution) resolution = { width: rOut.width, height: rOut.height };
      roughnessRange = rOut.range;
      roughnessSource = {
        file: parsed.roughness.file,
        channel: parsed.roughness.channel,
        channelName: CHANNEL_NAMES[parsed.roughness.channel] || 'red',
        calibratedInMap: true,
        inverted: Boolean(parsed.roughness.inverted),
        ...(parsed.roughness.note ? { note: parsed.roughness.note } : {})
      };
    } else if (parsed.roughness?.kind === 'const') {
      const val = toScalarNumber(parsed.roughness.value);
      if (val !== null) {
        const rounded = Number(val.toFixed(4));
        roughnessRange = [rounded, rounded];
      }
    }

    if (parsed.metalness?.kind === 'image' && parsed.metalness.resolvedPath) {
      const metalOutPath = path.join(targetDir, 'metalness.webp');
      const mOut = await processCalibratedChannel(
        parsed.metalness,
        metalOutPath,
        effectiveMaxSize,
        { skipIfZero: true }
      );
      if (!mOut.skipped) {
        maps.metalness = 'metalness.webp';
      } else if (fs.existsSync(metalOutPath)) {
        fs.rmSync(metalOutPath, { force: true });
      }
    }

    if (parsed.ao?.kind === 'image' && parsed.ao.resolvedPath) {
      await processCalibratedChannel(
        parsed.ao,
        path.join(targetDir, 'ao.webp'),
        effectiveMaxSize
      );
      maps.ao = 'ao.webp';
    }

    const scalarMetalness =
      parsed.metalness?.kind === 'const'
        ? Number((toScalarNumber(parsed.metalness.value) ?? 0).toFixed(4))
        : 0.0;

    const scalarBaseColor =
      parsed.albedo?.kind === 'const'
        ? parsed.albedo.value
        : null;

    const coat =
      parsed.coat?.kind === 'const'
        ? Number((toScalarNumber(parsed.coat.value) ?? 0).toFixed(4))
        : 0.0;

    const coatRoughness =
      parsed.coatRoughness?.kind === 'const'
        ? Number((toScalarNumber(parsed.coatRoughness.value) ?? 0).toFixed(4))
        : null;

    const manifest = {
      key: entry.keys[0] || entry.slug,
      keys: entry.keys,
      slug: entry.slug,
      title: pkg.title,
      materialUuid: entry.materialUuid,
      packageUuid: pkg.pkgUuid,
      packageLabel: pkg.pkgLabel,
      license: pkg.license,
      resolution: resolution || { width: 0, height: 0 },
      maps,
      roughnessSource,
      roughnessRange,
      scalarMetalness,
      scalarBaseColor,
      coat,
      coatRoughness,
      fetchedAt: new Date().toISOString()
    };

    fs.writeFileSync(manifestPath, `${JSON.stringify(manifest, null, 2)}\n`, 'utf8');
    console.log(
      `[done] ${entry.slug} -> maps=${Object.entries(maps)
        .filter(([, v]) => v)
        .map(([k]) => k)
        .join(',')} (${manifest.resolution.width}x${manifest.resolution.height}, rough=${JSON.stringify(roughnessRange)})`
    );
  } finally {
    fs.rmSync(tempDir, { recursive: true, force: true });
  }
}

async function main() {
  const opts = parseArgs(process.argv.slice(2));
  const entries = selectCatalogEntries(opts);
  fs.mkdirSync(path.resolve(opts.outDir), { recursive: true });

  for (const entry of entries) {
    await processCatalogEntry(entry, opts);
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
  main().catch((err) => {
    console.error('[error]', err);
    process.exit(1);
  });
}

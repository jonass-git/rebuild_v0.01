import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { chromium } from 'playwright-core';
import sharp from 'sharp';

// ============================================================================
// CONFIGURATION & PORT ISOLATION
// ============================================================================
const ROOT_DIR = path.resolve('.');
const OUT_DIR = path.resolve(process.env.UPGRADE_OUT_DIR || './qa-screenshots/upgrade');
const TEST_PORT = Number(process.env.TEST_PORT || 8125);
const CHROME_PATH =
  process.env.CHROME_PATH || 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';

if (!Number.isInteger(TEST_PORT) || TEST_PORT <= 0 || TEST_PORT === 8123 || TEST_PORT === 8124) {
  throw new Error(
    `Refusing to run on TEST_PORT=${TEST_PORT}. Ports 8123 and 8124 are reserved for verify-villa.mjs and verify-pbr-vr.mjs.`
  );
}

const MIME_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.mjs': 'application/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.gltf': 'model/gltf+json; charset=utf-8',
  '.glb': 'model/gltf-binary',
  '.bin': 'application/octet-stream',
  '.wasm': 'application/wasm',
  '.webp': 'image/webp',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.png': 'image/png',
  '.svg': 'image/svg+xml',
  '.mp4': 'video/mp4',
  '.woff2': 'font/woff2',
  '.woff': 'font/woff',
  '.ico': 'image/x-icon'
};

function startStaticServer(rootDir, port) {
  const server = http.createServer((req, res) => {
    try {
      const parsed = new URL(req.url || '/', `http://127.0.0.1:${port}`);
      let relPath = decodeURIComponent(parsed.pathname);
      if (relPath === '/') relPath = '/index.html';

      const resolved = path.resolve(rootDir, '.' + relPath);
      const rootWithSep = rootDir.endsWith(path.sep) ? rootDir : rootDir + path.sep;
      if (resolved !== rootDir && !resolved.startsWith(rootWithSep)) {
        res.writeHead(403, { 'Content-Type': 'text/plain; charset=utf-8' });
        res.end('Forbidden');
        return;
      }

      if (!fs.existsSync(resolved)) {
        res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
        res.end('Not Found');
        return;
      }

      const stat = fs.statSync(resolved);
      if (stat.isDirectory()) {
        const idxPath = path.join(resolved, 'index.html');
        if (!fs.existsSync(idxPath)) {
          res.writeHead(403, { 'Content-Type': 'text/plain; charset=utf-8' });
          res.end('Directory listing disabled');
          return;
        }
        const buf = fs.readFileSync(idxPath);
        res.writeHead(200, { 'Content-Type': MIME_TYPES['.html'], 'Content-Length': buf.length });
        if (req.method !== 'HEAD') res.write(buf);
        res.end();
        return;
      }

      const ext = path.extname(resolved).toLowerCase();
      const mime = MIME_TYPES[ext] || 'application/octet-stream';
      const data = fs.readFileSync(resolved);
      res.writeHead(200, {
        'Content-Type': mime,
        'Content-Length': data.length,
        'Cache-Control': 'no-cache'
      });
      if (req.method !== 'HEAD') res.write(data);
      res.end();
    } catch (err) {
      res.writeHead(500, { 'Content-Type': 'text/plain; charset=utf-8' });
      res.end(err.message);
    }
  });

  return new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(port, '127.0.0.1', () => resolve(server));
  });
}

// ============================================================================
// ASSERTION & REPORTING HARNESS
// ============================================================================
const results = [];
const recordedIds = new Set();
const screenshotStats = [];

function recordResult(id, group, status, detail = '', durationMs = 0) {
  if (recordedIds.has(id)) throw new Error(`Duplicate check ID: ${id}`);
  recordedIds.add(id);
  results.push({ id, group, status, detail, durationMs });
  const tag = status === 'PASS' ? '[PASS]' : '[FAIL]';
  console.log(`${tag} ${id} (${group}): ${detail}`);
}

async function runCheck(id, group, fn) {
  const t0 = performance.now();
  try {
    const detail = await fn();
    recordResult(id, group, 'PASS', detail || 'OK', Math.round(performance.now() - t0));
    return true;
  } catch (err) {
    recordResult(id, group, 'FAIL', err?.message || String(err), Math.round(performance.now() - t0));
    return false;
  }
}

function assert(cond, msg) {
  if (!cond) throw new Error(msg);
}

async function waitForSceneSettled(page, { minWaitMs = 150, maxWaitMs = 2400 } = {}) {
  await page.evaluate(
    async ({ minWaitMs, maxWaitMs }) => {
      const api = window.__VILLA_PINAR__;
      const start = performance.now();
      const raf = () => new Promise((r) => requestAnimationFrame(r));

      let skyMat = null;
      let sunLight = null;
      api?.scene?.traverse((o) => {
        if (o.isMesh && o.material?.isShaderMaterial && o.material.uniforms?.uNightFactor) skyMat = o.material;
        if (o.isDirectionalLight) sunLight = o;
      });

      const snap = () => [
        window.scrollY,
        api?.camera?.position?.x ?? 0,
        api?.camera?.position?.y ?? 0,
        api?.camera?.position?.z ?? 0,
        api?.camera?.quaternion?.x ?? 0,
        api?.camera?.quaternion?.y ?? 0,
        api?.camera?.quaternion?.z ?? 0,
        api?.camera?.quaternion?.w ?? 1,
        skyMat?.uniforms?.uNightFactor?.value ?? 0,
        api?.renderer?.toneMappingExposure ?? 1,
        sunLight?.intensity ?? 1,
        api?.materials?.boardConcrete?.color?.r ?? 0,
        api?.materials?.woodFloor?.color?.r ?? 0,
        api?.materials?.wallPlaster?.color?.r ?? 0,
        api?.materials?.veinedMarble?.color?.r ?? 0,
        api?.materials?.cabinetMatteDark?.color?.r ?? 0
      ];

      let prev = snap();
      while (performance.now() - start < maxWaitMs) {
        await new Promise((r) => setTimeout(r, 80));
        await raf();
        const curr = snap();
        let maxDiff = 0;
        for (let i = 0; i < curr.length; i++) {
          maxDiff = Math.max(maxDiff, Math.abs(curr[i] - prev[i]));
        }
        prev = curr;
        if (performance.now() - start >= minWaitMs && maxDiff < 1e-4) break;
      }
      await raf();
      await raf();
    },
    { minWaitMs, maxWaitMs }
  );
}

async function capturePng(page, filename) {
  const filePath = path.join(OUT_DIR, filename);
  await page.evaluate(async () => {
    await new Promise((r) => requestAnimationFrame(r));
    await new Promise((r) => requestAnimationFrame(r));
  });
  let buf = await page.screenshot({ path: filePath, type: 'png' });
  let meta = await sharp(buf).metadata();
  let stats = await sharp(buf).stats();
  let maxStdev = Math.max(...stats.channels.slice(0, 3).map((c) => c.stdev));

  if (buf.length <= 5000 || maxStdev <= 2.0) {
    await page.evaluate(async () => {
      for (let i = 0; i < 3; i++) await new Promise((r) => requestAnimationFrame(r));
    });
    buf = await page.screenshot({ path: filePath, type: 'png' });
    meta = await sharp(buf).metadata();
    stats = await sharp(buf).stats();
    maxStdev = Math.max(...stats.channels.slice(0, 3).map((c) => c.stdev));
  }

  assert(buf.length > 5000, `PNG ${filename} too small (${buf.length} bytes)`);
  assert(meta.width > 0 && meta.height > 0, `PNG ${filename} invalid dimensions`);
  assert(maxStdev > 2.0, `PNG ${filename} appears uniform/blank (maxStdev=${maxStdev.toFixed(2)})`);

  screenshotStats.push({
    filename,
    bytes: buf.length,
    width: meta.width,
    height: meta.height,
    maxStdev: Number(maxStdev.toFixed(2))
  });
  return { filename, bytes: buf.length };
}

function rectsOverlap(a, b) {
  return Boolean(
    a &&
      b &&
      a.x < b.x + b.width - 0.5 &&
      a.x + a.width > b.x + 0.5 &&
      a.y < b.y + b.height - 0.5 &&
      a.y + a.height > b.y + 0.5
  );
}

// ============================================================================
// MAIN UPGRADE ACCEPTANCE SUITE (V3–V6 + VISUAL CAPTURES)
// ============================================================================
async function main() {
  if (!fs.existsSync(OUT_DIR)) fs.mkdirSync(OUT_DIR, { recursive: true });
  if (!fs.existsSync(CHROME_PATH)) {
    throw new Error(`Chrome executable not found at ${CHROME_PATH}`);
  }

  console.log(`Starting Villa Pinar R1–R5 Upgrade Acceptance Suite on 127.0.0.1:${TEST_PORT} (out=${OUT_DIR})...`);
  const server = await startStaticServer(ROOT_DIR, TEST_PORT);
  const baseUrl = `http://127.0.0.1:${TEST_PORT}`;

  let browser;
  const consoleErrors = [];
  const pageErrors = [];
  const failedRequests = [];
  const allRequests = [];

  try {
    // ------------------------------------------------------------------------
    // V3-01: Static manifest & referenced local model resources (200 OK)
    // ------------------------------------------------------------------------
    const manifestPath = path.resolve(ROOT_DIR, 'assets/models/manifest.json');
    let manifestData = null;

    await runCheck('V3-01', 'R1-Manifest', async () => {
      assert(fs.existsSync(manifestPath), 'assets/models/manifest.json missing');
      manifestData = JSON.parse(fs.readFileSync(manifestPath, 'utf8'));
      assert(Array.isArray(manifestData.models) && manifestData.models.length >= 12, 'manifest.models must contain >= 12 entries');

      const expectedIds = [
        'mid_century_lounge_chair',
        'modern_arm_chair_01',
        'modern_coffee_table_01',
        'steel_frame_shelves_03',
        'side_table_01',
        'ceramic_vase_01',
        'potted_plant_04',
        'fern_02',
        'shrub_sorrel_01',
        'anthurium_botany_01',
        'rock_07',
        'car_concept'
      ];
      const ids = new Set(manifestData.models.map((m) => m.id));
      for (const id of expectedIds) {
        assert(ids.has(id), `manifest.json missing expected model id "${id}"`);
      }

      let checkedResources = 0;
      for (const entry of manifestData.models) {
        assert(typeof entry.path === 'string' && !/^https?:\/\//i.test(entry.path), `Non-local model path in manifest: ${entry.path}`);
        assert(['gltf', 'glb'].includes(entry.format), `Invalid format for ${entry.id}: ${entry.format}`);
        assert(Number.isInteger(entry.polycount) && entry.polycount > 0, `Invalid polycount for ${entry.id}`);
        assert(
          (typeof entry.targetHeight === 'number' && entry.targetHeight > 0) ||
            (typeof entry.targetLength === 'number' && entry.targetLength > 0),
          `Missing targetHeight/targetLength for ${entry.id}`
        );

        const absModel = path.resolve(ROOT_DIR, entry.path);
        assert(fs.existsSync(absModel), `Missing model file on disk: ${entry.path}`);

        const res = await fetch(`${baseUrl}/${entry.path.replace(/^\/+/, '')}`);
        assert(res.status === 200, `HTTP ${res.status} fetching ${entry.path}`);
        checkedResources++;

        if (entry.format === 'gltf') {
          const gltfJson = JSON.parse(fs.readFileSync(absModel, 'utf8'));
          const modelRelDir = path.posix.dirname(entry.path.replace(/\\/g, '/'));
          const uris = [
            ...(gltfJson.buffers || []).map((b) => b.uri).filter(Boolean),
            ...(gltfJson.images || []).map((img) => img.uri).filter(Boolean)
          ];
          for (const uri of uris) {
            assert(!/^https?:\/\//i.test(uri), `External URI "${uri}" inside local glTF ${entry.path}`);
            if (/^data:/i.test(uri)) continue;
            const relRes = path.posix.normalize(`${modelRelDir}/${uri}`);
            const absRes = path.resolve(ROOT_DIR, relRes);
            assert(fs.existsSync(absRes), `Missing referenced glTF resource on disk: ${relRes}`);
            const rRes = await fetch(`${baseUrl}/${relRes}`);
            assert(rRes.status === 200, `HTTP ${rRes.status} fetching glTF resource ${relRes}`);
            checkedResources++;
          }
        }
      }
      return `manifest.json valid (${manifestData.models.length} models, ${checkedResources} local files served 200 OK)`;
    });

    // ------------------------------------------------------------------------
    // LAUNCH BROWSER & LOAD SCENE
    // ------------------------------------------------------------------------
    browser = await chromium.launch({
      executablePath: CHROME_PATH,
      headless: true,
      args: ['--use-gl=angle', '--enable-webgl', '--ignore-gpu-blocklist']
    });

    const context = await browser.newContext({
      viewport: { width: 1440, height: 900 },
      deviceScaleFactor: 1.5
    });
    const page = await context.newPage();

    page.on('request', (req) => {
      allRequests.push({ url: req.url(), resourceType: req.resourceType() });
    });
    page.on('console', (msg) => {
      if (msg.type() === 'error') consoleErrors.push(msg.text());
    });
    page.on('pageerror', (err) => pageErrors.push(err.message));
    page.on('requestfailed', (req) =>
      failedRequests.push(`${req.method()} ${req.url()} -> ${req.failure()?.errorText}`)
    );
    page.on('response', (res) => {
      if (res.status() >= 400) failedRequests.push(`${res.status()} ${res.url()}`);
    });

    await page.goto(baseUrl, { waitUntil: 'networkidle' });
    await page.waitForFunction(() => Boolean(window.__VILLA_PINAR__), { timeout: 25000 });

    // Await villa.modelsPromise
    await page.evaluate(async () => {
      const p = window.__VILLA_PINAR__?.villa?.modelsPromise;
      if (p) await p;
    });
    await waitForSceneSettled(page, { minWaitMs: 350, maxWaitMs: 2500 });

    // Capture hero/exterior pine & terrain screenshot
    await capturePng(page, '01-exterior-pines-terrain.png');

    // ------------------------------------------------------------------------
    // V3-02: Zero external model/asset URLs requested at runtime
    // ------------------------------------------------------------------------
    await runCheck('V3-02', 'R1-NoExternalAssets', () => {
      const localOrigin = `http://127.0.0.1:${TEST_PORT}`;
      const allowedExternalPrefixes = [
        'https://cdn.jsdelivr.net/npm/three@0.187.0/',
        'https://cdn.jsdelivr.net/npm/gsap@3.15.1/',
        'https://fonts.googleapis.com/',
        'https://fonts.gstatic.com/'
      ];
      const unexpectedExternal = allRequests
        .map((r) => r.url)
        .filter((u) => {
          if (u.startsWith(localOrigin) || u.startsWith('data:') || u.startsWith('blob:')) return false;
          return !allowedExternalPrefixes.some((p) => u.startsWith(p));
        });
      assert(unexpectedExternal.length === 0, `Unexpected external runtime requests: ${unexpectedExternal.join(', ')}`);

      const localModelReqs = allRequests.filter(
        (r) => r.url.startsWith(`${localOrigin}/assets/models/`) && /\.(gltf|glb|bin|webp|jpg|jpeg|png)$/i.test(r.url)
      );
      assert(localModelReqs.length >= 12, `Expected >= 12 local /assets/models/ requests, got ${localModelReqs.length}`);
      return `0 unexpected external URLs; ${localModelReqs.length} local model/texture requests served from 127.0.0.1:${TEST_PORT}`;
    });

    // ------------------------------------------------------------------------
    // V3-03: Mounted modelsGroup uv1, aoMap.channel === 1, and grounding
    // ------------------------------------------------------------------------
    await runCheck('V3-03', 'R1-Mount-UV1-AO', async () => {
      const audit = await page.evaluate(() => {
        const api = window.__VILLA_PINAR__;
        const mg = api.villa.modelsGroup;
        if (!mg) return { ok: false, reason: 'villa.modelsGroup missing' };

        let meshCount = 0;
        let uv1ValidCount = 0;
        let aoMapTotal = 0;
        let aoMapChannel1Count = 0;
        const badUv1 = [];
        const badAo = [];

        const checkFiniteUv1 = (uv1) => {
          if (!uv1 || uv1.itemSize !== 2 || uv1.count === 0) return false;
          for (let i = 0; i < uv1.count; i++) {
            if (!Number.isFinite(uv1.getX(i)) || !Number.isFinite(uv1.getY(i))) return false;
          }
          return true;
        };

        mg.traverse((obj) => {
          if (!obj.isMesh) return;
          meshCount++;
          if (checkFiniteUv1(obj.geometry?.attributes?.uv1)) {
            uv1ValidCount++;
          } else {
            badUv1.push(obj.name || obj.type);
          }
          const mats = Array.isArray(obj.material) ? obj.material : [obj.material];
          for (const m of mats) {
            if (m && m.aoMap) {
              aoMapTotal++;
              if (m.aoMap.channel === 1) aoMapChannel1Count++;
              else badAo.push({ mesh: obj.name, mat: m.name, channel: m.aoMap.channel });
            }
          }
        });

        let rootBadUv1 = 0;
        let rootAoTotal = 0;
        let rootAoCh1 = 0;
        api.villa.root.traverse((obj) => {
          if (!obj.isMesh) return;
          if (!checkFiniteUv1(obj.geometry?.attributes?.uv1)) rootBadUv1++;
          const mats = Array.isArray(obj.material) ? obj.material : [obj.material];
          for (const m of mats) {
            if (m && m.aoMap) {
              rootAoTotal++;
              if (m.aoMap.channel === 1) rootAoCh1++;
            }
          }
        });

        return {
          ok: true,
          hasModelsPromise: Boolean(api.villa.modelsPromise),
          parentIsRoot: mg.parent === api.villa.root,
          directChildren: mg.children.length,
          meshCount,
          uv1ValidCount,
          badUv1,
          aoMapTotal,
          aoMapChannel1Count,
          badAo,
          rootBadUv1,
          rootAoTotal,
          rootAoCh1
        };
      });

      assert(audit.ok, audit.reason || 'modelsGroup audit failed');
      assert(audit.hasModelsPromise && audit.parentIsRoot, 'modelsPromise or modelsGroup.parent !== villa.root');
      assert(audit.meshCount >= 12, `Expected >= 12 meshes inside modelsGroup, got ${audit.meshCount}`);
      assert(audit.uv1ValidCount === audit.meshCount, `Missing/invalid uv1 in modelsGroup: ${audit.badUv1.join(', ')}`);
      assert(audit.rootBadUv1 === 0, `${audit.rootBadUv1} meshes inside villa.root have missing/invalid uv1`);
      assert(audit.aoMapChannel1Count === audit.aoMapTotal, `aoMap.channel !== 1 in modelsGroup: ${JSON.stringify(audit.badAo)}`);
      assert(audit.rootAoCh1 === audit.rootAoTotal, `aoMap.channel !== 1 inside villa.root (${audit.rootAoCh1}/${audit.rootAoTotal})`);
      return `modelsGroup(${audit.directChildren} children, ${audit.meshCount} meshes): 100% uv1 itemSize=2, aoMap.channel=1 (${audit.aoMapTotal}/${audit.aoMapTotal})`;
    });

    await runCheck('V3-04', 'R1-Grounding', async () => {
      const grounding = await page.evaluate(() => {
        const api = window.__VILLA_PINAR__;
        api.scene.updateMatrixWorld(true);
        const mg = api.villa.modelsGroup;
        // Inspect non-instanced direct children of modelsGroup (excluding flat contact shadow quad)
        const boxes = [];
        for (const child of mg.children) {
          if (child.isInstancedMesh) continue;
          let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity, minZ = Infinity, maxZ = -Infinity;
          let tris = 0;
          child.traverse((o) => {
            if (!o.isMesh || o.isInstancedMesh || !o.geometry?.attributes?.position) return;
            const pos = o.geometry.attributes.position;
            const m = o.matrixWorld.elements;
            for (let i = 0; i < pos.count; i++) {
              const x = pos.getX(i), y = pos.getY(i), z = pos.getZ(i);
              const wx = m[0] * x + m[4] * y + m[8] * z + m[12];
              const wy = m[1] * x + m[5] * y + m[9] * z + m[13];
              const wz = m[2] * x + m[6] * y + m[10] * z + m[14];
              if (wx < minX) minX = wx;
              if (wx > maxX) maxX = wx;
              if (wy < minY) minY = wy;
              if (wy > maxY) maxY = wy;
              if (wz < minZ) minZ = wz;
              if (wz > maxZ) maxZ = wz;
            }
            tris += o.geometry.index ? o.geometry.index.count / 3 : pos.count / 3;
          });
          if (!Number.isFinite(minY)) continue;
          const sizeY = maxY - minY;
          if (sizeY < 0.02) continue; // skip flat contact shadow quad
          boxes.push({
            name: child.name || '',
            cx: Number(((minX + maxX) * 0.5).toFixed(3)),
            cz: Number(((minZ + maxZ) * 0.5).toFixed(3)),
            minY: Number(minY.toFixed(4)),
            maxY: Number(maxY.toFixed(4)),
            sizeX: Number((maxX - minX).toFixed(3)),
            sizeY: Number(sizeY.toFixed(3)),
            sizeZ: Number((maxZ - minZ).toFixed(3)),
            tris: Math.round(tris)
          });
        }

        // Check instanced flora & rocks across villa.root
        const instancedInfo = [];
        api.villa.root.traverse((o) => {
          if (!o.isInstancedMesh) return;
          instancedInfo.push({
            name: o.name || '',
            count: o.count,
            inModelsGroup: (() => {
              let p = o.parent;
              while (p) {
                if (p === mg) return true;
                p = p.parent;
              }
              return false;
            })()
          });
        });

        return { boxes, instancedInfo };
      });

      const coffeeTable = grounding.boxes.find(
        (b) => Math.hypot(b.cx - -5.45, b.cz - -1.72) < 0.65 && b.minY < 0.1
      );
      assert(coffeeTable, `modern_coffee_table_01 not found near (-5.45, -1.72): ${JSON.stringify(grounding.boxes)}`);

      const expectedPlacements = [
        { label: 'modern_arm_chair_01_A', x: -6.62, z: -1.22, r: 0.75, groundY: 0.02 },
        { label: 'modern_arm_chair_01_B', x: -6.62, z: -2.25, r: 0.75, groundY: 0.02 },
        { label: 'side_table_01_living', x: -6.58, z: -1.74, r: 0.6, groundY: 0.02 },
        { label: 'side_table_01_suite', x: 3.92, z: -2.76, r: 0.6, groundY: 0.02 },
        { label: 'modern_coffee_table_01', x: -5.45, z: -1.72, r: 0.65, groundY: 0.02 },
        { label: 'steel_frame_shelves_03', x: -6.35, z: 0.25, r: 0.75, groundY: 0.00 },
        { label: 'mid_century_lounge_chair', x: 3.38, z: -2.48, r: 0.75, groundY: 0.02 },
        { label: 'ceramic_vase_01_coffee', x: -5.48, z: -1.92, r: 0.55, groundY: coffeeTable.maxY, minYFilter: 0.2 },
        { label: 'ceramic_vase_01_dining', x: -2.05, z: -1.65, r: 0.55, groundY: 0.78 },
        { label: 'ceramic_vase_01_island', x: 0.25, z: -2.28, r: 0.55, groundY: 0.925 },
        { label: 'potted_plant_04_living', x: -6.85, z: -3.45, r: 0.65, groundY: 0.00 },
        { label: 'potted_plant_04_office', x: -7.05, z: 1.05, r: 0.65, groundY: 0.00 },
        { label: 'potted_plant_04_foyer', x: -1.85, z: 4.65, r: 0.65, groundY: 0.01 },
        { label: 'car_concept', x: -4.22, z: 6.15, r: 0.9, groundY: 0.02 }
      ];

      const matched = [];
      for (const exp of expectedPlacements) {
        const candidates = grounding.boxes.filter((b) => {
          const dist = Math.hypot(b.cx - exp.x, b.cz - exp.z);
          if (dist > exp.r) return false;
          if (exp.minYFilter !== undefined && b.minY < exp.minYFilter) return false;
          return true;
        });
        assert(candidates.length >= 1, `Expected mounted model "${exp.label}" near (${exp.x}, ${exp.z}) not found`);
        candidates.sort((a, b) => Math.abs(a.minY - exp.groundY) - Math.abs(b.minY - exp.groundY));
        const hit = candidates[0];
        const err = Math.abs(hit.minY - exp.groundY);
        assert(
          err <= 0.03,
          `Grounding error for ${exp.label}: minY=${hit.minY}m vs expected ${exp.groundY}m (err=${err.toFixed(4)}m > 0.03m)`
        );
        matched.push(`${exp.label}:${hit.minY.toFixed(3)}`);
      }

      const car = grounding.boxes.find((b) => Math.hypot(b.cx - -4.22, b.cz - 6.15) < 0.9);
      assert(car && car.sizeZ >= 4.0 && car.sizeZ <= 4.9, `car_concept Z-length unexpected: ${JSON.stringify(car)}`);

      return `14 mounted models grounded within ±0.03m (coffeeTop=${coffeeTable.maxY}m, carLenZ=${car.sizeZ}m); instanced=${grounding.instancedInfo.length}`;
    });

    await runCheck('V3-06', 'R1-Clearance-And-Bounds', async () => {
      const clearance = await page.evaluate(() => {
        const api = window.__VILLA_PINAR__;
        api.scene.updateMatrixWorld(true);
        const mg = api.villa.modelsGroup;
        const Mat4Ctor = api.camera.matrixWorld.constructor;

        const getVertBox = (obj) => {
          let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity, minZ = Infinity, maxZ = -Infinity;
          obj.traverse((o) => {
            if (!o.isMesh || o.isInstancedMesh || !o.geometry?.attributes?.position) return;
            const pos = o.geometry.attributes.position;
            const e = o.matrixWorld.elements;
            for (let i = 0; i < pos.count; i++) {
              const x = pos.getX(i), y = pos.getY(i), z = pos.getZ(i);
              const wx = e[0] * x + e[4] * y + e[8] * z + e[12];
              const wy = e[1] * x + e[5] * y + e[9] * z + e[13];
              const wz = e[2] * x + e[6] * y + e[10] * z + e[14];
              if (wx < minX) minX = wx; if (wx > maxX) maxX = wx;
              if (wy < minY) minY = wy; if (wy > maxY) maxY = wy;
              if (wz < minZ) minZ = wz; if (wz > maxZ) maxZ = wz;
            }
          });
          return { minX, maxX, minY, maxY, minZ, maxZ };
        };

        const models = {};
        for (const c of mg.children) {
          if (c.name) models[c.name] = getVertBox(c);
        }

        const boxOverlap = (A, B) => {
          if (!A || !B) return null;
          const ox = Math.min(A.maxX, B.maxX) - Math.max(A.minX, B.minX);
          const oy = Math.min(A.maxY, B.maxY) - Math.max(A.minY, B.minY);
          const oz = Math.min(A.maxZ, B.maxZ) - Math.max(A.minZ, B.minZ);
          if (ox > 0.01 && oy > 0.01 && oz > 0.01) {
            return { ox: Number(ox.toFixed(3)), oy: Number(oy.toFixed(3)), oz: Number(oz.toFixed(3)) };
          }
          return null;
        };

        const issues = [];
        const car = models.car_concept;
        if (!car) {
          issues.push('car_concept missing');
        } else {
          if (car.minX < -5.32) issues.push(`car_concept overlaps Left-Bay SUV (minX=${car.minX.toFixed(3)} < -5.32)`);
          if (car.maxX > -3.28) issues.push(`car_concept clips Garage East cabinet/wall (maxX=${car.maxX.toFixed(3)} > -3.28)`);
        }

        const checks = [
          ['side_table_01_living vs modern_arm_chair_01_a', models.side_table_01_living, models.modern_arm_chair_01_a],
          ['side_table_01_living vs modern_arm_chair_01_b', models.side_table_01_living, models.modern_arm_chair_01_b],
          ['side_table_01_suite vs mid_century_lounge_chair', models.side_table_01_suite, models.mid_century_lounge_chair],
          ['side_table_01_suite vs master_bed', models.side_table_01_suite, { minX: 3.845, maxX: 5.995, minY: 0.02, maxY: 0.73, minZ: -2.56, maxZ: -0.54 }],
          ['potted_plant_04_foyer vs door-foyer-main swing', models.potted_plant_04_foyer, { minX: -2.585, maxX: -1.785, minY: 0, maxY: 2.4, minZ: 4.40, maxZ: 5.20 }]
        ];
        for (const [label, a, b] of checks) {
          const ov = boxOverlap(a, b);
          if (ov) issues.push(`${label} overlap ${JSON.stringify(ov)}`);
        }

        const interiorZones = [
          { name: 'garage', minX: -7.56, maxX: -2.93, minY: 0.05, maxY: 3.3, minZ: 2.77, maxZ: 8.72 },
          { name: 'main_pavilion', minX: -3.5, maxX: 8.47, minY: 0.05, maxY: 3.3, minZ: -3.06, maxZ: 5.08 },
          { name: 'living_office', minX: -7.46, maxX: -3.3, minY: 0.05, maxY: 3.3, minZ: -3.76, maxZ: 2.55 },
          { name: 'terrace_west_air', minX: -5.75, maxX: 1.15, minY: 0.35, maxY: 2.0, minZ: -9.55, maxZ: -3.3 }
        ];
        for (const [key, meshes] of Object.entries(api.villa.loadedModels.exteriorInstanced || {})) {
          const count = meshes[0]?.count || 0;
          for (let idx = 0; idx < count; idx++) {
            let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity, minZ = Infinity, maxZ = -Infinity;
            for (const im of meshes) {
              const pos = im.geometry.attributes.position;
              const instM = new Mat4Ctor().fromArray(im.instanceMatrix.array, idx * 16);
              const fullM = new Mat4Ctor().multiplyMatrices(im.matrixWorld, instM);
              const e = fullM.elements;
              for (let v = 0; v < pos.count; v++) {
                const x = pos.getX(v), y = pos.getY(v), z = pos.getZ(v);
                const wx = e[0] * x + e[4] * y + e[8] * z + e[12];
                const wy = e[1] * x + e[5] * y + e[9] * z + e[13];
                const wz = e[2] * x + e[6] * y + e[10] * z + e[14];
                if (wx < minX) minX = wx; if (wx > maxX) maxX = wx;
                if (wy < minY) minY = wy; if (wy > maxY) maxY = wy;
                if (wz < minZ) minZ = wz; if (wz > maxZ) maxZ = wz;
              }
            }
            const instBox = { minX, maxX, minY, maxY, minZ, maxZ };
            for (const zone of interiorZones) {
              const ov = boxOverlap(instBox, zone);
              if (ov && (ov.ox > 0.1 || ov.oz > 0.1)) {
                issues.push(`${key}[${idx}] clips ${zone.name} (${ov.ox}x${ov.oz}m)`);
                break;
              }
            }
          }
        }
        return issues;
      });
      assert(clearance.length === 0, `Placement/clearance violations (${clearance.length}): ${clearance.slice(0, 6).join('; ')}`);
      return '0 wall/furniture/door/bay overlaps across mounted & instanced models';
    });

    // ------------------------------------------------------------------------
    // V4: R2 & R3 — Terrain Height, THREE.Sky vs skyDome, PMREM Zero Leak
    // ------------------------------------------------------------------------
    await runCheck('V4-01', 'R3-TerrainHeight', async () => {
      const terrainCheck = await page.evaluate(() => {
        const fn = window.__VILLA_PINAR__?.villa?.getTerrainHeight;
        if (typeof fn !== 'function') return { ok: false, reason: 'villa.getTerrainHeight missing' };

        const innerPts = [
          [0, 0],
          [10, 10],
          [-15, 12],
          [21.9, 0],
          [0, -22]
        ];
        const innerVals = innerPts.map(([x, z]) => ({ x, z, y: fn(x, z) }));

        const outerVals = [];
        for (const r of [42, 65, 90, 115, 140]) {
          for (let k = 0; k < 8; k++) {
            const a = (k / 8) * Math.PI * 2;
            const x = Math.cos(a) * r;
            const z = Math.sin(a) * r;
            outerVals.push({ r, y: fn(x, z) });
          }
        }
        return { ok: true, innerVals, outerVals };
      });

      assert(terrainCheck.ok, terrainCheck.reason || 'getTerrainHeight check failed');
      for (const p of terrainCheck.innerVals) {
        assert(Math.abs(p.y - -0.14) < 1e-5, `Inner terrain (${p.x},${p.z}) y=${p.y} !== -0.14`);
      }

      const outerHeights = terrainCheck.outerVals.map((p) => p.y);
      const minH = Math.min(...outerHeights);
      const maxH = Math.max(...outerHeights);
      const midHeights = terrainCheck.outerVals.filter((p) => p.r >= 65 && p.r <= 140).map((p) => p.y);
      const midInBand = midHeights.filter((y) => y >= 3.0 && y <= 16.5).length;

      assert(outerHeights.every((y) => Number.isFinite(y) && y > 0.5 && y <= 18.5), `Outer terrain out of bounds [${minH.toFixed(2)}, ${maxH.toFixed(2)}]`);
      assert(minH <= 6.0 && maxH >= 8.0 && midInBand >= midHeights.length * 0.75, `Outer hills range [${minH.toFixed(2)}, ${maxH.toFixed(2)}] does not match 3..16m profile`);
      return `r<=22 flat (-0.140); r in [42,140] hills range [${minH.toFixed(2)}m, ${maxH.toFixed(2)}m]`;
    });

    await runCheck('V4-02', 'R3-Sky-And-EnvMap', async () => {
      // Warm up all 4 lighting presets once
      for (const preset of ['morning', 'noon', 'sunset', 'night']) {
        await page.click(`[data-light-preset="${preset}"]`);
        await waitForSceneSettled(page, { minWaitMs: 200, maxWaitMs: 2200 });
      }

      const beforeMem = await page.evaluate(() => ({
        tex: window.__VILLA_PINAR__.renderer.info.memory.textures,
        geo: window.__VILLA_PINAR__.renderer.info.memory.geometries
      }));

      const presetSnapshots = {};
      for (const preset of ['morning', 'noon', 'sunset', 'night']) {
        await page.click(`[data-light-preset="${preset}"]`);
        await waitForSceneSettled(page, { minWaitMs: 250, maxWaitMs: 2400 });

        if (preset === 'sunset') {
          await page.evaluate(() => {
            const sec = document.querySelectorAll('.scroll-chapter')[1];
            if (sec) window.scrollTo({ top: sec.offsetTop + sec.offsetHeight * 0.5 - window.innerHeight * 0.5, behavior: 'instant' });
          });
          await waitForSceneSettled(page, { minWaitMs: 200, maxWaitMs: 1400 });
          await capturePng(page, '02-sunset-sky-terrace.png');
        }
        if (preset === 'night') {
          await capturePng(page, '03-night-skydome.png');
        }

        presetSnapshots[preset] = await page.evaluate(() => {
          const api = window.__VILLA_PINAR__;
          let skyObj = null;
          let skyDome = null;
          api.scene.traverse((o) => {
            if (o.isMesh && o.material?.isShaderMaterial) {
              const u = o.material.uniforms || {};
              if (u.turbidity && u.rayleigh && u.sunPosition) skyObj = o;
              if (u.uNightFactor && u.uZenithColor) skyDome = o;
            }
          });
          return {
            hasSky: Boolean(skyObj),
            skyVisible: skyObj ? skyObj.visible : null,
            hasSkyDome: Boolean(skyDome),
            skyDomeVisible: skyDome ? skyDome.visible : null,
            uNightFactor: skyDome ? Number(skyDome.material.uniforms.uNightFactor.value.toFixed(3)) : null,
            envUuid: api.scene.environment ? api.scene.environment.uuid : null,
            envIsTex: Boolean(api.scene.environment?.isTexture)
          };
        });
      }

      // Restore sunset + hero scroll
      await page.click('[data-light-preset="sunset"]');
      await page.evaluate(() => window.scrollTo({ top: 0, behavior: 'instant' }));
      await waitForSceneSettled(page, { minWaitMs: 200, maxWaitMs: 2200 });

      const afterMem = await page.evaluate(() => ({
        tex: window.__VILLA_PINAR__.renderer.info.memory.textures,
        geo: window.__VILLA_PINAR__.renderer.info.memory.geometries
      }));

      for (const dayPreset of ['morning', 'noon', 'sunset']) {
        const s = presetSnapshots[dayPreset];
        assert(s.hasSky && s.skyVisible === true, `${dayPreset}: THREE.Sky should be visible (got ${JSON.stringify(s)})`);
        assert(s.hasSkyDome && s.skyDomeVisible === false, `${dayPreset}: skyDome should be hidden (got ${JSON.stringify(s)})`);
        assert(s.envIsTex, `${dayPreset}: scene.environment missing`);
      }
      assert(Math.abs(presetSnapshots.morning.uNightFactor - 0) < 0.01, `morning uNightFactor=${presetSnapshots.morning.uNightFactor}`);
      assert(Math.abs(presetSnapshots.noon.uNightFactor - 0) < 0.01, `noon uNightFactor=${presetSnapshots.noon.uNightFactor}`);
      assert(Math.abs(presetSnapshots.sunset.uNightFactor - 0.3) < 0.02, `sunset uNightFactor=${presetSnapshots.sunset.uNightFactor}`);

      const n = presetSnapshots.night;
      assert(n.hasSky && n.skyVisible === false, `night: THREE.Sky should be hidden`);
      assert(n.hasSkyDome && n.skyDomeVisible === true, `night: skyDome should be visible`);
      assert(Math.abs(n.uNightFactor - 1.0) < 0.01, `night uNightFactor=${n.uNightFactor}`);
      assert(n.envIsTex, `night: scene.environment missing`);
      assert(presetSnapshots.morning.envUuid !== presetSnapshots.night.envUuid, 'scene.environment did not change between morning and night');

      const texDelta = afterMem.tex - beforeMem.tex;
      const geoDelta = afterMem.geo - beforeMem.geo;
      assert(texDelta === 0 && geoDelta === 0, `Memory leak across 4 lighting presets: texDelta=${texDelta}, geoDelta=${geoDelta}`);

      return `Sky visible day/sunset, skyDome visible night (uNightFactor=1), scene.environment cached & distinct, texDelta=0, geoDelta=0`;
    });

    // ------------------------------------------------------------------------
    // V5: R4 — Smooth Clamped Wheel Scroll Across deltaMode 0/1/2 + Controls
    // ------------------------------------------------------------------------
    await runCheck('V5-01', 'R4-WheelScroll-Damping', async () => {
      const modeResults = {};
      for (const deltaMode of [0, 1, 2]) {
        await page.evaluate(async () => {
          window.scrollTo({ top: 0, behavior: 'instant' });
          await new Promise((r) => requestAnimationFrame(r));
          await new Promise((r) => requestAnimationFrame(r));
        });

        const probe = await page.evaluate(async (dm) => {
          const startY = window.scrollY;
          const samples = [];
          const t0 = performance.now();
          const target = document.getElementById('webgl-canvas') || window;
          target.dispatchEvent(
            new WheelEvent('wheel', {
              deltaY: 1200,
              deltaMode: dm,
              cancelable: true,
              bubbles: true
            })
          );

          for (let i = 0; i < 18; i++) {
            await new Promise((r) => requestAnimationFrame(r));
            samples.push({ t: performance.now() - t0, y: window.scrollY });
          }

          await new Promise((r) => setTimeout(r, 700));
          const settledY = window.scrollY;
          return { startY, firstFrameY: samples[0]?.y ?? 0, samples, settledY };
        }, deltaMode);

        assert(
          probe.firstFrameY < 110,
          `deltaMode=${deltaMode}: first-frame scroll jump too large (${probe.firstFrameY}px >= 110px)`
        );
        assert(
          probe.settledY > probe.startY + 20 && probe.settledY <= 150,
          `deltaMode=${deltaMode}: expected clamped damped scroll in (20, 150], got settledY=${probe.settledY}`
        );

        let maxSpeed = 0;
        for (let i = 1; i < probe.samples.length; i++) {
          const dtSec = (probe.samples[i].t - probe.samples[i - 1].t) / 1000;
          const dy = probe.samples[i].y - probe.samples[i - 1].y;
          assert(dy >= -0.5, `deltaMode=${deltaMode}: non-monotonic scroll regression dy=${dy}`);
          if (dtSec >= 0.008) {
            maxSpeed = Math.max(maxSpeed, dy / dtSec);
          }
        }
        assert(
          maxSpeed <= 1350,
          `deltaMode=${deltaMode}: scroll speed exceeded clamp (${maxSpeed.toFixed(1)} px/s)`
        );
        modeResults[`dm${deltaMode}`] = `first=${probe.firstFrameY.toFixed(1)}px, settled=${probe.settledY.toFixed(1)}px, maxSpeed=${maxSpeed.toFixed(0)}px/s`;
      }

      return `clamped smooth wheel scroll verified (${Object.entries(modeResults).map(([k, v]) => `${k}:${v}`).join(' | ')})`;
    });

    await runCheck('V5-02', 'R4-Controls-Preserved', async () => {
      // 1. .rail-btn click navigation still works cleanly
      await page.click('.rail-btn[data-scroll-to="3"]');
      await waitForSceneSettled(page, { minWaitMs: 300, maxWaitMs: 2400 });
      const railCheck = await page.evaluate(() => ({
        ch: window.__VILLA_PINAR__.appState.activeChapterIndex,
        y: window.scrollY
      }));
      assert(railCheck.y > 400 && railCheck.ch >= 2, `.rail-btn scroll failed: ${JSON.stringify(railCheck)}`);

      // 2. Dollhouse OrbitControls wheel zoom still works
      await page.click('#btn-header-enter-tour');
      await page.click('[data-tour-submode="dollhouse"]');
      await page.waitForTimeout(1050);

      const distBefore = await page.evaluate(() => {
        const p = window.__VILLA_PINAR__.camera.position;
        return Math.hypot(p.x - 0.4, p.y - 0.5, p.z - 0.8);
      });
      await page.mouse.move(720, 450);
      await page.mouse.wheel(0, -450);
      await page.waitForTimeout(350);
      const distAfter = await page.evaluate(() => {
        const p = window.__VILLA_PINAR__.camera.position;
        return Math.hypot(p.x - 0.4, p.y - 0.5, p.z - 0.8);
      });
      assert(distAfter < distBefore - 0.1, `Dollhouse OrbitControls wheel zoom failed: before=${distBefore.toFixed(2)}, after=${distAfter.toFixed(2)}`);

      // 3. WebXR cameraRig & traversal preserved
      const vrCheck = await page.evaluate(() => {
        const api = window.__VILLA_PINAR__;
        const hierarchyOk = api.camera.parent === api.cameraRig && api.cameraRig.parent === api.scene;
        const savedRigPos = api.cameraRig.position.clone();
        const savedRigRot = api.cameraRig.rotation.y;
        const savedCamPos = api.camera.position.clone();
        const savedCamQuat = api.camera.quaternion.clone();

        api.cameraRig.position.set(-50, 0, -50);
        api.camera.position.set(0, 1.68, 0);
        api.camera.quaternion.identity();
        api.cameraRig.updateMatrixWorld(true);
        api.handleVRTraversal(0.1, {
          inputSources: [{ handedness: 'left', gamepad: { axes: [0, 0, 0, -0.9], buttons: [{ pressed: false }] } }]
        });
        const clamped = api.cameraRig.position.x >= -16.01 && api.cameraRig.position.z >= -16.01;

        api.cameraRig.position.copy(savedRigPos);
        api.cameraRig.rotation.set(0, savedRigRot, 0);
        api.camera.position.copy(savedCamPos);
        api.camera.quaternion.copy(savedCamQuat);
        api.cameraRig.updateMatrixWorld(true);
        return { xrEnabled: api.renderer.xr.enabled, hierarchyOk, clamped };
      });
      assert(vrCheck.xrEnabled && vrCheck.hierarchyOk && vrCheck.clamped, `WebXR rig check failed: ${JSON.stringify(vrCheck)}`);

      await page.click('#btn-back-to-scroll');
      await waitForSceneSettled(page, { minWaitMs: 150, maxWaitMs: 1500 });
      return `rail-btn (y=${Math.round(railCheck.y)}), Dollhouse zoom (${distBefore.toFixed(2)}->${distAfter.toFixed(2)}), WebXR cameraRig OK`;
    });

    await runCheck('V5-03', 'R4-RailInterrupt-And-TourRoundTrip', async () => {
      // 1. Mid-rail-click wheel interruption should cancel/yield to user wheel reversal
      await page.evaluate(async () => {
        window.scrollTo({ top: 0, behavior: 'instant' });
        await new Promise((r) => requestAnimationFrame(r));
        await new Promise((r) => requestAnimationFrame(r));
      });
      await page.click('.rail-btn[data-scroll-to="5"]');
      await page.waitForTimeout(220);
      const railInterrupt = await page.evaluate(async () => {
        const beforeWheelY = window.scrollY;
        const target = document.getElementById('webgl-canvas') || window;
        for (let i = 0; i < 6; i++) {
          target.dispatchEvent(new WheelEvent('wheel', { deltaY: -300, deltaMode: 0, cancelable: true, bubbles: true }));
          await new Promise((r) => setTimeout(r, 30));
        }
        await new Promise((r) => setTimeout(r, 1100));
        return { beforeWheelY, finalY: window.scrollY };
      });
      assert(
        railInterrupt.finalY < railInterrupt.beforeWheelY + 200,
        `Mid-rail-click wheel interruption ignored: wheel at y=${Math.round(railInterrupt.beforeWheelY)} dragged to y=${Math.round(railInterrupt.finalY)}`
      );

      // 2. Tour/Dollhouse round-trip must preserve pre-tour scrollY on exitInteractiveTour()
      await page.evaluate(async () => {
        window.scrollTo({ top: 3200, behavior: 'instant' });
        await new Promise((r) => requestAnimationFrame(r));
        await new Promise((r) => requestAnimationFrame(r));
      });
      const preTourY = await page.evaluate(() => window.scrollY);
      await page.click('#btn-header-enter-tour');
      await page.click('[data-tour-submode="dollhouse"]');
      await page.waitForTimeout(950);
      await page.click('#btn-back-to-scroll');
      await waitForSceneSettled(page, { minWaitMs: 150, maxWaitMs: 1400 });
      const postTourY = await page.evaluate(() => window.scrollY);
      assert(
        Math.abs(postTourY - preTourY) < 50,
        `exitInteractiveTour() lost scroll position: preTourY=${preTourY} -> postTourY=${postTourY}`
      );

      return `mid-rail wheel interrupt & Dollhouse round-trip scroll preserved (pre=${preTourY}, post=${postTourY})`;
    });

    // ------------------------------------------------------------------------
    // V6: R5 — All 8 Material Presets, Zero Post-Startup HTTP, Invariants
    // ------------------------------------------------------------------------
    const PALETTES_8 = [
      'moderno',
      'escandinavo',
      'warmLuxury',
      'japandi',
      'industrial',
      'mediterraneo',
      'darkLuxury',
      'midCentury'
    ];

    await runCheck('V6-01', 'R5-8Palettes-ZeroHTTP-Invariants', async () => {
      const btnIds = await page.evaluate(() =>
        Array.from(document.querySelectorAll('[data-material-palette]')).map((b) =>
          b.getAttribute('data-material-palette')
        )
      );
      assert(btnIds.length === 8, `Expected 8 [data-material-palette] buttons, found ${btnIds.length}: ${btnIds.join(', ')}`);
      for (const id of PALETTES_8) {
        assert(btnIds.includes(id), `Missing [data-material-palette="${id}"] button`);
      }

      // Position camera in Living Room (scroll Ch.2) for living-room shots
      await page.evaluate(() => {
        const sec = document.querySelectorAll('.scroll-chapter')[2];
        if (sec) window.scrollTo({ top: sec.offsetTop + sec.offsetHeight * 0.5 - window.innerHeight * 0.5, behavior: 'instant' });
      });
      await waitForSceneSettled(page, { minWaitMs: 250, maxWaitMs: 1800 });

      const reqCountBefore = allRequests.length;
      const memBefore = await page.evaluate(() => ({
        tex: window.__VILLA_PINAR__.renderer.info.memory.textures,
        geo: window.__VILLA_PINAR__.renderer.info.memory.geometries,
        matCount: Object.keys(window.__VILLA_PINAR__.materials).length
      }));
      assert(memBefore.matCount === 36, `Expected 36 materials in library, got ${memBefore.matCount}`);

      const states = {};
      for (const pal of [...PALETTES_8, 'moderno']) {
        await page.click(`[data-material-palette="${pal}"]`);
        await waitForSceneSettled(page, { minWaitMs: 250, maxWaitMs: 2200 });

        if (pal === 'moderno' && !states.moderno) await capturePng(page, '05-interior-living-moderno.png');
        if (pal === 'japandi') await capturePng(page, '06-interior-living-japandi.png');
        if (pal === 'industrial') await capturePng(page, '07-interior-living-industrial.png');
        if (pal === 'darkLuxury') await capturePng(page, '08-interior-living-darkLuxury.png');

        const st = await page.evaluate((expectedPal) => {
          const api = window.__VILLA_PINAR__;
          const btns = Array.from(document.querySelectorAll('[data-material-palette]'));
          const activeIds = btns.filter((b) => b.classList.contains('active')).map((b) => b.getAttribute('data-material-palette'));
          const pressedIds = btns.filter((b) => b.getAttribute('aria-pressed') === 'true').map((b) => b.getAttribute('data-material-palette'));
          return {
            palette: api.appState.materialPalette,
            activeIds,
            pressedIds,
            boardRoughness: api.materials.boardConcrete.roughness,
            boardMetalness: api.materials.boardConcrete.metalness,
            cabMap: Boolean(api.materials.cabinetMatteDark.map),
            cabRoughMap: Boolean(api.materials.cabinetMatteDark.roughnessMap),
            cabMetalness: api.materials.cabinetMatteDark.metalness,
            marbleUuid: api.materials.veinedMarble.map?.uuid || null
          };
        }, pal);

        assert(st.palette === pal, `Expected palette ${pal}, got ${st.palette}`);
        assert(st.activeIds.length === 1 && st.activeIds[0] === pal, `Active button mismatch for ${pal}: ${st.activeIds}`);
        assert(st.pressedIds.length === 1 && st.pressedIds[0] === pal, `aria-pressed mismatch for ${pal}: ${st.pressedIds}`);
        assert(st.boardRoughness === 1 && st.boardMetalness === 0, `${pal}: boardConcrete invariant failed (r=${st.boardRoughness}, m=${st.boardMetalness})`);
        if (pal === 'industrial' || pal === 'darkLuxury') {
          assert(st.cabMap && st.cabRoughMap, `${pal}: expected cabinetMatteDark aluminum maps`);
        } else {
          assert(!st.cabMap && !st.cabRoughMap, `${pal}: expected cabinetMatteDark map & roughnessMap cleared to null`);
        }
        if (!states[pal]) states[pal] = st;
      }

      const reqCountAfter = allRequests.length;
      const memAfter = await page.evaluate(() => ({
        tex: window.__VILLA_PINAR__.renderer.info.memory.textures,
        geo: window.__VILLA_PINAR__.renderer.info.memory.geometries
      }));

      assert(reqCountAfter === reqCountBefore, `Expected 0 HTTP requests across 8-palette cycle, saw ${reqCountAfter - reqCountBefore}`);
      assert(memAfter.tex === memBefore.tex && memAfter.geo === memBefore.geo, `Memory delta across 8-palette cycle: tex=${memAfter.tex - memBefore.tex}, geo=${memAfter.geo - memBefore.geo}`);

      return `all 8 palettes clicked cleanly (0 HTTP reqs, texDelta=0, geoDelta=0, boardConcrete r=1/m=0, cabinetMatteDark map-clear verified)`;
    });

    // Capture Garage CarConcept.glb screenshot in 1st-person Walk mode
    await page.click('#btn-header-enter-tour');
    await waitForSceneSettled(page, { minWaitMs: 200, maxWaitMs: 1400 });
    await page.evaluate(async () => {
      const api = window.__VILLA_PINAR__;
      api.appState.walk.position.set(-5.25, 1.65, 3.25);
      api.camera.position.set(-5.25, 1.65, 3.25);
      api.appState.walk.yaw = Math.PI; // looking +Z toward garage bays (-4.22 & -6.30, 6.15)
      api.appState.walk.pitch = -0.14;
      const door = api.villa.interactiveDoors.find((d) => d.id === 'door-garage-foyer');
      if (door && !door.isOpen) door.toggle(true);
      for (let i = 0; i < 6; i++) await new Promise((r) => requestAnimationFrame(r));
    });
    await capturePng(page, '04-garage-car-concept.png');
    await page.click('#btn-back-to-scroll');
    await waitForSceneSettled(page, { minWaitMs: 150, maxWaitMs: 1400 });

    // ------------------------------------------------------------------------
    // V6-02: Responsive 5-Viewport Audit (0 overflow, 0 HUD overlaps)
    // ------------------------------------------------------------------------
    await runCheck('V6-02', 'R5-Responsive-5Viewports', async () => {
      const viewports = [
        { w: 1440, h: 900, mobile: false },
        { w: 1024, h: 768, mobile: false },
        { w: 768, h: 1024, mobile: true },
        { w: 390, h: 844, mobile: true },
        { w: 360, h: 740, mobile: true }
      ];

      for (const vp of viewports) {
        await page.setViewportSize({ width: vp.w, height: vp.h });
        await page.waitForTimeout(220);

        // Scroll mode checks
        for (const chIdx of vp.mobile ? [0, 1, 3, 9] : [0, 3]) {
          await page.evaluate((idx) => {
            const sections = document.querySelectorAll('.scroll-chapter');
            const sec = sections[idx];
            if (!sec) return;
            const maxScroll = Math.max(1, document.documentElement.scrollHeight - window.innerHeight);
            const y =
              idx === 0
                ? 0
                : idx === sections.length - 1
                ? maxScroll
                : sec.offsetTop + sec.offsetHeight * 0.5 - window.innerHeight * 0.5;
            window.scrollTo({ top: y, behavior: 'instant' });
          }, chIdx);
          await waitForSceneSettled(page, { minWaitMs: 220, maxWaitMs: 1400 });

          const layout = await page.evaluate((idx) => {
            const box = (el) => {
              if (!el) return null;
              const r = el.getBoundingClientRect();
              return { x: r.x, y: r.y, top: r.top, bottom: r.bottom, left: r.left, right: r.right, width: r.width, height: r.height };
            };
            const sec = document.querySelectorAll('.scroll-chapter')[idx];
            const cardEl = idx === 0
              ? document.querySelector('#hero-editorial-overlay .hero-editorial-inner')
              : sec?.querySelector('.chapter-card');
            return {
              scrollWidth: document.documentElement.scrollWidth,
              innerWidth: window.innerWidth,
              innerHeight: window.innerHeight,
              header: box(document.querySelector('.top-header')),
              dock: box(document.querySelector('#environment-floating-dock')),
              card: box(cardEl)
            };
          }, chIdx);

          assert(
            layout.scrollWidth <= layout.innerWidth,
            `${vp.w}x${vp.h} ch${chIdx}: horizontal overflow scrollWidth=${layout.scrollWidth} > innerWidth=${layout.innerWidth}`
          );
          assert(layout.dock && layout.dock.width > 0 && layout.dock.right <= layout.innerWidth + 1 && layout.dock.bottom <= layout.innerHeight + 1, `${vp.w}x${vp.h}: #environment-floating-dock out of viewport: ${JSON.stringify(layout.dock)}`);

          if (!vp.mobile) {
            assert(layout.dock.height <= 64, `${vp.w}x${vp.h}: desktop dock wrapped too tall (${layout.dock.height.toFixed(1)}px > 64px)`);
          } else {
            assert(layout.card && layout.header, `${vp.w}x${vp.h} ch${chIdx}: missing card or header`);
            assert(layout.card.bottom <= layout.dock.top - 8, `${vp.w}x${vp.h} ch${chIdx}: card.bottom (${layout.card.bottom.toFixed(1)}) overlaps dock.top (${layout.dock.top.toFixed(1)})`);
            assert(layout.card.top >= layout.header.bottom + 4, `${vp.w}x${vp.h} ch${chIdx}: card.top (${layout.card.top.toFixed(1)}) overlaps header.bottom (${layout.header.bottom.toFixed(1)})`);
          }

          if (vp.w === 768 && chIdx === 3) await capturePng(page, '09-responsive-tablet-768x1024.png');
          if (vp.w === 390 && chIdx === 3) await capturePng(page, '10-responsive-mobile-390x844.png');
        }

        // Tour HUD checks (walk + dollhouse) on 1440x900, 1024x768, 768x1024, 390x844
        if (vp.w >= 390) {
          await page.click('#btn-header-enter-tour');
          await page.waitForTimeout(250);
          if (!vp.mobile) {
            const walkHud = await page.evaluate(() => {
              const box = (sel) => {
                const el = document.querySelector(sel);
                if (!el) return null;
                const r = el.getBoundingClientRect();
                return { x: r.x, y: r.y, width: r.width, height: r.height };
              };
              return {
                minimap: box('.minimap-card'),
                dock: box('#environment-floating-dock')
              };
            });
            assert(!rectsOverlap(walkHud.minimap, walkHud.dock), `${vp.w}x${vp.h} walk: .minimap-card overlaps #environment-floating-dock`);
          }

          await page.click('[data-tour-submode="dollhouse"]');
          await page.waitForTimeout(300);
          const dhHud = await page.evaluate(() => {
            const box = (sel) => {
              const el = document.querySelector(sel);
              if (!el) return null;
              const r = el.getBoundingClientRect();
              return { x: r.x, y: r.y, width: r.width, height: r.height };
            };
            return {
              topBar: box('.tour-top-bar'),
              dhCtrl: box('#dollhouse-level-controls'),
              backBtn: box('#btn-back-to-scroll'),
              leftPanel: box('.tour-left-panel'),
              dock: box('#environment-floating-dock')
            };
          });
          assert(!rectsOverlap(dhHud.topBar, dhHud.dhCtrl), `${vp.w}x${vp.h} dollhouse: topBar overlaps dhCtrl`);
          assert(!rectsOverlap(dhHud.backBtn, dhHud.dhCtrl), `${vp.w}x${vp.h} dollhouse: backBtn overlaps dhCtrl`);
          assert(!rectsOverlap(dhHud.topBar, dhHud.leftPanel), `${vp.w}x${vp.h} dollhouse: topBar overlaps leftPanel`);
          assert(!rectsOverlap(dhHud.dhCtrl, dhHud.leftPanel), `${vp.w}x${vp.h} dollhouse: dhCtrl overlaps leftPanel`);
          assert(!rectsOverlap(dhHud.dhCtrl, dhHud.dock), `${vp.w}x${vp.h} dollhouse: dhCtrl overlaps dock`);

          if (vp.w === 1024) await capturePng(page, '11-responsive-desktop-1024x768-tour.png');

          await page.click('#btn-back-to-scroll');
          await waitForSceneSettled(page, { minWaitMs: 120, maxWaitMs: 1200 });
        }
      }

      await page.setViewportSize({ width: 1440, height: 900 });
      return '0 horizontal overflow & 0 HUD overlaps across 1440x900, 1024x768, 768x1024, 390x844, 360x740';
    });

    // ------------------------------------------------------------------------
    // V3-05: villa.dispose() & disposeApp() resource cleanup + idempotency
    // ------------------------------------------------------------------------
    await runCheck('V3-05', 'R1-DisposeCleanup', async () => {
      const disposeAudit = await page.evaluate(() => {
        const api = window.__VILLA_PINAR__;
        const before = {
          geo: api.renderer.info.memory.geometries,
          tex: api.renderer.info.memory.textures,
          rootParent: Boolean(api.villa.root.parent)
        };
        api.villa.dispose();
        const afterVillaDispose = {
          geo: api.renderer.info.memory.geometries,
          tex: api.renderer.info.memory.textures,
          rootParent: Boolean(api.villa.root.parent),
          modelsGroupChildren: api.villa.modelsGroup?.children?.length ?? 0
        };
        // Idempotent second call + full app dispose
        api.villa.dispose();
        api.dispose();
        api.dispose();
        const afterAppDispose = {
          geo: api.renderer.info.memory.geometries,
          tex: api.renderer.info.memory.textures,
          env: api.scene.environment
        };
        return { before, afterVillaDispose, afterAppDispose };
      });

      assert(disposeAudit.before.rootParent === true, 'villa.root was not attached before dispose');
      assert(disposeAudit.afterVillaDispose.rootParent === false, 'villa.root still attached after villa.dispose()');
      assert(disposeAudit.afterVillaDispose.geo < disposeAudit.before.geo, `villa.dispose() did not free geometries (${disposeAudit.before.geo} -> ${disposeAudit.afterVillaDispose.geo})`);
      assert(disposeAudit.afterAppDispose.geo === 0 && disposeAudit.afterAppDispose.tex === 0 && disposeAudit.afterAppDispose.env === null, `disposeApp() did not zero memory/env: ${JSON.stringify(disposeAudit.afterAppDispose)}`);

      return `villa.dispose() freed geos (${disposeAudit.before.geo}->${disposeAudit.afterVillaDispose.geo}); disposeApp() -> geo=0, tex=0 (idempotent)`;
    });

    // ------------------------------------------------------------------------
    // CLEANLINESS GATE
    // ------------------------------------------------------------------------
    await runCheck('CLEANLINESS-GATE', 'RuntimeCleanliness', () => {
      assert(consoleErrors.length === 0, `Console errors (${consoleErrors.length}): ${consoleErrors.join(' | ')}`);
      assert(pageErrors.length === 0, `Page errors (${pageErrors.length}): ${pageErrors.join(' | ')}`);
      assert(failedRequests.length === 0, `Failed HTTP requests (${failedRequests.length}): ${failedRequests.join(' | ')}`);
      return `0 console errors, 0 pageerror, 0 requestfailed, 0 HTTP >= 400; ${screenshotStats.length} PNGs captured`;
    });
  } finally {
    if (browser) await browser.close();
    server.close();
  }

  const failed = results.filter((r) => r.status === 'FAIL');
  const passed = results.filter((r) => r.status === 'PASS');

  const report = {
    timestamp: new Date().toISOString(),
    port: TEST_PORT,
    outDir: OUT_DIR,
    summary: {
      totalChecks: results.length,
      passed: passed.length,
      failed: failed.length,
      screenshotsCaptured: screenshotStats.length,
      consoleErrorsCount: consoleErrors.length,
      pageErrorsCount: pageErrors.length,
      failedRequestsCount: failedRequests.length
    },
    screenshots: screenshotStats,
    checks: results
  };

  fs.writeFileSync(path.join(OUT_DIR, 'upgrade-report.json'), JSON.stringify(report, null, 2));

  console.log('\n==================== R1-R5 UPGRADE SUMMARY ====================');
  console.log(`Port: 127.0.0.1:${TEST_PORT} | Checks: TOTAL=${results.length} | PASS=${passed.length} | FAIL=${failed.length}`);
  console.log(`PNG Screenshots saved: ${screenshotStats.length} under ${OUT_DIR}`);
  console.log('===============================================================\n');

  if (failed.length > 0) {
    console.error('FAILED CHECKS:');
    failed.forEach((f) => console.error(` - ${f.id}: ${f.detail}`));
    process.exit(1);
  }
}

main().catch((err) => {
  console.error('Fatal upgrade verification error:', err);
  process.exit(1);
});

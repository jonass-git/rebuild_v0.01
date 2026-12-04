import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { execSync, spawnSync } from 'node:child_process';
import { pathToFileURL } from 'node:url';
import { chromium } from 'playwright-core';
import sharp from 'sharp';

// ============================================================================
// CONFIGURATION & PORT ISOLATION
// ============================================================================
const ROOT_DIR = path.resolve('.');
const OUT_DIR = path.resolve(process.env.E2E_OUT_DIR || './qa-screenshots/e2e');
const TEST_PORT = Number(process.env.TEST_PORT || 8124);
const CHROME_PATH =
  process.env.CHROME_PATH || 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';

if (!Number.isInteger(TEST_PORT) || TEST_PORT <= 0 || TEST_PORT === 8123) {
  throw new Error(
    `Refusing to run on TEST_PORT=${TEST_PORT}. Port 8123 is reserved for verify-villa.mjs / npm start.`
  );
}

const strictArg = process.argv.find((a) => a.startsWith('--strict-target='));
const STRICT_TARGET = (
  (strictArg ? strictArg.split('=')[1] : process.env.E2E_STRICT_TARGET) || 'm1'
).toLowerCase();
const TARGET_RANK = { m1: 1, m2: 2, m3: 3 };
if (!Object.hasOwn(TARGET_RANK, STRICT_TARGET)) {
  throw new Error(
    `Invalid --strict-target="${STRICT_TARGET}". Valid values: ${Object.keys(TARGET_RANK).join(', ')}`
  );
}
const CURRENT_STRICT_RANK = TARGET_RANK[STRICT_TARGET];

const MIME_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.mjs': 'application/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.webp': 'image/webp',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.png': 'image/png',
  '.svg': 'image/svg+xml',
  '.mp4': 'video/mp4',
  '.woff2': 'font/woff2',
  '.woff': 'font/woff',
  '.ico': 'image/x-icon',
  '.gltf': 'model/gltf+json',
  '.glb': 'model/gltf-binary',
  '.bin': 'application/octet-stream',
  '.wasm': 'application/wasm'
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

function recordResult(id, tier, feature, status, detail = '', durationMs = 0) {
  if (recordedIds.has(id)) {
    throw new Error(`Duplicate check ID emitted: ${id}`);
  }
  recordedIds.add(id);
  results.push({ id, tier, feature, status, detail, durationMs });
  const tag = status === 'PASS' ? '[PASS]' : status === 'INFO' ? '[INFO]' : '[FAIL]';
  console.log(`${tag} ${id} (${tier}/${feature}): ${detail}`);
}

async function runCheck(id, tier, feature, fn) {
  const t0 = performance.now();
  try {
    const detail = await fn();
    recordResult(id, tier, feature, 'PASS', detail || 'OK', Math.round(performance.now() - t0));
    return true;
  } catch (err) {
    recordResult(id, tier, feature, 'FAIL', err?.message || String(err), Math.round(performance.now() - t0));
    return false;
  }
}

async function runMilestoneCheck(id, tier, feature, milestoneTarget, fn) {
  const t0 = performance.now();
  const requiredRank = TARGET_RANK[milestoneTarget];
  try {
    const detail = await fn();
    recordResult(id, tier, feature, 'PASS', detail || 'OK', Math.round(performance.now() - t0));
    return true;
  } catch (err) {
    const status = CURRENT_STRICT_RANK >= requiredRank ? 'FAIL' : 'INFO';
    const prefix = status === 'INFO' ? `[${milestoneTarget.toUpperCase()} pending] ` : '';
    recordResult(
      id,
      tier,
      feature,
      status,
      prefix + (err?.message || String(err)),
      Math.round(performance.now() - t0)
    );
    return status !== 'FAIL';
  }
}

function assert(cond, msg) {
  if (!cond) throw new Error(msg);
}

/**
 * Opaque-box stability waiter across requestAnimationFrame ticks until scroll,
 * camera pose, sky/water uniforms, exposure, sun intensity, and material tints settle.
 */
async function waitForGsapSettled(page, { minWaitMs = 150, maxWaitMs = 2600 } = {}) {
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
        api?.villa?.poolWaterMaterial?.uniforms?.uNightGlow?.value ?? 0,
        api?.renderer?.toneMappingExposure ?? 1,
        sunLight?.intensity ?? 1,
        api?.materials?.boardConcrete?.color?.r ?? 0,
        api?.materials?.boardConcrete?.color?.g ?? 0,
        api?.materials?.boardConcrete?.color?.b ?? 0,
        api?.materials?.woodFloor?.color?.r ?? 0,
        api?.materials?.wallPlaster?.color?.r ?? 0,
        api?.materials?.veinedMarble?.color?.r ?? 0,
        api?.materials?.ledWarmStrip?.emissiveIntensity ?? 0
      ];

      let prev = snap();
      while (performance.now() - start < maxWaitMs) {
        await new Promise((r) => setTimeout(r, 85));
        await raf();
        const curr = snap();
        let maxDiff = 0;
        for (let i = 0; i < curr.length; i++) {
          const d = Math.abs(curr[i] - prev[i]);
          if (d > maxDiff) maxDiff = d;
        }
        prev = curr;
        if (performance.now() - start >= minWaitMs && maxDiff < 1e-4) {
          break;
        }
      }
      await raf();
      await raf();
    },
    { minWaitMs, maxWaitMs }
  );
}

async function verifyScreenshot(page, filename, quality = 88) {
  const filePath = path.join(OUT_DIR, filename);

  await page.evaluate(async () => {
    await new Promise((r) => requestAnimationFrame(r));
    await new Promise((r) => requestAnimationFrame(r));
  });

  let buf = await page.screenshot({ path: filePath, type: 'jpeg', quality });
  let meta = await sharp(buf).metadata();
  let stats = await sharp(buf).stats();
  let channelStdevs = stats.channels.slice(0, 3).map((c) => Number(c.stdev.toFixed(2)));
  let maxStdev = Math.max(...channelStdevs);

  // Single compositor blank-frame retry if SwiftShader returned a stale/blank compositor frame
  if (buf.length <= 5000 || maxStdev <= 2.0) {
    await page.evaluate(async () => {
      for (let i = 0; i < 3; i++) await new Promise((r) => requestAnimationFrame(r));
    });
    buf = await page.screenshot({ path: filePath, type: 'jpeg', quality });
    meta = await sharp(buf).metadata();
    stats = await sharp(buf).stats();
    channelStdevs = stats.channels.slice(0, 3).map((c) => Number(c.stdev.toFixed(2)));
    maxStdev = Math.max(...channelStdevs);
  }

  // 5-point 16x16 WebGL readPixels sampling (center + 4 quadrants) on #webgl-canvas
  const canvasVariance = await page.evaluate(() => {
    const api = window.__VILLA_PINAR__;
    if (!api) return { ok: false, reason: 'no api' };
    const canvas = document.getElementById('webgl-canvas');
    const gl = canvas.getContext('webgl2') || canvas.getContext('webgl');
    if (!gl) return { ok: false, reason: 'no gl context' };

    const prevTarget = api.renderer.getRenderTarget();
    api.renderer.setRenderTarget(null);
    api.renderer.render(api.scene, api.camera);

    const w = gl.drawingBufferWidth;
    const h = gl.drawingBufferHeight;
    const sampleSize = 16;
    const points = [
      [0.5, 0.5],
      [0.25, 0.25],
      [0.75, 0.25],
      [0.25, 0.75],
      [0.75, 0.75]
    ];

    let minLum = 255;
    let maxLum = 0;
    let sumLum = 0;
    let totalPixels = 0;
    const patchRanges = [];
    const pixels = new Uint8Array(sampleSize * sampleSize * 4);

    for (const [fx, fy] of points) {
      const x0 = Math.max(0, Math.min(w - sampleSize, Math.floor(w * fx - sampleSize * 0.5)));
      const y0 = Math.max(0, Math.min(h - sampleSize, Math.floor(h * fy - sampleSize * 0.5)));
      gl.readPixels(x0, y0, sampleSize, sampleSize, gl.RGBA, gl.UNSIGNED_BYTE, pixels);
      let pMin = 255;
      let pMax = 0;
      const n = sampleSize * sampleSize;
      for (let i = 0; i < n; i++) {
        const lum = 0.2126 * pixels[i * 4] + 0.7152 * pixels[i * 4 + 1] + 0.0722 * pixels[i * 4 + 2];
        if (lum < minLum) minLum = lum;
        if (lum > maxLum) maxLum = lum;
        if (lum < pMin) pMin = lum;
        if (lum > pMax) pMax = lum;
        sumLum += lum;
      }
      totalPixels += n;
      patchRanges.push(Number((pMax - pMin).toFixed(2)));
    }
    api.renderer.setRenderTarget(prevTarget);

    return {
      ok: true,
      width: w,
      height: h,
      meanLum: Number((sumLum / totalPixels).toFixed(2)),
      minLum: Number(minLum.toFixed(2)),
      maxLum: Number(maxLum.toFixed(2)),
      rangeLum: Number((maxLum - minLum).toFixed(2)),
      patchRanges
    };
  });

  screenshotStats.push({
    filename,
    bytes: buf.length,
    width: meta.width,
    height: meta.height,
    channelStdevs,
    maxStdev,
    canvasVariance
  });

  assert(buf.length > 5000, `Screenshot ${filename} too small (${buf.length} bytes)`);
  assert(meta.width > 0 && meta.height > 0, `Screenshot ${filename} invalid dimensions`);
  assert(maxStdev > 2.0, `Screenshot ${filename} appears uniform/blank (maxStdev=${maxStdev})`);
  assert(
    canvasVariance.ok && canvasVariance.width > 0,
    `WebGL canvas readPixels failed for ${filename}`
  );
  assert(
    canvasVariance.rangeLum > 2.0,
    `WebGL canvas appears uniform/solid for ${filename} (rangeLum=${canvasVariance.rangeLum})`
  );
  assert(
    canvasVariance.meanLum >= 5 && canvasVariance.meanLum <= 250,
    `WebGL canvas blackout/blowout for ${filename} (meanLum=${canvasVariance.meanLum})`
  );
  return { filename, bytes: buf.length, maxStdev, canvasVariance };
}

async function captureCloseUp(page, filename, pos, target, fov) {
  await page.evaluate(() => {
    const maxScroll = Math.max(1, document.documentElement.scrollHeight - window.innerHeight);
    window.scrollTo({ top: Math.round(maxScroll * 0.055), behavior: 'instant' });
  });
  await waitForGsapSettled(page, { minWaitMs: 120, maxWaitMs: 900 });

  const saved = await page.evaluate(
    async ({ pos, target, fov }) => {
      const api = window.__VILLA_PINAR__;
      const prev = {
        mode: api.appState.mode,
        pos: api.camera.position.toArray(),
        quat: api.camera.quaternion.toArray(),
        fov: api.camera.fov
      };
      api.appState.mode = 'qa-closeup';
      api.camera.position.set(pos[0], pos[1], pos[2]);
      api.camera.fov = fov;
      api.camera.updateProjectionMatrix();
      api.camera.lookAt(target[0], target[1], target[2]);
      for (let i = 0; i < 4; i++) {
        await new Promise((r) => requestAnimationFrame(r));
      }
      return prev;
    },
    { pos, target, fov }
  );

  const stat = await verifyScreenshot(page, filename, 90);

  await page.evaluate((prev) => {
    const api = window.__VILLA_PINAR__;
    api.camera.position.fromArray(prev.pos);
    api.camera.quaternion.fromArray(prev.quat);
    api.camera.fov = prev.fov;
    api.camera.updateProjectionMatrix();
    api.appState.mode = prev.mode;
  }, saved);

  return stat;
}

// ============================================================================
// MAIN E2E SUITE (144 INDIVIDUAL 1:1 CHECKS)
// ============================================================================
async function main() {
  if (!fs.existsSync(OUT_DIR)) fs.mkdirSync(OUT_DIR, { recursive: true });
  if (!fs.existsSync(CHROME_PATH)) {
    throw new Error(`Chrome executable not found at ${CHROME_PATH}`);
  }

  console.log(
    `Starting Villa Pinar E2E Suite on 127.0.0.1:${TEST_PORT} (strict=${STRICT_TARGET}, out=${OUT_DIR})...`
  );
  const server = await startStaticServer(ROOT_DIR, TEST_PORT);
  const baseUrl = `http://127.0.0.1:${TEST_PORT}`;

  let browser;
  const consoleErrors = [];
  const pageErrors = [];
  const failedRequests = [];
  const telemetrySummary = {};

  try {
    // ------------------------------------------------------------------------
    // 1. PRE-FLIGHT: F1, F2, F3, F4 (16 checks)
    // ------------------------------------------------------------------------
    await runCheck('T1-F1-01', 'Tier1', 'F1', () => {
      const branch = execSync('git rev-parse --abbrev-ref HEAD', { encoding: 'utf8' }).trim();
      assert(branch === 'feat/threejs-materials-and-modeling-upgrade', `Unexpected branch: ${branch}`);
      return `branch=${branch}`;
    });

    await runCheck('T1-F1-02', 'Tier1', 'F1', () => {
      const branches = execSync('git branch --list main master', { encoding: 'utf8' }).trim();
      assert(branches.length > 0, 'Expected main or master branch to remain intact');
      return `baseBranches=${branches.replace(/\s+/g, ',')}`;
    });

    await runCheck('T1-F1-03', 'Tier1', 'F1', () => {
      const logs = execSync('git log -n 5 --format=%s', { encoding: 'utf8' })
        .trim()
        .split('\n')
        .map((s) => s.trim())
        .filter(Boolean);
      const convRe = /^(feat|fix|refactor|perf|docs|test|chore)(\([^)]+\))?:\s.+/;
      const matching = logs.filter((l) => convRe.test(l));
      assert(matching.length >= 3, `Expected conventional commits in recent history, got: ${logs.join(' | ')}`);
      return `verified ${matching.length}/${logs.length} recent commits`;
    });

    await runCheck('T1-F2-01', 'Tier1', 'F2', () => {
      const hasSkillsLock = fs.existsSync(path.resolve(ROOT_DIR, 'skills-lock.json'));
      const pkg = JSON.parse(fs.readFileSync(path.resolve(ROOT_DIR, 'package.json'), 'utf8'));
      assert(pkg.name, 'package.json missing name');
      return `skills-lock.json=${hasSkillsLock}, package=${pkg.name}`;
    });

    await runCheck('T1-F3-01', 'Tier1', 'F3', () => {
      const pkg = JSON.parse(fs.readFileSync(path.resolve(ROOT_DIR, 'package.json'), 'utf8'));
      assert(pkg.type === 'module', `Expected type=module, got ${pkg.type}`);
      assert(pkg.dependencies?.three, 'Missing three dependency');
      assert(pkg.dependencies?.gsap, 'Missing gsap dependency');
      assert(pkg.dependencies?.['playwright-core'], 'Missing playwright-core dependency');
      assert(pkg.devDependencies?.sharp, 'Missing sharp devDependency');
      return `three=${pkg.dependencies.three}, sharp=${pkg.devDependencies.sharp}`;
    });

    await runCheck('T1-F3-02', 'Tier1', 'F3', () => {
      assert(typeof sharp === 'function' && typeof chromium?.launch === 'function', 'sharp/playwright-core import failed');
      return 'sharp & playwright-core ESM imports operational';
    });

    const fetcherPath = path.resolve(ROOT_DIR, 'scripts/fetch-gpuopen-materials.mjs');
    let fetcherCatalog = [];
    await runCheck('T1-F4-01', 'Tier1', 'F4', async () => {
      assert(fs.existsSync(fetcherPath), 'scripts/fetch-gpuopen-materials.mjs missing');
      execSync(`node --check "${fetcherPath}"`, { stdio: 'pipe' });
      const mod = await import(pathToFileURL(fetcherPath).href);
      assert(Array.isArray(mod.CATALOG) && mod.CATALOG.length >= 19, 'CATALOG export missing or incomplete');
      assert(typeof mod.parseXml === 'function', 'parseXml export missing');
      fetcherCatalog = mod.CATALOG;
      return `scripts/fetch-gpuopen-materials.mjs syntax valid (${fetcherCatalog.length} catalog entries, parseXml exported)`;
    });

    await runCheck('T1-F4-02', 'Tier1', 'F4', () => {
      const manifestPath = path.resolve(ROOT_DIR, 'assets/materials/concrete-planks/manifest.json');
      assert(fs.existsSync(manifestPath), 'concrete-planks/manifest.json missing');
      const m = JSON.parse(fs.readFileSync(manifestPath, 'utf8'));
      const uuidRe = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
      assert(m.license === 'MIT Public Domain', `Unexpected license: ${m.license}`);
      assert(uuidRe.test(m.materialUuid), `Invalid materialUuid: ${m.materialUuid}`);
      assert(uuidRe.test(m.packageUuid), `Invalid packageUuid: ${m.packageUuid}`);
      assert(m.packageLabel === '1k 8b', `Unexpected packageLabel: ${m.packageLabel}`);
      return `Concrete Planks UUID=${m.materialUuid} (${m.license}, ${m.packageLabel})`;
    });

    await runCheck('T1-F4-03', 'Tier1', 'F4', async () => {
      for (const file of ['albedo.webp', 'normal.webp', 'roughness.webp']) {
        const res = await fetch(`${baseUrl}/assets/materials/concrete-planks/${file}`);
        assert(res.status === 200, `HTTP ${res.status} for concrete-planks/${file}`);
      }
      return `albedo.webp, normal.webp, roughness.webp served 200 OK on port ${TEST_PORT}`;
    });

    await runCheck('T1-F4-04', 'Tier1', 'F4', () => {
      const m = JSON.parse(
        fs.readFileSync(path.resolve(ROOT_DIR, 'assets/materials/concrete-planks/manifest.json'), 'utf8')
      );
      assert(m.roughnessSource?.calibratedInMap === true, 'Expected calibratedInMap=true');
      assert(
        ['red', 'green', 'blue', 'alpha'].includes(m.roughnessSource?.channelName),
        `Invalid channelName: ${m.roughnessSource?.channelName}`
      );
      return `roughnessSource channel=${m.roughnessSource.channel} (${m.roughnessSource.channelName}), calibrated=true`;
    });

    const matDir = path.resolve(ROOT_DIR, 'assets/materials');
    const diskSlugs = fs
      .readdirSync(matDir, { withFileTypes: true })
      .filter((d) => d.isDirectory() && !d.name.startsWith('.'))
      .map((d) => d.name);
    const manifests = diskSlugs.map((slug) => {
      const mPath = path.join(matDir, slug, 'manifest.json');
      return { slug, mPath, exists: fs.existsSync(mPath), data: fs.existsSync(mPath) ? JSON.parse(fs.readFileSync(mPath, 'utf8')) : null };
    });

    await runCheck('T1-F4-05', 'Tier1', 'F4', () => {
      const activeEntries = fetcherCatalog.filter((c) => Array.isArray(c.keys) && c.keys.length > 0);
      assert(activeEntries.length >= 19, `Expected >= 19 active CATALOG entries, found ${activeEntries.length}`);
      for (const entry of activeEntries) {
        const found = manifests.find((m) => m.slug === entry.slug);
        assert(found && found.exists && found.data, `Missing disk manifest for active slug ${entry.slug}`);
        for (const [slot, relFile] of Object.entries(found.data.maps || {})) {
          if (relFile) {
            const fp = path.join(matDir, entry.slug, relFile);
            assert(fs.existsSync(fp), `Missing declared map ${slot}=${relFile} in ${entry.slug}`);
          }
        }
      }
      return `all ${activeEntries.length} active CATALOG slugs verified with manifests & map files on disk`;
    });

    await runCheck('T2-F4-01', 'Tier2', 'F4', async () => {
      assert(diskSlugs.length >= 1, 'No material directories under assets/materials');
      let maxDim = 0;
      let checkedFiles = 0;
      for (const slug of diskSlugs) {
        const slugDir = path.join(matDir, slug);
        for (const f of fs.readdirSync(slugDir)) {
          if (/\.(webp|jpg|jpeg|png)$/i.test(f)) {
            const meta = await sharp(path.join(slugDir, f)).metadata();
            assert(meta.width > 0 && meta.height > 0, `Invalid dims in ${slug}/${f}`);
            assert(meta.width <= 2048 && meta.height <= 2048, `Oversized map ${slug}/${f}: ${meta.width}x${meta.height}`);
            maxDim = Math.max(maxDim, meta.width, meta.height);
            checkedFiles++;
          }
        }
      }
      return `checked ${checkedFiles} image maps across ${diskSlugs.length} slugs (maxDim=${maxDim}px <= 2048)`;
    });

    await runCheck('T2-F4-02', 'Tier2', 'F4', () => {
      let checked = 0;
      for (const m of manifests) {
        assert(m.exists && m.data, `Missing manifest for ${m.slug}`);
        if (m.data.roughnessSource) {
          const ch = m.data.roughnessSource.channel;
          assert(Number.isInteger(ch) && ch >= 0 && ch <= 3, `Invalid channel ${ch} in ${m.slug}`);
          checked++;
        }
      }
      assert(checked >= 1, 'No manifests with roughnessSource checked');
      return `${checked} manifests verified with integer roughness channel in [0, 3]`;
    });

    await runCheck('T2-F4-03', 'Tier2', 'F4', () => {
      for (const m of manifests) {
        assert(m.exists && m.data, `Missing manifest for ${m.slug}`);
        const rr = m.data.roughnessRange;
        if (Array.isArray(rr)) {
          assert(rr.length === 2 && rr[0] >= 0 && rr[1] <= 1 && rr[0] <= rr[1], `Bad roughnessRange in ${m.slug}: ${rr}`);
        }
        const sm = m.data.scalarMetalness;
        assert(typeof sm === 'number' && sm >= 0 && sm <= 1, `Bad scalarMetalness in ${m.slug}: ${sm}`);
      }
      return `${manifests.length} manifests verified with roughnessRange & scalarMetalness in [0, 1]`;
    });

    await runCheck('T2-F4-04', 'Tier2', 'F4', () => {
      let checked = 0;
      let maxBytes = 0;
      for (const slug of diskSlugs) {
        const slugDir = path.join(matDir, slug);
        for (const f of fs.readdirSync(slugDir)) {
          if (/\.(webp|jpg|jpeg|png)$/i.test(f)) {
            const sz = fs.statSync(path.join(slugDir, f)).size;
            assert(sz > 100 && sz <= 2 * 1024 * 1024, `Out-of-bounds image bytes in ${slug}/${f}: ${sz}`);
            maxBytes = Math.max(maxBytes, sz);
            checked++;
          }
        }
      }
      return `${checked} map files in (100B, 2MB] (max=${(maxBytes / 1024).toFixed(1)}KB)`;
    });

    await runCheck('T2-F4-05', 'Tier2', 'F4', () => {
      const helpRes = spawnSync(process.execPath, [fetcherPath, '--help'], { encoding: 'utf8' });
      assert(helpRes.status === 0 && helpRes.stdout.includes('Usage:'), `--help exit=${helpRes.status}`);
      const badFlagRes = spawnSync(process.execPath, [fetcherPath, '--bad-flag'], { encoding: 'utf8' });
      assert(badFlagRes.status !== 0, 'Expected non-zero exit for --bad-flag');
      const badSlugRes = spawnSync(process.execPath, [fetcherPath, '--only', 'nonexistent-slug'], { encoding: 'utf8' });
      assert(badSlugRes.status !== 0, 'Expected non-zero exit for unknown --only slug');
      return `CLI --help exit=0, --bad-flag exit=${badFlagRes.status}, unknown --only exit=${badSlugRes.status}`;
    });

    // ------------------------------------------------------------------------
    // 2. LAUNCH CHROMIUM & ATTACH ERROR LISTENERS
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

    let httpRequestCounter = 0;
    page.on('request', () => {
      httpRequestCounter++;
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
    await page.waitForFunction(() => Boolean(window.__VILLA_PINAR__), { timeout: 20000 });
    await waitForGsapSettled(page, { minWaitMs: 300, maxWaitMs: 2000 });

    // Capture hero shot first (counts toward 32 screenshots)
    const heroStat = await verifyScreenshot(page, '01-hero-exterior.jpg', 90);
    assert(heroStat.bytes > 5000, 'Hero capture invalid');

    // ------------------------------------------------------------------------
    // 3. TELEMETRY & VR DRAW CALLS (F12: 10 checks)
    // ------------------------------------------------------------------------
    const perfTelemetry = await page.evaluate(async () => {
      const api = window.__VILLA_PINAR__;
      const frameTimes = [];
      let prev = performance.now();
      for (let i = 0; i < 40; i++) {
        await new Promise((r) => requestAnimationFrame(r));
        const now = performance.now();
        frameTimes.push(now - prev);
        prev = now;
      }
      const sorted = [...frameTimes].sort((a, b) => a - b);
      const avgFrameMs = Number((frameTimes.reduce((a, b) => a + b, 0) / frameTimes.length).toFixed(2));
      const p95FrameMs = Number(sorted[Math.min(sorted.length - 1, Math.floor(sorted.length * 0.95))].toFixed(2));

      const prevTarget = api.renderer.getRenderTarget();
      api.renderer.setRenderTarget(null);
      api.renderer.render(api.scene, api.camera);
      const directRender = {
        triangles: api.renderer.info.render.triangles,
        calls: api.renderer.info.render.calls,
        geometries: api.renderer.info.memory.geometries,
        textures: api.renderer.info.memory.textures
      };
      api.renderer.setRenderTarget(prevTarget);

      let meshCount = 0;
      let instancedMeshCount = 0;
      let villaMeshTotal = 0;
      let villaUv1Count = 0;
      let villaFiniteUv1Count = 0;
      let aoMapTotal = 0;
      let aoMapWithUv1Count = 0;
      let aoMapChannel1Count = 0;
      let aoMapFiniteUv1Count = 0;
      const checkFiniteUv1 = (uv1) => {
        if (!uv1 || uv1.itemSize !== 2) return false;
        for (let k = 0; k < uv1.count; k++) {
          if (!Number.isFinite(uv1.getX(k)) || !Number.isFinite(uv1.getY(k))) return false;
        }
        return true;
      };
      api.villa.root.traverse((obj) => {
        if (!obj.isMesh) return;
        villaMeshTotal++;
        const uv1 = obj.geometry?.attributes?.uv1;
        if (uv1) {
          villaUv1Count++;
          if (checkFiniteUv1(uv1)) villaFiniteUv1Count++;
        }
      });
      api.scene.traverse((obj) => {
        if (obj.isInstancedMesh) instancedMeshCount++;
        if (obj.isMesh) {
          meshCount++;
          const mats = Array.isArray(obj.material) ? obj.material : [obj.material];
          const aoMats = mats.filter((m) => m && m.aoMap);
          if (aoMats.length > 0) {
            aoMapTotal++;
            const uv1 = obj.geometry?.attributes?.uv1;
            if (uv1) {
              aoMapWithUv1Count++;
              if (checkFiniteUv1(uv1)) aoMapFiniteUv1Count++;
            }
            if (aoMats.every((m) => m.aoMap.channel === 1)) aoMapChannel1Count++;
          }
        }
      });

      return {
        avgFrameMs,
        p95FrameMs,
        directRender,
        villaMetrics: window.__villaMetrics || null,
        meshCount,
        instancedMeshCount,
        villaMeshTotal,
        villaUv1Count,
        villaFiniteUv1Count,
        aoMapTotal,
        aoMapWithUv1Count,
        aoMapChannel1Count,
        aoMapFiniteUv1Count
      };
    });
    const tinyAoWebp = await sharp({
      create: { width: 4, height: 4, channels: 3, background: { r: 255, g: 255, b: 255 } }
    }).webp().toBuffer();
    await page.route('**/assets/materials/concrete-planks/ao.webp*', (route) =>
      route.fulfill({ status: 200, contentType: 'image/webp', body: tinyAoWebp })
    );
    perfTelemetry.aoContractChannel = await page.evaluate(async () => {
      const mod = await import('/js/materials.js?aoContract=' + Date.now());
      const set = mod.loadPbrSet('concrete-planks', { maps: ['ao'], aoChannel: 1 });
      const ch = set?.aoMap?.channel ?? null;
      await new Promise((resolve) => {
        const start = performance.now();
        const poll = () => {
          const img = set?.aoMap?.image;
          if ((img && img.complete && img.naturalWidth > 0) || performance.now() - start > 2000) {
            resolve();
          } else {
            setTimeout(poll, 20);
          }
        };
        poll();
      });
      set?.aoMap?.dispose?.();
      return ch;
    });
    await page.unroute('**/assets/materials/concrete-planks/ao.webp*');
    Object.assign(telemetrySummary, perfTelemetry);

    await runMilestoneCheck('T1-F12-01', 'Tier1', 'F12', 'm3', () => {
      assert(perfTelemetry.directRender.calls < 600, `Direct render draw calls=${perfTelemetry.directRender.calls} (target < 600)`);
      return `directRender.calls=${perfTelemetry.directRender.calls} (< 600)`;
    });
    await runCheck('T1-F12-02', 'Tier1', 'F12', () => {
      const tris = perfTelemetry.directRender.triangles;
      assert(Number.isFinite(tris) && tris > 1000 && tris < 1000000, `Invalid triangles: ${tris}`);
      return `directRender.triangles=${tris}`;
    });
    await runMilestoneCheck('T1-F12-03', 'Tier1', 'F12', 'm3', () => {
      assert(perfTelemetry.instancedMeshCount >= 2, `instancedMeshCount=${perfTelemetry.instancedMeshCount} (< 2)`);
      return `instancedMeshCount=${perfTelemetry.instancedMeshCount} (>= 2)`;
    });
    await runCheck('T1-F12-04', 'Tier1', 'F12', () => {
      assert(perfTelemetry.avgFrameMs > 0 && perfTelemetry.p95FrameMs > 0, 'Invalid composer timings');
      return `EffectComposer 40 frames: avg=${perfTelemetry.avgFrameMs}ms, p95=${perfTelemetry.p95FrameMs}ms`;
    });
    await runCheck('T1-F12-05', 'Tier1', 'F12', () => {
      const { geometries, textures } = perfTelemetry.directRender;
      assert(geometries > 0 && textures > 0, `Invalid renderer memory counts: geo=${geometries}, tex=${textures}`);
      return `geometries=${geometries}, textures=${textures}, __villaMetrics=${Boolean(perfTelemetry.villaMetrics)}`;
    });
    await runMilestoneCheck('T2-F12-01', 'Tier2', 'F12', 'm3', () => {
      const calls = perfTelemetry.directRender.calls;
      assert(calls > 10 && calls < 600, `Direct render calls=${calls} outside (10, 600)`);
      return `directRender.calls=${calls} in (10, 600)`;
    });
    await runCheck('T2-F12-02', 'Tier2', 'F12', () => {
      assert(perfTelemetry.avgFrameMs < 100, `avgFrameMs=${perfTelemetry.avgFrameMs}ms >= 100ms budget`);
      return `avgFrameMs=${perfTelemetry.avgFrameMs}ms (< 100ms)`;
    });
    await runCheck('T2-F12-03', 'Tier2', 'F12', () => {
      assert(perfTelemetry.p95FrameMs < 150, `p95FrameMs=${perfTelemetry.p95FrameMs}ms >= 150ms`);
      return `p95FrameMs=${perfTelemetry.p95FrameMs}ms (< 150ms)`;
    });
    await runCheck('T2-F12-04', 'Tier2', 'F12', () => {
      assert(perfTelemetry.directRender.calls > 10 && perfTelemetry.directRender.triangles > 1000, 'Direct render bounds failed');
      return `calls=${perfTelemetry.directRender.calls} (>10), triangles=${perfTelemetry.directRender.triangles} (>1000)`;
    });
    await runCheck('T2-F12-05', 'Tier2', 'F12', () => {
      assert(perfTelemetry.meshCount >= 100, `meshCount=${perfTelemetry.meshCount} (< 100)`);
      return `meshCount=${perfTelemetry.meshCount} (>= 100)`;
    });

    // ------------------------------------------------------------------------
    // 4. PILOT boardConcrete (F5: 10 checks)
    // ------------------------------------------------------------------------
    const pilotInfo = await page.evaluate(() => {
      const api = window.__VILLA_PINAR__;
      const bc = api.materials.boardConcrete;
      const src = (t) => t?.image?.currentSrc || t?.image?.src || '';
      const imgW = (t) => t?.image?.naturalWidth || t?.image?.width || 0;
      const imgH = (t) => t?.image?.naturalHeight || t?.image?.height || 0;
      let boundMeshes = 0;
      api.villa.architectureGroup.traverse((o) => {
        if (o.isMesh && o.visible && o.material === bc) boundMeshes++;
      });
      const paletteRgb = {};
      const origPal = api.appState.materialPalette;
      for (const pal of ['moderno', 'escandinavo', 'warmLuxury']) {
        api.setMaterialStyle(pal, false);
        paletteRgb[pal] = { r: bc.color.r, g: bc.color.g, b: bc.color.b };
      }
      api.setMaterialStyle(origPal, false);

      return {
        exists: Boolean(bc),
        mapSrc: src(bc?.map),
        normalSrc: src(bc?.normalMap),
        roughnessSrc: src(bc?.roughnessMap),
        mapCS: bc?.map?.colorSpace,
        normalCS: bc?.normalMap?.colorSpace,
        roughCS: bc?.roughnessMap?.colorSpace,
        wrap: [bc?.map?.wrapS, bc?.map?.wrapT, bc?.normalMap?.wrapS, bc?.normalMap?.wrapT, bc?.roughnessMap?.wrapS, bc?.roughnessMap?.wrapT],
        dims: [
          [imgW(bc?.map), imgH(bc?.map)],
          [imgW(bc?.normalMap), imgH(bc?.normalMap)],
          [imgW(bc?.roughnessMap), imgH(bc?.roughnessMap)]
        ],
        boundMeshes,
        aniso: [bc?.map?.anisotropy, bc?.normalMap?.anisotropy, bc?.roughnessMap?.anisotropy],
        roughness: bc?.roughness,
        metalness: bc?.metalness,
        normalScale: [bc?.normalScale?.x, bc?.normalScale?.y],
        repeat: [bc?.map?.repeat?.x, bc?.map?.repeat?.y],
        paletteRgb
      };
    });

    await runCheck('T1-F5-01', 'Tier1', 'F5', () => {
      assert(pilotInfo.exists, 'boardConcrete missing');
      assert(pilotInfo.mapSrc.includes('concrete-planks/albedo'), `Unexpected map: ${pilotInfo.mapSrc}`);
      assert(pilotInfo.normalSrc.includes('concrete-planks/normal'), `Unexpected normalMap: ${pilotInfo.normalSrc}`);
      assert(pilotInfo.roughnessSrc.includes('concrete-planks/roughness'), `Unexpected roughnessMap: ${pilotInfo.roughnessSrc}`);
      return 'boardConcrete loads concrete-planks albedo/normal/roughness';
    });
    await runCheck('T1-F5-02', 'Tier1', 'F5', () => {
      assert(pilotInfo.mapCS === 'srgb', `map colorSpace=${pilotInfo.mapCS}`);
      assert(pilotInfo.normalCS === '' && pilotInfo.roughCS === '', `data colorSpace=${pilotInfo.normalCS}/${pilotInfo.roughCS}`);
      return 'boardConcrete colorSpace srgb (map) + NoColorSpace (normal/roughness)';
    });
    await runCheck('T1-F5-03', 'Tier1', 'F5', () => {
      assert(pilotInfo.wrap.every((w) => w === 1000), `Expected RepeatWrapping (1000), got ${pilotInfo.wrap}`);
      return 'boardConcrete all 3 maps use RepeatWrapping (1000)';
    });
    await runCheck('T1-F5-04', 'Tier1', 'F5', () => {
      assert(pilotInfo.dims.every(([w, h]) => w > 0 && h > 0), `Zero dimension in ${JSON.stringify(pilotInfo.dims)}`);
      return `boardConcrete natural dims=${JSON.stringify(pilotInfo.dims)}`;
    });
    await runCheck('T1-F5-05', 'Tier1', 'F5', () => {
      assert(pilotInfo.boundMeshes >= 1, `Expected boardConcrete bound in architectureGroup, found ${pilotInfo.boundMeshes}`);
      return `boardConcrete bound to ${pilotInfo.boundMeshes} visible architectureGroup meshes`;
    });
    await runCheck('T2-F5-01', 'Tier2', 'F5', () => {
      assert(pilotInfo.dims.every(([w, h]) => w <= 1024 && h <= 1024), `Dims > 1024: ${JSON.stringify(pilotInfo.dims)}`);
      return `boardConcrete map dims <= 1024px (${pilotInfo.dims[0].join('x')})`;
    });
    await runCheck('T2-F5-02', 'Tier2', 'F5', () => {
      assert(pilotInfo.aniso.every((a) => a >= 1 && a <= 4), `Invalid anisotropy: ${pilotInfo.aniso}`);
      return `boardConcrete anisotropy=${pilotInfo.aniso.join('/')}`;
    });
    await runCheck('T2-F5-03', 'Tier2', 'F5', () => {
      assert(pilotInfo.roughness === 1 && pilotInfo.metalness === 0, `rough=${pilotInfo.roughness}, metal=${pilotInfo.metalness}`);
      assert(
        pilotInfo.normalScale.every((n) => Number.isFinite(n) && n > 0 && n <= 1),
        `Invalid normalScale: ${pilotInfo.normalScale}`
      );
      return `roughness=1, metalness=0, normalScale=${pilotInfo.normalScale.join(',')}`;
    });
    await runCheck('T2-F5-04', 'Tier2', 'F5', () => {
      assert(
        pilotInfo.repeat.every((r) => Number.isFinite(r) && r > 0 && r <= 10),
        `repeat out of (0,10]: ${pilotInfo.repeat}`
      );
      return `boardConcrete repeat=${pilotInfo.repeat.join('x')}`;
    });
    await runCheck('T2-F5-05', 'Tier2', 'F5', () => {
      for (const [pal, rgb] of Object.entries(pilotInfo.paletteRgb)) {
        for (const ch of ['r', 'g', 'b']) {
          assert(rgb[ch] > 0.1 && rgb[ch] <= 1.0, `boardConcrete ${pal}.${ch}=${rgb[ch]} out of (0.1,1.0]`);
        }
      }
      return 'boardConcrete tint RGB channels in (0.1, 1.0] across all 3 palettes';
    });

    // ------------------------------------------------------------------------
    // 5. FULL 36-MATERIAL CATALOG & PBR AUDIT (F6: 10 checks)
    // ------------------------------------------------------------------------
    const expectedKeys = [
      'woodFloor', 'woodBeam', 'woodWalnut', 'woodCladding', 'boardConcrete',
      'polishedConcrete', 'wallPlaster', 'limewashWall', 'ceilingWhite', 'garageCeiling',
      'veinedMarble', 'travertine', 'boucleSofa', 'accentFabric', 'juteRug',
      'cognacLeather', 'sheerCurtain', 'matteBlackMetal', 'cabinetMatteDark', 'roofFascia',
      'architecturalGlass', 'mirrorSurface', 'ceramicWhite', 'ledWarmStrip', 'ledCoolGarage',
      'poolTile', 'abstractArt', 'carStealthBlack', 'carMetallicSilver', 'carTaillightRed',
      'pineBark', 'pineNeedles', 'pineShrubLight', 'ornamentalGrass', 'lawnGrass', 'pineSoil'
    ];

    const catalogAudit = await page.evaluate((keys) => {
      const mats = window.__VILLA_PINAR__.materials;
      const missing = keys.filter((k) => !mats[k]);
      const pbrUrls = Object.entries(mats)
        .filter(([, m]) => (m?.map?.image?.currentSrc || m?.map?.image?.src || '').includes('/assets/materials/'))
        .map(([k]) => k);

      const badSrgb = [];
      const badDataCS = [];
      const badWrapOrDims = [];
      const badAniso = [];
      const badRough = [];
      const badMetal = [];
      const badRepeat = [];
      const badEmissive = [];
      let checkedSlots = 0;

      for (const [key, m] of Object.entries(mats)) {
        if (!m || !m.isMaterial) continue;
        if (typeof m.roughness === 'number' && (m.roughness < 0 || m.roughness > 1 || !Number.isFinite(m.roughness))) {
          badRough.push(`${key}.roughness=${m.roughness}`);
        }
        if (typeof m.metalness === 'number' && (m.metalness < 0 || m.metalness > 1 || !Number.isFinite(m.metalness))) {
          badMetal.push(`${key}.metalness=${m.metalness}`);
        }
        if (typeof m.emissiveIntensity === 'number' && (m.emissiveIntensity < 0 || !Number.isFinite(m.emissiveIntensity))) {
          badEmissive.push(`${key}.emissiveIntensity=${m.emissiveIntensity}`);
        }
        if (m.map) {
          checkedSlots++;
          if (m.map.colorSpace !== 'srgb') badSrgb.push(`${key}.map=${m.map.colorSpace}`);
          const w = m.map.image?.naturalWidth || m.map.image?.width || 0;
          if (w <= 0) badWrapOrDims.push(`${key}.map.w=0`);
          if (key !== 'abstractArt' && (m.map.wrapS !== 1000 || m.map.wrapT !== 1000)) {
            badWrapOrDims.push(`${key}.map.wrap`);
          }
          if (m.map.anisotropy < 1 || m.map.anisotropy > 4) badAniso.push(`${key}.map.aniso=${m.map.anisotropy}`);
          if (!(m.map.repeat.x > 0 && m.map.repeat.y > 0 && Number.isFinite(m.map.repeat.x) && Number.isFinite(m.map.repeat.y))) {
            badRepeat.push(`${key}.map.repeat`);
          }
        }
        for (const slot of ['normalMap', 'roughnessMap', 'metalnessMap', 'aoMap']) {
          const t = m[slot];
          if (!t) continue;
          checkedSlots++;
          if (t.colorSpace !== '') badDataCS.push(`${key}.${slot}=${t.colorSpace}`);
          const w = t.image?.naturalWidth || t.image?.width || 0;
          if (w <= 0 || t.wrapS !== 1000 || t.wrapT !== 1000) badWrapOrDims.push(`${key}.${slot}`);
          if (t.anisotropy < 1 || t.anisotropy > 4) badAniso.push(`${key}.${slot}.aniso=${t.anisotropy}`);
          if (!(t.repeat.x > 0 && t.repeat.y > 0 && Number.isFinite(t.repeat.x) && Number.isFinite(t.repeat.y))) {
            badRepeat.push(`${key}.${slot}.repeat`);
          }
        }
      }

      return {
        missing,
        pbrUrls,
        checkedSlots,
        badSrgb,
        badDataCS,
        badWrapOrDims,
        badAniso,
        badRough,
        badMetal,
        badRepeat,
        badEmissive
      };
    }, expectedKeys);

    telemetrySummary.pbrMaterialsCount = catalogAudit.pbrUrls.length;
    telemetrySummary.pbrMaterialKeys = catalogAudit.pbrUrls;

    await runCheck('T1-F6-01', 'Tier1', 'F6', () => {
      assert(catalogAudit.missing.length === 0, `Missing material keys: ${catalogAudit.missing.join(', ')}`);
      return `all 36 material keys present (${catalogAudit.pbrUrls.length} using /assets/materials/ albedo)`;
    });
    await runCheck('T1-F6-02', 'Tier1', 'F6', () => {
      assert(catalogAudit.badSrgb.length === 0, `Non-sRGB .map slots: ${catalogAudit.badSrgb.join('; ')}`);
      return `all .map slots across 36 materials use srgb (${catalogAudit.checkedSlots} total slots)`;
    });
    await runCheck('T1-F6-03', 'Tier1', 'F6', () => {
      assert(catalogAudit.badDataCS.length === 0, `Non-linear data maps: ${catalogAudit.badDataCS.join('; ')}`);
      return 'all normalMap/roughnessMap/metalnessMap/aoMap use NoColorSpace ("")';
    });
    await runCheck('T1-F6-04', 'Tier1', 'F6', () => {
      assert(catalogAudit.badWrapOrDims.length === 0, `Wrap/dim errors: ${catalogAudit.badWrapOrDims.join('; ')}`);
      return 'all tiled maps use RepeatWrapping and decode naturalWidth > 0';
    });
    await runMilestoneCheck('T1-F6-05', 'Tier1', 'F6', 'm2', () => {
      for (const m of manifests) {
        assert(m.exists && m.data, `Missing manifest for ${m.slug}`);
        assert(m.data.license === 'MIT Public Domain', `${m.slug} license != MIT Public Domain`);
      }
      assert(diskSlugs.length >= 10, `Disk GPUOpen catalog count=${diskSlugs.length} (< 10)`);
      assert(
        telemetrySummary.pbrMaterialsCount >= 10,
        `Runtime PBR materials count=${telemetrySummary.pbrMaterialsCount} (< 10)`
      );
      return `${diskSlugs.length} MIT manifests on disk & ${telemetrySummary.pbrMaterialsCount} runtime PBR materials (>= 10)`;
    });
    await runCheck('T2-F6-01', 'Tier2', 'F6', () => {
      assert(catalogAudit.badAniso.length === 0, `Anisotropy violations: ${catalogAudit.badAniso.join('; ')}`);
      return 'all active texture slots have 1 <= anisotropy <= 4';
    });
    await runCheck('T2-F6-02', 'Tier2', 'F6', () => {
      assert(catalogAudit.badRough.length === 0, `Roughness out of [0,1]: ${catalogAudit.badRough.join('; ')}`);
      return 'all 36 materials roughness in [0, 1]';
    });
    await runCheck('T2-F6-03', 'Tier2', 'F6', () => {
      assert(catalogAudit.badMetal.length === 0, `Metalness out of [0,1]: ${catalogAudit.badMetal.join('; ')}`);
      return 'all 36 materials metalness in [0, 1]';
    });
    await runCheck('T2-F6-04', 'Tier2', 'F6', () => {
      assert(catalogAudit.badRepeat.length === 0, `Invalid repeat: ${catalogAudit.badRepeat.join('; ')}`);
      return 'all active texture slots have finite repeat > 0';
    });
    await runCheck('T2-F6-05', 'Tier2', 'F6', () => {
      assert(catalogAudit.badEmissive.length === 0, `Invalid emissiveIntensity: ${catalogAudit.badEmissive.join('; ')}`);
      return 'all 36 materials have finite emissiveIntensity >= 0';
    });

    // ------------------------------------------------------------------------
    // 6. GLSL SHADERS & SPECIAL MATERIALS (F8 Tier 1 + T2-F8-03, T2-F8-04)
    // ------------------------------------------------------------------------
    const shader0 = await page.evaluate(() => {
      const api = window.__VILLA_PINAR__;
      const mats = api.materials;
      let skyMat = null;
      api.scene.traverse((o) => {
        if (o.isMesh && o.material?.isShaderMaterial && o.material.uniforms?.uNightFactor) skyMat = o.material;
      });
      const pw = api.villa.poolWaterMaterial;
      return {
        pwShader: Boolean(pw?.isShaderMaterial),
        pwTrans: pw?.transparent,
        pwDepthWrite: pw?.depthWrite,
        pwTime0: pw?.uniforms?.uTime?.value,
        hasPwUniforms: Boolean(pw?.uniforms?.uSunDir && pw?.uniforms?.uNightGlow && pw?.uniforms?.uShallowColor),
        skyShader: Boolean(skyMat?.isShaderMaterial),
        hasSkyUniforms: Boolean(
          skyMat?.uniforms?.uSunDir &&
            skyMat?.uniforms?.uZenithColor &&
            skyMat?.uniforms?.uHorizonColor &&
            skyMat?.uniforms?.uNightFactor
        ),
        glassTrans: mats.architecturalGlass.transparent,
        glassDepthWrite: mats.architecturalGlass.depthWrite,
        glassOpacity: mats.architecturalGlass.opacity,
        curtainTrans: mats.sheerCurtain.transparent,
        curtainDepthWrite: mats.sheerCurtain.depthWrite,
        curtainOpacity: mats.sheerCurtain.opacity,
        excludeCount: api.villa.aoExcludeMeshes.length,
        mirrorMetal: mats.mirrorSurface.metalness,
        mirrorRough: mats.mirrorSurface.roughness,
        ledWarm: mats.ledWarmStrip.emissiveIntensity,
        ledCool: mats.ledCoolGarage.emissiveIntensity,
        taillight: mats.carTaillightRed.emissiveIntensity,
        artMapW: mats.abstractArt.map?.image?.width || 0
      };
    });
    await page.waitForTimeout(350);
    const pwTime1 = await page.evaluate(() => window.__VILLA_PINAR__.villa.poolWaterMaterial.uniforms.uTime.value);

    await runCheck('T1-F8-01', 'Tier1', 'F8', () => {
      assert(shader0.pwShader && shader0.pwTrans && shader0.pwDepthWrite === false && shader0.hasPwUniforms, 'PoolWater flags/uniforms invalid');
      return 'PoolWater ShaderMaterial (transparent, depthWrite=false, uniforms intact)';
    });
    await runCheck('T1-F8-02', 'Tier1', 'F8', () => {
      assert(shader0.skyShader && shader0.hasSkyUniforms, 'SkyDome ShaderMaterial/uniforms invalid');
      return 'SkyDome ShaderMaterial & uSunDir/uZenithColor/uHorizonColor/uNightFactor verified';
    });
    await runCheck('T1-F8-03', 'Tier1', 'F8', () => {
      assert(shader0.glassTrans && shader0.glassDepthWrite === false, 'architecturalGlass flags invalid');
      assert(shader0.curtainTrans && shader0.curtainDepthWrite === false, 'sheerCurtain flags invalid');
      assert(shader0.excludeCount > 0, `aoExcludeMeshes empty (${shader0.excludeCount})`);
      return `architecturalGlass & sheerCurtain transparent/depthWrite=false, aoExcludeMeshes=${shader0.excludeCount}`;
    });
    await runCheck('T1-F8-04', 'Tier1', 'F8', () => {
      assert(shader0.mirrorMetal >= 0.9 && shader0.mirrorRough <= 0.1, `mirrorSurface m=${shader0.mirrorMetal}, r=${shader0.mirrorRough}`);
      return `mirrorSurface metalness=${shader0.mirrorMetal}, roughness=${shader0.mirrorRough}`;
    });
    await runCheck('T1-F8-05', 'Tier1', 'F8', () => {
      assert(shader0.ledWarm >= 0 && shader0.ledCool > 0 && shader0.taillight > 0 && shader0.artMapW > 0, 'Emissives or abstractArt invalid');
      return `ledWarm=${shader0.ledWarm}, ledCool=${shader0.ledCool}, taillight=${shader0.taillight}, abstractArt=${shader0.artMapW}px`;
    });
    await runCheck('T2-F8-03', 'Tier2', 'F8', () => {
      assert(shader0.glassOpacity > 0 && shader0.glassOpacity < 0.5, `glassOpacity=${shader0.glassOpacity}`);
      assert(shader0.curtainOpacity > 0.3 && shader0.curtainOpacity < 0.9, `curtainOpacity=${shader0.curtainOpacity}`);
      return `glassOpacity=${shader0.glassOpacity} in (0,0.5), curtainOpacity=${shader0.curtainOpacity} in (0.3,0.9)`;
    });
    await runCheck('T2-F8-04', 'Tier2', 'F8', () => {
      assert(pwTime1 > shader0.pwTime0, `PoolWater uTime did not advance: ${shader0.pwTime0} -> ${pwTime1}`);
      return `PoolWater.uTime ${shader0.pwTime0.toFixed(2)} -> ${pwTime1.toFixed(2)}`;
    });

    // ------------------------------------------------------------------------
    // 7. 3-PALETTE SYSTEM & DISPOSAL ISOLATION (F7: 10 checks, F9: 10 checks)
    // ------------------------------------------------------------------------
    const readPaletteState = () =>
      page.evaluate(() => {
        const api = window.__VILLA_PINAR__;
        const pressed = Array.from(document.querySelectorAll('[data-material-palette]'))
          .filter((b) => b.getAttribute('aria-pressed') === 'true')
          .map((b) => b.getAttribute('data-material-palette'));
        return {
          id: api.appState.materialPalette,
          pressed,
          woodMapUuid: api.materials.woodFloor.map?.uuid,
          marbleHex: api.materials.veinedMarble.color?.getHexString(),
          marbleMapUuid: api.materials.veinedMarble.map?.uuid,
          wallHex: api.materials.wallPlaster.color?.getHexString(),
          concreteHex: api.materials.boardConcrete.color?.getHexString(),
          concreteMapUuid: api.materials.boardConcrete.map?.uuid
        };
      });

    let mod0;
    await runCheck('T1-F7-01', 'Tier1', 'F7', async () => {
      mod0 = await readPaletteState();
      assert(mod0.id === 'moderno' && mod0.pressed.join(',') === 'moderno', `Default palette invalid: ${JSON.stringify(mod0)}`);
      await page.click('.rail-btn[data-scroll-to="3"]');
      await waitForGsapSettled(page, { minWaitMs: 350, maxWaitMs: 2600 });
      await verifyScreenshot(page, 'palette-kitchen-moderno.jpg', 88);
      return `default moderno active + palette-kitchen-moderno.jpg captured`;
    });

    let esc;
    await runCheck('T1-F7-02', 'Tier1', 'F7', async () => {
      await page.click('[data-material-palette="escandinavo"]');
      await waitForGsapSettled(page, { minWaitMs: 300, maxWaitMs: 2000 });
      esc = await readPaletteState();
      assert(esc.id === 'escandinavo' && esc.pressed.join(',') === 'escandinavo', 'escandinavo UI/state mismatch');
      assert(esc.woodMapUuid !== mod0.woodMapUuid || esc.wallHex !== mod0.wallHex, 'escandinavo did not update materials');
      await verifyScreenshot(page, 'palette-kitchen-escandinavo.jpg', 88);
      return `escandinavo verified (wall=${esc.wallHex}) + palette-kitchen-escandinavo.jpg`;
    });

    let warm;
    await runCheck('T1-F7-03', 'Tier1', 'F7', async () => {
      await page.click('[data-material-palette="warmLuxury"]');
      await waitForGsapSettled(page, { minWaitMs: 300, maxWaitMs: 2000 });
      warm = await readPaletteState();
      assert(warm.id === 'warmLuxury' && warm.pressed.join(',') === 'warmLuxury', 'warmLuxury UI/state mismatch');
      assert(warm.marbleMapUuid !== esc.marbleMapUuid, 'warmLuxury did not swap veinedMarble map');
      await verifyScreenshot(page, 'palette-kitchen-warmLuxury.jpg', 88);
      return `warmLuxury verified (marbleSwap=${esc.marbleMapUuid !== warm.marbleMapUuid}) + palette-kitchen-warmLuxury.jpg`;
    });

    await runCheck('T1-F7-04', 'Tier1', 'F7', async () => {
      await page.click('[data-material-palette="moderno"]');
      await waitForGsapSettled(page, { minWaitMs: 300, maxWaitMs: 2000 });
      const mod1 = await readPaletteState();
      assert(mod1.id === 'moderno' && mod1.woodMapUuid === mod0.woodMapUuid && mod1.marbleMapUuid === mod0.marbleMapUuid, 'Failed to restore moderno');
      return 'moderno restored cleanly (woodFloor & veinedMarble map UUIDs preserved)';
    });

    await runMilestoneCheck('T1-F7-05', 'Tier1', 'F7', 'm2', async () => {
      const diff = await page.evaluate(() => {
        const api = window.__VILLA_PINAR__;
        const snap = () => ({ hex: api.materials.boardConcrete.color.getHexString(), uuid: api.materials.boardConcrete.map?.uuid });
        api.setMaterialStyle('moderno', false);
        const a = snap();
        api.setMaterialStyle('escandinavo', false);
        const b = snap();
        api.setMaterialStyle('warmLuxury', false);
        const c = snap();
        api.setMaterialStyle('moderno', false);
        return { a, b, c };
      });
      const changed = diff.a.hex !== diff.b.hex || diff.a.hex !== diff.c.hex || diff.a.uuid !== diff.b.uuid || diff.a.uuid !== diff.c.uuid;
      assert(changed, 'boardConcrete did not differentiate across palettes');
      return `boardConcrete palette differentiation (${diff.a.hex} -> ${diff.b.hex} -> ${diff.c.hex})`;
    });

    await runCheck('T2-F7-01', 'Tier2', 'F7', async () => {
      const fb = await page.evaluate(() => {
        const api = window.__VILLA_PINAR__;
        api.setMaterialStyle('nonexistent-palette', false);
        return api.appState.materialPalette;
      });
      assert(fb === 'moderno', `Invalid palette fallback failed: ${fb}`);
      return 'invalid palette ID falls back to moderno';
    });

    await runCheck('T2-F7-02', 'Tier2', 'F7', async () => {
      await page.click('[data-material-palette="escandinavo"]');
      await page.waitForTimeout(20);
      await page.click('[data-material-palette="warmLuxury"]');
      await page.waitForTimeout(20);
      await page.click('[data-material-palette="moderno"]');
      await waitForGsapSettled(page, { minWaitMs: 300, maxWaitMs: 2000 });
      const st = await readPaletteState();
      assert(st.id === 'moderno' && st.pressed.join(',') === 'moderno', `Rapid click final state=${st.id}`);
      return 'rapid <50ms palette clicks converged cleanly to moderno';
    });

    await runCheck('T2-F7-03', 'Tier2', 'F7', async () => {
      for (const pal of ['escandinavo', 'warmLuxury']) {
        const targetRgb = await page.evaluate((p) => {
          const api = window.__VILLA_PINAR__;
          api.setMaterialStyle(p, false);
          const pick = (m) => ({ r: m.color.r, g: m.color.g, b: m.color.b });
          const out = {
            boardConcrete: pick(api.materials.boardConcrete),
            woodFloor: pick(api.materials.woodFloor),
            wallPlaster: pick(api.materials.wallPlaster),
            veinedMarble: pick(api.materials.veinedMarble)
          };
          api.setMaterialStyle('moderno', false);
          return out;
        }, pal);

        await page.evaluate((p) => window.__VILLA_PINAR__.setMaterialStyle(p, true), pal);
        await waitForGsapSettled(page, { minWaitMs: 650, maxWaitMs: 2400 });

        const animRgb = await page.evaluate(() => {
          const api = window.__VILLA_PINAR__;
          const pick = (m) => ({ r: m.color.r, g: m.color.g, b: m.color.b });
          return {
            boardConcrete: pick(api.materials.boardConcrete),
            woodFloor: pick(api.materials.woodFloor),
            wallPlaster: pick(api.materials.wallPlaster),
            veinedMarble: pick(api.materials.veinedMarble)
          };
        });

        for (const key of ['boardConcrete', 'woodFloor', 'wallPlaster', 'veinedMarble']) {
          const delta = Math.max(
            Math.abs(targetRgb[key].r - animRgb[key].r),
            Math.abs(targetRgb[key].g - animRgb[key].g),
            Math.abs(targetRgb[key].b - animRgb[key].b)
          );
          assert(delta < 0.005, `${pal}.${key} animate=true vs false RGB delta=${delta.toFixed(5)} >= 0.005`);
        }
      }
      await page.evaluate(() => window.__VILLA_PINAR__.setMaterialStyle('moderno', false));
      return 'animate=false vs animate=true converged within <0.005 RGB across boardConcrete/woodFloor/wallPlaster/veinedMarble';
    });

    await runCheck('T2-F7-04', 'Tier2', 'F7', async () => {
      // scroll mode
      const scrollRes = await page.evaluate(() => {
        const api = window.__VILLA_PINAR__;
        api.setMaterialStyle('escandinavo', false);
        const m1 = api.appState.mode;
        api.setMaterialStyle('moderno', false);
        return m1;
      });
      assert(scrollRes === 'scroll', `Expected scroll mode preserved, got ${scrollRes}`);

      // walk mode
      await page.click('#btn-header-enter-tour');
      await waitForGsapSettled(page, { minWaitMs: 150, maxWaitMs: 1500 });
      const walkRes = await page.evaluate(() => {
        const api = window.__VILLA_PINAR__;
        api.setMaterialStyle('warmLuxury', false);
        const m = api.appState.mode;
        api.setMaterialStyle('moderno', false);
        return m;
      });
      assert(walkRes === 'walk', `Expected walk mode preserved, got ${walkRes}`);

      // dollhouse mode
      await page.click('[data-tour-submode="dollhouse"]');
      await waitForGsapSettled(page, { minWaitMs: 300, maxWaitMs: 2000 });
      const dhRes = await page.evaluate(() => {
        const api = window.__VILLA_PINAR__;
        api.setMaterialStyle('escandinavo', false);
        const m = api.appState.mode;
        api.setMaterialStyle('moderno', false);
        return m;
      });
      assert(dhRes === 'dollhouse', `Expected dollhouse mode preserved, got ${dhRes}`);

      await page.click('[data-tour-submode="walk"]');
      await page.click('#btn-back-to-scroll');
      await waitForGsapSettled(page, { minWaitMs: 150, maxWaitMs: 1500 });
      return 'appState.mode preserved across scroll, walk, and dollhouse palette switches';
    });

    // Warm up paletteMapCache and run 3x palette cycle for F7 & F9
    await page.evaluate(() => {
      const api = window.__VILLA_PINAR__;
      api.setMaterialStyle('warmLuxury', false);
      api.setMaterialStyle('moderno', false);
    });
    const reqsBeforeCycle = httpRequestCounter;
    const paletteMem = await page.evaluate(() => {
      const api = window.__VILLA_PINAR__;
      const texBefore = api.renderer.info.memory.textures;
      const geoBefore = api.renderer.info.memory.geometries;
      for (let i = 0; i < 3; i++) {
        api.setMaterialStyle('escandinavo', false);
        api.setMaterialStyle('warmLuxury', false);
        api.setMaterialStyle('moderno', false);
      }
      return {
        texBefore,
        texAfter: api.renderer.info.memory.textures,
        geoBefore,
        geoAfter: api.renderer.info.memory.geometries
      };
    });
    const reqsDuringCycle = httpRequestCounter - reqsBeforeCycle;

    await runCheck('T2-F7-05', 'Tier2', 'F7', () => {
      assert(paletteMem.texAfter === paletteMem.texBefore, `Texture leak: ${paletteMem.texBefore} -> ${paletteMem.texAfter}`);
      assert(reqsDuringCycle === 0, `Expected 0 HTTP requests during pre-warmed palette cycle, got ${reqsDuringCycle}`);
      return `pre-warmed palette cycle: 0 GPU texture leaks, 0 HTTP requests`;
    });

    await runMilestoneCheck('T1-F9-01', 'Tier1', 'F9', 'm2', async () => {
      const hasDispose = await page.evaluate(async () => {
        const mod = await import('/js/materials.js');
        return typeof mod.disposeMaterialLibrary === 'function';
      });
      telemetrySummary.hasDisposeMaterialLibrary = hasDispose;
      assert(hasDispose, 'disposeMaterialLibrary not exported from js/materials.js');
      return 'disposeMaterialLibrary exported from js/materials.js';
    });
    await runCheck('T1-F9-02', 'Tier1', 'F9', () => {
      assert(paletteMem.texAfter === paletteMem.texBefore, `Texture count unstable: ${paletteMem.texBefore} -> ${paletteMem.texAfter}`);
      return `textures stable across 3x palette cycle (${paletteMem.texBefore} -> ${paletteMem.texAfter})`;
    });
    await runCheck('T1-F9-03', 'Tier1', 'F9', () => {
      assert(paletteMem.geoAfter === paletteMem.geoBefore, `Geometry count unstable: ${paletteMem.geoBefore} -> ${paletteMem.geoAfter}`);
      return `geometries stable across 3x palette cycle (${paletteMem.geoBefore} -> ${paletteMem.geoAfter})`;
    });
    await runCheck('T2-F9-03', 'Tier2', 'F9', () => {
      assert(paletteMem.texAfter - paletteMem.texBefore === 0 && paletteMem.geoAfter - paletteMem.geoBefore === 0, 'Non-zero palette cycle delta');
      return `3x palette cycle delta: tex=0, geo=0`;
    });

    // Isolated disposeMaterialLibrary verification via cache-busted /js/materials.js?disposeTest=1
    let isoHandle = null;
    await runMilestoneCheck('T1-F9-05', 'Tier1', 'F9', 'm2', async () => {
      const res = await page.evaluate(async () => {
        const iso = await import('/js/materials.js?disposeTest=' + Date.now());
        window.__ISO_MATS_MOD__ = iso;
        const lib = iso.createMaterialLibrary();
        window.__ISO_MATS_LIB__ = lib;
        const matKeys = Object.keys(lib);
        const texSet = new Set();
        const slots = ['map', 'normalMap', 'roughnessMap', 'metalnessMap', 'aoMap', 'emissiveMap', 'alphaMap'];
        let disposedMats = 0;
        let disposedTex = 0;

        for (const m of Object.values(lib)) {
          if (!m || !m.isMaterial) continue;
          const origMatDispose = m.dispose.bind(m);
          m.dispose = () => {
            disposedMats++;
            origMatDispose();
          };
          for (const s of slots) {
            const t = m[s];
            if (t?.isTexture && !texSet.has(t)) {
              texSet.add(t);
              const origTexDispose = t.dispose.bind(t);
              t.dispose = () => {
                disposedTex++;
                origTexDispose();
              };
            }
          }
        }

        iso.disposeMaterialLibrary(lib);
        const liveApi = window.__VILLA_PINAR__;
        const liveIntact = Boolean(
          liveApi.materials.veinedMarble.map?.image &&
            liveApi.materials.boardConcrete.map?.image
        );
        return { matCount: matKeys.length, uniqueTex: texSet.size, disposedMats, disposedTex, liveIntact };
      });
      isoHandle = res;
      assert(res.matCount === 36 && res.disposedMats === 36, `Expected 36 disposed materials, got ${res.disposedMats}/${res.matCount}`);
      assert(res.disposedTex > 0 && res.disposedTex === res.uniqueTex, `Expected ${res.uniqueTex} disposed textures, got ${res.disposedTex}`);
      assert(res.liveIntact, 'Isolated dispose affected live scene textures!');
      return `isolated disposeMaterialLibrary disposed ${res.disposedMats} mats & ${res.disposedTex} textures; live scene untouched`;
    });

    await runCheck('T2-F9-01', 'Tier2', 'F9', async () => {
      const ok = await page.evaluate(() => {
        const iso = window.__ISO_MATS_MOD__;
        if (!iso?.disposeMaterialLibrary) return false;
        iso.disposeMaterialLibrary(null);
        iso.disposeMaterialLibrary({});
        return true;
      });
      assert(ok, 'disposeMaterialLibrary(null/{}) threw or unavailable');
      return 'disposeMaterialLibrary(null) & ({}) safe no-op';
    });

    await runCheck('T2-F9-02', 'Tier2', 'F9', async () => {
      const ok = await page.evaluate(() => {
        const iso = window.__ISO_MATS_MOD__;
        const lib = window.__ISO_MATS_LIB__;
        if (!iso?.disposeMaterialLibrary || !lib) return false;
        iso.disposeMaterialLibrary(lib);
        delete window.__ISO_MATS_LIB__;
        delete window.__ISO_MATS_MOD__;
        return true;
      });
      assert(ok, 'Double disposeMaterialLibrary(lib) threw or unavailable');
      return `idempotent double disposeMaterialLibrary(lib) 0 errors (mats=${isoHandle?.disposedMats ?? 36})`;
    });

    await runCheck('T2-F9-05', 'Tier2', 'F9', async () => {
      // Warm up 1 tour round-trip first, then assert 0 net leak across 3x enter/exit
      await page.evaluate(() => {
        window.__VILLA_PINAR__.enterInteractiveTour('walk');
        window.__VILLA_PINAR__.exitInteractiveTour();
      });
      await waitForGsapSettled(page, { minWaitMs: 150, maxWaitMs: 1200 });
      const tourMem = await page.evaluate(async () => {
        const api = window.__VILLA_PINAR__;
        const raf = () => new Promise((r) => requestAnimationFrame(r));
        const texBefore = api.renderer.info.memory.textures;
        const geoBefore = api.renderer.info.memory.geometries;
        for (let i = 0; i < 3; i++) {
          api.enterInteractiveTour('walk');
          await raf();
          api.exitInteractiveTour();
          await raf();
        }
        return {
          texBefore,
          texAfter: api.renderer.info.memory.textures,
          geoBefore,
          geoAfter: api.renderer.info.memory.geometries
        };
      });
      assert(
        tourMem.texAfter === tourMem.texBefore && tourMem.geoAfter === tourMem.geoBefore,
        `Tour round-trip leak: tex ${tourMem.texBefore}->${tourMem.texAfter}, geo ${tourMem.geoBefore}->${tourMem.geoAfter}`
      );
      return `3x tour enter/exit round-trip: tex delta=0, geo delta=0`;
    });

    // ------------------------------------------------------------------------
    // 8. LIGHTING PRESETS, SKYDOME/POOL UNIFORMS & LIGHTING MEM (F8, F9, F13)
    // ------------------------------------------------------------------------
    await page.click('.rail-btn[data-scroll-to="1"]');
    await waitForGsapSettled(page, { minWaitMs: 400, maxWaitMs: 2600 });

    const lightMemBefore = await page.evaluate(() => ({
      tex: window.__VILLA_PINAR__.renderer.info.memory.textures,
      geo: window.__VILLA_PINAR__.renderer.info.memory.geometries
    }));

    const lightingStates = {};
    for (const preset of ['morning', 'noon', 'sunset', 'night']) {
      await page.click(`[data-light-preset="${preset}"]`);
      await waitForGsapSettled(page, { minWaitMs: 900, maxWaitMs: 2600 });
      const state = await page.evaluate(() => {
        const api = window.__VILLA_PINAR__;
        let skyMat = null;
        let sunIntensity = null;
        api.scene.traverse((o) => {
          if (o.isMesh && o.material?.isShaderMaterial && o.material.uniforms?.uNightFactor) skyMat = o.material;
          if (o.isDirectionalLight) sunIntensity = o.intensity;
        });
        return {
          preset: api.appState.lightingPreset,
          toneMapping: api.renderer.toneMapping,
          outputCS: api.renderer.outputColorSpace,
          exposure: Number(api.renderer.toneMappingExposure.toFixed(3)),
          sunIntensity: Number((sunIntensity ?? 0).toFixed(3)),
          uNightFactor: Number((skyMat?.uniforms?.uNightFactor?.value ?? -1).toFixed(3)),
          uNightGlow: Number((api.villa.poolWaterMaterial.uniforms.uNightGlow.value ?? -1).toFixed(3)),
          coveEmissive: Number((api.materials.ledWarmStrip.emissiveIntensity ?? -1).toFixed(3))
        };
      });
      lightingStates[preset] = state;
      await verifyScreenshot(page, `lighting-${preset}.jpg`, 88);
    }

    await page.click('[data-light-preset="sunset"]');
    await waitForGsapSettled(page, { minWaitMs: 900, maxWaitMs: 2600 });
    const lightMemAfter = await page.evaluate(() => ({
      tex: window.__VILLA_PINAR__.renderer.info.memory.textures,
      geo: window.__VILLA_PINAR__.renderer.info.memory.geometries
    }));

    await runCheck('T1-F13-01', 'Tier1', 'F13', () => {
      for (const [p, s] of Object.entries(lightingStates)) {
        assert(s.toneMapping === 4 && s.outputCS === 'srgb', `${p}: tm=${s.toneMapping}, cs=${s.outputCS}`);
      }
      return 'ACESFilmicToneMapping (4) & srgb outputColorSpace active across all 4 presets';
    });
    await runCheck('T1-F13-02', 'Tier1', 'F13', () => {
      for (const [p, s] of Object.entries(lightingStates)) {
        assert(s.preset === p, `Preset mismatch: ${s.preset} vs ${p}`);
      }
      assert(lightingStates.noon.coveEmissive < lightingStates.night.coveEmissive, 'Cove emissive did not rise at night');
      return Object.entries(lightingStates).map(([k, s]) => `${k}(exp=${s.exposure},sun=${s.sunIntensity})`).join(', ');
    });
    await runCheck('T2-F8-01', 'Tier2', 'F8', () => {
      assert(Math.abs(lightingStates.morning.uNightGlow - 0.15) < 0.02, `morning uNightGlow=${lightingStates.morning.uNightGlow}`);
      assert(lightingStates.noon.uNightGlow === 0, `noon uNightGlow=${lightingStates.noon.uNightGlow}`);
      assert(Math.abs(lightingStates.sunset.uNightGlow - 0.95) < 0.02, `sunset uNightGlow=${lightingStates.sunset.uNightGlow}`);
      assert(lightingStates.night.uNightGlow >= 2.0, `night uNightGlow=${lightingStates.night.uNightGlow}`);
      return `PoolWater.uNightGlow: morning=${lightingStates.morning.uNightGlow}, noon=0, sunset=${lightingStates.sunset.uNightGlow}, night=${lightingStates.night.uNightGlow}`;
    });
    await runCheck('T2-F8-02', 'Tier2', 'F8', () => {
      assert(lightingStates.morning.uNightFactor === 0, `morning uNightFactor=${lightingStates.morning.uNightFactor}`);
      assert(lightingStates.noon.uNightFactor === 0, `noon uNightFactor=${lightingStates.noon.uNightFactor}`);
      assert(Math.abs(lightingStates.sunset.uNightFactor - 0.3) < 0.02, `sunset uNightFactor=${lightingStates.sunset.uNightFactor}`);
      assert(lightingStates.night.uNightFactor === 1, `night uNightFactor=${lightingStates.night.uNightFactor}`);
      return `SkyDome.uNightFactor: morning=0, noon=0, sunset=${lightingStates.sunset.uNightFactor}, night=1`;
    });
    await runCheck('T2-F13-05', 'Tier2', 'F13', () => {
      for (const [p, s] of Object.entries(lightingStates)) {
        assert(s.exposure >= 0.7 && s.exposure <= 1.6, `${p} exposure=${s.exposure}`);
        assert(s.sunIntensity >= 0.2 && s.sunIntensity <= 4.5, `${p} sunIntensity=${s.sunIntensity}`);
      }
      assert(
        lightingStates.morning.sunIntensity !== lightingStates.sunset.sunIntensity &&
          lightingStates.morning.uNightGlow !== lightingStates.sunset.uNightGlow,
        'morning and sunset presets are insufficiently distinct'
      );
      return `4-preset exposure/sunIntensity bounded & morning != sunset`;
    });
    await runCheck('T1-F9-04', 'Tier1', 'F9', () => {
      assert(
        lightMemAfter.tex === lightMemBefore.tex && lightMemAfter.geo === lightMemBefore.geo,
        `Lighting memory unstable: tex ${lightMemBefore.tex}->${lightMemAfter.tex}, geo ${lightMemBefore.geo}->${lightMemAfter.geo}`
      );
      return `textures (${lightMemBefore.tex}) & geometries (${lightMemBefore.geo}) stable across 4x lighting cycle`;
    });
    await runCheck('T2-F9-04', 'Tier2', 'F9', () => {
      assert(lightMemAfter.tex - lightMemBefore.tex === 0 && lightMemAfter.geo - lightMemBefore.geo === 0, 'Non-zero lighting delta');
      return '4x lighting preset cycle delta: tex=0, geo=0';
    });
    await runCheck('T1-F15-04', 'Tier1', 'F15', () => {
      const expected = [
        'palette-kitchen-moderno.jpg',
        'palette-kitchen-escandinavo.jpg',
        'palette-kitchen-warmLuxury.jpg',
        'lighting-morning.jpg',
        'lighting-noon.jpg',
        'lighting-sunset.jpg',
        'lighting-night.jpg'
      ];
      for (const f of expected) {
        assert(screenshotStats.some((s) => s.filename === f), `Missing ${f}`);
      }
      return `captured & pixel-verified palette & lighting shots (${expected.length})`;
    });

    // ------------------------------------------------------------------------
    // 9. ALL 10 CHAPTERS + FOTO REFERENCE COMPARATOR (F14, F15, T4-01)
    // ------------------------------------------------------------------------
    await runCheck('T1-F15-01', 'Tier1', 'F15', async () => {
      const photos = await page.evaluate(async () => {
        const btns = Array.from(document.querySelectorAll('.btn-ref-photo'));
        const out = [];
        for (const b of btns) {
          const url = b.getAttribute('data-photo-src');
          const res = await fetch(url);
          const blob = await res.blob();
          const img = new Image();
          const objUrl = URL.createObjectURL(blob);
          const w = await new Promise((resolve) => {
            img.onload = () => resolve(img.naturalWidth);
            img.onerror = () => resolve(0);
            img.src = objUrl;
          });
          URL.revokeObjectURL(objUrl);
          out.push({ url, status: res.status, w });
        }
        return out;
      });
      assert(photos.length === 9, `Expected 9 .btn-ref-photo entries, found ${photos.length}`);
      assert(photos.every((p) => p.status === 200 && p.w > 0), `Broken fotos-casa ref: ${JSON.stringify(photos)}`);
      return `all ${photos.length} fotos-casa/* assets returned 200 OK & decoded`;
    });

    await page.evaluate(() => window.scrollTo({ top: 0, behavior: 'instant' }));
    await waitForGsapSettled(page, { minWaitMs: 200, maxWaitMs: 1200 });
    const heroAtZero = await page.evaluate(() => ({
      hidden: document.getElementById('hero-editorial-overlay')?.classList.contains('hero-hidden'),
      pct: document.getElementById('scroll-progress-pct')?.textContent?.trim()
    }));

    const chapterFiles = [
      '01-hero-exterior.jpg',
      '02-terrace-pool.jpg',
      '03-living-room.jpg',
      '04-kitchen-dining.jpg',
      '05-home-office.jpg',
      '06-master-bedroom.jpg',
      '07-master-bathroom.jpg',
      '08-guest-bedrooms.jpg',
      '09-garage-foyer.jpg',
      '10-finale-interactive.jpg'
    ];
    const chapterResults = [];
    const modalResults = [];

    for (let i = 1; i < chapterFiles.length; i++) {
      await page.click(`.rail-btn[data-scroll-to="${i}"]`);
      await waitForGsapSettled(page, { minWaitMs: 400, maxWaitMs: 2600 });
      const st = await page.evaluate(() => ({
        idx: window.__VILLA_PINAR__.appState.activeChapterIndex,
        heroHidden: document.getElementById('hero-editorial-overlay')?.classList.contains('hero-hidden'),
        pct: document.getElementById('scroll-progress-pct')?.textContent?.trim()
      }));
      chapterResults.push({ i, ...st });
      await verifyScreenshot(page, chapterFiles[i], 88);

      if (i === 2 || i === 6 || i === 8) {
        await page.click(`.scroll-chapter[data-chapter-index="${i}"] .btn-ref-photo`);
        await page.waitForTimeout(250);
        const modalOpen = await page.evaluate(() => {
          const modal = document.getElementById('ref-photo-modal');
          const img = document.getElementById('ref-photo-img');
          return { open: modal && !modal.classList.contains('hidden'), w: img?.naturalWidth || 0 };
        });
        if (i === 6) {
          await page.locator('#ref-photo-modal').click({ position: { x: 8, y: 8 } });
        } else {
          await page.click('#ref-photo-close');
        }
        await page.waitForTimeout(150);
        const isClosed = await page.evaluate(() =>
          document.getElementById('ref-photo-modal')?.classList.contains('hidden')
        );
        modalResults.push({ i, open: modalOpen.open, w: modalOpen.w, isClosed });
      }
    }
    const finalePct = (await page.textContent('#scroll-progress-pct'))?.trim();

    await runCheck('T1-F14-01', 'Tier1', 'F14', () => {
      assert(chapterResults.length === 9, 'Did not visit all chapters 1..9');
      for (const c of chapterResults) {
        assert(c.idx === c.i, `Chapter ${c.i} mismatch: activeChapterIndex=${c.idx}`);
      }
      return `10 chapters & .rail-btn navigation verified (0->9)`;
    });
    await runCheck('T2-F14-01', 'Tier2', 'F14', () => {
      assert(!heroAtZero.hidden && heroAtZero.pct === '0%', `Hero at 0% invalid: ${JSON.stringify(heroAtZero)}`);
      assert(chapterResults.every((c) => c.heroHidden === true), 'Hero did not hide past 4.5%');
      assert(finalePct === '100%', `Expected 100% at maxScroll, got ${finalePct}`);
      return `hero visible at 0%, hidden past 4.5%, 100% at finale`;
    });
    await runCheck('T1-F14-05', 'Tier1', 'F14', () => {
      assert(modalResults.length === 3, `Expected 3 modal checks, got ${modalResults.length}`);
      for (const m of modalResults) {
        assert(m.open && m.w > 0 && m.isClosed, `Modal check failed at ch ${m.i}: ${JSON.stringify(m)}`);
      }
      return '#ref-photo-modal open, decode, button close & backdrop close verified';
    });
    await runCheck('T1-F15-02', 'Tier1', 'F15', () => {
      for (const f of chapterFiles) {
        assert(screenshotStats.some((s) => s.filename === f), `Missing chapter shot ${f}`);
      }
      return 'all 10 chapter screenshots captured & pixel-verified';
    });
    await runCheck('T4-01', 'Tier4', 'F14+F15', () => {
      assert(finalePct === '100%' && modalResults.every((m) => m.isClosed) && chapterResults.every((c) => c.idx === c.i), 'T4-01 journey incomplete');
      return 'Full scrollytelling tour (0%->100%) + reference photo comparator verified';
    });

    // ------------------------------------------------------------------------
    // 10. CLOSE-UPS (32 TOTAL SCREENSHOTS) + UVs + M3 DEFECT PROBES (F10, F11)
    // ------------------------------------------------------------------------
    await runCheck('T1-F10-04', 'Tier1', 'F10', async () => {
      const shots = [
        ['closeup-01-boardConcrete-nw.jpg', [-9.8, 1.85, -6.2], [-7.4, 1.75, -3.9], 48],
        ['closeup-02-boardConcrete-garage-ext.jpg', [-10.6, 1.85, 6.4], [-7.7, 1.95, 5.4], 50],
        ['closeup-03-boardConcrete-garage-int.jpg', [-5.1, 1.55, 3.45], [-7.6, 1.65, 4.3], 54],
        ['closeup-04-woodFloor-planks.jpg', [-1.1, 0.65, 0.95], [-0.2, 0.0, -0.35], 45]
      ];
      for (const [name, pos, target, fov] of shots) {
        await captureCloseUp(page, name, pos, target, fov);
      }
      return 'captured & pixel-verified boardConcrete & woodFloor close-ups (closeup-01..04)';
    });

    await runCheck('T1-F10-05', 'Tier1', 'F10', async () => {
      const shots = [
        ['closeup-05-travertine-vanity.jpg', [7.42, 1.22, 0.68], [6.55, 0.86, -0.35], 46],
        ['closeup-06-travertine-patio.jpg', [-5.1, 0.75, -8.9], [-4.6, 0.0, -7.4], 46],
        ['closeup-07-veinedMarble-island.jpg', [1.42, 1.32, 0.12], [0.25, 0.86, -1.25], 45],
        ['closeup-08-poolTile-water.jpg', [0.45, 1.18, -8.55], [2.55, -0.35, -6.95], 48]
      ];
      for (const [name, pos, target, fov] of shots) {
        await captureCloseUp(page, name, pos, target, fov);
      }
      return 'captured & pixel-verified travertine, veinedMarble & poolTile close-ups (closeup-05..08)';
    });

    await runCheck('T1-F15-03', 'Tier1', 'F15', async () => {
      const modelingShots = [
        ['closeup-09-master-bath-shower.jpg', [7.05, 2.15, -1.75], [7.95, 3.12, -2.52], 56],
        ['closeup-10-kitchen-pendant.jpg', [-1.15, 2.55, -0.15], [0.25, 2.85, -1.55], 52],
        ['closeup-11-ceiling-bulkhead.jpg', [1.15, 2.25, -1.55], [2.85, 3.48, -2.05], 58]
      ];
      for (const [name, pos, target, fov] of modelingShots) {
        await captureCloseUp(page, name, pos, target, fov);
      }
      return 'all 11 close-up screenshots (including shower, pendant & ceiling bulkhead) captured';
    });

    // F10 UV & uv1 audits
    const uvInspection = await page.evaluate(() => {
      const api = window.__VILLA_PINAR__;
      let archChecked = 0;
      let nanCount = 0;
      let badItemSizeCount = 0;
      let extChecked = 0;
      let extNanCount = 0;

      const checkGroup = (grp, isArch) => {
        grp.traverse((o) => {
          if (!o.isMesh) return;
          const uv = o.geometry?.attributes?.uv;
          if (!uv) return;
          if (isArch) archChecked++;
          else extChecked++;
          if (isArch && uv.itemSize !== 2) badItemSizeCount++;
          for (let i = 0; i < uv.count; i++) {
            if (!Number.isFinite(uv.getX(i)) || !Number.isFinite(uv.getY(i))) {
              if (isArch) nanCount++;
              else extNanCount++;
              break;
            }
          }
        });
      };
      checkGroup(api.villa.architectureGroup, true);
      checkGroup(api.villa.exteriorGroup, false);

      // Ground / lawn UV span & meter-scale checks
      const extSurfaces = [];
      api.villa.exteriorGroup.traverse((o) => {
        if (!o.isMesh) return;
        if (o.material !== api.materials.lawnGrass && o.material !== api.materials.pineSoil) return;
        o.geometry.computeBoundingBox();
        const box = o.geometry.boundingBox.clone().applyMatrix4(o.matrixWorld);
        const uv = o.geometry.attributes.uv;
        let uMin = Infinity, uMax = -Infinity, vMin = Infinity, vMax = -Infinity;
        for (let i = 0; i < uv.count; i++) {
          const u = uv.getX(i);
          const v = uv.getY(i);
          if (u < uMin) uMin = u;
          if (u > uMax) uMax = u;
          if (v < vMin) vMin = v;
          if (v > vMax) vMax = v;
        }
        const spanX = box.max.x - box.min.x;
        const spanZ = box.max.z - box.min.z;
        const uvSpanU = uMax - uMin;
        const uvSpanV = vMax - vMin;
        const rx = o.material.map?.repeat?.x || 1;
        const ry = o.material.map?.repeat?.y || 1;
        extSurfaces.push({
          name: o.material.name,
          uvSpanU,
          uvSpanV,
          effU: (uvSpanU * rx) / Math.max(0.01, spanX),
          effV: (uvSpanV * ry) / Math.max(0.01, spanZ)
        });
      });

      // Architectural textured BoxGeometry edge UV density ratio & face metersPerUvUnit
      let maxEdgeRatio = 0;
      let worstEdgeMesh = null;
      let maxMetersPerUv = 0;
      const checkUvDensity = (grp) => {
        grp.traverse((o) => {
          if (!o.isMesh || !o.material?.map || !o.geometry?.attributes?.uv || !o.geometry?.attributes?.position) return;
          if (o.material === api.materials.abstractArt) return;
          const pos = o.geometry.attributes.position;
          const uv = o.geometry.attributes.uv;
          const idx = o.geometry.index;
          const rx = o.material.map.repeat?.x || 1;
          const ry = o.material.map.repeat?.y || 1;
          const triCount = idx ? idx.count / 3 : pos.count / 3;
          let minD = Infinity;
          let maxD = 0;

          const checkEdge = (a, b) => {
            const dx = (pos.getX(b) - pos.getX(a)) * o.scale.x;
            const dy = (pos.getY(b) - pos.getY(a)) * o.scale.y;
            const dz = (pos.getZ(b) - pos.getZ(a)) * o.scale.z;
            const wLen = Math.hypot(dx, dy, dz);
            if (wLen <= 0.02) return;
            if (Math.max(Math.abs(dx), Math.abs(dy), Math.abs(dz)) <= 0.9 * wLen) return;
            const du = uv.getX(b) - uv.getX(a);
            const dv = uv.getY(b) - uv.getY(a);
            const uvLenRaw = Math.hypot(du, dv);
            if (uvLenRaw <= 1e-6) return;
            const uvPerM = Math.hypot(du * rx, dv * ry) / wLen;
            if (uvPerM < minD) minD = uvPerM;
            if (uvPerM > maxD) maxD = uvPerM;
            if (wLen >= 2.0) {
              const mPerUv = wLen / Math.hypot(du * rx, dv * ry);
              if (mPerUv > maxMetersPerUv) maxMetersPerUv = mPerUv;
            }
          };

          for (let t = 0; t < triCount; t++) {
            const i0 = idx ? idx.getX(t * 3) : t * 3;
            const i1 = idx ? idx.getX(t * 3 + 1) : t * 3 + 1;
            const i2 = idx ? idx.getX(t * 3 + 2) : t * 3 + 2;
            checkEdge(i0, i1);
            checkEdge(i1, i2);
            checkEdge(i2, i0);
          }
          if (minD > 0 && Number.isFinite(minD) && maxD > 0) {
            const ratio = maxD / minD;
            if (ratio > maxEdgeRatio) {
              maxEdgeRatio = ratio;
              worstEdgeMesh = o.material.name || 'unnamed';
            }
          }
        });
      };
      checkUvDensity(api.villa.architectureGroup);
      checkUvDensity(api.villa.upperWallGroup);

      return {
        archChecked,
        extChecked,
        nanCount,
        extNanCount,
        badItemSizeCount,
        extSurfaces,
        maxEdgeRatio: Number(maxEdgeRatio.toFixed(2)),
        worstEdgeMesh,
        maxMetersPerUv: Number(maxMetersPerUv.toFixed(2))
      };
    });

    await runMilestoneCheck('T1-F10-01', 'Tier1', 'F10', 'm3', () => {
      const { villaMeshTotal, villaUv1Count, aoMapTotal, aoMapWithUv1Count } = perfTelemetry;
      assert(villaMeshTotal > 0, 'No villa.root meshes found');
      assert(villaUv1Count === villaMeshTotal, `uv1 missing on villa.root meshes: ${villaUv1Count}/${villaMeshTotal}`);
      if (aoMapTotal > 0) {
        assert(aoMapWithUv1Count === aoMapTotal, `uv1 missing on aoMap meshes: ${aoMapWithUv1Count}/${aoMapTotal}`);
      }
      return `100% uv1 coverage on villa.root (${villaUv1Count}/${villaMeshTotal} meshes; aoMap meshes=${aoMapTotal})`;
    });
    await runCheck('T1-F10-02', 'Tier1', 'F10', () => {
      assert(uvInspection.nanCount === 0 && uvInspection.extNanCount === 0, `Non-finite UVs: arch=${uvInspection.nanCount}, ext=${uvInspection.extNanCount}`);
      return `verified finite UVs across ${uvInspection.archChecked} arch + ${uvInspection.extChecked} exterior meshes`;
    });
    await runMilestoneCheck('T1-F10-03', 'Tier1', 'F10', 'm3', () => {
      assert(
        uvInspection.maxEdgeRatio <= 2.5,
        `Stretched BoxGeometry UVs detected: maxEdgeDensityRatio=${uvInspection.maxEdgeRatio}x (${uvInspection.worstEdgeMesh}) > 2.5`
      );
      for (const s of uvInspection.extSurfaces) {
        assert(
          s.effU >= 0.08 && s.effU <= 2.5 && s.effV >= 0.08 && s.effV <= 2.5,
          `${s.name} meter-scale UV repeat out of [0.08, 2.5]: eff=${s.effU.toFixed(2)}x${s.effV.toFixed(2)}/m`
        );
      }
      return `world-space UV density ratio=${uvInspection.maxEdgeRatio}x <= 2.5; exterior ShapeGeometry calibrated`;
    });
    await runMilestoneCheck('T2-F10-01', 'Tier2', 'F10', 'm3', () => {
      const { villaMeshTotal, villaUv1Count, aoMapTotal, aoMapWithUv1Count } = perfTelemetry;
      assert(villaMeshTotal > 0, 'No villa.root meshes found');
      const ratio = villaUv1Count / villaMeshTotal;
      assert(ratio === 1.0, `villa.root uv1 coverage ratio=${ratio} (< 1.0)`);
      if (aoMapTotal > 0) {
        assert(aoMapWithUv1Count / aoMapTotal === 1.0, `aoMap uv1 coverage < 1.0`);
      }
      return `villa.root uv1 coverage ratio=${ratio.toFixed(2)} (${villaUv1Count}/${villaMeshTotal})`;
    });
    await runMilestoneCheck('T2-F10-02', 'Tier2', 'F10', 'm3', () => {
      const {
        villaMeshTotal,
        villaFiniteUv1Count,
        aoMapTotal,
        aoMapChannel1Count,
        aoMapFiniteUv1Count,
        aoContractChannel
      } = perfTelemetry;
      assert(villaMeshTotal > 0 && villaFiniteUv1Count === villaMeshTotal, `villa.root finite uv1 itemSize=2 mismatch: ${villaFiniteUv1Count}/${villaMeshTotal}`);
      assert(aoContractChannel === 1, `loadPbrSet aoChannel=1 contract failed: got ${aoContractChannel}`);
      if (aoMapTotal > 0) {
        assert(aoMapChannel1Count === aoMapTotal && aoMapFiniteUv1Count === aoMapTotal, `aoMap channel=1/uv1 itemSize=2 mismatch`);
      }
      return `all ${villaMeshTotal} villa.root meshes have finite uv1 itemSize=2 & loadPbrSet aoChannel=${aoContractChannel} contract verified`;
    });
    await runCheck('T2-F10-03', 'Tier2', 'F10', () => {
      assert(uvInspection.extSurfaces.length >= 2, `Expected lawnGrass & pineSoil surfaces, found ${uvInspection.extSurfaces.length}`);
      for (const s of uvInspection.extSurfaces) {
        assert(s.uvSpanU > 0.01 && s.uvSpanV > 0.01, `Degenerate UV span on ${s.name}: ${s.uvSpanU}x${s.uvSpanV}`);
      }
      return `groundMesh & lawnMesh UV spans finite & non-degenerate`;
    });
    await runMilestoneCheck('T2-F10-04', 'Tier2', 'F10', 'm3', () => {
      assert(uvInspection.maxMetersPerUv <= 4.0, `Primary surface metersPerUvUnit=${uvInspection.maxMetersPerUv} > 4.0`);
      for (const s of uvInspection.extSurfaces) {
        const aspect = Math.max(s.effU / s.effV, s.effV / s.effU);
        assert(
          s.effU >= 0.08 && s.effU <= 2.5 && s.effV >= 0.08 && s.effV <= 2.5 && aspect <= 1.5,
          `${s.name} meter-scale UV out of bounds: eff=${s.effU.toFixed(2)}x${s.effV.toFixed(2)} (aspect=${aspect.toFixed(2)})`
        );
      }
      return `primary surface metersPerUv=${uvInspection.maxMetersPerUv} <= 4.0 & exterior aspect <= 1.5`;
    });
    await runCheck('T2-F10-05', 'Tier2', 'F10', () => {
      assert(uvInspection.badItemSizeCount === 0, `Found ${uvInspection.badItemSizeCount} architecture meshes with uv.itemSize !== 2`);
      return `100% of ${uvInspection.archChecked} architectureGroup meshes have uv.itemSize === 2`;
    });

    // F11 M3 Modeling Defect Probes (T1-F11-01..05, T2-F11-05) — Triangle/Vertex-Level Spatial Audits
    const modelingAudit = await page.evaluate(async () => {
      const api = window.__VILLA_PINAR__;

      const mulMat4 = (a, b) => {
        const out = new Array(16);
        for (let col = 0; col < 4; col++) {
          for (let row = 0; row < 4; row++) {
            out[col * 4 + row] =
              a[row] * b[col * 4] +
              a[4 + row] * b[col * 4 + 1] +
              a[8 + row] * b[col * 4 + 2] +
              a[12 + row] * b[col * 4 + 3];
          }
        }
        return out;
      };

      const forEachTri = (mesh, fn) => {
        mesh.updateWorldMatrix(true, false);
        const pos = mesh.geometry?.attributes?.position;
        if (!pos) return;
        const idx = mesh.geometry.index;
        const triCount = idx ? idx.count / 3 : pos.count / 3;
        const baseE = mesh.matrixWorld.elements;
        const instCount = mesh.isInstancedMesh ? mesh.count : 1;
        const instArr = mesh.isInstancedMesh ? mesh.instanceMatrix.array : null;
        for (let inst = 0; inst < instCount; inst++) {
          const e = instArr ? mulMat4(baseE, instArr.subarray(inst * 16, inst * 16 + 16)) : baseE;
          const xform = (i) => {
            const x = pos.getX(i);
            const y = pos.getY(i);
            const z = pos.getZ(i);
            return [
              e[0] * x + e[4] * y + e[8] * z + e[12],
              e[1] * x + e[5] * y + e[9] * z + e[13],
              e[2] * x + e[6] * y + e[10] * z + e[14]
            ];
          };
          for (let t = 0; t < triCount; t++) {
            const i0 = idx ? idx.getX(t * 3) : t * 3;
            const i1 = idx ? idx.getX(t * 3 + 1) : t * 3 + 1;
            const i2 = idx ? idx.getX(t * 3 + 2) : t * 3 + 2;
            const a = xform(i0);
            const b = xform(i1);
            const c = xform(i2);
            const ux = b[0] - a[0], uy = b[1] - a[1], uz = b[2] - a[2];
            const vx = c[0] - a[0], vy = c[1] - a[1], vz = c[2] - a[2];
            const nx = uy * vz - uz * vy;
            const ny = uz * vx - ux * vz;
            const nz = ux * vy - uy * vx;
            const nLen = Math.hypot(nx, ny, nz);
            if (nLen <= 1e-10) continue;
            const minX = Math.min(a[0], b[0], c[0]);
            const maxX = Math.max(a[0], b[0], c[0]);
            const minY = Math.min(a[1], b[1], c[1]);
            const maxY = Math.max(a[1], b[1], c[1]);
            const minZ = Math.min(a[2], b[2], c[2]);
            const maxZ = Math.max(a[2], b[2], c[2]);
            fn(a, b, c, [nx / nLen, ny / nLen, nz / nLen], nLen * 0.5, { minX, maxX, minY, maxY, minZ, maxZ });
          }
        }
      };

      const aabbOverlap = (a, b, tolX, tolY, tolZ) => {
        const ox = Math.min(a.maxX, b.maxX) - Math.max(a.minX, b.minX);
        const oy = Math.min(a.maxY, b.maxY) - Math.max(a.minY, b.minY);
        const oz = Math.min(a.maxZ, b.maxZ) - Math.max(a.minZ, b.minZ);
        return ox > tolX && oy > tolY && oz > tolZ;
      };

      // 1. woodFloor coplanar slab overlap (2D Sutherland-Hodgman XZ clipping on upward-facing floor triangles)
      const floorTris = [];
      let totalFloorArea = 0;
      api.villa.architectureGroup.traverse((o) => {
        if (!o.isMesh || o.material !== api.materials.woodFloor) return;
        forEachTri(o, (a, b, c, n, area, box) => {
          const avgY = (a[1] + b[1] + c[1]) / 3;
          if (n[1] > 0.9 && avgY >= -0.05 && avgY <= 0.05) {
            totalFloorArea += area;
            floorTris.push({
              pts: [
                [a[0], a[2]],
                [b[0], b[2]],
                [c[0], c[2]]
              ],
              y: avgY,
              box
            });
          }
        });
      });

      const clipPolyWithHalfPlane = (poly, p, q, opp) => {
        const cross2 = (u, v, w) => (v[0] - u[0]) * (w[1] - u[1]) - (v[1] - u[1]) * (w[0] - u[0]);
        const sOpp = cross2(p, q, opp);
        const sign = sOpp >= 0 ? 1 : -1;
        const inside = (pt) => sign * cross2(p, q, pt) >= -1e-7;
        const intersect = (u, v) => {
          const du = sign * cross2(p, q, u);
          const dv = sign * cross2(p, q, v);
          const denom = du - dv;
          if (Math.abs(denom) < 1e-10) return u;
          const t = du / denom;
          return [u[0] + t * (v[0] - u[0]), u[1] + t * (v[1] - u[1])];
        };
        const out = [];
        for (let i = 0; i < poly.length; i++) {
          const cur = poly[i];
          const prev = poly[(i + poly.length - 1) % poly.length];
          const curIn = inside(cur);
          const prevIn = inside(prev);
          if (curIn) {
            if (!prevIn) out.push(intersect(prev, cur));
            out.push(cur);
          } else if (prevIn) {
            out.push(intersect(prev, cur));
          }
        }
        return out;
      };

      const polyArea2D = (poly) => {
        if (poly.length < 3) return 0;
        let sum = 0;
        for (let i = 0; i < poly.length; i++) {
          const [x1, y1] = poly[i];
          const [x2, y2] = poly[(i + 1) % poly.length];
          sum += x1 * y2 - x2 * y1;
        }
        return Math.abs(sum) * 0.5;
      };

      let coplanarPairs = 0;
      let minOverlapDy = Infinity;
      for (let i = 0; i < floorTris.length; i++) {
        const ti = floorTris[i];
        for (let j = i + 1; j < floorTris.length; j++) {
          const tj = floorTris[j];
          const ox = Math.min(ti.box.maxX, tj.box.maxX) - Math.max(ti.box.minX, tj.box.minX);
          const oz = Math.min(ti.box.maxZ, tj.box.maxZ) - Math.max(ti.box.minZ, tj.box.minZ);
          if (ox <= 0.005 || oz <= 0.005) continue;
          let clipped = ti.pts;
          clipped = clipPolyWithHalfPlane(clipped, tj.pts[0], tj.pts[1], tj.pts[2]);
          if (clipped.length < 3) continue;
          clipped = clipPolyWithHalfPlane(clipped, tj.pts[1], tj.pts[2], tj.pts[0]);
          if (clipped.length < 3) continue;
          clipped = clipPolyWithHalfPlane(clipped, tj.pts[2], tj.pts[0], tj.pts[1]);
          if (polyArea2D(clipped) > 1e-4) {
            const dy = Math.abs(ti.y - tj.y);
            if (dy < minOverlapDy) minOverlapDy = dy;
            if (dy < 0.002) coplanarPairs++;
          }
        }
      }

      // 2. Kitchen island pendant vertical rod continuity (triangle Y-band traversal across merged matteBlackMetal)
      let ceilingBottomY = Infinity;
      api.villa.roofGroup.traverse((o) => {
        if (!o.isMesh || o.material !== api.materials.ceilingWhite) return;
        forEachTri(o, (a, b, c, n, _area, box) => {
          const avgY = (a[1] + b[1] + c[1]) / 3;
          if (Math.abs(n[1]) > 0.9 && avgY >= 3.5 && box.minX <= 0.25 && box.maxX >= 0.25 && box.minZ <= -1.55 && box.maxZ >= -1.55) {
            ceilingBottomY = Math.min(ceilingBottomY, avgY);
          }
        });
      });
      if (!Number.isFinite(ceilingBottomY)) ceilingBottomY = 3.59;

      let pendantBarMinZ = Infinity;
      let pendantBarMaxZ = -Infinity;
      const rodBuckets = new Map();
      api.villa.furnitureGroup.traverse((o) => {
        if (!o.isMesh || o.material !== api.materials.matteBlackMetal) return;
        forEachTri(o, (a, b, c, _n, _area, box) => {
          if (box.maxX < 0.15 || box.minX > 0.35 || box.maxZ < -2.65 || box.minZ > -0.45) return;
          const cx = (a[0] + b[0] + c[0]) / 3;
          const cz = (a[2] + b[2] + c[2]) / 3;
          if (cx < 0.15 || cx > 0.35 || cz < -2.65 || cz > -0.45) return;
          if (box.minY >= 2.32 && box.maxY <= 2.44) {
            pendantBarMinZ = Math.min(pendantBarMinZ, box.minZ);
            pendantBarMaxZ = Math.max(pendantBarMaxZ, box.maxZ);
          }
          if (box.maxY >= 2.41 && box.minY <= ceilingBottomY + 0.03 && box.maxY - box.minY > 0.05) {
            const key = `${Math.round(cx / 0.06)}|${Math.round(cz / 0.06)}`;
            if (!rodBuckets.has(key)) rodBuckets.set(key, []);
            rodBuckets.get(key).push({ minY: box.minY, maxY: box.maxY });
          }
        });
      });
      const pendantBarSpanZ = Number.isFinite(pendantBarMinZ) ? pendantBarMaxZ - pendantBarMinZ : 0;
      const rodYStart = 2.42;
      const rodYEnd = ceilingBottomY - 0.02;
      const rodBands = 10;
      let pendantStemCount = 0;
      if (pendantBarSpanZ >= 1.8) {
        for (const spans of rodBuckets.values()) {
          let allCovered = true;
          for (let bIdx = 0; bIdx < rodBands; bIdx++) {
            const bMin = rodYStart + (bIdx / rodBands) * (rodYEnd - rodYStart);
            const bMax = rodYStart + ((bIdx + 1) / rodBands) * (rodYEnd - rodYStart);
            if (!spans.some((s) => s.minY <= bMax + 1e-4 && s.maxY >= bMin - 1e-4)) {
              allCovered = false;
              break;
            }
          }
          if (allCovered) pendantStemCount++;
        }
      }

      // 3. Master bath rain shower arm attachment (head XZ span + 6-band vertical/horizontal continuity)
      let showerCeilingY = Infinity;
      api.villa.roofGroup.traverse((o) => {
        if (!o.isMesh || o.material !== api.materials.ceilingWhite) return;
        forEachTri(o, (a, b, c, n, _area, box) => {
          const avgY = (a[1] + b[1] + c[1]) / 3;
          if (Math.abs(n[1]) > 0.9 && avgY >= 3.3 && box.minX <= 7.95 && box.maxX >= 7.95 && box.minZ <= -2.52 && box.maxZ >= -2.52) {
            showerCeilingY = Math.min(showerCeilingY, avgY);
          }
        });
      });
      if (!Number.isFinite(showerCeilingY)) showerCeilingY = 3.355;

      let headMinX = Infinity, headMaxX = -Infinity, headMinZ = Infinity, headMaxZ = -Infinity;
      const showerPipeSpans = [];
      const inspectShower = (grp) => {
        grp.traverse((o) => {
          if (!o.isMesh || o.material !== api.materials.matteBlackMetal) return;
          forEachTri(o, (a, b, c, _n, _area, box) => {
            if (box.maxX < 7.6 || box.minX > 8.3 || box.maxZ < -2.9 || box.minZ > -2.1 || box.maxY < 2.5) return;
            const cx = (a[0] + b[0] + c[0]) / 3;
            const cy = (a[1] + b[1] + c[1]) / 3;
            const cz = (a[2] + b[2] + c[2]) / 3;
            if (cx >= 7.7 && cx <= 8.2 && cz >= -2.8 && cz <= -2.2 && cy >= 2.95 && cy <= 3.05) {
              headMinX = Math.min(headMinX, box.minX);
              headMaxX = Math.max(headMaxX, box.maxX);
              headMinZ = Math.min(headMinZ, box.minZ);
              headMaxZ = Math.max(headMaxZ, box.maxZ);
            }
            if (cx >= 7.8 && cx <= 8.1 && cz >= -2.67 && cz <= -2.37 && box.maxY >= 3.0) {
              showerPipeSpans.push(box);
            }
          });
        });
      };
      inspectShower(api.villa.furnitureGroup);
      inspectShower(api.villa.architectureGroup);

      const showerHeadValid =
        Number.isFinite(headMinX) && headMaxX - headMinX >= 0.25 && headMaxZ - headMinZ >= 0.25;
      let showerAttachmentCount = 0;
      if (showerHeadValid) {
        const sY0 = 3.01;
        const sY1 = showerCeilingY - 0.02;
        let verticalOk = true;
        for (let bIdx = 0; bIdx < 6; bIdx++) {
          const bMin = sY0 + (bIdx / 6) * (sY1 - sY0);
          const bMax = sY0 + ((bIdx + 1) / 6) * (sY1 - sY0);
          if (!showerPipeSpans.some((s) => s.minY <= bMax + 1e-4 && s.maxY >= bMin - 1e-4)) {
            verticalOk = false;
            break;
          }
        }
        if (verticalOk) showerAttachmentCount = 1;
      }

      // 4. All 10 interactive doors (leaves & jambs) non-overlap vs walls, glass, jambs & furniture
      const doorMeshSet = new Set();
      api.villa.interactiveDoors.forEach((d) => {
        if (d.pivot) {
          d.pivot.traverse((c) => {
            if (c.isMesh) doorMeshSet.add(c);
          });
        }
      });

      const nonDoorGlassTris = [];
      const wallColumnTris = [];
      const wallSolidTris = [];
      const jambPoolTris = [];
      const furnitureTris = [];
      const wallColMats = new Set([
        api.materials.woodCladding,
        api.materials.travertine,
        api.materials.boardConcrete,
        api.materials.wallPlaster
      ]);
      api.villa.architectureGroup.traverse((o) => {
        if (!o.isMesh) return;
        const isDoorPart = doorMeshSet.has(o);
        forEachTri(o, (a, b, c, n, _area, box) => {
          const tri = { a, b, c, n, box };
          const isWicWallTri =
            o.material === api.materials.woodWalnut &&
            !isDoorPart &&
            box.minX < 6.05 &&
            box.maxX > 5.5 &&
            box.minZ >= 0.4 &&
            box.maxZ <= 0.6;
          if (o.material === api.materials.architecturalGlass && !isDoorPart) {
            nonDoorGlassTris.push(tri);
          }
          if ((wallColMats.has(o.material) || isWicWallTri) && !isDoorPart) {
            wallSolidTris.push(tri);
            if (box.maxY >= 0.04 && box.minY <= 2.38) {
              wallColumnTris.push(tri);
            }
          }
          if (
            !isDoorPart &&
            !isWicWallTri &&
            (o.material === api.materials.matteBlackMetal || o.material === api.materials.woodWalnut)
          ) {
            jambPoolTris.push(tri);
          }
        });
      });

      api.villa.furnitureGroup.traverse((o) => {
        if (!o.isMesh) return;
        forEachTri(o, (a, b, c, n, _area, box) => {
          if (box.maxX < -8.0 || box.minX > 9.0 || box.maxZ < -4.5 || box.minZ > 9.5 || box.minY > 2.55) return;
          furnitureTris.push({ a, b, c, n, box });
        });
      });

      const dot3 = (u, v) => u[0] * v[0] + u[1] * v[1] + u[2] * v[2];
      const sub3 = (u, v) => [u[0] - v[0], u[1] - v[1], u[2] - v[2]];
      const cross3 = (u, v) => [
        u[1] * v[2] - u[2] * v[1],
        u[2] * v[0] - u[0] * v[2],
        u[0] * v[1] - u[1] * v[0]
      ];

      const segTriIntersect3D = (p, q, t0, t1, t2) => {
        const e1 = sub3(t1, t0);
        const e2 = sub3(t2, t0);
        const n = cross3(e1, e2);
        const nLen = Math.hypot(n[0], n[1], n[2]);
        if (nLen <= 1e-10) return false;
        const dp = dot3(sub3(p, t0), n);
        const dq = dot3(sub3(q, t0), n);
        if ((dp > 1e-6 && dq > 1e-6) || (dp < -1e-6 && dq < -1e-6)) return false;
        const denomPlane = dp - dq;
        if (Math.abs(denomPlane) <= 1e-9) return false;
        const t = dp / denomPlane;
        if (t < -1e-6 || t > 1 + 1e-6) return false;
        const dir = sub3(q, p);
        const h = [p[0] + t * dir[0], p[1] + t * dir[1], p[2] + t * dir[2]];
        const v2 = sub3(h, t0);
        const d00 = dot3(e1, e1);
        const d01 = dot3(e1, e2);
        const d11 = dot3(e2, e2);
        const d20 = dot3(v2, e1);
        const d21 = dot3(v2, e2);
        const denom = d00 * d11 - d01 * d01;
        if (Math.abs(denom) < 1e-14) return false;
        const v = (d11 * d20 - d01 * d21) / denom;
        const w = (d00 * d21 - d01 * d20) / denom;
        const u = 1 - v - w;
        return u >= -1e-5 && v >= -1e-5 && w >= -1e-5;
      };

      const triTriIntersect3D = (tA, tB) => {
        if (
          tA.box.maxX < tB.box.minX - 1e-5 ||
          tB.box.maxX < tA.box.minX - 1e-5 ||
          tA.box.maxY < tB.box.minY - 1e-5 ||
          tB.box.maxY < tA.box.minY - 1e-5 ||
          tA.box.maxZ < tB.box.minZ - 1e-5 ||
          tB.box.maxZ < tA.box.minZ - 1e-5
        ) {
          return false;
        }
        return (
          segTriIntersect3D(tA.a, tA.b, tB.a, tB.b, tB.c) ||
          segTriIntersect3D(tA.b, tA.c, tB.a, tB.b, tB.c) ||
          segTriIntersect3D(tA.c, tA.a, tB.a, tB.b, tB.c) ||
          segTriIntersect3D(tB.a, tB.b, tA.a, tA.b, tA.c) ||
          segTriIntersect3D(tB.b, tB.c, tA.a, tA.b, tA.c) ||
          segTriIntersect3D(tB.c, tB.a, tA.a, tA.b, tA.c)
        );
      };

      const pointInSolidMesh = (pt, solidTris) => {
        const rays = [
          [0.971, 0.137, 0.193],
          [-0.291, 0.917, 0.271],
          [0.233, -0.191, 0.953]
        ];
        let insideVotes = 0;
        for (const [dx, dy, dz] of rays) {
          let hits = 0;
          for (const tri of solidTris) {
            if (
              (dx > 0 && tri.box.maxX < pt[0] - 1e-4) ||
              (dx < 0 && tri.box.minX > pt[0] + 1e-4) ||
              (dy > 0 && tri.box.maxY < pt[1] - 1e-4) ||
              (dy < 0 && tri.box.minY > pt[1] + 1e-4) ||
              (dz > 0 && tri.box.maxZ < pt[2] - 1e-4) ||
              (dz < 0 && tri.box.minZ > pt[2] + 1e-4)
            ) {
              continue;
            }
            const [v0x, v0y, v0z] = tri.a;
            const [v1x, v1y, v1z] = tri.b;
            const [v2x, v2y, v2z] = tri.c;
            const e1x = v1x - v0x, e1y = v1y - v0y, e1z = v1z - v0z;
            const e2x = v2x - v0x, e2y = v2y - v0y, e2z = v2z - v0z;
            const px = dy * e2z - dz * e2y;
            const py = dz * e2x - dx * e2z;
            const pz = dx * e2y - dy * e2x;
            const det = e1x * px + e1y * py + e1z * pz;
            if (Math.abs(det) < 1e-10) continue;
            const invDet = 1 / det;
            const tx = pt[0] - v0x, ty = pt[1] - v0y, tz = pt[2] - v0z;
            const u = (tx * px + ty * py + tz * pz) * invDet;
            if (u < 0 || u > 1) continue;
            const qx = ty * e1z - tz * e1y;
            const qy = tz * e1x - tx * e1z;
            const qz = tx * e1y - ty * e1x;
            const v = (dx * qx + dy * qy + dz * qz) * invDet;
            if (v < 0 || u + v > 1) continue;
            const t = (e2x * qx + e2y * qy + e2z * qz) * invDet;
            if (t > 1e-6) hits++;
          }
          if (hits % 2 === 1) insideVotes++;
        }
        return insideVotes >= 2;
      };

      const aabbGap = (a, b) => {
        const gx = Math.max(0, a.minX - b.maxX, b.minX - a.maxX);
        const gy = Math.max(0, a.minY - b.maxY, b.minY - a.maxY);
        const gz = Math.max(0, a.minZ - b.maxZ, b.minZ - a.maxZ);
        return Math.max(gx, gy, gz);
      };

      const collectDoorJambTris = (d) => {
        const isInteriorHinge = d.type === 'hinge' && d.id !== 'door-foyer-main';
        const isZ = d.axis === 'z';
        const centerU = isZ ? d.z : d.x;
        const centerV = isZ ? d.x : d.z;
        const jambPad = isInteriorHinge ? 0.005 : 0.072;
        const minU = centerU - d.width * 0.5 - jambPad;
        const maxU = centerU + d.width * 0.5 + jambPad;
        const leftMaxU = centerU - d.width * 0.5 + (isInteriorHinge ? 0.05 : 0.009);
        const rightMinU = centerU + d.width * 0.5 - (isInteriorHinge ? 0.05 : 0.009);
        const minV = centerV - 0.14;
        const maxV = centerV + 0.14;
        const leftTris = [];
        const rightTris = [];
        const topTris = [];
        const allTris = [];
        for (const t of jambPoolTris) {
          if (t.box.maxY > 2.55) continue;
          const tMinV = isZ ? t.box.minX : t.box.minZ;
          const tMaxV = isZ ? t.box.maxX : t.box.maxZ;
          if (tMaxV < minV - 0.01 || tMinV > maxV + 0.01) continue;
          const cu = isZ ? (t.a[2] + t.b[2] + t.c[2]) / 3 : (t.a[0] + t.b[0] + t.c[0]) / 3;
          const cy = (t.a[1] + t.b[1] + t.c[1]) / 3;
          const cv = isZ ? (t.a[0] + t.b[0] + t.c[0]) / 3 : (t.a[2] + t.b[2] + t.c[2]) / 3;
          if (cv < minV - 0.01 || cv > maxV + 0.01 || cu < minU || cu > maxU) continue;
          if (cy >= -0.01 && cy <= 2.55) {
            allTris.push(t);
            if (cy >= 0.02 && cy <= 2.46) {
              if (cu <= leftMaxU) leftTris.push(t);
              else if (cu >= rightMinU) rightTris.push(t);
            }
            if (cy >= 2.38 && cy <= 2.55) {
              topTris.push(t);
            }
          }
        }
        return { leftTris, rightTris, topTris, all: allTris };
      };

      let slidingOverlapCount = 0;
      let foyerOverlapCount = 0;
      let interiorOverlapCount = 0;
      const doorOverlapDetails = {};
      let masterPatioOpenMaxX = -Infinity;
      let livingPatioOpenMaxX = -Infinity;

      const auditedDoors = api.villa.interactiveDoors.filter((d) => Boolean(d.pivot));
      const savedDoorStates = auditedDoors.map((d) => ({ door: d, wasOpen: d.isOpen }));
      const doorContexts = auditedDoors.map((d) => {
        const jambInfo = collectDoorJambTris(d);
        const ownJambSet = new Set(jambInfo.all);
        const otherJambTris = jambPoolTris.filter((t) => !ownJambSet.has(t));
        const reach = d.width + 0.4;
        const dFurnTris = furnitureTris.filter(
          (ft) =>
            ft.box.maxX >= d.x - reach &&
            ft.box.minX <= d.x + reach &&
            ft.box.maxZ >= d.z - reach &&
            ft.box.minZ <= d.z + reach
        );
        return { d, jambInfo, otherJambTris, dFurnTris };
      });

      const bumpDoorOverlap = (d, reason) => {
        doorOverlapDetails[d.id] = doorOverlapDetails[d.id] || {};
        doorOverlapDetails[d.id][reason] = (doorOverlapDetails[d.id][reason] || 0) + 1;
        if (d.id === 'door-foyer-main') foyerOverlapCount++;
        else if (d.type === 'sliding-glass') slidingOverlapCount++;
        else interiorOverlapCount++;
      };

      // Static jamb clearance against walls, columns, fixed glass, other jambs & furniture
      for (const { d, jambInfo, otherJambTris, dFurnTris } of doorContexts) {
        for (const jSide of [jambInfo.leftTris, jambInfo.rightTris]) {
          for (const jt of jSide) {
            for (const wt of wallColumnTris) {
              if (triTriIntersect3D(jt, wt) || aabbGap(jt.box, wt.box) < 0.008) bumpDoorOverlap(d, 'jambWall');
            }
            for (const gt of nonDoorGlassTris) {
              if (gt.box.maxY < 0.04 || gt.box.minY > 2.38) continue;
              if (triTriIntersect3D(jt, gt) || aabbGap(jt.box, gt.box) < 0.008) bumpDoorOverlap(d, 'jambGlass');
            }
            for (const ojt of otherJambTris) {
              if (triTriIntersect3D(jt, ojt) || aabbGap(jt.box, ojt.box) < 0.008) bumpDoorOverlap(d, 'jambOtherJamb');
            }
            for (const ft of dFurnTris) {
              if (triTriIntersect3D(jt, ft) || aabbGap(jt.box, ft.box) < 0.008) bumpDoorOverlap(d, 'jambFurniture');
            }
          }
        }
      }

      // Test live CLOSED and OPEN states across all 10 doors
      for (const targetOpen of [false, true]) {
        for (const { d } of doorContexts) d.toggle(targetOpen);
        await new Promise((r) => setTimeout(r, 850));
        await new Promise((r) => requestAnimationFrame(r));
        await new Promise((r) => requestAnimationFrame(r));
        api.villa.root.updateMatrixWorld(true);

        for (const { d, jambInfo, otherJambTris, dFurnTris } of doorContexts) {
          d.pivot.traverse((m) => {
            if (!m.isMesh) return;
            forEachTri(m, (a, b, c, n, _area, lBox) => {
              if (d.id === 'door-patio-master' && targetOpen) {
                masterPatioOpenMaxX = Math.max(masterPatioOpenMaxX, lBox.maxX);
              }
              if (d.id === 'door-patio-living' && targetOpen) {
                livingPatioOpenMaxX = Math.max(livingPatioOpenMaxX, lBox.maxX);
              }
              if (lBox.maxY < 0.02 || lBox.minY > 2.46) return;
              const lt = { a, b, c, n, box: lBox };

              for (const wt of wallColumnTris) {
                if (triTriIntersect3D(lt, wt) || aabbGap(lt.box, wt.box) < 0.008) bumpDoorOverlap(d, 'leafWall');
              }
              for (const gt of nonDoorGlassTris) {
                if (triTriIntersect3D(lt, gt) || aabbGap(lt.box, gt.box) < 0.008) bumpDoorOverlap(d, 'leafGlass');
              }
              for (const jt of jambInfo.all) {
                if (triTriIntersect3D(lt, jt) || aabbGap(lt.box, jt.box) < 0.008) bumpDoorOverlap(d, 'leafOwnJamb');
              }
              for (const ojt of otherJambTris) {
                if (triTriIntersect3D(lt, ojt) || aabbGap(lt.box, ojt.box) < 0.008) bumpDoorOverlap(d, 'leafOtherJamb');
              }
              for (const ft of dFurnTris) {
                if (triTriIntersect3D(lt, ft) || aabbGap(lt.box, ft.box) < 0.008) bumpDoorOverlap(d, 'leafFurniture');
              }

              const centroid = [
                (a[0] + b[0] + c[0]) / 3,
                (a[1] + b[1] + c[1]) / 3,
                (a[2] + b[2] + c[2]) / 3
              ];
              if (centroid[1] >= 0.08 && centroid[1] <= 2.34 && pointInSolidMesh(centroid, wallSolidTris)) {
                bumpDoorOverlap(d, 'leafInsideWall');
              }
            });
          });
        }
      }

      for (const { door, wasOpen } of savedDoorStates) {
        door.toggle(wasOpen);
      }
      await new Promise((r) => setTimeout(r, 850));
      await new Promise((r) => requestAnimationFrame(r));
      api.villa.root.updateMatrixWorld(true);

      if (masterPatioOpenMaxX >= 6.08) slidingOverlapCount++;
      if (livingPatioOpenMaxX >= -1.16) slidingOverlapCount++;

      // 5. Full roofGroup solid 3D slab + coplanar overlap audit + Day/Night bulkhead closure
      const dayRoofTris = [];
      const nightRoofTris = [];
      const roofSlabs = [];
      const coplanarRoofPlanes = { roofFascia: [], ceiling: [] };

      const extractConnectedBoxComponents = (mesh, kind) => {
        mesh.updateWorldMatrix(true, false);
        const pos = mesh.geometry?.attributes?.position;
        if (!pos) return;
        const idx = mesh.geometry.index;
        const triCount = idx ? idx.count / 3 : pos.count / 3;
        if (triCount === 0) return;
        const e = mesh.matrixWorld.elements;
        const parent = Array.from({ length: triCount }, (_, i) => i);
        const find = (x) => {
          while (parent[x] !== x) {
            parent[x] = parent[parent[x]];
            x = parent[x];
          }
          return x;
        };
        const unite = (a, b) => {
          const ra = find(a);
          const rb = find(b);
          if (ra !== rb) parent[rb] = ra;
        };
        const xform = (i) => {
          const x = pos.getX(i);
          const y = pos.getY(i);
          const z = pos.getZ(i);
          return [
            e[0] * x + e[4] * y + e[8] * z + e[12],
            e[1] * x + e[5] * y + e[9] * z + e[13],
            e[2] * x + e[6] * y + e[10] * z + e[14]
          ];
        };
        const vertToTri = new Map();
        const triVerts = [];
        for (let t = 0; t < triCount; t++) {
          const i0 = idx ? idx.getX(t * 3) : t * 3;
          const i1 = idx ? idx.getX(t * 3 + 1) : t * 3 + 1;
          const i2 = idx ? idx.getX(t * 3 + 2) : t * 3 + 2;
          const pts = [xform(i0), xform(i1), xform(i2)];
          triVerts.push(pts);
          for (const p of pts) {
            const key = `${p[0].toFixed(4)},${p[1].toFixed(4)},${p[2].toFixed(4)}`;
            const prev = vertToTri.get(key);
            if (prev !== undefined) unite(prev, t);
            else vertToTri.set(key, t);
          }
        }
        const compBoxes = new Map();
        for (let t = 0; t < triCount; t++) {
          const root = find(t);
          let b = compBoxes.get(root);
          if (!b) {
            b = { minX: Infinity, maxX: -Infinity, minY: Infinity, maxY: -Infinity, minZ: Infinity, maxZ: -Infinity, kind };
            compBoxes.set(root, b);
          }
          for (const p of triVerts[t]) {
            b.minX = Math.min(b.minX, p[0]);
            b.maxX = Math.max(b.maxX, p[0]);
            b.minY = Math.min(b.minY, p[1]);
            b.maxY = Math.max(b.maxY, p[1]);
            b.minZ = Math.min(b.minZ, p[2]);
            b.maxZ = Math.max(b.maxZ, p[2]);
          }
        }
        for (const b of compBoxes.values()) {
          const subKind = kind === 'woodBeam' ? (b.maxY - b.minY <= 0.1 ? 'soffit' : 'beam') : kind;
          roofSlabs.push({ ...b, kind: subKind });
        }
      };

      api.villa.roofGroup.traverse((o) => {
        if (!o.isMesh) return;
        const isFascia = o.material === api.materials.roofFascia;
        const isBeam = o.material === api.materials.woodBeam;
        const isCeiling = o.material === api.materials.ceilingWhite || o.material === api.materials.garageCeiling;
        if (!isFascia && !isBeam && !isCeiling) return;

        extractConnectedBoxComponents(o, isFascia ? 'roofFascia' : isBeam ? 'woodBeam' : 'ceiling');

        forEachTri(o, (a, b, c, n, _area, box) => {
          if ((isFascia || isBeam) && box.maxX >= 2.5 && box.minX <= 3.4 && box.maxZ >= -4.5 && box.minZ <= 3.0) {
            if (box.minX < 2.81 && box.maxY > 3.61) dayRoofTris.push(box);
            else if (box.maxX > 2.81 && box.minY < 3.65) nightRoofTris.push(box);
          }
          if ((isFascia || isCeiling) && Math.abs(n[1]) > 0.9) {
            const avgY = (a[1] + b[1] + c[1]) / 3;
            const bucket = isFascia ? coplanarRoofPlanes.roofFascia : coplanarRoofPlanes.ceiling;
            bucket.push({
              pts: [
                [a[0], a[2]],
                [b[0], b[2]],
                [c[0], c[2]]
              ],
              y: avgY,
              ny: n[1],
              box
            });
          }
        });
      });

      let roofOverlapCount = 0;
      let coplanarRoofPairs = 0;
      for (let i = 0; i < roofSlabs.length; i++) {
        const sa = roofSlabs[i];
        for (let j = i + 1; j < roofSlabs.length; j++) {
          const sb = roofSlabs[j];
          const sameKind = sa.kind === sb.kind;
          const isBeamPair = sa.kind === 'beam' || sb.kind === 'beam';
          const isBeamVsCeiling =
            (sa.kind === 'beam' && sb.kind === 'ceiling') || (sb.kind === 'beam' && sa.kind === 'ceiling');
          if (isBeamVsCeiling) continue;
          if (!sameKind || !isBeamPair) {
            if (aabbOverlap(sa, sb, 0.002, 0.002, 0.002)) {
              roofOverlapCount++;
            }
          }
          if (sameKind && (sa.kind === 'roofFascia' || sa.kind === 'ceiling')) {
            const ox = Math.min(sa.maxX, sb.maxX) - Math.max(sa.minX, sb.minX);
            const oy = Math.min(sa.maxY, sb.maxY) - Math.max(sa.minY, sb.minY);
            const oz = Math.min(sa.maxZ, sb.maxZ) - Math.max(sa.minZ, sb.minZ);
            if (ox > 0.005 && oz > 0.005 && (Math.abs(sa.minY - sb.minY) < 0.002 || Math.abs(sa.maxY - sb.maxY) < 0.002)) {
              coplanarRoofPairs++;
            }
            if (oy > 0.005 && oz > 0.005 && (Math.abs(sa.minX - sb.minX) < 0.002 || Math.abs(sa.maxX - sb.maxX) < 0.002)) {
              coplanarRoofPairs++;
            }
            if (ox > 0.005 && oy > 0.005 && (Math.abs(sa.minZ - sb.minZ) < 0.002 || Math.abs(sa.maxZ - sb.maxZ) < 0.002)) {
              coplanarRoofPairs++;
            }
          }
        }
      }

      let coplanarRoofTriPairs = 0;
      for (const tris of [coplanarRoofPlanes.roofFascia, coplanarRoofPlanes.ceiling]) {
        for (let i = 0; i < tris.length; i++) {
          const ti = tris[i];
          for (let j = i + 1; j < tris.length; j++) {
            const tj = tris[j];
            if (ti.ny * tj.ny <= 0 || Math.abs(ti.y - tj.y) >= 0.002) continue;
            const ox = Math.min(ti.box.maxX, tj.box.maxX) - Math.max(ti.box.minX, tj.box.minX);
            const oz = Math.min(ti.box.maxZ, tj.box.maxZ) - Math.max(ti.box.minZ, tj.box.minZ);
            if (ox <= 0.005 || oz <= 0.005) continue;
            let clipped = ti.pts;
            clipped = clipPolyWithHalfPlane(clipped, tj.pts[0], tj.pts[1], tj.pts[2]);
            if (clipped.length < 3) continue;
            clipped = clipPolyWithHalfPlane(clipped, tj.pts[1], tj.pts[2], tj.pts[0]);
            if (clipped.length < 3) continue;
            clipped = clipPolyWithHalfPlane(clipped, tj.pts[2], tj.pts[0], tj.pts[1]);
            if (polyArea2D(clipped) > 1e-4) coplanarRoofTriPairs++;
          }
        }
      }

      const bulkheadSpans = [];
      let bhMinY = Infinity;
      let bhMaxY = -Infinity;
      api.villa.upperWallGroup.traverse((o) => {
        if (!o.isMesh || o.material !== api.materials.wallPlaster) return;
        forEachTri(o, (a, b, c, _n, _area, box) => {
          const cx = (a[0] + b[0] + c[0]) / 3;
          const cz = (a[2] + b[2] + c[2]) / 3;
          if (cx >= 2.65 && cx <= 2.95 && cz >= -3.02 && cz <= -1.3) {
            bulkheadSpans.push({ minY: box.minY, maxY: box.maxY });
            bhMinY = Math.min(bhMinY, box.minY);
            bhMaxY = Math.max(bhMaxY, box.maxY);
          }
        });
      });
      let bulkheadBandsOk = bulkheadSpans.length > 0 && bhMaxY - bhMinY >= 0.25;
      if (bulkheadBandsOk) {
        for (let bIdx = 0; bIdx < 4; bIdx++) {
          const bMin = 3.36 + (bIdx / 4) * (3.62 - 3.36);
          const bMax = 3.36 + ((bIdx + 1) / 4) * (3.62 - 3.36);
          if (!bulkheadSpans.some((s) => s.minY <= bMax + 1e-4 && s.maxY >= bMin - 1e-4)) {
            bulkheadBandsOk = false;
            break;
          }
        }
      }
      const bulkheadFound = bulkheadBandsOk && dayRoofTris.length > 0 && nightRoofTris.length > 0;

      return {
        totalFloorArea: Number(totalFloorArea.toFixed(2)),
        coplanarPairs,
        minOverlapDy: Number.isFinite(minOverlapDy) ? Number(minOverlapDy.toFixed(4)) : null,
        pendantStemCount,
        showerAttachmentCount,
        auditedDoorCount: auditedDoors.length,
        slidingOverlapCount,
        masterPatioOpenMaxX: Number.isFinite(masterPatioOpenMaxX) ? Number(masterPatioOpenMaxX.toFixed(3)) : null,
        livingPatioOpenMaxX: Number.isFinite(livingPatioOpenMaxX) ? Number(livingPatioOpenMaxX.toFixed(3)) : null,
        foyerOverlapCount,
        interiorOverlapCount,
        doorOverlapDetails,
        roofOverlapCount,
        coplanarRoofPairs,
        coplanarRoofTriPairs,
        roofSlabCount: roofSlabs.length,
        dayRoofTrisCount: dayRoofTris.length,
        nightRoofTrisCount: nightRoofTris.length,
        bulkheadFound
      };
    });

    telemetrySummary.coplanarWoodFloorPairs = modelingAudit.coplanarPairs;

    await runMilestoneCheck('T1-F11-01', 'Tier1', 'F11', 'm3', () => {
      assert(modelingAudit.totalFloorArea >= 80, `Vacuous woodFloor area=${modelingAudit.totalFloorArea}m² < 80`);
      assert(modelingAudit.coplanarPairs === 0, `Detected ${modelingAudit.coplanarPairs} coplanar woodFloor z-fighting overlaps`);
      return `0 coplanar woodFloor z-fighting overlaps (${modelingAudit.totalFloorArea}m² checked)`;
    });
    await runMilestoneCheck('T1-F11-02', 'Tier1', 'F11', 'm3', () => {
      assert(modelingAudit.pendantStemCount >= 1, `Kitchen island pendant has 0 vertical rods reaching ceiling`);
      return `kitchen island pendant connected to ceiling (${modelingAudit.pendantStemCount} continuous vertical rod clusters)`;
    });
    await runMilestoneCheck('T1-F11-03', 'Tier1', 'F11', 'm3', () => {
      assert(modelingAudit.showerAttachmentCount >= 1, `Master bath rain shower head has 0 attachment pipes reaching ceiling/wall`);
      return `master bath rain shower attached (${modelingAudit.showerAttachmentCount} continuous drop-pipe)`;
    });
    await runMilestoneCheck('T1-F11-04', 'Tier1', 'F11', 'm3', () => {
      assert(modelingAudit.auditedDoorCount === 10, `Expected 10 audited doors, found ${modelingAudit.auditedDoorCount}`);
      assert(
        modelingAudit.slidingOverlapCount === 0 &&
          modelingAudit.foyerOverlapCount === 0 &&
          modelingAudit.interiorOverlapCount === 0,
        `Door overlaps detected: sliding=${modelingAudit.slidingOverlapCount}, foyer=${modelingAudit.foyerOverlapCount}, interior=${modelingAudit.interiorOverlapCount}, details=${JSON.stringify(modelingAudit.doorOverlapDetails)}, masterOpenMaxX=${modelingAudit.masterPatioOpenMaxX}, livingOpenMaxX=${modelingAudit.livingPatioOpenMaxX}`
      );
      return `0 door/jamb/wall/glass/furniture overlaps across all 10 doors closed+open (masterOpenMaxX=${modelingAudit.masterPatioOpenMaxX}m < 6.08m, livingOpenMaxX=${modelingAudit.livingPatioOpenMaxX}m < -1.16m)`;
    });
    await runMilestoneCheck('T1-F11-05', 'Tier1', 'F11', 'm3', () => {
      assert(
        modelingAudit.dayRoofTrisCount > 0 &&
          modelingAudit.nightRoofTrisCount > 0 &&
          modelingAudit.roofOverlapCount === 0 &&
          modelingAudit.coplanarRoofPairs === 0 &&
          modelingAudit.coplanarRoofTriPairs === 0 &&
          modelingAudit.bulkheadFound,
        `Roof/ceiling overlap or bulkhead defect: dayTris=${modelingAudit.dayRoofTrisCount}, nightTris=${modelingAudit.nightRoofTrisCount}, slabOverlaps=${modelingAudit.roofOverlapCount}, coplanarSlabPairs=${modelingAudit.coplanarRoofPairs}, coplanarTriPairs=${modelingAudit.coplanarRoofTriPairs}, verticalBulkhead=${modelingAudit.bulkheadFound}`
      );
      return `0 roof/soffit/ceiling overlaps across ${modelingAudit.roofSlabCount} roofGroup slabs (0 coplanar roofFascia/ceilingWhite pairs) & vertical bulkhead closed`;
    });
    await runMilestoneCheck('T2-F11-05', 'Tier2', 'F11', 'm3', () => {
      assert(modelingAudit.totalFloorArea >= 80, `Vacuous woodFloor area=${modelingAudit.totalFloorArea}m² < 80`);
      assert(
        modelingAudit.coplanarPairs === 0 && (modelingAudit.minOverlapDy === null || modelingAudit.minOverlapDy >= 0.002),
        `Overlapping woodFloor delta |dy|=${modelingAudit.minOverlapDy}m < 0.002m`
      );
      return `woodFloor vertical clearance |dy| >= 0.002m (minOverlapDy=${modelingAudit.minOverlapDy ?? 'none'})`;
    });

    // ------------------------------------------------------------------------
    // 11. INTERACTIVE TOUR, COLLISIONS, RAYCAST DOOR CLICK, 12 PINS (F11, F14, T4-03, T4-04)
    // ------------------------------------------------------------------------
    await page.click('.rail-btn[data-scroll-to="9"]');
    await waitForGsapSettled(page, { minWaitMs: 400, maxWaitMs: 2600 });
    await page.click('#btn-finale-enter-tour');
    await waitForGsapSettled(page, { minWaitMs: 200, maxWaitMs: 1500 });

    const tourEntry = await page.evaluate(() => ({
      mode: window.__VILLA_PINAR__.appState.mode,
      bodyActive: document.body.classList.contains('tour-mode-active'),
      hudHidden: document.getElementById('interactive-tour-hud')?.getAttribute('aria-hidden'),
      doorsCount: window.__VILLA_PINAR__.villa.interactiveDoors.length
    }));
    await page.click('#btn-back-to-scroll');
    await waitForGsapSettled(page, { minWaitMs: 150, maxWaitMs: 1500 });
    const afterBack = await page.evaluate(() => ({
      mode: window.__VILLA_PINAR__.appState.mode,
      bodyActive: document.body.classList.contains('tour-mode-active')
    }));
    await page.click('#btn-header-enter-tour');
    await waitForGsapSettled(page, { minWaitMs: 150, maxWaitMs: 1500 });
    const afterHeaderEnter = await page.evaluate(() => window.__VILLA_PINAR__.appState.mode);

    await runCheck('T1-F14-02', 'Tier1', 'F14', () => {
      assert(tourEntry.mode === 'walk' && tourEntry.bodyActive && tourEntry.hudHidden === 'false', `Finale entry failed: ${JSON.stringify(tourEntry)}`);
      assert(afterBack.mode === 'scroll' && !afterBack.bodyActive, `Back-to-scroll failed: ${JSON.stringify(afterBack)}`);
      assert(afterHeaderEnter === 'walk', `Header tour toggle failed: ${afterHeaderEnter}`);
      return '#btn-finale-enter-tour, #btn-back-to-scroll & #btn-header-enter-tour toggle tour mode cleanly';
    });

    // Walk WASD+Shift & all 10 doors
    const posBeforeWalk = await page.evaluate(() => window.__VILLA_PINAR__.appState.walk.position.toArray());
    await page.keyboard.down('ShiftLeft');
    await page.keyboard.down('KeyW');
    await page.waitForTimeout(420);
    await page.keyboard.up('KeyW');
    await page.keyboard.up('ShiftLeft');
    const posAfterWalk = await page.evaluate(() => window.__VILLA_PINAR__.appState.walk.position.toArray());
    const walkedDist = Math.hypot(posAfterWalk[0] - posBeforeWalk[0], posAfterWalk[2] - posBeforeWalk[2]);
    const all10DoorsOk = await page.evaluate(() => {
      const doors = window.__VILLA_PINAR__.villa.interactiveDoors;
      for (const d of doors) {
        const prev = d.isOpen;
        d.toggle();
        if (d.isOpen === prev) return false;
        d.toggle();
      }
      return doors.length === 10;
    });

    await runCheck('T1-F14-03', 'Tier1', 'F14', () => {
      assert(walkedDist > 0.2, `WASD+Shift did not move player (${walkedDist})`);
      assert(tourEntry.doorsCount === 10 && all10DoorsOk, 'Not all 10 interactive doors toggled cleanly');
      return `WASD+Shift walked ${walkedDist.toFixed(2)}m & all 10 interactive doors toggled`;
    });

    await runCheck('T2-F11-01', 'Tier2', 'F11', async () => {
      const clampRes = await page.evaluate(async () => {
        const api = window.__VILLA_PINAR__;
        api.appState.walk.position.set(-99, 1.68, -99);
        api.appState.walk.keys.forward = true;
        await new Promise((r) => setTimeout(r, 80));
        api.appState.walk.keys.forward = false;
        const minClamp = api.appState.walk.position.toArray();

        api.appState.walk.position.set(99, 1.68, 99);
        api.appState.walk.keys.forward = true;
        await new Promise((r) => setTimeout(r, 80));
        api.appState.walk.keys.forward = false;
        const maxClamp = api.appState.walk.position.toArray();
        return { minClamp, maxClamp };
      });
      assert(clampRes.minClamp[0] >= -16.01 && clampRes.minClamp[2] >= -16.01, `Min clamp failed: ${clampRes.minClamp}`);
      assert(clampRes.maxClamp[0] <= 16.01 && clampRes.maxClamp[2] <= 14.01, `Max clamp failed: ${clampRes.maxClamp}`);
      return `walk estate clamp [-16,16]x[-16,14] verified`;
    });

    let wallCollisionRes = null;
    await runCheck('T2-F11-02', 'Tier2', 'F11', async () => {
      // Living Room West wall collider: x in [-7.74, -7.46], z in [-4.25, 0.60]
      await page.evaluate(async () => {
        const api = window.__VILLA_PINAR__;
        api.appState.walk.position.set(-6.85, 1.68, -0.5);
        api.camera.position.set(-6.85, 1.68, -0.5);
        api.appState.walk.yaw = Math.PI / 2;
        api.appState.walk.pitch = 0;
        await new Promise((r) => requestAnimationFrame(r));
        await new Promise((r) => requestAnimationFrame(r));
      });
      await page.keyboard.down('ShiftLeft');
      await page.keyboard.down('KeyW');
      await page.waitForTimeout(450);
      await page.keyboard.up('KeyW');
      await page.keyboard.up('ShiftLeft');
      wallCollisionRes = await page.evaluate(() => window.__VILLA_PINAR__.appState.walk.position.toArray());
      assert(wallCollisionRes[0] < -6.85, `Player failed to walk West toward wall: x=${wallCollisionRes[0]}`);
      assert(
        wallCollisionRes[0] >= -7.141 && wallCollisionRes[0] <= -7.10,
        `Wall collision stop invalid (expected [-7.141, -7.10]): x=${wallCollisionRes[0]}`
      );
      return `walk stopped at Living Room West wall playerRadius=0.32m (x=${wallCollisionRes[0].toFixed(3)})`;
    });

    await runCheck('T2-F11-03', 'Tier2', 'F11', async () => {
      await page.mouse.move(720, 450);
      await page.mouse.down();
      await page.mouse.move(720, 450 + 3000, { steps: 5 });
      await page.mouse.up();
      const pitchClamp = await page.evaluate(() => window.__VILLA_PINAR__.appState.walk.pitch);
      assert(Math.abs(pitchClamp) <= Math.PI * 0.38 + 0.001, `Pitch exceeded ±0.38*PI: ${pitchClamp}`);
      return `pitch clamp verified (${pitchClamp.toFixed(3)} rad <= ±0.38*PI)`;
    });

    await runCheck('T2-F11-04', 'Tier2', 'F11', async () => {
      const doorColRes = await page.evaluate(async () => {
        const api = window.__VILLA_PINAR__;
        const d = api.villa.interactiveDoors.find((x) => x.id === 'door-foyer-main');
        const wasOpen = d.isOpen;
        d.toggle(false);
        const closedDisabled = d.collider.disabled;
        // Walk from foyer (z=4.4) South toward closed door-foyer-main (z=5.2)
        api.appState.walk.position.set(-2.25, 1.68, 4.4);
        api.appState.walk.yaw = Math.PI;
        api.appState.walk.keys.forward = true;
        await new Promise((r) => setTimeout(r, 320));
        api.appState.walk.keys.forward = false;
        const zBlocked = api.appState.walk.position.z;

        d.toggle(true);
        const openDisabled = d.collider.disabled;
        api.appState.walk.position.set(-2.25, 1.68, 4.4);
        api.appState.walk.yaw = Math.PI;
        api.appState.walk.keys.forward = true;
        await new Promise((r) => setTimeout(r, 420));
        api.appState.walk.keys.forward = false;
        const zOpen = api.appState.walk.position.z;
        d.toggle(wasOpen);
        return { closedDisabled, openDisabled, zBlocked, zOpen };
      });
      assert(doorColRes.closedDisabled === false && doorColRes.openDisabled === true, `Collider disabled states invalid: ${JSON.stringify(doorColRes)}`);
      assert(doorColRes.zBlocked <= 4.92, `Closed door failed to block walk: z=${doorColRes.zBlocked}`);
      assert(doorColRes.zOpen > 5.2, `Open door failed to allow walk-through: z=${doorColRes.zOpen}`);
      return `closed door blocked walk (z=${doorColRes.zBlocked.toFixed(2)}) vs open allowed walk-through (z=${doorColRes.zOpen.toFixed(2)})`;
    });

    await runCheck('T2-F14-02', 'Tier2', 'F14', async () => {
      const doorInfo = await page.evaluate(() => {
        const d = window.__VILLA_PINAR__.villa.interactiveDoors.find((x) => x.id === 'door-office');
        return { x: d.x, z: d.z, isOpen: d.isOpen };
      });
      await page.evaluate(({ x, z }) => {
        window.__VILLA_PINAR__.appState.walk.position.set(x - 2.25, 1.68, z);
      }, doorInfo);
      await page.waitForTimeout(150);
      const promptNearHidden = await page.evaluate(() =>
        document.getElementById('door-interaction-prompt')?.classList.contains('hidden')
      );
      assert(promptNearHidden === false, 'Door prompt should be visible at 2.25m (< 2.3m)');

      await page.keyboard.press('KeyE');
      await page.waitForTimeout(150);
      const openAfterE = await page.evaluate(
        () => window.__VILLA_PINAR__.villa.interactiveDoors.find((x) => x.id === 'door-office').isOpen
      );
      assert(openAfterE !== doorInfo.isOpen, 'KeyE did not toggle door-office');

      await page.click('#door-interaction-prompt');
      await page.waitForTimeout(150);
      const openAfterClick = await page.evaluate(
        () => window.__VILLA_PINAR__.villa.interactiveDoors.find((x) => x.id === 'door-office').isOpen
      );
      assert(openAfterClick === doorInfo.isOpen, 'Clicking #door-interaction-prompt did not toggle door-office back');

      const minDistFar = await page.evaluate(({ x, z }) => {
        const api = window.__VILLA_PINAR__;
        const fx = x - 2.35;
        api.appState.walk.position.set(fx, 1.68, z);
        return Math.min(...api.villa.interactiveDoors.map((d) => Math.hypot(fx - d.x, z - d.z)));
      }, doorInfo);
      await page.waitForTimeout(150);
      const promptFarHidden = await page.evaluate(() =>
        document.getElementById('door-interaction-prompt')?.classList.contains('hidden')
      );
      assert(minDistFar >= 2.34 && promptFarHidden === true, `Door prompt should hide at 2.35m (minDist=${minDistFar.toFixed(2)}, hidden=${promptFarHidden})`);
      return `door prompt shown at 2.25m, hidden at 2.35m, KeyE & prompt click toggled`;
    });

    await runCheck('T2-F14-03', 'Tier2', 'F14', async () => {
      // Ensure door-foyer-main is closed & settled
      await page.evaluate(async () => {
        const d = window.__VILLA_PINAR__.villa.interactiveDoors.find((x) => x.id === 'door-foyer-main');
        d.toggle(false);
        await new Promise((r) => setTimeout(r, 650));
      });

      // 1. Far (> 8.5m): (1.5, 1.68, 13.8) aiming at (-2.25, 1.2, 5.2)
      const farProbe = await page.evaluate(async () => {
        const api = window.__VILLA_PINAR__;
        api.appState.walk.position.set(1.5, 1.68, 13.8);
        api.camera.position.set(1.5, 1.68, 13.8);
        api.appState.walk.yaw = Math.atan2(3.75, 8.6);
        api.appState.walk.pitch = Math.asin(-0.48 / Math.hypot(3.75, 0.48, 8.6));
        for (let i = 0; i < 4; i++) await new Promise((r) => requestAnimationFrame(r));
        const d = api.villa.interactiveDoors.find((x) => x.id === 'door-foyer-main');
        return { isOpen: d.isOpen };
      });
      assert(farProbe.isOpen === false, 'door-foyer-main should start closed');
      await page.mouse.click(720, 450);
      await page.waitForTimeout(150);
      const openAfterFar = await page.evaluate(
        () => window.__VILLA_PINAR__.villa.interactiveDoors.find((x) => x.id === 'door-foyer-main').isOpen
      );
      assert(openAfterFar === false, 'Canvas raycast click > 8.5m should NOT toggle door-foyer-main');

      // 2. Near (< 8.5m): (-2.25, 1.68, 9.2) -> ~4.0m away, > 2.3m so prompt stays hidden
      await page.evaluate(async () => {
        const api = window.__VILLA_PINAR__;
        api.appState.walk.position.set(-2.25, 1.68, 9.2);
        api.camera.position.set(-2.25, 1.68, 9.2);
        api.appState.walk.yaw = 0;
        api.appState.walk.pitch = 0;
        for (let i = 0; i < 4; i++) await new Promise((r) => requestAnimationFrame(r));
      });
      await page.mouse.click(720, 450);
      await page.waitForTimeout(180);
      const openAfterNear = await page.evaluate(
        () => window.__VILLA_PINAR__.villa.interactiveDoors.find((x) => x.id === 'door-foyer-main').isOpen
      );
      assert(openAfterNear === true, 'Canvas raycast click < 8.5m at (720, 450) did NOT toggle door-foyer-main');

      await page.evaluate(async () => {
        const d = window.__VILLA_PINAR__.villa.interactiveDoors.find((x) => x.id === 'door-foyer-main');
        d.toggle(false);
        await new Promise((r) => setTimeout(r, 650));
      });
      return 'canvas raycast door click at (720,450): >8.5m ignored, <8.5m toggled door-foyer-main';
    });

    // 12 rooms via #minimap-canvas + dollhouse 3 levels + autotour
    const roomCenters = [
      { id: 'terrace', wx: 0.5, wz: -6.5, expected: 'Terraza & Piscina' },
      { id: 'living', wx: -4.2, wz: -1.6, expected: 'Salón & Comedor' },
      { id: 'kitchen', wx: 1.0, wz: -1.4, expected: 'Cocina con Isla' },
      { id: 'office', wx: -5.5, wz: 1.6, expected: 'Despacho / Estudio' },
      { id: 'foyer', wx: -2.1, wz: 3.5, expected: 'Recibidor' },
      { id: 'garage', wx: -5.25, wz: 5.75, expected: 'Garaje Minimalista' },
      { id: 'master-bedroom', wx: 4.5, wz: -1.4, expected: 'Dormitorio Principal' },
      { id: 'wic', wx: 4.6, wz: 1.15, expected: 'Vestidor' },
      { id: 'master-bath', wx: 7.4, wz: -0.7, expected: 'Baño Suite Principal' },
      { id: 'bedroom-2', wx: 0.2, wz: 3.5, expected: 'Dormitorio 2' },
      { id: 'bathrooms-2-3', wx: 3.2, wz: 3.5, expected: 'Baños 2 y 3' },
      { id: 'bedroom-3', wx: 6.6, wz: 3.5, expected: 'Dormitorio 3' }
    ];

    const mapBox = await page.locator('#minimap-canvas').boundingBox();
    assert(mapBox && mapBox.width > 0, 'Minimap canvas bounding box missing');
    const MAP_BOUNDS = { minX: -8.6, maxX: 9.4, minZ: -10.4, maxZ: 9.6 };
    const minimapBadges = [];
    for (const rm of roomCenters) {
      const u = (rm.wx - MAP_BOUNDS.minX) / (MAP_BOUNDS.maxX - MAP_BOUNDS.minX);
      const v = (rm.wz - MAP_BOUNDS.minZ) / (MAP_BOUNDS.maxZ - MAP_BOUNDS.minZ);
      await page.mouse.click(mapBox.x + u * mapBox.width, mapBox.y + v * mapBox.height);
      await page.waitForTimeout(80);
      minimapBadges.push({ id: rm.id, expected: rm.expected, actual: await page.textContent('#hud-current-room-name') });
    }

    await runCheck('T4-03', 'Tier4', 'F11+F14', () => {
      assert(wallCollisionRes && wallCollisionRes[0] >= -7.141 && wallCollisionRes[0] <= -7.10, 'Wall collision stop missing');
      assert(minimapBadges.every((b) => b.actual?.includes(b.expected)), `Minimap visit mismatch: ${JSON.stringify(minimapBadges)}`);
      return 'First-person walkthrough across all 12 rooms, 10 doors & wall collision verified';
    });

    const rectsOverlap = (a, b) =>
      Boolean(
        a &&
          b &&
          a.x < b.x + b.width - 0.5 &&
          a.x + a.width > b.x + 0.5 &&
          a.y < b.y + b.height - 0.5 &&
          a.y + a.height > b.y + 0.5
      );
    const assertDollhouseHudClean = async (label) => {
      const boxes = await page.evaluate(() => {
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
      for (const [k, b] of Object.entries(boxes)) {
        assert(b && b.width > 0 && b.height > 0, `${label}: HUD element ${k} missing/hidden: ${JSON.stringify(b)}`);
      }
      assert(!rectsOverlap(boxes.topBar, boxes.dhCtrl), `${label}: .tour-top-bar overlaps #dollhouse-level-controls (${JSON.stringify(boxes)})`);
      assert(!rectsOverlap(boxes.backBtn, boxes.dhCtrl), `${label}: #btn-back-to-scroll overlaps #dollhouse-level-controls (${JSON.stringify(boxes)})`);
      assert(!rectsOverlap(boxes.topBar, boxes.leftPanel), `${label}: .tour-top-bar overlaps .tour-left-panel (${JSON.stringify(boxes)})`);
      assert(!rectsOverlap(boxes.dhCtrl, boxes.leftPanel), `${label}: #dollhouse-level-controls overlaps .tour-left-panel (${JSON.stringify(boxes)})`);
      assert(!rectsOverlap(boxes.dhCtrl, boxes.dock), `${label}: #dollhouse-level-controls overlaps #environment-floating-dock (${JSON.stringify(boxes)})`);
      return boxes;
    };

    await page.click('[data-tour-submode="dollhouse"]');
    await waitForGsapSettled(page, { minWaitMs: 400, maxWaitMs: 2000 });
    const pinsCount = await page.locator('.dollhouse-room-pin').count();
    const levelChecks = [];
    for (const lvl of ['roof', 'no-roof', 'cutaway']) {
      await page.click(`[data-dollhouse-level="${lvl}"]`);
      await page.waitForTimeout(250);
      const vis = await page.evaluate(() => ({
        lvl: window.__VILLA_PINAR__.appState.dollhouseLevel,
        roof: window.__VILLA_PINAR__.villa.roofGroup.visible,
        upper: window.__VILLA_PINAR__.villa.upperWallGroup.visible
      }));
      levelChecks.push({ expected: lvl, ...vis });
    }
    await assertDollhouseHudClean('1440x900');
    await verifyScreenshot(page, 'tour-dollhouse-cutaway.jpg', 88);
    // Verify clicking #btn-back-to-scroll directly in dollhouse mode exits cleanly to scroll
    await page.click('#btn-back-to-scroll');
    await waitForGsapSettled(page, { minWaitMs: 120, maxWaitMs: 1200 });
    const dhDirectExitMode = await page.evaluate(() => window.__VILLA_PINAR__.appState.mode);
    await page.click('#btn-header-enter-tour');
    await waitForGsapSettled(page, { minWaitMs: 120, maxWaitMs: 1200 });

    // T3-09: Autotour + live palette switch
    await page.click('[data-tour-submode="autotour"]');
    await page.waitForTimeout(450);
    await page.click('[data-material-palette="warmLuxury"]');
    await page.waitForTimeout(450);
    const autoTourRes = await page.evaluate(() => ({
      mode: window.__VILLA_PINAR__.appState.mode,
      pal: window.__VILLA_PINAR__.appState.materialPalette,
      prog: window.__VILLA_PINAR__.appState.autoTour.progress
    }));
    await page.click('[data-material-palette="moderno"]');

    await runCheck('T1-F14-04', 'Tier1', 'F14', () => {
      assert(pinsCount === 12, `Expected 12 .dollhouse-room-pin buttons, found ${pinsCount}`);
      assert(minimapBadges.every((b) => b.actual?.includes(b.expected)), 'Minimap 12 rooms check failed');
      for (const lc of levelChecks) {
        assert(lc.lvl === lc.expected, `Dollhouse level mismatch: ${JSON.stringify(lc)}`);
        if (lc.expected === 'roof') assert(lc.roof && lc.upper, 'roof visibility wrong');
        if (lc.expected === 'no-roof') assert(!lc.roof && lc.upper, 'no-roof visibility wrong');
        if (lc.expected === 'cutaway') assert(!lc.roof && !lc.upper, 'cutaway visibility wrong');
      }
      assert(dhDirectExitMode === 'scroll', `Direct exit from dollhouse failed: ${dhDirectExitMode}`);
      assert(autoTourRes.prog > 0, `Autotour did not advance (${autoTourRes.prog})`);
      return '12 rooms minimap, 3 dollhouse levels, 12 pins, HUD non-overlap, direct scroll exit & autotour verified';
    });

    await runCheck('T3-09', 'Tier3', 'F7+F9+F12+F14', () => {
      assert(autoTourRes.mode === 'autotour' && autoTourRes.pal === 'warmLuxury' && autoTourRes.prog > 0, `T3-09 failed: ${JSON.stringify(autoTourRes)}`);
      return `autotour + warmLuxury mid-tour verified (progress=${autoTourRes.prog.toFixed(3)})`;
    });

    // T4-04: Click ALL 12 .dollhouse-room-pin buttons sequentially, ending on master-bath
    await runCheck('T4-04', 'Tier4', 'F11+F14', async () => {
      const orderedRooms = [
        ...roomCenters.filter((r) => r.id !== 'master-bath'),
        roomCenters.find((r) => r.id === 'master-bath')
      ];
      for (const rm of orderedRooms) {
        await page.click('[data-tour-submode="dollhouse"]');
        await waitForGsapSettled(page, { minWaitMs: 350, maxWaitMs: 1800 });
        await page.click('[data-dollhouse-level="cutaway"]');
        await page.evaluate(async () => {
          await new Promise((r) => requestAnimationFrame(r));
          await new Promise((r) => requestAnimationFrame(r));
        });
        await page.click(`.dollhouse-room-pin[data-room-id="${rm.id}"]`);
        await waitForGsapSettled(page, { minWaitMs: 120, maxWaitMs: 1200 });
        const dropState = await page.evaluate(() => ({
          mode: window.__VILLA_PINAR__.appState.mode,
          badge: document.getElementById('hud-current-room-name')?.textContent || ''
        }));
        assert(
          dropState.mode === 'walk' && dropState.badge.includes(rm.expected),
          `Pin drop for ${rm.id} failed: ${JSON.stringify(dropState)}`
        );
      }
      await page.click('#btn-back-to-scroll');
      await waitForGsapSettled(page, { minWaitMs: 150, maxWaitMs: 1500 });
      const backMode = await page.evaluate(() => window.__VILLA_PINAR__.appState.mode);
      assert(backMode === 'scroll', `Expected scroll mode after #btn-back-to-scroll, got ${backMode}`);
      return 'clicked all 12 .dollhouse-room-pin buttons sequentially (ending master-bath) & restored scroll';
    });

    // ------------------------------------------------------------------------
    // 12. WEBXR RIG, TRAVERSAL BVA & SESSION LIFECYCLE (F13, T3-10, T4-05)
    // ------------------------------------------------------------------------
    const xrAudit = await page.evaluate(() => {
      const api = window.__VILLA_PINAR__;
      const btn = document.querySelector('#vr-button-slot > .vr-dock-btn');
      const btnRect = btn?.getBoundingClientRect();

      const saved = {
        rigPos: api.cameraRig.position.clone(),
        rigRotY: api.cameraRig.rotation.y,
        camPos: api.camera.position.clone(),
        camQuat: api.camera.quaternion.clone(),
        walkPos: api.appState.walk.position.clone(),
        snapReady: api.appState.vr.snapTurnReady
      };

      const resetRig = () => {
        api.cameraRig.position.set(-2.35, 0, -4.6);
        api.cameraRig.rotation.set(0, Math.PI, 0);
        api.camera.position.set(0, 1.68, 0);
        api.camera.quaternion.identity();
        api.appState.vr.snapTurnReady = true;
        api.cameraRig.updateMatrixWorld(true);
      };

      resetRig();
      let start = api.cameraRig.position.clone();
      api.handleVRTraversal(0.25, {
        inputSources: [{ handedness: 'left', gamepad: { axes: [0, 0, 0.14, -0.14], buttons: [{ pressed: false }] } }]
      });
      const deadzoneDist = start.distanceTo(api.cameraRig.position);

      resetRig();
      start = api.cameraRig.position.clone();
      api.handleVRTraversal(0.25, {
        inputSources: [{ handedness: 'left', gamepad: { axes: [0, 0, 0, -0.16], buttons: [{ pressed: false }] } }]
      });
      const aboveDeadzoneDist = start.distanceTo(api.cameraRig.position);

      resetRig();
      start = api.cameraRig.position.clone();
      api.handleVRTraversal(0.25, {
        inputSources: [{ handedness: 'left', gamepad: { axes: [0, 0, 0, -0.9], buttons: [{ pressed: false }] } }]
      });
      const walkDist = start.distanceTo(api.cameraRig.position);

      resetRig();
      start = api.cameraRig.position.clone();
      api.handleVRTraversal(0.25, {
        inputSources: [{ handedness: 'left', gamepad: { axes: [0, 0, 0, -0.9], buttons: [{ pressed: true }] } }]
      });
      const sprintDist = start.distanceTo(api.cameraRig.position);

      resetRig();
      const mkDual = (rx) => ({
        inputSources: [
          { handedness: 'left', gamepad: { axes: [0, 0, 0, 0], buttons: [{ pressed: false }] } },
          { handedness: 'right', gamepad: { axes: [0, 0, rx, 0], buttons: [{ pressed: false }] } }
        ]
      });
      api.handleVRTraversal(0.1, mkDual(0.64));
      const turnBelow = Math.abs(api.cameraRig.rotation.y - Math.PI);
      api.handleVRTraversal(0.1, mkDual(0.66));
      const turnAt = Math.abs(api.cameraRig.rotation.y - Math.PI);
      api.handleVRTraversal(0.1, mkDual(0.85));
      const turnHeld = Math.abs(api.cameraRig.rotation.y - Math.PI);
      api.handleVRTraversal(0.1, mkDual(0.0));
      api.handleVRTraversal(0.1, mkDual(-0.85));
      const turnRearmed = Math.abs(api.cameraRig.rotation.y - Math.PI);

      // Bilateral estate clamp: (-50, 0, -50) AND (+50, 0, +50)
      api.camera.position.set(0, 1.68, 0);
      api.cameraRig.position.set(-50, 0, -50);
      api.cameraRig.updateMatrixWorld(true);
      api.handleVRTraversal(0.1, {
        inputSources: [
          { handedness: 'left', gamepad: { axes: [0, 0, 0.35, -0.9], buttons: [{ pressed: false }] } },
          { handedness: 'right', gamepad: { axes: [0, 0, 0, 0], buttons: [{ pressed: false }] } }
        ]
      });
      const clampedMin = { x: api.cameraRig.position.x, z: api.cameraRig.position.z };

      api.cameraRig.position.set(50, 0, 50);
      api.cameraRig.updateMatrixWorld(true);
      api.handleVRTraversal(0.1, {
        inputSources: [
          { handedness: 'left', gamepad: { axes: [0, 0, 0.35, -0.9], buttons: [{ pressed: false }] } },
          { handedness: 'right', gamepad: { axes: [0, 0, 0, 0], buttons: [{ pressed: false }] } }
        ]
      });
      const clampedMax = { x: api.cameraRig.position.x, z: api.cameraRig.position.z };

      api.cameraRig.position.copy(saved.rigPos);
      api.cameraRig.rotation.set(0, saved.rigRotY, 0);
      api.camera.position.copy(saved.camPos);
      api.camera.quaternion.copy(saved.camQuat);
      api.appState.walk.position.copy(saved.walkPos);
      api.appState.vr.snapTurnReady = saved.snapReady;
      api.cameraRig.updateMatrixWorld(true);

      return {
        xrEnabled: api.renderer.xr.enabled,
        hasSetRefSpace: typeof api.renderer.xr.setReferenceSpaceType === 'function',
        hasGetSession: typeof api.renderer.xr.getSession === 'function',
        rigHierarchy: api.camera.parent === api.cameraRig && api.cameraRig.parent === api.scene,
        vrBtnVisible: Boolean(btnRect && btnRect.width > 0 && btnRect.height > 0),
        deadzoneDist,
        aboveDeadzoneDist,
        walkDist,
        sprintDist,
        turnBelow,
        turnAt,
        turnHeld,
        turnRearmed,
        clampedMin,
        clampedMax
      };
    });

    await runCheck('T1-F13-03', 'Tier1', 'F13', () => {
      assert(xrAudit.xrEnabled && xrAudit.hasSetRefSpace && xrAudit.hasGetSession, `WebXR API invalid: ${JSON.stringify(xrAudit)}`);
      return 'renderer.xr.enabled=true, setReferenceSpaceType & getSession present';
    });
    await runCheck('T1-F13-04', 'Tier1', 'F13', () => {
      assert(xrAudit.rigHierarchy && xrAudit.vrBtnVisible, `Rig hierarchy or VR button invalid: ${JSON.stringify(xrAudit)}`);
      return 'camera -> cameraRig -> scene hierarchy & #vr-button-slot > .vr-dock-btn visible';
    });
    await runCheck('T1-F13-05', 'Tier1', 'F13', () => {
      assert(xrAudit.sprintDist > xrAudit.walkDist * 1.4, `Sprint (${xrAudit.sprintDist}) not > 1.4x walk (${xrAudit.walkDist})`);
      return `handleVRTraversal walk=${xrAudit.walkDist.toFixed(2)}m vs sprint=${xrAudit.sprintDist.toFixed(2)}m`;
    });
    await runCheck('T2-F13-01', 'Tier2', 'F13', () => {
      assert(xrAudit.deadzoneDist === 0 && xrAudit.aboveDeadzoneDist > 0, `Deadzone failed: ${xrAudit.deadzoneDist} / ${xrAudit.aboveDeadzoneDist}`);
      return `VR deadzone: 0.14->0, -0.16->${xrAudit.aboveDeadzoneDist.toFixed(3)}m`;
    });
    await runCheck('T2-F13-02', 'Tier2', 'F13', () => {
      assert(xrAudit.turnBelow < 0.001 && Math.abs(xrAudit.turnAt - Math.PI / 6) < 0.01, `Snap turn failed: ${xrAudit.turnBelow}/${xrAudit.turnAt}`);
      return `VR snap-turn: 0.64->0, 0.66->${xrAudit.turnAt.toFixed(3)} rad`;
    });
    await runCheck('T2-F13-03', 'Tier2', 'F13', () => {
      assert(Math.abs(xrAudit.turnHeld - xrAudit.turnAt) < 0.001 && xrAudit.turnRearmed < 0.01, `Snap turn latch/rearm failed: ${xrAudit.turnHeld}/${xrAudit.turnRearmed}`);
      return 'VR snap-turn latch (0.85 held) & re-arm (0.0 -> -0.85) verified';
    });
    await runCheck('T2-F13-04', 'Tier2', 'F13', () => {
      assert(
        xrAudit.clampedMin.x >= -16.01 &&
          xrAudit.clampedMin.x <= -15.99 &&
          xrAudit.clampedMin.z >= -16.01 &&
          xrAudit.clampedMin.z <= -15.99,
        `VR min clamp (-50,-50) failed: ${JSON.stringify(xrAudit.clampedMin)}`
      );
      assert(
        xrAudit.clampedMax.x >= 15.99 &&
          xrAudit.clampedMax.x <= 16.01 &&
          xrAudit.clampedMax.z >= 13.99 &&
          xrAudit.clampedMax.z <= 14.01,
        `VR max clamp (+50,+50) failed: ${JSON.stringify(xrAudit.clampedMax)}`
      );
      return `bilateral VR clamp (-50->${xrAudit.clampedMin.x.toFixed(2)},${xrAudit.clampedMin.z.toFixed(2)}; +50->${xrAudit.clampedMax.x.toFixed(2)},${xrAudit.clampedMax.z.toFixed(2)})`;
    });

    // WebXR sessionstart -> squeezestart + selectstart door toggle -> sessionend
    await page.click('.rail-btn[data-scroll-to="3"]');
    await waitForGsapSettled(page, { minWaitMs: 400, maxWaitMs: 2200 });
    const sessionRes = await page.evaluate(() => {
      const api = window.__VILLA_PINAR__;
      const preMode = api.appState.mode;
      const preLight = api.appState.lightingPreset;
      const prePal = api.appState.materialPalette;
      const door = api.villa.interactiveDoors.find((d) => d.id === 'door-foyer-main');
      door.toggle(false);
      const doorBefore = door.isOpen;

      api.renderer.xr.dispatchEvent({ type: 'sessionstart' });
      const vrActiveDuring = api.appState.vr.active && document.body.classList.contains('vr-mode-active');
      const ctrlGroup = api.cameraRig.getObjectByName('VRControllersGroup');
      const ctrlVisibleDuring = Boolean(ctrlGroup?.visible);

      const c0 = api.renderer.xr.getController(0);
      const c1 = api.renderer.xr.getController(1);
      c0.dispatchEvent({ type: 'squeezestart' });
      c1.dispatchEvent({ type: 'squeezestart' });

      // Position cameraRig facing door-foyer-main (z=5.2) along -Z within 6.5m & trigger selectstart
      api.cameraRig.position.set(-2.25, 0, 8.2);
      api.cameraRig.rotation.set(0, 0, 0);
      c1.position.set(0, 1.2, 0);
      c1.rotation.set(0, 0, 0);
      c1.updateMatrix();
      api.cameraRig.updateMatrixWorld(true);
      c1.dispatchEvent({ type: 'selectstart' });
      const doorAfterSelect = door.isOpen;

      c1.position.set(0, 0, 0);
      door.toggle(doorBefore);
      api.cameraRig.updateMatrixWorld(true);

      const lightAfterGrip = api.appState.lightingPreset;
      const palAfterGrip = api.appState.materialPalette;

      api.renderer.xr.dispatchEvent({ type: 'sessionend' });
      const vrActiveAfter = api.appState.vr.active || document.body.classList.contains('vr-mode-active');
      const ctrlVisibleAfter = Boolean(ctrlGroup?.visible);

      api.setLightingPreset(preLight, false);
      api.setMaterialStyle(prePal, false);

      return {
        preMode,
        postMode: api.appState.mode,
        vrActiveDuring,
        ctrlVisibleDuring,
        lightChanged: lightAfterGrip !== preLight,
        palChanged: palAfterGrip !== prePal,
        doorToggledBySelect: doorAfterSelect !== doorBefore,
        vrActiveAfter,
        ctrlVisibleAfter
      };
    });

    await runCheck('T3-10', 'Tier3', 'F12+F13+F14', () => {
      assert(sessionRes.vrActiveDuring && sessionRes.ctrlVisibleDuring, `VR sessionstart failed: ${JSON.stringify(sessionRes)}`);
      assert(sessionRes.lightChanged && sessionRes.palChanged, `VR squeezestart grips failed: ${JSON.stringify(sessionRes)}`);
      assert(!sessionRes.vrActiveAfter && !sessionRes.ctrlVisibleAfter && sessionRes.postMode === sessionRes.preMode, 'VR sessionend restore failed');
      return 'WebXR sessionstart -> squeezestart lighting/palette -> sessionend restore verified';
    });

    // ------------------------------------------------------------------------
    // 13. RESPONSIVE BREAKPOINTS, JOYSTICK, PAIRWISE MATRIX & REDUCED MOTION
    // ------------------------------------------------------------------------
    await page.setViewportSize({ width: 901, height: 800 });
    await page.waitForTimeout(200);
    const bp901 = await page.evaluate(() => ({
      isMobile: window.__VILLA_PINAR__.appState.isMobile,
      gtao: window.__VILLA_PINAR__.gtaoPass.enabled
    }));
    await page.setViewportSize({ width: 900, height: 800 });
    await page.waitForTimeout(200);
    const bp900 = await page.evaluate(() => ({
      isMobile: window.__VILLA_PINAR__.appState.isMobile,
      gtao: window.__VILLA_PINAR__.gtaoPass.enabled
    }));

    await runCheck('T2-F8-05', 'Tier2', 'F8', () => {
      assert(bp901.gtao === true && bp900.gtao === false, `GTAO 901/900 mismatch: 901=${bp901.gtao}, 900=${bp900.gtao}`);
      return 'gtaoPass.enabled true at 901px vs false at 900px';
    });

    await page.setViewportSize({ width: 1024, height: 768 });
    await page.waitForTimeout(200);
    const overflow1024 = await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth);

    await page.setViewportSize({ width: 768, height: 1024 });
    await page.evaluate(() => {
      const sections = document.querySelectorAll('.scroll-chapter');
      const sec = sections[3];
      if (!sec) return;
      const maxScroll = Math.max(1, document.documentElement.scrollHeight - window.innerHeight);
      const y = Math.min(maxScroll, Math.max(0, sec.offsetTop + sec.offsetHeight * 0.5 - window.innerHeight * 0.5));
      window.scrollTo({ top: y, behavior: 'instant' });
    });
    await waitForGsapSettled(page, { minWaitMs: 300, maxWaitMs: 1600 });
    const overflow768 = await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth);
    await verifyScreenshot(page, 'responsive-tablet-768x1024.jpg', 88);

    await page.setViewportSize({ width: 390, height: 844 });
    await page.evaluate(() => {
      const sections = document.querySelectorAll('.scroll-chapter');
      const sec = sections[3];
      if (!sec) return;
      const maxScroll = Math.max(1, document.documentElement.scrollHeight - window.innerHeight);
      const y = Math.min(maxScroll, Math.max(0, sec.offsetTop + sec.offsetHeight * 0.5 - window.innerHeight * 0.5));
      window.scrollTo({ top: y, behavior: 'instant' });
    });
    await waitForGsapSettled(page, { minWaitMs: 300, maxWaitMs: 1600 });
    const overflow390 = await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth);
    await verifyScreenshot(page, 'responsive-mobile-390x844.jpg', 88);

    await page.click('#btn-header-enter-tour');
    await waitForGsapSettled(page, { minWaitMs: 150, maxWaitMs: 1200 });
    const joyBox = await page.locator('#mobile-joystick-zone').boundingBox();
    assert(joyBox && joyBox.width > 0, '#mobile-joystick-zone not visible on mobile 390x844');
    const cx = joyBox.x + joyBox.width * 0.5;
    const cy = joyBox.y + joyBox.height * 0.5;
    await page.mouse.move(cx, cy);
    await page.mouse.down();
    await page.mouse.move(cx + 120, cy - 120, { steps: 4 });
    const joyDuring = await page.evaluate(() => ({
      active: window.__VILLA_PINAR__.appState.walk.joystick.active,
      x: window.__VILLA_PINAR__.appState.walk.joystick.x,
      y: window.__VILLA_PINAR__.appState.walk.joystick.y
    }));
    await page.mouse.up();
    const joyAfter = await page.evaluate(() => ({
      active: window.__VILLA_PINAR__.appState.walk.joystick.active,
      x: window.__VILLA_PINAR__.appState.walk.joystick.x,
      y: window.__VILLA_PINAR__.appState.walk.joystick.y
    }));
    // Check Dollhouse HUD non-overlap across 390x844, 768x1024, and 1024x768
    await page.click('[data-tour-submode="dollhouse"]');
    await page.waitForTimeout(250);
    await assertDollhouseHudClean('390x844');
    await page.setViewportSize({ width: 768, height: 1024 });
    await page.waitForTimeout(200);
    await assertDollhouseHudClean('768x1024');
    await page.setViewportSize({ width: 1024, height: 768 });
    await page.waitForTimeout(200);
    await assertDollhouseHudClean('1024x768');
    await page.click('#btn-back-to-scroll');

    const assertMobileScrollClean = async (vpW, vpH) => {
      await page.setViewportSize({ width: vpW, height: vpH });
      await page.waitForTimeout(250);
      const noOverflow = await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth);
      assert(noOverflow, `${vpW}x${vpH}: horizontal overflow in mobile scroll mode`);
      for (const chIdx of [0, 1, 3, 9]) {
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
        await waitForGsapSettled(page, { minWaitMs: 300, maxWaitMs: 1600 });
        const rects = await page.evaluate((idx) => {
          const header = document.querySelector('.top-header')?.getBoundingClientRect();
          const dock = document.querySelector('#environment-floating-dock')?.getBoundingClientRect();
          const sec = document.querySelectorAll('.scroll-chapter')[idx];
          const card = idx === 0
            ? document.querySelector('#hero-editorial-overlay .hero-editorial-inner')?.getBoundingClientRect()
            : sec?.querySelector('.chapter-card')?.getBoundingClientRect();
          return {
            header: header ? { top: header.top, bottom: header.bottom } : null,
            dock: dock ? { top: dock.top, bottom: dock.bottom } : null,
            card: card ? { top: card.top, bottom: card.bottom } : null
          };
        }, chIdx);
        assert(rects.header && rects.dock && rects.card, `${vpW}x${vpH} ch${chIdx}: missing scroll HUD elements`);
        assert(
          rects.card.bottom <= rects.dock.top - 8,
          `${vpW}x${vpH} ch${chIdx}: .chapter-card bottom (${rects.card.bottom.toFixed(1)}) overlaps #environment-floating-dock top (${rects.dock.top.toFixed(1)})`
        );
        assert(
          rects.card.top >= rects.header.bottom + 4,
          `${vpW}x${vpH} ch${chIdx}: .chapter-card top (${rects.card.top.toFixed(1)}) overlaps .top-header bottom (${rects.header.bottom.toFixed(1)})`
        );
      }
    };

    await assertMobileScrollClean(768, 1024);
    await assertMobileScrollClean(390, 844);
    await assertMobileScrollClean(360, 740);

    await page.setViewportSize({ width: 1440, height: 900 });
    await page.evaluate(() => window.scrollTo({ top: 0, behavior: 'instant' }));
    await waitForGsapSettled(page, { minWaitMs: 150, maxWaitMs: 1200 });
    const overflow1440 = await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth);

    await runCheck('T2-F14-04', 'Tier2', 'F14', () => {
      assert(!bp901.isMobile && bp900.isMobile, `901/900 isMobile mismatch: 901=${bp901.isMobile}, 900=${bp900.isMobile}`);
      assert(overflow1440 && overflow1024 && overflow768 && overflow390, 'Horizontal overflow detected');
      return '901/900 breakpoint, 0 overflow, 0 HUD overlap & mobile scroll dock clearance across 1440x900, 1024x768, 768x1024, 390x844, 360x740';
    });
    await runCheck('T2-F14-05', 'Tier2', 'F14', () => {
      const mag = Math.hypot(joyDuring.x, joyDuring.y);
      assert(joyDuring.active && mag > 0.9 && mag <= 1.001, `Joystick clamp invalid: ${JSON.stringify(joyDuring)}`);
      assert(!joyAfter.active && joyAfter.x === 0 && joyAfter.y === 0, `Joystick did not reset: ${JSON.stringify(joyAfter)}`);
      return `mobile joystick diagonal magnitude=${mag.toFixed(2)} <= 1.0 & reset (0,0)`;
    });
    await runCheck('T1-F15-05', 'Tier1', 'F15', () => {
      for (const f of ['tour-dollhouse-cutaway.jpg', 'responsive-tablet-768x1024.jpg', 'responsive-mobile-390x844.jpg']) {
        assert(screenshotStats.some((s) => s.filename === f), `Missing ${f}`);
      }
      return 'dollhouse & responsive screenshots captured & pixel-verified';
    });
    await runCheck('T4-05', 'Tier4', 'F12+F13+F14', () => {
      assert(sessionRes.doorToggledBySelect, 'WebXR selectstart did not toggle door-foyer-main');
      assert(overflow390 && joyDuring.active && !joyAfter.active, 'Responsive/mobile journey failed');
      return 'WebXR sessionstart + selectstart door toggle + squeezestart + sessionend + multi-device responsive verified';
    });

    // Individual Tier 3 Pairwise Matrix T3-01..08 & T3-12 + T4-02
    await runCheck('T3-01', 'Tier3', 'F5+F7+F10+F13+F15', async () => {
      await page.setViewportSize({ width: 1440, height: 900 });
      await page.click('[data-material-palette="moderno"]');
      await page.click('[data-light-preset="morning"]');
      await page.click('.rail-btn[data-scroll-to="0"]');
      await waitForGsapSettled(page, { minWaitMs: 500, maxWaitMs: 2600 });
      const st = await page.evaluate(() => ({
        gtao: window.__VILLA_PINAR__.gtaoPass.enabled,
        pal: window.__VILLA_PINAR__.appState.materialPalette,
        light: window.__VILLA_PINAR__.appState.lightingPreset,
        heroVis: !document.getElementById('hero-editorial-overlay')?.classList.contains('hero-hidden')
      }));
      assert(st.gtao && st.pal === 'moderno' && st.light === 'morning' && st.heroVis, `T3-01 failed: ${JSON.stringify(st)}`);
      return 'moderno + morning + scroll Ch.0 + 1440x900';
    });

    await runCheck('T3-02', 'Tier3', 'F6+F7+F8+F10+F13+F15', async () => {
      await page.click('[data-material-palette="escandinavo"]');
      await page.click('[data-light-preset="noon"]');
      await page.click('.rail-btn[data-scroll-to="3"]');
      await waitForGsapSettled(page, { minWaitMs: 700, maxWaitMs: 2600 });
      const st = await page.evaluate(() => ({
        pal: window.__VILLA_PINAR__.appState.materialPalette,
        glow: window.__VILLA_PINAR__.villa.poolWaterMaterial.uniforms.uNightGlow.value
      }));
      assert(st.pal === 'escandinavo' && st.glow === 0, `T3-02 failed: ${JSON.stringify(st)}`);
      return 'escandinavo + noon + scroll Ch.3 + 1440x900';
    });

    await runCheck('T3-03', 'Tier3', 'F6+F7+F8+F13+F15', async () => {
      await page.click('[data-material-palette="warmLuxury"]');
      await page.click('[data-light-preset="night"]');
      await page.click('.rail-btn[data-scroll-to="1"]');
      await waitForGsapSettled(page, { minWaitMs: 800, maxWaitMs: 2600 });
      const st = await page.evaluate(() => ({
        glow: window.__VILLA_PINAR__.villa.poolWaterMaterial.uniforms.uNightGlow.value,
        cove: window.__VILLA_PINAR__.materials.ledWarmStrip.emissiveIntensity
      }));
      assert(st.glow >= 2.0 && st.cove >= 1.5, `T3-03 failed: ${JSON.stringify(st)}`);
      return 'warmLuxury + night + scroll Ch.1 + 1440x900';
    });

    await runCheck('T4-02', 'Tier4', 'F4+F5+F6+F7+F8+F9+F10+F13+F14+F15', async () => {
      await page.click('.rail-btn[data-scroll-to="2"]');
      await waitForGsapSettled(page, { minWaitMs: 500, maxWaitMs: 2600 });
      await verifyScreenshot(page, 'palette-living-warmLuxury.jpg', 88);
      return 'Client design consultation (living/kitchen/terrace across palettes & lighting) + palette-living-warmLuxury.jpg';
    });

    await runCheck('T3-04', 'Tier3', 'F7+F8+F13+F14+F15', async () => {
      await page.setViewportSize({ width: 768, height: 1024 });
      await page.click('[data-material-palette="moderno"]');
      await page.click('[data-light-preset="sunset"]');
      await page.evaluate(() => {
        document.querySelector('.scroll-chapter[data-chapter-index="5"]')?.scrollIntoView({ behavior: 'instant', block: 'center' });
      });
      await waitForGsapSettled(page, { minWaitMs: 500, maxWaitMs: 2400 });
      const st = await page.evaluate(() => ({
        isMob: window.__VILLA_PINAR__.appState.isMobile,
        gtao: window.__VILLA_PINAR__.gtaoPass.enabled
      }));
      assert(st.isMob === true && st.gtao === false, `T3-04 failed: ${JSON.stringify(st)}`);
      return 'moderno + sunset + scroll Ch.5 + Tablet 768x1024';
    });

    await runCheck('T3-05', 'Tier3', 'F7+F13+F14+F15', async () => {
      await page.setViewportSize({ width: 390, height: 844 });
      await page.click('#btn-header-enter-tour');
      await page.click('[data-material-palette="escandinavo"]');
      await page.click('[data-light-preset="night"]');
      await waitForGsapSettled(page, { minWaitMs: 300, maxWaitMs: 2000 });
      const st = await page.evaluate(() => {
        const d = window.__VILLA_PINAR__.villa.interactiveDoors.find((x) => x.id === 'door-office');
        const wasOpen = d.isOpen;
        d.toggle();
        const toggled = d.isOpen !== wasOpen;
        d.toggle();
        return {
          mode: window.__VILLA_PINAR__.appState.mode,
          pal: window.__VILLA_PINAR__.appState.materialPalette,
          light: window.__VILLA_PINAR__.appState.lightingPreset,
          toggled
        };
      });
      assert(st.mode === 'walk' && st.pal === 'escandinavo' && st.light === 'night' && st.toggled, `T3-05 failed: ${JSON.stringify(st)}`);
      return 'escandinavo + night + walk (door-office) + Mobile 390x844';
    });

    await runCheck('T3-06', 'Tier3', 'F7+F11+F13+F14+F15', async () => {
      await page.setViewportSize({ width: 1440, height: 900 });
      await page.click('[data-tour-submode="dollhouse"]');
      await page.click('[data-dollhouse-level="no-roof"]');
      await page.click('[data-material-palette="warmLuxury"]');
      await page.click('[data-light-preset="morning"]');
      await waitForGsapSettled(page, { minWaitMs: 350, maxWaitMs: 2000 });
      const st = await page.evaluate(() => ({
        roof: window.__VILLA_PINAR__.villa.roofGroup.visible,
        upper: window.__VILLA_PINAR__.villa.upperWallGroup.visible,
        pins: document.querySelectorAll('.dollhouse-room-pin').length
      }));
      assert(!st.roof && st.upper && st.pins === 12, `T3-06 failed: ${JSON.stringify(st)}`);
      return 'warmLuxury + morning + dollhouse no-roof + 1440x900';
    });

    await runCheck('T3-07', 'Tier3', 'F7+F11+F13+F14+F15', async () => {
      await page.click('[data-material-palette="moderno"]');
      await page.click('[data-light-preset="noon"]');
      await page.click('[data-dollhouse-level="cutaway"]');
      await waitForGsapSettled(page, { minWaitMs: 350, maxWaitMs: 2000 });
      const st = await page.evaluate(() => ({
        roof: window.__VILLA_PINAR__.villa.roofGroup.visible,
        upper: window.__VILLA_PINAR__.villa.upperWallGroup.visible
      }));
      assert(!st.roof && !st.upper, `T3-07 failed: ${JSON.stringify(st)}`);
      return 'moderno + noon + dollhouse cutaway + 1440x900';
    });

    await runCheck('T3-08', 'Tier3', 'F7+F13+F14+F15', async () => {
      await page.setViewportSize({ width: 768, height: 1024 });
      await page.click('[data-material-palette="escandinavo"]');
      await page.click('[data-light-preset="sunset"]');
      await page.click('[data-dollhouse-level="roof"]');
      await waitForGsapSettled(page, { minWaitMs: 350, maxWaitMs: 2000 });
      const vis = await page.evaluate(() => window.__VILLA_PINAR__.villa.roofGroup.visible);
      assert(vis === true, 'T3-08 failed: roofGroup not visible');
      return 'escandinavo + sunset + dollhouse roof + Tablet 768x1024';
    });

    await runCheck('T3-12', 'Tier3', 'F7+F13+F14', async () => {
      await page.setViewportSize({ width: 1440, height: 900 });
      await page.click('[data-material-palette="warmLuxury"]');
      await page.click('[data-light-preset="noon"]');
      await page.waitForTimeout(200);
      const mb = await page.locator('#minimap-canvas').boundingBox();
      const gu = (-5.25 - -8.6) / (9.4 - -8.6);
      const gv = (5.75 - -10.4) / (9.6 - -10.4);
      await page.mouse.click(mb.x + gu * mb.width, mb.y + gv * mb.height);
      await page.waitForTimeout(150);
      const st = await page.evaluate(() => {
        const badge = document.getElementById('hud-current-room-name')?.textContent || '';
        const gd = window.__VILLA_PINAR__.villa.interactiveDoors.find((d) => d.id === 'door-garage-foyer');
        const prev = gd.isOpen;
        gd.toggle();
        const toggled = gd.isOpen !== prev;
        gd.toggle();
        return { badge, toggled };
      });
      assert(st.badge.includes('Garaje Minimalista') && st.toggled, `T3-12 failed: ${JSON.stringify(st)}`);
      await page.click('[data-material-palette="moderno"]');
      await page.click('[data-light-preset="sunset"]');
      await page.click('#btn-back-to-scroll');
      await waitForGsapSettled(page, { minWaitMs: 150, maxWaitMs: 1500 });
      return 'warmLuxury + noon + walk + Minimap(garage) + door-garage-foyer toggle';
    });

    await runCheck('T3-11', 'Tier3', 'F7+F13+F14', async () => {
      const rmContext = await browser.newContext({
        viewport: { width: 1440, height: 900 },
        deviceScaleFactor: 1.5,
        reducedMotion: 'reduce'
      });
      const rmPage = await rmContext.newPage();
      rmPage.on('console', (msg) => {
        if (msg.type() === 'error') consoleErrors.push(`[reducedMotion] ${msg.text()}`);
      });
      rmPage.on('pageerror', (err) => pageErrors.push(`[reducedMotion] ${err.message}`));
      rmPage.on('requestfailed', (req) =>
        failedRequests.push(`[reducedMotion] ${req.method()} ${req.url()} -> ${req.failure()?.errorText}`)
      );
      rmPage.on('response', (res) => {
        if (res.status() >= 400) failedRequests.push(`[reducedMotion] ${res.status()} ${res.url()}`);
      });
      await rmPage.goto(baseUrl, { waitUntil: 'networkidle' });
      await rmPage.waitForFunction(() => Boolean(window.__VILLA_PINAR__), { timeout: 15000 });
      const rmFlag = await rmPage.evaluate(() => window.__VILLA_PINAR__.appState.reducedMotion);
      assert(rmFlag === true, `Expected reducedMotion=true, got ${rmFlag}`);
      await rmPage.click('.rail-btn[data-scroll-to="6"]');
      await rmPage.waitForTimeout(200);
      await rmPage.click('[data-material-palette="escandinavo"]');
      await rmPage.click('[data-light-preset="morning"]');
      await rmPage.waitForTimeout(100);
      const rmState = await rmPage.evaluate(() => ({
        ch: window.__VILLA_PINAR__.appState.activeChapterIndex,
        pal: window.__VILLA_PINAR__.appState.materialPalette,
        light: window.__VILLA_PINAR__.appState.lightingPreset
      }));
      await rmContext.close();
      assert(rmState.pal === 'escandinavo' && rmState.light === 'morning', `Reduced motion switch failed: ${JSON.stringify(rmState)}`);
      return `reducedMotion=true instant transitions verified (pal=${rmState.pal}, light=${rmState.light})`;
    });

    // ------------------------------------------------------------------------
    // 14. AGGREGATED SCREENSHOT BOUNDARY CHECKS (T2-F15-01..05)
    // ------------------------------------------------------------------------
    await runCheck('T2-F15-01', 'Tier2', 'F15', () => {
      assert(screenshotStats.length === 32, `Expected 32 screenshots, got ${screenshotStats.length}`);
      assert(screenshotStats.every((s) => s.bytes > 5000), 'Screenshot <= 5000 bytes found');
      return `all 32 screenshots > 5000 bytes (min=${Math.min(...screenshotStats.map((s) => s.bytes))}B)`;
    });
    await runCheck('T2-F15-02', 'Tier2', 'F15', () => {
      assert(screenshotStats.length === 32 && screenshotStats.every((s) => s.width > 0 && s.height > 0), 'Invalid screenshot dimensions');
      return 'all 32 screenshots have valid width, height > 0';
    });
    await runCheck('T2-F15-03', 'Tier2', 'F15', () => {
      assert(screenshotStats.length === 32 && screenshotStats.every((s) => s.maxStdev > 2.0), 'Uniform screenshot maxStdev <= 2.0 found');
      return `all 32 screenshots maxStdev > 2.0 (min=${Math.min(...screenshotStats.map((s) => s.maxStdev)).toFixed(2)})`;
    });
    await runCheck('T2-F15-04', 'Tier2', 'F15', () => {
      assert(
        screenshotStats.length === 32 && screenshotStats.every((s) => s.canvasVariance?.ok && s.canvasVariance.rangeLum > 2.0),
        'Canvas variance rangeLum <= 2.0 found'
      );
      return `all 32 screenshots 5-point canvasVariance.rangeLum > 2.0 (min=${Math.min(...screenshotStats.map((s) => s.canvasVariance.rangeLum)).toFixed(2)})`;
    });
    await runCheck('T2-F15-05', 'Tier2', 'F15', () => {
      assert(
        screenshotStats.length === 32 &&
          screenshotStats.every((s) => s.canvasVariance?.meanLum >= 5 && s.canvasVariance.meanLum <= 250),
        'Canvas meanLum blackout/blowout found'
      );
      const means = screenshotStats.map((s) => s.canvasVariance.meanLum);
      return `all 32 screenshots canvasVariance.meanLum in [5, 250] (${Math.min(...means).toFixed(1)}..${Math.max(...means).toFixed(1)})`;
    });

    // ------------------------------------------------------------------------
    // 15. CLEANLINESS GATE (144th check)
    // ------------------------------------------------------------------------
    await runCheck('CLEANLINESS-GATE', 'Gate', 'All', () => {
      assert(consoleErrors.length === 0, `Console errors (${consoleErrors.length}): ${consoleErrors.join(' | ')}`);
      assert(pageErrors.length === 0, `Page errors (${pageErrors.length}): ${pageErrors.join(' | ')}`);
      assert(failedRequests.length === 0, `Failed HTTP requests (${failedRequests.length}): ${failedRequests.join(' | ')}`);
      return '0 console errors, 0 pageerror, 0 requestfailed, 0 HTTP >= 400';
    });
  } finally {
    if (browser) await browser.close();
    server.close();
  }

  const failed = results.filter((r) => r.status === 'FAIL');
  const passed = results.filter((r) => r.status === 'PASS');
  const infoOnly = results.filter((r) => r.status === 'INFO');

  const report = {
    timestamp: new Date().toISOString(),
    port: TEST_PORT,
    outDir: OUT_DIR,
    strictTarget: STRICT_TARGET,
    summary: {
      totalChecks: results.length,
      passed: passed.length,
      failed: failed.length,
      pendingMilestoneInfo: infoOnly.length,
      screenshotsCaptured: screenshotStats.length,
      consoleErrorsCount: consoleErrors.length,
      pageErrorsCount: pageErrors.length,
      failedRequestsCount: failedRequests.length
    },
    telemetry: telemetrySummary,
    screenshots: screenshotStats,
    checks: results
  };

  fs.writeFileSync(path.join(OUT_DIR, 'e2e-report.json'), JSON.stringify(report, null, 2));

  console.log('\n==================== E2E SUMMARY ====================');
  console.log(`Port: 127.0.0.1:${TEST_PORT} | Strict Target: ${STRICT_TARGET}`);
  console.log(`Checks: TOTAL=${results.length} | PASS=${passed.length} | FAIL=${failed.length} | INFO(future milestone)=${infoOnly.length}`);
  console.log(`Screenshots saved: ${screenshotStats.length} under ${OUT_DIR}`);
  console.log(`Telemetry:`, JSON.stringify(telemetrySummary));
  console.log('=====================================================\n');

  if (failed.length > 0) {
    console.error('FAILED CHECKS:');
    failed.forEach((f) => console.error(` - ${f.id}: ${f.detail}`));
    process.exit(1);
  }
}

main().catch((err) => {
  console.error('Fatal E2E runner error:', err);
  process.exit(1);
});

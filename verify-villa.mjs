import { chromium } from 'playwright-core';
import fs from 'fs';
import path from 'path';

const outDir = path.resolve('./qa-screenshots');
if (!fs.existsSync(outDir)) fs.mkdirSync(outDir, { recursive: true });

const chromePath = 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';

async function runVerification() {
  const consoleErrors = [];
  const pageErrors = [];
  const failedRequests = [];

  const browser = await chromium.launch({
    executablePath: chromePath,
    headless: true,
    args: ['--use-gl=angle', '--enable-webgl', '--ignore-gpu-blocklist']
  });

  const context = await browser.newContext({
    viewport: { width: 1440, height: 900 },
    deviceScaleFactor: 1.5
  });

  const page = await context.newPage();

  page.on('console', (msg) => {
    if (msg.type() === 'error') {
      consoleErrors.push(msg.text());
    }
  });
  page.on('pageerror', (err) => {
    pageErrors.push(err.message);
  });
  page.on('requestfailed', (req) => {
    failedRequests.push(`${req.method()} ${req.url()} -> ${req.failure()?.errorText}`);
  });
  page.on('response', (res) => {
    if (res.status() >= 400) {
      failedRequests.push(`${res.status()} ${res.url()}`);
    }
  });

  console.log('1. Loading http://localhost:8123 ...');
  await page.goto('http://localhost:8123', { waitUntil: 'networkidle' });
  await page.waitForTimeout(900);

  await page.screenshot({ path: path.join(outDir, '01-hero-immediate-3d.jpg'), quality: 88 });

  const initialDiag = await page.evaluate(async () => {
    const api = window.__VILLA_PINAR__;
    if (!api) return { error: 'window.__VILLA_PINAR__ missing' };

    // Measure average frame time over 30 frames
    const frameTimes = [];
    let prev = performance.now();
    for (let i = 0; i < 30; i++) {
      await new Promise((r) => requestAnimationFrame(r));
      const now = performance.now();
      frameTimes.push(now - prev);
      prev = now;
    }
    const avgFrameMs = frameTimes.reduce((a, b) => a + b, 0) / frameTimes.length;

    return {
      mode: api.appState.mode,
      gtaoEnabled: api.gtaoPass?.enabled,
      xrEnabled: api.renderer.xr.enabled,
      hasCameraRig: api.camera.parent === api.cameraRig && api.cameraRig.parent === api.scene,
      vrButtonMounted: Boolean(document.querySelector('#vr-button-slot > .vr-dock-btn')),
      vrButtonText: document.querySelector('#vr-button-slot > .vr-dock-btn')?.textContent?.trim() || '',
      metaViewport: document.querySelector('meta[name="viewport"]')?.getAttribute('content') || '',
      metaMobileWebApp: document.querySelector('meta[name="mobile-web-app-capable"]')?.getAttribute('content') || '',
      triangles: api.renderer.info.render.triangles,
      calls: api.renderer.info.render.calls,
      doorsCount: api.villa.interactiveDoors.length,
      collidersCount: api.villa.colliders.length,
      avgFrameMs: Number(avgFrameMs.toFixed(2)),
      camPos: api.camera.position.toArray().map((n) => Number(n.toFixed(2)))
    };
  });
  console.log('Initial Diagnostics:', initialDiag);

  // Verify WebXR traversal math, snap turn & collision bounds using a simulated XR session
  const webxrTest = await page.evaluate(() => {
    const api = window.__VILLA_PINAR__;
    const savedRigPos = api.cameraRig.position.clone();
    const savedRigRotY = api.cameraRig.rotation.y;
    const savedCamPos = api.camera.position.clone();
    const savedCamQuat = api.camera.quaternion.clone();

    api.cameraRig.position.set(-2.35, 0, -4.6);
    api.cameraRig.rotation.set(0, Math.PI, 0);
    api.camera.position.set(0, 1.68, 0);
    api.camera.quaternion.identity();
    api.cameraRig.updateMatrixWorld(true);

    const startRig = api.cameraRig.position.clone();
    const mockSession = {
      inputSources: [
        { handedness: 'left', gamepad: { axes: [0, 0, 0.35, -0.9], buttons: [{ pressed: false }] } },
        { handedness: 'right', gamepad: { axes: [0, 0, 0.85, 0], buttons: [{ pressed: false }] } }
      ]
    };

    api.handleVRTraversal(0.25, mockSession);
    const movedDist = Number(startRig.distanceTo(api.cameraRig.position).toFixed(3));
    const snapTurnDelta = Number(Math.abs(api.cameraRig.rotation.y - Math.PI).toFixed(3));

    // Verify estate boundary clamping during VR locomotion
    api.cameraRig.position.set(-50, 0, -50);
    api.cameraRig.updateMatrixWorld(true);
    api.handleVRTraversal(0.1, mockSession);
    const vrClamped = Math.abs(api.cameraRig.position.x) <= 16.5 && Math.abs(api.cameraRig.position.z) <= 16.5;

    // Restore original cameraRig/camera cleanly
    api.cameraRig.position.copy(savedRigPos);
    api.cameraRig.rotation.set(0, savedRigRotY, 0);
    api.camera.position.copy(savedCamPos);
    api.camera.quaternion.copy(savedCamQuat);
    api.cameraRig.updateMatrixWorld(true);

    return { movedDist, snapTurnDelta, vrClamped };
  });
  console.log('WebXR Traversal Test:', webxrTest);

  // Verify every reference photo URL in SCROLL_CHAPTERS loads cleanly (200 OK)
  const photoCheck = await page.evaluate(async () => {
    const btns = Array.from(document.querySelectorAll('.btn-ref-photo'));
    const results = [];
    for (const b of btns) {
      const url = b.getAttribute('data-photo-src');
      const res = await fetch(url);
      results.push({ url, status: res.status });
    }
    return results;
  });
  const badPhotos = photoCheck.filter((p) => p.status !== 200);
  console.log('Reference Photos Checked:', photoCheck.length, 'Failed:', badPhotos.length);

  // 2. Scroll through all 10 chapters and capture screenshots
  const chaptersToCapture = [
    { idx: 1, name: '02-terrace-pool' },
    { idx: 2, name: '03-living-room' },
    { idx: 3, name: '04-kitchen-dining' },
    { idx: 4, name: '05-home-office' },
    { idx: 5, name: '06-master-bedroom' },
    { idx: 6, name: '07-master-bathroom' },
    { idx: 7, name: '08-guest-bedroom' },
    { idx: 8, name: '09-garage' },
    { idx: 9, name: '10-finale-100pct' }
  ];

  for (const ch of chaptersToCapture) {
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
    }, ch.idx);
    await page.waitForTimeout(850);
    await page.screenshot({ path: path.join(outDir, `${ch.name}.jpg`), quality: 88 });
  }

  // 3. Test Material Palettes & Lighting Presets during scroll (at Living/Kitchen chapter 3 & Hero 0)
  await page.evaluate(() => {
    const sec = document.querySelectorAll('.scroll-chapter')[3];
    const maxScroll = Math.max(1, document.documentElement.scrollHeight - window.innerHeight);
    if (sec) window.scrollTo({ top: Math.min(maxScroll, sec.offsetTop + sec.offsetHeight * 0.5 - window.innerHeight * 0.5), behavior: 'instant' });
  });
  await page.waitForTimeout(800);

  await page.click('[data-material-palette="warmLuxury"]');
  await page.click('[data-light-preset="night"]');
  await page.waitForTimeout(950);
  await page.screenshot({ path: path.join(outDir, '11-kitchen-warmluxury-night.jpg'), quality: 88 });

  await page.click('[data-material-palette="escandinavo"]');
  await page.click('[data-light-preset="noon"]');
  await page.waitForTimeout(950);
  await page.screenshot({ path: path.join(outDir, '12-kitchen-escandinavo-noon.jpg'), quality: 88 });

  // Also test Morning on Hero exterior
  await page.evaluate(() => window.scrollTo({ top: 0, behavior: 'instant' }));
  await page.click('[data-material-palette="moderno"]');
  await page.click('[data-light-preset="morning"]');
  await page.waitForTimeout(950);
  await page.screenshot({ path: path.join(outDir, '12b-hero-morning.jpg'), quality: 88 });

  // Restore Sunset
  await page.click('[data-light-preset="sunset"]');
  await page.waitForTimeout(800);

  // 4. Scroll to 100% Finale and click "Entrar al Tour Interactivo"
  await page.evaluate(() => {
    window.scrollTo({ top: document.documentElement.scrollHeight, behavior: 'instant' });
  });
  await page.waitForTimeout(950);
  await page.click('#btn-finale-enter-tour');
  await page.waitForTimeout(950);
  await page.screenshot({ path: path.join(outDir, '13-tour-1st-person.jpg'), quality: 88 });

  // Test 1st person WASD movement, collision & Door E toggle
  const walkTestResult = await page.evaluate(async () => {
    const api = window.__VILLA_PINAR__;
    const startPos = api.appState.walk.position.clone();

    window.dispatchEvent(new KeyboardEvent('keydown', { code: 'KeyW' }));
    await new Promise((r) => setTimeout(r, 450));
    window.dispatchEvent(new KeyboardEvent('keyup', { code: 'KeyW' }));
    const afterWalkPos = api.appState.walk.position.clone();

    const officeDoor = api.villa.interactiveDoors.find((d) => d.id === 'door-office');
    const beforeOpen = officeDoor.isOpen;
    officeDoor.toggle();
    const afterToggle = officeDoor.isOpen;
    officeDoor.toggle();

    api.appState.walk.position.set(-99, 1.68, -99);
    window.dispatchEvent(new KeyboardEvent('keydown', { code: 'KeyW' }));
    await new Promise((r) => setTimeout(r, 100));
    window.dispatchEvent(new KeyboardEvent('keyup', { code: 'KeyW' }));
    const clampedPos = api.appState.walk.position.clone();

    return {
      movedDistance: Number(startPos.distanceTo(afterWalkPos).toFixed(3)),
      doorToggledCorrectly: beforeOpen !== afterToggle,
      clampedWithinEstate: Math.abs(clampedPos.x) <= 16.5 && Math.abs(clampedPos.z) <= 16.5
    };
  });
  console.log('Walk, Door & Collision Test:', walkTestResult);

  // 5. Test Minimap Click Teleport (to Master Suite / Living)
  await page.click('#minimap-canvas', { position: { x: 175, y: 105 } });
  await page.waitForTimeout(850);
  await page.screenshot({ path: path.join(outDir, '14-tour-minimap-teleport.jpg'), quality: 88 });

  // 6. Test Dollhouse View (Maqueta 3D Sin Techo + Cutaway + Roof)
  await page.click('[data-tour-submode="dollhouse"]');
  await page.waitForTimeout(1000);
  await page.screenshot({ path: path.join(outDir, '15-tour-dollhouse-noroof.jpg'), quality: 88 });

  await page.click('[data-dollhouse-level="cutaway"]');
  await page.waitForTimeout(500);
  await page.screenshot({ path: path.join(outDir, '16-tour-dollhouse-cutaway.jpg'), quality: 88 });

  // 7. Test Guided Auto-Tour mode
  await page.click('[data-tour-submode="autotour"]');
  await page.waitForTimeout(1200);
  const autoTourMoved = await page.evaluate(() => {
    return window.__VILLA_PINAR__.appState.autoTour.progress > 0;
  });
  console.log('AutoTour active & moving:', autoTourMoved);

  // 8. Test Tablet (768x1024) & Mobile (390x844) Viewports
  await page.setViewportSize({ width: 768, height: 1024 });
  await page.click('[data-tour-submode="walk"]');
  await page.waitForTimeout(800);
  await page.screenshot({ path: path.join(outDir, '16b-tablet-tour.jpg'), quality: 88 });

  await page.setViewportSize({ width: 390, height: 844 });
  await page.waitForTimeout(700);
  await page.screenshot({ path: path.join(outDir, '17-mobile-tour-joystick.jpg'), quality: 88 });

  await page.click('#btn-back-to-scroll');
  await page.waitForTimeout(600);
  await page.evaluate(() => window.scrollTo({ top: 0, behavior: 'instant' }));
  await page.waitForTimeout(700);
  await page.screenshot({ path: path.join(outDir, '18-mobile-hero-scroll.jpg'), quality: 88 });

  await browser.close();

  console.log('Console Errors:', consoleErrors.length, consoleErrors);
  console.log('Page Errors:', pageErrors.length, pageErrors);
  console.log('Failed Requests:', failedRequests.length, failedRequests);

  if (
    consoleErrors.length > 0 ||
    pageErrors.length > 0 ||
    failedRequests.length > 0 ||
    badPhotos.length > 0 ||
    !initialDiag.xrEnabled ||
    !initialDiag.hasCameraRig ||
    !initialDiag.vrButtonMounted ||
    webxrTest.movedDist <= 0 ||
    webxrTest.snapTurnDelta <= 0 ||
    !webxrTest.vrClamped
  ) {
    process.exitCode = 1;
  }
}

runVerification();

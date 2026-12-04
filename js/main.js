/**
 * VILLA PINAR — Main 3D Scrollytelling & Interactive Architectural Tour Engine
 * Built with Three.js + GTAOPass + UnrealBloomPass + GSAP ScrollTrigger + Custom GLSL Shaders
 */

import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { VRButton } from 'three/addons/webxr/VRButton.js';
import { Sky } from 'three/addons/objects/Sky.js';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { GTAOPass } from 'three/addons/postprocessing/GTAOPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import gsap from 'gsap';
import { ScrollTrigger } from 'gsap/ScrollTrigger.js';
import { ScrollToPlugin } from 'gsap/ScrollToPlugin.js';

import {
  WORLD_CONFIG,
  SCROLL_CHAPTERS,
  ROOMS,
  MATERIAL_PALETTES,
  LIGHTING_PRESETS
} from './worldData.js';
import {
  createMaterialLibrary,
  applyMaterialPalette,
  disposeMaterialLibrary,
  createSkyDomeMaterial
} from './materials.js';
import { buildVillaPinar } from './villaBuilder.js';

gsap.registerPlugin(ScrollTrigger, ScrollToPlugin);

// ============================================================================
// APPLICATION STATE
// ============================================================================
const appState = {
  mode: 'scroll', // 'scroll' | 'walk' | 'dollhouse' | 'autotour'
  dollhouseLevel: 'no-roof',
  activeChapterIndex: 0,
  scrollProgress: 0,
  smoothScrollProgress: 0,
  materialPalette: 'moderno',
  lightingPreset: 'sunset',
  reducedMotion: window.matchMedia('(prefers-reduced-motion: reduce)').matches,
  isMobile: window.innerWidth <= 900,
  pointerParallax: { x: 0, y: 0, targetX: 0, targetY: 0 },
  walk: {
    position: new THREE.Vector3(-2.35, WORLD_CONFIG.eyeHeight, -4.4),
    yaw: Math.PI,
    pitch: -0.02,
    keys: { forward: false, backward: false, left: false, right: false, shift: false },
    joystick: { x: 0, y: 0, active: false },
    isDraggingLook: false,
    lastPointer: { x: 0, y: 0 },
    nearestDoor: null,
    currentRoom: ROOMS[0]
  },
  autoTour: {
    playing: false,
    progress: 0,
    speed: 0.021
  },
  vr: {
    supported: false,
    active: false,
    moveSpeed: 2.5,
    sprintSpeed: 4.0,
    snapTurnAngle: Math.PI / 6,
    snapTurnReady: true,
    preSessionState: null
  }
};

// ============================================================================
// 1. INITIALIZE RENDERER, SCENE, CAMERA & POST-PROCESSING (GTAO + BLOOM + ACES)
// ============================================================================
const canvas = document.getElementById('webgl-canvas');
const renderer = new THREE.WebGLRenderer({
  canvas,
  antialias: true,
  powerPreference: 'high-performance'
});
renderer.outputColorSpace = THREE.SRGBColorSpace;
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 0.98;
renderer.setPixelRatio(Math.min(window.devicePixelRatio, appState.isMobile ? 1.4 : 2.0));
renderer.setSize(window.innerWidth, window.innerHeight);
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;
renderer.xr.enabled = true;
renderer.xr.setReferenceSpaceType('local-floor');

const PRESET_FOG_DENSITY = {
  morning: 0.0044,
  noon: 0.0038,
  sunset: 0.0052,
  night: 0.0064
};

const scene = new THREE.Scene();
scene.fog = new THREE.FogExp2('#dfb494', PRESET_FOG_DENSITY.sunset);

const camera = new THREE.PerspectiveCamera(
  appState.isMobile ? WORLD_CONFIG.mobileFov : WORLD_CONFIG.defaultFov,
  window.innerWidth / window.innerHeight,
  0.08,
  480
);
camera.updateProjectionMatrix();

// Camera rig enables VR locomotion (WebXR controls the camera pose directly)
const cameraRig = new THREE.Group();
cameraRig.name = 'VRCameraRig';
cameraRig.add(camera);
scene.add(cameraRig);

const skyMaterial = createSkyDomeMaterial();
const skyDome = new THREE.Mesh(new THREE.SphereGeometry(185, 32, 24), skyMaterial);
scene.add(skyDome);

const sky = new Sky();
sky.scale.setScalar(400);
scene.add(sky);

// Pre-warm skyDome geometry & shader on renderer so first switch to night has 0 geometry delta
{
  skyDome.visible = true;
  sky.visible = false;
  const warmRt = new THREE.WebGLRenderTarget(4, 4);
  renderer.setRenderTarget(warmRt);
  renderer.render(skyDome, camera);
  renderer.setRenderTarget(null);
  warmRt.dispose();
}

function configureSkyObject(skyObj, preset) {
  const skyUniforms = skyObj.material.uniforms;
  const skyCfg = preset.sky || {};
  skyUniforms.turbidity.value = skyCfg.turbidity ?? 2.0;
  skyUniforms.rayleigh.value = skyCfg.rayleigh ?? 1.0;
  skyUniforms.mieCoefficient.value = skyCfg.mieCoefficient ?? 0.005;
  skyUniforms.mieDirectionalG.value = skyCfg.mieDirectionalG ?? 0.8;
  skyUniforms.sunPosition.value.set(...preset.sunPosition);
}

// Pre-bake atmospheric PMREM cubemaps for all 4 lighting presets (0 runtime alloc on switch)
const envMapCache = new Map();
{
  const pmremGenerator = new THREE.PMREMGenerator(renderer);
  pmremGenerator.compileCubemapShader?.();

  for (const preset of Object.values(LIGHTING_PRESETS)) {
    const envScene = new THREE.Scene();
    const envDisposables = [];

    if (preset.id === 'night') {
      const nightSkyMat = createSkyDomeMaterial();
      nightSkyMat.uniforms.uSunDir.value.set(...preset.sunPosition).normalize();
      nightSkyMat.uniforms.uZenithColor.value.set(preset.skyZenith);
      nightSkyMat.uniforms.uHorizonColor.value.set(preset.skyHorizon);
      nightSkyMat.uniforms.uSunGlowColor.value.set(preset.skySunGlow);
      nightSkyMat.uniforms.uNightFactor.value = preset.nightFactor;
      const nightSkyGeo = new THREE.SphereGeometry(40, 24, 16);
      const nightSkyMesh = new THREE.Mesh(nightSkyGeo, nightSkyMat);
      envScene.add(nightSkyMesh);
      envDisposables.push(nightSkyGeo, nightSkyMat);

      const bounceGeo = new THREE.SphereGeometry(35, 16, 8, 0, Math.PI * 2, Math.PI * 0.5, Math.PI * 0.5);
      const bounceMat = new THREE.MeshBasicMaterial({
        color: new THREE.Color(preset.hemiGround).lerp(new THREE.Color('#1c2c4c'), 0.25),
        side: THREE.BackSide
      });
      const bounceMesh = new THREE.Mesh(bounceGeo, bounceMat);
      envScene.add(bounceMesh);
      envDisposables.push(bounceGeo, bounceMat);
    } else {
      const envSky = new Sky();
      envSky.scale.setScalar(80);
      configureSkyObject(envSky, preset);
      if (envSky.material.uniforms.showSunDisc) {
        envSky.material.uniforms.showSunDisc.value = 0;
      }
      envScene.add(envSky);
      envDisposables.push(envSky.geometry, envSky.material);

      const bounceGeo = new THREE.SphereGeometry(35, 16, 8, 0, Math.PI * 2, Math.PI * 0.5, Math.PI * 0.5);
      const bounceMat = new THREE.MeshBasicMaterial({
        color: new THREE.Color(preset.hemiGround),
        side: THREE.BackSide
      });
      const bounceMesh = new THREE.Mesh(bounceGeo, bounceMat);
      envScene.add(bounceMesh);
      envDisposables.push(bounceGeo, bounceMat);
    }

    const rt = pmremGenerator.fromScene(envScene, 0.04, 0.1, 500);
    envMapCache.set(preset.id, rt);
    for (const d of envDisposables) d.dispose();
  }

  pmremGenerator.dispose();
}
scene.environment = envMapCache.get('sunset')?.texture || null;
scene.environmentIntensity = 0.46;

const sunLight = new THREE.DirectionalLight('#ffa14a', 2.55);
sunLight.position.set(-42, 11.5, -22);
sunLight.castShadow = true;
sunLight.shadow.mapSize.set(appState.isMobile ? 1024 : 2048, appState.isMobile ? 1024 : 2048);
sunLight.shadow.camera.near = 2;
sunLight.shadow.camera.far = 115;
const shadowBounds = 19;
sunLight.shadow.camera.left = -shadowBounds;
sunLight.shadow.camera.right = shadowBounds;
sunLight.shadow.camera.top = shadowBounds;
sunLight.shadow.camera.bottom = -shadowBounds;
sunLight.shadow.bias = -0.0005;
sunLight.shadow.normalBias = 0.02;
scene.add(sunLight);

const hemiLight = new THREE.HemisphereLight('#e8986b', '#59473a', 0.66);
scene.add(hemiLight);

const ambientLight = new THREE.AmbientLight('#f2ccb6', 0.46);
scene.add(ambientLight);

const materials = createMaterialLibrary();
const villa = buildVillaPinar(scene, materials);

// Zero-overhead pre-OutputPass scene telemetry (captures real scene + shadow pass stats)
const FRAME_WINDOW = 30;
const frameDeltaRing = new Float32Array(FRAME_WINDOW);
let frameRingIdx = 0;
let frameRingCount = 0;
let frameRingSum = 0;
let lastFrameStamp = performance.now();

const villaMetrics = {
  triangles: 0,
  calls: 0,
  lines: 0,
  points: 0,
  geometries: 0,
  textures: 0,
  programs: 0,
  pipeline: 'composer',
  frameMs: 0,
  avgFrameMs: 0,
  lastFrameStats: {
    triangles: 0,
    calls: 0,
    lines: 0,
    points: 0,
    geometries: 0,
    textures: 0,
    programs: 0,
    pipeline: 'composer'
  }
};
window.__villaMetrics = villaMetrics;

function recordRenderMetrics(ren, pipeline) {
  const rInfo = ren.info.render;
  const mInfo = ren.info.memory;
  const programsCount = ren.info.programs ? ren.info.programs.length : 0;

  villaMetrics.triangles = rInfo.triangles;
  villaMetrics.calls = rInfo.calls;
  villaMetrics.lines = rInfo.lines;
  villaMetrics.points = rInfo.points;
  villaMetrics.geometries = mInfo.geometries;
  villaMetrics.textures = mInfo.textures;
  villaMetrics.programs = programsCount;
  villaMetrics.pipeline = pipeline;

  const snap = villaMetrics.lastFrameStats;
  snap.triangles = rInfo.triangles;
  snap.calls = rInfo.calls;
  snap.lines = rInfo.lines;
  snap.points = rInfo.points;
  snap.geometries = mInfo.geometries;
  snap.textures = mInfo.textures;
  snap.programs = programsCount;
  snap.pipeline = pipeline;
}

function getSceneStats() {
  return {
    ...villaMetrics,
    lastFrameStats: { ...villaMetrics.lastFrameStats }
  };
}

// Post-processing Composer: RenderPass + GTAOPass + UnrealBloomPass + OutputPass
const composer = new EffectComposer(renderer);
const renderPass = new RenderPass(scene, camera);
const origRenderPassRender = renderPass.render.bind(renderPass);
renderPass.render = (ren, writeBuffer, readBuffer, deltaTime, maskActive) => {
  origRenderPassRender(ren, writeBuffer, readBuffer, deltaTime, maskActive);
  recordRenderMetrics(ren, 'composer');
};
composer.addPass(renderPass);

const gtaoPass = new GTAOPass(scene, camera, window.innerWidth, window.innerHeight);
gtaoPass.output = GTAOPass.OUTPUT.Default;
gtaoPass.blendIntensity = 0.52;
gtaoPass.setSceneClipBox(new THREE.Box3(new THREE.Vector3(-24, -2, -24), new THREE.Vector3(24, 14, 24)));
gtaoPass.updateGtaoMaterial({
  radius: 0.42,
  distanceExponent: 1.4,
  thickness: 1.1,
  scale: 1.0,
  samples: 16,
  distanceFallOff: 1.0
});
gtaoPass.enabled = !appState.isMobile;

// Exclude transparent windows & pool water from AO GBuffer so interiors & pool floor keep crisp AO
const origGtaoOverride = gtaoPass._renderOverride.bind(gtaoPass);
gtaoPass._renderOverride = (ren, overrideMat, target, clearCol, clearAlpha) => {
  villa.aoExcludeMeshes.forEach((m) => {
    m.visible = false;
  });
  origGtaoOverride(ren, overrideMat, target, clearCol, clearAlpha);
  villa.aoExcludeMeshes.forEach((m) => {
    m.visible = true;
  });
};
composer.addPass(gtaoPass);

const bloomPass = new UnrealBloomPass(
  new THREE.Vector2(window.innerWidth, window.innerHeight),
  0.075,
  0.24,
  0.94
);
composer.addPass(bloomPass);

const outputPass = new OutputPass();
composer.addPass(outputPass);

const orbitControls = new OrbitControls(camera, canvas);
orbitControls.enableDamping = true;
orbitControls.dampingFactor = 0.06;
orbitControls.enabled = false;
orbitControls.maxPolarAngle = Math.PI * 0.47;
orbitControls.minDistance = 4.0;
orbitControls.maxDistance = 36.0;
orbitControls.target.set(0.4, 0.8, 0.2);

// ============================================================================
// 2. PIECEWISE CAMERA SPLINES FOR ZERO-CLIPPING SCROLLYTELLING
// ============================================================================
const SEGMENT_VIA_POINTS = {
  // 0 -> 1: Hero Exterior to Terrace/Pool
  0: {
    pos: [[-0.2, 2.08, -12.8]],
    target: [[0.2, 1.45, -2.5]]
  },
  // 1 -> 2: Terrace/Pool through open Living sliding glass door (x=-2.35, z=-3.2) into Living Room
  1: {
    pos: [
      [-2.35, 1.74, -5.2],
      [-2.35, 1.72, -1.8]
    ],
    target: [
      [-2.35, 1.66, -1.2],
      [-3.5, 1.62, -2.5]
    ]
  },
  // 2 -> 3: Living Room to Dining & Kitchen Island
  2: {
    pos: [[-2.75, 1.7, 0.36]],
    target: [[-1.6, 1.56, -2.4]]
  },
  // 3 -> 4: Kitchen/Dining through open Home Office doorway (x=-4.05, z=+0.6)
  3: {
    pos: [
      [-3.95, 1.64, 0.22],
      [-4.05, 1.6, 0.72]
    ],
    target: [
      [-4.9, 1.52, 1.2],
      [-5.9, 1.48, 1.8]
    ]
  },
  // 4 -> 5: Home Office out to Corridor (z=1.15) & straight East into Master Suite (door x=2.8, z=1.15)
  4: {
    pos: [
      [-4.05, 1.62, 0.78],
      [-3.9, 1.64, 0.28],
      [-1.0, 1.64, 1.12],
      [2.88, 1.6, 1.08]
    ],
    target: [
      [-1.5, 1.6, 1.12],
      [1.8, 1.6, 1.15],
      [3.8, 1.54, 0.6],
      [4.4, 1.45, -1.6]
    ]
  },
  // 5 -> 6: Master Suite through open Master Bathroom doorway (x=6.2, z=1.12)
  5: {
    pos: [
      [5.4, 1.58, 1.12],
      [6.28, 1.56, 1.12]
    ],
    target: [
      [6.9, 1.42, 0.2],
      [7.3, 1.28, -1.5]
    ]
  },
  // 6 -> 7: Master Bathroom back along Corridor (z=1.15) to Bedroom 2 (door x=0.15, z=1.8)
  6: {
    pos: [
      [6.15, 1.58, 1.12],
      [2.8, 1.6, 1.15],
      [0.15, 1.58, 1.22]
    ],
    target: [
      [2.2, 1.56, 1.15],
      [0.15, 1.5, 2.5],
      [0.18, 1.32, 4.2]
    ]
  },
  // 7 -> 8: Bedroom 2 via Corridor/Foyer into Minimalist Garage (door x=-2.8, z=3.55)
  7: {
    pos: [
      [0.15, 1.58, 1.25],
      [-2.1, 1.62, 2.5],
      [-2.8, 1.62, 3.55],
      [-4.35, 1.62, 3.1]
    ],
    target: [
      [-2.1, 1.58, 2.8],
      [-3.5, 1.52, 3.8],
      [-5.1, 1.38, 6.0],
      [-5.25, 1.25, 7.6]
    ]
  },
  // 8 -> 9: Garage out West & up to Panoramic 3/4 Overview
  8: {
    pos: [
      [-9.2, 3.6, 4.5],
      [-10.4, 7.4, -7.2]
    ],
    target: [
      [-2.0, 1.4, 0.5],
      [0.4, 1.2, -0.3]
    ]
  }
};

let segmentCurves = [];

function buildCameraSegmentCurves() {
  const isMob = window.innerWidth <= 900;
  appState.isMobile = isMob;
  segmentCurves = [];

  for (let i = 0; i < SCROLL_CHAPTERS.length - 1; i++) {
    const chA = SCROLL_CHAPTERS[i];
    const chB = SCROLL_CHAPTERS[i + 1];
    const camA = isMob && chA.camera.mobile ? chA.camera.mobile : chA.camera;
    const camB = isMob && chB.camera.mobile ? chB.camera.mobile : chB.camera;
    const via = SEGMENT_VIA_POINTS[i] || { pos: [], target: [] };

    const posPts = [
      new THREE.Vector3(...camA.position),
      ...via.pos.map((p) => new THREE.Vector3(...p)),
      new THREE.Vector3(...camB.position)
    ];
    const targetPts = [
      new THREE.Vector3(...camA.target),
      ...via.target.map((t) => new THREE.Vector3(...t)),
      new THREE.Vector3(...camB.target)
    ];

    segmentCurves.push({
      posCurve: new THREE.CatmullRomCurve3(posPts, false, 'centripetal', 0.5),
      targetCurve: new THREE.CatmullRomCurve3(targetPts, false, 'centripetal', 0.5),
      fovA: camA.fov || 60,
      fovB: camB.fov || 60
    });
  }
}

buildCameraSegmentCurves();

const _tempCamPos = new THREE.Vector3();
const _tempCamTarget = new THREE.Vector3();

function applyScrollCameraAtProgress(chapterProgress) {
  const maxIdx = SCROLL_CHAPTERS.length - 1;
  const clamped = THREE.MathUtils.clamp(chapterProgress, 0, maxIdx);
  const segIdx = Math.min(Math.floor(clamped), maxIdx - 1);
  const rawT = clamped - segIdx;
  const t = appState.reducedMotion ? (rawT < 0.5 ? 0 : 1) : rawT;

  const seg = segmentCurves[segIdx];
  if (!seg) return;

  seg.posCurve.getPoint(t, _tempCamPos);
  seg.targetCurve.getPoint(t, _tempCamTarget);

  if (!appState.isMobile && !appState.reducedMotion) {
    _tempCamPos.x += appState.pointerParallax.x * 0.12;
    _tempCamPos.y += appState.pointerParallax.y * 0.08;
  }

  camera.position.copy(_tempCamPos);
  camera.lookAt(_tempCamTarget);

  const nextFov = THREE.MathUtils.lerp(seg.fovA, seg.fovB, t);
  if (Math.abs(camera.fov - nextFov) > 0.05) {
    camera.fov = nextFov;
    camera.updateProjectionMatrix();
  }
}

applyScrollCameraAtProgress(0);

// ============================================================================
// 3. REAL-TIME LIGHTING & MATERIAL PALETTE CONTROLLERS
// ============================================================================
export function setLightingPreset(presetId = 'sunset', animate = true) {
  const preset = LIGHTING_PRESETS[presetId] || LIGHTING_PRESETS.sunset;
  appState.lightingPreset = preset.id;
  const dur = animate && !appState.reducedMotion ? 0.85 : 0;

  document.querySelectorAll('[data-light-preset]').forEach((btn) => {
    const isMatch = btn.getAttribute('data-light-preset') === preset.id;
    btn.classList.toggle('active', isMatch);
    btn.setAttribute('aria-pressed', String(isMatch));
  });

  const targetSunPos = new THREE.Vector3(...preset.sunPosition);
  const targetSunDir = targetSunPos.clone().normalize();
  const targetSunCol = new THREE.Color(preset.sunColor);
  const targetAmbCol = new THREE.Color(preset.ambientColor);
  const targetHemiSky = new THREE.Color(preset.hemiSky);
  const targetHemiGround = new THREE.Color(preset.hemiGround);
  const targetZenith = new THREE.Color(preset.skyZenith);
  const targetHorizon = new THREE.Color(preset.skyHorizon);
  const targetGlow = new THREE.Color(preset.skySunGlow);
  const targetFog = new THREE.Color(preset.fogColor);
  const targetFogDensity = PRESET_FOG_DENSITY[preset.id] ?? preset.fogDensity;
  const skyUniforms = sky.material.uniforms;
  const skyCfg = preset.sky || {};

  const cachedEnv = envMapCache.get(preset.id);
  if (cachedEnv) {
    scene.environment = cachedEnv.texture;
  }

  const updateSkyVisibility = (nightVal) => {
    const showNightDome = nightVal > 0.45;
    sky.visible = !showNightDome;
    skyDome.visible = showNightDome;
  };

  gsap.killTweensOf([
    sunLight,
    sunLight.position,
    sunLight.color,
    ambientLight,
    ambientLight.color,
    hemiLight,
    hemiLight.color,
    hemiLight.groundColor,
    scene,
    scene.fog,
    scene.fog.color,
    renderer,
    skyMaterial.uniforms.uZenithColor.value,
    skyMaterial.uniforms.uHorizonColor.value,
    skyMaterial.uniforms.uSunGlowColor.value,
    skyMaterial.uniforms.uNightFactor,
    skyUniforms.turbidity,
    skyUniforms.rayleigh,
    skyUniforms.mieCoefficient,
    skyUniforms.mieDirectionalG,
    skyUniforms.sunPosition.value,
    villa.poolWaterMaterial.uniforms.uNightGlow,
    materials.ledWarmStrip
  ]);
  villa.practicalLights.forEach((p) => gsap.killTweensOf(p.light));
  villa.poolLights.forEach((pl) => gsap.killTweensOf(pl));

  if (dur === 0) {
    sunLight.position.copy(targetSunPos);
    sunLight.color.copy(targetSunCol);
    sunLight.intensity = preset.sunIntensity;
    ambientLight.color.copy(targetAmbCol);
    ambientLight.intensity = preset.ambientIntensity;
    hemiLight.color.copy(targetHemiSky);
    hemiLight.groundColor.copy(targetHemiGround);
    hemiLight.intensity = preset.hemiIntensity;
    scene.fog.color.copy(targetFog);
    scene.fog.density = targetFogDensity;
    renderer.toneMappingExposure = preset.exposure;
    scene.environmentIntensity = preset.envIntensity ?? 0.48;

    skyMaterial.uniforms.uSunDir.value.copy(targetSunDir);
    skyMaterial.uniforms.uZenithColor.value.copy(targetZenith);
    skyMaterial.uniforms.uHorizonColor.value.copy(targetHorizon);
    skyMaterial.uniforms.uSunGlowColor.value.copy(targetGlow);
    skyMaterial.uniforms.uNightFactor.value = preset.nightFactor;

    configureSkyObject(sky, preset);
    updateSkyVisibility(preset.nightFactor);

    villa.poolWaterMaterial.uniforms.uSunDir.value.copy(targetSunDir);
    villa.poolWaterMaterial.uniforms.uSunColor.value.copy(targetSunCol);
    villa.poolWaterMaterial.uniforms.uNightGlow.value = preset.poolLightIntensity;

    materials.ledWarmStrip.emissiveIntensity = preset.coveEmissive;
    villa.practicalLights.forEach((p) => {
      p.light.intensity = p.baseIntensity * preset.interiorLights;
    });
    villa.poolLights.forEach((pl) => {
      pl.intensity = preset.poolLightIntensity;
    });
    return;
  }

  gsap.to(sunLight.position, {
    x: targetSunPos.x,
    y: targetSunPos.y,
    z: targetSunPos.z,
    duration: dur,
    ease: 'power2.out',
    overwrite: 'auto',
    onUpdate: () => {
      const d = sunLight.position.clone().normalize();
      skyMaterial.uniforms.uSunDir.value.copy(d);
      villa.poolWaterMaterial.uniforms.uSunDir.value.copy(d);
    }
  });

  gsap.to(sunLight.color, { r: targetSunCol.r, g: targetSunCol.g, b: targetSunCol.b, duration: dur, overwrite: 'auto' });
  gsap.to(sunLight, { intensity: preset.sunIntensity, duration: dur, overwrite: 'auto' });
  gsap.to(ambientLight.color, { r: targetAmbCol.r, g: targetAmbCol.g, b: targetAmbCol.b, duration: dur, overwrite: 'auto' });
  gsap.to(ambientLight, { intensity: preset.ambientIntensity, duration: dur, overwrite: 'auto' });
  gsap.to(hemiLight.color, { r: targetHemiSky.r, g: targetHemiSky.g, b: targetHemiSky.b, duration: dur, overwrite: 'auto' });
  gsap.to(hemiLight.groundColor, { r: targetHemiGround.r, g: targetHemiGround.g, b: targetHemiGround.b, duration: dur, overwrite: 'auto' });
  gsap.to(hemiLight, { intensity: preset.hemiIntensity, duration: dur, overwrite: 'auto' });
  gsap.to(scene.fog.color, { r: targetFog.r, g: targetFog.g, b: targetFog.b, duration: dur, overwrite: 'auto' });
  gsap.to(scene.fog, { density: targetFogDensity, duration: dur, overwrite: 'auto' });
  gsap.to(renderer, { toneMappingExposure: preset.exposure, duration: dur, overwrite: 'auto' });
  gsap.to(scene, { environmentIntensity: preset.envIntensity ?? 0.48, duration: dur, overwrite: 'auto' });

  gsap.to(skyMaterial.uniforms.uZenithColor.value, { r: targetZenith.r, g: targetZenith.g, b: targetZenith.b, duration: dur, overwrite: 'auto' });
  gsap.to(skyMaterial.uniforms.uHorizonColor.value, { r: targetHorizon.r, g: targetHorizon.g, b: targetHorizon.b, duration: dur, overwrite: 'auto' });
  gsap.to(skyMaterial.uniforms.uSunGlowColor.value, { r: targetGlow.r, g: targetGlow.g, b: targetGlow.b, duration: dur, overwrite: 'auto' });
  gsap.to(skyMaterial.uniforms.uNightFactor, {
    value: preset.nightFactor,
    duration: dur,
    overwrite: 'auto',
    onStart: () => updateSkyVisibility(skyMaterial.uniforms.uNightFactor.value),
    onUpdate: () => updateSkyVisibility(skyMaterial.uniforms.uNightFactor.value),
    onComplete: () => updateSkyVisibility(preset.nightFactor)
  });

  gsap.to(skyUniforms.turbidity, { value: skyCfg.turbidity ?? 2.0, duration: dur, overwrite: 'auto' });
  gsap.to(skyUniforms.rayleigh, { value: skyCfg.rayleigh ?? 1.0, duration: dur, overwrite: 'auto' });
  gsap.to(skyUniforms.mieCoefficient, { value: skyCfg.mieCoefficient ?? 0.005, duration: dur, overwrite: 'auto' });
  gsap.to(skyUniforms.mieDirectionalG, { value: skyCfg.mieDirectionalG ?? 0.8, duration: dur, overwrite: 'auto' });
  gsap.to(skyUniforms.sunPosition.value, {
    x: targetSunPos.x,
    y: targetSunPos.y,
    z: targetSunPos.z,
    duration: dur,
    ease: 'power2.out',
    overwrite: 'auto'
  });

  gsap.to(villa.poolWaterMaterial.uniforms.uNightGlow, { value: preset.poolLightIntensity, duration: dur, overwrite: 'auto' });

  gsap.to(materials.ledWarmStrip, { emissiveIntensity: preset.coveEmissive, duration: dur, overwrite: 'auto' });
  villa.practicalLights.forEach((p) => {
    gsap.to(p.light, { intensity: p.baseIntensity * preset.interiorLights, duration: dur, overwrite: 'auto' });
  });
  villa.poolLights.forEach((pl) => {
    gsap.to(pl, { intensity: preset.poolLightIntensity, duration: dur, overwrite: 'auto' });
  });
}

export function setMaterialStyle(paletteId = 'moderno', animate = true) {
  const pal = MATERIAL_PALETTES[paletteId] || MATERIAL_PALETTES.moderno;
  appState.materialPalette = pal.id;
  applyMaterialPalette(materials, pal.id, animate && !appState.reducedMotion);

  document.querySelectorAll('[data-material-palette]').forEach((btn) => {
    const isMatch = btn.getAttribute('data-material-palette') === pal.id;
    btn.classList.toggle('active', isMatch);
    btn.setAttribute('aria-pressed', String(isMatch));
  });
}

setLightingPreset('sunset', false);
setMaterialStyle('moderno', false);

// ============================================================================
// 4. DOM GENERATION & GSAP SCROLLTRIGGER SETUP
// ============================================================================
const CHAPTER_CARD_ALIGNMENT = {
  'terrace-pool': 'align-right',
  'living-room': 'align-right',
  'kitchen-dining': 'align-left',
  'home-office': 'align-right',
  'master-bedroom': 'align-left',
  'master-bathroom': 'align-right',
  'guest-bedrooms': 'align-left',
  'garage-foyer': 'align-left'
};

function buildScrollDOM() {
  const chaptersContainer = document.getElementById('scroll-chapters');
  const chapterRail = document.getElementById('chapter-rail-list');
  if (!chaptersContainer || !chapterRail) return;

  chaptersContainer.innerHTML = '';
  chapterRail.innerHTML = '';

  SCROLL_CHAPTERS.forEach((ch, index) => {
    const sec = document.createElement('section');
    const alignClass = CHAPTER_CARD_ALIGNMENT[ch.id] || (index % 2 === 1 ? 'align-right' : 'align-left');
    sec.className = `scroll-chapter ${alignClass} ${ch.isFinale ? 'chapter-finale' : ''}`;
    sec.id = `section-${ch.id}`;
    sec.setAttribute('data-chapter-index', String(index));

    sec.innerHTML =
      index === 0
        ? `<div class="hero-chapter-spacer" aria-hidden="true"></div>`
        : `
      <article class="chapter-card glass-panel" aria-labelledby="title-${ch.id}">
        <div class="chapter-card-header">
          <span class="chapter-number">${ch.number}</span>
          <span class="chapter-eyebrow">${ch.eyebrow}</span>
        </div>
        <h2 class="chapter-title" id="title-${ch.id}">${ch.title}</h2>
        <p class="chapter-subtitle">${ch.subtitle}</p>
        <p class="chapter-description">${ch.description}</p>
        <div class="chapter-specs">
          <div class="spec-pill">
            <span class="spec-label">Superficie</span>
            <span class="spec-value">${ch.area}</span>
          </div>
          <div class="spec-pill">
            <span class="spec-label">Proporción</span>
            <span class="spec-value">${ch.height}</span>
          </div>
          <div class="spec-pill">
            <span class="spec-label">Materialidad</span>
            <span class="spec-value">${ch.materials}</span>
          </div>
        </div>
        <div class="chapter-actions">
          <button type="button" class="btn-ref-photo" data-photo-src="${ch.photoRef}" data-photo-label="${ch.photoLabel}">
            <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8">
              <rect x="3" y="3" width="18" height="18" rx="2"/><circle cx="8.5" cy="8.5" r="1.5"/><path d="M21 15l-5-5L5 21"/>
            </svg>
            <span>Referencia: ${ch.photoLabel}</span>
          </button>
          ${
            ch.isFinale
              ? `<button type="button" class="btn-enter-tour-primary" id="btn-finale-enter-tour">
                   <span>Entrar al Tour Interactivo</span>
                   <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
                     <path d="M5 12h14M13 5l7 7-7 7"/>
                   </svg>
                 </button>`
              : ''
          }
        </div>
      </article>
    `;
    chaptersContainer.appendChild(sec);

    const railItem = document.createElement('li');
    railItem.innerHTML = `
      <button type="button" class="rail-btn ${index === 0 ? 'active' : ''}" data-scroll-to="${index}" aria-label="Ir al capítulo ${ch.number}: ${ch.title}">
        <span class="rail-num">${ch.number}</span>
        <span class="rail-label">${ch.title.split('—')[0].trim()}</span>
      </button>
    `;
    chapterRail.appendChild(railItem);
  });
}

buildScrollDOM();

function updateActiveChapterUI(index, overallProgress) {
  appState.activeChapterIndex = index;

  const fill = document.getElementById('scroll-progress-fill');
  const pctText = document.getElementById('scroll-progress-pct');
  if (fill) fill.style.transform = `scaleX(${overallProgress})`;
  if (pctText) pctText.textContent = `${Math.round(overallProgress * 100)}%`;

  const heroOverlay = document.getElementById('hero-editorial-overlay');
  if (heroOverlay) {
    heroOverlay.classList.toggle('hero-hidden', overallProgress > 0.045);
  }

  document.querySelectorAll('.rail-btn').forEach((btn, idx) => {
    const active = idx === index;
    btn.classList.toggle('active', active);
    if (active) btn.setAttribute('aria-current', 'step');
    else btn.removeAttribute('aria-current');
  });

  document.querySelectorAll('.scroll-chapter').forEach((sec, idx) => {
    sec.classList.toggle('is-active', idx === index);
  });
}

function getChapterFloatFromScrollY(scrollY) {
  const sections = Array.from(document.querySelectorAll('.scroll-chapter'));
  if (!sections.length) return 0;
  const maxScroll = Math.max(1, document.documentElement.scrollHeight - window.innerHeight);
  const y = THREE.MathUtils.clamp(scrollY, 0, maxScroll);

  const anchors = sections.map((sec, idx) => {
    if (idx === 0) return 0;
    if (idx === sections.length - 1) return maxScroll;
    return THREE.MathUtils.clamp(sec.offsetTop + sec.offsetHeight * 0.5 - window.innerHeight * 0.5, 0, maxScroll);
  });

  if (y <= anchors[0]) return 0;
  for (let i = 0; i < anchors.length - 1; i++) {
    if (y <= anchors[i + 1]) {
      const span = Math.max(1, anchors[i + 1] - anchors[i]);
      return i + THREE.MathUtils.clamp((y - anchors[i]) / span, 0, 1);
    }
  }
  return anchors.length - 1;
}

function initScrollTrigger() {
  const maxChapterIdx = SCROLL_CHAPTERS.length - 1;

  ScrollTrigger.create({
    id: 'villa-scroll-master',
    trigger: '#scroll-story-container',
    start: 'top top',
    end: 'bottom bottom',
    scrub: appState.reducedMotion ? false : 0.55,
    onUpdate: () => {
      if (appState.mode !== 'scroll') return;
      const chapterFloat = getChapterFloatFromScrollY(window.scrollY);
      const normProgress = chapterFloat / maxChapterIdx;
      appState.scrollProgress = normProgress;
      appState.smoothScrollProgress = chapterFloat;

      applyScrollCameraAtProgress(chapterFloat);
      const nearestChapter = Math.round(chapterFloat);
      updateActiveChapterUI(nearestChapter, normProgress);
    }
  });

  // Smooth GSAP card visibility synchronized with each section
  document.querySelectorAll('.scroll-chapter').forEach((sec) => {
    const card = sec.querySelector('.chapter-card');
    if (!card) return;
    gsap.set(card, { autoAlpha: 0.2, y: 22 });
    ScrollTrigger.create({
      trigger: sec,
      start: 'top 82%',
      end: 'bottom 18%',
      onEnter: () => gsap.to(card, { autoAlpha: 1, y: 0, duration: 0.42, ease: 'power2.out', overwrite: 'auto' }),
      onEnterBack: () => gsap.to(card, { autoAlpha: 1, y: 0, duration: 0.42, ease: 'power2.out', overwrite: 'auto' }),
      onLeave: () => gsap.to(card, { autoAlpha: 0.18, y: -16, duration: 0.35, ease: 'power2.in', overwrite: 'auto' }),
      onLeaveBack: () => gsap.to(card, { autoAlpha: 0.18, y: 22, duration: 0.35, ease: 'power2.in', overwrite: 'auto' })
    });
  });
}

initScrollTrigger();

// ============================================================================
// 5. INTERACTIVE TOUR ENGINE (1st Person Walk, Dollhouse, Guided Tour & Minimap)
// ============================================================================
let preTourScrollY = 0;

export function enterInteractiveTour(subMode = 'walk') {
  if (appState.mode === 'scroll' && !document.body.classList.contains('tour-mode-active')) {
    preTourScrollY = window.scrollY;
  }
  gsap.killTweensOf(window);
  syncScrollStateToWindow();
  appState.mode = subMode;
  document.body.classList.add('tour-mode-active');

  const tourHud = document.getElementById('interactive-tour-hud');
  if (tourHud) tourHud.setAttribute('aria-hidden', 'false');

  updateTourModeButtons(subMode);

  if (subMode === 'dollhouse') {
    activateDollhouseMode();
  } else if (subMode === 'autotour') {
    activateAutoTourMode();
  } else {
    activateFirstPersonMode();
  }
}

export function exitInteractiveTour() {
  if (document.pointerLockElement === canvas) {
    document.exitPointerLock?.();
  }
  gsap.killTweensOf(window);
  gsap.killTweensOf(camera.position);
  gsap.killTweensOf(orbitControls.target);
  orbitControls.enabled = false;
  appState.autoTour.playing = false;
  villa.setDollhouseLevel('roof');
  appState.mode = 'scroll';

  document.body.classList.remove('tour-mode-active');
  const tourHud = document.getElementById('interactive-tour-hud');
  if (tourHud) tourHud.setAttribute('aria-hidden', 'true');

  const doorPrompt = document.getElementById('door-interaction-prompt');
  if (doorPrompt) doorPrompt.classList.add('hidden');

  const maxScroll = Math.max(0, document.documentElement.scrollHeight - window.innerHeight);
  const restoreY = THREE.MathUtils.clamp(preTourScrollY, 0, maxScroll);
  window.scrollTo({ top: restoreY, behavior: 'instant' });
  ScrollTrigger.refresh();
  syncScrollStateToWindow();
  const chapterFloat = getChapterFloatFromScrollY(window.scrollY);
  const maxIdx = SCROLL_CHAPTERS.length - 1;
  const p = chapterFloat / maxIdx;
  appState.scrollProgress = p;
  appState.smoothScrollProgress = chapterFloat;
  applyScrollCameraAtProgress(chapterFloat);
  updateActiveChapterUI(Math.round(chapterFloat), p);
}

function updateTourModeButtons(activeSubMode) {
  document.querySelectorAll('[data-tour-submode]').forEach((btn) => {
    const isMatch = btn.getAttribute('data-tour-submode') === activeSubMode;
    btn.classList.toggle('active', isMatch);
    btn.setAttribute('aria-pressed', String(isMatch));
  });

  const dollhouseControls = document.getElementById('dollhouse-level-controls');
  if (dollhouseControls) dollhouseControls.classList.toggle('hidden', activeSubMode !== 'dollhouse');

  const labelsContainer = document.getElementById('dollhouse-labels-container');
  if (labelsContainer) labelsContainer.classList.toggle('hidden', activeSubMode !== 'dollhouse');

  const walkHelp = document.getElementById('walk-controls-hint');
  if (walkHelp) walkHelp.classList.toggle('hidden', activeSubMode !== 'walk');
}

function activateFirstPersonMode(spawnRoom = null, customSpawn = null) {
  appState.mode = 'walk';
  appState.autoTour.playing = false;
  gsap.killTweensOf(camera.position);
  gsap.killTweensOf(orbitControls.target);
  orbitControls.enabled = false;
  villa.setDollhouseLevel('roof');
  updateTourModeButtons('walk');

  if (spawnRoom) {
    appState.walk.position.set(...spawnRoom.spawnPos);
    const lookTarget = new THREE.Vector3(...spawnRoom.spawnLookAt);
    const dir = lookTarget.sub(appState.walk.position).normalize();
    appState.walk.yaw = Math.atan2(-dir.x, -dir.z);
    appState.walk.pitch = Math.asin(THREE.MathUtils.clamp(dir.y, -0.6, 0.6));
  } else if (customSpawn) {
    appState.walk.position.set(customSpawn.x, WORLD_CONFIG.eyeHeight, customSpawn.z);
    checkAndResolveCollisions(appState.walk.position);
  } else {
    appState.walk.position.set(-2.35, WORLD_CONFIG.eyeHeight, -4.4);
    appState.walk.yaw = Math.PI;
    appState.walk.pitch = -0.02;
  }

  if (customSpawn?.immediate) {
    camera.position.copy(appState.walk.position);
  } else {
    gsap.to(camera.position, {
      x: appState.walk.position.x,
      y: appState.walk.position.y,
      z: appState.walk.position.z,
      duration: 0.72,
      ease: 'power2.out',
      overwrite: 'auto'
    });
  }
  camera.fov = appState.isMobile ? WORLD_CONFIG.mobileFov : WORLD_CONFIG.defaultFov;
  camera.updateProjectionMatrix();
}

function activateDollhouseMode() {
  if (document.pointerLockElement === canvas) {
    document.exitPointerLock?.();
  }
  gsap.killTweensOf(camera.position);
  gsap.killTweensOf(orbitControls.target);
  appState.mode = 'dollhouse';
  appState.autoTour.playing = false;
  updateTourModeButtons('dollhouse');

  const doorPrompt = document.getElementById('door-interaction-prompt');
  if (doorPrompt) doorPrompt.classList.add('hidden');

  villa.setDollhouseLevel(appState.dollhouseLevel);

  gsap.to(camera.position, {
    x: -6.2,
    y: 13.6,
    z: -11.8,
    duration: 0.85,
    ease: 'power3.out',
    overwrite: 'auto',
    onUpdate: () => camera.lookAt(orbitControls.target),
    onComplete: () => {
      orbitControls.enabled = true;
    }
  });
  gsap.to(orbitControls.target, {
    x: 0.4,
    y: 0.5,
    z: 0.8,
    duration: 0.85,
    ease: 'power3.out',
    overwrite: 'auto'
  });
}

const autoTourCurve = new THREE.CatmullRomCurve3(
  [
    new THREE.Vector3(-2.35, 1.7, -7.2),
    new THREE.Vector3(-2.35, 1.7, -1.6),
    new THREE.Vector3(-4.2, 1.68, -0.2),
    new THREE.Vector3(-4.05, 1.66, 1.4),
    new THREE.Vector3(-1.2, 1.66, 1.12),
    new THREE.Vector3(3.8, 1.66, 1.05),
    new THREE.Vector3(4.5, 1.66, -1.5),
    new THREE.Vector3(7.1, 1.64, 0.8),
    new THREE.Vector3(2.2, 1.66, 1.15),
    new THREE.Vector3(0.15, 1.66, 2.5),
    new THREE.Vector3(-2.1, 1.66, 3.55),
    new THREE.Vector3(-4.8, 1.64, 3.8)
  ],
  true,
  'centripetal',
  0.5
);

function activateAutoTourMode() {
  if (document.pointerLockElement === canvas) {
    document.exitPointerLock?.();
  }
  gsap.killTweensOf(camera.position);
  gsap.killTweensOf(orbitControls.target);
  orbitControls.enabled = false;
  villa.setDollhouseLevel('roof');
  appState.mode = 'autotour';
  appState.autoTour.playing = true;
  updateTourModeButtons('autotour');
}

// ============================================================================
// 6. COLLISION DETECTION, 1ST-PERSON MOVEMENT & INTERACTIVE DOORS
// ============================================================================
function checkAndResolveCollisions(nextPos) {
  const r = WORLD_CONFIG.playerRadius;
  nextPos.x = THREE.MathUtils.clamp(nextPos.x, -16.0, 16.0);
  nextPos.z = THREE.MathUtils.clamp(nextPos.z, -16.0, 14.0);

  for (let i = 0; i < villa.colliders.length; i++) {
    const box = villa.colliders[i];
    if (box.disabled) continue;

    const closestX = Math.max(box.minX, Math.min(nextPos.x, box.maxX));
    const closestZ = Math.max(box.minZ, Math.min(nextPos.z, box.maxZ));
    const dx = nextPos.x - closestX;
    const dz = nextPos.z - closestZ;
    const distSq = dx * dx + dz * dz;

    if (distSq < r * r) {
      const dist = Math.sqrt(distSq);
      if (dist > 0.0001) {
        const overlap = r - dist;
        nextPos.x += (dx / dist) * overlap;
        nextPos.z += (dz / dist) * overlap;
      } else {
        nextPos.z = box.minZ - r;
      }
    }
  }
}

function updateFirstPersonWalk(dt) {
  const w = appState.walk;
  const speed = w.keys.shift ? WORLD_CONFIG.runSpeed : WORLD_CONFIG.walkSpeed;

  let moveForward = 0;
  let moveRight = 0;

  if (w.keys.forward) moveForward += 1;
  if (w.keys.backward) moveForward -= 1;
  if (w.keys.right) moveRight += 1;
  if (w.keys.left) moveRight -= 1;

  if (w.joystick.active) {
    moveForward += -w.joystick.y;
    moveRight += w.joystick.x;
  }

  if (Math.abs(moveForward) > 0.01 || Math.abs(moveRight) > 0.01) {
    const forwardVec = new THREE.Vector3(-Math.sin(w.yaw), 0, -Math.cos(w.yaw)).normalize();
    const rightVec = new THREE.Vector3(Math.cos(w.yaw), 0, -Math.sin(w.yaw)).normalize();

    const step = new THREE.Vector3()
      .addScaledVector(forwardVec, moveForward)
      .addScaledVector(rightVec, moveRight);
    if (step.lengthSq() > 1) step.normalize();

    const candidate = w.position.clone().addScaledVector(step, speed * dt);
    checkAndResolveCollisions(candidate);
    w.position.copy(candidate);
  }

  camera.position.lerp(w.position, 0.35);

  const euler = new THREE.Euler(w.pitch, w.yaw, 0, 'YXZ');
  camera.quaternion.setFromEuler(euler);

  let closestDoor = null;
  let minDoorDist = 2.3;
  for (const door of villa.interactiveDoors) {
    const d = Math.hypot(w.position.x - door.x, w.position.z - door.z);
    if (d < minDoorDist) {
      minDoorDist = d;
      closestDoor = door;
    }
  }
  w.nearestDoor = closestDoor;

  const doorPrompt = document.getElementById('door-interaction-prompt');
  const doorPromptText = document.getElementById('door-prompt-text');
  if (doorPrompt && doorPromptText) {
    if (closestDoor) {
      doorPrompt.classList.remove('hidden');
      const actionVerb = closestDoor.isOpen ? 'Cerrar' : 'Abrir';
      doorPromptText.textContent = `[E] ${actionVerb} ${closestDoor.name}`;
    } else {
      doorPrompt.classList.add('hidden');
    }
  }

  for (const r of ROOMS) {
    if (
      w.position.x >= r.bounds.minX &&
      w.position.x <= r.bounds.maxX &&
      w.position.z >= r.bounds.minZ &&
      w.position.z <= r.bounds.maxZ
    ) {
      if (w.currentRoom !== r) {
        w.currentRoom = r;
        const roomBadge = document.getElementById('hud-current-room-name');
        if (roomBadge) roomBadge.textContent = `${r.name} · ${r.area}`;
      }
      break;
    }
  }
}

// ============================================================================
// 7. DOLLHOUSE 3D FLOATING ROOM LABELS & 2D INTERACTIVE MINIMAP
// ============================================================================
function buildDollhouseLabels() {
  const container = document.getElementById('dollhouse-labels-container');
  if (!container) return;
  container.innerHTML = '';

  ROOMS.forEach((room) => {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'dollhouse-room-pin';
    btn.setAttribute('data-room-id', room.id);
    btn.innerHTML = `
      <span class="pin-dot"></span>
      <span class="pin-name">${room.shortName}</span>
      <span class="pin-area">${room.area}</span>
    `;
    btn.addEventListener('click', () => teleportToRoom(room.id));
    container.appendChild(btn);
    room._domPin = btn;
  });
}

buildDollhouseLabels();

const _projVec = new THREE.Vector3();
function updateDollhouseLabels() {
  if (appState.mode !== 'dollhouse') return;
  const w = window.innerWidth;
  const h = window.innerHeight;

  ROOMS.forEach((room) => {
    if (!room._domPin) return;
    _projVec.set(...room.labelPos);
    _projVec.project(camera);

    if (_projVec.z > 1) {
      room._domPin.style.opacity = '0';
      return;
    }
    const sx = (_projVec.x * 0.5 + 0.5) * w;
    const sy = (-_projVec.y * 0.5 + 0.5) * h;
    room._domPin.style.opacity = '1';
    room._domPin.style.transform = `translate3d(${sx}px, ${sy}px, 0) translate(-50%, -50%)`;
  });
}

export function teleportToRoom(roomId) {
  const room = ROOMS.find((r) => r.id === roomId);
  if (!room) return;
  activateFirstPersonMode(room);
  const roomBadge = document.getElementById('hud-current-room-name');
  if (roomBadge) roomBadge.textContent = `${room.name} · ${room.area}`;
}

const minimapCanvas = document.getElementById('minimap-canvas');
const minimapCtx = minimapCanvas ? minimapCanvas.getContext('2d') : null;
const MAP_BOUNDS = { minX: -8.6, maxX: 9.4, minZ: -10.4, maxZ: 9.6 };

function worldToMinimap(wx, wz, cw, ch) {
  const u = (wx - MAP_BOUNDS.minX) / (MAP_BOUNDS.maxX - MAP_BOUNDS.minX);
  const v = (wz - MAP_BOUNDS.minZ) / (MAP_BOUNDS.maxZ - MAP_BOUNDS.minZ);
  return [u * cw, v * ch];
}

function minimapToWorld(px, py, cw, ch) {
  const u = px / cw;
  const v = py / ch;
  return [
    MAP_BOUNDS.minX + u * (MAP_BOUNDS.maxX - MAP_BOUNDS.minX),
    MAP_BOUNDS.minZ + v * (MAP_BOUNDS.maxZ - MAP_BOUNDS.minZ)
  ];
}

function renderMinimap() {
  if (!minimapCtx || !minimapCanvas) return;
  const cw = minimapCanvas.width;
  const ch = minimapCanvas.height;

  minimapCtx.clearRect(0, 0, cw, ch);
  minimapCtx.fillStyle = 'rgba(14, 19, 26, 0.86)';
  minimapCtx.fillRect(0, 0, cw, ch);

  ROOMS.forEach((r) => {
    const [x1, y1] = worldToMinimap(r.bounds.minX, r.bounds.minZ, cw, ch);
    const [x2, y2] = worldToMinimap(r.bounds.maxX, r.bounds.maxZ, cw, ch);
    const isCurrent = appState.walk.currentRoom && appState.walk.currentRoom.id === r.id;

    minimapCtx.fillStyle =
      r.id === 'terrace'
        ? 'rgba(45, 141, 168, 0.16)'
        : isCurrent
        ? 'rgba(212, 175, 122, 0.34)'
        : 'rgba(255, 248, 236, 0.08)';
    minimapCtx.fillRect(x1, y1, x2 - x1, y2 - y1);

    minimapCtx.strokeStyle = isCurrent ? 'rgba(235, 198, 142, 0.9)' : 'rgba(255, 255, 255, 0.24)';
    minimapCtx.lineWidth = isCurrent ? 1.6 : 1.0;
    minimapCtx.strokeRect(x1, y1, x2 - x1, y2 - y1);

    minimapCtx.fillStyle = isCurrent ? '#ffe3b8' : 'rgba(240, 236, 228, 0.78)';
    minimapCtx.font = '600 7.2px "Plus Jakarta Sans", sans-serif';
    minimapCtx.textAlign = 'center';
    const labelY = r.id === 'foyer' ? (y1 + y2) * 0.5 + 14 : (y1 + y2) * 0.5 + 3;
    minimapCtx.fillText(r.shortName, (x1 + x2) * 0.5, labelY);
  });

  // Swimming pool highlight (x: 1.2..7.8, z: -8.8..-5.3)
  const [px1, py1] = worldToMinimap(1.2, -8.8, cw, ch);
  const [px2, py2] = worldToMinimap(7.8, -5.3, cw, ch);
  minimapCtx.fillStyle = 'rgba(46, 210, 245, 0.48)';
  minimapCtx.fillRect(px1, py1, px2 - px1, py2 - py1);
  minimapCtx.strokeStyle = '#6ce5ff';
  minimapCtx.strokeRect(px1, py1, px2 - px1, py2 - py1);

  villa.interactiveDoors.forEach((door) => {
    const [dx, dy] = worldToMinimap(door.x, door.z, cw, ch);
    minimapCtx.fillStyle = door.isOpen ? '#34d399' : '#f59e0b';
    minimapCtx.beginPath();
    minimapCtx.arc(dx, dy, 3.0, 0, Math.PI * 2);
    minimapCtx.fill();
  });

  const camPos = camera.position;
  const [ux, uy] = worldToMinimap(camPos.x, camPos.z, cw, ch);
  const forward = new THREE.Vector3(0, 0, -1).applyQuaternion(camera.quaternion);
  const angle = Math.atan2(forward.z, forward.x);

  minimapCtx.save();
  minimapCtx.translate(ux, uy);
  minimapCtx.rotate(angle);
  const grad = minimapCtx.createRadialGradient(0, 0, 2, 0, 0, 32);
  grad.addColorStop(0, 'rgba(235, 192, 125, 0.6)');
  grad.addColorStop(1, 'rgba(235, 192, 125, 0.0)');
  minimapCtx.fillStyle = grad;
  minimapCtx.beginPath();
  minimapCtx.moveTo(0, 0);
  minimapCtx.arc(0, 0, 32, -0.52, 0.52);
  minimapCtx.closePath();
  minimapCtx.fill();
  minimapCtx.restore();

  minimapCtx.fillStyle = '#ffffff';
  minimapCtx.beginPath();
  minimapCtx.arc(ux, uy, 4.2, 0, Math.PI * 2);
  minimapCtx.fill();
  minimapCtx.strokeStyle = '#d4a359';
  minimapCtx.lineWidth = 2;
  minimapCtx.stroke();
}

if (minimapCanvas) {
  minimapCanvas.addEventListener('click', (e) => {
    const rect = minimapCanvas.getBoundingClientRect();
    const cx = ((e.clientX - rect.left) / rect.width) * minimapCanvas.width;
    const cy = ((e.clientY - rect.top) / rect.height) * minimapCanvas.height;
    const [wx, wz] = minimapToWorld(cx, cy, minimapCanvas.width, minimapCanvas.height);

    const hitRoom = ROOMS.find(
      (r) => wx >= r.bounds.minX && wx <= r.bounds.maxX && wz >= r.bounds.minZ && wz <= r.bounds.maxZ
    );
    if (hitRoom) {
      teleportToRoom(hitRoom.id);
    } else {
      activateFirstPersonMode(null, { x: wx, z: wz, immediate: true });
    }
  });
}

// ============================================================================
// 8. EVENT LISTENERS (UI Controls, Keyboard, Mouse, Touch Joystick, Raycast)
// ============================================================================
document.querySelectorAll('[data-material-palette]').forEach((btn) => {
  btn.addEventListener('click', () => setMaterialStyle(btn.getAttribute('data-material-palette'), true));
});

document.querySelectorAll('[data-light-preset]').forEach((btn) => {
  btn.addEventListener('click', () => setLightingPreset(btn.getAttribute('data-light-preset'), true));
});

document.querySelectorAll('[data-scroll-to]').forEach((btn) => {
  btn.addEventListener('click', () => {
    const idx = Number(btn.getAttribute('data-scroll-to'));
    const sections = document.querySelectorAll('.scroll-chapter');
    const targetSec = sections[idx];
    if (targetSec) {
      const maxScroll = Math.max(1, document.documentElement.scrollHeight - window.innerHeight);
      const targetY =
        idx === 0
          ? 0
          : idx === sections.length - 1
          ? maxScroll
          : THREE.MathUtils.clamp(
              targetSec.offsetTop + targetSec.offsetHeight * 0.5 - window.innerHeight * 0.5,
              0,
              maxScroll
            );
      syncScrollStateToWindow();
      gsap.to(window, {
        scrollTo: { y: targetY },
        duration: appState.reducedMotion ? 0 : 1.0,
        ease: 'power3.inOut',
        overwrite: 'auto',
        onUpdate: syncScrollStateToWindow,
        onComplete: syncScrollStateToWindow
      });
    }
  });
});

const photoModal = document.getElementById('ref-photo-modal');
const photoModalImg = document.getElementById('ref-photo-img');
const photoModalCaption = document.getElementById('ref-photo-caption');
const photoModalClose = document.getElementById('ref-photo-close');

document.addEventListener('click', (e) => {
  const refBtn = e.target.closest('.btn-ref-photo');
  if (refBtn && photoModal && photoModalImg) {
    photoModalImg.src = refBtn.getAttribute('data-photo-src');
    if (photoModalCaption) photoModalCaption.textContent = refBtn.getAttribute('data-photo-label');
    photoModal.classList.remove('hidden');
  }
});

if (photoModalClose && photoModal) {
  photoModalClose.addEventListener('click', () => photoModal.classList.add('hidden'));
  photoModal.addEventListener('click', (e) => {
    if (e.target === photoModal) photoModal.classList.add('hidden');
  });
}

document.getElementById('btn-finale-enter-tour')?.addEventListener('click', () => enterInteractiveTour('walk'));
document.getElementById('btn-header-enter-tour')?.addEventListener('click', () => {
  if (appState.mode === 'scroll') enterInteractiveTour('walk');
  else exitInteractiveTour();
});
document.getElementById('btn-back-to-scroll')?.addEventListener('click', () => exitInteractiveTour());

document.querySelectorAll('[data-tour-submode]').forEach((btn) => {
  btn.addEventListener('click', () => {
    const sub = btn.getAttribute('data-tour-submode');
    if (sub === 'walk') activateFirstPersonMode();
    else if (sub === 'dollhouse') activateDollhouseMode();
    else if (sub === 'autotour') activateAutoTourMode();
  });
});

document.querySelectorAll('[data-dollhouse-level]').forEach((btn) => {
  btn.addEventListener('click', () => {
    const level = btn.getAttribute('data-dollhouse-level');
    appState.dollhouseLevel = level;
    villa.setDollhouseLevel(level);
    document.querySelectorAll('[data-dollhouse-level]').forEach((b) => {
      b.classList.toggle('active', b.getAttribute('data-dollhouse-level') === level);
    });
  });
});

document.getElementById('door-interaction-prompt')?.addEventListener('click', () => {
  if (appState.walk.nearestDoor) appState.walk.nearestDoor.toggle();
});

const MAX_WHEEL_STEP_PX = 90;
const MAX_SCROLL_SPEED_PX = 1100;
const SCROLL_DAMPING = 7.5;
const scrollState = {
  currentY: window.scrollY,
  targetY: window.scrollY,
  isWheelActive: false,
  expectedScrollY: window.scrollY,
  lastWriteTime: 0,
  minRecentY: window.scrollY,
  maxRecentY: window.scrollY
};
const recentScrollWrites = [];

function recordProgrammaticScrollWrite(y, now) {
  recentScrollWrites.push({ y, t: now });
  while (recentScrollWrites.length > 0 && (now - recentScrollWrites[0].t > 180 || recentScrollWrites.length > 24)) {
    recentScrollWrites.shift();
  }
  let minY = y;
  let maxY = y;
  for (let i = 0; i < recentScrollWrites.length; i++) {
    const wy = recentScrollWrites[i].y;
    if (wy < minY) minY = wy;
    if (wy > maxY) maxY = wy;
  }
  scrollState.expectedScrollY = y;
  scrollState.lastWriteTime = now;
  scrollState.minRecentY = minY;
  scrollState.maxRecentY = maxY;
}

function syncScrollStateToWindow() {
  const y = window.scrollY;
  scrollState.isWheelActive = false;
  scrollState.currentY = y;
  scrollState.targetY = y;
  scrollState.expectedScrollY = y;
  scrollState.minRecentY = y;
  scrollState.maxRecentY = y;
  scrollState.lastWriteTime = 0;
  recentScrollWrites.length = 0;
}

function onWheel(e) {
  if (appState.mode !== 'scroll') return;
  if (renderer.xr.isPresenting || appState.vr.active) return;
  if (appState.reducedMotion) return;
  const modal = document.getElementById('ref-photo-modal');
  if (modal && !modal.classList.contains('hidden')) return;
  if (Math.abs(e.deltaX) > Math.abs(e.deltaY)) return;
  if (e.target?.closest?.('.dock-group-materials')) return;

  e.preventDefault();
  gsap.killTweensOf(window);

  let deltaPx = e.deltaY;
  if (e.deltaMode === 1) deltaPx *= 18;
  else if (e.deltaMode === 2) deltaPx *= window.innerHeight * 0.85;

  const clampedImpulse = THREE.MathUtils.clamp(deltaPx, -MAX_WHEEL_STEP_PX, MAX_WHEEL_STEP_PX);
  const maxScroll = Math.max(0, document.documentElement.scrollHeight - window.innerHeight);

  if (!scrollState.isWheelActive) {
    syncScrollStateToWindow();
    recordProgrammaticScrollWrite(scrollState.currentY, performance.now());
  }
  scrollState.isWheelActive = true;
  scrollState.targetY = THREE.MathUtils.clamp(scrollState.targetY + clampedImpulse, 0, maxScroll);
}

function onNativeScroll() {
  const now = performance.now();
  const winY = window.scrollY;
  if (scrollState.isWheelActive && now - scrollState.lastWriteTime < 350) {
    const withinRecentSpan = winY >= scrollState.minRecentY - 4 && winY <= scrollState.maxRecentY + 4;
    const withinExpectedTol = Math.abs(winY - scrollState.expectedScrollY) <= Math.max(4, MAX_SCROLL_SPEED_PX * 0.06);
    if (withinRecentSpan || withinExpectedTol) {
      return;
    }
  }
  syncScrollStateToWindow();
}

function onTouchStartScrollSync() {
  syncScrollStateToWindow();
}

const SCROLL_NAV_KEYS = new Set([
  'PageUp',
  'PageDown',
  'Space',
  'Home',
  'End',
  'ArrowUp',
  'ArrowDown'
]);

window.addEventListener('wheel', onWheel, { passive: false });
window.addEventListener('scroll', onNativeScroll, { passive: true });
window.addEventListener('touchstart', onTouchStartScrollSync, { passive: true });

function onKeyDown(e) {
  if (appState.mode === 'scroll' && SCROLL_NAV_KEYS.has(e.code)) {
    syncScrollStateToWindow();
  }
  if (e.code === 'KeyE' && appState.mode === 'walk' && appState.walk.nearestDoor) {
    appState.walk.nearestDoor.toggle();
    return;
  }
  if (appState.mode !== 'walk') return;

  switch (e.code) {
    case 'KeyW':
    case 'ArrowUp':
      appState.walk.keys.forward = true;
      break;
    case 'KeyS':
    case 'ArrowDown':
      appState.walk.keys.backward = true;
      break;
    case 'KeyA':
    case 'ArrowLeft':
      appState.walk.keys.left = true;
      break;
    case 'KeyD':
    case 'ArrowRight':
      appState.walk.keys.right = true;
      break;
    case 'ShiftLeft':
    case 'ShiftRight':
      appState.walk.keys.shift = true;
      break;
  }
}

function onKeyUp(e) {
  switch (e.code) {
    case 'KeyW':
    case 'ArrowUp':
      appState.walk.keys.forward = false;
      break;
    case 'KeyS':
    case 'ArrowDown':
      appState.walk.keys.backward = false;
      break;
    case 'KeyA':
    case 'ArrowLeft':
      appState.walk.keys.left = false;
      break;
    case 'KeyD':
    case 'ArrowRight':
      appState.walk.keys.right = false;
      break;
    case 'ShiftLeft':
    case 'ShiftRight':
      appState.walk.keys.shift = false;
      break;
  }
}

window.addEventListener('keydown', onKeyDown);
window.addEventListener('keyup', onKeyUp);

const raycaster = new THREE.Raycaster();
const pointerNDC = new THREE.Vector2();
let pointerDownPos = { x: 0, y: 0 };

function onCanvasPointerDown(e) {
  pointerDownPos = { x: e.clientX, y: e.clientY };
  if (appState.mode === 'walk') {
    appState.walk.isDraggingLook = true;
    appState.walk.lastPointer.x = e.clientX;
    appState.walk.lastPointer.y = e.clientY;
  }
}

function onPointerMove(e) {
  appState.pointerParallax.targetX = (e.clientX / window.innerWidth - 0.5) * 2;
  appState.pointerParallax.targetY = -(e.clientY / window.innerHeight - 0.5) * 2;

  if (appState.mode === 'walk') {
    if (document.pointerLockElement === canvas) {
      appState.walk.yaw -= e.movementX * 0.0022;
      appState.walk.pitch = THREE.MathUtils.clamp(
        appState.walk.pitch - e.movementY * 0.0022,
        -Math.PI * 0.38,
        Math.PI * 0.38
      );
    } else if (appState.walk.isDraggingLook) {
      const dx = e.clientX - appState.walk.lastPointer.x;
      const dy = e.clientY - appState.walk.lastPointer.y;
      appState.walk.lastPointer.x = e.clientX;
      appState.walk.lastPointer.y = e.clientY;
      appState.walk.yaw -= dx * 0.0042;
      appState.walk.pitch = THREE.MathUtils.clamp(
        appState.walk.pitch - dy * 0.0042,
        -Math.PI * 0.38,
        Math.PI * 0.38
      );
    }
  }
}

function onPointerUp(e) {
  appState.walk.isDraggingLook = false;

  const moveDist = Math.hypot(e.clientX - pointerDownPos.x, e.clientY - pointerDownPos.y);
  if (moveDist < 6 && (appState.mode === 'walk' || appState.mode === 'dollhouse')) {
    pointerNDC.x = (e.clientX / window.innerWidth) * 2 - 1;
    pointerNDC.y = -(e.clientY / window.innerHeight) * 2 + 1;
    raycaster.setFromCamera(pointerNDC, camera);

    const doorMeshes = villa.interactiveDoors.map((d) => d.pivot || d.leafMesh).filter(Boolean);
    const hits = raycaster.intersectObjects(doorMeshes, true);
    if (hits.length > 0 && hits[0].distance < 8.5) {
      const doorId = hits[0].object.userData.doorId;
      const door = villa.interactiveDoors.find((d) => d.id === doorId);
      if (door) door.toggle();
    }
  }
}

canvas.addEventListener('pointerdown', onCanvasPointerDown);
window.addEventListener('pointermove', onPointerMove);
window.addEventListener('pointerup', onPointerUp);

const joystickZone = document.getElementById('mobile-joystick-zone');
const joystickKnob = document.getElementById('mobile-joystick-knob');

if (joystickZone && joystickKnob) {
  let joyCenter = { x: 0, y: 0 };
  const maxRadius = 36;

  joystickZone.addEventListener('pointerdown', (e) => {
    e.stopPropagation();
    const rect = joystickZone.getBoundingClientRect();
    joyCenter = { x: rect.left + rect.width * 0.5, y: rect.top + rect.height * 0.5 };
    appState.walk.joystick.active = true;
    joystickZone.setPointerCapture(e.pointerId);
  });

  joystickZone.addEventListener('pointermove', (e) => {
    if (!appState.walk.joystick.active) return;
    e.stopPropagation();
    const dx = e.clientX - joyCenter.x;
    const dy = e.clientY - joyCenter.y;
    const dist = Math.min(Math.hypot(dx, dy), maxRadius);
    const angle = Math.atan2(dy, dx);
    const kx = Math.cos(angle) * dist;
    const ky = Math.sin(angle) * dist;

    joystickKnob.style.transform = `translate3d(${kx}px, ${ky}px, 0)`;
    appState.walk.joystick.x = kx / maxRadius;
    appState.walk.joystick.y = ky / maxRadius;
  });

  const resetJoystick = () => {
    appState.walk.joystick.active = false;
    appState.walk.joystick.x = 0;
    appState.walk.joystick.y = 0;
    joystickKnob.style.transform = 'translate3d(0px, 0px, 0)';
  };
  joystickZone.addEventListener('pointerup', resetJoystick);
  joystickZone.addEventListener('pointercancel', resetJoystick);
}

function onResize() {
  if (renderer.xr.isPresenting) return;
  syncScrollStateToWindow();
  const w = window.innerWidth;
  const h = window.innerHeight;
  const wasMobile = appState.isMobile;
  appState.isMobile = w <= 900;

  camera.aspect = w / h;
  camera.updateProjectionMatrix();
  renderer.setPixelRatio(Math.min(window.devicePixelRatio, appState.isMobile ? 1.4 : 2.0));
  renderer.setSize(w, h);
  composer.setSize(w, h);
  gtaoPass.setSize(w, h);
  gtaoPass.enabled = !appState.isMobile;

  if (wasMobile !== appState.isMobile) {
    buildCameraSegmentCurves();
  }
  if (appState.mode === 'scroll') {
    applyScrollCameraAtProgress(appState.smoothScrollProgress);
  }
}

window.addEventListener('resize', onResize);

// ============================================================================
// 8B. WEBXR VR VIEWING, CONTROLLERS & SMOOTH HEADSET TRAVERSAL
// ============================================================================
const vrButtonSlot = document.getElementById('vr-button-slot');
const vrButton = VRButton.createButton(renderer, {
  optionalFeatures: ['local-floor', 'bounded-floor', 'hand-tracking']
});
vrButton.classList.add('vr-dock-btn');
if (vrButtonSlot) {
  vrButtonSlot.appendChild(vrButton);
} else {
  document.body.appendChild(vrButton);
}

if ('xr' in navigator && navigator.xr?.isSessionSupported) {
  navigator.xr
    .isSessionSupported('immersive-vr')
    .then((supported) => {
      appState.vr.supported = Boolean(supported);
      if (vrButtonSlot) {
        vrButtonSlot.classList.toggle('vr-supported', supported);
        vrButtonSlot.classList.toggle('vr-fallback', !supported);
      }
      vrButton.title = supported
        ? 'Entrar en VR · Thumbstick: caminar · Gatillo: abrir puertas · Grip: cambiar luz/materiales'
        : 'WebXR listo (requiere visor VR sobre localhost o HTTPS)';
    })
    .catch(() => {
      appState.vr.supported = false;
    });
} else {
  vrButton.title = window.isSecureContext
    ? 'WebXR listo (abre en un navegador compatible con visor VR)'
    : 'WebXR requiere contexto seguro (HTTPS o localhost)';
}

// Lightweight open-source VR controller pointers attached to cameraRig
const vrControllersGroup = new THREE.Group();
vrControllersGroup.name = 'VRControllersGroup';
vrControllersGroup.visible = false;
cameraRig.add(vrControllersGroup);

const _vrTempMatrix = new THREE.Matrix4();
const _vrRaycaster = new THREE.Raycaster();
const _vrForward = new THREE.Vector3();
const _vrRight = new THREE.Vector3();
const _vrHeadWorld = new THREE.Vector3();
const _vrCandidate = new THREE.Vector3();
const _vrLookTarget = new THREE.Vector3();
const _vrLightingOrder = Object.keys(LIGHTING_PRESETS);
const _vrPaletteOrder = Object.keys(MATERIAL_PALETTES);

function createVRController(index) {
  const controller = renderer.xr.getController(index);
  controller.userData.handedness = index === 0 ? 'left' : 'right';

  const rayGeo = new THREE.BufferGeometry().setFromPoints([
    new THREE.Vector3(0, 0, 0),
    new THREE.Vector3(0, 0, -3.5)
  ]);
  const rayMat = new THREE.LineBasicMaterial({
    color: 0xd4a359,
    transparent: true,
    opacity: 0.72
  });
  const rayLine = new THREE.Line(rayGeo, rayMat);
  controller.add(rayLine);

  const gripMesh = new THREE.Mesh(
    new THREE.CylinderGeometry(0.016, 0.02, 0.11, 10),
    new THREE.MeshStandardMaterial({ color: 0x1c2026, roughness: 0.5, metalness: 0.4 })
  );
  gripMesh.rotation.x = Math.PI * 0.42;
  gripMesh.position.set(0, -0.02, 0.03);
  controller.add(gripMesh);

  controller.addEventListener('connected', (event) => {
    controller.userData.handedness = event.data?.handedness || controller.userData.handedness;
    rayLine.visible = true;
  });

  controller.addEventListener('disconnected', () => {
    rayLine.visible = false;
  });

  // Trigger toggles pointed interactive door (or nearest door within 2.4m)
  controller.addEventListener('selectstart', () => {
    if (!renderer.xr.isPresenting) {
      controller.updateMatrix();
      controller.updateMatrixWorld(true);
    }
    _vrTempMatrix.identity().extractRotation(controller.matrixWorld);
    _vrRaycaster.ray.origin.setFromMatrixPosition(controller.matrixWorld);
    _vrRaycaster.ray.direction.set(0, 0, -1).applyMatrix4(_vrTempMatrix);

    const doorMeshes = villa.interactiveDoors.map((d) => d.pivot || d.leafMesh).filter(Boolean);
    const hits = _vrRaycaster.intersectObjects(doorMeshes, true);
    if (hits.length > 0 && hits[0].distance < 6.5) {
      const door = villa.interactiveDoors.find((d) => d.id === hits[0].object.userData.doorId);
      if (door) {
        door.toggle();
        return;
      }
    }

    const activeCamera = renderer.xr.isPresenting ? renderer.xr.getCamera() : camera;
    activeCamera.updateMatrixWorld(true);
    activeCamera.getWorldPosition(_vrHeadWorld);
    let closestDoor = null;
    let minDist = 2.4;
    for (const door of villa.interactiveDoors) {
      const dist = Math.hypot(_vrHeadWorld.x - door.x, _vrHeadWorld.z - door.z);
      if (dist < minDist) {
        minDist = dist;
        closestDoor = door;
      }
    }
    if (closestDoor) closestDoor.toggle();
  });

  // Grip button cycles lighting preset (left) or material palette (right) live inside VR
  controller.addEventListener('squeezestart', () => {
    if (controller.userData.handedness === 'left') {
      const nextIdx = (_vrLightingOrder.indexOf(appState.lightingPreset) + 1) % _vrLightingOrder.length;
      setLightingPreset(_vrLightingOrder[nextIdx], true);
    } else {
      const nextIdx = (_vrPaletteOrder.indexOf(appState.materialPalette) + 1) % _vrPaletteOrder.length;
      setMaterialStyle(_vrPaletteOrder[nextIdx], true);
    }
  });

  vrControllersGroup.add(controller);
  return controller;
}

createVRController(0);
createVRController(1);

function handleVRTraversal(delta, sessionOverride = null) {
  const session = sessionOverride || renderer.xr.getSession();
  if (!session) return;

  const sources = Array.from(session.inputSources || []);
  const hasLeftController = sources.some((s) => s.handedness === 'left' && s.gamepad?.axes?.length >= 2);
  let snapTurnAxisActive = false;

  const activeCamera = renderer.xr.isPresenting ? renderer.xr.getCamera() : camera;
  activeCamera.getWorldDirection(_vrForward);
  _vrForward.y = 0;
  if (_vrForward.lengthSq() < 1e-6) {
    _vrForward.set(0, 0, -1);
  } else {
    _vrForward.normalize();
  }
  _vrRight.crossVectors(_vrForward, THREE.Object3D.DEFAULT_UP).normalize();

  for (const source of sources) {
    const axes = source.gamepad?.axes;
    if (!axes || axes.length < 2) continue;

    const rawX = axes.length >= 4 ? axes[2] : axes[0];
    const rawY = axes.length >= 4 ? axes[3] : axes[1];
    const strafe = Math.abs(rawX) > 0.15 ? rawX : 0;
    const walk = Math.abs(rawY) > 0.15 ? rawY : 0;

    // Right thumbstick X provides comfortable discrete snap-turning when using dual VR controllers
    if (hasLeftController && source.handedness === 'right') {
      if (Math.abs(rawX) > 0.65) {
        snapTurnAxisActive = true;
        if (appState.vr.snapTurnReady) {
          cameraRig.rotation.y -= Math.sign(rawX) * appState.vr.snapTurnAngle;
          appState.vr.snapTurnReady = false;
        }
      } else if (Math.abs(rawX) > 0.25) {
        snapTurnAxisActive = true;
      }

      if (!walk) continue;
    }

    if (!strafe && !walk) continue;

    const triggerPressed = Boolean(source.gamepad.buttons?.[0]?.pressed);
    const speed = triggerPressed ? appState.vr.sprintSpeed : appState.vr.moveSpeed;
    const moveX = (hasLeftController && source.handedness === 'right') ? 0 : strafe;

    activeCamera.getWorldPosition(_vrHeadWorld);
    _vrCandidate.set(_vrHeadWorld.x, WORLD_CONFIG.eyeHeight, _vrHeadWorld.z);
    _vrCandidate.addScaledVector(_vrForward, -walk * speed * delta);
    _vrCandidate.addScaledVector(_vrRight, moveX * speed * delta);

    checkAndResolveCollisions(_vrCandidate);

    cameraRig.position.x += _vrCandidate.x - _vrHeadWorld.x;
    cameraRig.position.z += _vrCandidate.z - _vrHeadWorld.z;
    appState.walk.position.set(_vrCandidate.x, WORLD_CONFIG.eyeHeight, _vrCandidate.z);
  }

  if (!snapTurnAxisActive) {
    appState.vr.snapTurnReady = true;
  }
}

renderer.xr.addEventListener('sessionstart', () => {
  appState.vr.preSessionState = {
    mode: appState.mode,
    camPos: camera.position.clone(),
    camQuat: camera.quaternion.clone(),
    fov: camera.fov,
    dollhouseLevel: appState.dollhouseLevel
  };

  gsap.killTweensOf(camera.position);
  gsap.killTweensOf(orbitControls.target);
  orbitControls.enabled = false;
  villa.setDollhouseLevel('roof');

  let spawnX = -2.35;
  let spawnZ = -4.6;
  let spawnYaw = Math.PI;

  if (appState.mode === 'walk' || appState.mode === 'autotour') {
    spawnX = appState.walk.position.x;
    spawnZ = appState.walk.position.z;
    spawnYaw = appState.walk.yaw;
  } else if (
    appState.mode === 'scroll' &&
    appState.activeChapterIndex >= 2 &&
    appState.activeChapterIndex <= 8
  ) {
    const ch = SCROLL_CHAPTERS[appState.activeChapterIndex];
    spawnX = camera.position.x;
    spawnZ = camera.position.z;
    if (ch?.camera?.target) {
      _vrLookTarget.set(...ch.camera.target);
      spawnYaw = Math.atan2(-( _vrLookTarget.x - spawnX), -(_vrLookTarget.z - spawnZ));
    }
  }

  _vrCandidate.set(spawnX, WORLD_CONFIG.eyeHeight, spawnZ);
  checkAndResolveCollisions(_vrCandidate);

  cameraRig.position.set(_vrCandidate.x, 0, _vrCandidate.z);
  cameraRig.rotation.set(0, spawnYaw, 0);
  camera.position.set(0, 0, 0);
  camera.quaternion.identity();

  appState.walk.position.set(_vrCandidate.x, WORLD_CONFIG.eyeHeight, _vrCandidate.z);
  vrControllersGroup.visible = true;
  appState.vr.active = true;
  document.body.classList.add('vr-mode-active');
});

renderer.xr.addEventListener('sessionend', () => {
  const lastX = appState.walk.position.x;
  const lastZ = appState.walk.position.z;
  const lastYaw = cameraRig.rotation.y;

  vrControllersGroup.visible = false;
  cameraRig.position.set(0, 0, 0);
  cameraRig.rotation.set(0, 0, 0);
  appState.vr.active = false;
  document.body.classList.remove('vr-mode-active');

  const w = window.innerWidth;
  const h = window.innerHeight;
  camera.aspect = w / h;
  camera.updateProjectionMatrix();
  renderer.setSize(w, h);
  composer.setSize(w, h);
  gtaoPass.setSize(w, h);

  const prev = appState.vr.preSessionState;
  if (prev) {
    if (prev.mode === 'scroll') {
      applyScrollCameraAtProgress(appState.smoothScrollProgress);
    } else if (prev.mode === 'walk') {
      appState.walk.position.set(lastX, WORLD_CONFIG.eyeHeight, lastZ);
      appState.walk.yaw = lastYaw;
      camera.position.copy(appState.walk.position);
      camera.quaternion.setFromEuler(new THREE.Euler(appState.walk.pitch, lastYaw, 0, 'YXZ'));
      camera.fov = prev.fov;
      camera.updateProjectionMatrix();
    } else if (prev.mode === 'dollhouse') {
      villa.setDollhouseLevel(prev.dollhouseLevel || 'no-roof');
      camera.position.copy(prev.camPos);
      camera.quaternion.copy(prev.camQuat);
      orbitControls.enabled = true;
    } else if (prev.mode === 'autotour') {
      camera.position.copy(prev.camPos);
      camera.quaternion.copy(prev.camQuat);
    }
    appState.vr.preSessionState = null;
  }
});

// ============================================================================
// 9. MAIN ANIMATION LOOP (setAnimationLoop required by WebXR)
// ============================================================================
const clock = new THREE.Clock();
const _autoPos = new THREE.Vector3();
const _autoLook = new THREE.Vector3();

function animate() {
  const isPresentingVR = renderer.xr.isPresenting;
  if (document.hidden && !isPresentingVR) return;

  const now = performance.now();
  const frameDeltaMs = Math.max(0, Math.min(now - lastFrameStamp, 250));
  lastFrameStamp = now;
  frameRingSum -= frameDeltaRing[frameRingIdx];
  frameDeltaRing[frameRingIdx] = frameDeltaMs;
  frameRingSum += frameDeltaMs;
  frameRingIdx = (frameRingIdx + 1) % FRAME_WINDOW;
  if (frameRingCount < FRAME_WINDOW) frameRingCount++;
  villaMetrics.frameMs = Number(frameDeltaMs.toFixed(2));
  villaMetrics.avgFrameMs = Number((frameRingSum / frameRingCount).toFixed(2));

  const dt = Math.min(clock.getDelta(), 1 / 30);
  const elapsed = clock.getElapsedTime();

  if (villa.poolWaterMaterial) {
    villa.poolWaterMaterial.uniforms.uTime.value = elapsed;
  }

  if (isPresentingVR) {
    handleVRTraversal(dt);
    renderer.render(scene, camera);
    recordRenderMetrics(renderer, 'xr');
    return;
  }

  let wroteWheelScrollThisFrame = false;
  if (appState.mode === 'scroll') {
    if (!isPresentingVR && !appState.reducedMotion && scrollState.isWheelActive) {
      const diff = scrollState.targetY - scrollState.currentY;
      if (Math.abs(diff) <= 0.25) {
        scrollState.currentY = scrollState.targetY;
        scrollState.isWheelActive = false;
      } else {
        const alpha = 1 - Math.exp(-SCROLL_DAMPING * dt);
        const rawStep = diff * alpha;
        const maxFrameStep = MAX_SCROLL_SPEED_PX * dt;
        const clampedStep = THREE.MathUtils.clamp(rawStep, -maxFrameStep, maxFrameStep);
        scrollState.currentY += clampedStep;
      }
      recordProgrammaticScrollWrite(scrollState.currentY, now);
      wroteWheelScrollThisFrame = true;
      window.scrollTo({ top: scrollState.currentY, behavior: 'instant' });
      const chapterFloat = getChapterFloatFromScrollY(scrollState.currentY);
      const normProgress = chapterFloat / (SCROLL_CHAPTERS.length - 1);
      appState.scrollProgress = normProgress;
      appState.smoothScrollProgress = chapterFloat;
      applyScrollCameraAtProgress(chapterFloat);
      updateActiveChapterUI(Math.round(chapterFloat), normProgress);
    }

    appState.pointerParallax.x += (appState.pointerParallax.targetX - appState.pointerParallax.x) * 0.08;
    appState.pointerParallax.y += (appState.pointerParallax.targetY - appState.pointerParallax.y) * 0.08;
    applyScrollCameraAtProgress(appState.smoothScrollProgress);
  } else if (appState.mode === 'walk') {
    updateFirstPersonWalk(dt);
    renderMinimap();
  } else if (appState.mode === 'dollhouse') {
    orbitControls.update();
    updateDollhouseLabels();
    renderMinimap();
  } else if (appState.mode === 'autotour') {
    if (appState.autoTour.playing) {
      appState.autoTour.progress = (appState.autoTour.progress + dt * appState.autoTour.speed) % 1;
      const t = appState.autoTour.progress;
      const lookT = (t + 0.035) % 1;
      autoTourCurve.getPointAt(t, _autoPos);
      autoTourCurve.getPointAt(lookT, _autoLook);
      _autoLook.y = 1.56;
      camera.position.lerp(_autoPos, 0.12);
      camera.lookAt(_autoLook);
      appState.walk.position.copy(camera.position);
    }
    renderMinimap();
  }

  composer.render();
  if (wroteWheelScrollThisFrame && scrollState.isWheelActive) {
    scrollState.lastWriteTime = performance.now();
  }
}

renderer.setAnimationLoop(animate);

let isDisposed = false;

export function disposeApp() {
  if (isDisposed) return;
  isDisposed = true;

  renderer.setAnimationLoop(null);
  ScrollTrigger.getAll().forEach((st) => st.kill());
  gsap.globalTimeline.clear();

  window.removeEventListener('wheel', onWheel);
  window.removeEventListener('scroll', onNativeScroll);
  window.removeEventListener('touchstart', onTouchStartScrollSync);
  window.removeEventListener('keydown', onKeyDown);
  window.removeEventListener('keyup', onKeyUp);
  canvas.removeEventListener('pointerdown', onCanvasPointerDown);
  window.removeEventListener('pointermove', onPointerMove);
  window.removeEventListener('pointerup', onPointerUp);
  window.removeEventListener('resize', onResize);
  window.removeEventListener('pagehide', onPageHide);
  orbitControls.dispose();

  villa.dispose();
  disposeMaterialLibrary(materials);

  skyMaterial.dispose();
  skyDome.geometry.dispose();
  sky.material.dispose();
  sky.geometry.dispose();
  sunLight.shadow?.map?.dispose();
  for (const rt of envMapCache.values()) {
    rt.dispose();
  }
  envMapCache.clear();
  scene.environment = null;

  const remainingGeos = new Set();
  const remainingMats = new Set();
  scene.traverse((obj) => {
    if (obj.geometry) remainingGeos.add(obj.geometry);
    if (obj.material) {
      if (Array.isArray(obj.material)) obj.material.forEach((m) => remainingMats.add(m));
      else remainingMats.add(obj.material);
    }
  });
  for (const g of remainingGeos) g.dispose();
  for (const m of remainingMats) m.dispose();

  gtaoPass.dispose();
  bloomPass.dispose();
  outputPass.dispose();
  composer.dispose();
  renderer.dispose();
}

function onPageHide(event) {
  if (!event.persisted) {
    disposeApp();
  }
}
window.addEventListener('pagehide', onPageHide);

window.__VILLA_PINAR__ = {
  appState,
  scene,
  camera,
  cameraRig,
  renderer,
  vrButton,
  handleVRTraversal,
  gtaoPass,
  villa,
  materials,
  setLightingPreset,
  setMaterialStyle,
  enterInteractiveTour,
  exitInteractiveTour,
  teleportToRoom,
  applyScrollCameraAtProgress,
  getSceneStats,
  getRenderStats: getSceneStats,
  dispose: disposeApp
};

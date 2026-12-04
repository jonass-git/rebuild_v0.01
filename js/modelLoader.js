/**
 * VILLA PINAR — Async glTF/GLB Model Loader, Normalizer & Instancing Utility
 * Handles singleton GLTFLoader + DRACOLoader, metric normalization & grounding,
 * finite uv/uv1 + aoMap.channel=1 enforcement, single-pass alpha conversion, and clean disposal.
 */

import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { DRACOLoader } from 'three/addons/loaders/DRACOLoader.js';

const DRACO_DECODER_PATH = 'https://cdn.jsdelivr.net/npm/three@0.187.0/examples/jsm/libs/draco/gltf/';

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
  'clearcoatRoughnessMap',
  'sheenColorMap',
  'sheenRoughnessMap',
  'specularIntensityMap',
  'specularColorMap',
  'transmissionMap',
  'thicknessMap',
  'iridescenceMap',
  'iridescenceThicknessMap',
  'anisotropyMap'
];

let singletonLoader = null;
let singletonDraco = null;
const assetCache = new Map();
const resolvedTemplates = new Set();
let cacheGeneration = 0;

function getGltfLoader() {
  if (!singletonLoader) {
    singletonDraco = new DRACOLoader();
    singletonDraco.setDecoderPath(DRACO_DECODER_PATH);
    singletonLoader = new GLTFLoader();
    singletonLoader.setDRACOLoader(singletonDraco);
  }
  return singletonLoader;
}

function resolveAssetUrl(url) {
  if (/^(https?:|blob:|data:)/i.test(url)) return url;
  if (typeof globalThis.location?.href === 'string') {
    return new URL(url, globalThis.location.href).href;
  }
  return url;
}

function isFiniteUv2(attr, expectedCount) {
  if (!attr || attr.itemSize !== 2 || attr.count !== expectedCount) return false;
  const arr = attr.array;
  for (let i = 0; i < arr.length; i++) {
    if (!Number.isFinite(arr[i])) return false;
  }
  return true;
}

function sanitizeOrCreateUv2(attr, count) {
  if (attr && attr.itemSize === 2 && attr.count === count) {
    const arr = new Float32Array(attr.array.length);
    for (let i = 0; i < arr.length; i++) {
      arr[i] = Number.isFinite(attr.array[i]) ? attr.array[i] : 0;
    }
    return new THREE.BufferAttribute(arr, 2);
  }
  return new THREE.BufferAttribute(new Float32Array(count * 2), 2);
}

function ensureGeometryUvs(geometry) {
  if (!geometry?.isBufferGeometry) return;
  const pos = geometry.attributes?.position;
  if (!pos) return;
  const count = pos.count;

  if (!isFiniteUv2(geometry.attributes.uv, count)) {
    geometry.setAttribute('uv', sanitizeOrCreateUv2(geometry.attributes.uv, count));
  }

  if (!isFiniteUv2(geometry.attributes.uv1, count)) {
    const existingUv1 = geometry.attributes.uv1;
    if (existingUv1 && existingUv1.itemSize === 2 && existingUv1.count === count) {
      geometry.setAttribute('uv1', sanitizeOrCreateUv2(existingUv1, count));
    } else {
      geometry.setAttribute('uv1', geometry.attributes.uv.clone());
    }
  }
}

function configureMaterial(mat, { envMapIntensity, preserveTransmission = false } = {}) {
  if (!mat?.isMaterial) return;
  if (envMapIntensity !== undefined && 'envMapIntensity' in mat) {
    mat.envMapIntensity = envMapIntensity;
  }
  if (mat.aoMap) {
    mat.aoMap.channel = 1;
  }
  if (!preserveTransmission && typeof mat.transmission === 'number' && mat.transmission > 0) {
    mat.transmission = 0;
    mat.transparent = true;
    mat.opacity = Math.min(mat.opacity || 1, 0.35);
    mat.depthWrite = false;
  }
  mat.needsUpdate = true;
}

function cloneSceneWithMaterials(sceneRoot) {
  const cloned = sceneRoot.clone(true);
  const materialClones = new Map();

  cloned.traverse((obj) => {
    if (!obj.isMesh || !obj.material) return;
    if (Array.isArray(obj.material)) {
      obj.material = obj.material.map((m) => {
        if (!m) return m;
        if (!materialClones.has(m)) materialClones.set(m, m.clone());
        return materialClones.get(m);
      });
    } else {
      const m = obj.material;
      if (!materialClones.has(m)) materialClones.set(m, m.clone());
      obj.material = materialClones.get(m);
    }
  });

  return cloned;
}

function sliceIndexedGeometryForGroup(geometry, group) {
  const idx = geometry.index;
  const sliced = geometry.clone();
  if (idx) {
    const subIdx = idx.array.slice(group.start, group.start + group.count);
    sliced.setIndex(new THREE.BufferAttribute(subIdx, 1));
  } else {
    sliced.setDrawRange(group.start, group.count);
  }
  sliced.clearGroups();
  return sliced;
}

function collectObjectDisposables(root, registry) {
  if (!root?.isObject3D) return;
  root.traverse((obj) => {
    if (obj.isInstancedMesh) {
      registry.instancedMeshes.add(obj);
    }
    if (obj.geometry?.isBufferGeometry) {
      registry.geometries.add(obj.geometry);
    }
    if (obj.material) {
      const mats = Array.isArray(obj.material) ? obj.material : [obj.material];
      for (const mat of mats) {
        if (!mat?.isMaterial) continue;
        registry.materials.add(mat);
        for (const slot of TEXTURE_SLOTS) {
          if (mat[slot]?.isTexture) {
            registry.textures.add(mat[slot]);
          }
        }
      }
    }
  });
}

function disposeObjectTree(root) {
  const reg = {
    geometries: new Set(),
    materials: new Set(),
    textures: new Set(),
    instancedMeshes: new Set()
  };
  collectObjectDisposables(root, reg);
  for (const im of reg.instancedMeshes) im.dispose();
  for (const geo of reg.geometries) geo.dispose();
  for (const tex of reg.textures) tex.dispose();
  for (const mat of reg.materials) mat.dispose();
}

function computeVertexBox3(root) {
  root.updateMatrixWorld(true);
  const box = new THREE.Box3();
  const v = new THREE.Vector3();
  let hasVertex = false;

  root.traverse((obj) => {
    if (!obj.isMesh) return;
    const pos = obj.geometry?.attributes?.position;
    if (!pos || pos.count === 0) return;
    const m = obj.matrixWorld;
    for (let i = 0; i < pos.count; i++) {
      v.fromBufferAttribute(pos, i).applyMatrix4(m);
      if (!Number.isFinite(v.x) || !Number.isFinite(v.y) || !Number.isFinite(v.z)) continue;
      box.expandByPoint(v);
      hasVertex = true;
    }
  });

  return hasVertex ? box : new THREE.Box3().setFromObject(root);
}

/**
 * Uniformly scale, center X/Z at 0, ground bottom at groundY, and normalize UVs & materials.
 */
export function normalizeAndGroundModel(root, options = {}) {
  const {
    targetHeight,
    targetLength,
    targetWidth,
    groundY = 0,
    envMapIntensity = 0.65,
    castShadow = true,
    receiveShadow = true,
    preserveTransmission = false
  } = options;

  const rawBox = computeVertexBox3(root);
  const size = new THREE.Vector3();
  rawBox.getSize(size);

  let scale = 1;
  if (Number.isFinite(targetHeight) && targetHeight > 0 && size.y > 1e-6) {
    scale = targetHeight / size.y;
  } else if (Number.isFinite(targetLength) && targetLength > 0 && Math.max(size.x, size.z) > 1e-6) {
    scale = targetLength / Math.max(size.x, size.z);
  } else if (Number.isFinite(targetWidth) && targetWidth > 0 && size.x > 1e-6) {
    scale = targetWidth / size.x;
  }

  if (scale !== 1) {
    root.scale.multiplyScalar(scale);
  }

  const scaledBox = computeVertexBox3(root);
  const center = new THREE.Vector3();
  scaledBox.getCenter(center);

  root.position.x -= center.x;
  root.position.z -= center.z;
  root.position.y += groundY - scaledBox.min.y;

  root.userData.groundedBox = computeVertexBox3(root);

  root.traverse((obj) => {
    if (!obj.isMesh) return;
    obj.castShadow = castShadow;
    obj.receiveShadow = receiveShadow;
    ensureGeometryUvs(obj.geometry);
    if (obj.material) {
      const mats = Array.isArray(obj.material) ? obj.material : [obj.material];
      for (const mat of mats) {
        configureMaterial(mat, { envMapIntensity, preserveTransmission });
      }
    }
  });

  return root;
}

/**
 * Load and cache a glTF/GLB asset, returning a freshly cloned scene group.
 */
export async function loadModel(url, normalizeOptions = null) {
  const resolvedUrl = resolveAssetUrl(url);
  const gen = cacheGeneration;

  let gltfPromise = assetCache.get(resolvedUrl);
  if (!gltfPromise) {
    const loader = getGltfLoader();
    gltfPromise = loader.loadAsync(resolvedUrl).then(
      (gltf) => {
        if (gen !== cacheGeneration) {
          disposeObjectTree(gltf.scene);
        } else {
          resolvedTemplates.add(gltf.scene);
        }
        return gltf;
      },
      (err) => {
        if (assetCache.get(resolvedUrl) === gltfPromise) {
          assetCache.delete(resolvedUrl);
        }
        throw err;
      }
    );
    assetCache.set(resolvedUrl, gltfPromise);
  }

  const gltf = await gltfPromise;
  const clone = cloneSceneWithMaterials(gltf.scene);
  if (normalizeOptions) {
    normalizeAndGroundModel(clone, normalizeOptions);
  }
  return clone;
}

/**
 * Extract (geometry, material, localMatrix) tuples relative to root's parent frame
 * so InstancedMesh preserves root's normalized scale and grounded base.
 */
export function extractInstancingParts(root) {
  root.updateMatrixWorld(true);
  const parentInv = root.parent ? root.parent.matrixWorld.clone().invert() : null;
  const parts = [];

  root.traverse((obj) => {
    if (!obj.isMesh || !obj.geometry || !obj.material) return;
    ensureGeometryUvs(obj.geometry);

    const localMatrix = parentInv
      ? parentInv.clone().multiply(obj.matrixWorld)
      : obj.matrixWorld.clone();

    if (Array.isArray(obj.material)) {
      const mats = obj.material;
      for (const mat of mats) {
        configureMaterial(mat);
      }
      if (mats.length === 1) {
        parts.push({ geometry: obj.geometry, material: mats[0], localMatrix });
      } else if (obj.geometry.groups?.length > 0) {
        for (const group of obj.geometry.groups) {
          const mat = mats[group.materialIndex ?? 0];
          if (!mat) continue;
          const subGeo = sliceIndexedGeometryForGroup(obj.geometry, group);
          ensureGeometryUvs(subGeo);
          parts.push({ geometry: subGeo, material: mat, localMatrix: localMatrix.clone() });
        }
      } else if (mats[0]) {
        parts.push({ geometry: obj.geometry, material: mats[0], localMatrix });
      }
    } else {
      configureMaterial(obj.material);
      parts.push({ geometry: obj.geometry, material: obj.material, localMatrix });
    }
  });

  return parts;
}

/**
 * Load a glTF/GLB once, normalize/ground it, and extract InstancedMesh-ready parts.
 */
export async function loadInstancedModelParts(url, normalizeOptions = {}) {
  const root = await loadModel(url, normalizeOptions);
  return extractInstancingParts(root);
}

/**
 * Register all unique geometries, materials, textures, and InstancedMeshes for disposal.
 */
export function collectAssetDisposables(objectOrParts, registry) {
  if (!objectOrParts || !registry) return registry;
  registry.geometries ??= new Set();
  registry.materials ??= new Set();
  registry.textures ??= new Set();
  registry.instancedMeshes ??= new Set();

  if (Array.isArray(objectOrParts)) {
    for (const item of objectOrParts) {
      if (!item) continue;
      if (item.isObject3D) {
        collectObjectDisposables(item, registry);
      } else {
        if (item.geometry?.isBufferGeometry) {
          registry.geometries.add(item.geometry);
        }
        if (item.material) {
          const mats = Array.isArray(item.material) ? item.material : [item.material];
          for (const mat of mats) {
            if (!mat?.isMaterial) continue;
            registry.materials.add(mat);
            for (const slot of TEXTURE_SLOTS) {
              if (mat[slot]?.isTexture) {
                registry.textures.add(mat[slot]);
              }
            }
          }
        }
      }
    }
    return registry;
  }

  collectObjectDisposables(objectOrParts, registry);
  return registry;
}

/**
 * Clear assetCache and dispose all cached glTF template geometries, materials, and textures.
 */
export function disposeModelCache() {
  cacheGeneration += 1;
  assetCache.clear();
  for (const templateScene of resolvedTemplates) {
    disposeObjectTree(templateScene);
  }
  resolvedTemplates.clear();
  if (singletonDraco) {
    singletonDraco.dispose();
    singletonDraco = null;
  }
  singletonLoader = null;
}

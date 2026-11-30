/**
 * VILLA PINAR — 1:1 Scale (1 unit = 1 meter) Architectural, Interior & Landscape Builder
 * Faithfully reconstructed from ./fotos-casa/ floor plan, photos & walkthrough video.
 */

import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import gsap from 'gsap';
import { createPoolWaterMaterial } from './materials.js';

export function buildVillaPinar(scene, materials) {
  const root = new THREE.Group();
  root.name = 'VillaPinarRoot';

  const architectureGroup = new THREE.Group();
  architectureGroup.name = 'Architecture';

  const roofGroup = new THREE.Group();
  roofGroup.name = 'RoofAndCeilings';

  const upperWallGroup = new THREE.Group();
  upperWallGroup.name = 'UpperWalls';

  const furnitureGroup = new THREE.Group();
  furnitureGroup.name = 'FurnitureAndDecor';

  const exteriorGroup = new THREE.Group();
  exteriorGroup.name = 'ExteriorAndPineForest';

  const practicalLights = [];
  const poolLights = [];
  const colliders = [];
  const interactiveDoors = [];
  const aoExcludeMeshes = [];
  const curtainSpecs = [];
  const instancedExcludes = new Set();

  root.add(architectureGroup, roofGroup, upperWallGroup, furnitureGroup, exteriorGroup);
  scene.add(root);

  function ensureUv1(geo) {
    if (geo?.attributes?.uv && !geo.attributes.uv1) {
      geo.setAttribute('uv1', geo.attributes.uv);
    }
    return geo;
  }

  function applyBoxUVs(geo, w, h, d, wx, wy, wz, mat, opts = {}) {
    if (!geo?.attributes?.uv || opts.preserveUV) {
      return ensureUv1(geo);
    }

    const pos = geo.attributes.position;
    const norm = geo.attributes.normal;
    const uv = geo.attributes.uv;
    if (!pos || !norm || !uv) return ensureUv1(geo);

    const uvMode = opts.uvMode || 'auto';

    // Determine projection profile
    const isBoardConcrete = mat === materials.boardConcrete;
    const isWoodFloor = mat === materials.woodFloor;
    const isWoodBeam = mat === materials.woodBeam;
    const isWoodCladding = mat === materials.woodCladding;
    const isWoodWalnut = mat === materials.woodWalnut;
    const isTravertine = mat === materials.travertine;
    const isMarble = mat === materials.veinedMarble;
    const isPlaster = mat === materials.wallPlaster || mat === materials.limewashWall;
    const isConcrete = mat === materials.polishedConcrete || mat === materials.garageCeiling;
    const isPoolTile = mat === materials.poolTile;
    const isCeilingOrFascia = mat === materials.ceilingWhite || mat === materials.roofFascia;
    const isMetal = mat === materials.matteBlackMetal || mat === materials.cabinetMatteDark;
    const isBoucle = mat === materials.boucleSofa;
    const isAccent = mat === materials.accentFabric;
    const isJute = mat === materials.juteRug;
    const isLeather = mat === materials.cognacLeather;
    const isCar = mat === materials.carStealthBlack || mat === materials.carMetallicSilver;
    const isFoliage = mat === materials.pineNeedles || mat === materials.pineShrubLight;

    if (isFoliage) {
      return ensureUv1(geo);
    }

    const useWorldSpace =
      isBoardConcrete ||
      (isWoodFloor && uvMode !== 'door' && uvMode !== 'longAxis') ||
      isWoodCladding ||
      (isTravertine && uvMode !== 'local') ||
      isMarble ||
      isPlaster ||
      isConcrete ||
      isPoolTile ||
      isCeilingOrFascia;

    const ox = useWorldSpace ? wx : 0;
    const oy = useWorldSpace ? wy : 0;
    const oz = useWorldSpace ? wz : 0;

    for (let i = 0; i < pos.count; i++) {
      const px = pos.getX(i) + ox;
      const py = pos.getY(i) + oy;
      const pz = pos.getZ(i) + oz;
      const ax = Math.abs(norm.getX(i));
      const ay = Math.abs(norm.getY(i));
      const az = Math.abs(norm.getZ(i));

      const isTopBottom = ay >= ax && ay >= az;
      const isXFace = !isTopBottom && ax >= az;
      const horiz = isXFace ? pz : px;

      let u = 0;
      let v = 0;

      if (isBoardConcrete) {
        // Rotate 90 deg so vertical concrete-planks texture renders horizontally
        if (isTopBottom) {
          u = pz * 0.85;
          v = px * 0.40;
        } else {
          u = py * 0.85;
          v = horiz * 0.40;
        }
      } else if (isWoodFloor) {
        if (uvMode === 'door') {
          if (isTopBottom) {
            u = px * 0.45;
            v = pz * 0.55;
          } else {
            u = py * 0.45;
            v = horiz * 0.55;
          }
        } else if (uvMode === 'longAxis') {
          if (isTopBottom) {
            if (d > w) {
              u = pz * 0.45;
              v = px * 0.55;
            } else {
              u = px * 0.45;
              v = pz * 0.55;
            }
          } else if (h > Math.max(w, d)) {
            u = py * 0.45;
            v = horiz * 0.55;
          } else {
            u = horiz * 0.45;
            v = py * 0.55;
          }
        } else {
          if (isTopBottom) {
            u = px * 0.45;
            v = pz * 0.55;
          } else {
            u = horiz * 0.45;
            v = py * 0.55;
          }
        }
      } else if (isWoodBeam) {
        if (isTopBottom) {
          if (d > w) {
            u = pz * 0.45;
            v = px * 0.55;
          } else {
            u = px * 0.45;
            v = pz * 0.55;
          }
        } else if (h > Math.max(w, d)) {
          u = py * 0.45;
          v = horiz * 0.55;
        } else {
          u = horiz * 0.45;
          v = py * 0.55;
        }
      } else if (isWoodCladding) {
        if (isTopBottom) {
          u = px * 0.65;
          v = pz * 0.45;
        } else {
          u = horiz * 0.65;
          v = py * 0.45;
        }
      } else if (isWoodWalnut) {
        if (isTopBottom) {
          if (d > w) {
            u = px * 0.55;
            v = pz * 0.45;
          } else {
            u = pz * 0.55;
            v = px * 0.45;
          }
        } else {
          u = horiz * 0.55;
          v = py * 0.45;
        }
      } else if (isTravertine) {
        if (isTopBottom) {
          u = px * 0.55;
          v = pz * 0.55;
        } else {
          u = horiz * 0.55;
          v = py * 0.55;
        }
      } else if (isMarble || isPlaster) {
        if (isTopBottom) {
          u = px * 0.45;
          v = pz * 0.45;
        } else {
          u = horiz * 0.45;
          v = py * 0.45;
        }
      } else if (isConcrete) {
        if (isTopBottom) {
          u = px * 0.40;
          v = pz * 0.40;
        } else {
          u = horiz * 0.40;
          v = py * 0.40;
        }
      } else if (isPoolTile) {
        if (isTopBottom) {
          u = px * 0.90;
          v = pz * 0.90;
        } else {
          u = horiz * 0.90;
          v = py * 0.90;
        }
      } else if (isCeilingOrFascia) {
        if (isTopBottom) {
          u = px * 0.60;
          v = pz * 0.60;
        } else {
          u = horiz * 0.60;
          v = py * 0.60;
        }
      } else {
        const scale = isBoucle
          ? 4.0
          : isAccent
          ? 3.5
          : isJute
          ? 3.0
          : isLeather
          ? 2.0
          : isMetal || isCar
          ? 1.0
          : 1.0;
        if (isTopBottom) {
          u = px * scale;
          v = pz * scale;
        } else {
          u = horiz * scale;
          v = py * scale;
        }
      }

      uv.setXY(i, u, v);
    }

    uv.needsUpdate = true;
    return ensureUv1(geo);
  }

  function applyCylinderUVs(geo, rt, rb, h, mat) {
    const uv = geo?.attributes?.uv;
    if (!uv) return ensureUv1(geo);

    const avgR = Math.max(0.01, (rt + rb) * 0.5);
    const circ = 2 * Math.PI * avgR;

    if (mat === materials.woodBeam) {
      // Align pale-oak grain (along U) with vertical cylinder height
      for (let i = 0; i < uv.count; i++) {
        const u = uv.getX(i);
        const v = uv.getY(i);
        uv.setXY(i, v * h * 0.45, u * circ * 0.55);
      }
      uv.needsUpdate = true;
    } else if (mat === materials.travertine) {
      for (let i = 0; i < uv.count; i++) {
        uv.setXY(i, uv.getX(i) * circ * 0.55, uv.getY(i) * h * 0.55);
      }
      uv.needsUpdate = true;
    } else if (mat === materials.sheerCurtain) {
      for (let i = 0; i < uv.count; i++) {
        uv.setXY(i, uv.getX(i) * circ * 2.5, uv.getY(i) * h * 2.5);
      }
      uv.needsUpdate = true;
    } else if (mat === materials.matteBlackMetal || mat === materials.carMetallicSilver) {
      for (let i = 0; i < uv.count; i++) {
        uv.setXY(i, uv.getX(i) * circ, uv.getY(i) * h);
      }
      uv.needsUpdate = true;
    }
    return ensureUv1(geo);
  }

  function addBox(parent, w, h, d, mat, x, y, z, cast = true, receive = true, addCollider = false, uvOpts = undefined) {
    const geo = applyBoxUVs(new THREE.BoxGeometry(w, h, d), w, h, d, x, y, z, mat, uvOpts);
    const mesh = new THREE.Mesh(geo, mat);
    mesh.position.set(x, y, z);
    mesh.castShadow = cast;
    mesh.receiveShadow = receive;
    if (mat === materials.architecturalGlass || mat === materials.sheerCurtain) {
      aoExcludeMeshes.push(mesh);
    }
    parent.add(mesh);

    if (addCollider) {
      colliders.push({
        minX: x - w / 2,
        maxX: x + w / 2,
        minZ: z - d / 2,
        maxZ: z + d / 2
      });
    }
    return mesh;
  }

  function addRoundedBox(parent, w, h, d, r, mat, x, y, z, cast = true, receive = true, addCollider = false, uvOpts = undefined) {
    const geo = applyBoxUVs(new RoundedBoxGeometry(w, h, d, 3, r), w, h, d, x, y, z, mat, uvOpts);
    const mesh = new THREE.Mesh(geo, mat);
    mesh.position.set(x, y, z);
    mesh.castShadow = cast;
    mesh.receiveShadow = receive;
    parent.add(mesh);

    if (addCollider) {
      colliders.push({
        minX: x - w / 2,
        maxX: x + w / 2,
        minZ: z - d / 2,
        maxZ: z + d / 2
      });
    }
    return mesh;
  }

  function addCylinder(parent, rt, rb, h, seg, mat, x, y, z, cast = true, receive = true) {
    const geo = applyCylinderUVs(new THREE.CylinderGeometry(rt, rb, h, seg), rt, rb, h, mat);
    const mesh = new THREE.Mesh(geo, mat);
    mesh.position.set(x, y, z);
    mesh.castShadow = cast;
    mesh.receiveShadow = receive;
    parent.add(mesh);
    return mesh;
  }

  /**
   * Pleated Translucent Linen Curtain helper (batched later into 1 InstancedMesh)
   */
  function buildPleatedCurtain(parent, x, y, z, width, height, axis = 'x') {
    curtainSpecs.push({ parent, x, y, z, width, height, axis });
  }

  /**
   * Wall helper: lower wall (up to 2.38m) + upper wall + oak baseboard
   */
  function buildWall(x1, z1, x2, z2, height = 3.4, thickness = 0.22, mat = materials.wallPlaster, collide = true) {
    const dx = x2 - x1;
    const dz = z2 - z1;
    const len = Math.hypot(dx, dz);
    const cx = (x1 + x2) * 0.5;
    const cz = (z1 + z2) * 0.5;
    const isHorizontal = Math.abs(dx) >= Math.abs(dz);
    const w = isHorizontal ? len : thickness;
    const d = isHorizontal ? thickness : len;

    const splitH = Math.min(2.38, height);
    addBox(architectureGroup, w, splitH, d, mat, cx, splitH * 0.5, cz, true, true, collide);

    if (height > splitH) {
      const topH = height - splitH;
      addBox(upperWallGroup, w, topH, d, mat, cx, splitH + topH * 0.5, cz, true, true, false);
    }

    addBox(architectureGroup, w + 0.012, 0.08, d + 0.012, materials.woodBeam, cx, 0.04, cz, false, true, false);
  }

  /**
   * Floor-to-ceiling Window Wall with black aluminum mullions & optional transom
   */
  function buildGlassWall(x1, z1, x2, z2, height = 3.35, panels = 3, hasTransom = true) {
    const dx = x2 - x1;
    const dz = z2 - z1;
    const len = Math.hypot(dx, dz);
    const cx = (x1 + x2) * 0.5;
    const cz = (z1 + z2) * 0.5;
    const isHorizontal = Math.abs(dx) >= Math.abs(dz);

    const group = new THREE.Group();
    group.position.set(cx, 0, cz);
    if (!isHorizontal) group.rotation.y = Math.PI * 0.5;
    architectureGroup.add(group);

    const frameT = 0.06;
    const transomY = hasTransom ? 2.42 : height;

    addBox(group, len, frameT, 0.09, materials.matteBlackMetal, 0, frameT * 0.5, 0, false, true, false);
    addBox(group, len, frameT, 0.09, materials.matteBlackMetal, 0, height - frameT * 0.5, 0, true, true, false);
    if (hasTransom) {
      addBox(group, len, 0.075, 0.1, materials.matteBlackMetal, 0, transomY, 0, true, true, false);
    }

    for (let i = 0; i <= panels; i++) {
      const px = -len * 0.5 + (i / panels) * len;
      addBox(group, frameT, height, 0.09, materials.matteBlackMetal, px, height * 0.5, 0, true, true, false);
    }

    addBox(group, len - 0.06, height - 0.08, 0.02, materials.architecturalGlass, 0, height * 0.5, 0, false, false, false);

    const w = isHorizontal ? len : 0.14;
    const d = isHorizontal ? 0.14 : len;
    colliders.push({
      minX: cx - w * 0.5,
      maxX: cx + w * 0.5,
      minZ: cz - d * 0.5,
      maxZ: cz + d * 0.5
    });
  }

  /**
   * Interactive Hinged or Sliding Door with Frame, Handles, Collision & Raycast Target
   */
  function buildInteractiveDoor({
    id,
    name,
    x,
    z,
    width = 0.94,
    height = 2.38,
    ceilingH = 3.4,
    axis = 'x',
    type = 'hinge',
    slidingVariant = 'single',
    openSign = 1,
    hingeEnd = 'start',
    initialOpen = false,
    mat = materials.woodFloor
  }) {
    const holder = new THREE.Group();
    holder.position.set(x, 0, z);
    if (axis === 'z') holder.rotation.y = Math.PI * 0.5;
    architectureGroup.add(holder);

    const frameMat = type === 'sliding-glass' ? materials.matteBlackMetal : materials.woodWalnut;
    const isSingleSliding = type === 'sliding-glass' && slidingVariant !== 'telescoping-3';
    const isInteriorHinge = type === 'hinge' && id !== 'door-foyer-main';
    const jambW = isInteriorHinge ? 0.045 : 0.07;
    const leftJambX = isInteriorHinge ? -width * 0.5 + jambW * 0.5 : -width * 0.5 - 0.03;
    const rightJambX = isInteriorHinge ? width * 0.5 - jambW * 0.5 : width * 0.5 + 0.03;
    const topJambW = isInteriorHinge ? width : width + 0.14;
    addBox(holder, jambW, height, 0.24, frameMat, leftJambX, height * 0.5, 0, true, true, false);
    addBox(
      holder,
      jambW,
      height,
      isSingleSliding ? 0.14 : 0.24,
      frameMat,
      rightJambX,
      height * 0.5,
      isSingleSliding ? -0.05 : 0,
      true,
      true,
      false
    );
    addBox(holder, topJambW, 0.07, 0.24, frameMat, 0, height + 0.035, 0, true, true, false);

    if (ceilingH > height + 0.07) {
      const lintelH = ceilingH - (height + 0.07);
      const lintelSpan = isInteriorHinge ? width : width + 0.14;
      const lintelW = axis === 'x' ? lintelSpan : 0.22;
      const lintelD = axis === 'x' ? 0.22 : lintelSpan;
      addBox(
        upperWallGroup,
        lintelW,
        lintelH,
        lintelD,
        type === 'sliding-glass' ? materials.architecturalGlass : materials.wallPlaster,
        x,
        height + 0.07 + lintelH * 0.5,
        z,
        false,
        true,
        false
      );
    }

    const pivot = new THREE.Group();
    let subPivot = null;
    let leafMesh;

    if (type === 'sliding-glass' && slidingVariant === 'telescoping-3') {
      const leafW = 0.735;
      const leafH = height - 0.02;
      const leafCY = height * 0.5;
      const barT = 0.05;
      const buildTelescopingPanel = (parent, cx, cz) => {
        const glass = addBox(
          parent,
          leafW - barT * 2,
          leafH - barT * 2,
          0.028,
          materials.architecturalGlass,
          cx,
          leafCY,
          cz,
          false,
          false,
          false
        );
        addBox(parent, leafW, barT, barT, materials.matteBlackMetal, cx, height - 0.01 - barT * 0.5, cz, true, true, false);
        addBox(parent, leafW, barT, barT, materials.matteBlackMetal, cx, 0.01 + barT * 0.5, cz, true, true, false);
        addBox(parent, barT, leafH - barT * 2, barT, materials.matteBlackMetal, cx - leafW * 0.5 + barT * 0.5, leafCY, cz, true, true, false);
        addBox(parent, barT, leafH - barT * 2, barT, materials.matteBlackMetal, cx + leafW * 0.5 - barT * 0.5, leafCY, cz, true, true, false);
        return glass;
      };

      // Panel 0: Fixed West panel on Track 0 (inside holder)
      buildTelescopingPanel(holder, -0.7275, -0.065);

      // Panel 1: Middle telescoping leaf on Track 1 (inside pivot)
      pivot.position.set(initialOpen ? -0.7275 : 0, 0, 0);
      holder.add(pivot);
      buildTelescopingPanel(pivot, 0, 0);

      // Panel 2: East telescoping leaf on Track 2 (inside subPivot child of pivot)
      subPivot = new THREE.Group();
      subPivot.position.set(initialOpen ? -0.7275 : 0, 0, 0.065);
      pivot.add(subPivot);
      leafMesh = buildTelescopingPanel(subPivot, 0.7275, 0);
      addBox(subPivot, 0.025, 0.36, 0.028, materials.matteBlackMetal, 0.7275 + leafW * 0.36, 1.08, 0.024, false, false, false);

      // Static collider for the fixed/stacked West leaf so open-state walk collisions match the clear opening
      colliders.push({
        minX: x - width * 0.5,
        maxX: x - width * 0.5 + 0.75,
        minZ: z - 0.12,
        maxZ: z + 0.12
      });
    } else if (type === 'sliding-glass') {
      const leafW = width - 0.03;
      const leafH = height - 0.02;
      const leafCY = height * 0.5;
      const barT = 0.05;
      pivot.position.set(0, 0, 0.085);
      holder.add(pivot);

      leafMesh = addBox(pivot, leafW - barT * 2, leafH - barT * 2, 0.03, materials.architecturalGlass, 0, leafCY, 0, false, false, false);
      addBox(pivot, leafW, barT, barT, materials.matteBlackMetal, 0, height - 0.01 - barT * 0.5, 0, true, true, false);
      addBox(pivot, leafW, barT, barT, materials.matteBlackMetal, 0, 0.01 + barT * 0.5, 0, true, true, false);
      addBox(pivot, barT, leafH - barT * 2, barT, materials.matteBlackMetal, -leafW * 0.5 + barT * 0.5, leafCY, 0, true, true, false);
      addBox(pivot, barT, leafH - barT * 2, barT, materials.matteBlackMetal, leafW * 0.5 - barT * 0.5, leafCY, 0, true, true, false);
      addBox(pivot, 0.025, 0.36, 0.028, materials.matteBlackMetal, leafW * 0.40, 1.08, 0.024, false, false, false);

      if (initialOpen) {
        pivot.position.x = width * 0.9;
      }
    } else {
      const hingeSign = hingeEnd === 'end' ? 1 : -1;
      const hingeGap = isInteriorHinge ? 0.012 : 0.015;
      const leafW = isInteriorHinge ? width - jambW * 2 - hingeGap * 2 : width - 0.03;
      const leafBottom = isInteriorHinge ? 0.025 : 0;
      const leafTop = isInteriorHinge ? height - 0.012 : height - 0.01;
      const leafH = leafTop - leafBottom;
      const leafCY = (leafBottom + leafTop) * 0.5;
      const hingeZ = hingeSign * openSign * 0.0275;
      const pivotX = isInteriorHinge
        ? hingeSign * (width * 0.5 - jambW - hingeGap)
        : hingeSign * (width * 0.5 - 0.015);
      pivot.position.set(pivotX, 0, hingeZ);
      holder.add(pivot);

      const doorUvOpts = mat === materials.woodFloor ? { uvMode: 'door' } : undefined;
      leafMesh = addBox(
        pivot,
        leafW,
        leafH,
        0.055,
        mat,
        -hingeSign * leafW * 0.5,
        leafCY,
        -hingeZ,
        true,
        true,
        false,
        doorUvOpts
      );
      addBox(pivot, 0.13, 0.024, 0.14, materials.matteBlackMetal, -hingeSign * (leafW - 0.12), 1.02, -hingeZ, false, false, false);

      if (initialOpen) {
        pivot.rotation.y = openSign * Math.PI * 0.46;
      }
    }

    const colliderBox = {
      id,
      disabled: initialOpen,
      minX: axis === 'x' ? x - width * 0.5 : x - 0.15,
      maxX: axis === 'x' ? x + width * 0.5 : x + 0.15,
      minZ: axis === 'x' ? z - 0.15 : z - width * 0.5,
      maxZ: axis === 'x' ? z + 0.15 : z + width * 0.5
    };
    colliders.push(colliderBox);

    const doorRecord = {
      id,
      name,
      type,
      slidingVariant,
      x,
      z,
      axis,
      width,
      pivot,
      subPivot,
      leafMesh,
      isOpen: initialOpen,
      collider: colliderBox,
      toggle(forceState) {
        const next = typeof forceState === 'boolean' ? forceState : !this.isOpen;
        this.isOpen = next;
        this.collider.disabled = next;
        if (this.type === 'sliding-glass') {
          if (this.slidingVariant === 'telescoping-3' && this.subPivot) {
            gsap.to(this.pivot.position, {
              x: next ? -0.7275 : 0,
              duration: 0.75,
              ease: 'power2.inOut'
            });
            gsap.to(this.subPivot.position, {
              x: next ? -0.7275 : 0,
              duration: 0.75,
              ease: 'power2.inOut'
            });
          } else {
            gsap.to(this.pivot.position, {
              x: next ? this.width * 0.9 : 0,
              duration: 0.75,
              ease: 'power2.inOut'
            });
          }
        } else {
          gsap.to(this.pivot.rotation, {
            y: next ? openSign * Math.PI * 0.46 : 0,
            duration: 0.65,
            ease: 'power2.out'
          });
        }
        return this.isOpen;
      }
    };

    leafMesh.userData.doorId = id;
    pivot.traverse((c) => {
      if (c.isMesh) c.userData.doorId = id;
    });

    interactiveDoors.push(doorRecord);
    return doorRecord;
  }

  // ============================================================================
  // 1. FLOORS, TERRACE & RECESSED 3D SWIMMING POOL BASIN (Zero Lawn Overlap!)
  // ============================================================================
  // Interior Oak Floors
  // Living Room protruding North wing (x: -7.6..-3.6, z: -3.9..0.6)
  addBox(architectureGroup, 4.0, 0.16, 4.5, materials.woodFloor, -5.6, -0.08, -1.65, false, true, false);
  // Dining, Kitchen, Office, Corridor, Master Bedroom, WIC, Bedrooms 2 & 3
  addBox(architectureGroup, 12.2, 0.16, 8.4, materials.woodFloor, 2.5, -0.08, 1.0, false, true, false);
  // Office floor extension West (-7.6..-3.6, z: 0.6..2.65)
  addBox(architectureGroup, 4.0, 0.16, 2.05, materials.woodFloor, -5.6, -0.08, 1.625, false, true, false);

  // Master Bathroom limestone/travertine floor (x: 6.2..8.6, z: -3.2..1.8)
  addBox(architectureGroup, 2.4, 0.17, 5.0, materials.travertine, 7.4, -0.075, -0.7, false, true, false);
  // Bathrooms 2 & 3 travertine floor (x: 1.8..4.6, z: 1.8..5.2)
  addBox(architectureGroup, 2.8, 0.17, 3.4, materials.travertine, 3.2, -0.075, 3.5, false, true, false);
  // South Foyer travertine floor (x: -2.8..-1.4, z: 1.8..5.2)
  addBox(architectureGroup, 1.4, 0.17, 3.4, materials.travertine, -2.1, -0.075, 3.5, false, true, false);
  // Minimalist Garage polished concrete floor (x: -7.7..-2.8, z: 2.65..8.85)
  addBox(architectureGroup, 4.9, 0.18, 6.2, materials.polishedConcrete, -5.25, -0.07, 5.75, false, true, false);

  // Pool Bounds (x: +1.2..+7.8 = 6.6m wide, z: -8.8..-5.3 = 3.5m deep)
  const poolMinX = 1.2, poolMaxX = 7.8, poolMinZ = -8.8, poolMaxZ = -5.3;
  const poolW = poolMaxX - poolMinX; // 6.6m
  const poolD = poolMaxZ - poolMinZ; // 3.5m
  const poolCX = (poolMinX + poolMaxX) * 0.5; // 4.5
  const poolCZ = (poolMinZ + poolMaxZ) * 0.5; // -7.05
  const poolDepth = 1.55;

  // North Travertine Terrace slabs around the pool cutout (never overlapping pool water!)
  // West Terrace slab (x: -5.8..1.2, z: -9.6..-3.2)
  addBox(exteriorGroup, 7.0, 0.16, 6.4, materials.travertine, -2.3, -0.08, -6.4, false, true, false);
  // South-of-Pool strip (x: 1.2..8.6, z: -5.3..-3.2)
  addBox(exteriorGroup, 7.4, 0.16, 2.1, materials.travertine, 4.9, -0.08, -4.25, false, true, false);
  // North-of-Pool strip (x: 1.2..8.6, z: -9.6..-8.8)
  addBox(exteriorGroup, 7.4, 0.16, 0.8, materials.travertine, 4.9, -0.08, -9.2, false, true, false);
  // East-of-Pool strip (x: 7.8..8.6, z: -8.8..-5.3)
  addBox(exteriorGroup, 0.8, 0.16, 3.5, materials.travertine, 8.2, -0.08, -7.05, false, true, false);
  // Small North-West porch transition strip (x: -7.6..-5.8, z: -4.8..-3.9)
  addBox(exteriorGroup, 1.8, 0.12, 0.9, materials.travertine, -6.7, -0.09, -4.35, false, true, false);

  // 3D Recessed Swimming Pool Basin
  addBox(exteriorGroup, poolW, 0.14, poolD, materials.poolTile, poolCX, -poolDepth, poolCZ, false, true, false);
  addBox(exteriorGroup, poolW, poolDepth, 0.16, materials.poolTile, poolCX, -poolDepth * 0.5, poolMinZ, false, true, false);
  addBox(exteriorGroup, poolW, poolDepth, 0.16, materials.poolTile, poolCX, -poolDepth * 0.5, poolMaxZ, false, true, false);
  addBox(exteriorGroup, 0.16, poolDepth, poolD, materials.poolTile, poolMinX, -poolDepth * 0.5, poolCZ, false, true, false);
  addBox(exteriorGroup, 0.16, poolDepth, poolD, materials.poolTile, poolMaxX, -poolDepth * 0.5, poolCZ, false, true, false);

  // 4 Submerged Pool Steps at West End
  for (let s = 0; s < 4; s++) {
    const stepH = (4 - s) * 0.34;
    addBox(
      exteriorGroup,
      0.3,
      stepH,
      poolD - 0.18,
      materials.poolTile,
      poolMinX + 0.24 + s * 0.3,
      -poolDepth + stepH * 0.5,
      poolCZ,
      false,
      true,
      false
    );
  }

  // Travertine Pool Coping Border
  addBox(exteriorGroup, poolW + 0.38, 0.04, 0.22, materials.ceramicWhite, poolCX, 0.02, poolMinZ - 0.05, false, true, false);
  addBox(exteriorGroup, poolW + 0.38, 0.04, 0.22, materials.ceramicWhite, poolCX, 0.02, poolMaxZ + 0.05, false, true, false);
  addBox(exteriorGroup, 0.22, 0.04, poolD - 0.12, materials.ceramicWhite, poolMinX - 0.05, 0.02, poolCZ, false, true, false);
  addBox(exteriorGroup, 0.22, 0.04, poolD - 0.12, materials.ceramicWhite, poolMaxX + 0.05, 0.02, poolCZ, false, true, false);

  // Animated GLSL Pool Water Surface
  const poolWaterMaterial = createPoolWaterMaterial();
  const waterGeo = ensureUv1(new THREE.PlaneGeometry(poolW - 0.1, poolD - 0.1, 64, 36));
  waterGeo.rotateX(-Math.PI * 0.5);
  const poolWaterMesh = new THREE.Mesh(waterGeo, poolWaterMaterial);
  poolWaterMesh.position.set(poolCX, -0.07, poolCZ);
  aoExcludeMeshes.push(poolWaterMesh);
  exteriorGroup.add(poolWaterMesh);

  // Pool collision box
  colliders.push({ minX: poolMinX, maxX: poolMaxX, minZ: poolMinZ, maxZ: poolMaxZ });

  // Underwater Pool LED Lights
  [2.6, 4.5, 6.4].forEach((lx) => {
    const pLight = new THREE.PointLight('#2ee2ff', 0.2, 6.5, 1.6);
    pLight.position.set(lx, -0.65, poolMaxZ - 0.28);
    exteriorGroup.add(pLight);
    poolLights.push(pLight);

    // Subtle emissive underwater light lens
    addBox(exteriorGroup, 0.18, 0.08, 0.04, materials.ledCoolGarage, lx, -0.55, poolMaxZ - 0.09, false, false, false);
  });

  // ============================================================================
  // 2. ARCHITECTURAL WALLS, WINDOWS & INTERACTIVE DOORS
  // ============================================================================
  // --- North Facade (overlooking Terrace & Pool) ---
  // Protruding Living Room corner (z = -3.9, x: -7.46..-3.6)
  buildWall(-7.46, -3.9, -6.55, -3.9, 3.65, 0.28, materials.boardConcrete);
  buildGlassWall(-6.55, -3.9, -3.6, -3.9, 3.55, 3, true);
  // Step-back glass connector between Living Room (-3.9) and Dining (-3.2)
  buildGlassWall(-3.6, -3.9, -3.6, -3.2, 3.55, 1, true);

  // Dining Room 3-panel telescoping sliding glass door (z = -3.2, x: -3.46..-1.24, OPEN for walk & camera entry)
  buildInteractiveDoor({
    id: 'door-patio-living',
    name: 'Corredera Salón — Terraza',
    x: -2.35,
    z: -3.2,
    width: 2.22,
    height: 2.45,
    ceilingH: 3.65,
    axis: 'x',
    type: 'sliding-glass',
    slidingVariant: 'telescoping-3',
    initialOpen: true
  });
  // Central structural cedar/steel column (-1.15..-0.75, z: -3.2)
  buildWall(-1.15, -3.2, -0.75, -3.2, 3.65, 0.28, materials.woodCladding);
  // Kitchen glass window wall (z = -3.2, x: -0.75..+2.4)
  buildGlassWall(-0.75, -3.2, 2.4, -3.2, 3.55, 3, true);
  // Stacked natural travertine stone column (+2.4..+3.0, z: -3.2)
  buildWall(2.4, -3.2, 3.0, -3.2, 3.65, 0.36, materials.travertine);

  // Master Suite Corner Glass + North sliding glass door (z = -3.2, x: +3.0..+6.2)
  buildInteractiveDoor({
    id: 'door-patio-master',
    name: 'Corredera Suite Principal — Piscina',
    x: 3.825,
    z: -3.2,
    width: 1.47,
    height: 2.42,
    ceilingH: 3.4,
    axis: 'x',
    type: 'sliding-glass',
    initialOpen: true
  });
  buildGlassWall(4.67, -3.2, 6.2, -3.2, 3.35, 2, true);
  // Master Suite West glass corner overlooking pool/terrace (x = +2.8, z: -3.02..-1.3) + Day/Night step bulkhead
  buildGlassWall(2.8, -3.02, 2.8, -1.3, 3.35, 2, true);
  addBox(upperWallGroup, 0.22, 0.30, 1.72, materials.wallPlaster, 2.8, 3.50, -2.16, true, true, false);

  // Master Bathroom North glass wall (+6.2..+8.6, z = -3.2)
  buildGlassWall(6.2, -3.2, 8.6, -3.2, 3.35, 2, false);

  // --- West Exterior Facade (x = -7.6 / -7.7) ---
  // Living Room West board-formed concrete wall with protruding architectural wing (-4.25..+0.6)
  buildWall(-7.6, -4.25, -7.6, 0.6, 3.65, 0.28, materials.boardConcrete);
  // Home Office West garden window (+0.6..+2.65)
  buildGlassWall(-7.6, 0.6, -7.6, 2.65, 3.35, 2, false);
  // Garage West board-formed concrete wall (+2.65..+8.85) with high horizontal ribbon window (z: 4.0..6.2)
  buildWall(-7.7, 2.65, -7.7, 4.0, 3.4, 0.28, materials.boardConcrete);
  // Below & above garage high window (z: 4.0..6.2) + perimeter aluminum frame
  addBox(architectureGroup, 0.28, 2.15, 2.2, materials.boardConcrete, -7.7, 1.075, 5.1, true, true, true);
  addBox(upperWallGroup, 0.28, 0.65, 2.2, materials.boardConcrete, -7.7, 3.075, 5.1, true, true, false);
  addBox(architectureGroup, 0.08, 0.6, 2.2, materials.architecturalGlass, -7.7, 2.45, 5.1, false, false, false);
  addBox(upperWallGroup, 0.12, 0.04, 2.2, materials.matteBlackMetal, -7.7, 2.735, 5.1, true, true, false);
  addBox(architectureGroup, 0.12, 0.04, 2.2, materials.matteBlackMetal, -7.7, 2.165, 5.1, true, true, false);
  addBox(upperWallGroup, 0.12, 0.60, 0.04, materials.matteBlackMetal, -7.7, 2.45, 4.02, true, true, false);
  addBox(upperWallGroup, 0.12, 0.60, 0.04, materials.matteBlackMetal, -7.7, 2.45, 6.18, true, true, false);
  buildWall(-7.7, 6.2, -7.7, 8.85, 3.4, 0.28, materials.boardConcrete);

  // --- East Exterior Facade (x = +8.6) ---
  // Master Bathroom East floor-to-ceiling window (-3.2..+0.55) + cedar wall (+0.55..+1.8)
  buildGlassWall(8.6, -3.2, 8.6, 0.55, 3.35, 3, false);
  buildWall(8.6, 0.55, 8.6, 1.8, 3.4, 0.26, materials.woodCladding);
  // Bedroom 3 East wall (+1.8..+5.2)
  buildWall(8.6, 1.8, 8.6, 5.2, 3.4, 0.26, materials.woodCladding);

  // --- South Exterior Facade (Garage, Foyer, Bedrooms 2-3) ---
  // Garage South Wall (z = +8.85) with 2 Dark Sectional Garage Doors + Glazed Pedestrian Door
  buildWall(-7.7, 8.85, -7.35, 8.85, 3.4, 0.26, materials.boardConcrete);
  addBox(architectureGroup, 2.05, 2.38, 0.1, materials.cabinetMatteDark, -6.32, 1.19, 8.85, true, true, true);
  buildWall(-5.3, 8.85, -5.2, 8.85, 3.4, 0.26, materials.boardConcrete);
  addBox(architectureGroup, 2.05, 2.38, 0.1, materials.cabinetMatteDark, -4.18, 1.19, 8.85, true, true, true);
  buildWall(-3.15, 8.85, -2.8, 8.85, 3.4, 0.26, materials.boardConcrete);
  // Garage lintel above sectional doors
  addBox(upperWallGroup, 4.9, 1.02, 0.26, materials.boardConcrete, -5.25, 2.89, 8.85, true, true, false);
  // Horizontal rib lines on dark garage doors
  [0.45, 0.9, 1.35, 1.8, 2.25].forEach((ry) => {
    addBox(architectureGroup, 2.04, 0.025, 0.12, materials.matteBlackMetal, -6.32, ry, 8.85, false, false, false);
    addBox(architectureGroup, 2.04, 0.025, 0.12, materials.matteBlackMetal, -4.18, ry, 8.85, false, false, false);
  });

  // Garage East Exterior Wall segment (x = -2.8, z: +5.2..+8.85) with bright glazed exit door
  buildWall(-2.8, 5.2, -2.8, 7.65, 3.4, 0.26, materials.boardConcrete);
  buildGlassWall(-2.8, 7.65, -2.8, 8.6, 2.45, 1, false);
  buildWall(-2.8, 8.6, -2.8, 8.85, 3.4, 0.26, materials.boardConcrete);

  // Foyer South Entrance (x: -2.8..-1.4, z: +5.2) with Interactive Main Entrance Door
  buildInteractiveDoor({
    id: 'door-foyer-main',
    name: 'Puerta Principal Recibidor',
    x: -2.185,
    z: 5.2,
    width: 0.80,
    height: 2.4,
    ceilingH: 3.4,
    axis: 'x',
    type: 'hinge',
    initialOpen: false,
    mat: materials.woodWalnut
  });
  buildGlassWall(-1.67, 5.2, -1.4, 5.2, 3.35, 1, false);

  // Bedroom 2 South Wall + Garden Window (x: -1.4..+1.8, z: +5.2)
  buildWall(-1.4, 5.2, -0.7, 5.2, 3.4, 0.24, materials.wallPlaster);
  buildGlassWall(-0.7, 5.2, 1.1, 5.2, 3.35, 2, true);
  buildWall(1.1, 5.2, 1.8, 5.2, 3.4, 0.24, materials.wallPlaster);

  // Bathrooms 2 & 3 South Wall (x: +1.8..+4.6, z: +5.2)
  buildWall(1.8, 5.2, 4.6, 5.2, 3.4, 0.24, materials.wallPlaster);

  // Bedroom 3 South Wall + Garden Window (x: +4.6..+8.6, z: +5.2)
  buildWall(4.6, 5.2, 5.4, 5.2, 3.4, 0.24, materials.wallPlaster);
  buildGlassWall(5.4, 5.2, 7.7, 5.2, 3.35, 2, true);
  buildWall(7.7, 5.2, 8.6, 5.2, 3.4, 0.24, materials.wallPlaster);

  // --- Interior Partition Walls & Interactive Doors ---
  // 1. Living Room / Home Office partition (z = +0.6, x: -7.6..-3.2) with open oak doorway at x = -4.05
  buildWall(-7.6, 0.6, -4.6, 0.6, 3.65, 0.2, materials.wallPlaster);
  buildInteractiveDoor({
    id: 'door-office',
    name: 'Puerta Despacho',
    x: -4.05,
    z: 0.6,
    width: 1.0,
    height: 2.38,
    ceilingH: 3.65,
    axis: 'x',
    type: 'hinge',
    openSign: 1,
    hingeEnd: 'end',
    initialOpen: true,
    mat: materials.woodFloor
  });
  buildWall(-3.5, 0.6, -3.2, 0.6, 3.65, 0.2, materials.wallPlaster);

  // 2. Home Office East wall (x = -3.2, z: +0.6..+2.65)
  buildWall(-3.2, 0.6, -3.2, 2.65, 3.4, 0.2, materials.wallPlaster);

  // 3. Home Office / Garage partition (z = +2.65, x: -7.7..-2.8)
  buildWall(-7.7, 2.65, -2.8, 2.65, 3.4, 0.24, materials.boardConcrete);

  // 4. Garage / Foyer partition (x = -2.8, z: +2.65..+5.2) with door at z = +3.55
  buildWall(-2.8, 2.65, -2.8, 3.05, 3.4, 0.22, materials.boardConcrete);
  buildInteractiveDoor({
    id: 'door-garage-foyer',
    name: 'Puerta Garaje — Recibidor',
    x: -2.8,
    z: 3.55,
    width: 0.94,
    height: 2.38,
    ceilingH: 3.4,
    axis: 'z',
    type: 'hinge',
    openSign: -1,
    initialOpen: true,
    mat: materials.cabinetMatteDark
  });
  buildWall(-2.8, 4.05, -2.8, 5.2, 3.4, 0.22, materials.boardConcrete);

  // 5. Kitchen / Master Suite partition wall (x = +2.8, z: -1.3..+0.5)
  buildWall(2.8, -1.3, 2.8, 0.5, 3.65, 0.22, materials.wallPlaster);

  // 6. Corridor North Wall (z = +0.5, x: -0.2..+2.8)
  buildWall(-0.2, 0.5, 2.8, 0.5, 3.65, 0.2, materials.wallPlaster);

  // 7. Master Suite Entrance Door at East end of Corridor (x = +2.8, z: +1.15)
  buildInteractiveDoor({
    id: 'door-master',
    name: 'Puerta Suite Principal',
    x: 2.8,
    z: 1.15,
    width: 1.02,
    height: 2.38,
    ceilingH: 3.4,
    axis: 'z',
    type: 'hinge',
    initialOpen: true,
    mat: materials.woodFloor
  });

  // 8. Walk-In Closet (W.I.C.) divider wing (z = +0.5, x: +5.55..+6.2) leaving Suite & W.I.C. open
  buildWall(5.55, 0.5, 6.2, 0.5, 3.4, 0.16, materials.woodWalnut);

  // 9. Master Suite / Master Bathroom partition (x = +6.2, z: -3.2..+1.8) with open doorway at z = +1.12
  buildWall(6.2, -3.2, 6.2, 0.6, 3.4, 0.22, materials.boardConcrete);
  buildInteractiveDoor({
    id: 'door-master-bath',
    name: 'Puerta Baño Suite Principal',
    x: 6.2,
    z: 1.12,
    width: 0.96,
    height: 2.38,
    ceilingH: 3.4,
    axis: 'z',
    type: 'hinge',
    openSign: -1,
    initialOpen: true,
    mat: materials.woodWalnut
  });

  // 10. Corridor South Wall (z = +1.8, x: -1.4..+8.6)
  buildWall(-1.4, 1.8, -0.35, 1.8, 3.4, 0.2, materials.wallPlaster);
  buildInteractiveDoor({
    id: 'door-bedroom-2',
    name: 'Puerta Dormitorio 2',
    x: 0.15,
    z: 1.8,
    width: 0.94,
    height: 2.38,
    ceilingH: 3.4,
    axis: 'x',
    type: 'hinge',
    initialOpen: true,
    mat: materials.woodFloor
  });
  buildWall(0.65, 1.8, 2.68, 1.8, 3.4, 0.2, materials.wallPlaster);
  buildInteractiveDoor({
    id: 'door-bath-2',
    name: 'Puerta Baño Secundario',
    x: 3.15,
    z: 1.8,
    width: 0.88,
    height: 2.38,
    ceilingH: 3.4,
    axis: 'x',
    type: 'hinge',
    openSign: -1,
    initialOpen: false,
    mat: materials.woodFloor
  });
  buildWall(3.62, 1.8, 5.1, 1.8, 3.4, 0.2, materials.wallPlaster);
  buildInteractiveDoor({
    id: 'door-bedroom-3',
    name: 'Puerta Dormitorio 3',
    x: 5.6,
    z: 1.8,
    width: 0.94,
    height: 2.38,
    ceilingH: 3.4,
    axis: 'x',
    type: 'hinge',
    openSign: -1,
    initialOpen: true,
    mat: materials.woodFloor
  });
  buildWall(6.1, 1.8, 8.6, 1.8, 3.4, 0.2, materials.wallPlaster);

  // 11. South Wing Partition Walls
  buildWall(-1.4, 1.8, -1.4, 5.2, 3.4, 0.2, materials.wallPlaster);
  buildWall(1.8, 1.8, 1.8, 5.2, 3.4, 0.2, materials.wallPlaster);
  buildWall(4.6, 1.8, 4.6, 5.2, 3.4, 0.2, materials.wallPlaster);

  // ============================================================================
  // 3. ROOFS, CEDAR SOFFITS, OAK BEAMS & 4-SIDED RECESSED LED COVES
  // ============================================================================
  // Main Day Pavilion High Roof (x: -8.4..+3.3, z: -5.1..+2.8)
  addBox(roofGroup, 11.7, 0.26, 7.9, materials.roofFascia, -2.55, 3.785, -1.15, true, true, false);
  // Warm Cedar Wood Soffit under overhang (trimmed at x = 2.80 to clear Night Wing roofFascia)
  addBox(roofGroup, 11.1, 0.03, 7.7, materials.woodBeam, -2.75, 3.635, -1.15, false, true, false);
  // Interior White Ceiling Tray in Living/Dining/Kitchen (extended to x = 2.80)
  addBox(roofGroup, 10.25, 0.028, 4.1, materials.ceilingWhite, -2.325, 3.604, -1.55, false, true, false);

  // 6 Exposed Oak Ceiling Beams in Living & Dining Room (trimmed inside z = -3.2 North transom)
  [-6.9, -5.45, -4.0, -2.55, -1.1, 0.35].forEach((bx) => {
    const beamZMin = bx < -3.6 ? -3.575 : -3.14;
    const beamZMax = 0.475;
    addBox(
      roofGroup,
      0.16,
      0.22,
      beamZMax - beamZMin,
      materials.woodBeam,
      bx,
      3.51,
      (beamZMin + beamZMax) * 0.5,
      true,
      true,
      false
    );
  });

  // 4-Sided Warm Perimeter LED Cove Strips in Living/Dining/Kitchen
  addBox(roofGroup, 9.8, 0.04, 0.08, materials.ledWarmStrip, -2.4, 3.57, -3.55, false, false, false);
  addBox(roofGroup, 9.8, 0.04, 0.08, materials.ledWarmStrip, -2.4, 3.57, 0.42, false, false, false);
  addBox(roofGroup, 0.08, 0.04, 3.9, materials.ledWarmStrip, -7.35, 3.57, -1.55, false, false, false);
  addBox(roofGroup, 0.08, 0.04, 3.9, materials.ledWarmStrip, 2.55, 3.57, -1.55, false, false, false);

  // Night Wing & Suite Roof Pavilion (x: +2.82..+9.25, z: -4.2..+5.8)
  addBox(roofGroup, 6.43, 0.24, 10.0, materials.roofFascia, 6.035, 3.52, 0.8, true, true, false);
  addBox(roofGroup, 6.33, 0.016, 9.8, materials.woodBeam, 5.985, 3.39, 0.8, false, true, false);
  addBox(roofGroup, 5.7, 0.025, 8.3, materials.ceilingWhite, 5.7, 3.3675, 0.9, false, true, false);

  // Master Bedroom Coffered Ceiling Oak Beams & 4-Sided LED Cove
  [-2.4, -1.5, -0.6].forEach((bz) => {
    addBox(roofGroup, 3.0, 0.135, 0.14, materials.woodBeam, 4.5, 3.2875, bz, true, true, false);
  });
  addBox(roofGroup, 3.0, 0.04, 0.07, materials.ledWarmStrip, 4.5, 3.35, -2.95, false, false, false);
  addBox(roofGroup, 3.0, 0.04, 0.07, materials.ledWarmStrip, 4.5, 3.35, 0.3, false, false, false);
  addBox(roofGroup, 0.07, 0.04, 3.25, materials.ledWarmStrip, 3.02, 3.35, -1.32, false, false, false);
  addBox(roofGroup, 0.07, 0.04, 3.25, materials.ledWarmStrip, 5.98, 3.35, -1.32, false, false, false);

  // Corridor LED Cove Strips
  addBox(roofGroup, 5.6, 0.04, 0.06, materials.ledWarmStrip, 0.8, 3.35, 0.62, false, false, false);
  addBox(roofGroup, 5.6, 0.04, 0.06, materials.ledWarmStrip, 0.8, 3.35, 1.68, false, false, false);

  // South Wing Roof (Office, Garage 5.0x6.2m, Foyer, Bedrooms 2-3; trimmed cleanly to avoid coplanar overlaps)
  addBox(roofGroup, 5.6, 0.24, 6.48, materials.roofFascia, -5.3, 3.52, 5.96, true, true, false);
  addBox(roofGroup, 4.85, 0.055, 6.15, materials.garageCeiling, -5.25, 3.3675, 5.75, false, true, false);
  addBox(roofGroup, 5.3, 0.24, 2.73, materials.roofFascia, 0.16, 3.52, 4.085, true, true, false);
  addBox(roofGroup, 5.54, 0.025, 3.4, materials.ceilingWhite, 0.07, 3.3675, 3.5, false, true, false);

  // 5 Architectural Linear LED Ceiling Bars in the Garage (running North-South for dramatic perspective)
  [-7.05, -6.15, -5.25, -4.35, -3.45].forEach((gx) => {
    addBox(roofGroup, 0.045, 0.025, 5.8, materials.ledCoolGarage, gx, 3.33, 5.75, false, false, false);
  });

  // ============================================================================
  // 4. INTERIOR FURNISHINGS & ARCHITECTURAL DETAILS
  // ============================================================================

  // --- A. SALÓN Y COMEDOR PRINCIPAL ---
  addBox(furnitureGroup, 3.7, 0.02, 3.2, materials.juteRug, -5.425, 0.01, -1.85, false, true, false);

  // L-Shaped Cream Bouclé Sectional Sofa
  addRoundedBox(furnitureGroup, 0.98, 0.4, 2.55, 0.08, materials.boucleSofa, -4.25, 0.21, -1.75, true, true, true);
  addRoundedBox(furnitureGroup, 0.24, 0.44, 2.55, 0.07, materials.boucleSofa, -3.88, 0.56, -1.75, true, true, false);
  addRoundedBox(furnitureGroup, 1.65, 0.4, 0.98, 0.08, materials.boucleSofa, -5.05, 0.21, -2.62, true, true, true);
  addRoundedBox(furnitureGroup, 1.65, 0.44, 0.24, 0.07, materials.boucleSofa, -5.05, 0.56, -2.99, true, true, false);
  [-2.4, -1.75, -1.1].forEach((cz, idx) => {
    const cushion = addRoundedBox(furnitureGroup, 0.16, 0.34, 0.56, 0.06, materials.accentFabric, -4.08, 0.56, cz, true, true, false);
    cushion.rotation.z = 0.08 + (idx % 2) * 0.04;
  });

  // Low Travertine Monolithic Coffee Table + Books + Olive Vase
  addRoundedBox(furnitureGroup, 1.02, 0.35, 1.42, 0.03, materials.travertine, -5.45, 0.175, -1.72, true, true, true, { uvMode: 'local' });
  addBox(furnitureGroup, 0.3, 0.045, 0.4, materials.cabinetMatteDark, -5.42, 0.37, -1.38, true, true, false);
  addCylinder(furnitureGroup, 0.11, 0.08, 0.24, 16, materials.ceramicWhite, -5.48, 0.47, -1.92, true, true);
  addRoundedBox(furnitureGroup, 0.32, 0.26, 0.32, 0.12, materials.pineNeedles, -5.48, 0.68, -1.92, true, false, false, { preserveUV: true });

  // Two Authentic Jeanneret-Style V-Leg Teak & Bouclé Lounge Armchairs + Cylindrical Side Table
  [-1.22, -2.25].forEach((az) => {
    const chair = new THREE.Group();
    chair.position.set(-6.62, 0, az);
    chair.rotation.y = Math.PI * 0.12;
    furnitureGroup.add(chair);
    const seat = addRoundedBox(chair, 0.68, 0.15, 0.68, 0.05, materials.boucleSofa, 0, 0.38, 0, true, true, false);
    seat.rotation.z = -0.06;
    const back = addRoundedBox(chair, 0.14, 0.4, 0.64, 0.05, materials.boucleSofa, -0.25, 0.6, 0, true, true, false);
    back.rotation.z = 0.18;
    // Signature A-frame / V-leg wooden arms
    [-0.33, 0.33].forEach((sideZ) => {
      addBox(chair, 0.64, 0.045, 0.06, materials.woodBeam, 0, 0.54, sideZ, true, true, false);
      const frontLeg = addBox(chair, 0.05, 0.56, 0.055, materials.woodBeam, 0.14, 0.27, sideZ, true, true, false);
      frontLeg.rotation.z = 0.28;
      const rearLeg = addBox(chair, 0.05, 0.56, 0.055, materials.woodBeam, -0.14, 0.27, sideZ, true, true, false);
      rearLeg.rotation.z = -0.28;
    });
  });
  addCylinder(furnitureGroup, 0.22, 0.22, 0.46, 20, materials.travertine, -6.58, 0.23, -1.74, true, true);

  // Large Framed Abstract Painting on West Board-Formed Concrete Wall
  addBox(furnitureGroup, 0.05, 1.98, 1.58, materials.matteBlackMetal, -7.43, 1.85, -1.65, true, true, false);
  addBox(furnitureGroup, 0.06, 1.9, 1.5, materials.abstractArt, -7.41, 1.85, -1.65, false, true, false, { preserveUV: true });

  // Floor Lamp & Pleated Curtains at Living Room North Glass
  addCylinder(furnitureGroup, 0.02, 0.02, 1.65, 10, materials.matteBlackMetal, -3.92, 0.825, -3.48, true, false);
  addCylinder(furnitureGroup, 0.2, 0.24, 0.32, 20, materials.ledWarmStrip, -3.92, 1.68, -3.48, false, false);
  buildPleatedCurtain(furnitureGroup, -6.28, 1.72, -3.72, 0.55, 3.4, 'x');

  // Solid Oak Dining Table with Twin Split Pedestal Bases & 8 Chairs
  addRoundedBox(furnitureGroup, 0.5, 0.06, 2.45, 0.02, materials.woodBeam, -2.31, 0.75, -1.55, true, true, true);
  addRoundedBox(furnitureGroup, 0.5, 0.06, 2.45, 0.02, materials.woodBeam, -1.79, 0.75, -1.55, true, true, true);
  addBox(furnitureGroup, 0.7, 0.72, 0.14, materials.woodBeam, -2.05, 0.36, -2.35, true, true, false);
  addBox(furnitureGroup, 0.7, 0.72, 0.14, materials.woodBeam, -2.05, 0.36, -0.75, true, true, false);
  addCylinder(furnitureGroup, 0.14, 0.09, 0.18, 16, materials.ceramicWhite, -2.05, 0.86, -1.65, true, true);

  [-2.35, -1.82, -1.28, -0.75].forEach((dz) => {
    [-2.68, -1.42].forEach((dx, sideIdx) => {
      const dChair = new THREE.Group();
      dChair.position.set(dx, 0, dz);
      dChair.rotation.y = sideIdx === 0 ? 0 : Math.PI;
      furnitureGroup.add(dChair);
      addRoundedBox(dChair, 0.45, 0.055, 0.45, 0.02, materials.boucleSofa, 0, 0.45, 0, true, true, false);
      addRoundedBox(dChair, 0.055, 0.34, 0.44, 0.02, materials.woodBeam, -0.2, 0.63, 0, true, true, false);
      addBox(dChair, 0.038, 0.44, 0.038, materials.woodBeam, -0.18, 0.22, -0.18, true, false, false);
      addBox(dChair, 0.038, 0.44, 0.038, materials.woodBeam, 0.18, 0.22, -0.18, true, false, false);
      addBox(dChair, 0.038, 0.44, 0.038, materials.woodBeam, -0.18, 0.22, 0.18, true, false, false);
      addBox(dChair, 0.038, 0.44, 0.038, materials.woodBeam, 0.18, 0.22, 0.18, true, false, false);
    });
  });

  // Sculptural Infinity-Loop LED Chandelier above Dining Table (Continuous Tube Ribbon)
  const infPts = [];
  for (let i = 0; i <= 72; i++) {
    const a = (i / 72) * Math.PI * 2;
    infPts.push(new THREE.Vector3(Math.sin(a) * 0.45, Math.sin(a * 2) * 0.16, Math.sin(a * 2) * 0.14 + Math.cos(a) * 0.68));
  }
  const infCurve = new THREE.CatmullRomCurve3(infPts, true);
  const infGeo = ensureUv1(new THREE.TubeGeometry(infCurve, 80, 0.02, 10, true));
  const infMesh = new THREE.Mesh(infGeo, materials.ledWarmStrip);
  infMesh.position.set(-2.05, 2.46, -1.55);
  furnitureGroup.add(infMesh);
  addBox(furnitureGroup, 0.01, 1.15, 0.01, materials.matteBlackMetal, -2.05, 3.05, -1.9, false, false, false);
  addBox(furnitureGroup, 0.01, 1.15, 0.01, materials.matteBlackMetal, -2.05, 3.05, -1.2, false, false, false);

  // --- B. COCINA CON ISLA EN CASCADA ---
  addBox(furnitureGroup, 1.05, 0.07, 2.55, materials.veinedMarble, 0.25, 0.89, -1.55, true, true, true);
  addBox(furnitureGroup, 1.05, 0.92, 0.07, materials.veinedMarble, 0.25, 0.46, -2.79, true, true, false);
  addBox(furnitureGroup, 1.05, 0.92, 0.07, materials.veinedMarble, 0.25, 0.46, -0.31, true, true, false);
  addBox(furnitureGroup, 0.72, 0.85, 2.4, materials.woodWalnut, 0.38, 0.425, -1.55, true, true, false);

  // Undermount sink & curved gooseneck black faucet (TubeGeometry)
  addBox(furnitureGroup, 0.44, 0.02, 0.64, materials.cabinetMatteDark, 0.35, 0.926, -1.55, false, true, false);
  const faucetCurve = new THREE.CatmullRomCurve3([
    new THREE.Vector3(0.56, 0.92, -1.55),
    new THREE.Vector3(0.56, 1.24, -1.55),
    new THREE.Vector3(0.47, 1.31, -1.55),
    new THREE.Vector3(0.39, 1.23, -1.55)
  ]);
  const faucetMesh = new THREE.Mesh(ensureUv1(new THREE.TubeGeometry(faucetCurve, 16, 0.014, 8, false)), materials.matteBlackMetal);
  faucetMesh.castShadow = true;
  furnitureGroup.add(faucetMesh);

  addCylinder(furnitureGroup, 0.1, 0.08, 0.26, 16, materials.ceramicWhite, 0.25, 1.05, -2.28, true, true);
  addRoundedBox(furnitureGroup, 0.36, 0.32, 0.36, 0.14, materials.pineNeedles, 0.25, 1.28, -2.28, true, false, false, { preserveUV: true });
  addBox(furnitureGroup, 0.045, 0.04, 2.1, materials.matteBlackMetal, 0.25, 2.38, -1.55, false, false, false);
  addBox(furnitureGroup, 0.035, 0.02, 2.05, materials.ledWarmStrip, 0.25, 2.35, -1.55, false, false, false);
  // Suspension rods & ceiling canopies anchoring linear pendant to ceiling (y = 3.62)
  addCylinder(furnitureGroup, 0.007, 0.007, 1.22, 8, materials.matteBlackMetal, 0.25, 3.01, -2.25, false, false);
  addCylinder(furnitureGroup, 0.007, 0.007, 1.22, 8, materials.matteBlackMetal, 0.25, 3.01, -0.85, false, false);
  addCylinder(furnitureGroup, 0.025, 0.025, 0.015, 12, materials.matteBlackMetal, 0.25, 3.585, -2.25, false, false);
  addCylinder(furnitureGroup, 0.025, 0.025, 0.015, 12, materials.matteBlackMetal, 0.25, 3.585, -0.85, false, false);

  // 4 Sculpted Bar Stools with Curved Low Oak Backrest
  [-2.35, -1.82, -1.28, -0.75].forEach((sz) => {
    const stool = new THREE.Group();
    stool.position.set(-0.42, 0, sz);
    furnitureGroup.add(stool);
    addRoundedBox(stool, 0.38, 0.06, 0.38, 0.03, materials.boucleSofa, 0, 0.66, 0, true, true, false);
    addRoundedBox(stool, 0.04, 0.18, 0.36, 0.02, materials.woodBeam, -0.18, 0.77, 0, true, true, false);
    addBox(stool, 0.035, 0.64, 0.035, materials.woodWalnut, -0.14, 0.32, -0.14, true, false, false);
    addBox(stool, 0.035, 0.64, 0.035, materials.woodWalnut, 0.14, 0.32, -0.14, true, false, false);
    addBox(stool, 0.035, 0.64, 0.035, materials.woodWalnut, -0.14, 0.32, 0.14, true, false, false);
    addBox(stool, 0.035, 0.64, 0.035, materials.woodWalnut, 0.14, 0.32, 0.14, true, false, false);
  });

  // Back Kitchen Wall Cabinetry + Detailed Dual Built-in Ovens
  addBox(furnitureGroup, 0.68, 2.65, 1.25, materials.cabinetMatteDark, 2.34, 1.325, -2.48, true, true, true);
  // Two vertical oven bays with matte frames, glossy dark panels & slim handles
  [-2.75, -2.18].forEach((oz) => {
    addBox(furnitureGroup, 0.03, 0.5, 0.52, materials.matteBlackMetal, 1.99, 1.38, oz, false, false, false);
    addBox(furnitureGroup, 0.035, 0.42, 0.46, materials.carStealthBlack, 1.985, 1.38, oz, false, false, false);
    addBox(furnitureGroup, 0.04, 0.02, 0.42, materials.carMetallicSilver, 1.97, 1.56, oz, false, false, false);
  });
  addBox(furnitureGroup, 0.68, 0.9, 2.25, materials.cabinetMatteDark, 2.34, 0.45, -0.75, true, true, true);
  addBox(furnitureGroup, 0.7, 0.05, 2.25, materials.veinedMarble, 2.33, 0.925, -0.75, true, true, false);
  addBox(furnitureGroup, 0.04, 0.68, 2.25, materials.veinedMarble, 2.64, 1.28, -0.75, false, true, false);
  addBox(furnitureGroup, 0.42, 0.95, 2.25, materials.woodWalnut, 2.46, 2.12, -0.75, true, true, false);
  addBox(furnitureGroup, 0.06, 0.03, 2.15, materials.ledWarmStrip, 2.38, 1.63, -0.75, false, false, false);
  // Induction cooktop & kettle
  addBox(furnitureGroup, 0.48, 0.015, 0.72, materials.matteBlackMetal, 2.28, 0.955, -0.75, false, false, false);
  addCylinder(furnitureGroup, 0.1, 0.12, 0.14, 16, materials.matteBlackMetal, 2.26, 1.03, -0.65, true, false);

  // --- C. DESPACHO PRIVADO & BIBLIOTECA (x: -7.6..-3.2, z: +0.6..+2.65) ---
  const libX = -5.65, libZ = 2.48, libW = 3.2, libH = 3.18;
  addBox(furnitureGroup, libW, libH, 0.05, materials.woodWalnut, libX, libH * 0.5, libZ, true, true, true);
  [-1.56, -0.52, 0.52, 1.56].forEach((dx) => {
    addBox(furnitureGroup, 0.05, libH, 0.36, materials.woodWalnut, libX + dx, libH * 0.5, libZ - 0.16, true, true, false);
  });
  const shelfHeights = [0.55, 1.12, 1.68, 2.24, 2.8];
  const bookColors = [materials.boucleSofa, materials.accentFabric, materials.cabinetMatteDark, materials.travertine];
  shelfHeights.forEach((sy, sIdx) => {
    addBox(furnitureGroup, libW, 0.04, 0.36, materials.woodBeam, libX, sy, libZ - 0.16, true, true, false);
    addBox(furnitureGroup, libW - 0.12, 0.022, 0.04, materials.ledWarmStrip, libX, sy - 0.03, libZ - 0.28, false, false, false);

    // Varied asymmetric books and sculptures per bay
    for (let b = 0; b < 3; b++) {
      const bx = libX - 1.04 + b * 1.04;
      const pattern = (sIdx + b) % 3;
      if (pattern === 0) {
        // Cluster of 4 varied-height vertical books + ceramic ring
        for (let k = 0; k < 4; k++) {
          const bh = 0.22 + ((k + sIdx) % 3) * 0.045;
          addBox(furnitureGroup, 0.035, bh, 0.18, bookColors[(k + b) % 4], bx - 0.3 + k * 0.045, sy + 0.02 + bh * 0.5, libZ - 0.17, true, true, false);
        }
        const torusSculp = new THREE.Mesh(ensureUv1(new THREE.TorusGeometry(0.085, 0.025, 12, 24)), materials.ceramicWhite);
        torusSculp.position.set(bx + 0.22, sy + 0.11, libZ - 0.17);
        torusSculp.castShadow = true;
        furnitureGroup.add(torusSculp);
      } else if (pattern === 1) {
        // Horizontal stacked books + organic vessel
        addBox(furnitureGroup, 0.24, 0.04, 0.18, materials.accentFabric, bx - 0.18, sy + 0.04, libZ - 0.17, true, true, false);
        addBox(furnitureGroup, 0.22, 0.035, 0.17, materials.boucleSofa, bx - 0.18, sy + 0.08, libZ - 0.17, true, true, false);
        addCylinder(furnitureGroup, 0.06, 0.1, 0.22, 16, materials.travertine, bx + 0.22, sy + 0.13, libZ - 0.17, true, true);
      } else {
        // Twin ceramic vases + upright books
        addCylinder(furnitureGroup, 0.04, 0.075, 0.24, 16, materials.ceramicWhite, bx - 0.24, sy + 0.14, libZ - 0.17, true, true);
        addCylinder(furnitureGroup, 0.06, 0.065, 0.16, 16, materials.woodBeam, bx - 0.08, sy + 0.1, libZ - 0.17, true, true);
        for (let k = 0; k < 3; k++) {
          const bh = 0.24 + (k % 2) * 0.04;
          addBox(furnitureGroup, 0.038, bh, 0.18, bookColors[(k + sIdx) % 4], bx + 0.16 + k * 0.048, sy + 0.02 + bh * 0.5, libZ - 0.17, true, true, false);
        }
      }
    }
  });

  // Woven Jute Rug, Minimalist Oak Desk, Articulated Cone Lamp & Cognac Leather Swivel Chair
  addBox(furnitureGroup, 2.4, 0.02, 1.56, materials.juteRug, -5.8, 0.01, 1.56, false, true, false);
  addRoundedBox(furnitureGroup, 0.8, 0.045, 1.64, 0.02, materials.woodFloor, -5.9, 0.74, 1.42, true, true, true, { uvMode: 'longAxis' });
  [[-6.24, 0.66], [-5.56, 0.66], [-6.24, 2.18], [-5.56, 2.18]].forEach(([lx, lz]) => {
    addBox(furnitureGroup, 0.045, 0.72, 0.045, materials.woodFloor, lx, 0.36, lz, true, true, false, { uvMode: 'longAxis' });
  });
  // Laptop, notebook, articulated desk lamp with cone shade, ceramic vases
  addBox(furnitureGroup, 0.25, 0.015, 0.35, materials.matteBlackMetal, -5.88, 0.77, 1.4, true, false, false);
  const screen = addBox(furnitureGroup, 0.012, 0.22, 0.35, materials.matteBlackMetal, -6.0, 0.87, 1.4, true, false, false);
  screen.rotation.z = 0.15;
  addCylinder(furnitureGroup, 0.015, 0.015, 0.36, 8, materials.matteBlackMetal, -6.02, 0.94, 0.92, true, false);
  const lampShade = new THREE.Mesh(ensureUv1(new THREE.ConeGeometry(0.11, 0.16, 16)), materials.matteBlackMetal);
  lampShade.position.set(-5.92, 1.1, 0.94);
  lampShade.rotation.z = -0.35;
  lampShade.castShadow = true;
  furnitureGroup.add(lampShade);
  addCylinder(furnitureGroup, 0.045, 0.06, 0.14, 14, materials.ceramicWhite, -5.85, 0.83, 1.95, true, false);

  // Cognac Leather Swivel Chair (Curved back + 5-star base)
  const swivelChair = new THREE.Group();
  swivelChair.position.set(-5.18, 0, 1.42);
  swivelChair.rotation.y = 0.22;
  furnitureGroup.add(swivelChair);
  addRoundedBox(swivelChair, 0.54, 0.09, 0.54, 0.04, materials.cognacLeather, 0, 0.47, 0, true, true, false);
  addRoundedBox(swivelChair, 0.1, 0.4, 0.52, 0.05, materials.cognacLeather, 0.22, 0.69, 0, true, true, false);
  addRoundedBox(swivelChair, 0.3, 0.24, 0.07, 0.03, materials.cognacLeather, 0.08, 0.62, -0.24, true, true, false);
  addRoundedBox(swivelChair, 0.3, 0.24, 0.07, 0.03, materials.cognacLeather, 0.08, 0.62, 0.24, true, true, false);
  addCylinder(swivelChair, 0.025, 0.025, 0.42, 10, materials.matteBlackMetal, 0, 0.22, 0, true, false);
  for (let s = 0; s < 5; s++) {
    const leg = addBox(swivelChair, 0.28, 0.025, 0.03, materials.matteBlackMetal, 0, 0.03, 0, true, false, false);
    leg.rotation.y = (s / 5) * Math.PI * 2;
    leg.position.set(Math.cos(leg.rotation.y) * 0.14, 0.03, -Math.sin(leg.rotation.y) * 0.14);
  }

  // --- D. SUITE PRINCIPAL & VESTIDOR (W.I.C.) ---
  addBox(furnitureGroup, 3.05, 0.02, 2.75, materials.juteRug, 4.55, 0.01, -1.55, false, true, false);

  // Textured Limewash + Oak Framed Headboard Wall & Warm LED Strip (East wall x = +6.06)
  addBox(furnitureGroup, 0.08, 2.65, 2.65, materials.woodBeam, 6.05, 1.325, -1.55, true, true, false);
  addBox(furnitureGroup, 0.09, 1.85, 1.98, materials.limewashWall, 6.02, 1.68, -1.55, false, true, false);
  addBox(furnitureGroup, 0.06, 0.04, 1.96, materials.ledWarmStrip, 5.99, 1.15, -1.55, false, false, false);

  // King Bed + Layered Linen Bedding & Tilted Pillows
  addRoundedBox(furnitureGroup, 2.15, 0.22, 2.02, 0.04, materials.woodBeam, 4.92, 0.13, -1.55, true, true, true);
  addRoundedBox(furnitureGroup, 2.0, 0.26, 1.88, 0.07, materials.boucleSofa, 4.92, 0.35, -1.55, true, true, false);
  addRoundedBox(furnitureGroup, 1.38, 0.29, 1.92, 0.08, materials.accentFabric, 4.58, 0.37, -1.55, true, true, false);
  // Folded linen blanket across foot of bed
  addRoundedBox(furnitureGroup, 0.65, 0.31, 1.94, 0.06, materials.boucleSofa, 4.25, 0.38, -1.55, true, true, false);
  [-1.96, -1.14].forEach((pz) => {
    const p1 = addRoundedBox(furnitureGroup, 0.22, 0.34, 0.66, 0.07, materials.boucleSofa, 5.72, 0.56, pz, true, true, false);
    p1.rotation.z = 0.45;
    const p2 = addRoundedBox(furnitureGroup, 0.18, 0.3, 0.56, 0.06, materials.accentFabric, 5.52, 0.54, pz, true, true, false);
    p2.rotation.z = 0.52;
  });

  // Floating Oak Nightstands + Reading Sconces
  [-2.82, -0.28].forEach((nz) => {
    addRoundedBox(furnitureGroup, 0.45, 0.16, 0.52, 0.02, materials.woodBeam, 5.78, 0.42, nz, true, true, false);
    addBox(furnitureGroup, 0.16, 0.035, 0.07, materials.matteBlackMetal, 5.95, 1.12, nz, false, false, false);
  });

  // Sculpted Oak & Bouclé Lounge Armchair + Side Table near Pool View Glass Corner
  const mChair = new THREE.Group();
  mChair.position.set(3.38, 0, -2.48);
  mChair.rotation.y = -Math.PI * 0.24;
  furnitureGroup.add(mChair);
  [[-0.27, -0.25], [0.27, -0.25], [-0.27, 0.25], [0.27, 0.25]].forEach(([lx, lz]) => {
    addCylinder(mChair, 0.022, 0.016, 0.3, 10, materials.woodBeam, lx, 0.15, lz, true, false);
  });
  addBox(mChair, 0.58, 0.035, 0.54, materials.woodBeam, 0, 0.3, 0, true, true, false);
  const mSeat = addRoundedBox(mChair, 0.64, 0.13, 0.62, 0.045, materials.boucleSofa, 0, 0.37, 0.02, true, true, false);
  mSeat.rotation.x = -0.05;
  const mBack = addRoundedBox(mChair, 0.64, 0.36, 0.13, 0.045, materials.boucleSofa, 0, 0.55, -0.24, true, true, false);
  mBack.rotation.x = -0.2;
  addRoundedBox(mChair, 0.38, 0.16, 0.1, 0.04, materials.accentFabric, 0, 0.48, -0.14, true, true, false);
  addCylinder(furnitureGroup, 0.18, 0.18, 0.44, 16, materials.woodBeam, 3.92, 0.22, -2.76, true, true);

  // Soft Pleated Curtains tucked at outer edges of Master Glass Corner
  buildPleatedCurtain(furnitureGroup, 6.02, 1.65, -3.01, 0.24, 3.25, 'x');
  buildPleatedCurtain(furnitureGroup, 2.95, 1.65, -1.58, 0.48, 3.25, 'z');

  // Walk-In Closet (W.I.C.) illuminated in Walnut (x: +3.62..+5.86, z: +1.18..+1.66, clearing South wall & doors)
  addBox(furnitureGroup, 2.24, 2.65, 0.48, materials.woodWalnut, 4.74, 1.325, 1.42, true, true, true);
  addBox(furnitureGroup, 2.14, 0.03, 0.05, materials.ledWarmStrip, 4.74, 2.4, 1.23, false, false, false);
  addBox(furnitureGroup, 2.14, 0.03, 0.05, materials.ledWarmStrip, 4.74, 1.25, 1.23, false, false, false);
  addCylinder(furnitureGroup, 0.012, 0.012, 2.1, 8, materials.matteBlackMetal, 4.74, 2.24, 1.36, false, false);
  furnitureGroup.children[furnitureGroup.children.length - 1].rotation.z = Math.PI * 0.5;
  for (let g = 0; g < 7; g++) {
    addRoundedBox(
      furnitureGroup,
      0.09,
      0.74,
      0.36,
      0.03,
      g % 2 === 0 ? materials.boucleSofa : materials.accentFabric,
      3.9 + g * 0.28,
      1.84,
      1.36,
      true,
      false,
      false
    );
  }

  // --- E. BAÑO SUITE PRINCIPAL (x: +6.2..+8.6, z: -3.2..+1.8) ---
  // Sculpted Travertine Block Double Vanity with TWO RECESSED BASIN CAVITIES on West Concrete Wall (x = +6.62)
  const vX = 6.62, vZ = -0.57, vW = 0.58, vL = 2.2;
  // Build vanity top around two carved sink cutouts at z = -1.10 and z = -0.04
  addBox(furnitureGroup, vW, 0.14, vL, materials.travertine, vX, 0.71, vZ, true, true, true); // Lower solid slab
  // Upper rim strips forming two recessed sink cavities
  addBox(furnitureGroup, 0.11, 0.14, vL, materials.travertine, vX - 0.235, 0.85, vZ, true, true, false);
  addBox(furnitureGroup, 0.11, 0.14, vL, materials.travertine, vX + 0.235, 0.85, vZ, true, true, false);
  addBox(furnitureGroup, 0.36, 0.14, 0.32, materials.travertine, vX, 0.85, -1.51, true, true, false);
  addBox(furnitureGroup, 0.36, 0.14, 0.42, materials.travertine, vX, 0.85, -0.57, true, true, false);
  addBox(furnitureGroup, 0.36, 0.14, 0.32, materials.travertine, vX, 0.85, 0.37, true, true, false);
  // Dark drain plates inside both carved basins
  addBox(furnitureGroup, 0.06, 0.01, 0.06, materials.matteBlackMetal, vX, 0.785, -1.1, false, false, false);
  addBox(furnitureGroup, 0.06, 0.01, 0.06, materials.matteBlackMetal, vX, 0.785, -0.04, false, false, false);

  // Lower Walnut Towel Shelf + Folded Towels + Under-Vanity Warm LED
  addBox(furnitureGroup, 0.52, 0.045, 2.15, materials.woodWalnut, 6.59, 0.34, vZ, true, true, false);
  addBox(furnitureGroup, 0.05, 0.03, 2.08, materials.ledWarmStrip, 6.52, 0.61, vZ, false, false, false);
  [-1.12, -0.07].forEach((tz) => {
    addRoundedBox(furnitureGroup, 0.34, 0.08, 0.36, 0.025, materials.accentFabric, 6.61, 0.4, tz, true, true, false);
    addRoundedBox(furnitureGroup, 0.34, 0.08, 0.36, 0.025, materials.boucleSofa, 6.61, 0.48, tz, true, true, false);
  });

  // Two Large Black-Framed Mirrors & Wall-Mounted Matte Black Faucets
  [-1.1, -0.04].forEach((mz) => {
    addBox(furnitureGroup, 0.035, 1.38, 0.84, materials.matteBlackMetal, 6.35, 1.76, mz, true, false, false);
    addBox(furnitureGroup, 0.04, 1.32, 0.78, materials.mirrorSurface, 6.36, 1.76, mz, false, false, false);
    addBox(furnitureGroup, 0.22, 0.028, 0.028, materials.matteBlackMetal, 6.49, 1.04, mz, true, false, false);
  });

  // Sculpted Hollow Freestanding Oval Bathtub (LatheGeometry with inner cavity!)
  const tubPoints = [
    new THREE.Vector2(0.0, 0.04),
    new THREE.Vector2(0.32, 0.04),
    new THREE.Vector2(0.41, 0.22),
    new THREE.Vector2(0.44, 0.55),
    new THREE.Vector2(0.41, 0.57),
    new THREE.Vector2(0.38, 0.55),
    new THREE.Vector2(0.34, 0.22),
    new THREE.Vector2(0.28, 0.09),
    new THREE.Vector2(0.0, 0.09)
  ];
  const tubGeo = ensureUv1(new THREE.LatheGeometry(tubPoints, 36));
  tubGeo.scale(0.95, 1.0, 1.88);
  const tubMesh = new THREE.Mesh(tubGeo, materials.ceramicWhite);
  tubMesh.position.set(7.85, 0, -0.58);
  tubMesh.castShadow = true;
  tubMesh.receiveShadow = true;
  furnitureGroup.add(tubMesh);

  // Freestanding Black Curved Tub Filler + 3-Leg Wooden Bath Stool
  const tubFillerCurve = new THREE.CatmullRomCurve3([
    new THREE.Vector3(8.18, 0, -1.48),
    new THREE.Vector3(8.18, 0.88, -1.48),
    new THREE.Vector3(8.05, 0.96, -1.38),
    new THREE.Vector3(7.94, 0.86, -1.28)
  ]);
  furnitureGroup.add(new THREE.Mesh(ensureUv1(new THREE.TubeGeometry(tubFillerCurve, 16, 0.016, 8, false)), materials.matteBlackMetal));

  const bathStool = new THREE.Group();
  bathStool.position.set(7.25, 0, -1.35);
  furnitureGroup.add(bathStool);
  addCylinder(bathStool, 0.18, 0.18, 0.04, 18, materials.woodBeam, 0, 0.42, 0, true, true);
  [0, 2.09, 4.18].forEach((ang) => {
    const leg = addCylinder(bathStool, 0.018, 0.014, 0.44, 8, materials.woodBeam, Math.cos(ang) * 0.1, 0.21, Math.sin(ang) * 0.1, true, false);
    leg.rotation.z = -Math.cos(ang) * 0.16;
    leg.rotation.x = Math.sin(ang) * 0.16;
  });

  // Walk-in Glass Rain Shower at North-East corner (x: +7.35..+8.6, z: -3.2..-1.85)
  addBox(furnitureGroup, 1.2, 2.65, 0.03, materials.architecturalGlass, 7.95, 1.325, -1.85, false, false, false);
  addBox(furnitureGroup, 1.2, 0.045, 0.05, materials.matteBlackMetal, 7.95, 2.65, -1.85, true, false, false);
  addBox(furnitureGroup, 1.2, 0.025, 0.04, materials.matteBlackMetal, 7.95, 0.022, -1.85, false, false, false);
  addBox(furnitureGroup, 0.045, 2.65, 0.05, materials.matteBlackMetal, 7.35, 1.325, -1.85, true, false, false);
  addBox(furnitureGroup, 0.3, 0.02, 0.3, materials.matteBlackMetal, 7.95, 3.0, -2.52, false, false, false);
  addCylinder(furnitureGroup, 0.014, 0.014, 0.38, 10, materials.matteBlackMetal, 7.95, 3.195, -2.52, true, false);
  addCylinder(furnitureGroup, 0.032, 0.032, 0.016, 12, materials.matteBlackMetal, 7.95, 3.35, -2.52, false, false);
  // Two Wall Towel Bars + Hanging Towels on West shower wall (x = 6.32)
  [1.45, 0.95].forEach((ty) => {
    addBox(furnitureGroup, 0.05, 0.02, 0.55, materials.matteBlackMetal, 6.35, ty, -2.5, false, false, false);
    addBox(furnitureGroup, 0.03, 0.36, 0.42, materials.accentFabric, 6.37, ty - 0.18, -2.5, true, true, false);
  });

  // --- F. DORMITORIOS 2 Y 3 + BAÑOS SECUNDARIOS ---
  // Bedroom 2 (x: -1.4..+1.8, z: +1.8..+5.2) — matches Modern_minimalist_bedroom_interior_b4fa4d2e.jpg
  addBox(furnitureGroup, 2.35, 0.02, 2.25, materials.juteRug, 0.2, 0.01, 3.55, false, true, false);
  // Limewash accent wall & ceiling oak trim on East wall (x = +1.68)
  addBox(furnitureGroup, 0.04, 3.3, 3.25, materials.limewashWall, 1.67, 1.65, 3.5, false, true, false);
  addBox(furnitureGroup, 0.08, 0.1, 3.25, materials.woodBeam, 1.64, 3.34, 3.5, false, false, false);
  addBox(furnitureGroup, 0.06, 0.04, 3.1, materials.ledWarmStrip, -1.24, 3.32, 3.5, false, false, false);
  // Oak Bed positioned against East wall facing West wardrobe
  addRoundedBox(furnitureGroup, 1.95, 0.24, 1.72, 0.04, materials.woodBeam, 0.7, 0.14, 3.55, true, true, true);
  addBox(furnitureGroup, 0.08, 0.95, 1.72, materials.woodBeam, 1.62, 0.48, 3.55, true, true, false);
  addRoundedBox(furnitureGroup, 1.82, 0.26, 1.6, 0.07, materials.boucleSofa, 0.68, 0.36, 3.55, true, true, false);
  addRoundedBox(furnitureGroup, 1.25, 0.29, 1.64, 0.08, materials.accentFabric, 0.38, 0.38, 3.55, true, true, false);
  [3.15, 3.95].forEach((pz) => {
    const bp = addRoundedBox(furnitureGroup, 0.22, 0.3, 0.62, 0.06, materials.boucleSofa, 1.44, 0.54, pz, true, true, false);
    bp.rotation.z = 0.45;
  });
  // Nightstand + Ceramic Lamp with Conical Shade
  addRoundedBox(furnitureGroup, 0.44, 0.46, 0.48, 0.02, materials.woodBeam, 1.44, 0.23, 2.42, true, true, false);
  addCylinder(furnitureGroup, 0.08, 0.1, 0.16, 14, materials.ceramicWhite, 1.44, 0.54, 2.42, true, false);
  const b2Shade = new THREE.Mesh(ensureUv1(new THREE.ConeGeometry(0.14, 0.18, 16)), materials.boucleSofa);
  b2Shade.position.set(1.44, 0.68, 2.42);
  furnitureGroup.add(b2Shade);
  // Floor-to-ceiling Sliding Oak Wardrobe Doors on West wall (x = -1.26) with recessed black pulls
  addBox(furnitureGroup, 0.12, 2.7, 2.25, materials.woodFloor, -1.25, 1.35, 3.55, true, true, false, { uvMode: 'door' });
  addBox(furnitureGroup, 0.02, 0.22, 0.03, materials.matteBlackMetal, -1.18, 1.15, 3.45, false, false, false);
  addBox(furnitureGroup, 0.02, 0.22, 0.03, materials.matteBlackMetal, -1.18, 1.15, 4.55, false, false, false);
  buildPleatedCurtain(furnitureGroup, -0.45, 1.68, 5.02, 0.48, 3.3, 'x');

  // Bathrooms 2 & 3 + Bedroom 3
  addBox(furnitureGroup, 1.45, 0.26, 0.52, materials.travertine, 3.2, 0.78, 4.82, true, true, false);
  addBox(furnitureGroup, 1.35, 1.15, 0.04, materials.mirrorSurface, 3.2, 1.65, 5.04, false, false, false);
  addBox(furnitureGroup, 2.4, 0.02, 2.2, materials.juteRug, 6.6, 0.01, 3.65, false, true, false);
  addRoundedBox(furnitureGroup, 1.95, 0.24, 1.72, 0.04, materials.woodBeam, 7.1, 0.14, 3.65, true, true, true);
  addRoundedBox(furnitureGroup, 1.82, 0.26, 1.6, 0.07, materials.boucleSofa, 7.1, 0.36, 3.65, true, true, false);

  // --- G. GARAJE MINIMALISTA CON 2 VEHÍCULOS DE ESCALA REAL 1:1 (x: -7.7..-2.8, z: +2.65..+8.85) ---
  // Custom Matte Anthracite Modular Wall Cabinetry + Illuminated Desk Niche along East wall (x = -2.96)
  addBox(furnitureGroup, 0.52, 2.75, 1.6, materials.cabinetMatteDark, -3.02, 1.375, 5.0, true, true, true);
  // Recessed illuminated niche bay
  addBox(furnitureGroup, 0.48, 0.05, 1.35, materials.cabinetMatteDark, -3.02, 0.76, 6.48, true, true, false);
  addBox(furnitureGroup, 0.46, 0.75, 1.35, materials.cabinetMatteDark, -3.02, 2.38, 6.48, true, true, false);
  addBox(furnitureGroup, 0.05, 0.025, 1.28, materials.ledWarmStrip, -3.18, 1.98, 6.48, false, false, false);
  // EV Wall Charger on South-West pillar
  addBox(furnitureGroup, 0.14, 0.42, 0.24, materials.matteBlackMetal, -7.52, 1.35, 8.2, true, false, false);
  addBox(furnitureGroup, 0.03, 0.12, 0.16, materials.ledCoolGarage, -7.44, 1.42, 8.2, false, false, false);

  /**
   * Sculpted 1:1 Scale Luxury Vehicle Builder (~4.45m long x 1.86m wide)
   */
  function buildLuxuryCar(cx, cz, bodyMat, isSuv = false, facingNorth = true) {
    const car = new THREE.Group();
    car.position.set(cx, 0, cz);
    if (!facingNorth) car.rotation.y = Math.PI;
    furnitureGroup.add(car);
    colliders.push({ minX: cx - 0.96, maxX: cx + 0.96, minZ: cz - 2.28, maxZ: cz + 2.28 });

    const w = 1.84;
    const len = 4.46;
    const beltY = isSuv ? 0.88 : 0.72;
    const roofY = isSuv ? 1.48 : 1.24;

    // 1. Extruded Aerodynamic Lower Chassis (front nose -X2d -> -Z, rear tail +X2d -> +Z)
    const lowerShape = new THREE.Shape();
    lowerShape.moveTo(-2.18, 0.22);
    lowerShape.lineTo(-2.22, 0.42);
    lowerShape.lineTo(-2.12, isSuv ? 0.72 : 0.56);
    lowerShape.lineTo(-1.08, beltY);
    lowerShape.lineTo(1.94, isSuv ? 0.94 : 0.8);
    lowerShape.lineTo(2.22, isSuv ? 0.78 : 0.68);
    lowerShape.lineTo(2.22, 0.32);
    lowerShape.lineTo(2.02, 0.24);
    lowerShape.closePath();

    const lowerDepth = w - 0.12;
    const lowerGeo = ensureUv1(new THREE.ExtrudeGeometry(lowerShape, {
      depth: lowerDepth,
      bevelEnabled: true,
      bevelThickness: 0.05,
      bevelSize: 0.04,
      bevelSegments: 3
    }));
    lowerGeo.translate(0, 0, -lowerDepth * 0.5);
    lowerGeo.rotateY(-Math.PI * 0.5);
    const lowerMesh = new THREE.Mesh(lowerGeo, bodyMat);
    lowerMesh.castShadow = true;
    lowerMesh.receiveShadow = true;
    car.add(lowerMesh);

    // 2. Narrower Tapered Upper Cabin & Fastback Pillars
    const cabinShape = new THREE.Shape();
    cabinShape.moveTo(-1.02, beltY - 0.03);
    cabinShape.lineTo(-0.22, roofY);
    cabinShape.lineTo(isSuv ? 1.38 : 0.68, roofY);
    cabinShape.lineTo(isSuv ? 1.88 : 1.76, beltY - 0.01);
    cabinShape.closePath();

    const cabinDepth = w * 0.74;
    const cabinGeo = ensureUv1(new THREE.ExtrudeGeometry(cabinShape, {
      depth: cabinDepth,
      bevelEnabled: true,
      bevelThickness: 0.04,
      bevelSize: 0.035,
      bevelSegments: 3
    }));
    cabinGeo.translate(0, 0, -cabinDepth * 0.5);
    cabinGeo.rotateY(-Math.PI * 0.5);
    const cabinMesh = new THREE.Mesh(cabinGeo, bodyMat);
    cabinMesh.castShadow = true;
    cabinMesh.receiveShadow = true;
    car.add(cabinMesh);

    // 3. Flush Tinted Windshield, Side & Rear Glazing Wrap
    const glassShape = new THREE.Shape();
    glassShape.moveTo(-0.92, beltY + 0.02);
    glassShape.lineTo(-0.18, roofY - 0.045);
    glassShape.lineTo(isSuv ? 1.3 : 0.64, roofY - 0.045);
    glassShape.lineTo(isSuv ? 1.74 : 1.62, beltY + 0.03);
    glassShape.closePath();

    const glassDepth = cabinDepth + 0.028;
    const glassGeo = ensureUv1(new THREE.ExtrudeGeometry(glassShape, {
      depth: glassDepth,
      bevelEnabled: true,
      bevelThickness: 0.012,
      bevelSize: 0.012,
      bevelSegments: 2
    }));
    glassGeo.translate(0, 0, -glassDepth * 0.5);
    glassGeo.rotateY(-Math.PI * 0.5);
    const glassMat = bodyMat === materials.carStealthBlack ? materials.architecturalGlass : materials.carStealthBlack;
    const glassMesh = new THREE.Mesh(glassGeo, glassMat);
    if (glassMat === materials.architecturalGlass) aoExcludeMeshes.push(glassMesh);
    car.add(glassMesh);

    // Lower matte black diffuser/splitter skirt & grille
    addBox(car, w * 0.92, 0.08, len * 0.94, materials.matteBlackMetal, 0, 0.24, 0, false, false, false);
    addBox(car, w * 0.66, 0.14, 0.05, materials.matteBlackMetal, 0, 0.38, -len * 0.495, false, false, false);

    // Aerodynamic side wing mirrors
    addBox(car, 0.17, 0.075, 0.11, bodyMat, -w * 0.48, beltY + 0.06, -0.58, true, false, false);
    addBox(car, 0.17, 0.075, 0.11, bodyMat, w * 0.48, beltY + 0.06, -0.58, true, false, false);

    // Slim LED Headlights (-Z) & Rear Crimson Light Bar (+Z)
    addBox(car, 0.34, 0.035, 0.04, materials.ledCoolGarage, -0.58, beltY - 0.14, -len * 0.49, false, false, false);
    addBox(car, 0.34, 0.035, 0.04, materials.ledCoolGarage, 0.58, beltY - 0.14, -len * 0.49, false, false, false);
    addBox(car, 1.46, 0.04, 0.045, materials.carTaillightRed, 0, beltY - 0.08, len * 0.492, false, false, false);

    // 4 Recessed Alloy Wheels + Wheel Wells + Multi-Spoke Rims
    const wellGeo = applyCylinderUVs(new THREE.CylinderGeometry(0.41, 0.41, 0.28, 22), 0.41, 0.41, 0.28, materials.matteBlackMetal);
    wellGeo.rotateZ(Math.PI * 0.5);
    const tireGeo = applyCylinderUVs(new THREE.CylinderGeometry(0.33, 0.33, 0.24, 28), 0.33, 0.33, 0.24, materials.matteBlackMetal);
    tireGeo.rotateZ(Math.PI * 0.5);
    const rimGeo = applyCylinderUVs(new THREE.CylinderGeometry(0.22, 0.22, 0.255, 18), 0.22, 0.22, 0.255, materials.carMetallicSilver);
    rimGeo.rotateZ(Math.PI * 0.5);

    [
      [-0.81, 0.33, -1.36],
      [0.81, 0.33, -1.36],
      [-0.81, 0.33, 1.36],
      [0.81, 0.33, 1.36]
    ].forEach(([wx, wy, wz]) => {
      const well = new THREE.Mesh(wellGeo, materials.matteBlackMetal);
      well.position.set(wx * 0.88, wy + 0.02, wz);
      car.add(well);

      const tire = new THREE.Mesh(tireGeo, materials.matteBlackMetal);
      tire.position.set(wx, wy, wz);
      tire.castShadow = true;
      car.add(tire);

      const rim = new THREE.Mesh(rimGeo, materials.carMetallicSilver);
      rim.position.set(wx, wy, wz);
      car.add(rim);
    });
  }

  // Left Bay: Matte Stealth Black Electric SUV (facing Camera -Z) | Right Bay: Silver Flagship Sedan (facing Doors +Z)
  buildLuxuryCar(-6.32, 6.15, materials.carStealthBlack, true, true);
  buildLuxuryCar(-4.22, 6.15, materials.carMetallicSilver, false, false);

  // ============================================================================
  // 5. EXTERIOR PATIO FURNITURE, LAWN WITH CUTOUT & MEDITERRANEAN PINE FOREST
  // ============================================================================
  // 4 Poolside Sun Loungers aligned South of Pool (matching Floor Plan!)
  [3.0, 4.15, 5.3, 6.45].forEach((lx) => {
    const lounger = new THREE.Group();
    lounger.position.set(lx, 0, -4.35);
    exteriorGroup.add(lounger);
    addRoundedBox(lounger, 0.72, 0.1, 1.88, 0.04, materials.woodBeam, 0, 0.22, 0, true, true, false);
    addRoundedBox(lounger, 0.66, 0.08, 1.24, 0.04, materials.boucleSofa, 0, 0.3, -0.25, true, true, false);
    const backRest = addRoundedBox(lounger, 0.66, 0.08, 0.58, 0.04, materials.boucleSofa, 0, 0.45, 0.58, true, true, false);
    backRest.rotation.x = -0.46;
  });

  // Outdoor Dining Table + 6 Chairs on West Terrace (x = -3.3, z = -6.0)
  addRoundedBox(exteriorGroup, 2.25, 0.06, 1.0, 0.02, materials.woodBeam, -3.3, 0.74, -6.0, true, true, true);
  addBox(exteriorGroup, 0.07, 0.72, 0.88, materials.matteBlackMetal, -4.25, 0.36, -6.0, true, true, false);
  addBox(exteriorGroup, 0.07, 0.72, 0.88, materials.matteBlackMetal, -2.35, 0.36, -6.0, true, true, false);
  [-4.0, -3.3, -2.6].forEach((ox) => {
    addRoundedBox(exteriorGroup, 0.42, 0.44, 0.42, 0.04, materials.accentFabric, ox, 0.24, -6.68, true, true, false);
    addRoundedBox(exteriorGroup, 0.42, 0.44, 0.42, 0.04, materials.accentFabric, ox, 0.24, -5.32, true, true, false);
  });

  // Outdoor Chill-Out Lounge Set (x = -0.3, z = -6.9)
  addRoundedBox(exteriorGroup, 2.15, 0.38, 0.86, 0.06, materials.boucleSofa, -0.3, 0.21, -7.85, true, true, true);
  addRoundedBox(exteriorGroup, 0.86, 0.38, 1.55, 0.06, materials.boucleSofa, -1.25, 0.21, -6.75, true, true, true);
  addRoundedBox(exteriorGroup, 0.86, 0.38, 0.86, 0.06, materials.boucleSofa, 0.35, 0.21, -6.35, true, true, true);
  addRoundedBox(exteriorGroup, 0.92, 0.3, 0.92, 0.03, materials.travertine, -0.35, 0.15, -6.72, true, true, false);

  // --- GROUND & LAWN WITH EXACT RECTANGULAR CUTOUTS FOR VILLA + POOL ---
  // Note: Extrude/Shape in XY rotated -90 deg on X maps Shape (x, y) -> World (x, -y)
  const terrainShape = new THREE.Shape();
  terrainShape.absarc(0, 0, 145, 0, Math.PI * 2, false);
  const villaHole = new THREE.Path();
  // Cut out Villa + Terrace + Pool footprint: X [-7.8..8.7], Z [-9.7..8.9] -> Shape Y [-8.9..9.7]
  villaHole.moveTo(-7.8, -8.9);
  villaHole.lineTo(8.7, -8.9);
  villaHole.lineTo(8.7, 9.7);
  villaHole.lineTo(-7.8, 9.7);
  villaHole.closePath();
  terrainShape.holes.push(villaHole);

  const groundGeo = new THREE.ShapeGeometry(terrainShape, 48);
  groundGeo.rotateX(-Math.PI * 0.5);
  {
    const gUv = groundGeo.attributes.uv;
    for (let i = 0; i < gUv.count; i++) {
      gUv.setXY(i, gUv.getX(i) * 0.16, gUv.getY(i) * 0.16);
    }
    gUv.needsUpdate = true;
    ensureUv1(groundGeo);
  }
  const groundMesh = new THREE.Mesh(groundGeo, materials.pineSoil);
  groundMesh.position.y = -0.14;
  groundMesh.receiveShadow = true;
  exteriorGroup.add(groundMesh);

  // Manicured Green Lawn Ring around Villa + Pool (X: -14..+15, Z: -16..+13 with exact pool/villa cutout)
  const lawnShape = new THREE.Shape();
  lawnShape.moveTo(-14.5, -13.5);
  lawnShape.lineTo(15.0, -13.5);
  lawnShape.lineTo(15.0, 16.5);
  lawnShape.lineTo(-14.5, 16.5);
  lawnShape.closePath();

  const lawnHole = new THREE.Path();
  lawnHole.moveTo(-7.72, -8.85);
  lawnHole.lineTo(-2.78, -8.85);
  lawnHole.lineTo(-2.78, -5.22);
  lawnHole.lineTo(8.62, -5.22);
  lawnHole.lineTo(8.62, 9.62);
  lawnHole.lineTo(-5.8, 9.62);
  lawnHole.lineTo(-5.8, 4.82);
  lawnHole.lineTo(-7.72, 4.82);
  lawnHole.closePath();
  lawnShape.holes.push(lawnHole);

  const lawnGeo = new THREE.ShapeGeometry(lawnShape);
  lawnGeo.rotateX(-Math.PI * 0.5);
  {
    const lUv = lawnGeo.attributes.uv;
    for (let i = 0; i < lUv.count; i++) {
      lUv.setXY(i, lUv.getX(i) * 0.22, lUv.getY(i) * 0.22);
    }
    lUv.needsUpdate = true;
    ensureUv1(lawnGeo);
  }
  const lawnMesh = new THREE.Mesh(lawnGeo, materials.lawnGrass);
  lawnMesh.position.y = -0.1;
  lawnMesh.receiveShadow = true;
  exteriorGroup.add(lawnMesh);

  // Japanese Travertine Stepping Stones on North-West Lawn & South Entry Path
  for (let s = 0; s < 9; s++) {
    addBox(exteriorGroup, 0.96, 0.045, 0.45, materials.travertine, -6.2 + s * 0.46, -0.075, -9.95 - s * 0.42, false, true, false);
  }
  for (let s = 0; s < 6; s++) {
    addBox(exteriorGroup, 1.15, 0.045, 0.5, materials.travertine, -2.2, -0.075, 5.75 + s * 0.78, false, true, false);
  }

  // --- ORGANIC MEDITERRANEAN UMBRELLA PINES (Pinus pinea) — Connected Trunks, Branches & Textured Crowns ---
  const pineTreesGroup = new THREE.Group();
  pineTreesGroup.name = 'PineTreesGroup';
  exteriorGroup.add(pineTreesGroup);

  const UP_AXIS = new THREE.Vector3(0, 1, 0);

  function createBranchGeo(pStart, pEnd, rStart, rEnd) {
    const dir = new THREE.Vector3().subVectors(pEnd, pStart);
    const len = dir.length();
    const geo = ensureUv1(new THREE.CylinderGeometry(rEnd, rStart, len, 8));
    const mid = pStart.clone().addScaledVector(dir, 0.5);
    const quat = new THREE.Quaternion().setFromUnitVectors(UP_AXIS, dir.normalize());
    const mat4 = new THREE.Matrix4().compose(mid, quat, new THREE.Vector3(1, 1, 1));
    geo.applyMatrix4(mat4);
    return geo;
  }

  function makeOrganicFoliageCluster(rx, ry, rz, seed) {
    const geo = new THREE.IcosahedronGeometry(1.0, 2);
    const pos = geo.attributes.position;
    for (let i = 0; i < pos.count; i++) {
      const vx = pos.getX(i);
      const vy = pos.getY(i);
      const vz = pos.getZ(i);
      const bump = 1.0 + 0.14 * Math.sin(vx * 3.7 + seed) * Math.cos(vz * 4.1 - seed) + 0.08 * Math.sin(vy * 5.2 + seed);
      // Flatten underside slightly like authentic Pinus pinea umbrella crown
      const flatY = vy < 0 ? vy * 0.55 : vy;
      pos.setXYZ(i, vx * rx * bump, flatY * ry * bump, vz * rz * bump);
    }
    geo.computeVertexNormals();
    return ensureUv1(geo);
  }

  // Cache 3 organic foliage cluster geometries for high FPS
  const foliageGeoPool = [
    makeOrganicFoliageCluster(2.3, 0.85, 2.2, 1.1),
    makeOrganicFoliageCluster(1.85, 0.72, 1.75, 2.7),
    makeOrganicFoliageCluster(1.55, 0.65, 1.5, 4.3)
  ];

  // Near & Midground Umbrella Pines framing Exterior Hero & every Interior Window
  const pinePositions = [
    [-12.2, -14.2, 1.12], [-14.0, -6.5, 1.24], [-13.2, 0.8, 1.1], [-12.8, 7.6, 1.08],
    [-6.2, -18.2, 1.22], [-1.2, -17.8, 1.28], [4.0, -17.4, 1.22], [9.2, -16.5, 1.18],
    [13.2, -11.8, 1.22], [13.4, -5.0, 1.15], [13.2, 0.8, 1.2], [12.8, 6.8, 1.12],
    [-16.5, -14.0, 1.35], [0.5, -22.5, 1.42], [15.5, -15.0, 1.3], [-4.5, 13.8, 1.16],
    [2.5, 12.6, 1.18], [7.8, 12.2, 1.14], [-15.2, 4.5, 1.25], [16.4, -2.5, 1.28],
    // Outer second-ring forest canopy so NO window ever sees bare horizon
    [-24, -24, 1.5], [-12, -26, 1.48], [2, -28, 1.55], [16, -26, 1.46],
    [26, -16, 1.5], [24, -4, 1.45], [24, 8, 1.4], [18, 20, 1.45],
    [4, 22, 1.5], [-10, 22, 1.45], [-22, 16, 1.5], [-25, 2, 1.48], [-24, -10, 1.52]
  ];

  // Canonical merged pine bark geometry (3 trunk segments + 5 branches) -> 1 InstancedMesh
  const barkSeed = 0.7;
  const p0 = new THREE.Vector3(0, 0, 0);
  const p1 = new THREE.Vector3(Math.sin(barkSeed) * 0.14, 2.6, Math.cos(barkSeed) * 0.1);
  const p2 = new THREE.Vector3(Math.sin(barkSeed + 1.2) * 0.22, 5.3, Math.cos(barkSeed + 1.2) * 0.14);
  const p3 = new THREE.Vector3(Math.sin(barkSeed + 2.1) * 0.16, 7.2, Math.cos(barkSeed + 2.1) * 0.08);
  const branchTargets = [
    new THREE.Vector3(-1.85, 8.7, 0.85),
    new THREE.Vector3(1.9, 8.65, 0.65),
    new THREE.Vector3(0.4, 8.85, -1.95),
    new THREE.Vector3(-0.75, 8.6, -1.45),
    new THREE.Vector3(0.15, 9.15, 0.35)
  ];
  const forkBase = p3.clone().add(new THREE.Vector3(0, -0.35, 0));
  const barkParts = [
    createBranchGeo(p0, p1, 0.34, 0.28),
    createBranchGeo(p1, p2, 0.28, 0.22),
    createBranchGeo(p2, p3, 0.22, 0.16),
    ...branchTargets.map((endPt) => createBranchGeo(forkBase, endPt, 0.13, 0.055))
  ];
  const canonicalBarkGeo = ensureUv1(mergeGeometries(barkParts, false));
  barkParts.forEach((g) => g.dispose());

  const pineBarkInst = new THREE.InstancedMesh(canonicalBarkGeo, materials.pineBark, pinePositions.length);
  pineBarkInst.castShadow = true;
  pineBarkInst.receiveShadow = true;

  const pineDummy = new THREE.Object3D();
  const clusterDummy = new THREE.Object3D();
  const clusterMatrix = new THREE.Matrix4();
  const pineFoliageBuckets = new Map();

  pinePositions.forEach(([px, pz, sc], pIdx) => {
    const seed = pIdx * 1.73;
    pineDummy.position.set(px, -0.14, pz);
    pineDummy.scale.setScalar(sc);
    pineDummy.rotation.set(0, seed * 1.37, 0);
    pineDummy.updateMatrix();
    pineBarkInst.setMatrixAt(pIdx, pineDummy.matrix);

    branchTargets.forEach((endPt, bIdx) => {
      const poolIdx = (bIdx + Math.floor(seed)) % foliageGeoPool.length;
      const matKey = bIdx % 2 === 0 ? 'pineNeedles' : 'pineShrubLight';
      const bucketKey = `${poolIdx}|${matKey}`;
      if (!pineFoliageBuckets.has(bucketKey)) {
        pineFoliageBuckets.set(bucketKey, { poolIdx, matKey, matrices: [] });
      }
      clusterDummy.position.copy(endPt).add(new THREE.Vector3(0, 0.35, 0));
      clusterDummy.rotation.set(0, bIdx * 1.1, 0);
      clusterDummy.scale.set(1, 1, 1);
      clusterDummy.updateMatrix();
      clusterMatrix.multiplyMatrices(pineDummy.matrix, clusterDummy.matrix);
      pineFoliageBuckets.get(bucketKey).matrices.push(clusterMatrix.clone());
    });

    const crownKey = `0|pineNeedles`;
    if (!pineFoliageBuckets.has(crownKey)) {
      pineFoliageBuckets.set(crownKey, { poolIdx: 0, matKey: 'pineNeedles', matrices: [] });
    }
    clusterDummy.position.set(0.1, 9.35, -0.15);
    clusterDummy.rotation.set(0, 0, 0);
    clusterDummy.scale.set(1.28, 0.92, 1.24);
    clusterDummy.updateMatrix();
    clusterMatrix.multiplyMatrices(pineDummy.matrix, clusterDummy.matrix);
    pineFoliageBuckets.get(crownKey).matrices.push(clusterMatrix.clone());
  });
  pineBarkInst.instanceMatrix.needsUpdate = true;
  pineTreesGroup.add(pineBarkInst);
  instancedExcludes.add(pineBarkInst);

  for (const bucket of pineFoliageBuckets.values()) {
    const inst = new THREE.InstancedMesh(
      foliageGeoPool[bucket.poolIdx],
      materials[bucket.matKey],
      bucket.matrices.length
    );
    inst.castShadow = true;
    inst.receiveShadow = true;
    bucket.matrices.forEach((m, i) => inst.setMatrixAt(i, m));
    inst.instanceMatrix.needsUpdate = true;
    pineTreesGroup.add(inst);
    instancedExcludes.add(inst);
  }

  // Distant Continuous Forest Tree-Line Silhouette Ring (prevents flat horizon behind windows)
  const treeLineCount = 64;
  const treeLineGeo = foliageGeoPool[0];
  const treeLineInst = new THREE.InstancedMesh(treeLineGeo, materials.pineNeedles, treeLineCount);
  const dummy = new THREE.Object3D();
  for (let i = 0; i < treeLineCount; i++) {
    const a = (i / treeLineCount) * Math.PI * 2;
    const rad = 46 + (i % 4) * 9;
    dummy.position.set(Math.cos(a) * rad, 3.2 + (i % 3) * 1.2, Math.sin(a) * rad);
    dummy.scale.set(3.2 + (i % 3) * 0.8, 4.4 + (i % 4) * 0.9, 3.2 + (i % 3) * 0.8);
    dummy.rotation.y = a;
    dummy.updateMatrix();
    treeLineInst.setMatrixAt(i, dummy.matrix);
  }
  treeLineInst.instanceMatrix.needsUpdate = true;
  exteriorGroup.add(treeLineInst);
  instancedExcludes.add(treeLineInst);

  // Mediterranean Shrubs & Rosemary Hedges (InstancedMesh per geometry/material bucket)
  const shrubPositions = [
    [-4.6, -10.3], [-3.2, -10.5], [-1.7, -10.4], [-0.2, -10.2], [8.8, -8.6],
    [9.1, -6.2], [9.2, -2.5], [9.1, 0.2], [-8.4, -2.6], [-8.5, 1.2],
    [-8.6, 2.8], [-1.3, 6.6], [1.65, 6.35], [5.8, 6.0], [7.4, 6.1],
    [10.2, -4.0], [10.4, -1.2], [-10.2, -7.8], [-10.5, -1.0]
  ];
  const shrubBuckets = new Map();
  shrubPositions.forEach(([sx, sz], idx) => {
    const poolIdx = (idx + 1) % 3;
    const matKey = idx % 2 === 0 ? 'pineNeedles' : 'pineShrubLight';
    const bKey = `${poolIdx}|${matKey}`;
    if (!shrubBuckets.has(bKey)) shrubBuckets.set(bKey, { poolIdx, matKey, matrices: [] });
    dummy.position.set(sx, 0.28, sz);
    dummy.scale.set(0.45, 0.72, 0.45);
    dummy.rotation.set(0, idx * 0.9, 0);
    dummy.updateMatrix();
    shrubBuckets.get(bKey).matrices.push(dummy.matrix.clone());
  });
  for (const bucket of shrubBuckets.values()) {
    const shrubInst = new THREE.InstancedMesh(
      foliageGeoPool[bucket.poolIdx],
      materials[bucket.matKey],
      bucket.matrices.length
    );
    shrubInst.castShadow = true;
    shrubInst.receiveShadow = true;
    bucket.matrices.forEach((m, i) => shrubInst.setMatrixAt(i, m));
    shrubInst.instanceMatrix.needsUpdate = true;
    exteriorGroup.add(shrubInst);
    instancedExcludes.add(shrubInst);
  }

  // Ornamental Grass Tufts (Stipa / Pennisetum) -> single InstancedMesh (84 blades)
  const grassBladeGeo = ensureUv1(new THREE.ConeGeometry(0.035, 0.75, 4));
  const grassTuftOrigins = [[-8.8, -10.8], [-7.4, -11.4], [-5.8, -11.6], [-4.2, -11.5], [8.8, -9.8], [-9.2, 1.8]];
  const grassInst = new THREE.InstancedMesh(grassBladeGeo, materials.ornamentalGrass, grassTuftOrigins.length * 14);
  let grassIdx = 0;
  grassTuftOrigins.forEach(([gx, gz]) => {
    for (let b = 0; b < 14; b++) {
      const ang = (b / 14) * Math.PI * 2;
      dummy.position.set(gx + Math.cos(ang) * 0.14, -0.12 + 0.34, gz + Math.sin(ang) * 0.14);
      dummy.rotation.set(Math.sin(ang) * 0.45, 0, -Math.cos(ang) * 0.45);
      dummy.scale.set(1, 1, 1);
      dummy.updateMatrix();
      grassInst.setMatrixAt(grassIdx++, dummy.matrix);
    }
  });
  grassInst.instanceMatrix.needsUpdate = true;
  exteriorGroup.add(grassInst);
  instancedExcludes.add(grassInst);

  // Pleated Translucent Linen Curtains -> single InstancedMesh (36 folds, added to aoExcludeMeshes)
  if (curtainSpecs.length > 0) {
    const foldsPerCurtain = 9;
    const curtainUnitGeo = ensureUv1(new THREE.CylinderGeometry(0.65, 0.72, 1.0, 8));
    const cUv = curtainUnitGeo.attributes.uv;
    for (let i = 0; i < cUv.count; i++) {
      cUv.setXY(i, cUv.getX(i) * 0.6, cUv.getY(i) * 8.2);
    }
    cUv.needsUpdate = true;
    curtainUnitGeo.setAttribute('uv1', cUv);

    const curtainInst = new THREE.InstancedMesh(
      curtainUnitGeo,
      materials.sheerCurtain,
      curtainSpecs.length * foldsPerCurtain
    );
    const parentObj = new THREE.Object3D();
    const foldObj = new THREE.Object3D();
    const combinedMat4 = new THREE.Matrix4();
    let cIdx = 0;

    curtainSpecs.forEach(({ x, y, z, width, height, axis }) => {
      parentObj.position.set(x, y, z);
      parentObj.rotation.set(0, axis === 'z' ? Math.PI * 0.5 : 0, 0);
      parentObj.scale.set(1, 1, 1);
      parentObj.updateMatrix();

      const foldW = width / foldsPerCurtain;
      for (let i = 0; i < foldsPerCurtain; i++) {
        const fx = -width * 0.5 + (i + 0.5) * foldW;
        const fz = (i % 2 === 0 ? 1 : -1) * 0.024;
        foldObj.position.set(fx, 0, fz);
        foldObj.rotation.set(0, 0, 0);
        foldObj.scale.set(foldW, height, foldW);
        foldObj.updateMatrix();
        combinedMat4.multiplyMatrices(parentObj.matrix, foldObj.matrix);
        curtainInst.setMatrixAt(cIdx++, combinedMat4);
      }
    });
    curtainInst.instanceMatrix.needsUpdate = true;
    furnitureGroup.add(curtainInst);
    aoExcludeMeshes.push(curtainInst);
    instancedExcludes.add(curtainInst);
  }

  // ============================================================================
  // 5B. GROUP-SCOPED STATIC GEOMETRY MERGING (VR Draw-Call Optimization)
  // ============================================================================
  const disposedSourceGeos = new Set();

  function mergeStaticGroup(targetGroup, { excludeNodes = new Set(), excludeMeshes = new Set() } = {}) {
    targetGroup.updateMatrixWorld(true);
    const invGroup = targetGroup.matrixWorld.clone().invert();
    const aoSet = new Set(aoExcludeMeshes);
    const buckets = new Map();

    const collectMeshes = (node) => {
      if (excludeNodes.has(node)) return;
      if (node.isMesh && !node.isInstancedMesh && !excludeMeshes.has(node)) {
        const matUuid = node.material?.uuid || 'none';
        const isAoEx = aoSet.has(node) ? 1 : 0;
        const key = `${matUuid}|${node.castShadow ? 1 : 0}|${node.receiveShadow ? 1 : 0}|${isAoEx}`;
        if (!buckets.has(key)) buckets.set(key, []);
        buckets.get(key).push(node);
      }
      for (let i = 0; i < node.children.length; i++) {
        collectMeshes(node.children[i]);
      }
    };
    collectMeshes(targetGroup);

    const relMatrix = new THREE.Matrix4();
    for (const meshes of buckets.values()) {
      if (meshes.length < 2) continue;

      const needsNonIndexed = meshes.some((m) => m.geometry.index === null);
      const prepared = [];
      let compatible = true;

      for (const m of meshes) {
        let g = m.geometry.clone();
        relMatrix.multiplyMatrices(invGroup, m.matrixWorld);
        g.applyMatrix4(relMatrix);
        ensureUv1(g);
        if (needsNonIndexed && g.index !== null) {
          const nonIdx = g.toNonIndexed();
          g.dispose();
          g = nonIdx;
        }
        if (!g.attributes.position || !g.attributes.normal) {
          g.dispose();
          compatible = false;
          break;
        }
        prepared.push(g);
      }

      if (!compatible) {
        prepared.forEach((g) => g.dispose());
        continue;
      }

      const mergedGeo = mergeGeometries(prepared, false);
      prepared.forEach((g) => g.dispose());
      if (!mergedGeo) continue;

      mergedGeo.computeBoundingBox();
      mergedGeo.computeBoundingSphere();

      const sample = meshes[0];
      const mergedMesh = new THREE.Mesh(mergedGeo, sample.material);
      mergedMesh.castShadow = sample.castShadow;
      mergedMesh.receiveShadow = sample.receiveShadow;
      targetGroup.add(mergedMesh);

      if (aoSet.has(sample)) {
        const removedSet = new Set(meshes);
        for (let i = aoExcludeMeshes.length - 1; i >= 0; i--) {
          if (removedSet.has(aoExcludeMeshes[i])) aoExcludeMeshes.splice(i, 1);
        }
        aoExcludeMeshes.push(mergedMesh);
      }

      for (const m of meshes) {
        if (m.parent) m.parent.remove(m);
        disposedSourceGeos.add(m.geometry);
      }
    }

    // Prune decorative sub-groups left empty after merging
    for (let i = targetGroup.children.length - 1; i >= 0; i--) {
      const child = targetGroup.children[i];
      if (
        child.type === 'Group' &&
        !excludeNodes.has(child) &&
        child.children.length === 0
      ) {
        targetGroup.remove(child);
      }
    }
  }

  const doorPivotExcludes = new Set(interactiveDoors.map((d) => d.pivot));
  mergeStaticGroup(architectureGroup, { excludeNodes: doorPivotExcludes });
  mergeStaticGroup(upperWallGroup);
  mergeStaticGroup(roofGroup);
  mergeStaticGroup(exteriorGroup, {
    excludeNodes: new Set([pineTreesGroup]),
    excludeMeshes: new Set([poolWaterMesh, groundMesh, ...instancedExcludes])
  });
  mergeStaticGroup(furnitureGroup, {
    excludeMeshes: instancedExcludes
  });

  // Dispose source geometries no longer referenced by any active mesh
  const liveGeos = new Set();
  root.traverse((obj) => {
    if (obj.isMesh && obj.geometry) liveGeos.add(obj.geometry);
  });
  for (const g of disposedSourceGeos) {
    if (g && !liveGeos.has(g)) g.dispose();
  }
  disposedSourceGeos.clear();

  // ============================================================================
  // 6. INTERIOR PRACTICAL LIGHTS (Activated at Sunset & Night)
  // ============================================================================
  const lightPositions = [
    { pos: [-5.0, 3.1, -1.6], color: '#ffcf8c', baseIntensity: 1.45, dist: 10 },
    { pos: [-1.9, 2.6, -1.5], color: '#ffca80', baseIntensity: 1.5, dist: 9 },
    { pos: [1.0, 2.8, -1.5], color: '#ffd494', baseIntensity: 1.35, dist: 9 },
    { pos: [-5.6, 2.8, 1.6], color: '#ffbe73', baseIntensity: 1.35, dist: 8 },
    { pos: [4.6, 2.9, -1.4], color: '#ffca85', baseIntensity: 1.45, dist: 9 },
    { pos: [7.4, 2.9, -0.8], color: '#ffe0b2', baseIntensity: 1.35, dist: 8 },
    { pos: [0.2, 2.9, 3.5], color: '#ffca85', baseIntensity: 1.15, dist: 8 },
    { pos: [-5.25, 3.0, 5.7], color: '#dfe9f5', baseIntensity: 0.72, dist: 10 }
  ];

  lightPositions.forEach((lp) => {
    const pt = new THREE.PointLight(lp.color, lp.baseIntensity * 0.2, lp.dist, 1.5);
    pt.position.set(...lp.pos);
    root.add(pt);
    practicalLights.push({ light: pt, baseIntensity: lp.baseIntensity });
  });

  /**
   * Dollhouse Level Controller ('roof' | 'no-roof' | 'cutaway')
   */
  function setDollhouseLevel(level = 'no-roof') {
    if (level === 'roof') {
      roofGroup.visible = true;
      upperWallGroup.visible = true;
      pineTreesGroup.visible = true;
    } else if (level === 'no-roof') {
      roofGroup.visible = false;
      upperWallGroup.visible = true;
      pineTreesGroup.visible = false;
    } else if (level === 'cutaway') {
      roofGroup.visible = false;
      upperWallGroup.visible = false;
      pineTreesGroup.visible = false;
    }
  }

  function dispose() {
    const geos = new Set();
    root.traverse((obj) => {
      if (obj.isMesh && obj.geometry) {
        geos.add(obj.geometry);
      }
      if (obj.isInstancedMesh && typeof obj.dispose === 'function') {
        obj.dispose();
      }
    });
    for (const g of foliageGeoPool) geos.add(g);
    geos.add(grassBladeGeo);
    for (const g of geos) {
      g?.dispose();
    }
    poolWaterMaterial?.dispose();
    aoExcludeMeshes.length = 0;
    interactiveDoors.length = 0;
    colliders.length = 0;
    practicalLights.length = 0;
    poolLights.length = 0;
    if (root.parent) {
      root.parent.remove(root);
    }
  }

  return {
    root,
    architectureGroup,
    roofGroup,
    upperWallGroup,
    furnitureGroup,
    exteriorGroup,
    poolWaterMaterial,
    practicalLights,
    poolLights,
    colliders,
    interactiveDoors,
    aoExcludeMeshes,
    setDollhouseLevel,
    dispose
  };
}


// Рендерер WarBox на Three.js: камеры (3-е лицо, командир, наводчик, мехвод, центровка по орудию),
// рентген внутренних модулей в ангаре (без бронелистов второго контура), проверка попаданий по мешам и эффекты выстрелов.

import * as THREE from "three";
import { ARMOR_PLATE_IDS } from "./simulation.js";

export class GameRenderer {
  constructor(containerEl) {
    this.container = containerEl;
    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color(0xdbe4ee);

    const width = containerEl?.clientWidth || window.innerWidth || 800;
    const height = containerEl?.clientHeight || window.innerHeight || 600;

    this.camera = new THREE.PerspectiveCamera(55, width / height, 0.2, 2000);
    this.camera.position.set(0, 14, -26);

    this.renderer = new THREE.WebGLRenderer({ antialias: true });
    this.renderer.setSize(width, height);
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));

    if (containerEl) {
      containerEl.innerHTML = "";
      containerEl.appendChild(this.renderer.domElement);
    }

    const hemiLight = new THREE.HemisphereLight(0xffffff, 0x6b7280, 0.9);
    hemiLight.position.set(0, 100, 0);
    this.scene.add(hemiLight);

    const dirLight = new THREE.DirectionalLight(0xffffff, 1.0);
    dirLight.position.set(60, 120, 45);
    this.scene.add(dirLight);

    this.groundGroup = new THREE.Group();
    this.groundGroup.name = "GroundGroup";
    this.scene.add(this.groundGroup);

    this.entitiesGroup = new THREE.Group();
    this.entitiesGroup.name = "EntitiesGroup";
    this.scene.add(this.entitiesGroup);

    this.effectsGroup = new THREE.Group();
    this.effectsGroup.name = "EffectsGroup";
    this.scene.add(this.effectsGroup);

    this.hangarGroup = new THREE.Group();
    this.hangarGroup.name = "HangarGroup";
    this.hangarGroup.visible = false;
    this.scene.add(this.hangarGroup);

    this.visualsById = new Map();
    this.shotEffects = [];
    this.raycaster = new THREE.Raycaster();
    this._tmpOrigin = new THREE.Vector3();
    this._tmpDir = new THREE.Vector3();
    this._tmpWorldPos = new THREE.Vector3();
    this.freeCamYaw = 0;
    this.freeCamPitch = 0.25;
    this.hangarRig = null;
    this.hangarYaw = 0.6;
    this.hangarPitch = 0.28;
    this.hangarDist = 9.5;
    this.xrayEnabled = false;
    this.savedMaterials = new WeakMap();

    window.addEventListener("resize", () => this.onResize());
  }

  onResize() {
    if (!this.container) return;
    const w = this.container.clientWidth || window.innerWidth;
    const h = this.container.clientHeight || window.innerHeight;
    if (w <= 0 || h <= 0) return;
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
    this.renderer.setSize(w, h);
  }

  centerCameraOnGun(ent) {
    if (!ent) return;
    this.freeCamYaw = ent.yaw + (ent.turretYaw || 0);
    this.freeCamPitch = Math.max(-0.25, Math.min(0.65, ent.gunPitch || 0));
  }

  setHangarMode(active) {
    this.hangarGroup.visible = Boolean(active);
    this.groundGroup.visible = !active;
    this.entitiesGroup.visible = !active;
    this.effectsGroup.visible = !active;
  }

  setHangarModel(rig) {
    this.hangarGroup.clear();
    this.hangarRig = rig;
    this.savedMaterials = new WeakMap();
    if (rig?.root) {
      rig.root.position.set(0, 0, 0);
      rig.root.rotation.set(0, 0, 0);
      this.hangarGroup.add(rig.root);
      this.applyXrayToHangar(this.xrayEnabled);
    }
  }

  setXrayEnabled(enabled) {
    this.xrayEnabled = Boolean(enabled);
    this.applyXrayToHangar(this.xrayEnabled);
  }

  isArmorPlateNode(nodeName) {
    return Boolean(nodeName && ARMOR_PLATE_IDS.includes(nodeName));
  }

  applyXrayToHangar(enabled) {
    if (!this.hangarRig?.root) return;
    this.hangarRig.root.traverse((node) => {
      if (!node.isMesh) return;
      if (!this.savedMaterials.has(node)) {
        this.savedMaterials.set(node, node.material);
      }
      if (!enabled) {
        node.material = this.savedMaterials.get(node);
        return;
      }
      if (this.isArmorPlateNode(node.name)) {
        node.material = new THREE.MeshStandardMaterial({
          color: 0x64748b,
          transparent: true,
          opacity: 0.0,
          depthWrite: false,
        });
        return;
      }
      const isInternalModule =
        node.name &&
        (node.name.startsWith("Module_") || node.name.startsWith("Crew_"));
      node.material = new THREE.MeshStandardMaterial({
        color: isInternalModule ? 0x22d3ee : 0x94a3b8,
        transparent: true,
        opacity: isInternalModule ? 0.92 : 0.18,
        wireframe: !isInternalModule,
        depthWrite: isInternalModule,
      });
    });
  }

  buildMap(mapData) {
    this.groundGroup.clear();
    const size = mapData?.size || 750;
    const grid = new THREE.GridHelper(size, 30, 0x9ca3af, 0xd1d5db);
    grid.position.y = 0.02;
    this.groundGroup.add(grid);
  }

  clearEntities() {
    this.entitiesGroup.clear();
    this.visualsById.clear();
  }

  addEntityVisual(id, rig, isPlayer = false) {
    this.visualsById.set(id, rig);
    this.entitiesGroup.add(rig.root);
    if (isPlayer) {
      this.freeCamYaw = rig.root.rotation.y || 0;
      this.freeCamPitch = 0.25;
    }
  }

  syncEntityTransformsFromSim(sim) {
    for (const [id, ent] of sim.entities.entries()) {
      const rig = this.visualsById.get(id);
      if (!rig?.root) continue;
      rig.root.position.set(ent.pos.x, ent.pos.y, ent.pos.z);
      rig.root.rotation.y = ent.yaw || 0;
      if (ent.kind === "aircraft") {
        rig.root.rotation.x = -(ent.pitch || 0);
        rig.root.rotation.z = -(ent.roll || 0);
      } else {
        rig.root.rotation.x = 0;
        rig.root.rotation.z = 0;
      }
      if (rig.turret) rig.turret.rotation.y = ent.turretYaw || 0;
      if (rig.gun) rig.gun.rotation.x = -(ent.gunPitch || 0);
      rig.root.updateMatrixWorld(true);

      if (rig.hitMeshes) {
        if (ent.modules) {
          for (const [modName, mod] of ent.modules.entries()) {
            const node = rig.hitMeshes.get(modName);
            if (node) {
              node.getWorldPosition(this._tmpWorldPos);
              mod.worldPos = { x: this._tmpWorldPos.x, y: this._tmpWorldPos.y, z: this._tmpWorldPos.z };
            }
          }
        }
        if (Array.isArray(ent.crew)) {
          for (const member of ent.crew) {
            const node = member.meshName ? rig.hitMeshes.get(member.meshName) : null;
            if (node) {
              node.getWorldPosition(this._tmpWorldPos);
              member.worldPos = { x: this._tmpWorldPos.x, y: this._tmpWorldPos.y, z: this._tmpWorldPos.z };
            }
          }
        }
      }
    }
  }

  raycastEntitySegment(prevPos, nextPos, ent) {
    const rig = this.visualsById.get(ent?.id);
    if (!rig?.hitMeshes || rig.hitMeshes.size === 0) return null;

    const dx = nextPos.x - prevPos.x;
    const dy = nextPos.y - prevPos.y;
    const dz = nextPos.z - prevPos.z;
    const segLen = Math.hypot(dx, dy, dz);
    if (segLen < 1e-6) return null;

    rig.root.updateMatrixWorld(true);
    this._tmpOrigin.set(prevPos.x, prevPos.y, prevPos.z);
    this._tmpDir.set(dx / segLen, dy / segLen, dz / segLen).normalize();
    this.raycaster.set(this._tmpOrigin, this._tmpDir);
    this.raycaster.near = 0;
    this.raycaster.far = segLen;

    const targets = Array.from(rig.hitMeshes.values());
    const hits = this.raycaster.intersectObjects(targets, true);
    if (!hits || hits.length === 0) return null;

    const best = hits[0];
    let hitMeshName = best.object?.name || null;
    let cur = best.object;
    while (cur && cur !== rig.root) {
      if (
        cur.name &&
        (ARMOR_PLATE_IDS.includes(cur.name) ||
          cur.name.startsWith("Module_") ||
          cur.name.startsWith("Crew_"))
      ) {
        hitMeshName = cur.name;
        break;
      }
      cur = cur.parent;
    }

    return {
      point: { x: best.point.x, y: best.point.y, z: best.point.z },
      meshName: hitMeshName,
      distance: best.distance,
    };
  }

  spawnShotEffect(actorId, pos) {
    const rig = this.visualsById.get(actorId);
    const origin = new THREE.Vector3();
    if (rig?.muzzle) rig.muzzle.getWorldPosition(origin);
    else origin.set(pos?.x ?? 0, (pos?.y ?? 0) + 1.2, pos?.z ?? 0);

    const flash = new THREE.Mesh(
      new THREE.SphereGeometry(0.45, 10, 8),
      new THREE.MeshBasicMaterial({ color: 0xfbbf24 })
    );
    flash.position.copy(origin);
    this.effectsGroup.add(flash);
    this.shotEffects.push({ mesh: flash, age: 0, maxAge: 0.14 });
  }

  updateHangarCamera() {
    const cx = Math.cos(this.hangarPitch) * Math.sin(this.hangarYaw) * this.hangarDist;
    const cy = Math.sin(this.hangarPitch) * this.hangarDist + 1.1;
    const cz = Math.cos(this.hangarPitch) * Math.cos(this.hangarYaw) * this.hangarDist;
    this.camera.position.set(cx, Math.max(0.6, cy), cz);
    this.camera.lookAt(0, 1.0, 0);
  }

  syncAndRender(sim) {
    if (this.hangarGroup.visible) {
      this.updateHangarCamera();
      this.renderer.render(this.scene, this.camera);
      return;
    }

    this.syncEntityTransformsFromSim(sim);

    for (const [id, ent] of sim.entities.entries()) {
      const rig = this.visualsById.get(id);
      if (!rig) continue;

      if (id === sim.activePlayerId) {
        const camSt = sim.getCameraStatus(ent);
        const slot = camSt.activeSlot || "third_person";
        if (slot === "gunner" && ent.alive) {
          const totalYaw = ent.yaw + (ent.turretYaw || 0);
          const pitch = ent.gunPitch || 0;
          const eyeX = ent.pos.x + Math.sin(totalYaw) * 0.4;
          const eyeY = ent.pos.y + 1.55;
          const eyeZ = ent.pos.z + Math.cos(totalYaw) * 0.4;
          this.camera.position.set(eyeX, eyeY, eyeZ);
          this.camera.lookAt(
            eyeX + Math.sin(totalYaw) * Math.cos(pitch) * 30,
            eyeY + Math.sin(pitch) * 30,
            eyeZ + Math.cos(totalYaw) * Math.cos(pitch) * 30
          );
        } else if (slot === "driver" && ent.alive) {
          const eyeX = ent.pos.x + Math.sin(ent.yaw) * 1.1;
          const eyeY = ent.pos.y + 1.25;
          const eyeZ = ent.pos.z + Math.cos(ent.yaw) * 1.1;
          this.camera.position.set(eyeX, eyeY, eyeZ);
          this.camera.lookAt(
            eyeX + Math.sin(ent.yaw) * 25,
            eyeY - 0.5,
            eyeZ + Math.cos(ent.yaw) * 25
          );
        } else if (slot === "commander" && ent.alive) {
          const totalYaw = ent.yaw + (ent.turretYaw || 0);
          const eyeX = ent.pos.x;
          const eyeY = ent.pos.y + 2.15;
          const eyeZ = ent.pos.z;
          this.camera.position.set(eyeX, eyeY, eyeZ);
          this.camera.lookAt(
            eyeX + Math.sin(totalYaw) * 25,
            eyeY - 1.5,
            eyeZ + Math.cos(totalYaw) * 25
          );
        } else {
          const camDist = ent.kind === "aircraft" ? 24 : 15;
          const camHeight = ent.kind === "aircraft" ? 8 : 7.5;
          const desiredX = ent.pos.x - Math.sin(this.freeCamYaw) * camDist;
          const desiredZ = ent.pos.z - Math.cos(this.freeCamYaw) * camDist;
          const desiredY = ent.pos.y + camHeight + Math.sin(this.freeCamPitch) * 6;
          this.camera.position.lerp(new THREE.Vector3(desiredX, desiredY, desiredZ), 0.14);
          this.camera.lookAt(ent.pos.x, ent.pos.y + 1.2, ent.pos.z);
        }
      }
    }

    for (let i = this.shotEffects.length - 1; i >= 0; i--) {
      const fx = this.shotEffects[i];
      fx.age += sim.fixedDt;
      const s = Math.max(0.1, 1 - fx.age / fx.maxAge);
      fx.mesh.scale.setScalar(s);
      if (fx.age >= fx.maxAge) {
        this.effectsGroup.remove(fx.mesh);
        fx.mesh.geometry.dispose();
        fx.mesh.material.dispose();
        this.shotEffects.splice(i, 1);
      }
    }

    this.renderer.render(this.scene, this.camera);
  }
}

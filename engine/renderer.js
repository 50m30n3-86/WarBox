// Рендерер WarBox на Three.js: отвечает за сцену, освещение, карту, сущности и эффекты выстрелов.

import * as THREE from "three";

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

    this.visualsById = new Map();
    this.shotEffects = [];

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
      this.camera.position.set(
        rig.root.position.x,
        rig.root.position.y + 10,
        rig.root.position.z - 18
      );
      this.camera.lookAt(rig.root.position);
    }
  }

  spawnShotEffect(actorId, pos) {
    const rig = this.visualsById.get(actorId);
    const origin = new THREE.Vector3();

    if (rig?.muzzle) {
      rig.muzzle.getWorldPosition(origin);
    } else {
      origin.set(pos?.x ?? 0, (pos?.y ?? 0) + 1.2, pos?.z ?? 0);
    }

    const flash = new THREE.Mesh(
      new THREE.SphereGeometry(0.45, 10, 8),
      new THREE.MeshBasicMaterial({ color: 0xfbbf24 })
    );
    flash.position.copy(origin);
    this.effectsGroup.add(flash);

    this.shotEffects.push({
      mesh: flash,
      age: 0,
      maxAge: 0.14,
    });
  }

  syncAndRender(sim) {
    for (const [id, ent] of sim.entities.entries()) {
      const rig = this.visualsById.get(id);
      if (!rig) continue;

      rig.root.position.set(ent.pos.x, ent.pos.y, ent.pos.z);
      rig.root.rotation.y = ent.yaw || 0;

      if (rig.turret) {
        rig.turret.rotation.y = ent.turretYaw || 0;
      }
      if (rig.gun) {
        rig.gun.rotation.x = -(ent.gunPitch || 0);
      }

      if (id === sim.activePlayerId && ent.alive) {
        const camDist = ent.kind === "aircraft" ? 24 : 16;
        const camHeight = ent.kind === "aircraft" ? 8 : 9;
        const desiredX = ent.pos.x - Math.sin(ent.yaw) * camDist;
        const desiredZ = ent.pos.z - Math.cos(ent.yaw) * camDist;
        const desiredY = ent.pos.y + camHeight;

        this.camera.position.lerp(new THREE.Vector3(desiredX, desiredY, desiredZ), 0.12);
        this.camera.lookAt(ent.pos.x, ent.pos.y + 1.2, ent.pos.z);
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
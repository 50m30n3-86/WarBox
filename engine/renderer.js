// Рендерер на Three.js: отображает состояние Simulation и плавно синхронизирует узлы.

import * as THREE from "three";
import { OrbitControls } from "three/addons/controls/OrbitControls.js";

export class GameRenderer {
  constructor(containerEl) {
    this.container = containerEl;
    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color(0x1b2028);

    this.camera = new THREE.PerspectiveCamera(
      50,
      Math.max(1, containerEl.clientWidth) / Math.max(1, containerEl.clientHeight),
      0.1,
      500
    );
    this.camera.position.set(0, 9, -14);

    this.renderer = new THREE.WebGLRenderer({ antialias: true });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    this.renderer.setSize(containerEl.clientWidth, containerEl.clientHeight);
    containerEl.appendChild(this.renderer.domElement);

    this.controls = new OrbitControls(this.camera, this.renderer.domElement);
    this.controls.enableDamping = true;

    this.scene.add(new THREE.HemisphereLight(0xdce8f8, 0x2c323b, 1.0));
    const dirLight = new THREE.DirectionalLight(0xffffff, 1.7);
    dirLight.position.set(15, 25, 15);
    this.scene.add(dirLight);

    this.groundGroup = new THREE.Group();
    this.scene.add(this.groundGroup);

    this.entitiesGroup = new THREE.Group();
    this.scene.add(this.entitiesGroup);

    this.visualsById = new Map();
    this.activePlayerId = null;

    window.addEventListener("resize", () => this.onResize());
  }

  onResize() {
    const w = Math.max(1, this.container.clientWidth);
    const h = Math.max(1, this.container.clientHeight);
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
    this.renderer.setSize(w, h);
  }

  buildMap(mapData) {
    this.groundGroup.clear();
    const size = mapData?.size || 120;
    const grid = new THREE.GridHelper(size, Math.floor(size / 4), 0x4c566a, 0x2a303c);
    this.groundGroup.add(grid);

    const ground = new THREE.Mesh(
      new THREE.PlaneGeometry(size, size),
      new THREE.MeshStandardMaterial({ color: 0x273026, roughness: 0.9 })
    );
    ground.rotation.x = -Math.PI / 2;
    ground.position.y = -0.02;
    this.groundGroup.add(ground);
  }

  clearEntities() {
    this.entitiesGroup.clear();
    this.visualsById.clear();
    this.activePlayerId = null;
  }

  addEntityVisual(entityId, visualRig, isPlayer = false) {
    this.entitiesGroup.add(visualRig.root);
    this.visualsById.set(entityId, visualRig);
    if (isPlayer) {
      this.activePlayerId = entityId;
    }
  }

  spawnShotEffect(pos, yaw, turretYaw) {
    const flash = new THREE.Mesh(
      new THREE.SphereGeometry(0.35, 8, 8),
      new THREE.MeshBasicMaterial({ color: 0xffb703 })
    );
    flash.position.set(pos.x, pos.y + 1.4, pos.z);
    this.scene.add(flash);
    setTimeout(() => this.scene.remove(flash), 90);
  }

  syncAndRender(sim) {
    for (const [id, ent] of sim.entities.entries()) {
      const rig = this.visualsById.get(id);
      if (!rig) continue;

      rig.root.position.set(ent.pos.x, ent.pos.y, ent.pos.z);
      rig.root.rotation.y = ent.yaw;

      if (rig.turret) {
        rig.turret.rotation.y = ent.turretYaw;
      }
      if (rig.gun) {
        rig.gun.rotation.x = -ent.gunPitch;
      }

      if (id === this.activePlayerId) {
        const desiredTarget = new THREE.Vector3(ent.pos.x, ent.pos.y + 1.2, ent.pos.z);
        const delta = desiredTarget.clone().sub(this.controls.target);
        this.controls.target.add(delta);
        this.camera.position.add(delta);
      }
    }

    this.controls.update();
    this.renderer.render(this.scene, this.camera);
  }
}
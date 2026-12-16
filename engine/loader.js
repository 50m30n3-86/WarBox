// Загрузчик манифестов, кампаний, миссий, баз данных и 3D-ассетов (.glb/.gltf).

import * as THREE from "three";
import { GLTFLoader } from "three/addons/loaders/GLTFLoader.js";

export class AssetLoader {
  constructor() {
    this.gltfLoader = new GLTFLoader();
    this.glbCache = new Map();
    this.jsonCache = new Map();
  }

  async loadJson(url) {
    if (this.jsonCache.has(url)) return this.jsonCache.get(url);
    const res = await fetch(url);
    if (!res.ok) throw new Error(`HTTP ${res.status} for ${url}`);
    const data = await res.json();
    this.jsonCache.set(url, data);
    return data;
  }

  async loadCampaignsIndex() {
    return this.loadJson("./campaigns/index.json");
  }

  async loadCampaign(campaignId) {
    return this.loadJson(`./campaigns/${campaignId}/campaign.json`);
  }

  async loadMission(campaignId, missionFile) {
    return this.loadJson(`./campaigns/${campaignId}/missions/${missionFile}`);
  }

  async loadMap(mapId) {
    return this.loadJson(`./data/maps/${mapId}.json`);
  }

  async loadUnitDef(unitId) {
    return this.loadJson(`./data/units/${unitId}.json`);
  }

  async loadGlbScene(url) {
    if (this.glbCache.has(url)) {
      return this.glbCache.get(url).clone(true);
    }
    return new Promise((resolve, reject) => {
      this.gltfLoader.load(
        url,
        (gltf) => {
          this.glbCache.set(url, gltf.scene);
          resolve(gltf.scene.clone(true));
        },
        undefined,
        (err) => reject(err)
      );
    });
  }

  createProceduralFallback(unitDef) {
    const root = new THREE.Group();
    root.name = "Root";

    const isInfantry = unitDef.kind === "infantry";
    if (isInfantry) {
      const body = new THREE.Mesh(
        new THREE.CapsuleGeometry(0.25, 1.0, 4, 8),
        new THREE.MeshStandardMaterial({ color: 0x8b949e, roughness: 0.7 })
      );
      body.name = "Hull";
      body.position.y = 0.85;
      root.add(body);
      return root;
    }

    const hull = new THREE.Mesh(
      new THREE.BoxGeometry(2.2, 0.7, 3.6),
      new THREE.MeshStandardMaterial({ color: 0x3f4e3a, roughness: 0.7 })
    );
    hull.name = "Hull";
    hull.position.y = 0.75;
    root.add(hull);

    const turret = new THREE.Mesh(
      new THREE.BoxGeometry(1.5, 0.55, 1.8),
      new THREE.MeshStandardMaterial({ color: 0x4b5d45, roughness: 0.65 })
    );
    turret.name = "Turret";
    turret.position.set(0, 1.38, -0.1);
    root.add(turret);

    const gun = new THREE.Mesh(
      new THREE.BoxGeometry(0.16, 0.16, 2.2),
      new THREE.MeshStandardMaterial({ color: 0x2b3036, metalness: 0.6, roughness: 0.4 })
    );
    gun.name = "Gun";
    gun.position.set(0, 1.38, 1.85);
    root.add(gun);

    const muzzle = new THREE.Object3D();
    muzzle.name = "Muzzle";
    muzzle.position.set(0, 1.38, 2.95);
    root.add(muzzle);

    return root;
  }

  async buildEntityVisual(entity, unitDef, onLog = () => {}) {
    const visualCfg = entity.infantryModelRef || unitDef.visual || { type: "procedural" };
    let object3d = null;

    if (visualCfg.type === "glb" && visualCfg.file) {
      try {
        object3d = await this.loadGlbScene(visualCfg.file);
        onLog(`GLB загружен: ${visualCfg.file}`);
      } catch (e) {
        onLog(`GLB не найден (${visualCfg.file}), использован процедурный каркас.`);
        object3d = this.createProceduralFallback(unitDef);
      }
    } else {
      object3d = this.createProceduralFallback(unitDef);
    }

    // Гибкий поиск стандартных узлов из модели друга/Blender
    const findByNames = (names) => {
      const lowerSet = new Set(names.map((n) => n.toLowerCase()));
      let found = null;
      object3d.traverse((node) => {
        if (!found && node.name && lowerSet.has(node.name.toLowerCase())) {
          found = node;
        }
      });
      return found;
    };

    const turretNode = findByNames(["Turret", "turret", "Tower"]);
    const gunNode = findByNames(["Gun", "gun", "Barrel", "Cannon"]);
    const muzzleNode = findByNames(["Muzzle", "muzzle"]);

    return {
      root: object3d,
      turret: turretNode,
      gun: gunNode,
      muzzle: muzzleNode,
    };
  }
}
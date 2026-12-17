// Загрузчик манифестов, кампаний, миссий, техники, вооружения кампании, карт и 3D-моделей (.glb/.gltf).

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

  async loadCampaignWeapon(campaignId, weaponId) {
    return this.loadJson(`./campaigns/${campaignId}/weapons/${weaponId}.json`);
  }

  async loadMap(mapId) {
    return this.loadJson(`./data/maps/${mapId}.json`);
  }

  async loadVehicleDef(unitId) {
    return this.loadJson(`./data/vehicles/units/${unitId}.json`);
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

  createProceduralFallback(kind = "vehicle", team = "neutral") {
    const root = new THREE.Group();
    root.name = "Root";

    const isBlue = team === "blue";
    const isRed = team === "red";

    if (kind === "map") {
      const ground = new THREE.Mesh(
        new THREE.PlaneGeometry(750, 750),
        new THREE.MeshStandardMaterial({ color: 0xf2f4f7, roughness: 0.9 })
      );
      ground.name = "FallbackMap750";
      ground.rotation.x = -Math.PI / 2;
      root.add(ground);
      return root;
    }

    if (kind === "infantry") {
      const color = isBlue ? 0x2563eb : isRed ? 0xdc2626 : 0x8b949e;
      const body = new THREE.Mesh(
        new THREE.BoxGeometry(0.48, 1.25, 0.3),
        new THREE.MeshStandardMaterial({ color, roughness: 0.8 })
      );
      body.name = "Hull";
      body.position.y = 0.625;
      root.add(body);

      const head = new THREE.Mesh(
        new THREE.BoxGeometry(0.28, 0.28, 0.28),
        new THREE.MeshStandardMaterial({ color: 0xd1d5db, roughness: 0.7 })
      );
      head.name = "Head";
      head.position.y = 1.42;
      root.add(head);

      const socket = new THREE.Object3D();
      socket.name = "WeaponSocket";
      socket.position.set(0.24, 1.05, 0.16);
      root.add(socket);
      return root;
    }

    if (kind === "aircraft") {
      const bodyColor = isBlue ? 0x1d4ed8 : isRed ? 0xb91c1c : 0x4b5563;
      const hull = new THREE.Mesh(
        new THREE.BoxGeometry(0.95, 0.9, 5.2),
        new THREE.MeshStandardMaterial({ color: bodyColor, roughness: 0.6 })
      );
      hull.name = "Hull";
      hull.position.y = 0.55;
      root.add(hull);

      const wingL = new THREE.Mesh(
        new THREE.BoxGeometry(3.4, 0.14, 1.25),
        new THREE.MeshStandardMaterial({ color: bodyColor, roughness: 0.65 })
      );
      wingL.name = "Wing_Left";
      wingL.position.set(-2.1, 0.05, 0.3);
      hull.add(wingL);

      const wingR = new THREE.Mesh(
        new THREE.BoxGeometry(3.4, 0.14, 1.25),
        new THREE.MeshStandardMaterial({ color: bodyColor, roughness: 0.65 })
      );
      wingR.name = "Wing_Right";
      wingR.position.set(2.1, 0.05, 0.3);
      hull.add(wingR);

      const tail = new THREE.Mesh(
        new THREE.BoxGeometry(2.1, 0.75, 0.85),
        new THREE.MeshStandardMaterial({ color: 0x374151, roughness: 0.6 })
      );
      tail.name = "Tail";
      tail.position.set(0, 0.25, -2.35);
      hull.add(tail);

      return root;
    }

    if (kind === "weapon") {
      const gun = new THREE.Mesh(
        new THREE.BoxGeometry(0.08, 0.12, 0.85),
        new THREE.MeshStandardMaterial({ color: 0x22262c, roughness: 0.4 })
      );
      gun.name = "Gun";
      gun.position.set(0, 0, 0.25);
      root.add(gun);

      const muzzle = new THREE.Object3D();
      muzzle.name = "Muzzle";
      muzzle.position.set(0, 0.02, 0.68);
      root.add(muzzle);
      return root;
    }

    const hullColor = isBlue ? 0x1d4ed8 : isRed ? 0xb91c1c : 0x3f4e3a;
    const turretColor = isBlue ? 0x3b82f6 : isRed ? 0xef4444 : 0x4b5d45;

    const hull = new THREE.Mesh(
      new THREE.BoxGeometry(2.3, 0.84, 4.1),
      new THREE.MeshStandardMaterial({ color: hullColor, roughness: 0.7 })
    );
    hull.name = "Hull";
    hull.position.y = 0.42;
    root.add(hull);

    const turret = new THREE.Mesh(
      new THREE.BoxGeometry(1.55, 0.62, 1.9),
      new THREE.MeshStandardMaterial({ color: turretColor, roughness: 0.65 })
    );
    turret.name = "Turret";
    turret.position.set(0, 0.84, -0.15);
    root.add(turret);

    const gun = new THREE.Mesh(
      new THREE.BoxGeometry(0.16, 0.16, 2.4),
      new THREE.MeshStandardMaterial({ color: 0x2b3036, metalness: 0.6, roughness: 0.4 })
    );
    gun.name = "Gun";
    gun.position.set(0, 0.3, 1.2);
    turret.add(gun);

    const muzzle = new THREE.Object3D();
    muzzle.name = "Muzzle";
    muzzle.position.set(0, 0, 2.42);
    gun.add(muzzle);

    return root;
  }

  resolveVisualForTeam(visualCfg, team = "neutral") {
    if (!visualCfg) return { type: "procedural" };
    const variants = visualCfg.teamVariants;
    if (variants && typeof variants === "object" && variants[team]) {
      return { ...visualCfg, ...variants[team] };
    }
    return visualCfg;
  }

  findNodeByNames(rootObj, names) {
    const lowerSet = new Set(names.map((n) => n.toLowerCase()));
    let found = null;
    rootObj.traverse((node) => {
      if (!found && node.name && lowerSet.has(node.name.toLowerCase())) {
        found = node;
      }
    });
    return found;
  }

  async loadVisualOrFallback(visualCfg, fallbackKind, team = "neutral", onLog = () => {}) {
    const resolved = this.resolveVisualForTeam(visualCfg, team);
    if (resolved?.type === "glb" && resolved.file) {
      try {
        const scene = await this.loadGlbScene(resolved.file);
        onLog(`GLB загружен (${team}): ${resolved.file}`);
        return scene;
      } catch (e) {
        onLog(`GLB не найден (${resolved.file}), использован каркас (${fallbackKind}).`);
        return this.createProceduralFallback(fallbackKind, team);
      }
    }
    return this.createProceduralFallback(fallbackKind, team);
  }

  async buildMapVisual(mapData, onLog = () => {}) {
    return this.loadVisualOrFallback(mapData?.visual, "map", "neutral", onLog);
  }

  async buildEntityVisual(entity, onLog = () => {}) {
    const object3d = await this.loadVisualOrFallback(
      entity.visual,
      entity.kind,
      entity.team || "neutral",
      onLog
    );

    if (entity.kind === "infantry" && entity.weaponDef?.visual) {
      const weaponObj = await this.loadVisualOrFallback(
        entity.weaponDef.visual,
        "weapon",
        entity.team || "neutral",
        onLog
      );
      const socket = this.findNodeByNames(object3d, ["WeaponSocket", "RightHand", "Hand_R"]) || object3d;
      socket.add(weaponObj);
    }

    const turretNode = this.findNodeByNames(object3d, ["Turret", "turret", "Tower"]);
    const gunNode = this.findNodeByNames(object3d, ["Gun", "gun", "Barrel", "Cannon"]);
    const muzzleNode = this.findNodeByNames(object3d, ["Muzzle", "muzzle", "Muzzle_L"]);

    const hitMeshes = new Map();
    object3d.traverse((node) => {
      if (
        node.name &&
        (node.name.startsWith("Module_") ||
          node.name.startsWith("Crew_") ||
          ["Hull", "Turret", "Gun", "Wing_Left", "Wing_Right", "Tail"].includes(node.name))
      ) {
        hitMeshes.set(node.name, node);
      }
    });

    return {
      root: object3d,
      turret: turretNode,
      gun: gunNode,
      muzzle: muzzleNode,
      hitMeshes,
    };
  }
}
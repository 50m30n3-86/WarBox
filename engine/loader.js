// Загрузчик манифестов, кампаний, миссий, техники (specs / models / textures),
// вооружения кампании, карт и 3D-моделей (.glb/.gltf).

import * as THREE from "three";
import { GLTFLoader } from "three/addons/loaders/GLTFLoader.js";

export const VEHICLE_DIRS = {
  specs: "./data/vehicles/specs",
  models: "./data/vehicles/models",
  textures: "./data/vehicles/textures",
};

export const CAMPAIGNS_BASE_DIR = "./data/campaigns";

export class AssetLoader {
  constructor(vehicleDirs = VEHICLE_DIRS, campaignsDir = CAMPAIGNS_BASE_DIR) {
    this.vehicleDirs = { ...VEHICLE_DIRS, ...vehicleDirs };
    this.campaignsDir = campaignsDir;
    this.gltfLoader = new GLTFLoader();
    this.textureLoader = new THREE.TextureLoader();
    this.glbCache = new Map();
    this.textureCache = new Map();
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

  async loadJsonWithLegacyFallback(primaryUrl, legacyUrl) {
    try {
      return await this.loadJson(primaryUrl);
    } catch (primaryErr) {
      if (!legacyUrl) throw primaryErr;
      try {
        return await this.loadJson(legacyUrl);
      } catch (_) {
        throw primaryErr;
      }
    }
  }

  async loadCampaignsIndex() {
    return this.loadJsonWithLegacyFallback(
      `${this.campaignsDir}/index.json`,
      "./campaigns/index.json"
    );
  }

  async loadCampaign(campaignId) {
    return this.loadJsonWithLegacyFallback(
      `${this.campaignsDir}/${campaignId}/campaign.json`,
      `./campaigns/${campaignId}/campaign.json`
    );
  }

  async loadMission(campaignId, missionFile) {
    return this.loadJsonWithLegacyFallback(
      `${this.campaignsDir}/${campaignId}/missions/${missionFile}`,
      `./campaigns/${campaignId}/missions/${missionFile}`
    );
  }

  async loadCampaignWeapon(campaignId, weaponId) {
    return this.loadJsonWithLegacyFallback(
      `${this.campaignsDir}/${campaignId}/weapons/${weaponId}.json`,
      `./campaigns/${campaignId}/weapons/${weaponId}.json`
    );
  }

  async loadMap(mapId) {
    return this.loadJson(`./data/maps/${mapId}.json`);
  }

  async loadVehicleDef(unitId) {
    return this.loadJson(`${this.vehicleDirs.specs}/${unitId}.json`);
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

  async loadTexture(url) {
    if (this.textureCache.has(url)) {
      return this.textureCache.get(url);
    }
    return new Promise((resolve, reject) => {
      this.textureLoader.load(
        url,
        (tex) => {
          tex.colorSpace = THREE.SRGBColorSpace;
          tex.flipY = false;
          this.textureCache.set(url, tex);
          resolve(tex);
        },
        undefined,
        (err) => reject(err)
      );
    });
  }
  resolveModelUrl(resolvedVisual, unitId = null) {
    if (resolvedVisual?.file) {
      if (resolvedVisual.file.includes("/") || resolvedVisual.file.startsWith(".")) {
        return resolvedVisual.file;
      }
      return `${this.vehicleDirs.models}/${resolvedVisual.file}`;
    }
    if (resolvedVisual?.type === "glb" && unitId) {
      return `${this.vehicleDirs.models}/${unitId}.glb`;
    }
    return null;
  }

  resolveTextureUrl(resolvedVisual, unitId = null) {
    if (!resolvedVisual) return null;
    const explicit = resolvedVisual.texture || resolvedVisual.camoTexture || resolvedVisual.map;
    if (typeof explicit === "string" && explicit.trim()) {
      if (explicit.includes("/") || explicit.startsWith(".")) return explicit;
      return `${this.vehicleDirs.textures}/${explicit}`;
    }
    if (resolvedVisual.camo && typeof resolvedVisual.camo === "string" && unitId) {
      const hasExt = /\.(png|jpe?g|webp)$/i.test(resolvedVisual.camo);
      const fileName = hasExt ? resolvedVisual.camo : `${unitId}_${resolvedVisual.camo}.png`;
      return `${this.vehicleDirs.textures}/${fileName}`;
    }
    return null;
  }

  applyTextureToScene(rootObj, texture) {
    if (!rootObj || !texture) return;
    rootObj.traverse((node) => {
      if (!node.isMesh || !node.material) return;
      if (Array.isArray(node.material)) {
        node.material = node.material.map((mat) => {
          const cloned = mat.clone();
          cloned.map = texture;
          cloned.needsUpdate = true;
          return cloned;
        });
      } else {
        const cloned = node.material.clone();
        cloned.map = texture;
        cloned.needsUpdate = true;
        node.material = cloned;
      }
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

  async loadVisualOrFallback(visualCfg, fallbackKind, team = "neutral", onLog = () => {}, unitId = null) {
    const resolved = this.resolveVisualForTeam(visualCfg, team);
    const modelUrl = this.resolveModelUrl(resolved, unitId);
    let obj3d = null;

    if (resolved?.type === "glb" && modelUrl) {
      try {
        obj3d = await this.loadGlbScene(modelUrl);
        onLog(`GLB загружен (${team}): ${modelUrl}`);
      } catch (e) {
        onLog(`GLB не найден (${modelUrl}), использован каркас (${fallbackKind}).`);
        obj3d = this.createProceduralFallback(fallbackKind, team);
      }
    } else {
      obj3d = this.createProceduralFallback(fallbackKind, team);
    }

    const texUrl = this.resolveTextureUrl(resolved, unitId);
    if (texUrl) {
      try {
        const tex = await this.loadTexture(texUrl);
        this.applyTextureToScene(obj3d, tex);
        onLog(`Текстура применена (${team}): ${texUrl}`);
      } catch (_) {}
    }

    return obj3d;
  }

  async buildMapVisual(mapData, onLog = () => {}) {
    return this.loadVisualOrFallback(mapData?.visual, "map", "neutral", onLog, mapData?.id || null);
  }

  async buildEntityVisual(entity, onLog = () => {}) {
    const object3d = await this.loadVisualOrFallback(
      entity.visual,
      entity.kind,
      entity.team || "neutral",
      onLog,
      entity.unitId || null
    );

    if (entity.kind === "infantry" && entity.weaponDef?.visual) {
      const weaponObj = await this.loadVisualOrFallback(
        entity.weaponDef.visual,
        "weapon",
        entity.team || "neutral",
        onLog,
        entity.weaponId || null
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
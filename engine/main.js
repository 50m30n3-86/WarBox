// Точка входа движка WarBox: подключает управление, смену типа снаряда (AP/APHE/HEAT/HE/SMK),
// ремонт/пересадку, высадку десанта и визуализацию дымов/падения пехоты/авиации.

import * as THREE from "three";
import { Simulation } from "./simulation.js";
import { AssetLoader } from "./loader.js";
import { GameRenderer } from "./renderer.js";

const logEl = document.getElementById("log");
const campaignSelect = document.getElementById("campaign-select");
const missionSelect = document.getElementById("mission-select");
const btnLoad = document.getElementById("btn-load");
const btnFire = document.getElementById("btn-fire");
const btnExportState = document.getElementById("btn-export-state");

function log(msg) {
  const time = new Date().toLocaleTimeString("ru-RU", { hour12: false });
  logEl.innerHTML = `<div>[${time}] ${msg}</div>` + logEl.innerHTML;
}

const loader = new AssetLoader();
const sim = new Simulation(1 / 30);
const renderer = new GameRenderer(document.getElementById("viewport"));

let campaignsIndex = null;
let currentCampaign = null;
let lastFrameTime = performance.now();
const smokeMeshes = new Map();

function injectExtraControls() {
  const hud = document.querySelector(".hud");
  if (!hud || document.getElementById("btn-repair")) return;

  const btnAmmo = document.createElement("button");
  btnAmmo.id = "btn-ammo";
  btnAmmo.textContent = "Снаряд: AP";
  btnAmmo.addEventListener("click", () => {
    if (!sim.activePlayerId) return;
    sim.applyCommand({ actorId: sim.activePlayerId, type: "switch_ammo" });
    const player = sim.entities.get(sim.activePlayerId);
    if (player && player.ammoList) {
      btnAmmo.textContent = `Снаряд: ${sim.getActiveAmmo(player).type}`;
    }
  });

  const btnRepair = document.createElement("button");
  btnRepair.id = "btn-repair";
  btnRepair.textContent = "Ремонт / Пересадка";
  btnRepair.addEventListener("click", () => {
    if (!sim.activePlayerId) return;
    sim.applyCommand({ actorId: sim.activePlayerId, type: "repair" });
  });

  const btnDisembark = document.createElement("button");
  btnDisembark.id = "btn-disembark";
  btnDisembark.textContent = "Высадить десант";
  btnDisembark.addEventListener("click", () => {
    if (!sim.activePlayerId) return;
    sim.applyCommand({ actorId: sim.activePlayerId, type: "disembark" });
  });

  hud.appendChild(btnAmmo);
  hud.appendChild(btnRepair);
  hud.appendChild(btnDisembark);
}

function clearSmokeMeshes() {
  for (const mesh of smokeMeshes.values()) {
    renderer.scene?.remove(mesh);
  }
  smokeMeshes.clear();
}

function syncSmokeVisuals() {
  if (!renderer.scene) return;
  const activeIds = new Set(sim.smokeZones.map((s) => s.id));

  for (const [id, mesh] of smokeMeshes.entries()) {
    if (!activeIds.has(id)) {
      renderer.scene.remove(mesh);
      smokeMeshes.delete(id);
    }
  }

  for (const sz of sim.smokeZones) {
    let mesh = smokeMeshes.get(sz.id);
    if (!mesh) {
      const geo = new THREE.SphereGeometry(sz.radius, 18, 14);
      const mat = new THREE.MeshStandardMaterial({
        color: 0xe5e7eb,
        transparent: true,
        opacity: 0.58,
        roughness: 1.0,
      });
      mesh = new THREE.Mesh(geo, mat);
      mesh.position.set(sz.pos.x, sz.pos.y + sz.radius * 0.6, sz.pos.z);
      renderer.scene.add(mesh);
      smokeMeshes.set(sz.id, mesh);
    }
    const ratio = Math.max(0.15, sz.timeLeft / Math.max(0.1, sz.duration));
    mesh.material.opacity = 0.58 * ratio;
  }
}

async function initManifests() {
  injectExtraControls();
  try {
    campaignsIndex = await loader.loadCampaignsIndex();
    campaignSelect.innerHTML = "";
    for (const cId of campaignsIndex.campaigns || []) {
      const opt = document.createElement("option");
      opt.value = cId;
      opt.textContent = cId;
      campaignSelect.appendChild(opt);
    }
    if (campaignSelect.value) {
      await onCampaignChange(campaignSelect.value);
      await startSelectedMission();
    }
  } catch (err) {
    log(`Ошибка загрузки индекса кампаний: ${err.message}`);
  }
}

async function onCampaignChange(campaignId) {
  currentCampaign = await loader.loadCampaign(campaignId);
  missionSelect.innerHTML = "";
  for (const mFile of currentCampaign.missions || []) {
    const opt = document.createElement("option");
    opt.value = mFile;
    opt.textContent = mFile;
    missionSelect.appendChild(opt);
  }
}
async function startSelectedMission() {
  const campaignId = campaignSelect.value;
  const missionFile = missionSelect.value;
  if (!campaignId || !missionFile) return;

  try {
    const campaign = await loader.loadCampaign(campaignId);
    const mission = await loader.loadMission(campaignId, missionFile);
    const mapData = await loader.loadMap(mission.mapId);

    const vehicleIds = new Set(
      (mission.spawns || [])
        .filter((s) => (s.kind || "vehicle") === "vehicle" || s.kind === "aircraft")
        .map((s) => s.unitId)
        .filter(Boolean)
    );
    const vehicleDefsMap = new Map();
    for (const vId of vehicleIds) {
      const def = await loader.loadVehicleDef(vId);
      vehicleDefsMap.set(vId, def);
    }

    const weaponIds = new Set(
      (mission.spawns || [])
        .filter((s) => s.kind === "infantry" && s.weaponId)
        .map((s) => s.weaponId)
    );
    const campaignWeaponsMap = new Map();
    for (const wId of weaponIds) {
      const wDef = await loader.loadCampaignWeapon(campaignId, wId);
      campaignWeaponsMap.set(wId, wDef);
    }

    const infantryModels = (campaign.infantryModels || []).slice(0, 2);

    clearSmokeMeshes();
    renderer.buildMap(mapData);
    const mapObj = await loader.buildMapVisual(mapData, log);
    if (mapObj && renderer.groundGroup) {
      renderer.groundGroup.clear();
      renderer.groundGroup.add(mapObj);
    }

    renderer.clearEntities();
    sim.loadMission(mission, vehicleDefsMap, infantryModels, campaignWeaponsMap);

    for (const [id, ent] of sim.entities.entries()) {
      const rig = await loader.buildEntityVisual(ent, log);
      if (ent.embarkedIn) {
        rig.root.visible = false;
      }
      renderer.addEntityVisual(id, rig, id === sim.activePlayerId);
    }

    const btnAmmo = document.getElementById("btn-ammo");
    const player = sim.activePlayerId ? sim.entities.get(sim.activePlayerId) : null;
    if (btnAmmo && player?.ammoList) {
      btnAmmo.textContent = `Снаряд: ${sim.getActiveAmmo(player).type}`;
    }

    log(`Загружена миссия "${mission.title || missionFile}" (${campaign.title || campaignId}).`);
  } catch (err) {
    log(`Ошибка запуска миссии: ${err.message}`);
  }
}

campaignSelect.addEventListener("change", async () => {
  await onCampaignChange(campaignSelect.value);
});
btnLoad.addEventListener("click", startSelectedMission);

btnFire.addEventListener("click", () => {
  if (!sim.activePlayerId) return;
  sim.applyCommand({ actorId: sim.activePlayerId, type: "fire" });
});

btnExportState.addEventListener("click", () => {
  const snap = sim.exportSnapshot();
  log(`Snapshot tick=${snap.tick}: ${JSON.stringify(snap.entities)}`);
});

const cmdMap = {
  move_fwd: "moveFwd",
  move_back: "moveBack",
  turn_left: "turnLeft",
  turn_right: "turnRight",
  turret_left: "turretLeft",
  turret_right: "turretRight",
  gun_up: "gunUp",
  gun_down: "gunDown",
};

document.querySelectorAll("[data-cmd]").forEach((btn) => {
  const prop = cmdMap[btn.dataset.cmd];
  if (!prop) return;
  const setVal = (val) => {
    if (!sim.activePlayerId) return;
    sim.applyCommand({
      actorId: sim.activePlayerId,
      type: "set_input",
      payload: { [prop]: val },
    });
  };
  btn.addEventListener("pointerdown", () => setVal(true));
  btn.addEventListener("pointerup", () => setVal(false));
  btn.addEventListener("pointerleave", () => setVal(false));
  btn.addEventListener("pointercancel", () => setVal(false));
});

function updateVisualStates() {
  for (const [id, ent] of sim.entities.entries()) {
    const rig = renderer.visualsById?.get(id);
    if (!rig) continue;

    if (ent.kind === "infantry") {
      rig.root.visible = !ent.embarkedIn;
      if (!ent.alive) {
        rig.root.rotation.x += (-Math.PI / 2 - rig.root.rotation.x) * 0.18;
        rig.root.position.y += (0.24 - rig.root.position.y) * 0.18;
      }
    } else if (ent.kind === "aircraft") {
      rig.root.rotation.x = -(ent.pitch || 0);
      rig.root.rotation.z = -(ent.roll || 0);
    }
  }
  syncSmokeVisuals();
}

function loop(now) {
  const dt = (now - lastFrameTime) / 1000;
  lastFrameTime = now;

  sim.stepFrame(dt);

  const events = sim.consumeEvents();
  for (const ev of events) {
    if (ev.type === "fire") {
      renderer.spawnShotEffect(ev.actorId, ev.pos);
      log(`Выстрел [${ev.actorId}] (${ev.ammoType}) на тике ${ev.tick}`);
    } else if (ev.type === "ammo_switched") {
      log(`Выбран снаряд [${ev.entityId}]: ${ev.ammoType}`);
    } else if (ev.type === "smoke_created") {
      log(`Дымовая сфера r=${ev.radius}м на ${ev.duration}с`);
    } else if (ev.type === "module_hit") {
      log(`Модуль [${ev.entityId}] -> ${ev.moduleName}: ${Math.round(ev.hp)}/${ev.maxHp} HP`);
    } else if (ev.type === "crew_hit") {
      log(`Выбит экипаж [${ev.entityId}] -> ${ev.crewId}`);
    } else if (ev.type === "crew_transferred") {
      log(`Пересадка [${ev.entityId}]: ${ev.crewId} -> ${ev.toRole}`);
    } else if (ev.type === "repair_started") {
      log(`Начат ремонт/пересадка [${ev.entityId}] (${ev.duration}с)`);
    } else if (ev.type === "repair_completed") {
      log(`Ремонт/пересадка завершены [${ev.entityId}]`);
    } else if (ev.type === "infantry_disembarked") {
      log(`Высажен десант из [${ev.vehicleId}]: ${ev.count} чел.`);
    } else if (ev.type === "entity_died") {
      log(`Уничтожен [${ev.entityId}] (${ev.reason || ev.kind})`);
    } else if (ev.type === "entity_removed") {
      const rig = renderer.visualsById?.get(ev.entityId);
      if (rig && renderer.entitiesGroup) {
        renderer.entitiesGroup.remove(rig.root);
        renderer.visualsById.delete(ev.entityId);
      }
    } else if (ev.type === "warn") {
      log(`Предупреждение: ${ev.msg}`);
    }
  }

  renderer.syncAndRender(sim);
  updateVisualStates();
  requestAnimationFrame(loop);
}

initManifests();
requestAnimationFrame(loop);
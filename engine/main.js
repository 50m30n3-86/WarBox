// Точка входа WarBox (Часть 1): управление экранами (Главное меню / Ангар / Бой),
// просмотр моделей и рентген внутренних модулей в ангаре, режимы камер и дымы.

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
const btnCameraCycle = document.getElementById("btn-camera-cycle");
const btnCenterGun = document.getElementById("btn-center-gun");
const blackoutEl = document.getElementById("vision-blackout");

const mainMenuEl = document.getElementById("main-menu");
const hangarScreenEl = document.getElementById("hangar-screen");
const combatHudEl = document.getElementById("combat-hud");
const combatPadEl = document.getElementById("combat-pad");
const combatLogWrapEl = document.getElementById("combat-log-wrap");

const btnMode3p = document.getElementById("btn-mode-3p");
const btnModeCmd = document.getElementById("btn-mode-cmd");
const btnStartBattle = document.getElementById("btn-start-battle");
const btnOpenHangar = document.getElementById("btn-open-hangar");
const btnBackMenu = document.getElementById("btn-back-menu");

const hangarUnitSelect = document.getElementById("hangar-unit-select");
const btnHangarXray = document.getElementById("btn-hangar-xray");
const hangarUnitInfo = document.getElementById("hangar-unit-info");
const hangarModulesList = document.getElementById("hangar-modules-list");
const btnHangarBattle = document.getElementById("btn-hangar-battle");
const btnHangarMenu = document.getElementById("btn-hangar-menu");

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
let currentScreen = "menu"; // 'menu' | 'hangar' | 'combat'
let hangarXray = false;
let draggingOrbit = false;
let lastPointer = { x: 0, y: 0 };
const smokeMeshes = new Map();

function setScreen(screenName) {
  currentScreen = screenName;
  mainMenuEl?.classList.toggle("hidden", screenName !== "menu");
  hangarScreenEl?.classList.toggle("hidden", screenName !== "hangar");
  combatHudEl?.classList.toggle("hidden", screenName !== "combat");
  combatPadEl?.classList.toggle("hidden", screenName !== "combat");
  combatLogWrapEl?.classList.toggle("hidden", screenName !== "combat");
  renderer.setHangarMode(screenName === "hangar");
  if (screenName !== "combat") blackoutEl?.classList.remove("active");
}

function syncCameraModeButtons() {
  btnMode3p?.classList.toggle("active-toggle", sim.cameraMode === "third_person");
  btnModeCmd?.classList.toggle("active-toggle", sim.cameraMode === "commander");
  if (btnCenterGun) {
    btnCenterGun.style.display = sim.cameraMode === "third_person" ? "inline-block" : "none";
  }
}

function syncCameraButtonLabel() {
  if (!btnCameraCycle) return;
  const player = sim.activePlayerId ? sim.entities.get(sim.activePlayerId) : null;
  if (!player) return;
  const st = sim.getCameraStatus(player);
  blackoutEl?.classList.toggle("active", Boolean(st.blackout));
  const labels = {
    third_person: "3-е лицо",
    commander: "Командир",
    gunner: "Наводчик",
    driver: "Мехвод",
  };
  const curLabel = st.blackout ? "Нет обзора" : (labels[st.activeSlot] || st.activeSlot);
  btnCameraCycle.textContent = `Камера: ${curLabel}`;
}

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
    if (player && player.ammoList) btnAmmo.textContent = `Снаряд: ${sim.getActiveAmmo(player).type}`;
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
  for (const mesh of smokeMeshes.values()) renderer.scene?.remove(mesh);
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
      mesh = new THREE.Mesh(
        new THREE.SphereGeometry(sz.radius, 18, 14),
        new THREE.MeshStandardMaterial({ color: 0xe5e7eb, transparent: true, opacity: 0.58, roughness: 1.0 })
      );
      mesh.position.set(sz.pos.x, sz.pos.y + sz.radius * 0.6, sz.pos.z);
      renderer.scene.add(mesh);
      smokeMeshes.set(sz.id, mesh);
    }
    mesh.material.opacity = 0.58 * Math.max(0.15, sz.timeLeft / Math.max(0.1, sz.duration));
  }
}

async function populateHangarUnits() {
  if (!hangarUnitSelect) return;
  const ids = new Set();
  if (currentCampaign?.missions?.length) {
    for (const mFile of currentCampaign.missions) {
      try {
        const mData = await loader.loadMission(campaignSelect.value, mFile);
        for (const sp of mData.spawns || []) {
          if (sp.unitId) ids.add(sp.unitId);
        }
      } catch (_) {}
    }
  }
  if (ids.size === 0) ids.add("default_tank");
  hangarUnitSelect.innerHTML = "";
  for (const uId of ids) {
    const opt = document.createElement("option");
    opt.value = uId;
    opt.textContent = uId;
    hangarUnitSelect.appendChild(opt);
  }
  await loadHangarUnitPreview(hangarUnitSelect.value);
}

async function loadHangarUnitPreview(unitId) {
  if (!unitId) return;
  let def = null;
  try {
    def = await loader.loadVehicleDef(unitId);
  } catch (_) {
    def = { kind: "vehicle", hullArmorMm: 45, modules: {} };
  }
  const kind = def.kind || "vehicle";
  const rig = await loader.buildEntityVisual({ kind, visual: def.visual || { type: "procedural" }, team: "blue" }, () => {});
  renderer.setHangarModel(rig);

  if (hangarUnitInfo) {
    hangarUnitInfo.textContent = `Класс: ${kind} | Броня корпуса: ${def.hullArmorMm ?? 45} мм`;
  }
  if (hangarModulesList) {
    const modMap = sim.buildModulesMap(def.modules, kind);
    hangarModulesList.innerHTML = "";
    for (const mod of modMap.values()) {
      const row = document.createElement("div");
      row.className = "module-item";
      row.innerHTML = `<span>${mod.name}</span><span>${mod.maxHp} HP / ${mod.armorMm} мм</span>`;
      hangarModulesList.appendChild(row);
    }
  }
}
async function initManifests() {
  injectExtraControls();
  syncCameraModeButtons();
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
      if (ent.embarkedIn) rig.root.visible = false;
      renderer.addEntityVisual(id, rig, id === sim.activePlayerId);
    }

    const player = sim.activePlayerId ? sim.entities.get(sim.activePlayerId) : null;
    if (player) renderer.centerCameraOnGun(player);

    const btnAmmo = document.getElementById("btn-ammo");
    if (btnAmmo && player?.ammoList) btnAmmo.textContent = `Снаряд: ${sim.getActiveAmmo(player).type}`;

    syncCameraModeButtons();
    syncCameraButtonLabel();
    setScreen("combat");
    log(`Бой начат: "${mission.title || missionFile}" (режим камер: ${sim.cameraMode}).`);
  } catch (err) {
    log(`Ошибка запуска миссии: ${err.message}`);
  }
}

btnMode3p?.addEventListener("click", () => {
  sim.setPreBattleCameraMode("third_person");
  syncCameraModeButtons();
});

btnModeCmd?.addEventListener("click", () => {
  sim.setPreBattleCameraMode("commander");
  syncCameraModeButtons();
});

btnStartBattle?.addEventListener("click", startSelectedMission);
btnHangarBattle?.addEventListener("click", startSelectedMission);
btnOpenHangar?.addEventListener("click", async () => {
  setScreen("hangar");
  await populateHangarUnits();
});
btnBackMenu?.addEventListener("click", () => setScreen("menu"));
btnHangarMenu?.addEventListener("click", () => setScreen("menu"));

hangarUnitSelect?.addEventListener("change", async () => {
  await loadHangarUnitPreview(hangarUnitSelect.value);
});

btnHangarXray?.addEventListener("click", () => {
  hangarXray = !hangarXray;
  renderer.setXrayEnabled(hangarXray);
  btnHangarXray.textContent = `Рентген: ${hangarXray ? "ВКЛ" : "ВЫКЛ"}`;
  btnHangarXray.classList.toggle("active-toggle", hangarXray);
});

btnCameraCycle?.addEventListener("click", () => {
  if (!sim.activePlayerId) return;
  sim.applyCommand({ actorId: sim.activePlayerId, type: "cycle_camera" });
  syncCameraButtonLabel();
});

btnCenterGun?.addEventListener("click", () => {
  if (!sim.activePlayerId || sim.cameraMode !== "third_person") return;
  const player = sim.entities.get(sim.activePlayerId);
  if (player) renderer.centerCameraOnGun(player);
});

const viewportEl = document.getElementById("viewport");
viewportEl?.addEventListener("pointerdown", (e) => {
  if (e.target.closest("button, select, .hud, .controls-pad, .log, .hangar-card")) return;
  draggingOrbit = true;
  lastPointer = { x: e.clientX, y: e.clientY };
});
window.addEventListener("pointermove", (e) => {
  if (!draggingOrbit) return;
  const dx = e.clientX - lastPointer.x;
  const dy = e.clientY - lastPointer.y;
  lastPointer = { x: e.clientX, y: e.clientY };
  if (currentScreen === "hangar") {
    renderer.hangarYaw -= dx * 0.01;
    renderer.hangarPitch = Math.max(-0.35, Math.min(1.25, renderer.hangarPitch + dy * 0.008));
  } else if (currentScreen === "combat" && sim.cameraMode === "third_person") {
    renderer.freeCamYaw -= dx * 0.008;
    renderer.freeCamPitch = Math.max(-0.25, Math.min(0.95, renderer.freeCamPitch + dy * 0.006));
  }
});
window.addEventListener("pointerup", () => { draggingOrbit = false; });
window.addEventListener("pointercancel", () => { draggingOrbit = false; });

campaignSelect?.addEventListener("change", async () => { await onCampaignChange(campaignSelect.value); });
btnLoad?.addEventListener("click", startSelectedMission);
btnFire?.addEventListener("click", () => {
  if (sim.activePlayerId) sim.applyCommand({ actorId: sim.activePlayerId, type: "fire" });
});
btnExportState?.addEventListener("click", () => {
  const snap = sim.exportSnapshot();
  log(`Snapshot tick=${snap.tick}: ${JSON.stringify(snap.entities)}`);
});

const cmdMap = {
  move_fwd: "moveFwd", move_back: "moveBack", turn_left: "turnLeft", turn_right: "turnRight",
  turret_left: "turretLeft", turret_right: "turretRight", gun_up: "gunUp", gun_down: "gunDown",
};

document.querySelectorAll("[data-cmd]").forEach((btn) => {
  const prop = cmdMap[btn.dataset.cmd];
  if (!prop) return;
  const setVal = (val) => {
    if (sim.activePlayerId) sim.applyCommand({ actorId: sim.activePlayerId, type: "set_input", payload: { [prop]: val } });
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
  syncCameraButtonLabel();
}

function loop(now) {
  const dt = (now - lastFrameTime) / 1000;
  lastFrameTime = now;
  if (currentScreen === "combat") sim.stepFrame(dt);

  const events = sim.consumeEvents();
  for (const ev of events) {
    if (ev.type === "fire") renderer.spawnShotEffect(ev.actorId, ev.pos);
    else if (ev.type === "ammo_switched") log(`Выбран снаряд [${ev.entityId}]: ${ev.ammoType}`);
    else if (ev.type === "camera_switched") log(`Камера [${ev.entityId}]: ${ev.slot}`);
    else if (ev.type === "smoke_created") log(`Дымовая сфера r=${ev.radius}м на ${ev.duration}с`);
    else if (ev.type === "module_hit") log(`Модуль [${ev.entityId}] -> ${ev.moduleName}: ${Math.round(ev.hp)}/${ev.maxHp} HP`);
    else if (ev.type === "crew_hit") log(`Выбит экипаж [${ev.entityId}] -> ${ev.crewId}`);
    else if (ev.type === "crew_transferred") log(`Пересадка [${ev.entityId}]: ${ev.crewId} -> ${ev.toRole}`);
    else if (ev.type === "repair_started") log(`Начат ремонт/пересадка [${ev.entityId}] (${ev.duration}с)`);
    else if (ev.type === "repair_completed") log(`Ремонт/пересадка завершены [${ev.entityId}]`);
    else if (ev.type === "infantry_disembarked") log(`Высажен десант из [${ev.vehicleId}]: ${ev.count} чел.`);
    else if (ev.type === "entity_died") log(`Уничтожен [${ev.entityId}] (${ev.reason || ev.kind})`);
    else if (ev.type === "entity_removed") {
      const rig = renderer.visualsById?.get(ev.entityId);
      if (rig && renderer.entitiesGroup) {
        renderer.entitiesGroup.remove(rig.root);
        renderer.visualsById.delete(ev.entityId);
      }
    } else if (ev.type === "warn") log(`Предупреждение: ${ev.msg}`);
  }

  renderer.syncAndRender(sim);
  updateVisualStates();
  requestAnimationFrame(loop);
}

initManifests();
requestAnimationFrame(loop);
// Точка входа WarBox: экраны (Меню / Кампании / Миссии / Ангар / Бой),
// настройка БК танка в ангаре, 3 раскладки управления с автоподбором, рентген и дымы.

import * as THREE from "three";
import { Simulation } from "./simulation.js";
import { AssetLoader } from "./loader.js";
import { GameRenderer } from "./renderer.js";

const logEl = document.getElementById("log");
const btnLoad = document.getElementById("btn-load");
const btnFire = document.getElementById("btn-fire");
const btnExportState = document.getElementById("btn-export-state");
const btnCameraCycle = document.getElementById("btn-camera-cycle");
const btnCenterGun = document.getElementById("btn-center-gun");
const blackoutEl = document.getElementById("vision-blackout");

const mainMenuEl = document.getElementById("main-menu");
const campaignsScreenEl = document.getElementById("campaigns-screen");
const missionsScreenEl = document.getElementById("missions-screen");
const hangarScreenEl = document.getElementById("hangar-screen");
const combatHudEl = document.getElementById("combat-hud");
const combatPadEl = document.getElementById("combat-pad");
const combatLogWrapEl = document.getElementById("combat-log-wrap");

const btnOpenCampaigns = document.getElementById("btn-open-campaigns");
const btnOpenHangar = document.getElementById("btn-open-hangar");
const btnCampaignsBack = document.getElementById("btn-campaigns-back");
const btnCampaignNext = document.getElementById("btn-campaign-next");
const campaignsListEl = document.getElementById("campaigns-list");

const missionsScreenTitle = document.getElementById("missions-screen-title");
const btnMissionsBack = document.getElementById("btn-missions-back");
const missionsListEl = document.getElementById("missions-list");
const missionBriefingEl = document.getElementById("mission-briefing");

const btnMode3p = document.getElementById("btn-mode-3p");
const btnModeCmd = document.getElementById("btn-mode-cmd");
const btnStartBattle = document.getElementById("btn-start-battle");
const btnBackMenu = document.getElementById("btn-back-menu");

const hangarUnitSelect = document.getElementById("hangar-unit-select");
const btnHangarXray = document.getElementById("btn-hangar-xray");
const hangarUnitInfo = document.getElementById("hangar-unit-info");
const hangarAmmoConfig = document.getElementById("hangar-ammo-config");
const hangarModulesList = document.getElementById("hangar-modules-list");
const btnHangarBattle = document.getElementById("btn-hangar-battle");
const btnHangarMenu = document.getElementById("btn-hangar-menu");

const layoutPanels = {
  vehicle: document.getElementById("layout-vehicle"),
  aircraft: document.getElementById("layout-aircraft"),
  infantry: document.getElementById("layout-infantry"),
};

function log(msg) {
  const time = new Date().toLocaleTimeString("ru-RU", { hour12: false });
  logEl.innerHTML = `<div>[${time}] ${msg}</div>` + logEl.innerHTML;
}

const loader = new AssetLoader();
const sim = new Simulation(1 / 30);
const renderer = new GameRenderer(document.getElementById("viewport"));

let campaignsIndex = null;
let selectedCampaignId = null;
let currentCampaign = null;
let loadedMissions = [];
let selectedMissionFile = null;
let currentControlLayout = "vehicle";

// Пользовательский БК по unitId: Map<unitId, number[]>
const customAmmoCountsByUnit = new Map();
let activeHangarUnitId = null;
let activeHangarDef = null;

let lastFrameTime = performance.now();
let currentScreen = "menu";
let hangarXray = false;
let draggingOrbit = false;
let lastPointer = { x: 0, y: 0 };
const smokeMeshes = new Map();

function setScreen(screenName) {
  currentScreen = screenName;
  mainMenuEl?.classList.toggle("hidden", screenName !== "menu");
  campaignsScreenEl?.classList.toggle("hidden", screenName !== "campaigns");
  missionsScreenEl?.classList.toggle("hidden", screenName !== "missions");
  hangarScreenEl?.classList.toggle("hidden", screenName !== "hangar");
  combatHudEl?.classList.toggle("hidden", screenName !== "combat");
  combatPadEl?.classList.toggle("hidden", screenName !== "combat");
  combatLogWrapEl?.classList.toggle("hidden", screenName !== "combat");
  renderer.setHangarMode(screenName === "hangar");
  if (screenName !== "combat") blackoutEl?.classList.remove("active");
}

function resolveLayoutForEntity(ent) {
  if (!ent) return "vehicle";
  if (ent.kind === "aircraft") return "aircraft";
  if (ent.kind === "infantry") return "infantry";
  return "vehicle";
}

function applyControlLayoutForPlayer() {
  const player = sim.activePlayerId ? sim.entities.get(sim.activePlayerId) : null;
  const targetLayout = resolveLayoutForEntity(player);
  if (targetLayout === currentControlLayout) return;
  currentControlLayout = targetLayout;
  Object.entries(layoutPanels).forEach(([key, el]) => {
    el?.classList.toggle("active", key === targetLayout);
  });
  log(`Автопереключение раскладки управления: ${targetLayout}`);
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

function syncAmmoHudButton() {
  const btnAmmo = document.getElementById("btn-ammo");
  if (!btnAmmo) return;
  const player = sim.activePlayerId ? sim.entities.get(sim.activePlayerId) : null;
  if (!player || player.kind !== "vehicle" || !player.ammoList?.length) {
    btnAmmo.style.display = "none";
    return;
  }
  btnAmmo.style.display = "inline-block";
  const cur = sim.getActiveAmmo(player);
  const count = typeof cur.count === "number" ? cur.count : 0;
  btnAmmo.textContent = `Снаряд: ${cur.type} (${count})`;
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
    syncAmmoHudButton();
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

function getOrInitCustomAmmoCounts(unitId, def) {
  const prepared = sim.prepareVehicleAmmoList(def?.ammo, def?.ammoCapacity);
  if (customAmmoCountsByUnit.has(unitId)) {
    const saved = customAmmoCountsByUnit.get(unitId);
    if (saved.length === prepared.ammoList.length) {
      return { capacity: prepared.ammoCapacity, counts: [...saved], ammoList: prepared.ammoList };
    }
  }
  const initialCounts = prepared.ammoList.map((a) => a.count ?? 0);
  customAmmoCountsByUnit.set(unitId, [...initialCounts]);
  return { capacity: prepared.ammoCapacity, counts: initialCounts, ammoList: prepared.ammoList };
}

function renderHangarAmmoConfig(unitId, def) {
  if (!hangarAmmoConfig) return;
  if ((def?.kind || "vehicle") !== "vehicle") {
    hangarAmmoConfig.innerHTML = "";
    return;
  }
  const state = getOrInitCustomAmmoCounts(unitId, def);
  const totalUsed = state.counts.reduce((acc, v) => acc + v, 0);

  hangarAmmoConfig.innerHTML = `
    <div class="ammo-config-header">
      <strong>Боекомплект</strong>
      <span>${totalUsed} / ${state.capacity}</span>
    </div>
  `;

  state.ammoList.forEach((ammo, idx) => {
    const row = document.createElement("div");
    row.className = "ammo-row";

    const label = document.createElement("span");
    label.textContent = `${ammo.type} (${ammo.id || "spec"})`;

    const stepper = document.createElement("div");
    stepper.className = "ammo-stepper";

    const btnMinus = document.createElement("button");
    btnMinus.type = "button";
    btnMinus.className = "ammo-step-btn";
    btnMinus.textContent = "-";
    btnMinus.addEventListener("click", () => {
      if (state.counts[idx] > 0) {
        state.counts[idx] -= 1;
        customAmmoCountsByUnit.set(unitId, state.counts);
        renderHangarAmmoConfig(unitId, def);
      }
    });

    const valEl = document.createElement("span");
    valEl.style.minWidth = "22px";
    valEl.style.textAlign = "center";
    valEl.textContent = String(state.counts[idx]);

    const btnPlus = document.createElement("button");
    btnPlus.type = "button";
    btnPlus.className = "ammo-step-btn";
    btnPlus.textContent = "+";
    btnPlus.addEventListener("click", () => {
      const curTotal = state.counts.reduce((acc, v) => acc + v, 0);
      if (curTotal < state.capacity) {
        state.counts[idx] += 1;
        customAmmoCountsByUnit.set(unitId, state.counts);
        renderHangarAmmoConfig(unitId, def);
      }
    });

    stepper.appendChild(btnMinus);
    stepper.appendChild(valEl);
    stepper.appendChild(btnPlus);
    row.appendChild(label);
    row.appendChild(stepper);
    hangarAmmoConfig.appendChild(row);
  });
}

async function renderCampaignsScreen() {
  if (!campaignsListEl) return;
  campaignsListEl.innerHTML = "";
  const list = campaignsIndex?.campaigns || [];
  if (!selectedCampaignId && list.length > 0) {
    selectedCampaignId = typeof list[0] === "string" ? list[0] : list[0].id;
  }
  for (const item of list) {
    const cId = typeof item === "string" ? item : item.id;
    let title = cId;
    let desc = "";
    try {
      const cfg = await loader.loadCampaign(cId);
      title = cfg.title || cId;
      desc = cfg.description || cfg.summary || "";
    } catch (_) {}
    const card = document.createElement("button");
    card.type = "button";
    card.className = `list-card${selectedCampaignId === cId ? " selected" : ""}`;
    card.innerHTML = `<strong>${title}</strong><span style="font-size:12px; color:#8b949e;">${desc || cId}</span>`;
    card.addEventListener("click", () => {
      selectedCampaignId = cId;
      renderCampaignsScreen();
    });
    campaignsListEl.appendChild(card);
  }
  if (btnCampaignNext) btnCampaignNext.disabled = !selectedCampaignId;
}

async function openMissionsScreenForCampaign(campaignId) {
  currentCampaign = await loader.loadCampaign(campaignId);
  missionsScreenTitle.textContent = `Миссии — ${currentCampaign.title || campaignId}`;
  loadedMissions = [];
  selectedMissionFile = null;
  if (missionBriefingEl) missionBriefingEl.textContent = "Выберите миссию, чтобы прочитать предысторию.";
  if (btnStartBattle) btnStartBattle.disabled = true;

  for (const mFile of currentCampaign.missions || []) {
    try {
      const mData = await loader.loadMission(campaignId, mFile);
      loadedMissions.push({
        file: mFile,
        title: mData.title || mFile,
        briefing: mData.briefing || mData.description || mData.story || "Краткая предыстория отсутствует.",
      });
    } catch (_) {
      loadedMissions.push({
        file: mFile,
        title: mFile,
        briefing: "Не удалось загрузить описание миссии.",
      });
    }
  }

  if (loadedMissions.length > 0) {
    selectedMissionFile = loadedMissions[0].file;
  }
  renderMissionsList();
  setScreen("missions");
}

function renderMissionsList() {
  if (!missionsListEl) return;
  missionsListEl.innerHTML = "";
  let activeMission = null;
  for (const m of loadedMissions) {
    const isSel = m.file === selectedMissionFile;
    if (isSel) activeMission = m;
    const card = document.createElement("button");
    card.type = "button";
    card.className = `list-card${isSel ? " selected" : ""}`;
    card.innerHTML = `<strong>${m.title}</strong><span style="font-size:11px; color:#8b949e;">${m.file}</span>`;
    card.addEventListener("click", () => {
      selectedMissionFile = m.file;
      renderMissionsList();
    });
    missionsListEl.appendChild(card);
  }
  if (missionBriefingEl) {
    missionBriefingEl.textContent = activeMission ? activeMission.briefing : "Выберите миссию.";
  }
  if (btnStartBattle) btnStartBattle.disabled = !selectedMissionFile;
}

async function populateHangarUnits() {
  if (!hangarUnitSelect) return;
  const ids = new Set();
  const cId = selectedCampaignId || (campaignsIndex?.campaigns?.[0] ? (typeof campaignsIndex.campaigns[0] === "string" ? campaignsIndex.campaigns[0] : campaignsIndex.campaigns[0].id) : null);
  if (cId) {
    try {
      const camp = await loader.loadCampaign(cId);
      for (const mFile of camp.missions || []) {
        try {
          const mData = await loader.loadMission(cId, mFile);
          for (const sp of mData.spawns || []) {
            if (sp.unitId) ids.add(sp.unitId);
          }
        } catch (_) {}
      }
    } catch (_) {}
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
  activeHangarUnitId = unitId;
  let def = null;
  try {
    def = await loader.loadVehicleDef(unitId);
  } catch (_) {
    def = { kind: "vehicle", hullArmorMm: 45, modules: {} };
  }
  activeHangarDef = def;
  const kind = def.kind || "vehicle";
  const rig = await loader.buildEntityVisual({ kind, unitId, visual: def.visual || { type: "procedural" }, team: "blue" }, () => {});
  renderer.setHangarModel(rig);

  if (hangarUnitInfo) {
    hangarUnitInfo.textContent = `Класс: ${kind} | Броня корпуса: ${def.hullArmorMm ?? 45} мм`;
  }
  renderHangarAmmoConfig(unitId, def);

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
  } catch (err) {
    log(`Ошибка загрузки индекса кампаний: ${err.message}`);
  }
}

async function startSelectedMission() {
  const campaignId = selectedCampaignId;
  const missionFile = selectedMissionFile;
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
    sim.loadMission(mission, vehicleDefsMap, infantryModels, campaignWeaponsMap, customAmmoCountsByUnit);

    for (const [id, ent] of sim.entities.entries()) {
      const rig = await loader.buildEntityVisual(ent, log);
      if (ent.embarkedIn) rig.root.visible = false;
      renderer.addEntityVisual(id, rig, id === sim.activePlayerId);
    }

    const player = sim.activePlayerId ? sim.entities.get(sim.activePlayerId) : null;
    if (player) renderer.centerCameraOnGun(player);

    syncAmmoHudButton();
    currentControlLayout = null;
    applyControlLayoutForPlayer();
    syncCameraModeButtons();
    syncCameraButtonLabel();
    setScreen("combat");
    log(`Бой начат: "${mission.title || missionFile}" (режим камер: ${sim.cameraMode}).`);
  } catch (err) {
    log(`Ошибка запуска миссии: ${err.message}`);
  }
}

btnOpenCampaigns?.addEventListener("click", async () => {
  await renderCampaignsScreen();
  setScreen("campaigns");
});

btnCampaignsBack?.addEventListener("click", () => setScreen("menu"));
btnCampaignNext?.addEventListener("click", async () => {
  if (selectedCampaignId) await openMissionsScreenForCampaign(selectedCampaignId);
});
btnMissionsBack?.addEventListener("click", async () => {
  await renderCampaignsScreen();
  setScreen("campaigns");
});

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

document.getElementById("btn-drop-bomb")?.addEventListener("click", () => {
  if (sim.activePlayerId) sim.applyCommand({ actorId: sim.activePlayerId, type: "drop_bomb" });
});
document.getElementById("btn-fire-rocket")?.addEventListener("click", () => {
  if (sim.activePlayerId) sim.applyCommand({ actorId: sim.activePlayerId, type: "fire_rocket" });
});
document.getElementById("btn-fire-aam")?.addEventListener("click", () => {
  if (sim.activePlayerId) sim.applyCommand({ actorId: sim.activePlayerId, type: "fire_aam" });
});
document.getElementById("btn-deploy-flares")?.addEventListener("click", () => {
  if (sim.activePlayerId) sim.applyCommand({ actorId: sim.activePlayerId, type: "deploy_flares" });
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

btnLoad?.addEventListener("click", startSelectedMission);
btnFire?.addEventListener("click", () => {
  if (sim.activePlayerId) {
    sim.applyCommand({ actorId: sim.activePlayerId, type: "fire" });
    syncAmmoHudButton();
  }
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
    btn.classList.toggle("pressed", val);
    if (sim.activePlayerId) sim.applyCommand({ actorId: sim.activePlayerId, type: "set_input", payload: { [prop]: val } });
  };
  btn.addEventListener("pointerdown", (e) => { e.preventDefault(); setVal(true); });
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
  applyControlLayoutForPlayer();
  syncSmokeVisuals();
  syncCameraButtonLabel();
  syncAmmoHudButton();
}

function loop(now) {
  const dt = (now - lastFrameTime) / 1000;
  lastFrameTime = now;
  if (currentScreen === "combat") sim.stepFrame(dt);

  const events = sim.consumeEvents();
  for (const ev of events) {
    if (ev.type === "fire") renderer.spawnShotEffect(ev.actorId, ev.pos);
    else if (ev.type === "ammo_switched") log(`Выбран снаряд [${ev.entityId}]: ${ev.ammoType}`);
    else if (ev.type === "ammo_empty") log(`Нет снарядов [${ev.entityId}] (${ev.ammoType})`);
    else if (ev.type === "ammo_rack_detonated") log(`Детонация БК [${ev.entityId}] (остаток БК: ${Math.round(ev.ammoRatio * 100)}%, шанс был ${Math.round(ev.chance * 100)}%)`);
    else if (ev.type === "camera_switched") log(`Камера [${ev.entityId}]: ${ev.slot}`);
    else if (ev.type === "smoke_created") log(`Дымовая сфера r=${ev.radius}м на ${ev.duration}с`);
    else if (ev.type === "bomb_dropped") log(`Сброшена бомба [${ev.actorId}], осталось: ${ev.left}`);
    else if (ev.type === "rocket_fired") log(`Пуск НАР [${ev.actorId}], осталось: ${ev.left}`);
    else if (ev.type === "aam_fired") log(`Пуск УРВВ [${ev.actorId}] -> ${ev.targetId}, осталось: ${ev.left}`);
    else if (ev.type === "aam_lured") log(`УРВВ [${ev.ownerId}] ушла на ЛТЦ/ДО!`);
    else if (ev.type === "flares_deployed") log(`Отстрел ЛТЦ/ДО [${ev.actorId}], осталось: ${ev.left}`);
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
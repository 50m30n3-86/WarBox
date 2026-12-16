// Точка входа движка WarBox: связывает манифесты кампаний/миссий, симуляцию и рендер.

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

async function initManifests() {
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

    const unitIds = new Set((mission.spawns || []).map((s) => s.unitId));
    const unitDefsMap = new Map();
    for (const uId of unitIds) {
      const def = await loader.loadUnitDef(uId);
      unitDefsMap.set(uId, def);
    }

    // До 2 моделей пехоты на кампанию
    const infantryModels = (campaign.infantryModels || []).slice(0, 2);

    renderer.buildMap(mapData);
    renderer.clearEntities();
    sim.loadMission(mission, unitDefsMap, infantryModels);

    for (const [id, ent] of sim.entities.entries()) {
      const def = unitDefsMap.get(ent.unitId);
      const rig = await loader.buildEntityVisual(ent, def, log);
      renderer.addEntityVisual(id, rig, id === sim.activePlayerId);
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

// Привязка кнопок управления к единому каналу команд (в будущем сюда же придут пакеты P2P)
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

function loop(now) {
  const dt = (now - lastFrameTime) / 1000;
  lastFrameTime = now;

  sim.stepFrame(dt);

  const events = sim.consumeEvents();
  for (const ev of events) {
    if (ev.type === "fire") {
      const ent = sim.entities.get(ev.actorId);
      renderer.spawnShotEffect(ev.pos, ev.yaw, ev.turretYaw);
      log(`Выстрел [${ev.actorId}] на тике ${ev.tick}`);
    } else if (ev.type === "warn") {
      log(`Предупреждение: ${ev.msg}`);
    }
  }

  renderer.syncAndRender(sim);
  requestAnimationFrame(loop);
}

initManifests();
requestAnimationFrame(loop);
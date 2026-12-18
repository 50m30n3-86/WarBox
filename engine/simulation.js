// Детерминированная логика симуляции WarBox:
// - Полет снарядов по отрезку с прогрессом (защита от перелетов тонких модулей/брони)
// - 5 типов снарядов: AP, APHE, HEAT, HE, SMK
// - Контур 12 бронелистов (armorPlates) отдельно от рабочих модулей и рентгена (без деления на объёмы)
// - APHE: ВВ = 5% от массы, радиус разрыва по куб. корню (0.35..1.5м), спад урона по дистанции и остаточному пробитию
// - HE: ВВ = 1/3 от массы, радиус фугасной сферы по куб. корню
// - Конечный БК танка, настройка в ангаре и шанс взрыва БК от процента оставшегося БК (0 при 0 снарядов)
// - Режимы камер ('third_person' | 'commander')
// - Авиация: группы вооружения по калибру, бомбы, НАРы, УРВВ и ЛТЦ/ДО

export const DEFAULT_SMOKE_DURATION = 18.0;
export const DEFAULT_TANK_AMMO_CAPACITY = 36;
export const DEFAULT_AMMO_RACK_DETONATION_CHANCE = 0.75;

export const ARMOR_PLATE_IDS = [
  "Hull_UFP",
  "Hull_LFP",
  "Hull_Side_AboveTrack",
  "Hull_Side_BehindTrack",
  "Hull_Rear",
  "Hull_Roof",
  "Hull_Bottom",
  "Turret_Front",
  "Turret_Mantlet",
  "Turret_Side",
  "Turret_Rear",
  "Turret_Roof",
];

function clampNumber(val, min, max) {
  return Math.max(min, Math.min(max, val));
}

export const CREW_TRANSFER_PRESETS = {
  1: {
    name: "two_loaders",
    criticalRoles: ["driver", "gunner"],
    transferOrder: ["driver", "gunner", "loader"],
    donorPriority: ["loader_2", "loader", "commander"],
    noTransferToMerged: false,
    allowGunnerTakeCommanderOnDual: false,
  },
  2: {
    name: "standard_radio_gunner",
    criticalRoles: ["driver", "gunner"],
    transferOrder: ["driver", "gunner", "loader"],
    donorPriority: ["radio_gunner", "loader", "commander"],
    noTransferToMerged: false,
    allowGunnerTakeCommanderOnDual: false,
  },
  3: {
    name: "autoloader",
    criticalRoles: ["driver", "gunner"],
    transferOrder: ["driver", "gunner"],
    donorPriority: ["radio_gunner", "commander"],
    noTransferToMerged: false,
    allowGunnerTakeCommanderOnDual: false,
  },
  4: {
    name: "autoloader_dual_control",
    criticalRoles: ["driver", "gunner"],
    transferOrder: ["driver"],
    donorPriority: ["radio_gunner", "commander"],
    noTransferToMerged: true,
    allowGunnerTakeCommanderOnDual: true,
  },
  5: {
    name: "manual_load_dual_control",
    criticalRoles: ["driver", "gunner"],
    transferOrder: ["driver", "loader"],
    donorPriority: ["radio_gunner", "loader", "commander"],
    noTransferToMerged: true,
    allowGunnerTakeCommanderOnDual: true,
  },
  6: {
    name: "single_turret_crew",
    criticalRoles: ["driver", "gunner"],
    transferOrder: ["driver"],
    donorPriority: ["radio_gunner"],
    noTransferToMerged: true,
    allowGunnerTakeCommanderOnDual: false,
  },
};

export const DEFAULT_AMMO_SPECS = {
  AP: { id: "ap_default", type: "AP", caliberMm: 75, massKg: 6.8, muzzleVelocity: 790, penetrationMm: 110, damage: 45, penetrationLineLength: 0.75, count: 14 },
  APHE: { id: "aphe_default", type: "APHE", caliberMm: 75, massKg: 6.6, muzzleVelocity: 750, penetrationMm: 98, damage: 55, fuzeDelayDistance: 0.5, count: 10 },
  HEAT: { id: "heat_default", type: "HEAT", caliberMm: 75, massKg: 5.4, muzzleVelocity: 620, damage: 42, blastDamage: 30, penetrationLineLength: 0.75, count: 6 },
  HE: { id: "he_default", type: "HE", caliberMm: 75, massKg: 6.2, muzzleVelocity: 550, penetrationMm: 22, damage: 35, blastDamage: 65, count: 4 },
  SMK: { id: "smk_default", type: "SMK", caliberMm: 75, massKg: 6.0, muzzleVelocity: 480, penetrationMm: 0, damage: 0, smokeRadius: 8.5, count: 2 },
};

export const DEFAULT_AIRCRAFT_WEAPONS = [
  {
    id: "mg_group",
    caliberMm: 12.7,
    fireRate: 8.0,
    reloadTime: 6.0,
    magCapacity: 240,
    ammo: { id: "mg_12_7", type: "AP", caliberMm: 12.7, massKg: 0.05, muzzleVelocity: 880, penetrationMm: 22, damage: 12, penetrationLineLength: 0.5 },
    muzzles: [
      { id: "m_1", offset: [-1.2, 0.0, 2.2] },
      { id: "m_2", offset: [1.2, 0.0, 2.2] },
    ],
  },
];

export const DEFAULT_AIRCRAFT_ORDNANCE = {
  bomb: { count: 2, maxCount: 2, reloadTime: 18.0, massKg: 250, blastRadius: 14, blastDamage: 120, blastPenMm: 95 },
  rocket: { count: 8, maxCount: 8, reloadTime: 16.0, speed: 320, accel: 120, massKg: 12, blastRadius: 7.5, blastDamage: 65, blastPenMm: 55 },
  aam: { count: 2, maxCount: 2, reloadTime: 22.0, speed: 380, maxRange: 650, coneCos: 0.78, turnRate: 1.65, flareChance: 0.45, blastRadius: 9, blastDamage: 95, blastPenMm: 45, maxFlightTime: 7.0 },
  flares: { count: 16, maxCount: 16, reloadTime: 14.0, lifeTime: 2.8, burstCount: 2 },
};

export class Simulation {
  constructor(fixedDt = 1 / 30) {
    this.fixedDt = fixedDt;
    this.accumulator = 0;
    this.tick = 0;
    this.entities = new Map();
    this.projectiles = [];
    this.ordnance = [];
    this.flares = [];
    this.smokeZones = [];
    this.events = [];
    this.activePlayerId = null;
    this.cameraMode = "third_person";
    this.activeCameraSlot = "third_person";
    this.hitTestFn = null;
    this.inputState = {
      moveFwd: false,
      moveBack: false,
      turnLeft: false,
      turnRight: false,
      turretLeft: false,
      turretRight: false,
      gunUp: false,
      gunDown: false,
    };
  }

  setHitTestHandler(fn) {
    this.hitTestFn = typeof fn === "function" ? fn : null;
  }

  computeApheFillerMassKg(massKg = 6.6) {
    return Math.max(0.1, Number(massKg) || 6.6) * 0.05;
  }

  computeHeFillerMassKg(massKg = 6.2) {
    return Math.max(0.1, Number(massKg) || 6.2) / 3;
  }

  computeApheBurstRadius(massKg = 6.6) {
    const fillerKg = this.computeApheFillerMassKg(massKg);
    return clampNumber(1.6 * Math.cbrt(fillerKg), 0.35, 1.5);
  }

  computeHeBlastRadiusFromMass(massKg = 6.2) {
    const fillerKg = this.computeHeFillerMassKg(massKg);
    return clampNumber(3.2 * Math.cbrt(fillerKg), 1.5, 12.0);
  }

  buildArmorPlatesMap(defPlates = null, kind = "vehicle", fallbackHullArmorMm = 45) {
    const base = Math.max(0, Number(fallbackHullArmorMm ?? 45) || 45);
    const defaults =
      kind === "aircraft"
        ? {
            Hull_UFP: base,
            Hull_LFP: base,
            Hull_Side_AboveTrack: base,
            Hull_Side_BehindTrack: base,
            Hull_Rear: base,
            Hull_Roof: base,
            Hull_Bottom: base,
            Turret_Front: base,
            Turret_Mantlet: base,
            Turret_Side: base,
            Turret_Rear: base,
            Turret_Roof: base,
          }
        : {
            Hull_UFP: base,
            Hull_LFP: Math.max(10, Math.round(base * 0.75)),
            Hull_Side_AboveTrack: Math.max(10, Math.round(base * 0.65)),
            Hull_Side_BehindTrack: Math.max(8, Math.round(base * 0.5)),
            Hull_Rear: Math.max(8, Math.round(base * 0.5)),
            Hull_Roof: Math.max(5, Math.round(base * 0.35)),
            Hull_Bottom: Math.max(5, Math.round(base * 0.35)),
            Turret_Front: Math.max(15, Math.round(base * 1.15)),
            Turret_Mantlet: Math.max(15, Math.round(base * 1.0)),
            Turret_Side: Math.max(10, Math.round(base * 0.7)),
            Turret_Rear: Math.max(8, Math.round(base * 0.55)),
            Turret_Roof: Math.max(5, Math.round(base * 0.35)),
          };

    const plates = new Map();
    const raw = defPlates && typeof defPlates === "object" ? defPlates : {};
    for (const plateId of ARMOR_PLATE_IDS) {
      const override = raw[plateId];
      let armorMm = defaults[plateId] ?? base;
      if (typeof override === "number") {
        armorMm = Math.max(0, override);
      } else if (override && typeof override === "object" && override.armorMm != null) {
        armorMm = Math.max(0, Number(override.armorMm) || 0);
      }
      plates.set(plateId, {
        id: plateId,
        armorMm,
      });
    }
    return plates;
  }

  getArmorPlateThicknessMm(ent, plateId, fallbackArmorMm = 40) {
    if (!ent) return fallbackArmorMm;
    if (plateId && ent.armorPlates instanceof Map && ent.armorPlates.has(plateId)) {
      return Math.max(0, Number(ent.armorPlates.get(plateId)?.armorMm ?? fallbackArmorMm));
    }
    if (plateId && ent.armorPlates && typeof ent.armorPlates === "object") {
      const p = ent.armorPlates[plateId];
      if (typeof p === "number") return Math.max(0, p);
      if (p && typeof p === "object" && p.armorMm != null) return Math.max(0, Number(p.armorMm) || 0);
    }
    return Math.max(0, Number(ent.hullArmorMm ?? fallbackArmorMm) || fallbackArmorMm);
  }

  prepareVehicleAmmoList(rawAmmoList = null, capacityOverride = null, customCounts = null) {
    const cap = Math.max(1, Number(capacityOverride ?? DEFAULT_TANK_AMMO_CAPACITY));
    const source =
      Array.isArray(rawAmmoList) && rawAmmoList.length > 0
        ? rawAmmoList
        : [DEFAULT_AMMO_SPECS.AP, DEFAULT_AMMO_SPECS.APHE, DEFAULT_AMMO_SPECS.HEAT, DEFAULT_AMMO_SPECS.HE, DEFAULT_AMMO_SPECS.SMK];

    const list = source.map((item) => {
      const baseDefault = DEFAULT_AMMO_SPECS[item.type] || DEFAULT_AMMO_SPECS.AP;
      const defaultCount = typeof item.count === "number" ? Math.max(0, Math.floor(item.count)) : (baseDefault.count ?? 8);
      return {
        ...item,
        count: defaultCount,
      };
    });

    if (Array.isArray(customCounts) && customCounts.length === list.length) {
      let running = 0;
      for (let i = 0; i < list.length; i++) {
        const desired = Math.max(0, Math.floor(Number(customCounts[i] ?? 0)));
        const allowed = Math.max(0, cap - running);
        const finalCount = Math.min(desired, allowed);
        list[i].count = finalCount;
        running += finalCount;
      }
      return { ammoCapacity: cap, ammoList: list };
    }

    let running = 0;
    for (let i = 0; i < list.length; i++) {
      const allowed = Math.max(0, cap - running);
      const finalCount = Math.min(list[i].count, allowed);
      list[i].count = finalCount;
      running += finalCount;
    }

    return { ammoCapacity: cap, ammoList: list };
  }

  getTotalAmmoCount(ent) {
    if (!ent?.ammoList?.length) return 0;
    return ent.ammoList.reduce((sum, a) => sum + Math.max(0, Number(a.count ?? 0)), 0);
  }

  computeAmmoRackDetonationChance(ent, baseChance = DEFAULT_AMMO_RACK_DETONATION_CHANCE) {
    const totalLeft = this.getTotalAmmoCount(ent);
    const initialTotal = Math.max(1, Number(ent?.initialAmmoCount ?? totalLeft));
    if (totalLeft <= 0 || initialTotal <= 0) return 0;
    const ratio = Math.max(0, Math.min(1, totalLeft / initialTotal));
    const clampedBase = Math.max(0, Math.min(1, Number(baseChance ?? DEFAULT_AMMO_RACK_DETONATION_CHANCE)));
    return clampedBase * ratio;
  }

  tryTriggerAmmoRackDetonation(ent, mod) {
    if (!ent || !mod || mod.name !== "Module_AmmoRack") return false;
    const chance = this.computeAmmoRackDetonationChance(ent, mod.detonationChance ?? DEFAULT_AMMO_RACK_DETONATION_CHANCE);
    const ratio = (ent.initialAmmoCount ?? 0) > 0 ? this.getTotalAmmoCount(ent) / ent.initialAmmoCount : 0;
    if (chance <= 0) return false;
    if (Math.random() < chance) {
      this.events.push({
        type: "ammo_rack_detonated",
        tick: this.tick,
        entityId: ent.id,
        ammoRatio: ratio,
        chance,
      });
      this.destroyVehicle(ent, "ammo_rack_detonation");
      return true;
    }
    return false;
  }

  setPreBattleCameraMode(mode) {
    if (mode === "third_person" || mode === "commander") {
      this.cameraMode = mode;
      this.activeCameraSlot = mode === "commander" ? "commander" : "third_person";
    }
  }

  getAvailableCameras(ent) {
    if (!ent || ent.kind !== "vehicle") return ["third_person"];
    const driverAlive = this.hasActiveRole(ent, "driver");
    const gunnerAlive = this.hasActiveRole(ent, "gunner");
    const commanderAlive = this.hasActiveRole(ent, "commander");
    const anyCrewAlive = Array.isArray(ent.crew) ? ent.crew.some((c) => c.alive) : true;
    const visionCrewAlive = driverAlive || gunnerAlive || commanderAlive;
    if (!ent.alive || !anyCrewAlive) return ["third_person"];

    const list = [];
    if (this.cameraMode === "third_person") {
      if (visionCrewAlive) list.push("third_person");
      if (gunnerAlive) list.push("gunner");
    } else {
      if (commanderAlive) list.push("commander");
      if (gunnerAlive) list.push("gunner");
      if (driverAlive) list.push("driver");
    }
    return list;
  }

  getCameraStatus(ent) {
    if (!ent || ent.kind !== "vehicle") {
      return { mode: this.cameraMode, activeSlot: "third_person", available: ["third_person"], blackout: false, wreckThirdPerson: false };
    }
    const anyCrewAlive = Array.isArray(ent.crew) ? ent.crew.some((c) => c.alive) : true;
    const visionCrewAlive = this.hasActiveRole(ent, "driver") || this.hasActiveRole(ent, "gunner") || this.hasActiveRole(ent, "commander");
    const wreckThirdPerson = !ent.alive || !anyCrewAlive;
    const available = this.getAvailableCameras(ent);

    let slot = this.activeCameraSlot;
    if (wreckThirdPerson) slot = "third_person";
    else if (!available.includes(slot)) {
      slot = available[0] || null;
      this.activeCameraSlot = slot;
    }

    const blackout = !wreckThirdPerson && !visionCrewAlive && available.length === 0;
    return { mode: this.cameraMode, activeSlot: slot, available, blackout, wreckThirdPerson };
  }

  cycleCamera(ent) {
    if (!ent) return null;
    const st = this.getCameraStatus(ent);
    if (st.wreckThirdPerson || st.available.length === 0) {
      this.activeCameraSlot = "third_person";
      return this.activeCameraSlot;
    }
    const idx = st.available.indexOf(st.activeSlot);
    const next = st.available[(idx + 1) % st.available.length];
    this.activeCameraSlot = next;
    this.events.push({ type: "camera_switched", tick: this.tick, entityId: ent.id, slot: next, mode: this.cameraMode });
    return next;
  }

  getEffectiveCaliber(ammo) {
    if (ammo.subcaliber && typeof ammo.realCaliberMm === "number" && ammo.realCaliberMm > 0) return ammo.realCaliberMm;
    return ammo.caliberMm ?? 75;
  }

  computeHeatPenetration(ammo) {
    const cal = Math.max(10, ammo.caliberMm ?? 75);
    const mass = Math.max(0.1, ammo.massKg ?? 5.0);
    return Number((24000 * (Math.pow(mass, 0.75) / Math.pow(cal, 1.15))).toFixed(2));
  }

  computeVelocityAtFlightTime(ammo, flightTime) {
    const v0 = ammo.muzzleVelocity ?? 700;
    const cal = this.getEffectiveCaliber(ammo);
    const mass = Math.max(0.1, ammo.massKg ?? 5.0);
    const dragFactor = Math.max(0.002, (((cal * cal) / 10000) / mass) * 0.25);
    return Math.max(v0 * 0.25, v0 * Math.exp(-dragFactor * Math.max(0, flightTime)));
  }

  computePenetrationAtHit(ammo, flightTime) {
    const ammoType = ammo.type || "AP";
    if (ammoType === "SMK") return 0;
    if (ammoType === "HEAT") return this.computeHeatPenetration(ammo);
    if (ammoType === "HE") return ammo.penetrationMm ?? 0;
    const basePen = ammo.penetrationMm ?? 100;
    const v0 = Math.max(1, ammo.muzzleVelocity ?? 700);
    const vHit = this.computeVelocityAtFlightTime(ammo, flightTime);
    const cal = this.getEffectiveCaliber(ammo);
    const mass = Math.max(0.1, ammo.massKg ?? 6.0);
    return basePen * Math.pow(vHit / v0, 1.45) * Math.pow(mass / 6.0, 0.25) * Math.pow(75 / Math.max(10, cal), 0.12);
  }

  computeResidualPenetration(penAtHit, armorMm) {
    return Math.max(0, Number((penAtHit - (armorMm ?? 0)).toFixed(2)));
  }

  computePostPenetrationTravel(residualPenMm, minTravel = 0.08, maxTravel = 3.5) {
    return Math.max(minTravel, Math.min(maxTravel, minTravel + 0.022 * Math.pow(Math.max(0, residualPenMm), 1.15)));
  }

  computeBlastPenetrationFromMass(ammo) {
    const mass = Math.max(0.1, ammo.massKg ?? 5.0);
    const fillerMass = (ammo.type === "HE" || ammo.type === "ROCKET" || ammo.type === "BOMB")
      ? this.computeHeFillerMassKg(mass)
      : mass;
    return Number((5.2 * Math.pow(fillerMass, 0.72)).toFixed(2));
  }

  computeBlastRadiusFromMass(ammo) {
    const mass = Math.max(0.1, ammo.massKg ?? 5.0);
    if (ammo.type === "HE" || ammo.type === "ROCKET" || ammo.type === "BOMB") {
      return Number(this.computeHeBlastRadiusFromMass(mass).toFixed(2));
    }
    return Number((1.6 * Math.pow(mass, 0.62)).toFixed(2));
  }

  buildModulesMap(defModules = {}, kind = "vehicle") {
    const modules = new Map();
    const defaults =
      kind === "aircraft"
        ? {
            Module_Engine: { maxHp: 120, scaleWithHp: true, repairable: false },
            Wing_Left: { maxHp: 100, scaleWithHp: true, repairable: false },
            Wing_Right: { maxHp: 100, scaleWithHp: true, repairable: false },
            Tail: { maxHp: 90, scaleWithHp: true, repairable: false },
          }
        : {
            Module_AmmoRack: { maxHp: 80, scaleWithHp: false, repairable: false, lethalOnZero: false, detonationChance: DEFAULT_AMMO_RACK_DETONATION_CHANCE },
            Gun: { maxHp: 90, scaleWithHp: false, repairable: true },
            Module_Engine: { maxHp: 120, scaleWithHp: true, repairable: true },
            Module_TurretDrive: { maxHp: 80, scaleWithHp: true, repairable: true },
            Module_Tracks_L: { maxHp: 100, scaleWithHp: true, repairable: true },
            Module_Tracks_R: { maxHp: 100, scaleWithHp: true, repairable: true },
          };

    const rawDef = defModules && typeof defModules === "object" ? defModules : {};
    const merged = { ...defaults };
    for (const [key, val] of Object.entries(rawDef)) {
      if (ARMOR_PLATE_IDS.includes(key)) continue;
      merged[key] = { ...(merged[key] || {}), ...(val || {}) };
    }

    for (const [meshName, cfg] of Object.entries(merged)) {
      const maxHp = cfg.maxHp ?? 100;
      modules.set(meshName, {
        name: meshName,
        hp: maxHp,
        maxHp,
        scaleWithHp: cfg.scaleWithHp !== false,
        repairable: cfg.repairable !== false && kind !== "aircraft",
        lethalOnZero: Boolean(cfg.lethalOnZero),
        detonationChance: cfg.detonationChance ?? DEFAULT_AMMO_RACK_DETONATION_CHANCE,
        armorMm: cfg.armorMm ?? 30,
      });
    }
    return modules;
  }

  buildWeaponGroups(defGroups = null) {
    const source = Array.isArray(defGroups) && defGroups.length > 0 ? defGroups : DEFAULT_AIRCRAFT_WEAPONS;
    return source.map((g, idx) => ({
      id: g.id || `group_${g.caliberMm || idx}`,
      caliberMm: g.caliberMm ?? 12.7,
      fireRate: g.fireRate ?? 6.0,
      cooldownLeft: 0,
      reloadTime: g.reloadTime ?? 6.0,
      reloadLeft: 0,
      magCapacity: g.magCapacity ?? 120,
      ammoLeft: g.magCapacity ?? 120,
      ammo: { ...(g.ammo || DEFAULT_AMMO_SPECS.AP) },
      muzzles: Array.isArray(g.muzzles) && g.muzzles.length > 0
        ? g.muzzles.map((m, mi) => ({ id: m.id || `m_${mi}`, offset: m.offset || [0, 0, 2.2], alive: true }))
        : [{ id: "m_0", offset: [0, 0, 2.2], alive: true }],
    }));
  }

  buildOrdnanceState(defOrd = null) {
    const src = defOrd || {};
    const makeSlot = (key) => {
      const base = DEFAULT_AIRCRAFT_ORDNANCE[key];
      const ov = src[key] || {};
      const maxCount = ov.maxCount ?? ov.count ?? base.maxCount;
      return { ...base, ...ov, maxCount, count: ov.count ?? maxCount, reloadLeft: 0 };
    };
    return {
      bomb: makeSlot("bomb"),
      rocket: makeSlot("rocket"),
      aam: makeSlot("aam"),
      flares: makeSlot("flares"),
    };
  }

  buildCrewList(defCrew = null, kind = "vehicle") {
    if (Array.isArray(defCrew) && defCrew.length > 0) {
      return defCrew.map((c) => ({
        id: c.id,
        meshName: c.meshName,
        seatRole: c.seatRole,
        roles: Array.isArray(c.roles) ? [...c.roles] : [c.seatRole],
        optional: Boolean(c.optional),
        mergedSeat: Boolean(c.mergedSeat || (c.roles && c.roles.length >= 2)),
        alive: true,
      }));
    }
    if (kind === "aircraft") {
      return [
        { id: "pilot", meshName: "Crew_Pilot", seatRole: "pilot", roles: ["pilot"], optional: false, mergedSeat: false, alive: true },
        { id: "gunner", meshName: "Crew_Gunner", seatRole: "gunner", roles: ["gunner"], optional: true, mergedSeat: false, alive: true },
      ];
    }
    return [
      { id: "driver", meshName: "Crew_Driver", seatRole: "driver", roles: ["driver"], optional: false, mergedSeat: false, alive: true },
      { id: "gunner", meshName: "Crew_Gunner", seatRole: "gunner", roles: ["gunner"], optional: false, mergedSeat: false, alive: true },
      { id: "commander", meshName: "Crew_Commander", seatRole: "commander", roles: ["commander"], optional: true, mergedSeat: false, alive: true },
      { id: "loader", meshName: "Crew_Loader", seatRole: "loader", roles: ["loader"], optional: true, mergedSeat: false, alive: true },
      { id: "radio_gunner", meshName: "Crew_RadioGunner", seatRole: "radio_gunner", roles: ["radio_gunner"], optional: true, mergedSeat: false, alive: true },
    ];
  }

  getModuleEfficiency(ent, moduleName) {
    const mod = ent.modules?.get(moduleName);
    if (!mod) return 1.0;
    if (mod.hp <= 0) return 0.0;
    if (!mod.scaleWithHp) return 1.0;
    return Math.max(0, Math.min(1, mod.hp / mod.maxHp));
  }

  hasActiveRole(ent, role) {
    if (!ent.crew) return false;
    return ent.crew.some((member) => member.alive && member.roles.includes(role));
  }

  loadMission(missionData, vehicleDefsMap, customAmmoCountsByUnit = null) {
    this.entities.clear();
    this.projectiles = [];
    this.ordnance = [];
    this.flares = [];
    this.smokeZones = [];
    this.events = [];
    this.tick = 0;
    this.activeCameraSlot = this.cameraMode === "commander" ? "commander" : "third_person";

    for (const spawn of missionData.spawns || []) {
      const kind = spawn.kind || "vehicle";
      if (kind === "infantry") continue;
      const team = spawn.team || "blue";

      const unitDef = vehicleDefsMap.get(spawn.unitId);
      if (!unitDef) {
        this.events.push({ type: "warn", msg: `Техника не найдена: ${spawn.unitId}` });
        continue;
      }

      const actualKind = unitDef.kind || kind;
      if (actualKind === "infantry") continue;

      const presetId = unitDef.crewTransferPreset ?? 2;
      const customCounts = spawn.isPlayer && customAmmoCountsByUnit?.has(spawn.unitId)
        ? customAmmoCountsByUnit.get(spawn.unitId)
        : null;
      const preparedAmmo = this.prepareVehicleAmmoList(unitDef.ammo, unitDef.ammoCapacity, customCounts);
      const initialAmmoCount = preparedAmmo.ammoList.reduce((sum, a) => sum + Math.max(0, Number(a.count ?? 0)), 0);
      const hullArmor = unitDef.hullArmorMm ?? 45;
      const rawPlates = unitDef.armorPlates || unitDef.armor || null;

      const entity = {
        id: spawn.id, kind: actualKind, unitId: spawn.unitId, team, alive: true,
        visual: unitDef.visual || { type: "procedural" },
        pos: { x: spawn.pos?.[0] ?? 0, y: spawn.pos?.[1] ?? (actualKind === "aircraft" ? 45 : 0), z: spawn.pos?.[2] ?? 0 },
        yaw: spawn.yaw ?? 0, pitch: spawn.pitch ?? 0, roll: spawn.roll ?? 0, turretYaw: 0, gunPitch: 0,
        speed: unitDef.stats?.speed ?? (actualKind === "aircraft" ? 42 : 8),
        currentSpeed: actualKind === "aircraft" ? (unitDef.stats?.cruiseSpeed ?? 32) : 0,
        throttle: actualKind === "aircraft" ? 0.75 : 0,
        turnSpeed: unitDef.stats?.turnSpeed ?? 1.8, turretSpeed: unitDef.stats?.turretSpeed ?? 1.4,
        gunSpeed: unitDef.stats?.gunSpeed ?? 0.9, reloadTime: unitDef.stats?.reloadTime ?? 1.5, reloadLeft: 0,
        autoloader: Boolean(unitDef.autoloader), crewTransferPreset: presetId,
        hullArmorMm: hullArmor,
        armorPlates: this.buildArmorPlatesMap(rawPlates, actualKind, hullArmor),
        modules: this.buildModulesMap(unitDef.modules, actualKind),
        crew: this.buildCrewList(unitDef.crew, actualKind),
        ammoCapacity: preparedAmmo.ammoCapacity,
        initialAmmoCount,
        ammoList: preparedAmmo.ammoList,
        selectedAmmoIndex: 0,
        weaponGroups: actualKind === "aircraft" ? this.buildWeaponGroups(unitDef.weaponGroups) : [],
        ordnance: actualKind === "aircraft" ? this.buildOrdnanceState(unitDef.ordnance) : null,
        repairState: { active: false, timeLeft: 0, totalTime: unitDef.stats?.repairTime ?? 4.0 },
      };

      this.entities.set(entity.id, entity);
      if (spawn.isPlayer) this.activePlayerId = entity.id;
    }
  }

  getActiveAmmo(ent) {
    if (!ent.ammoList || ent.ammoList.length === 0) return DEFAULT_AMMO_SPECS.AP;
    return ent.ammoList[Math.max(0, Math.min(ent.ammoList.length - 1, ent.selectedAmmoIndex ?? 0))];
  }

  cycleAmmo(ent) {
    if (!ent?.ammoList?.length) return null;
    ent.selectedAmmoIndex = (ent.selectedAmmoIndex + 1) % ent.ammoList.length;
    const nextAmmo = this.getActiveAmmo(ent);
    this.events.push({ type: "ammo_switched", tick: this.tick, entityId: ent.id, ammoType: nextAmmo.type, ammoName: nextAmmo.id || nextAmmo.type, count: nextAmmo.count ?? 0 });
    return nextAmmo;
  }

  localOffsetToWorld(ent, offset) {
    const ox = offset?.[0] ?? 0, oy = offset?.[1] ?? 0, oz = offset?.[2] ?? 0;
    const sy = Math.sin(ent.yaw || 0), cy = Math.cos(ent.yaw || 0);
    return {
      x: ent.pos.x + ox * cy + oz * sy,
      y: ent.pos.y + oy,
      z: ent.pos.z - ox * sy + oz * cy,
    };
  }

  spawnProjectileLine(ent, ammo, startPos, totalYaw, pitch) {
    const dirX = Math.sin(totalYaw) * Math.cos(pitch);
    const dirY = Math.sin(pitch);
    const dirZ = Math.cos(totalYaw) * Math.cos(pitch);
    const speed0 = ammo.muzzleVelocity ?? 700;
    const maxRange = speed0 * 2.2;
    this.projectiles.push({
      ownerId: ent.id, team: ent.team, ammo: { ...ammo },
      lineStart: { ...startPos },
      lineEnd: { x: startPos.x + dirX * maxRange, y: Math.max(0, startPos.y + dirY * maxRange), z: startPos.z + dirZ * maxRange },
      progress: 0, pos: { ...startPos },
      vel: { x: dirX * speed0, y: dirY * speed0, z: dirZ * speed0 },
      flightTime: 0, maxFlightTime: 4.5,
    });
  }

  spawnProjectileFromEntity(ent) {
    const ammo = this.getActiveAmmo(ent);
    const totalYaw = ent.yaw + (ent.turretYaw || 0);
    const pitch = ent.pitch || ent.gunPitch || 0;
    const dirX = Math.sin(totalYaw) * Math.cos(pitch);
    const dirY = Math.sin(pitch);
    const dirZ = Math.cos(totalYaw) * Math.cos(pitch);
    const startPos = {
      x: ent.pos.x + dirX * 2.5,
      y: ent.pos.y + (ent.kind === "vehicle" ? 1.1 : 0.6) + dirY * 2.5,
      z: ent.pos.z + dirZ * 2.5,
    };
    this.spawnProjectileLine(ent, ammo, startPos, totalYaw, pitch);
  }

  fireAircraftWeaponGroups(ent) {
    let firedShots = 0;
    const totalYaw = ent.yaw || 0;
    const pitch = ent.pitch || 0;
    for (const grp of ent.weaponGroups || []) {
      if (grp.reloadLeft > 0 || grp.cooldownLeft > 0 || grp.ammoLeft <= 0) continue;
      const aliveMuzzles = grp.muzzles.filter((m) => m.alive !== false);
      if (aliveMuzzles.length === 0) continue;
      for (const muzzle of aliveMuzzles) {
        if (grp.ammoLeft <= 0) break;
        const startPos = this.localOffsetToWorld(ent, muzzle.offset);
        this.spawnProjectileLine(ent, grp.ammo, startPos, totalYaw, pitch);
        grp.ammoLeft -= 1;
        firedShots += 1;
      }
      grp.cooldownLeft = 1 / Math.max(0.5, grp.fireRate || 6);
      if (grp.ammoLeft <= 0) grp.reloadLeft = grp.reloadTime || 6.0;
    }
    if (firedShots > 0) {
      this.events.push({ type: "fire", tick: this.tick, actorId: ent.id, ammoType: "AIR_GUNS", shots: firedShots, pos: { ...ent.pos } });
    } else {
      this.events.push({ type: "warn", msg: "Нет готовых групп вооружения (перезарядка / нет БК)." });
    }
  }

  dropBomb(ent) {
    const slot = ent.ordnance?.bomb;
    if (!slot || slot.count <= 0) return this.events.push({ type: "warn", msg: "Бомбы закончились (идёт перезарядка)." });
    slot.count -= 1;
    if (slot.count <= 0) slot.reloadLeft = slot.reloadTime;
    const dirX = Math.sin(ent.yaw) * Math.cos(ent.pitch || 0);
    const dirZ = Math.cos(ent.yaw) * Math.cos(ent.pitch || 0);
    this.ordnance.push({
      kind: "bomb", ownerId: ent.id, team: ent.team,
      pos: { x: ent.pos.x, y: ent.pos.y - 0.6, z: ent.pos.z },
      vel: { x: dirX * ent.currentSpeed, y: -2, z: dirZ * ent.currentSpeed },
      blastRadius: slot.blastRadius, blastDamage: slot.blastDamage, blastPenMm: slot.blastPenMm,
      flightTime: 0, maxFlightTime: 18.0,
    });
    this.events.push({ type: "bomb_dropped", tick: this.tick, actorId: ent.id, left: slot.count });
  }

  fireRocket(ent) {
    const slot = ent.ordnance?.rocket;
    if (!slot || slot.count <= 0) return this.events.push({ type: "warn", msg: "НАРы закончились (идёт перезарядка)." });
    slot.count -= 1;
    if (slot.count <= 0) slot.reloadLeft = slot.reloadTime;
    const pitch = ent.pitch || 0;
    const dirX = Math.sin(ent.yaw) * Math.cos(pitch);
    const dirY = Math.sin(pitch);
    const dirZ = Math.cos(ent.yaw) * Math.cos(pitch);
    this.ordnance.push({
      kind: "rocket", ownerId: ent.id, team: ent.team,
      pos: { x: ent.pos.x + dirX * 2.8, y: ent.pos.y - 0.3 + dirY * 2.8, z: ent.pos.z + dirZ * 2.8 },
      vel: { x: dirX * (ent.currentSpeed + slot.speed * 0.4), y: dirY * (ent.currentSpeed + slot.speed * 0.4), z: dirZ * (ent.currentSpeed + slot.speed * 0.4) },
      accel: slot.accel, maxSpeed: slot.speed,
      blastRadius: slot.blastRadius, blastDamage: slot.blastDamage, blastPenMm: slot.blastPenMm,
      flightTime: 0, maxFlightTime: 6.0,
    });
    this.events.push({ type: "rocket_fired", tick: this.tick, actorId: ent.id, left: slot.count });
  }

  findAamTarget(ent, slot) {
    const dirX = Math.sin(ent.yaw) * Math.cos(ent.pitch || 0);
    const dirY = Math.sin(ent.pitch || 0);
    const dirZ = Math.cos(ent.yaw) * Math.cos(ent.pitch || 0);
    let best = null, bestDist = slot.maxRange;
    for (const other of this.entities.values()) {
      if (!other.alive || other.id === ent.id || other.team === ent.team || other.kind !== "aircraft") continue;
      const dx = other.pos.x - ent.pos.x, dy = other.pos.y - ent.pos.y, dz = other.pos.z - ent.pos.z;
      const dist = Math.hypot(dx, dy, dz);
      if (dist > bestDist || dist < 1) continue;
      const dot = (dx * dirX + dy * dirY + dz * dirZ) / dist;
      if (dot >= slot.coneCos) {
        best = other;
        bestDist = dist;
      }
    }
    return best;
  }

  fireAam(ent) {
    const slot = ent.ordnance?.aam;
    if (!slot || slot.count <= 0) return this.events.push({ type: "warn", msg: "УРВВ закончились (идёт перезарядка)." });
    const target = this.findAamTarget(ent, slot);
    if (!target) return this.events.push({ type: "warn", msg: "Нет воздушной цели в конусе захвата УРВВ." });
    slot.count -= 1;
    if (slot.count <= 0) slot.reloadLeft = slot.reloadTime;
    const pitch = ent.pitch || 0;
    const dirX = Math.sin(ent.yaw) * Math.cos(pitch);
    const dirY = Math.sin(pitch);
    const dirZ = Math.cos(ent.yaw) * Math.cos(pitch);
    this.ordnance.push({
      kind: "aam", ownerId: ent.id, team: ent.team, targetId: target.id, lostLock: false, luredByFlare: false,
      pos: { x: ent.pos.x + dirX * 3.0, y: ent.pos.y - 0.3 + dirY * 3.0, z: ent.pos.z + dirZ * 3.0 },
      vel: { x: dirX * slot.speed, y: dirY * slot.speed, z: dirZ * slot.speed },
      speed: slot.speed, coneCos: slot.coneCos, turnRate: slot.turnRate, flareChance: slot.flareChance,
      blastRadius: slot.blastRadius, blastDamage: slot.blastDamage, blastPenMm: slot.blastPenMm,
      flightTime: 0, maxFlightTime: slot.maxFlightTime,
    });
    this.events.push({ type: "aam_fired", tick: this.tick, actorId: ent.id, targetId: target.id, left: slot.count });
  }

  deployFlares(ent) {
    const slot = ent.ordnance?.flares;
    if (!slot || slot.count <= 0) return this.events.push({ type: "warn", msg: "ЛТЦ/ДО закончились (идёт перезарядка)." });
    const n = Math.min(slot.burstCount || 2, slot.count);
    slot.count -= n;
    if (slot.count <= 0) slot.reloadLeft = slot.reloadTime;
    for (let i = 0; i < n; i++) {
      const side = i % 2 === 0 ? -1 : 1;
      const pos = this.localOffsetToWorld(ent, [side * 2.2, -0.4, -2.5]);
      this.flares.push({
        id: `flare_${this.tick}_${i}_${Math.random().toString(36).slice(2, 5)}`,
        ownerId: ent.id, team: ent.team, pos, timeLeft: slot.lifeTime || 2.8,
      });
    }
    this.events.push({ type: "flares_deployed", tick: this.tick, actorId: ent.id, count: n, left: slot.count });
  }

  spawnSmokeSphere(pos, ammo) {
    const duration = typeof ammo.smokeDuration === "number" && ammo.smokeDuration > 0 ? ammo.smokeDuration : DEFAULT_SMOKE_DURATION;
    const radius = ammo.smokeRadius ?? 8.5;
    this.smokeZones.push({ id: `smoke_${this.tick}_${Math.random().toString(36).slice(2, 7)}`, pos: { ...pos }, radius, timeLeft: duration, duration });
    this.events.push({ type: "smoke_created", tick: this.tick, pos: { ...pos }, radius, duration });
  }

  segmentSphereHitT(p0, p1, center, radius) {
    const dx = p1.x - p0.x, dy = p1.y - p0.y, dz = p1.z - p0.z;
    const fx = p0.x - center.x, fy = p0.y - center.y, fz = p0.z - center.z;
    const a = dx * dx + dy * dy + dz * dz;
    if (a < 1e-8) return null;
    const b = 2 * (fx * dx + fy * dy + fz * dz);
    const c = fx * fx + fy * fy + fz * fz - radius * radius;
    let disc = b * b - 4 * a * c;
    if (disc < 0) return null;
    disc = Math.sqrt(disc);
    const t1 = (-b - disc) / (2 * a);
    const t2 = (-b + disc) / (2 * a);
    if (t1 >= 0 && t1 <= 1) return t1;
    if (t2 >= 0 && t2 <= 1) return t2;
    return null;
  }

  findSegmentHitOnEntity(prevPos, nextPos, ent) {
    if (this.hitTestFn) {
      const meshHit = this.hitTestFn(prevPos, nextPos, ent);
      if (meshHit && meshHit.point) {
        const segLen = Math.hypot(nextPos.x - prevPos.x, nextPos.y - prevPos.y, nextPos.z - prevPos.z);
        const hitDist = Math.hypot(meshHit.point.x - prevPos.x, meshHit.point.y - prevPos.y, meshHit.point.z - prevPos.z);
        const tHit = segLen > 1e-6 ? clampNumber(hitDist / segLen, 0, 1) : 0;
        return {
          tHit,
          hitPos: { x: meshHit.point.x, y: meshHit.point.y, z: meshHit.point.z },
          hitMeshName: meshHit.meshName || null,
        };
      }
    }

    const tSphere = this.segmentSphereHitT(prevPos, nextPos, { x: ent.pos.x, y: ent.pos.y + 0.7, z: ent.pos.z }, 2.3);
    if (tSphere === null) return null;
    return {
      tHit: tSphere,
      hitPos: {
        x: prevPos.x + (nextPos.x - prevPos.x) * tSphere,
        y: prevPos.y + (nextPos.y - prevPos.y) * tSphere,
        z: prevPos.z + (nextPos.z - prevPos.z) * tSphere,
      },
      hitMeshName: null,
    };
  }

  damageModuleAndCheckDetonation(ent, mod, dmgAmount) {
    if (!mod || mod.hp <= 0) return false;
    mod.hp = Math.max(0, mod.hp - dmgAmount);
    this.events.push({ type: "module_hit", tick: this.tick, entityId: ent.id, moduleName: mod.name, hp: mod.hp, maxHp: mod.maxHp });
    if (mod.name === "Module_AmmoRack") {
      if (this.tryTriggerAmmoRackDetonation(ent, mod)) return true;
    }
    if (mod.lethalOnZero && mod.hp <= 0) {
      this.destroyVehicle(ent, "ammo_rack_detonation");
      return true;
    }
    return false;
  }

  selectBlastArmorPlateId(ent, centerPos) {
    if (!ent || !centerPos) return "Hull_Roof";
    const dy = centerPos.y - ent.pos.y;
    if (dy < -0.25) return "Hull_Bottom";
    if (dy > 1.15) return "Turret_Roof";
    if (dy > 0.65) return "Hull_Roof";
    return "Hull_Side_AboveTrack";
  }

  applyBlastSphere(centerPos, radius, blastDamage, blastPenetrationMm, sourceAmmoType) {
    if (!radius || radius <= 0) return;
    const effectiveRadius = sourceAmmoType === "HE"
      ? this.computeHeBlastRadiusFromMass(Math.max(0.1, (blastDamage / 65) * 6.2))
      : radius;
    const useRadius = sourceAmmoType === "HE" ? radius : effectiveRadius;

    for (const ent of this.entities.values()) {
      if (!ent.alive) continue;
      const dist = Math.hypot(ent.pos.x - centerPos.x, ent.pos.y - centerPos.y, ent.pos.z - centerPos.z);
      if (dist > useRadius) continue;
      const falloff = clampNumber(1 - dist / useRadius, 0.15, 1.0);
      const plateId = this.selectBlastArmorPlateId(ent, centerPos);
      const plateArmorMm = this.getArmorPlateThicknessMm(ent, plateId, ent.hullArmorMm);

      if (blastPenetrationMm >= plateArmorMm && (plateId === "Hull_Roof" || plateId === "Turret_Roof" || plateId === "Hull_Bottom") && blastDamage * falloff >= 55) {
        this.destroyVehicle(ent, "he_roof_or_belly_breach");
        continue;
      }

      if (ent.modules) {
        for (const mod of ent.modules.values()) {
          if (mod.hp <= 0) continue;
          const reqArmor = Math.max(plateArmorMm, mod.armorMm ?? 0);
          if (blastPenetrationMm < reqArmor) continue;
          const dmg = sourceAmmoType === "HE"
            ? Math.min(mod.hp, blastDamage * falloff * 1.15)
            : blastDamage * falloff;
          if (this.damageModuleAndCheckDetonation(ent, mod, dmg)) break;
        }
      }
    }
  }

  applyApheBurstInRadius(target, burstCenter, dirNorm, travelDist, ammo, residualPenMm) {
    const radius = this.computeApheBurstRadius(ammo.massKg);
    const baseDmg = ammo.damage ?? 55;
    const penFactor = 0.65 + 0.35 * clampNumber((Number(residualPenMm) || 0) / 50, 0, 1);

    if (target.modules) {
      for (const mod of target.modules.values()) {
        if (mod.hp <= 0) continue;
        const modPos = mod.worldPos || mod.pos || target.pos;
        const dist = Math.hypot(
          (modPos.x ?? target.pos.x) - burstCenter.x,
          (modPos.y ?? target.pos.y) - burstCenter.y,
          (modPos.z ?? target.pos.z) - burstCenter.z
        );
        if (dist > radius) continue;
        const falloff = clampNumber(1 - dist / radius, 0.2, 1.0);
        const effectiveDmg = baseDmg * penFactor * falloff;
        if (this.damageModuleAndCheckDetonation(target, mod, effectiveDmg)) return;
      }
    }

    if (target.crew) {
      let hitCount = 0;
      const crewRadius = radius * 0.85;
      for (const member of target.crew) {
        if (!member.alive) continue;
        const crewPos = member.worldPos || member.pos || target.pos;
        const dist = Math.hypot(
          (crewPos.x ?? target.pos.x) - burstCenter.x,
          (crewPos.y ?? target.pos.y) - burstCenter.y,
          (crewPos.z ?? target.pos.z) - burstCenter.z
        );
        if (dist <= crewRadius) {
          const falloff = clampNumber(1 - dist / crewRadius, 0.25, 1.0);
          const crewDmg = baseDmg * penFactor * falloff;
          if (crewDmg >= 25) {
            member.alive = false;
            hitCount += 1;
            this.events.push({
              type: "crew_hit",
              tick: this.tick,
              entityId: target.id,
              crewId: member.id,
              meshName: member.meshName,
              burstRadius: radius,
            });
          }
        }
      }
      if (hitCount > 0 && !target.crew.some((c) => c.alive)) this.destroyVehicle(target, "crew_wiped");
    }
  }

  applyLineDamageAlongSegment(target, hitPos, dirNorm, lineLength, damage, penetrationMm, armorReqMm = 0, hitMeshName = null) {
    if (!target.modules && !target.crew) return;
    const directMod = hitMeshName ? target.modules?.get(hitMeshName) : null;
    if (target.modules) {
      for (const mod of target.modules.values()) {
        if (mod.hp <= 0 || penetrationMm < Math.max(armorReqMm, mod.armorMm ?? 0)) continue;
        const mult = directMod && directMod.name === mod.name ? 1.0 : 0.65;
        if (this.damageModuleAndCheckDetonation(target, mod, damage * mult)) return;
      }
    }
    if (target.crew && penetrationMm >= armorReqMm) {
      for (const member of target.crew) {
        if (!member.alive) continue;
        const directCrew = hitMeshName && member.meshName === hitMeshName;
        if (directCrew || member.seatRole === "gunner" || member.seatRole === "loader" || member.seatRole === "driver") {
          member.alive = false;
          this.events.push({ type: "crew_hit", tick: this.tick, entityId: target.id, crewId: member.id, meshName: member.meshName });
        }
      }
      if (!target.crew.some((c) => c.alive)) this.destroyVehicle(target, "crew_wiped");
    }
  }

  resolveProjectileHit(proj, target, hitPos, hitMeshName = null) {
    const ammo = proj.ammo;
    const ammoType = ammo.type || "AP";
    if (ammoType === "SMK") return this.spawnSmokeSphere(hitPos, ammo);
    const len = Math.hypot(proj.vel.x, proj.vel.y, proj.vel.z) || 1;
    const dirNorm = { x: proj.vel.x / len, y: proj.vel.y / len, z: proj.vel.z / len };
    const pen = this.computePenetrationAtHit(ammo, proj.flightTime);
    const blastRadius = ammoType === "HE" ? this.computeHeBlastRadiusFromMass(ammo.massKg) : this.computeBlastRadiusFromMass(ammo);
    const blastPen = this.computeBlastPenetrationFromMass(ammo);

    if (target && target.alive && (target.kind === "vehicle" || target.kind === "aircraft")) {
      const hitPlateId = hitMeshName && ARMOR_PLATE_IDS.includes(hitMeshName) ? hitMeshName : null;
      const targetMod = !hitPlateId && hitMeshName ? target.modules?.get(hitMeshName) : null;
      const armorReq = hitPlateId
        ? this.getArmorPlateThicknessMm(target, hitPlateId, target.hullArmorMm)
        : (targetMod ? (targetMod.armorMm ?? 20) : (target.hullArmorMm ?? 40));
      const penetrated = pen >= armorReq;
      const residualPen = penetrated ? this.computeResidualPenetration(pen, armorReq) : 0;
      const travelDist = penetrated ? this.computePostPenetrationTravel(residualPen) : 0;

      if (ammoType === "AP" && penetrated) {
        return this.applyLineDamageAlongSegment(
          target,
          hitPos,
          dirNorm,
          Math.max(ammo.penetrationLineLength ?? 0.75, travelDist),
          ammo.damage ?? 45,
          pen,
          armorReq,
          hitMeshName
        );
      }
      if (ammoType === "APHE" && penetrated) {
        const fuzeTravel = Math.min(travelDist, ammo.fuzeDelayDistance ?? 0.5);
        return this.applyApheBurstInRadius(
          target,
          { x: hitPos.x + dirNorm.x * fuzeTravel, y: hitPos.y + dirNorm.y * fuzeTravel, z: hitPos.z + dirNorm.z * fuzeTravel },
          dirNorm,
          fuzeTravel,
          ammo,
          residualPen
        );
      }
      if (ammoType === "HEAT") {
        if (penetrated) {
          this.applyLineDamageAlongSegment(
            target,
            hitPos,
            dirNorm,
            Math.max(ammo.penetrationLineLength ?? 0.75, travelDist),
            ammo.damage ?? 42,
            pen,
            armorReq,
            hitMeshName
          );
        }
        return this.applyBlastSphere(hitPos, blastRadius, ammo.blastDamage ?? 28, blastPen, "HEAT");
      }
      if (ammoType === "HE") {
        const effectivePen = Math.max(pen, blastPen);
        if (effectivePen >= armorReq && (hitPlateId === "Hull_Roof" || hitPlateId === "Turret_Roof" || hitPlateId === "Hull_Bottom")) {
          this.destroyVehicle(target, "he_armor_plate_breach");
        }
        return this.applyBlastSphere(hitPos, blastRadius, ammo.blastDamage ?? 65, blastPen, "HE");
      }
      return;
    }
    if (ammoType === "HEAT" || ammoType === "HE") this.applyBlastSphere(hitPos, blastRadius, ammo.blastDamage ?? (ammoType === "HE" ? 65 : 28), blastPen, ammoType);
  }

  startRepairAndCrewTransfer(ent) {
    if (!ent || !ent.alive) return { ok: false, reason: "dead" };
    if (ent.kind === "aircraft") return { ok: false, reason: "aircraft_repair_forbidden" };
    if (Math.abs(ent.currentSpeed) > 0.05 || this.inputState.moveFwd || this.inputState.moveBack) return { ok: false, reason: "vehicle_moving" };
    if (ent.repairState.active) return { ok: false, reason: "already_repairing" };
    ent.repairState.active = true;
    ent.repairState.timeLeft = ent.repairState.totalTime;
    this.events.push({ type: "repair_started", tick: this.tick, entityId: ent.id, duration: ent.repairState.totalTime });
    return { ok: true };
  }

  performCrewTransfer(ent) {
    if (!ent.crew || ent.kind !== "vehicle") return;
    const preset = CREW_TRANSFER_PRESETS[ent.crewTransferPreset] || CREW_TRANSFER_PRESETS[2];
    for (const targetRole of preset.transferOrder) {
      if (this.hasActiveRole(ent, targetRole)) continue;
      const targetSeat = ent.crew.find((c) => c.seatRole === targetRole);
      if (!targetSeat || (preset.noTransferToMerged && targetSeat.mergedSeat)) continue;
      let donor = null;
      for (const donorId of preset.donorPriority) {
        const candidate = ent.crew.find((c) => c.alive && (c.id === donorId || c.seatRole === donorId));
        if (!candidate || (preset.criticalRoles.includes(candidate.seatRole) && targetRole !== "driver" && targetRole !== "gunner")) continue;
        donor = candidate; break;
      }
      if (donor) {
        donor.seatRole = targetRole; donor.roles = [targetRole];
        this.events.push({ type: "crew_transferred", tick: this.tick, entityId: ent.id, crewId: donor.id, toRole: targetRole });
      }
    }
    if (preset.allowGunnerTakeCommanderOnDual && !this.hasActiveRole(ent, "commander")) {
      const commanderSeat = ent.crew.find((c) => c.id === "commander" || c.seatRole === "commander");
      const gunnerDonor = ent.crew.find((c) => c.alive && (c.seatRole === "gunner" || c.roles.includes("gunner")));
      if (commanderSeat && gunnerDonor) {
        gunnerDonor.seatRole = "commander"; gunnerDonor.roles = ["commander", "gunner"];
        this.events.push({ type: "crew_transferred", tick: this.tick, entityId: ent.id, crewId: gunnerDonor.id, toRole: "commander_with_gunner_dual" });
      }
    }
  }

  finishRepair(ent) {
    ent.repairState.active = false; ent.repairState.timeLeft = 0;
    this.performCrewTransfer(ent);
    for (const mod of ent.modules.values()) if (mod.repairable && mod.hp < mod.maxHp) mod.hp = mod.maxHp;
    this.events.push({ type: "repair_completed", tick: this.tick, entityId: ent.id });
  }

  destroyVehicle(ent, reason) {
    if (!ent.alive) return;
    ent.alive = false; ent.repairState.active = false; ent.currentSpeed = 0;
    this.activeCameraSlot = "third_person";
    this.events.push({ type: "entity_died", tick: this.tick, entityId: ent.id, kind: ent.kind, team: ent.team, reason });
  }

  applyCommand(cmd) {
    const ent = this.entities.get(cmd.actorId);
    if (!ent) return;
    if (cmd.type === "set_input" && cmd.payload) {
      if (cmd.actorId === this.activePlayerId) Object.assign(this.inputState, cmd.payload);
    } else if (cmd.type === "switch_ammo") this.cycleAmmo(ent);
    else if (cmd.type === "cycle_camera") this.cycleCamera(ent);
    else if (cmd.type === "repair") {
      const res = this.startRepairAndCrewTransfer(ent);
      if (!res.ok) this.events.push({ type: "warn", msg: `Ремонт невозможен: ${res.reason}` });
    } else if (cmd.type === "drop_bomb" && ent.kind === "aircraft" && ent.alive) this.dropBomb(ent);
    else if (cmd.type === "fire_rocket" && ent.kind === "aircraft" && ent.alive) this.fireRocket(ent);
    else if (cmd.type === "fire_aam" && ent.kind === "aircraft" && ent.alive) this.fireAam(ent);
    else if (cmd.type === "deploy_flares" && ent.kind === "aircraft" && ent.alive) this.deployFlares(ent);
    else if (cmd.type === "fire") {
      if (!ent.alive) return;
      if (ent.kind === "aircraft") {
        if (!this.hasActiveRole(ent, "pilot")) return;
        return this.fireAircraftWeaponGroups(ent);
      }
      if (ent.reloadLeft > 0) return;
      if (ent.kind === "vehicle") {
        if (!this.hasActiveRole(ent, "gunner")) return this.events.push({ type: "warn", msg: "Некому вести огонь (нет наводчика)." });
        if (this.getModuleEfficiency(ent, "Gun") <= 0) return this.events.push({ type: "warn", msg: "Орудие уничтожено." });
        const activeAmmo = this.getActiveAmmo(ent);
        if ((activeAmmo.count ?? 0) <= 0) {
          this.events.push({ type: "ammo_empty", tick: this.tick, entityId: ent.id, ammoType: activeAmmo.type });
          return;
        }
        activeAmmo.count = Math.max(0, activeAmmo.count - 1);
      }
      const canLoad = ent.kind !== "vehicle" || ent.autoloader || this.hasActiveRole(ent, "loader");
      ent.reloadLeft = canLoad ? ent.reloadTime : ent.reloadTime * 1.65;
      this.spawnProjectileFromEntity(ent);
      this.events.push({ type: "fire", tick: this.tick, actorId: ent.id, ammoType: this.getActiveAmmo(ent).type, pos: { ...ent.pos } });
    }
  }

  stepFrame(frameDt) {
    this.accumulator += Math.min(frameDt, 0.1);
    while (this.accumulator >= this.fixedDt) {
      this.fixedStep(this.fixedDt);
      this.accumulator -= this.fixedDt;
    }
  }

  fixedStep(dt) {
    this.tick += 1;
    for (let i = this.smokeZones.length - 1; i >= 0; i--) {
      this.smokeZones[i].timeLeft -= dt;
      if (this.smokeZones[i].timeLeft <= 0) this.smokeZones.splice(i, 1);
    }
    for (let i = this.flares.length - 1; i >= 0; i--) {
      this.flares[i].timeLeft -= dt;
      if (this.flares[i].timeLeft <= 0) this.flares.splice(i, 1);
    }

    for (let i = this.ordnance.length - 1; i >= 0; i--) {
      const m = this.ordnance[i];
      m.flightTime += dt;
      if (m.flightTime >= m.maxFlightTime) { this.ordnance.splice(i, 1); continue; }
      const prev = { ...m.pos };

      if (m.kind === "bomb") {
        m.vel.y -= 9.81 * dt;
      } else if (m.kind === "rocket") {
        const sp = Math.hypot(m.vel.x, m.vel.y, m.vel.z) || 1;
        const nextSp = Math.min(m.maxSpeed, sp + m.accel * dt);
        m.vel.x = (m.vel.x / sp) * nextSp; m.vel.y = (m.vel.y / sp) * nextSp - 1.5 * dt; m.vel.z = (m.vel.z / sp) * nextSp;
      } else if (m.kind === "aam" && !m.lostLock) {
        const vLen = Math.hypot(m.vel.x, m.vel.y, m.vel.z) || 1;
        const vx = m.vel.x / vLen, vy = m.vel.y / vLen, vz = m.vel.z / vLen;
        for (const fl of this.flares) {
          if (fl.team === m.team) continue;
          const fx = fl.pos.x - m.pos.x, fy = fl.pos.y - m.pos.y, fz = fl.pos.z - m.pos.z;
          const fd = Math.hypot(fx, fy, fz) || 1;
          if ((fx * vx + fy * vy + fz * vz) / fd >= m.coneCos && fd < 260) {
            if (Math.random() < m.flareChance) {
              m.lostLock = true; m.luredByFlare = true;
              this.events.push({ type: "aam_lured", tick: this.tick, ownerId: m.ownerId });
              break;
            }
          }
        }
        if (!m.lostLock) {
          const tgt = this.entities.get(m.targetId);
          if (!tgt || !tgt.alive) m.lostLock = true;
          else {
            const tx = tgt.pos.x - m.pos.x, ty = tgt.pos.y - m.pos.y, tz = tgt.pos.z - m.pos.z;
            const td = Math.hypot(tx, ty, tz) || 1;
            const blend = Math.min(1, m.turnRate * dt);
            const nx = vx + (tx / td - vx) * blend;
            const ny = vy + (ty / td - vy) * blend;
            const nz = vz + (tz / td - vz) * blend;
            const nl = Math.hypot(nx, ny, nz) || 1;
            m.vel.x = (nx / nl) * m.speed; m.vel.y = (ny / nl) * m.speed; m.vel.z = (nz / nl) * m.speed;
          }
        }
      }

      m.pos.x += m.vel.x * dt; m.pos.y += m.vel.y * dt; m.pos.z += m.vel.z * dt;

      let detonated = false;
      for (const ent of this.entities.values()) {
        if (!ent.alive || ent.id === m.ownerId) continue;
        if (this.segmentSphereHitT(prev, m.pos, ent.pos, m.kind === "aam" ? 5.5 : 3.2) !== null) {
          this.applyBlastSphere(m.pos, m.blastRadius, m.blastDamage, m.blastPenMm, m.kind.toUpperCase());
          detonated = true; break;
        }
      }
      if (!detonated && m.pos.y <= 0) {
        m.pos.y = 0;
        this.applyBlastSphere(m.pos, m.blastRadius, m.blastDamage, m.blastPenMm, m.kind.toUpperCase());
        detonated = true;
      }
      if (detonated) this.ordnance.splice(i, 1);
    }

    for (let i = this.projectiles.length - 1; i >= 0; i--) {
      const p = this.projectiles[i];
      p.flightTime += dt;
      if (p.flightTime >= p.maxFlightTime) { this.projectiles.splice(i, 1); continue; }
      const prevPos = { ...p.pos };
      const curSpeed = this.computeVelocityAtFlightTime(p.ammo, p.flightTime);
      const vLen = Math.hypot(p.vel.x, p.vel.y, p.vel.z) || 1;
      p.vel.x = (p.vel.x / vLen) * curSpeed;
      p.vel.y = (p.vel.y / vLen) * curSpeed - 9.81 * dt * 0.4;
      p.vel.z = (p.vel.z / vLen) * curSpeed;
      p.pos.x += p.vel.x * dt; p.pos.y += p.vel.y * dt; p.pos.z += p.vel.z * dt;

      let hitTarget = null, hitT = 1.0, hitInfo = null;
      for (const ent of this.entities.values()) {
        if (!ent.alive || ent.id === p.ownerId) continue;
        const hit = this.findSegmentHitOnEntity(prevPos, p.pos, ent);
        if (hit && hit.tHit < hitT) {
          hitT = hit.tHit;
          hitTarget = ent;
          hitInfo = hit;
        }
      }
      if (hitTarget) {
        this.resolveProjectileHit(p, hitTarget, hitInfo.hitPos, hitInfo.hitMeshName);
        this.projectiles.splice(i, 1); continue;
      }
      if (p.pos.y <= 0.0) { p.pos.y = 0.0; this.resolveProjectileHit(p, null, { ...p.pos }, null); this.projectiles.splice(i, 1); }
    }

    for (const ent of this.entities.values()) {
      if (!ent.alive) continue;
      if (ent.reloadLeft > 0) ent.reloadLeft = Math.max(0, ent.reloadLeft - dt);
      if (ent.kind === "aircraft") {
        for (const grp of ent.weaponGroups || []) {
          if (grp.cooldownLeft > 0) grp.cooldownLeft = Math.max(0, grp.cooldownLeft - dt);
          if (grp.reloadLeft > 0) {
            grp.reloadLeft = Math.max(0, grp.reloadLeft - dt);
            if (grp.reloadLeft === 0) grp.ammoLeft = grp.magCapacity;
          }
        }
        for (const slot of Object.values(ent.ordnance || {})) {
          if (slot.reloadLeft > 0) {
            slot.reloadLeft = Math.max(0, slot.reloadLeft - dt);
            if (slot.reloadLeft === 0) slot.count = slot.maxCount;
          }
        }
      }
      if (ent.repairState?.active) {
        if (Math.abs(ent.currentSpeed) > 0.05) { ent.repairState.active = false; this.events.push({ type: "warn", msg: "Ремонт прерван из-за движения." }); }
        else { ent.repairState.timeLeft -= dt; if (ent.repairState.timeLeft <= 0) this.finishRepair(ent); }
      }
    }

    const player = this.activePlayerId ? this.entities.get(this.activePlayerId) : null;
    if (!player || !player.alive) return;
    this.getCameraStatus(player);

    const inp = this.inputState;
    const moveDir = (inp.moveFwd ? 1 : 0) - (inp.moveBack ? 1 : 0);
    const turnDir = (inp.turnLeft ? 1 : 0) - (inp.turnRight ? 1 : 0);

    if (player.kind === "aircraft") {
      if (!this.hasActiveRole(player, "pilot")) return;
      const engineEff = this.getModuleEfficiency(player, "Module_Engine");
      const wingLEff = this.getModuleEfficiency(player, "Wing_Left");
      const wingREff = this.getModuleEfficiency(player, "Wing_Right");
      const tailEff = this.getModuleEfficiency(player, "Tail");
      player.currentSpeed = player.speed * 0.75 * (0.25 + 0.75 * engineEff);
      const leftDestroyed = wingLEff <= 0, rightDestroyed = wingREff <= 0;
      const controlAuthority = tailEff > 0 ? tailEff * (leftDestroyed || rightDestroyed ? 0.25 : 1.0) : 0.0;
      player.roll += (((inp.turretRight ? 1 : 0) - (inp.turretLeft ? 1 : 0)) * 1.8 * controlAuthority + (wingREff - wingLEff) * 1.4) * dt;
      player.pitch += ((inp.gunUp ? 1 : 0) - (inp.gunDown ? 1 : 0)) * 1.2 * controlAuthority * dt;
      player.yaw += (turnDir * 0.8 * controlAuthority - Math.sin(player.roll) * 0.9) * dt;
      const verticalSpeed = Math.sin(player.pitch) * player.currentSpeed + ((wingLEff + wingREff) * 0.5 - (leftDestroyed || rightDestroyed ? 0.65 : 0.95)) * 14.0;
      player.pos.x += Math.sin(player.yaw) * Math.cos(player.pitch) * player.currentSpeed * dt;
      player.pos.z += Math.cos(player.yaw) * Math.cos(player.pitch) * player.currentSpeed * dt;
      player.pos.y = Math.max(0.5, player.pos.y + verticalSpeed * dt);
      if (player.pos.y <= 0.6) this.destroyVehicle(player, "crash");
      return;
    }

    if (player.kind === "vehicle") {
      const mobilityMult = this.hasActiveRole(player, "driver") ? this.getModuleEfficiency(player, "Module_Engine") * (Math.min(this.getModuleEfficiency(player, "Module_Tracks_L"), this.getModuleEfficiency(player, "Module_Tracks_R")) === 0 ? 0 : (this.getModuleEfficiency(player, "Module_Tracks_L") + this.getModuleEfficiency(player, "Module_Tracks_R")) * 0.5) : 0;
      player.currentSpeed = moveDir * player.speed * mobilityMult;
      player.yaw += turnDir * player.turnSpeed * mobilityMult * dt;
      player.pos.x += Math.sin(player.yaw) * player.currentSpeed * dt;
      player.pos.z += Math.cos(player.yaw) * player.currentSpeed * dt;
      const hasGunner = this.hasActiveRole(player, "gunner");
      player.turretYaw += ((inp.turretLeft ? 1 : 0) - (inp.turretRight ? 1 : 0)) * player.turretSpeed * (hasGunner ? this.getModuleEfficiency(player, "Module_TurretDrive") : 0) * dt;
      if (hasGunner) player.gunPitch = Math.max(-0.2, Math.min(0.45, player.gunPitch + ((inp.gunUp ? 1 : 0) - (inp.gunDown ? 1 : 0)) * player.gunSpeed * dt));
    }
  }

  exportSnapshot() {
    const list = [];
    for (const ent of this.entities.values()) {
      list.push({
        id: ent.id, kind: ent.kind, unitId: ent.unitId || null, team: ent.team, alive: ent.alive,
        ammo: ent.ammoList ? this.getActiveAmmo(ent).type : null,
        ammoLeft: ent.ammoList ? this.getTotalAmmoCount(ent) : null,
        pos: { ...ent.pos }, yaw: Number(ent.yaw.toFixed(4)), pitch: Number((ent.pitch || 0).toFixed(4)),
        roll: Number((ent.roll || 0).toFixed(4)), turretYaw: Number(ent.turretYaw.toFixed(4)),
        gunPitch: Number(ent.gunPitch.toFixed(4)), reloadLeft: Number(ent.reloadLeft.toFixed(2)),
        repairActive: Boolean(ent.repairState?.active),
      });
    }
    const activeEnt = this.activePlayerId ? this.entities.get(this.activePlayerId) : null;
    return { tick: this.tick, cameraStatus: this.getCameraStatus(activeEnt), entities: list, activeProjectiles: this.projectiles.length, activeOrdnance: this.ordnance.length, activeFlares: this.flares.length, activeSmokeZones: this.smokeZones.length };
  }

  consumeEvents() {
    const out = this.events.slice();
    this.events.length = 0;
    return out;
  }
}

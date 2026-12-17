// Детерминированная логика симуляции WarBox:
// - Полет снарядов по отрезку с прогрессом (защита от перелетов тонких модулей/брони)
// - 5 типов снарядов: AP, APHE, HEAT, HE, SMK
// - HEAT: пробитие по калибру и массе снаряда
// - Остаточное пробитие, заброневой путь и сфера APHE (massKg / 2)
// - Режимы камер ('third_person' | 'commander'): в режиме командира доступны виды от
//   командира, наводчика и мехвода (при наличии живых членов экипажа), но недоступен вид от 3-го лица

export const DEFAULT_SMOKE_DURATION = 18.0;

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
  AP: { id: "ap_default", type: "AP", caliberMm: 75, massKg: 6.8, muzzleVelocity: 790, penetrationMm: 110, damage: 45, penetrationLineLength: 0.75 },
  APHE: { id: "aphe_default", type: "APHE", caliberMm: 75, massKg: 6.6, muzzleVelocity: 750, penetrationMm: 98, damage: 55, fuzeDelayDistance: 0.5 },
  HEAT: { id: "heat_default", type: "HEAT", caliberMm: 75, massKg: 5.4, muzzleVelocity: 620, damage: 42, blastDamage: 30, penetrationLineLength: 0.75 },
  HE: { id: "he_default", type: "HE", caliberMm: 75, massKg: 6.2, muzzleVelocity: 550, penetrationMm: 22, damage: 35, blastDamage: 65 },
  SMK: { id: "smk_default", type: "SMK", caliberMm: 75, massKg: 6.0, muzzleVelocity: 480, penetrationMm: 0, damage: 0, smokeRadius: 8.5 },
};

export class Simulation {
  constructor(fixedDt = 1 / 30) {
    this.fixedDt = fixedDt;
    this.accumulator = 0;
    this.tick = 0;
    this.entities = new Map();
    this.projectiles = [];
    this.smokeZones = [];
    this.events = [];
    this.activePlayerId = null;
    this.cameraMode = "third_person"; // 'third_person' | 'commander' (фиксируется на бой)
    this.activeCameraSlot = "third_person"; // 'third_person' | 'commander' | 'gunner' | 'driver'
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

  setPreBattleCameraMode(mode) {
    if (mode === "third_person" || mode === "commander") {
      this.cameraMode = mode;
      this.activeCameraSlot = mode === "commander" ? "commander" : "third_person";
    }
  }

  getAvailableCameras(ent) {
    if (!ent) return ["third_person"];
    if (ent.kind !== "vehicle") return ["third_person"];

    const driverAlive = this.hasActiveRole(ent, "driver");
    const gunnerAlive = this.hasActiveRole(ent, "gunner");
    const commanderAlive = this.hasActiveRole(ent, "commander");
    const anyCrewAlive = Array.isArray(ent.crew) ? ent.crew.some((c) => c.alive) : true;
    const visionCrewAlive = driverAlive || gunnerAlive || commanderAlive;

    // Если машина уничтожена или весь экипаж мёртв — доступно только 3-е лицо (остов)
    if (!ent.alive || !anyCrewAlive) {
      return ["third_person"];
    }

    const list = [];
    if (this.cameraMode === "third_person") {
      if (visionCrewAlive) list.push("third_person");
      if (gunnerAlive) list.push("gunner");
    } else {
      // В режиме от командира: все 3 камеры экипажа (командир, наводчик, мехвод), но без 3-го лица
      if (commanderAlive) list.push("commander");
      if (gunnerAlive) list.push("gunner");
      if (driverAlive) list.push("driver");
    }
    return list;
  }

  getCameraStatus(ent) {
    if (!ent || ent.kind !== "vehicle") {
      return {
        mode: this.cameraMode,
        activeSlot: "third_person",
        available: ["third_person"],
        blackout: false,
        wreckThirdPerson: false,
      };
    }

    const anyCrewAlive = Array.isArray(ent.crew) ? ent.crew.some((c) => c.alive) : true;
    const visionCrewAlive =
      this.hasActiveRole(ent, "driver") ||
      this.hasActiveRole(ent, "gunner") ||
      this.hasActiveRole(ent, "commander");
    const wreckThirdPerson = !ent.alive || !anyCrewAlive;
    const available = this.getAvailableCameras(ent);

    let slot = this.activeCameraSlot;
    if (wreckThirdPerson) {
      slot = "third_person";
    } else if (!available.includes(slot)) {
      slot = available[0] || null;
      this.activeCameraSlot = slot;
    }

    const blackout = !wreckThirdPerson && !visionCrewAlive && available.length === 0;
    return {
      mode: this.cameraMode,
      activeSlot: slot,
      available,
      blackout,
      wreckThirdPerson,
    };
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
    this.events.push({
      type: "camera_switched",
      tick: this.tick,
      entityId: ent.id,
      slot: next,
      mode: this.cameraMode,
    });
    return next;
  }

  getEffectiveCaliber(ammo) {
    if (ammo.subcaliber && typeof ammo.realCaliberMm === "number" && ammo.realCaliberMm > 0) {
      return ammo.realCaliberMm;
    }
    return ammo.caliberMm ?? 75;
  }

  computeHeatPenetration(ammo) {
    const cal = Math.max(10, ammo.caliberMm ?? 75);
    const mass = Math.max(0.1, ammo.massKg ?? 5.0);
    const pen = 24000 * (Math.pow(mass, 0.75) / Math.pow(cal, 1.15));
    return Number(pen.toFixed(2));
  }

  computeVelocityAtFlightTime(ammo, flightTime) {
    const v0 = ammo.muzzleVelocity ?? 700;
    const cal = this.getEffectiveCaliber(ammo);
    const mass = Math.max(0.1, ammo.massKg ?? 5.0);
    const dragFactor = Math.max(0.002, (((cal * cal) / 10000) / mass) * 0.25);
    const minVel = v0 * 0.25;
    return Math.max(minVel, v0 * Math.exp(-dragFactor * Math.max(0, flightTime)));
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
    const velRatio = Math.pow(vHit / v0, 1.45);
    const massCalFactor = Math.pow(mass / 6.0, 0.25) * Math.pow(75 / Math.max(10, cal), 0.12);
    return basePen * velRatio * massCalFactor;
  }

  computeResidualPenetration(penAtHit, armorMm) {
    return Math.max(0, Number((penAtHit - (armorMm ?? 0)).toFixed(2)));
  }

  computePostPenetrationTravel(residualPenMm, minTravel = 0.08, maxTravel = 3.5) {
    const raw = minTravel + 0.022 * Math.pow(Math.max(0, residualPenMm), 1.15);
    return Math.max(minTravel, Math.min(maxTravel, raw));
  }

  computeBlastPenetrationFromMass(ammo) {
    const mass = Math.max(0.1, ammo.massKg ?? 5.0);
    return Number((4.2 * Math.pow(mass, 0.72)).toFixed(2));
  }

  computeBlastRadiusFromMass(ammo) {
    const mass = Math.max(0.1, ammo.massKg ?? 5.0);
    return Number((1.6 * Math.pow(mass, 0.62)).toFixed(2));
  }

  buildModulesMap(defModules = {}, kind = "vehicle") {
    const modules = new Map();
    const defaults =
      kind === "aircraft"
        ? {
            Module_Engine: { maxHp: 120, scaleWithHp: true, repairable: false, zone: "mto" },
            Wing_Left: { maxHp: 100, scaleWithHp: true, repairable: false, zone: "external" },
            Wing_Right: { maxHp: 100, scaleWithHp: true, repairable: false, zone: "external" },
            Tail: { maxHp: 90, scaleWithHp: true, repairable: false, zone: "external" },
            Gun_L: { maxHp: 60, scaleWithHp: false, repairable: false, zone: "external" },
            Gun_R: { maxHp: 60, scaleWithHp: false, repairable: false, zone: "external" },
          }
        : {
            Module_AmmoRack: { maxHp: 80, scaleWithHp: false, repairable: false, lethalOnZero: true, zone: "crew_compartment" },
            Gun: { maxHp: 90, scaleWithHp: false, repairable: true, zone: "external" },
            Module_Engine: { maxHp: 120, scaleWithHp: true, repairable: true, zone: "mto" },
            Module_TurretDrive: { maxHp: 80, scaleWithHp: true, repairable: true, zone: "crew_compartment" },
            Module_Tracks_L: { maxHp: 100, scaleWithHp: true, repairable: true, zone: "external" },
            Module_Tracks_R: { maxHp: 100, scaleWithHp: true, repairable: true, zone: "external" },
          };

    const merged = { ...defaults, ...defModules };
    for (const [meshName, cfg] of Object.entries(merged)) {
      const maxHp = cfg.maxHp ?? 100;
      modules.set(meshName, {
        name: meshName,
        hp: maxHp,
        maxHp,
        scaleWithHp: cfg.scaleWithHp !== false,
        repairable: cfg.repairable !== false && kind !== "aircraft",
        lethalOnZero: Boolean(cfg.lethalOnZero),
        zone: cfg.zone || "crew_compartment",
        armorMm: cfg.armorMm ?? 30,
      });
    }
    return modules;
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
  loadMission(missionData, vehicleDefsMap, campaignInfantryModels = [], campaignWeaponsMap = new Map()) {
    this.entities.clear();
    this.projectiles = [];
    this.smokeZones = [];
    this.events = [];
    this.tick = 0;
    this.activeCameraSlot = this.cameraMode === "commander" ? "commander" : "third_person";

    for (const spawn of missionData.spawns || []) {
      const kind = spawn.kind || "vehicle";
      const team = spawn.team || "blue";

      if (kind === "infantry") {
        const slotIndex = spawn.infantrySlot ?? 0;
        const infVisual = campaignInfantryModels[slotIndex] || { type: "procedural" };
        const weaponDef = spawn.weaponId ? campaignWeaponsMap.get(spawn.weaponId) || null : null;

        const entity = {
          id: spawn.id,
          kind: "infantry",
          team,
          alive: true,
          removeAfter: null,
          embarkedIn: null,
          infantrySlot: slotIndex,
          weaponId: spawn.weaponId || null,
          weaponDef,
          visual: infVisual,
          hp: spawn.hp ?? 100,
          maxHp: spawn.hp ?? 100,
          pos: { x: spawn.pos?.[0] ?? 0, y: spawn.pos?.[1] ?? 0, z: spawn.pos?.[2] ?? 0 },
          yaw: spawn.yaw ?? 0,
          pitch: 0,
          roll: 0,
          turretYaw: 0,
          gunPitch: 0,
          speed: spawn.speed ?? 3.2,
          currentSpeed: 0,
          turnSpeed: spawn.turnSpeed ?? 2.5,
          reloadTime: weaponDef?.stats?.reloadTime ?? 0.6,
          reloadLeft: 0,
        };

        this.entities.set(entity.id, entity);
        if (spawn.isPlayer) this.activePlayerId = entity.id;
        continue;
      }

      const unitDef = vehicleDefsMap.get(spawn.unitId);
      if (!unitDef) {
        this.events.push({ type: "warn", msg: `Техника не найдена: ${spawn.unitId}` });
        continue;
      }

      const actualKind = unitDef.kind || kind;
      const presetId = unitDef.crewTransferPreset ?? 2;
      const ammoList =
        Array.isArray(unitDef.ammo) && unitDef.ammo.length > 0
          ? unitDef.ammo
          : [DEFAULT_AMMO_SPECS.AP, DEFAULT_AMMO_SPECS.APHE, DEFAULT_AMMO_SPECS.HEAT, DEFAULT_AMMO_SPECS.HE, DEFAULT_AMMO_SPECS.SMK];

      const entity = {
        id: spawn.id,
        kind: actualKind,
        unitId: spawn.unitId,
        team,
        alive: true,
        visual: unitDef.visual || { type: "procedural" },
        pos: { x: spawn.pos?.[0] ?? 0, y: spawn.pos?.[1] ?? (actualKind === "aircraft" ? 45 : 0), z: spawn.pos?.[2] ?? 0 },
        yaw: spawn.yaw ?? 0,
        pitch: spawn.pitch ?? 0,
        roll: spawn.roll ?? 0,
        turretYaw: 0,
        gunPitch: 0,
        speed: unitDef.stats?.speed ?? (actualKind === "aircraft" ? 42 : 8),
        currentSpeed: actualKind === "aircraft" ? (unitDef.stats?.cruiseSpeed ?? 32) : 0,
        throttle: actualKind === "aircraft" ? 0.75 : 0,
        turnSpeed: unitDef.stats?.turnSpeed ?? 1.8,
        turretSpeed: unitDef.stats?.turretSpeed ?? 1.4,
        gunSpeed: unitDef.stats?.gunSpeed ?? 0.9,
        reloadTime: unitDef.stats?.reloadTime ?? 1.5,
        reloadLeft: 0,
        autoloader: Boolean(unitDef.autoloader),
        crewTransferPreset: presetId,
        hullArmorMm: unitDef.hullArmorMm ?? 45,
        modules: this.buildModulesMap(unitDef.modules, actualKind),
        crew: this.buildCrewList(unitDef.crew, actualKind),
        ammoList,
        selectedAmmoIndex: 0,
        repairState: { active: false, timeLeft: 0, totalTime: unitDef.stats?.repairTime ?? 4.0 },
        cargoCapacity: unitDef.cargoCapacity ?? 0,
        passengers: [],
      };

      if (Array.isArray(spawn.passengers) && entity.cargoCapacity > 0) {
        for (const pId of spawn.passengers.slice(0, entity.cargoCapacity)) {
          entity.passengers.push(pId);
        }
      }

      this.entities.set(entity.id, entity);
      if (spawn.isPlayer) this.activePlayerId = entity.id;
    }

    for (const ent of this.entities.values()) {
      if (ent.passengers?.length) {
        for (const pId of ent.passengers) {
          const inf = this.entities.get(pId);
          if (inf && inf.kind === "infantry") inf.embarkedIn = ent.id;
        }
      }
    }
  }

  getActiveAmmo(ent) {
    if (!ent.ammoList || ent.ammoList.length === 0) return DEFAULT_AMMO_SPECS.AP;
    const idx = Math.max(0, Math.min(ent.ammoList.length - 1, ent.selectedAmmoIndex ?? 0));
    return ent.ammoList[idx];
  }

  cycleAmmo(ent) {
    if (!ent || !ent.ammoList || ent.ammoList.length === 0) return null;
    ent.selectedAmmoIndex = (ent.selectedAmmoIndex + 1) % ent.ammoList.length;
    const nextAmmo = this.getActiveAmmo(ent);
    this.events.push({ type: "ammo_switched", tick: this.tick, entityId: ent.id, ammoType: nextAmmo.type, ammoName: nextAmmo.id || nextAmmo.type });
    return nextAmmo;
  }

  spawnProjectileFromEntity(ent) {
    const ammo = this.getActiveAmmo(ent);
    const totalYaw = ent.yaw + (ent.turretYaw || 0);
    const pitch = ent.pitch || ent.gunPitch || 0;
    const dirX = Math.sin(totalYaw) * Math.cos(pitch);
    const dirY = Math.sin(pitch);
    const dirZ = Math.cos(totalYaw) * Math.cos(pitch);

    const speed0 = ammo.muzzleVelocity ?? 700;
    const startPos = {
      x: ent.pos.x + dirX * 2.5,
      y: ent.pos.y + (ent.kind === "vehicle" ? 1.1 : 0.6) + dirY * 2.5,
      z: ent.pos.z + dirZ * 2.5,
    };

    const maxRange = speed0 * 2.2;
    const lineStart = { ...startPos };
    const lineEnd = {
      x: startPos.x + dirX * maxRange,
      y: Math.max(0, startPos.y + dirY * maxRange),
      z: startPos.z + dirZ * maxRange,
    };

    this.projectiles.push({
      ownerId: ent.id,
      team: ent.team,
      ammo: { ...ammo },
      lineStart,
      lineEnd,
      progress: 0,
      pos: { ...startPos },
      vel: { x: dirX * speed0, y: dirY * speed0, z: dirZ * speed0 },
      flightTime: 0,
      maxFlightTime: 4.5,
    });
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

  applyBlastSphere(centerPos, radius, blastDamage, blastPenetrationMm, sourceAmmoType) {
    if (!radius || radius <= 0) return;
    for (const ent of this.entities.values()) {
      if (!ent.alive || ent.embarkedIn) continue;
      const dist = Math.hypot(ent.pos.x - centerPos.x, ent.pos.y - centerPos.y, ent.pos.z - centerPos.z);
      if (dist > radius) continue;
      const falloff = Math.max(0.15, 1 - dist / radius);
      if (ent.kind === "infantry") {
        ent.hp = Math.max(0, ent.hp - blastDamage * falloff);
        if (ent.hp <= 0) this.killInfantry(ent);
        continue;
      }
      if (ent.modules) {
        for (const mod of ent.modules.values()) {
          if (mod.hp <= 0) continue;
          if (blastPenetrationMm >= (mod.armorMm ?? 0)) {
            if (sourceAmmoType === "HE" && (mod.zone === "mto" || mod.zone === "external")) mod.hp = 0;
            else mod.hp = Math.max(0, mod.hp - blastDamage * falloff);
            this.events.push({ type: "module_hit", tick: this.tick, entityId: ent.id, moduleName: mod.name, hp: mod.hp, maxHp: mod.maxHp });
            if (mod.lethalOnZero && mod.hp <= 0) {
              this.destroyVehicle(ent, "ammo_rack_detonation");
              break;
            }
          }
        }
      }
    }
  }

  applyApheBurstInRadius(target, burstCenter, dirNorm, travelDist, ammo, residualPenMm) {
    const mass = Math.max(0.1, ammo.massKg ?? 6.0);
    const radius = mass / 2.0;
    const baseDmg = ammo.damage ?? 55;
    if (target.modules) {
      for (const mod of target.modules.values()) {
        if (mod.hp <= 0) continue;
        const effectiveDmg = baseDmg * (0.6 + 0.4 * Math.min(1, residualPenMm / 50));
        mod.hp = Math.max(0, mod.hp - effectiveDmg);
        this.events.push({ type: "module_hit", tick: this.tick, entityId: target.id, moduleName: mod.name, hp: mod.hp, maxHp: mod.maxHp, burstRadius: radius, burstCenter, travelDist });
        if (mod.lethalOnZero && mod.hp <= 0) {
          this.destroyVehicle(target, "ammo_rack_detonation");
          return;
        }
      }
    }
    if (target.crew) {
      let hitCount = 0;
      for (const member of target.crew) {
        if (!member.alive) continue;
        const hitChance = Math.min(1.0, radius / 2.5);
        if (hitChance >= 0.35 || member.seatRole === "gunner" || member.seatRole === "loader") {
          member.alive = false;
          hitCount += 1;
          this.events.push({ type: "crew_hit", tick: this.tick, entityId: target.id, crewId: member.id, meshName: member.meshName, burstRadius: radius });
        }
      }
      if (hitCount > 0 && !target.crew.some((c) => c.alive)) this.destroyVehicle(target, "crew_wiped");
    }
  }

  applyLineDamageAlongSegment(target, hitPos, dirNorm, lineLength, damage, penetrationMm) {
    if (!target.modules && !target.crew) return;
    const lineStart = { ...hitPos };
    const lineEnd = { x: hitPos.x + dirNorm.x * lineLength, y: hitPos.y + dirNorm.y * lineLength, z: hitPos.z + dirNorm.z * lineLength };
    if (target.modules) {
      for (const mod of target.modules.values()) {
        if (mod.hp <= 0 || penetrationMm < (mod.armorMm ?? 0)) continue;
        mod.hp = Math.max(0, mod.hp - damage * 0.65);
        this.events.push({ type: "module_hit", tick: this.tick, entityId: target.id, moduleName: mod.name, hp: mod.hp, maxHp: mod.maxHp, lineEnd });
        if (mod.lethalOnZero && mod.hp <= 0) {
          this.destroyVehicle(target, "ammo_rack_detonation");
          return;
        }
      }
    }
    if (target.crew && penetrationMm >= (target.hullArmorMm ?? 0)) {
      for (const member of target.crew) {
        if (!member.alive) continue;
        if (member.seatRole === "gunner" || member.seatRole === "loader" || member.seatRole === "driver") {
          member.alive = false;
          this.events.push({ type: "crew_hit", tick: this.tick, entityId: target.id, crewId: member.id, meshName: member.meshName, lineStart, lineEnd });
        }
      }
      if (!target.crew.some((c) => c.alive)) this.destroyVehicle(target, "crew_wiped");
    }
  }
  resolveProjectileHit(proj, target, hitPos, hitMeshName = null) {
    const ammo = proj.ammo;
    const ammoType = ammo.type || "AP";
    if (ammoType === "SMK") {
      this.spawnSmokeSphere(hitPos, ammo);
      return;
    }
    const len = Math.hypot(proj.vel.x, proj.vel.y, proj.vel.z) || 1;
    const dirNorm = { x: proj.vel.x / len, y: proj.vel.y / len, z: proj.vel.z / len };
    const pen = this.computePenetrationAtHit(ammo, proj.flightTime);
    const blastRadius = this.computeBlastRadiusFromMass(ammo);
    const blastPen = this.computeBlastPenetrationFromMass(ammo);

    if (target && target.kind === "infantry" && target.alive) {
      const dmg = ammoType === "HE" ? (ammo.blastDamage ?? ammo.damage ?? 60) : (ammo.damage ?? 40);
      target.hp = Math.max(0, target.hp - dmg);
      if (target.hp <= 0) this.killInfantry(target);
      if (ammoType === "HEAT" || ammoType === "HE") this.applyBlastSphere(hitPos, blastRadius, ammo.blastDamage ?? 35, blastPen, ammoType);
      return;
    }

    if (target && target.alive && (target.kind === "vehicle" || target.kind === "aircraft")) {
      const targetMod = hitMeshName ? target.modules?.get(hitMeshName) : null;
      const armorReq = targetMod ? (targetMod.armorMm ?? 20) : (target.hullArmorMm ?? 40);
      const penetrated = pen >= armorReq;
      const residualPen = penetrated ? this.computeResidualPenetration(pen, armorReq) : 0;
      const travelDist = penetrated ? this.computePostPenetrationTravel(residualPen) : 0;

      if (ammoType === "AP") {
        if (penetrated) this.applyLineDamageAlongSegment(target, hitPos, dirNorm, Math.max(ammo.penetrationLineLength ?? 0.75, travelDist), ammo.damage ?? 45, pen);
        return;
      }
      if (ammoType === "APHE") {
        if (penetrated) {
          const fuzeTravel = Math.min(travelDist, ammo.fuzeDelayDistance ?? 0.5);
          const burstCenter = { x: hitPos.x + dirNorm.x * fuzeTravel, y: hitPos.y + dirNorm.y * fuzeTravel, z: hitPos.z + dirNorm.z * fuzeTravel };
          this.applyApheBurstInRadius(target, burstCenter, dirNorm, fuzeTravel, ammo, residualPen);
        }
        return;
      }
      if (ammoType === "HEAT") {
        if (penetrated) this.applyLineDamageAlongSegment(target, hitPos, dirNorm, Math.max(ammo.penetrationLineLength ?? 0.75, travelDist), ammo.damage ?? 42, pen);
        this.applyBlastSphere(hitPos, blastRadius, ammo.blastDamage ?? 28, blastPen, "HEAT");
        return;
      }
      if (ammoType === "HE") {
        const effectivePen = Math.max(pen, blastPen);
        if (targetMod && (targetMod.zone === "mto" || targetMod.zone === "external")) {
          if (effectivePen >= (targetMod.armorMm ?? 0)) {
            targetMod.hp = 0;
            this.events.push({ type: "module_hit", tick: this.tick, entityId: target.id, moduleName: targetMod.name, hp: 0, maxHp: targetMod.maxHp });
          }
        } else if (!targetMod || targetMod.zone === "crew_compartment") {
          if (effectivePen >= (target.hullArmorMm ?? 0)) this.destroyVehicle(target, "he_crew_compartment");
        }
        this.applyBlastSphere(hitPos, blastRadius, ammo.blastDamage ?? 65, blastPen, "HE");
      }
      return;
    }

    if (ammoType === "HEAT" || ammoType === "HE") {
      this.applyBlastSphere(hitPos, blastRadius, ammo.blastDamage ?? (ammoType === "HE" ? 65 : 28), blastPen, ammoType);
    }
  }

  startRepairAndCrewTransfer(ent) {
    if (!ent || !ent.alive) return { ok: false, reason: "dead" };
    if (ent.kind === "aircraft") return { ok: false, reason: "aircraft_repair_forbidden" };
    const isMoving = Math.abs(ent.currentSpeed) > 0.05 || this.inputState.moveFwd || this.inputState.moveBack;
    if (isMoving) return { ok: false, reason: "vehicle_moving" };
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
        if (!candidate) continue;
        if (preset.criticalRoles.includes(candidate.seatRole) && targetRole !== "driver" && targetRole !== "gunner") continue;
        donor = candidate;
        break;
      }
      if (donor) {
        donor.seatRole = targetRole;
        donor.roles = [targetRole];
        this.events.push({ type: "crew_transferred", tick: this.tick, entityId: ent.id, crewId: donor.id, toRole: targetRole });
      }
    }
    if (preset.allowGunnerTakeCommanderOnDual && !this.hasActiveRole(ent, "commander")) {
      const commanderSeat = ent.crew.find((c) => c.id === "commander" || c.seatRole === "commander");
      const gunnerDonor = ent.crew.find((c) => c.alive && (c.seatRole === "gunner" || c.roles.includes("gunner")));
      if (commanderSeat && gunnerDonor) {
        gunnerDonor.seatRole = "commander";
        gunnerDonor.roles = ["commander", "gunner"];
        this.events.push({ type: "crew_transferred", tick: this.tick, entityId: ent.id, crewId: gunnerDonor.id, toRole: "commander_with_gunner_dual" });
      }
    }
  }

  finishRepair(ent) {
    ent.repairState.active = false;
    ent.repairState.timeLeft = 0;
    this.performCrewTransfer(ent);
    for (const mod of ent.modules.values()) {
      if (mod.repairable && mod.hp < mod.maxHp) mod.hp = mod.maxHp;
    }
    this.events.push({ type: "repair_completed", tick: this.tick, entityId: ent.id });
  }

  killInfantry(ent) {
    if (!ent.alive) return;
    ent.alive = false;
    ent.removeAfter = 4.0;
    this.events.push({ type: "entity_died", tick: this.tick, entityId: ent.id, kind: "infantry", team: ent.team });
  }

  destroyVehicle(ent, reason) {
    if (!ent.alive) return;
    ent.alive = false;
    ent.repairState.active = false;
    ent.currentSpeed = 0;
    this.activeCameraSlot = "third_person";
    if (ent.passengers?.length) {
      for (const pId of ent.passengers) {
        const inf = this.entities.get(pId);
        if (inf && inf.alive) {
          inf.embarkedIn = null;
          inf.pos = { ...ent.pos };
          this.killInfantry(inf);
        }
      }
      ent.passengers = [];
    }
    this.events.push({ type: "entity_died", tick: this.tick, entityId: ent.id, kind: ent.kind, team: ent.team, reason });
  }

  disembarkAll(vehicleId) {
    const veh = this.entities.get(vehicleId);
    if (!veh || !veh.alive || !veh.passengers?.length) return 0;
    let count = 0;
    veh.passengers.forEach((pId, idx) => {
      const inf = this.entities.get(pId);
      if (!inf) return;
      inf.embarkedIn = null;
      const side = idx % 2 === 0 ? -1 : 1;
      const row = Math.floor(idx / 2) + 1;
      inf.pos.x = veh.pos.x + Math.cos(veh.yaw) * side * 2.4 + Math.sin(veh.yaw) * (-row * 1.6);
      inf.pos.z = veh.pos.z - Math.sin(veh.yaw) * side * 2.4 + Math.cos(veh.yaw) * (-row * 1.6);
      inf.pos.y = veh.pos.y;
      inf.yaw = veh.yaw;
      count += 1;
    });
    veh.passengers = [];
    this.events.push({ type: "infantry_disembarked", tick: this.tick, vehicleId: veh.id, count });
    return count;
  }

  applyCommand(cmd) {
    const ent = this.entities.get(cmd.actorId);
    if (!ent) return;
    if (cmd.type === "set_input" && cmd.payload) {
      if (cmd.actorId === this.activePlayerId) Object.assign(this.inputState, cmd.payload);
    } else if (cmd.type === "switch_ammo") {
      this.cycleAmmo(ent);
    } else if (cmd.type === "cycle_camera") {
      this.cycleCamera(ent);
    } else if (cmd.type === "repair") {
      const res = this.startRepairAndCrewTransfer(ent);
      if (!res.ok) this.events.push({ type: "warn", msg: `Ремонт невозможен: ${res.reason}` });
    } else if (cmd.type === "disembark") {
      const count = this.disembarkAll(ent.id);
      if (count === 0) this.events.push({ type: "warn", msg: "На борту нет десанта для высадки." });
    } else if (cmd.type === "fire") {
      if (!ent.alive || ent.reloadLeft > 0) return;
      if (ent.kind === "vehicle") {
        if (!this.hasActiveRole(ent, "gunner")) {
          this.events.push({ type: "warn", msg: "Некому вести огонь (нет наводчика)." });
          return;
        }
        if (this.getModuleEfficiency(ent, "Gun") <= 0) {
          this.events.push({ type: "warn", msg: "Орудие уничтожено." });
          return;
        }
      } else if (ent.kind === "aircraft") {
        if (!this.hasActiveRole(ent, "pilot")) return;
        if (this.getModuleEfficiency(ent, "Gun_L") <= 0 && this.getModuleEfficiency(ent, "Gun_R") <= 0) {
          this.events.push({ type: "warn", msg: "Курсовое вооружение уничтожено." });
          return;
        }
      }
      const canLoad = ent.kind !== "vehicle" || ent.autoloader || this.hasActiveRole(ent, "loader");
      ent.reloadLeft = canLoad ? ent.reloadTime : ent.reloadTime * 1.65;
      this.spawnProjectileFromEntity(ent);
      const ammo = this.getActiveAmmo(ent);
      this.events.push({ type: "fire", tick: this.tick, actorId: ent.id, ammoType: ammo.type, pos: { ...ent.pos }, yaw: ent.yaw, turretYaw: ent.turretYaw, gunPitch: ent.gunPitch });
    }
  }

  stepFrame(frameDt) {
    const clampedDt = Math.min(frameDt, 0.1);
    this.accumulator += clampedDt;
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

    for (let i = this.projectiles.length - 1; i >= 0; i--) {
      const p = this.projectiles[i];
      p.flightTime += dt;
      if (p.flightTime >= p.maxFlightTime) {
        this.projectiles.splice(i, 1);
        continue;
      }
      const prevPos = { ...p.pos };
      const curSpeed = this.computeVelocityAtFlightTime(p.ammo, p.flightTime);
      const vLen = Math.hypot(p.vel.x, p.vel.y, p.vel.z) || 1;
      p.vel.x = (p.vel.x / vLen) * curSpeed;
      p.vel.y = (p.vel.y / vLen) * curSpeed - 9.81 * dt * 0.4;
      p.vel.z = (p.vel.z / vLen) * curSpeed;
      p.pos.x += p.vel.x * dt;
      p.pos.y += p.vel.y * dt;
      p.pos.z += p.vel.z * dt;

      const totalLineLen = Math.hypot(p.lineEnd.x - p.lineStart.x, p.lineEnd.y - p.lineStart.y, p.lineEnd.z - p.lineStart.z);
      if (totalLineLen > 1e-6) {
        p.progress = Math.min(1, p.progress + Math.hypot(p.pos.x - prevPos.x, p.pos.y - prevPos.y, p.pos.z - prevPos.z) / totalLineLen);
      }

      let hitTarget = null, hitT = 1.0;
      for (const ent of this.entities.values()) {
        if (!ent.alive || ent.embarkedIn || ent.id === p.ownerId) continue;
        const center = { x: ent.pos.x, y: ent.pos.y + 0.7, z: ent.pos.z };
        const tHit = this.segmentSphereHitT(prevPos, p.pos, center, ent.kind === "infantry" ? 0.9 : 2.3);
        if (tHit !== null && tHit < hitT) {
          hitT = tHit;
          hitTarget = ent;
        }
      }
      if (hitTarget) {
        this.resolveProjectileHit(p, hitTarget, { x: prevPos.x + (p.pos.x - prevPos.x) * hitT, y: prevPos.y + (p.pos.y - prevPos.y) * hitT, z: prevPos.z + (p.pos.z - prevPos.z) * hitT }, null);
        this.projectiles.splice(i, 1);
        continue;
      }
      if (p.pos.y <= 0.0) {
        p.pos.y = 0.0;
        this.resolveProjectileHit(p, null, { ...p.pos }, null);
        this.projectiles.splice(i, 1);
      }
    }

    for (const [id, ent] of Array.from(this.entities.entries())) {
      if (!ent.alive) {
        if (ent.kind === "infantry" && ent.removeAfter !== null) {
          ent.removeAfter -= dt;
          if (ent.removeAfter <= 0) {
            this.entities.delete(id);
            this.events.push({ type: "entity_removed", tick: this.tick, entityId: id });
          }
        }
        continue;
      }
      if (ent.reloadLeft > 0) ent.reloadLeft = Math.max(0, ent.reloadLeft - dt);
      if (ent.repairState?.active) {
        if (Math.abs(ent.currentSpeed) > 0.05) {
          ent.repairState.active = false;
          this.events.push({ type: "warn", msg: "Ремонт прерван из-за движения." });
        } else {
          ent.repairState.timeLeft -= dt;
          if (ent.repairState.timeLeft <= 0) this.finishRepair(ent);
        }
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
      const totalLift = (wingLEff + wingREff) * 0.5;
      const rollAsymmetry = (wingREff - wingLEff) * 1.4;
      const controlAuthority = tailEff > 0 ? tailEff * (leftDestroyed || rightDestroyed ? 0.25 : 1.0) : 0.0;
      player.roll += (((inp.turretRight ? 1 : 0) - (inp.turretLeft ? 1 : 0)) * 1.8 * controlAuthority + rollAsymmetry) * dt;
      player.pitch += ((inp.gunUp ? 1 : 0) - (inp.gunDown ? 1 : 0)) * 1.2 * controlAuthority * dt;
      player.yaw += (turnDir * 0.8 * controlAuthority - Math.sin(player.roll) * 0.9) * dt;
      const liftBalance = totalLift - (leftDestroyed || rightDestroyed ? 0.65 : 0.95);
      const verticalSpeed = Math.sin(player.pitch) * player.currentSpeed + liftBalance * 14.0;
      player.pos.x += Math.sin(player.yaw) * Math.cos(player.pitch) * player.currentSpeed * dt;
      player.pos.z += Math.cos(player.yaw) * Math.cos(player.pitch) * player.currentSpeed * dt;
      player.pos.y = Math.max(0.5, player.pos.y + verticalSpeed * dt);
      if (player.pos.y <= 0.6) this.destroyVehicle(player, "crash");
      return;
    }

    if (player.kind === "vehicle") {
      const hasDriver = this.hasActiveRole(player, "driver");
      const engineEff = this.getModuleEfficiency(player, "Module_Engine");
      const trackLEff = this.getModuleEfficiency(player, "Module_Tracks_L");
      const trackREff = this.getModuleEfficiency(player, "Module_Tracks_R");
      const tracksEff = Math.min(trackLEff, trackREff) === 0 ? 0 : (trackLEff + trackREff) * 0.5;
      const mobilityMult = hasDriver ? engineEff * tracksEff : 0;
      player.currentSpeed = moveDir * player.speed * mobilityMult;
      player.yaw += turnDir * player.turnSpeed * mobilityMult * dt;
      player.pos.x += Math.sin(player.yaw) * player.currentSpeed * dt;
      player.pos.z += Math.cos(player.yaw) * player.currentSpeed * dt;

      const hasGunner = this.hasActiveRole(player, "gunner");
      const turretEff = hasGunner ? this.getModuleEfficiency(player, "Module_TurretDrive") : 0;
      player.turretYaw += ((inp.turretLeft ? 1 : 0) - (inp.turretRight ? 1 : 0)) * player.turretSpeed * turretEff * dt;
      if (hasGunner) {
        player.gunPitch = Math.max(-0.2, Math.min(0.45, player.gunPitch + ((inp.gunUp ? 1 : 0) - (inp.gunDown ? 1 : 0)) * player.gunSpeed * dt));
      }
      for (const pId of player.passengers || []) {
        const inf = this.entities.get(pId);
        if (inf) { inf.pos = { ...player.pos }; inf.yaw = player.yaw; }
      }
    } else if (player.kind === "infantry" && !player.embarkedIn) {
      player.currentSpeed = moveDir * player.speed;
      player.yaw += turnDir * player.turnSpeed * dt;
      player.pos.x += Math.sin(player.yaw) * player.currentSpeed * dt;
      player.pos.z += Math.cos(player.yaw) * player.currentSpeed * dt;
    }
  }

  exportSnapshot() {
    const list = [];
    for (const ent of this.entities.values()) {
      list.push({
        id: ent.id,
        kind: ent.kind,
        unitId: ent.unitId || null,
        team: ent.team,
        alive: ent.alive,
        ammo: ent.ammoList ? this.getActiveAmmo(ent).type : null,
        embarkedIn: ent.embarkedIn || null,
        pos: { ...ent.pos },
        yaw: Number(ent.yaw.toFixed(4)),
        pitch: Number((ent.pitch || 0).toFixed(4)),
        roll: Number((ent.roll || 0).toFixed(4)),
        turretYaw: Number(ent.turretYaw.toFixed(4)),
        gunPitch: Number(ent.gunPitch.toFixed(4)),
        reloadLeft: Number(ent.reloadLeft.toFixed(2)),
        repairActive: Boolean(ent.repairState?.active),
        passengers: ent.passengers ? [...ent.passengers] : [],
      });
    }
    const activeEnt = this.activePlayerId ? this.entities.get(this.activePlayerId) : null;
    return {
      tick: this.tick,
      cameraStatus: this.getCameraStatus(activeEnt),
      entities: list,
      activeProjectiles: this.projectiles.length,
      activeSmokeZones: this.smokeZones.length,
    };
  }

  consumeEvents() {
    const out = this.events.slice();
    this.events.length = 0;
    return out;
  }
}
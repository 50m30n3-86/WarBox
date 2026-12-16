// Детерминированная логика симуляции WarBox (без привязки к Three.js и FPS).

export class Simulation {
  constructor(fixedDt = 1 / 30) {
    this.fixedDt = fixedDt;
    this.accumulator = 0;
    this.tick = 0;
    this.entities = new Map();
    this.events = [];
    this.activePlayerId = null;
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

  loadMission(missionData, vehicleDefsMap, campaignInfantryModels = [], campaignWeaponsMap = new Map()) {
    this.entities.clear();
    this.events = [];
    this.tick = 0;

    for (const spawn of missionData.spawns || []) {
      const kind = spawn.kind || "vehicle";
      const team = spawn.team || "blue";

      if (kind === "infantry") {
        const slotIndex = spawn.infantrySlot ?? 0;
        const infVisual = campaignInfantryModels[slotIndex] || { type: "procedural" };
        const weaponDef = spawn.weaponId ? (campaignWeaponsMap.get(spawn.weaponId) || null) : null;

        const entity = {
          id: spawn.id,
          kind: "infantry",
          team,
          infantrySlot: slotIndex,
          weaponId: spawn.weaponId || null,
          weaponDef,
          visual: infVisual,
          pos: {
            x: spawn.pos?.[0] ?? 0,
            y: spawn.pos?.[1] ?? 0,
            z: spawn.pos?.[2] ?? 0,
          },
          yaw: spawn.yaw ?? 0,
          turretYaw: 0,
          gunPitch: 0,
          speed: spawn.speed ?? 3.2,
          turnSpeed: spawn.turnSpeed ?? 2.5,
          turretSpeed: 0,
          gunSpeed: 0,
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

      const entity = {
        id: spawn.id,
        kind: "vehicle",
        unitId: spawn.unitId,
        team,
        visual: unitDef.visual || { type: "procedural" },
        pos: {
          x: spawn.pos?.[0] ?? 0,
          y: spawn.pos?.[1] ?? 0,
          z: spawn.pos?.[2] ?? 0,
        },
        yaw: spawn.yaw ?? 0,
        turretYaw: 0,
        gunPitch: 0,
        speed: unitDef.stats?.speed ?? 8,
        turnSpeed: unitDef.stats?.turnSpeed ?? 1.8,
        turretSpeed: unitDef.stats?.turretSpeed ?? 1.4,
        gunSpeed: unitDef.stats?.gunSpeed ?? 0.9,
        reloadTime: unitDef.stats?.reloadTime ?? 1.5,
        reloadLeft: 0,
      };

      this.entities.set(entity.id, entity);
      if (spawn.isPlayer) {
        this.activePlayerId = entity.id;
      }
    }
  }

  applyCommand(cmd) {
    const ent = this.entities.get(cmd.actorId);
    if (!ent) return;

    if (cmd.type === "set_input" && cmd.payload) {
      if (cmd.actorId === this.activePlayerId) {
        Object.assign(this.inputState, cmd.payload);
      }
    } else if (cmd.type === "fire") {
      if (ent.reloadLeft <= 0) {
        ent.reloadLeft = ent.reloadTime;
        this.events.push({
          type: "fire",
          tick: this.tick,
          actorId: ent.id,
          pos: { ...ent.pos },
          yaw: ent.yaw,
          turretYaw: ent.turretYaw,
          gunPitch: ent.gunPitch,
        });
      }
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

    for (const ent of this.entities.values()) {
      if (ent.reloadLeft > 0) {
        ent.reloadLeft = Math.max(0, ent.reloadLeft - dt);
      }
    }

    const player = this.activePlayerId ? this.entities.get(this.activePlayerId) : null;
    if (player) {
      const inp = this.inputState;
      const moveDir = (inp.moveFwd ? 1 : 0) - (inp.moveBack ? 1 : 0);
      const turnDir = (inp.turnLeft ? 1 : 0) - (inp.turnRight ? 1 : 0);
      const turretDir = (inp.turretLeft ? 1 : 0) - (inp.turretRight ? 1 : 0);
      const gunDir = (inp.gunUp ? 1 : 0) - (inp.gunDown ? 1 : 0);

      player.yaw += turnDir * player.turnSpeed * dt;
      player.pos.x += Math.sin(player.yaw) * moveDir * player.speed * dt;
      player.pos.z += Math.cos(player.yaw) * moveDir * player.speed * dt;

      if (player.kind === "vehicle") {
        player.turretYaw += turretDir * player.turretSpeed * dt;
        player.gunPitch = Math.max(
          -0.2,
          Math.min(0.45, player.gunPitch + gunDir * player.gunSpeed * dt)
        );
      }
    }
  }

  exportSnapshot() {
    const list = [];
    for (const ent of this.entities.values()) {
      list.push({
        id: ent.id,
        kind: ent.kind,
        unitId: ent.unitId || null,
        weaponId: ent.weaponId || null,
        team: ent.team,
        pos: { ...ent.pos },
        yaw: Number(ent.yaw.toFixed(4)),
        turretYaw: Number(ent.turretYaw.toFixed(4)),
        gunPitch: Number(ent.gunPitch.toFixed(4)),
        reloadLeft: Number(ent.reloadLeft.toFixed(2)),
      });
    }
    return { tick: this.tick, entities: list };
  }

  consumeEvents() {
    const out = this.events.slice();
    this.events.length = 0;
    return out;
  }
}
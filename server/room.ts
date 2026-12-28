import { AGENT_LIST, AGENTS, type AgentId } from '../shared/agents.js';
import {
  DM_SPAWN_POINTS,
  MAP_HALF_D,
  MAP_HALF_W,
  SITE_ZONES,
  SPAWN_POINTS,
  ULT_ORB_POSITIONS,
  WAYPOINT_BY_ID,
  WAYPOINTS,
  clampToMap,
  getSiteAt,
} from '../shared/map.js';
import {
  applySpread,
  hasLineOfSight,
  normalizeVec,
  raycastMap,
  raycastPlayerHitbox,
  resolvePlayerPosition,
} from '../shared/physics.js';
import {
  AGENT_SELECT_TIME,
  BASE_MOVE_SPEED,
  BUY_PHASE_TIME,
  DM_KILL_GOAL,
  EYE_CROUCH_HEIGHT,
  EYE_HEIGHT,
  LIVE_PHASE_TIME,
  POST_ROUND_TIME,
  SPIKE_DEFUSE_TIME,
  SPIKE_FUSE_TIME,
  SPIKE_PLANT_TIME,
  type BuyItemId,
  type C2SMessage,
  type CombatRecord,
  type GameMode,
  type HazardZoneSnapshot,
  type HitZone,
  type IceWallSegment,
  type KillFeedEntry,
  type PlayerSnapshot,
  type ProjectileSnapshot,
  type RoomSettings,
  type RoomSnapshot,
  type RoundPhase,
  type S2CMessage,
  type SmokeSnapshot,
  type SpikeSnapshot,
  type Team,
  type UltOrbSnapshot,
  type Vec3,
} from '../shared/protocol.js';
import { ECONOMY, SHIELD_COSTS, WEAPONS, type WeaponId } from '../shared/weapons.js';
import type { WebSocket } from 'ws';

interface HistFrame {
  t: number;
  x: number;
  y: number;
  z: number;
  crouching: boolean;
}

interface BotMemory {
  targetWpPath: string[];
  goalTag: 'site_a' | 'site_b' | 'mid' | 'def_a' | 'def_b';
  lastRepathAt: number;
  enemyId: string | null;
  reactionReadyAt: number;
  nextShotAt: number;
  strafeDir: number;
  nextStrafeSwapAt: number;
  burstCount: number;
  smokedThisRound: boolean;
  rangeBaseX?: number;
  rangeBaseZ?: number;
  rangeAmp?: number;
  rangePhase?: number;
}

interface DamageEntry {
  dealt: number;
  dealtHead: number;
  dealtBody: number;
  dealtLegs: number;
  received: number;
  receivedHead: number;
  receivedBody: number;
  receivedLegs: number;
}

interface ServerPlayer {
  id: string;
  name: string;
  team: Team;
  agent: AgentId;
  agentLocked: boolean;
  isBot: boolean;
  isTargetDummy?: boolean;
  ws: WebSocket | null;
  connected: boolean;
  ready: boolean;
  alive: boolean;
  hp: number;
  shield: number;
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  yaw: number;
  pitch: number;
  crouching: boolean;
  walking: boolean;
  grounded: boolean;
  interacting: boolean;
  weapon: WeaponId;
  primary: WeaponId | null;
  secondary: WeaponId;
  ammo: Record<WeaponId, number>;
  reserve: Record<WeaponId, number>;
  reloading: boolean;
  reloadEnd: number;
  credits: number;
  kills: number;
  roundKills: number;
  deaths: number;
  assists: number;
  headshots: number;
  plants: number;
  defuses: number;
  hasSpike: boolean;
  charges: { C: number; Q: number; E: number };
  killsTowardSigReset: number;
  ultPoints: number;
  ultActive: boolean;
  ultEndAt: number;
  blindUntil: number;
  blindStrength: number;
  revealedUntil: number;
  slowedUntil: number;
  radarJammedUntil: number;
  healingUntil: number;
  planting: boolean;
  defusing: boolean;
  dashTimer: number;
  lastShotAt: number;
  hitFlashUntil: number;
  respawnAt: number;
  lastBuyPrimaryCost: number;
  lastBuySecondaryCost: number;
  lastBuyShieldCost: number;
  combatLog: Map<string, DamageEntry>;
  damagedBy: Map<string, number>;
  history: HistFrame[];
  bot?: BotMemory;
}

const ALL_WEAPON_IDS = Object.keys(WEAPONS) as WeaponId[];
const BOT_NAMES_ATK = ['KAI', 'NOVA', 'AERO', 'ZED', 'LYRA'];
const BOT_NAMES_DEF = ['AXEL', 'SORA', 'ECHO', 'ORION', 'MIRA'];

function freshAmmo(): Record<WeaponId, number> {
  const out = {} as Record<WeaponId, number>;
  for (const id of ALL_WEAPON_IDS) out[id] = WEAPONS[id].magSize;
  return out;
}

function freshReserve(): Record<WeaponId, number> {
  const out = {} as Record<WeaponId, number>;
  for (const id of ALL_WEAPON_IDS) out[id] = WEAPONS[id].reserveMax;
  return out;
}

function uid(prefix: string): string {
  return `${prefix}_${Math.random().toString(36).slice(2, 9)}`;
}

function findNearestWaypoint(x: number, z: number): string {
  let bestId = WAYPOINTS[0].id;
  let bestD = Infinity;
  for (const w of WAYPOINTS) {
    const d = (w.x - x) ** 2 + (w.z - z) ** 2;
    if (d < bestD) { bestD = d; bestId = w.id; }
  }
  return bestId;
}

function findPath(startId: string, goalId: string): string[] {
  if (startId === goalId) return [goalId];
  const queue = [startId];
  const prev = new Map<string, string | null>([[startId, null]]);
  while (queue.length > 0) {
    const cur = queue.shift()!;
    if (cur === goalId) break;
    const node = WAYPOINT_BY_ID.get(cur);
    if (!node) continue;
    for (const next of node.neighbors) {
      if (!prev.has(next)) { prev.set(next, cur); queue.push(next); }
    }
  }
  if (!prev.has(goalId)) return [goalId];
  const path: string[] = [];
  let c: string | null = goalId;
  while (c) { path.unshift(c); c = prev.get(c) ?? null; }
  if (path.length > 1) path.shift();
  return path;
}

function angleLerp(cur: number, target: number, alpha: number): number {
  let diff = target - cur;
  while (diff > Math.PI) diff -= Math.PI * 2;
  while (diff < -Math.PI) diff += Math.PI * 2;
  return cur + diff * Math.min(1, alpha);
}

export class GameRoom {
  readonly code: string;
  hostId: string;
  phase: RoundPhase = 'lobby';
  round = 0;
  scoreAttack = 0;
  scoreDefense = 0;
  phaseEndsAt = 0;
  halftimeSwapped = false;
  lastRoundWinner: Team | null = null;
  lastRoundReason = '';
  matchWinner: Team | null = null;
  dmWinnerName: string | null = null;

  settings: RoomSettings = {
    mode: 'unrated',
    botFill: true,
    teamSize: 3,
    roundsToWin: 5,
  };

  players = new Map<string, ServerPlayer>();
  smokes: SmokeSnapshot[] = [];
  hazards: HazardZoneSnapshot[] = [];
  projectiles: ProjectileSnapshot[] = [];
  walls: IceWallSegment[] = [];
  ultOrbs: UltOrbSnapshot[] = [];
  killFeed: KillFeedEntry[] = [];
  spike: SpikeSnapshot = {
    state: 'carried',
    carrierId: null,
    x: 0, y: 0, z: 36,
    site: null,
    plantedAt: 0, detonateAt: 0,
    defuseProgress: 0, defuserId: null,
    plantProgress: 0, planterId: null,
  };

  private defuseHalfNotified = false;
  private attackLossStreak = 0;
  private defenseLossStreak = 0;
  private roundTargetSite: 'A' | 'B' = 'A';
  private lastTickAt = Date.now();
  private tickTimer: NodeJS.Timeout | null = null;
  private emptySince: number | null = null;
  private onEmpty: (code: string) => void;
  private snapCounter = 0;
  private lastMollyDmgAt = 0;

  constructor(code: string, hostName: string, hostWs: WebSocket, mode: GameMode, agent: AgentId, onEmpty: (code: string) => void) {
    this.code = code;
    this.onEmpty = onEmpty;
    this.settings.mode = mode;
    if (mode === 'swiftplay') this.settings.roundsToWin = 4;
    if (mode === 'deathmatch') this.settings.teamSize = 4;
    if (mode === 'range') this.settings.teamSize = 1;

    const hostId = uid('p');
    this.hostId = hostId;
    const host = this.createHumanPlayer(hostId, hostName, 'attack', agent, hostWs);
    this.players.set(hostId, host);
    this.resetUltOrbs();
    this.send(hostWs, { type: 'welcome', playerId: hostId, room: this.toSnapshot() });
    this.startLoop();
  }

  private resetUltOrbs() {
    this.ultOrbs = ULT_ORB_POSITIONS.map((o) => ({ ...o, active: true }));
  }

  private createHumanPlayer(id: string, name: string, team: Team, agent: AgentId, ws: WebSocket): ServerPlayer {
    const clean = (name || 'AGENT').trim().toUpperCase().slice(0, 16) || 'AGENT';
    const ag = AGENTS[agent];
    return {
      id, name: clean, team, agent, agentLocked: false, isBot: false, ws,
      connected: true, ready: false, alive: true, hp: 100, shield: 0,
      x: 0, y: 0, z: team === 'attack' ? 36 : -36,
      vx: 0, vy: 0, vz: 0, yaw: team === 'attack' ? 0 : Math.PI, pitch: 0,
      crouching: false, walking: false, grounded: true, interacting: false,
      weapon: 'classic', primary: null, secondary: 'classic',
      ammo: freshAmmo(), reserve: freshReserve(),
      reloading: false, reloadEnd: 0,
      credits: ECONOMY.startCredits,
      kills: 0, roundKills: 0, deaths: 0, assists: 0, headshots: 0, plants: 0, defuses: 0,
      hasSpike: false,
      charges: { C: ag.abilities.C.freeCharges, Q: ag.abilities.Q.freeCharges, E: ag.abilities.E.freeCharges },
      killsTowardSigReset: 0,
      ultPoints: 0, ultActive: false, ultEndAt: 0,
      blindUntil: 0, blindStrength: 0, revealedUntil: 0, slowedUntil: 0, radarJammedUntil: 0, healingUntil: 0,
      planting: false, defusing: false, dashTimer: 0, lastShotAt: 0, hitFlashUntil: 0, respawnAt: 0,
      lastBuyPrimaryCost: 0, lastBuySecondaryCost: 0, lastBuyShieldCost: 0,
      combatLog: new Map(), damagedBy: new Map(), history: [],
    };
  }

  private createBotPlayer(team: Team, idx: number, agent: AgentId, isDummy = false): ServerPlayer {
    const pool = team === 'attack' ? BOT_NAMES_ATK : BOT_NAMES_DEF;
    const id = uid(isDummy ? 'dummy' : 'bot');
    const name = isDummy ? `RANGE BOT ${idx + 1}` : `${pool[idx % pool.length]}·BOT`;
    const ag = AGENTS[agent];
    return {
      id, name, team, agent, agentLocked: true, isBot: true, isTargetDummy: isDummy, ws: null,
      connected: true, ready: true, alive: true, hp: 100, shield: isDummy ? 50 : 0,
      x: 0, y: 0, z: team === 'attack' ? 36 : -36,
      vx: 0, vy: 0, vz: 0, yaw: team === 'attack' ? 0 : Math.PI, pitch: 0,
      crouching: false, walking: false, grounded: true, interacting: false,
      weapon: 'classic', primary: null, secondary: 'classic',
      ammo: freshAmmo(), reserve: freshReserve(),
      reloading: false, reloadEnd: 0,
      credits: ECONOMY.startCredits,
      kills: 0, roundKills: 0, deaths: 0, assists: 0, headshots: 0, plants: 0, defuses: 0,
      hasSpike: false,
      charges: { C: ag.abilities.C.freeCharges, Q: ag.abilities.Q.freeCharges, E: ag.abilities.E.freeCharges },
      killsTowardSigReset: 0,
      ultPoints: 0, ultActive: false, ultEndAt: 0,
      blindUntil: 0, blindStrength: 0, revealedUntil: 0, slowedUntil: 0, radarJammedUntil: 0, healingUntil: 0,
      planting: false, defusing: false, dashTimer: 0, lastShotAt: 0, hitFlashUntil: 0, respawnAt: 0,
      lastBuyPrimaryCost: 0, lastBuySecondaryCost: 0, lastBuyShieldCost: 0,
      combatLog: new Map(), damagedBy: new Map(), history: [],
      bot: {
        targetWpPath: [],
        goalTag: team === 'attack' ? 'site_a' : 'def_a',
        lastRepathAt: 0, enemyId: null, reactionReadyAt: 0, nextShotAt: 0,
        strafeDir: Math.random() > 0.5 ? 1 : -1, nextStrafeSwapAt: 0, burstCount: 0, smokedThisRound: false,
      },
    };
  }

  private startLoop() {
    this.lastTickAt = Date.now();
    this.tickTimer = setInterval(() => this.tick(), 50);
  }

  destroy() {
    if (this.tickTimer) { clearInterval(this.tickTimer); this.tickTimer = null; }
  }

  private send(ws: WebSocket | null, msg: S2CMessage) {
    if (!ws || ws.readyState !== 1) return;
    try { ws.send(JSON.stringify(msg)); } catch {}
  }

  private broadcast(msg: S2CMessage) {
    const raw = JSON.stringify(msg);
    for (const p of this.players.values()) {
      if (p.ws && p.ws.readyState === 1) {
        try { p.ws.send(raw); } catch {}
      }
    }
  }

  getHumans(): ServerPlayer[] {
    return [...this.players.values()].filter((p) => !p.isBot);
  }

  addPlayer(name: string, ws: WebSocket, agent: AgentId = 'zephyr'): string | null {
    const humans = this.getHumans();
    if (humans.length >= 10) return null;
    const attCount = [...this.players.values()].filter((p) => !p.isBot && p.team === 'attack').length;
    const defCount = [...this.players.values()].filter((p) => !p.isBot && p.team === 'defense').length;
    const team: Team = attCount <= defCount ? 'attack' : 'defense';

    const id = uid('p');
    const player = this.createHumanPlayer(id, name, team, agent, ws);
    if (this.phase !== 'lobby' && this.phase !== 'agent_select') {
      const botToReplace = [...this.players.values()].find((p) => p.isBot && p.team === team);
      if (botToReplace) this.players.delete(botToReplace.id);
      if (this.settings.mode !== 'deathmatch' && this.settings.mode !== 'range') {
        player.alive = false;
        player.hp = 0;
        player.credits = 1900;
      }
    }
    this.players.set(id, player);
    this.emptySince = null;
    this.send(ws, { type: 'welcome', playerId: id, room: this.toSnapshot() });
    this.broadcastState();
    return id;
  }

  removePlayer(playerId: string) {
    const p = this.players.get(playerId);
    if (!p) return;
    const wasCarrier = p.hasSpike;
    this.players.delete(playerId);
    if (wasCarrier && this.spike.state === 'carried') this.dropSpike(p.x, p.y, p.z);

    const humans = this.getHumans();
    if (humans.length === 0) { this.emptySince = Date.now(); return; }
    if (this.hostId === playerId) this.hostId = humans[0].id;
    if (this.phase !== 'lobby' && this.settings.botFill && this.settings.mode !== 'range') {
      this.syncBots();
    }
    this.broadcastState();
  }

  private syncBots() {
    for (const [id, p] of this.players.entries()) {
      if (p.isBot) this.players.delete(id);
    }

    if (this.settings.mode === 'range') {
      // Spawn 6 strafing practice range target dummies downrange at varying depths!
      const positions = [
        { x: -10, z: 12, amp: 3.5 },
        { x: -4, z: 9, amp: 2.5 },
        { x: 2, z: 11, amp: 4.0 },
        { x: 8, z: 8, amp: 3.0 },
        { x: -7, z: -2, amp: 5.0 },
        { x: 6, z: -5, amp: 4.5 },
      ];
      positions.forEach((pos, idx) => {
        const d = this.createBotPlayer('defense', idx, AGENT_LIST[idx % AGENT_LIST.length], true);
        d.x = pos.x;
        d.y = 0;
        d.z = pos.z;
        d.yaw = 0;
        d.bot!.rangeBaseX = pos.x;
        d.bot!.rangeBaseZ = pos.z;
        d.bot!.rangeAmp = pos.amp;
        d.bot!.rangePhase = idx * 1.1;
        this.players.set(d.id, d);
      });
      return;
    }

    if (!this.settings.botFill) return;

    for (const team of ['attack', 'defense'] as Team[]) {
      const teamPlayers = [...this.players.values()].filter((p) => p.team === team);
      const humanCount = teamPlayers.filter((p) => !p.isBot).length;
      const usedAgents = new Set(teamPlayers.map((p) => p.agent));
      const desiredBots = Math.max(0, this.settings.teamSize - humanCount);

      let bIdx = 0;
      for (let i = 0; i < desiredBots; i++) {
        const pick = AGENT_LIST.find((a) => !usedAgents.has(a)) ?? AGENT_LIST[i % AGENT_LIST.length];
        usedAgents.add(pick);
        const b = this.createBotPlayer(team, bIdx++, pick, false);
        this.players.set(b.id, b);
      }
    }
  }

  enterAgentSelect() {
    if (this.settings.mode === 'range') {
      this.startMatch();
      return;
    }
    this.phase = 'agent_select';
    this.phaseEndsAt = Date.now() + AGENT_SELECT_TIME * 1000;
    for (const p of this.players.values()) {
      p.agentLocked = p.isBot;
    }
    this.syncBots();
    this.broadcastState();
  }

  startMatch() {
    this.round = 0;
    this.scoreAttack = 0;
    this.scoreDefense = 0;
    this.halftimeSwapped = false;
    this.lastRoundWinner = null;
    this.lastRoundReason = '';
    this.matchWinner = null;
    this.dmWinnerName = null;
    this.attackLossStreak = 0;
    this.defenseLossStreak = 0;
    this.killFeed = [];
    this.smokes = [];
    this.hazards = [];
    this.projectiles = [];
    this.walls = [];

    this.syncBots();

    for (const p of this.players.values()) {
      p.kills = 0;
      p.roundKills = 0;
      p.deaths = 0;
      p.assists = 0;
      p.headshots = 0;
      p.plants = 0;
      p.defuses = 0;
      p.ultPoints = this.settings.mode === 'range' ? AGENTS[p.agent].ultPoints : 0;
      p.ultActive = false;
      p.ultEndAt = 0;
      p.credits = this.settings.mode === 'swiftplay' ? ECONOMY.swiftStartCredits : this.settings.mode === 'deathmatch' || this.settings.mode === 'range' ? ECONOMY.maxCredits : ECONOMY.startCredits;
      p.primary = this.settings.mode === 'deathmatch' || this.settings.mode === 'range' ? 'vandal' : null;
      p.secondary = this.settings.mode === 'deathmatch' || this.settings.mode === 'range' ? 'ghost' : 'classic';
      p.weapon = p.primary ?? p.secondary;
      p.shield = this.settings.mode === 'deathmatch' || this.settings.mode === 'range' ? 50 : 0;
      p.ammo = freshAmmo();
      p.reserve = freshReserve();
      this.resetChargesForAgent(p, true);
      p.alive = true;
      p.hp = 100;
      p.combatLog.clear();
    }

    if (this.settings.mode === 'range') {
      this.phase = 'live';
      this.phaseEndsAt = Date.now() + 3600 * 1000;
      this.resetUltOrbs();
      for (const p of this.getHumans()) {
        p.x = 0; p.y = 0; p.z = 26; p.yaw = 0; p.pitch = 0;
      }
      this.broadcast({ type: 'round_event', kind: 'round_start', text: 'PRACTICE RANGE' });
      this.broadcastState();
      return;
    }

    if (this.settings.mode === 'deathmatch') {
      this.phase = 'live';
      this.phaseEndsAt = Date.now() + 360 * 1000;
      this.resetUltOrbs();
      let idx = 0;
      for (const p of this.players.values()) {
        const sp = DM_SPAWN_POINTS[idx++ % DM_SPAWN_POINTS.length];
        p.x = sp.x; p.y = sp.y; p.z = sp.z;
        p.yaw = sp.z > 0 ? 0 : Math.PI;
        if (p.isBot) { p.primary = Math.random() > 0.4 ? 'vandal' : 'phantom'; p.weapon = p.primary; p.shield = 50; }
      }
      this.broadcast({ type: 'round_event', kind: 'round_start', text: 'DEATHMATCH — FIRST TO 20 KILLS' });
      this.broadcastState();
      return;
    }

    this.startRound(true);
  }

  private resetChargesForAgent(p: ServerPlayer, fullReset: boolean) {
    const ag = AGENTS[p.agent];
    if (fullReset) {
      p.charges = {
        C: ag.abilities.C.freeCharges,
        Q: ag.abilities.Q.freeCharges,
        E: ag.abilities.E.freeCharges,
      };
    } else {
      p.charges.C = Math.max(p.charges.C, ag.abilities.C.freeCharges);
      p.charges.Q = Math.max(p.charges.Q, ag.abilities.Q.freeCharges);
      p.charges.E = Math.max(p.charges.E, ag.abilities.E.freeCharges);
    }
    p.killsTowardSigReset = 0;
  }

  handleMessage(playerId: string, msg: C2SMessage) {
    const p = this.players.get(playerId);
    if (!p) return;

    switch (msg.type) {
      case 'update_settings': {
        if (playerId !== this.hostId || this.phase !== 'lobby') return;
        if (msg.settings.mode) {
          this.settings.mode = msg.settings.mode;
          if (msg.settings.mode === 'swiftplay') this.settings.roundsToWin = 4;
          else if (msg.settings.mode === 'unrated') this.settings.roundsToWin = 5;
          else if (msg.settings.mode === 'range') this.settings.teamSize = 1;
        }
        if (typeof msg.settings.botFill === 'boolean') this.settings.botFill = msg.settings.botFill;
        if (typeof msg.settings.teamSize === 'number') this.settings.teamSize = Math.max(1, Math.min(5, Math.round(msg.settings.teamSize)));
        if (typeof msg.settings.roundsToWin === 'number') this.settings.roundsToWin = msg.settings.roundsToWin;
        this.broadcastState();
        break;
      }

      case 'switch_team': {
        if (this.phase !== 'lobby') return;
        p.team = msg.team;
        this.broadcastState();
        break;
      }

      case 'enter_agent_select': {
        if (playerId !== this.hostId || this.phase !== 'lobby') return;
        this.enterAgentSelect();
        break;
      }

      case 'select_agent': {
        if (!AGENTS[msg.agent]) return;
        if (this.phase !== 'lobby' && this.phase !== 'agent_select') return;
        p.agent = msg.agent;
        this.resetChargesForAgent(p, true);
        if (msg.lock && this.phase === 'agent_select') {
          p.agentLocked = true;
          const humans = this.getHumans();
          if (humans.length > 0 && humans.every((h) => h.agentLocked)) {
            this.startMatch();
            return;
          }
        }
        this.broadcastState();
        break;
      }

      case 'start_match': {
        if (playerId !== this.hostId && !this.players.get(this.hostId)?.isBot) return;
        if (this.phase !== 'lobby' && this.phase !== 'agent_select') return;
        this.startMatch();
        break;
      }

      case 'rematch': {
        if (this.phase !== 'ended') return;
        this.startMatch();
        break;
      }

      case 'back_to_lobby': {
        this.phase = 'lobby';
        this.smokes = [];
        this.hazards = [];
        this.projectiles = [];
        this.walls = [];
        for (const [id, pl] of this.players.entries()) {
          if (pl.isBot) this.players.delete(id);
          else {
            pl.alive = true; pl.hp = 100; pl.shield = 0; pl.ready = false; pl.agentLocked = false;
            pl.kills = 0; pl.deaths = 0; pl.assists = 0; pl.plants = 0; pl.defuses = 0; pl.ultPoints = 0;
          }
        }
        this.broadcastState();
        break;
      }

      case 'ready_buy': {
        if (this.phase !== 'buy') return;
        p.ready = true;
        const humans = this.getHumans();
        if (humans.length > 0 && humans.every((h) => h.ready)) this.enterLivePhase();
        else this.broadcastState();
        break;
      }

      case 'input': {
        if (!p.alive || this.phase === 'lobby' || this.phase === 'agent_select' || this.phase === 'ended') return;
        const clamped = clampToMap(msg.x, msg.z, 1.0);
        const res = resolvePlayerPosition(clamped.x, Math.max(0, Math.min(12, msg.y)), clamped.z, msg.crouching, this.phase === 'buy', this.walls);
        p.x = res.x; p.y = res.y; p.z = res.z;
        p.vx = msg.vx; p.vy = msg.vy; p.vz = msg.vz;
        p.yaw = msg.yaw;
        p.pitch = Math.max(-Math.PI * 0.48, Math.min(Math.PI * 0.48, msg.pitch));
        p.crouching = !!msg.crouching;
        p.walking = !!msg.walking;
        p.grounded = !!msg.grounded;
        p.interacting = !!msg.interacting;
        break;
      }

      case 'switch_weapon': {
        if (!p.alive) return;
        const valid =
          msg.weapon === 'knife' ||
          msg.weapon === p.secondary ||
          (p.primary && msg.weapon === p.primary) ||
          (msg.weapon === 'stormblade' && p.ultActive);
        if (valid && p.weapon !== msg.weapon) {
          p.weapon = msg.weapon;
          p.reloading = false;
        }
        break;
      }

      case 'reload': {
        this.startReload(p);
        break;
      }

      case 'shoot': {
        this.handleShoot(p, msg.origin, msg.dir, msg.weapon, !!msg.altFire, !!msg.ads, msg.spread, msg.clientTime);
        break;
      }

      case 'buy': {
        this.handleBuy(p, msg.item);
        break;
      }

      case 'sell': {
        this.handleSell(p, msg.item);
        break;
      }

      case 'cast_ability': {
        this.handleAbility(p, msg.slot, msg.origin, msg.dir, msg.target, msg.moveDirX ?? 0, msg.moveDirZ ?? 0, !!msg.alt);
        break;
      }
    }
  }

  private startRound(isPistolReset: boolean) {
    this.phase = 'buy';
    this.phaseEndsAt = Date.now() + BUY_PHASE_TIME * 1000;
    this.smokes = [];
    this.hazards = [];
    this.projectiles = [];
    this.walls = [];
    this.defuseHalfNotified = false;
    this.roundTargetSite = Math.random() > 0.5 ? 'A' : 'B';
    this.resetUltOrbs();

    const startCred = this.settings.mode === 'swiftplay' ? ECONOMY.swiftStartCredits : ECONOMY.startCredits;
    const attList: ServerPlayer[] = [];
    const defList: ServerPlayer[] = [];
    for (const p of this.players.values()) {
      if (p.team === 'attack') attList.push(p);
      else defList.push(p);
    }

    const resetTeam = (list: ServerPlayer[], team: Team) => {
      const spawns = SPAWN_POINTS[team];
      list.forEach((p, idx) => {
        const sp = spawns[idx % spawns.length];
        const wasAlive = p.alive && !isPistolReset;
        p.alive = true; p.hp = 100; p.ready = p.isBot;
        p.x = sp.x; p.y = sp.y; p.z = sp.z;
        p.vx = 0; p.vy = 0; p.vz = 0;
        p.yaw = team === 'attack' ? 0 : Math.PI; p.pitch = 0;
        p.crouching = false; p.walking = false; p.grounded = true; p.interacting = false;
        p.reloading = false; p.roundKills = 0;
        p.blindUntil = 0; p.blindStrength = 0; p.revealedUntil = 0; p.slowedUntil = 0; p.radarJammedUntil = 0; p.healingUntil = 0;
        p.planting = false; p.defusing = false; p.dashTimer = 0; p.hasSpike = false;
        p.ultActive = false; p.ultEndAt = 0;
        p.damagedBy.clear(); p.combatLog.clear(); p.history = [];

        if (!wasAlive || isPistolReset) {
          p.primary = null;
          p.secondary = 'classic';
          p.shield = 0;
          p.lastBuyPrimaryCost = 0;
          p.lastBuySecondaryCost = 0;
          p.lastBuyShieldCost = 0;
          if (isPistolReset) p.credits = startCred;
        }
        p.weapon = p.primary ?? p.secondary;
        p.ammo = freshAmmo();
        p.reserve = freshReserve();
        this.resetChargesForAgent(p, isPistolReset);

        if (p.isBot && p.bot) {
          p.bot.smokedThisRound = false;
          p.bot.enemyId = null;
          p.bot.burstCount = 0;
          p.bot.targetWpPath = [];
          p.bot.lastRepathAt = 0;
          if (team === 'attack') p.bot.goalTag = this.roundTargetSite === 'A' ? 'site_a' : 'site_b';
          else {
            const roles: BotMemory['goalTag'][] = ['def_a', 'def_b', 'mid', 'def_a', 'def_b'];
            p.bot.goalTag = roles[idx % roles.length];
          }
          this.botBuy(p, isPistolReset);
        }
      });
    };

    resetTeam(attList, 'attack');
    resetTeam(defList, 'defense');

    const carrier = attList.find((p) => !p.isBot) ?? attList[0];
    if (carrier) {
      carrier.hasSpike = true;
      this.spike = {
        state: 'carried', carrierId: carrier.id, x: carrier.x, y: carrier.y, z: carrier.z,
        site: null, plantedAt: 0, detonateAt: 0, defuseProgress: 0, defuserId: null, plantProgress: 0, planterId: null,
      };
    }

    this.round += 1;
    this.broadcast({ type: 'round_event', kind: 'buy_start' });
    this.broadcastState();
  }

  private enterLivePhase() {
    this.phase = 'live';
    this.phaseEndsAt = Date.now() + LIVE_PHASE_TIME * 1000;
    this.broadcast({ type: 'round_event', kind: 'round_start' });
    this.broadcastState();
  }

  private endRound(winner: Team, reason: string) {
    if (this.phase === 'post' || this.phase === 'ended') return;
    this.phase = 'post';
    this.phaseEndsAt = Date.now() + POST_ROUND_TIME * 1000;
    this.lastRoundWinner = winner;
    this.lastRoundReason = reason;

    if (winner === 'attack') {
      this.scoreAttack += 1;
      this.attackLossStreak = 0;
      this.defenseLossStreak = Math.min(2, this.defenseLossStreak + 1);
    } else {
      this.scoreDefense += 1;
      this.defenseLossStreak = 0;
      this.attackLossStreak = Math.min(2, this.attackLossStreak + 1);
    }

    for (const p of this.players.values()) {
      const won = p.team === winner;
      const bonus = won
        ? ECONOMY.winReward
        : ECONOMY.lossBase + ECONOMY.lossStreakBonus * (p.team === 'attack' ? this.attackLossStreak : this.defenseLossStreak);
      p.credits = Math.min(ECONOMY.maxCredits, p.credits + bonus + (this.settings.mode === 'swiftplay' ? 600 : 0));
      p.planting = false;
      p.defusing = false;
      p.lastBuyPrimaryCost = 0;
      p.lastBuySecondaryCost = 0;
      p.lastBuyShieldCost = 0;
      this.sendCombatReport(p);
    }

    if (this.scoreAttack >= this.settings.roundsToWin || this.scoreDefense >= this.settings.roundsToWin) {
      this.phase = 'ended';
      this.matchWinner = this.scoreAttack >= this.settings.roundsToWin ? 'attack' : 'defense';
      this.broadcast({ type: 'round_event', kind: 'match_end', winner: this.matchWinner, reason });
    } else {
      this.broadcast({ type: 'round_event', kind: 'round_end', winner, reason });
    }
    this.broadcastState();
  }

  private handleBuy(p: ServerPlayer, item: BuyItemId) {
    const canBuyFree = this.settings.mode === 'deathmatch' || this.settings.mode === 'range';
    if (!canBuyFree && (this.phase !== 'buy' || !p.alive)) return;

    const spend = (cost: number): boolean => {
      if (canBuyFree) return true;
      if (p.credits < cost) return false;
      p.credits -= cost;
      return true;
    };

    const ag = AGENTS[p.agent];
    const buyWeapon = (id: WeaponId) => {
      const def = WEAPONS[id];
      if (def.slot === 1) {
        if (p.primary === id) return;
        const refund = canBuyFree ? 0 : p.lastBuyPrimaryCost;
        if (!canBuyFree && p.credits + refund < def.cost) return;
        p.credits = Math.min(ECONOMY.maxCredits, p.credits + refund - (canBuyFree ? 0 : def.cost));
        p.lastBuyPrimaryCost = canBuyFree ? 0 : def.cost;
        p.primary = id;
        p.weapon = id;
      } else if (def.slot === 2) {
        if (p.secondary === id) return;
        const refund = canBuyFree ? 0 : p.lastBuySecondaryCost;
        if (!canBuyFree && p.credits + refund < def.cost) return;
        p.credits = Math.min(ECONOMY.maxCredits, p.credits + refund - (canBuyFree ? 0 : def.cost));
        p.lastBuySecondaryCost = canBuyFree ? 0 : def.cost;
        p.secondary = id;
        p.weapon = id;
      }
      p.ammo[id] = def.magSize;
      p.reserve[id] = def.reserveMax;
    };

    switch (item) {
      case 'classic':
      case 'ghost':
      case 'sheriff':
      case 'spectre':
      case 'judge':
      case 'bulldog':
      case 'phantom':
      case 'vandal':
      case 'marshal':
      case 'operator':
      case 'odin':
        buyWeapon(item);
        break;
      case 'light_shield':
        if (p.shield < 25 && spend(SHIELD_COSTS.light.cost - p.lastBuyShieldCost)) {
          p.shield = 25;
          p.lastBuyShieldCost = canBuyFree ? 0 : SHIELD_COSTS.light.cost;
        }
        break;
      case 'heavy_shield':
        if (p.shield < 50 && spend(SHIELD_COSTS.heavy.cost - p.lastBuyShieldCost)) {
          p.shield = 50;
          p.lastBuyShieldCost = canBuyFree ? 0 : SHIELD_COSTS.heavy.cost;
        }
        break;
      case 'charge_C':
        if (p.charges.C < ag.abilities.C.maxCharges && spend(ag.abilities.C.cost)) p.charges.C += 1;
        break;
      case 'charge_Q':
        if (p.charges.Q < ag.abilities.Q.maxCharges && spend(ag.abilities.Q.cost)) p.charges.Q += 1;
        break;
      case 'charge_E':
        if (p.charges.E < ag.abilities.E.maxCharges && spend(ag.abilities.E.cost)) p.charges.E += 1;
        break;
      case 'full_buy':
        if (p.credits >= 2900) buyWeapon('vandal');
        else if (p.credits >= 2050) buyWeapon('bulldog');
        else if (p.credits >= 1600) buyWeapon('spectre');
        if (p.shield < 50 && p.credits >= 1000) {
          p.credits -= 1000; p.shield = 50; p.lastBuyShieldCost = 1000;
        } else if (p.shield < 25 && p.credits >= 400) {
          p.credits -= 400; p.shield = 25; p.lastBuyShieldCost = 400;
        }
        for (const slot of ['C', 'Q', 'E'] as const) {
          while (p.charges[slot] < ag.abilities[slot].maxCharges && p.credits >= ag.abilities[slot].cost && ag.abilities[slot].cost > 0) {
            p.credits -= ag.abilities[slot].cost; p.charges[slot] += 1;
          }
        }
        break;
      case 'eco':
        if (p.shield < 25 && spend(SHIELD_COSTS.light.cost)) { p.shield = 25; p.lastBuyShieldCost = 400; }
        break;
    }
    this.send(p.ws, { type: 'sfx', kind: 'buy', playerId: p.id });
    this.broadcastState();
  }

  private handleSell(p: ServerPlayer, item: 'primary' | 'secondary' | 'shield' | 'charge_C' | 'charge_Q' | 'charge_E') {
    if (this.phase !== 'buy' || !p.alive) return;
    const ag = AGENTS[p.agent];
    if (item === 'primary' && p.primary && p.lastBuyPrimaryCost > 0) {
      p.credits = Math.min(ECONOMY.maxCredits, p.credits + p.lastBuyPrimaryCost);
      p.lastBuyPrimaryCost = 0; p.primary = null; p.weapon = p.secondary;
    } else if (item === 'secondary' && p.secondary !== 'classic' && p.lastBuySecondaryCost > 0) {
      p.credits = Math.min(ECONOMY.maxCredits, p.credits + p.lastBuySecondaryCost);
      p.lastBuySecondaryCost = 0; p.secondary = 'classic';
      if (p.weapon !== p.primary) p.weapon = 'classic';
    } else if (item === 'shield' && p.lastBuyShieldCost > 0) {
      p.credits = Math.min(ECONOMY.maxCredits, p.credits + p.lastBuyShieldCost);
      p.lastBuyShieldCost = 0; p.shield = 0;
    } else if (item === 'charge_C' && p.charges.C > ag.abilities.C.freeCharges) {
      p.charges.C -= 1; p.credits = Math.min(ECONOMY.maxCredits, p.credits + ag.abilities.C.cost);
    } else if (item === 'charge_Q' && p.charges.Q > ag.abilities.Q.freeCharges) {
      p.charges.Q -= 1; p.credits = Math.min(ECONOMY.maxCredits, p.credits + ag.abilities.Q.cost);
    } else if (item === 'charge_E' && p.charges.E > ag.abilities.E.freeCharges) {
      p.charges.E -= 1; p.credits = Math.min(ECONOMY.maxCredits, p.credits + ag.abilities.E.cost);
    }
    this.send(p.ws, { type: 'sfx', kind: 'sell', playerId: p.id });
    this.broadcastState();
  }

  private botBuy(bot: ServerPlayer, isPistol: boolean) {
    if (isPistol) {
      if (bot.credits >= 500) { bot.credits -= 500; bot.secondary = 'ghost'; bot.weapon = 'ghost'; }
      else if (bot.credits >= 400) { bot.credits -= 400; bot.shield = 25; }
      return;
    }
    if (bot.credits >= 3900) {
      const gun: WeaponId = Math.random() > 0.45 ? 'vandal' : 'phantom';
      if (bot.primary !== gun) { bot.credits -= 2900; bot.primary = gun; bot.weapon = gun; }
      if (bot.shield < 50 && bot.credits >= 1000) { bot.credits -= 1000; bot.shield = 50; }
    } else if (bot.credits >= 2000 && !bot.primary) {
      bot.credits -= 1600; bot.primary = 'spectre'; bot.weapon = 'spectre';
      if (bot.shield < 25 && bot.credits >= 400) { bot.credits -= 400; bot.shield = 25; }
    }
  }

  private addUltPoint(p: ServerPlayer, amt = 1) {
    if (this.settings.mode === 'range' || p.isTargetDummy) return;
    const req = AGENTS[p.agent].ultPoints;
    const wasReady = p.ultPoints >= req;
    p.ultPoints = Math.min(req, p.ultPoints + amt);
    if (!wasReady && p.ultPoints >= req) {
      this.send(p.ws, { type: 'sfx', kind: 'ult_ready', playerId: p.id });
    }
  }

  private handleAbility(
    p: ServerPlayer,
    slot: 'C' | 'Q' | 'E' | 'X',
    origin: Vec3,
    dir: Vec3,
    target: Vec3 | undefined,
    moveDirX: number,
    moveDirZ: number,
    _alt: boolean
  ) {
    if (!p.alive || (this.phase !== 'live' && this.phase !== 'post')) return;
    const ag = AGENTS[p.agent];
    const isRange = this.settings.mode === 'range';
    const now = Date.now();
    const nDir = normalizeVec(dir);
    const eye: Vec3 = { x: p.x, y: p.y + (p.crouching ? EYE_CROUCH_HEIGHT : EYE_HEIGHT), z: p.z };

    if (slot === 'X') {
      if (!isRange && p.ultPoints < ag.ultPoints) return;
      if (!isRange) p.ultPoints = 0;

      if (p.agent === 'zephyr') {
        // STORM BLADES: Equip 5 pinpoint throwing knives!
        p.ultActive = true;
        p.ultEndAt = now + 35000;
        p.ammo.stormblade = 5;
        p.weapon = 'stormblade';
        this.broadcast({ type: 'round_event', kind: 'orb_picked', text: `${p.name} — STORM BLADES!` });
      } else if (p.agent === 'umbra') {
        // ECLIPSE: Long teleport + radar jam enemies
        const hit = raycastMap(eye, nDir, 45, this.walls);
        const dest = hit ? { x: hit.point.x - nDir.x * 1.2, y: 0, z: hit.point.z - nDir.z * 1.2 } : { x: p.x + nDir.x * 26, y: 0, z: p.z + nDir.z * 26 };
        const clamped = clampToMap(dest.x, dest.z, 1.5);
        const res = resolvePlayerPosition(clamped.x, 0, clamped.z, false, false, this.walls);
        const from = { x: p.x, y: p.y, z: p.z };
        p.x = res.x; p.y = res.floorY; p.z = res.z;
        for (const en of this.players.values()) {
          if (en.team !== p.team) en.radarJammedUntil = now + 6500;
        }
        this.broadcast({ type: 'teleport_event', playerId: p.id, from, to: { x: p.x, y: p.y, z: p.z }, color: 0x8e64ff });
        this.broadcast({ type: 'sfx', kind: 'eclipse', playerId: p.id });
      } else if (p.agent === 'solar') {
        // ORBITAL FURY: Piercing massive solar beam
        const end = { x: eye.x + nDir.x * 46, y: eye.y + nDir.y * 46, z: eye.z + nDir.z * 46 };
        this.broadcast({ type: 'beam_event', ownerId: p.id, from: eye, to: end, color: 0xff8c3a });
        this.broadcast({ type: 'sfx', kind: 'molly', playerId: p.id });
        for (const t of this.players.values()) {
          if (!t.alive || t.id === p.id || (t.team === p.team && this.settings.mode !== 'deathmatch')) continue;
          const dx = t.x - eye.x; const dy = t.y + 1.0 - eye.y; const dz = t.z - eye.z;
          const proj = dx * nDir.x + dy * nDir.y + dz * nDir.z;
          if (proj < 0 || proj > 46) continue;
          const px = eye.x + nDir.x * proj - t.x;
          const py = eye.y + nDir.y * proj - (t.y + 1.0);
          const pz = eye.z + nDir.z * proj - t.z;
          if (Math.hypot(px, py, pz) < 2.2) {
            this.applyDamage(t, p, 140, 'body', 'ability');
          }
        }
      } else if (p.agent === 'bastion') {
        // SECOND WIND: Revive nearest fallen teammate
        const fallen = [...this.players.values()].find((a) => a.team === p.team && !a.alive && a.id !== p.id);
        if (fallen) {
          fallen.alive = true; fallen.hp = 100; fallen.shield = 0;
          const res = resolvePlayerPosition(p.x + nDir.x * 2.0, p.y, p.z + nDir.z * 2.0, false, false, this.walls);
          fallen.x = res.x; fallen.y = res.floorY; fallen.z = res.z;
          this.broadcast({ type: 'round_event', kind: 'revive', text: `${fallen.name} REVIVED!` });
          this.broadcast({ type: 'sfx', kind: 'revive', playerId: p.id });
        } else {
          // If nobody dead, full heal + overcharge refund!
          p.hp = 100;
          p.ultPoints = Math.min(ag.ultPoints - 2, p.ultPoints + ag.ultPoints - 2);
          this.broadcast({ type: 'sfx', kind: 'heal', playerId: p.id });
        }
      }
      this.broadcastState();
      return;
    }

    // Regular C / Q / E charges
    if (!isRange && p.charges[slot] <= 0) return;
    if (!isRange) p.charges[slot] -= 1;

    // Dispatch by Agent + Slot
    if (p.agent === 'zephyr') {
      if (slot === 'C') {
        // Cloudburst short smoke (4.8s)
        const hit = raycastMap(eye, nDir, 30, this.walls);
        const pos = target ?? (hit ? hit.point : { x: eye.x + nDir.x * 16, y: 0, z: eye.z + nDir.z * 16 });
        this.deploySmoke(p.team, pos.x, 0, pos.z, 3.8, 4.8, 0xcbefff);
      } else if (slot === 'Q') {
        // Updraft vertical boost
        this.broadcast({ type: 'updraft_event', playerId: p.id, vy: 11.8 });
        this.broadcast({ type: 'dash_event', playerId: p.id, x: p.x, y: p.y + 0.4, z: p.z, dirX: 0, dirZ: 1, color: 0x5ce1ff });
      } else if (slot === 'E') {
        // Tailwind dash
        p.dashTimer = 0.25;
        const l = Math.hypot(moveDirX, moveDirZ) || 1;
        this.broadcast({ type: 'dash_event', playerId: p.id, x: p.x, y: p.y + 0.9, z: p.z, dirX: moveDirX / l, dirZ: moveDirZ / l, color: 0x5ce1ff });
      }
    } else if (p.agent === 'umbra') {
      if (slot === 'C') {
        // Shroud Step short teleport (up to 16m)
        const hit = raycastMap(eye, nDir, 16, this.walls);
        const dest = hit ? { x: hit.point.x - nDir.x * 0.9, y: 0, z: hit.point.z - nDir.z * 0.9 } : { x: p.x + nDir.x * 13, y: 0, z: p.z + nDir.z * 13 };
        const clamped = clampToMap(dest.x, dest.z, 1.3);
        const res = resolvePlayerPosition(clamped.x, p.y, clamped.z, false, false, this.walls);
        const from = { x: p.x, y: p.y, z: p.z };
        p.x = res.x; p.y = res.floorY; p.z = res.z;
        this.broadcast({ type: 'teleport_event', playerId: p.id, from, to: { x: p.x, y: p.y, z: p.z }, color: 0x8e64ff });
      } else if (slot === 'Q') {
        // Paranoia piercing shadow wave (goes through walls!)
        this.projectiles.push({
          id: uid('para'), kind: 'paranoia', ownerId: p.id, team: p.team,
          x: eye.x + nDir.x * 0.8, y: eye.y, z: eye.z + nDir.z * 0.8,
          vx: nDir.x * 20, vy: nDir.y * 10, vz: nDir.z * 20,
          detonateAt: now + 1350,
        });
      } else if (slot === 'E') {
        // Dark Cover long smoke (14s)
        const hit = raycastMap(eye, nDir, 44, this.walls);
        const pos = target ?? (hit ? hit.point : { x: eye.x + nDir.x * 24, y: 0, z: eye.z + nDir.z * 24 });
        this.deploySmoke(p.team, pos.x, 0, pos.z, 4.5, 14.0, 0x2d2052);
      }
    } else if (p.agent === 'solar') {
      if (slot === 'C') {
        // Curve Flash orb
        this.spawnProjectile(p, 'flash', origin, nDir, 23, 2.2, 0.65);
      } else if (slot === 'Q') {
        // Ember Pool molly
        this.spawnProjectile(p, 'molly', origin, nDir, 20, 4.2, 2.2);
      } else if (slot === 'E') {
        // Recon Bolt sonar dart
        this.spawnProjectile(p, 'recon', origin, nDir, 30, 2.5, 8.0);
        this.broadcast({ type: 'sfx', kind: 'recon', playerId: p.id });
      }
    } else if (p.agent === 'bastion') {
      if (slot === 'C') {
        // Crystal Wall (4 breakable solid segments perpendicular to aim!)
        const hit = raycastMap(eye, nDir, 14, this.walls);
        const base = hit && hit.t < 11 ? hit.point : { x: p.x + nDir.x * 6, y: 0, z: p.z + nDir.z * 6 };
        const perpX = -nDir.z;
        const perpZ = nDir.x;
        const wideX = Math.abs(perpX) >= Math.abs(perpZ);
        const wallId = uid('cw');
        for (let i = -1.5; i <= 1.5; i += 1) {
          const sx = base.x + perpX * i * 2.1;
          const sz = base.z + perpZ * i * 2.1;
          this.walls.push({
            id: `${wallId}_${i}`, wallId,
            x: sx, y: 0, z: sz,
            w: wideX ? 2.0 : 0.75,
            h: 3.1,
            d: wideX ? 0.75 : 2.0,
            hp: 400, maxHp: 400,
            expiresAt: now + 26000,
            team: p.team,
          });
        }
        this.broadcast({ type: 'sfx', kind: 'wall', playerId: p.id });
      } else if (slot === 'Q') {
        // Frost Slow Orb
        this.spawnProjectile(p, 'slow', origin, nDir, 21, 3.8, 2.2);
      } else if (slot === 'E') {
        // Vital Mend heal (self or injured ally!)
        const ally = [...this.players.values()].find(
          (a) => a.team === p.team && a.alive && a.id !== p.id && a.hp < 100 && Math.hypot(a.x - p.x, a.z - p.z) < 15
        );
        const recipient = ally ?? p;
        recipient.hp = Math.min(100, recipient.hp + 70);
        recipient.healingUntil = now + 2200;
        this.broadcast({ type: 'sfx', kind: 'heal', playerId: p.id });
      }
    }
    this.broadcastState();
  }

  private spawnProjectile(p: ServerPlayer, kind: ProjectileSnapshot['kind'], origin: Vec3, dir: Vec3, speed: number, lift: number, fuseSec: number) {
    const eyeY = p.y + (p.crouching ? EYE_CROUCH_HEIGHT : EYE_HEIGHT);
    this.projectiles.push({
      id: uid(kind),
      kind,
      ownerId: p.id,
      team: p.team,
      x: p.x + dir.x * 0.65 || origin.x,
      y: eyeY + dir.y * 0.35,
      z: p.z + dir.z * 0.65 || origin.z,
      vx: dir.x * speed,
      vy: dir.y * speed + lift,
      vz: dir.z * speed,
      detonateAt: Date.now() + fuseSec * 1000,
      pulsesLeft: kind === 'recon' ? 3 : undefined,
      nextPulseAt: kind === 'recon' ? Date.now() + 99999 : undefined,
    });
  }

  private deploySmoke(team: Team, tx: number, ty: number, tz: number, radius: number, duration: number, color: number) {
    const clamped = clampToMap(tx, tz, 2.5);
    const now = Date.now();
    const smoke: SmokeSnapshot = {
      id: uid('smk'),
      x: clamped.x, y: Math.max(0, Math.min(2.5, ty)), z: clamped.z,
      radius, createdAt: now, expiresAt: now + duration * 1000, team, color,
    };
    this.smokes.push(smoke);
    this.broadcast({ type: 'smoke_deploy', smoke });
  }

  private startReload(p: ServerPlayer) {
    if (!p.alive || p.reloading) return;
    const def = WEAPONS[p.weapon];
    if (def.magSize === 0 || def.category === 'ult') return;
    if (p.ammo[p.weapon] >= def.magSize) return;
    if (this.settings.mode !== 'range' && p.reserve[p.weapon] <= 0) return;
    p.reloading = true;
    p.reloadEnd = Date.now() + def.reloadTime * 1000;
    this.broadcast({ type: 'sfx', kind: 'reload', playerId: p.id });
  }

  private handleShoot(
    shooter: ServerPlayer,
    origin: Vec3,
    dir: Vec3,
    weaponId: WeaponId,
    altFire: boolean,
    ads: boolean,
    clientSpread: number,
    clientTime: number
  ) {
    if (!shooter.alive || this.phase === 'lobby' || this.phase === 'agent_select' || this.phase === 'buy' || this.phase === 'ended') return;
    if (shooter.reloading) return;
    const def = WEAPONS[weaponId];
    if (!def) return;
    if (weaponId === 'stormblade' && !shooter.ultActive) return;

    const now = Date.now();
    if (now - shooter.lastShotAt < (1000 / def.fireRate) * 0.78) return;

    const isRange = this.settings.mode === 'range';
    let numShots = def.pellets;
    let isAltBurst = false;

    if (altFire && def.burstCount && (weaponId === 'classic' || (weaponId === 'bulldog' && ads))) {
      numShots = Math.min(def.burstCount, isRange ? def.burstCount : shooter.ammo[weaponId]);
      isAltBurst = true;
    } else if (altFire && weaponId === 'stormblade') {
      numShots = shooter.ammo.stormblade;
    }

    if (def.magSize > 0) {
      if (!isRange && shooter.ammo[weaponId] <= 0) { this.startReload(shooter); return; }
      const consume = isAltBurst || (altFire && weaponId === 'stormblade') ? numShots : 1;
      shooter.ammo[weaponId] = isRange ? def.magSize : Math.max(0, shooter.ammo[weaponId] - consume);
    }

    shooter.weapon = weaponId;
    shooter.lastShotAt = now;
    shooter.planting = false;
    shooter.defusing = false;

    if (def.category === 'melee') {
      this.broadcast({ type: 'sfx', kind: 'knife_swing', playerId: shooter.id });
    }

    const eyeY = shooter.y + (shooter.crouching ? EYE_CROUCH_HEIGHT : EYE_HEIGHT);
    const serverOrigin: Vec3 = shooter.isBot
      ? { x: shooter.x, y: eyeY, z: shooter.z }
      : {
          x: shooter.x + Math.max(-0.35, Math.min(0.35, origin.x - shooter.x)),
          y: eyeY + Math.max(-0.25, Math.min(0.25, origin.y - eyeY)),
          z: shooter.z + Math.max(-0.35, Math.min(0.35, origin.z - shooter.z)),
        };

    const rewindMs = shooter.isBot ? 0 : Math.max(0, Math.min(140, now - clientTime));
    const targetTime = now - rewindMs;
    const baseSpread = Math.max(0, Math.min(0.22, clientSpread + (isAltBurst ? 0.025 : 0)));

    const ends: Vec3[] = [];
    const hitPlayerIds: string[] = [];
    const wallHits: { point: Vec3; normal: Vec3 }[] = [];
    const dmgPerTarget = new Map<string, { dmg: number; zone: HitZone; victim: ServerPlayer }>();

    for (let i = 0; i < numShots; i++) {
      const shotDir = shooter.isBot ? normalizeVec(dir) : applySpread(dir, baseSpread);
      const wallHit = raycastMap(serverOrigin, shotDir, def.range, this.walls);
      let maxDist = wallHit ? wallHit.t : def.range;

      let hitPlayer: ServerPlayer | null = null;
      let hitZone: HitZone | null = null;

      for (const t of this.players.values()) {
        if (!t.alive || t.id === shooter.id) continue;
        if (this.settings.mode !== 'deathmatch' && t.team === shooter.team) continue;
        const pos = this.getHistoricalPosition(t, targetTime);
        const h = raycastPlayerHitbox(serverOrigin, shotDir, pos.x, pos.y, pos.z, pos.crouching, maxDist);
        if (h && h.t < maxDist) {
          maxDist = h.t;
          hitPlayer = t;
          hitZone = h.zone;
        }
      }

      const end = {
        x: serverOrigin.x + shotDir.x * maxDist,
        y: serverOrigin.y + shotDir.y * maxDist,
        z: serverOrigin.z + shotDir.z * maxDist,
      };
      ends.push(end);

      if (hitPlayer && hitZone) {
        hitPlayerIds.push(hitPlayer.id);
        let dmg = 0;
        if (def.category === 'melee') {
          dmg = altFire ? 75 : 50;
          const dx = hitPlayer.x - shooter.x; const dz = hitPlayer.z - shooter.z;
          if (dx * -Math.sin(hitPlayer.yaw) + dz * -Math.cos(hitPlayer.yaw) > 0) dmg = altFire ? 150 : 75;
        } else {
          dmg = hitZone === 'head' ? def.damageHead : hitZone === 'body' ? def.damageBody : def.damageLegs;
          if (maxDist > def.falloffStart) dmg = Math.round(dmg * def.falloffMult);
        }
        const prev = dmgPerTarget.get(hitPlayer.id);
        dmgPerTarget.set(hitPlayer.id, {
          dmg: (prev?.dmg ?? 0) + dmg,
          zone: hitZone === 'head' || prev?.zone === 'head' ? 'head' : hitZone,
          victim: hitPlayer,
        });
      } else if (wallHit) {
        wallHits.push({ point: wallHit.point, normal: wallHit.normal });
        // Damage breakable crystal wall segment!
        if (wallHit.wallId) {
          const seg = this.walls.find((w) => w.id === wallHit.wallId);
          if (seg) {
            seg.hp -= def.damageBody;
            if (seg.hp <= 0) this.walls = this.walls.filter((w) => w.id !== seg.id);
          }
        }
      }
    }

    let anyKill = false;
    let bestZone: HitZone | null = null;
    for (const { dmg, zone, victim } of dmgPerTarget.values()) {
      const killed = this.applyDamage(victim, shooter, dmg, zone, weaponId);
      if (killed) anyKill = true;
      if (zone === 'head' || !bestZone) bestZone = zone;
      if (shooter.ws) {
        this.send(shooter.ws, {
          type: 'damage_feedback',
          victimId: victim.id,
          damage: dmg,
          zone,
          killed,
          victimName: victim.name,
          roundKills: shooter.roundKills,
          isAce: killed && shooter.roundKills >= Math.max(3, this.settings.teamSize),
        });
      }
    }

    this.broadcast({
      type: 'shot',
      shooterId: shooter.id,
      weapon: weaponId,
      origin: serverOrigin,
      ends,
      hitPlayerIds,
      wallHits,
      hitZone: bestZone,
      killed: anyKill,
    });

    // Storm Blades reset on kill or end when empty
    if (weaponId === 'stormblade') {
      if (anyKill) {
        shooter.ammo.stormblade = 5;
      } else if (shooter.ammo.stormblade <= 0) {
        shooter.ultActive = false;
        shooter.weapon = shooter.primary ?? shooter.secondary;
      }
    } else if (def.magSize > 0 && shooter.ammo[weaponId] <= 0 && (isRange || shooter.reserve[weaponId] > 0)) {
      this.startReload(shooter);
    }
  }

  private getHistoricalPosition(p: ServerPlayer, t: number) {
    if (p.history.length === 0) return { x: p.x, y: p.y, z: p.z, crouching: p.crouching };
    let best = p.history[p.history.length - 1];
    let bestDiff = Math.abs(best.t - t);
    for (let i = p.history.length - 2; i >= 0; i--) {
      const f = p.history[i];
      const diff = Math.abs(f.t - t);
      if (diff < bestDiff) { best = f; bestDiff = diff; } else break;
    }
    return best;
  }

  private recordCombat(attacker: ServerPlayer, victim: ServerPlayer, dmg: number, zone: HitZone) {
    const aRec = attacker.combatLog.get(victim.id) ?? { dealt: 0, dealtHead: 0, dealtBody: 0, dealtLegs: 0, received: 0, receivedHead: 0, receivedBody: 0, receivedLegs: 0 };
    aRec.dealt += dmg;
    if (zone === 'head') aRec.dealtHead += 1;
    else if (zone === 'body') aRec.dealtBody += 1;
    else aRec.dealtLegs += 1;
    attacker.combatLog.set(victim.id, aRec);

    const vRec = victim.combatLog.get(attacker.id) ?? { dealt: 0, dealtHead: 0, dealtBody: 0, dealtLegs: 0, received: 0, receivedHead: 0, receivedBody: 0, receivedLegs: 0 };
    vRec.received += dmg;
    if (zone === 'head') vRec.receivedHead += 1;
    else if (zone === 'body') vRec.receivedBody += 1;
    else vRec.receivedLegs += 1;
    victim.combatLog.set(attacker.id, vRec);
  }

  private sendCombatReport(p: ServerPlayer) {
    if (!p.ws || p.combatLog.size === 0) return;
    const records: CombatRecord[] = [];
    for (const [otherId, entry] of p.combatLog.entries()) {
      const other = this.players.get(otherId);
      records.push({
        otherId,
        otherName: other?.name ?? 'ENEMY',
        otherAgent: other?.agent ?? 'zephyr',
        ...entry,
      });
    }
    this.send(p.ws, { type: 'combat_report', records });
  }

  private applyDamage(victim: ServerPlayer, attacker: ServerPlayer | null, rawDamage: number, zone: HitZone, weapon: WeaponId | 'spike' | 'ability'): boolean {
    if (!victim.alive) return false;
    let remaining = rawDamage;
    if (victim.shield > 0 && weapon !== 'spike') {
      const absorb = Math.min(victim.shield, Math.round(rawDamage * 0.66));
      victim.shield -= absorb;
      remaining -= absorb;
    }
    victim.hp = Math.max(0, victim.hp - remaining);
    victim.hitFlashUntil = Date.now() + 140;

    if (attacker) {
      victim.damagedBy.set(attacker.id, (victim.damagedBy.get(attacker.id) ?? 0) + rawDamage);
      this.recordCombat(attacker, victim, rawDamage, zone);
    }

    const killed = victim.hp <= 0;
    if (victim.ws && attacker) {
      this.send(victim.ws, { type: 'took_damage', attackerId: attacker.id, attackerName: attacker.name, damage: rawDamage, zone, killed });
    }

    if (killed) {
      victim.alive = false;
      victim.deaths += 1;
      victim.reloading = false; victim.planting = false; victim.defusing = false;
      this.addUltPoint(victim, 1);

      if (victim.hasSpike) {
        victim.hasSpike = false;
        this.dropSpike(victim.x, victim.y, victim.z);
      }

      if (attacker && attacker !== victim) {
        attacker.kills += 1;
        attacker.roundKills += 1;
        if (zone === 'head') attacker.headshots += 1;
        attacker.credits = Math.min(ECONOMY.maxCredits, attacker.credits + ECONOMY.killReward);
        this.addUltPoint(attacker, 1);

        // Duelist signature recharge every 2 kills!
        if (attacker.agent === 'zephyr' && attacker.charges.E === 0) {
          attacker.killsTowardSigReset += 1;
          if (attacker.killsTowardSigReset >= 2) {
            attacker.charges.E = 1;
            attacker.killsTowardSigReset = 0;
          }
        }
      }

      for (const [asId, dmg] of victim.damagedBy.entries()) {
        if (attacker && asId === attacker.id) continue;
        if (dmg >= 40) { const as = this.players.get(asId); if (as) as.assists += 1; }
      }

      this.killFeed.unshift({
        id: uid('kf'),
        killerId: attacker?.id ?? 'spike',
        killerName: attacker?.name ?? 'SPIKE',
        killerTeam: attacker?.team ?? 'attack',
        killerAgent: attacker?.agent ?? 'zephyr',
        victimId: victim.id,
        victimName: victim.name,
        victimTeam: victim.team,
        victimAgent: victim.agent,
        weapon,
        headshot: zone === 'head',
        timestamp: Date.now(),
      });
      if (this.killFeed.length > 6) this.killFeed.length = 6;

      if (this.settings.mode === 'range' || this.settings.mode === 'deathmatch') {
        victim.respawnAt = Date.now() + (this.settings.mode === 'range' ? 1200 : 2000);
        if (this.settings.mode === 'deathmatch' && attacker && attacker.kills >= DM_KILL_GOAL) {
          this.phase = 'ended';
          this.dmWinnerName = attacker.name;
          this.broadcast({ type: 'round_event', kind: 'match_end', reason: `${attacker.name} REACHED ${DM_KILL_GOAL} KILLS!` });
          this.broadcastState();
        }
      } else {
        this.sendCombatReport(victim);
        this.checkRoundWinByElimination();
      }
    }
    return killed;
  }

  private dropSpike(x: number, y: number, z: number) {
    this.spike.state = 'dropped'; this.spike.carrierId = null; this.spike.planterId = null; this.spike.plantProgress = 0;
    this.spike.x = x; this.spike.y = Math.max(0, y); this.spike.z = z;
  }

  private checkRoundWinByElimination() {
    if (this.phase !== 'live' || this.settings.mode === 'deathmatch' || this.settings.mode === 'range') return;
    const attAlive = [...this.players.values()].filter((p) => p.team === 'attack' && p.alive).length;
    const defAlive = [...this.players.values()].filter((p) => p.team === 'defense' && p.alive).length;
    if (defAlive === 0) this.endRound('attack', 'ALL DEFENDERS ELIMINATED');
    else if (attAlive === 0 && this.spike.state !== 'planted') this.endRound('defense', 'ALL ATTACKERS ELIMINATED');
  }

  private tick() {
    const now = Date.now();
    const dt = Math.min(0.1, (now - this.lastTickAt) / 1000);
    this.lastTickAt = now;

    if (this.emptySince && now - this.emptySince > 45000) {
      this.onEmpty(this.code);
      return;
    }

    // Expire smokes, hazards, crystal walls
    this.smokes = this.smokes.filter((s) => now < s.expiresAt);
    this.hazards = this.hazards.filter((h) => now < h.expiresAt);
    this.walls = this.walls.filter((w) => now < w.expiresAt && w.hp > 0);

    // Process player timers & respawns (DM / Range)
    for (const p of this.players.values()) {
      if (p.dashTimer > 0) p.dashTimer = Math.max(0, p.dashTimer - dt);
      if (p.ultActive && now >= p.ultEndAt) {
        p.ultActive = false;
        if (p.weapon === 'stormblade') p.weapon = p.primary ?? p.secondary;
      }
      if (p.reloading && now >= p.reloadEnd) {
        const def = WEAPONS[p.weapon];
        if (this.settings.mode === 'range') {
          p.ammo[p.weapon] = def.magSize;
        } else {
          const needed = def.magSize - p.ammo[p.weapon];
          const take = Math.min(needed, p.reserve[p.weapon]);
          p.ammo[p.weapon] += take; p.reserve[p.weapon] -= take;
        }
        p.reloading = false;
      }
      if (p.blindUntil > 0 && now >= p.blindUntil) { p.blindUntil = 0; p.blindStrength = 0; }
      if (!p.alive && p.respawnAt > 0 && now >= p.respawnAt) {
        p.respawnAt = 0;
        p.alive = true;
        p.hp = 100;
        p.shield = 50;
        if (p.isTargetDummy && p.bot) {
          p.x = p.bot.rangeBaseX ?? 0; p.z = p.bot.rangeBaseZ ?? 10; p.y = 0;
        } else {
          const sp = DM_SPAWN_POINTS[Math.floor(Math.random() * DM_SPAWN_POINTS.length)];
          p.x = sp.x; p.y = sp.y; p.z = sp.z;
          p.ammo = freshAmmo(); p.reserve = freshReserve();
        }
      }
      if (p.alive) {
        p.history.push({ t: now, x: p.x, y: p.y, z: p.z, crouching: p.crouching });
        if (p.history.length > 14) p.history.shift();
      }
    }

    // Update projectiles (Flash, Molly, Slow, Recon, Paranoia)
    this.updateProjectiles(dt, now);

    // Hazard zones DPS & slows
    if (now - this.lastMollyDmgAt >= 250) {
      this.lastMollyDmgAt = now;
      for (const h of this.hazards) {
        for (const p of this.players.values()) {
          if (!p.alive) continue;
          const d = Math.hypot(p.x - h.x, p.z - h.z);
          if (d <= h.radius && Math.abs(p.y - h.y) < 2.2) {
            if (h.kind === 'molly' && (p.team !== h.team || p.id === h.ownerId)) {
              const owner = this.players.get(h.ownerId) ?? null;
              this.applyDamage(p, owner, 14, 'legs', 'ability');
            } else if (h.kind === 'slow') {
              p.slowedUntil = now + 450;
            }
          }
        }
      }
    }

    // Ult Orbs pickup (hold F near orb)
    if (this.phase === 'live') {
      for (const orb of this.ultOrbs) {
        if (!orb.active) continue;
        for (const p of this.players.values()) {
          if (!p.alive || !p.interacting || p.isBot) continue;
          if (Math.hypot(p.x - orb.x, p.z - orb.z) < 2.3) {
            orb.active = false;
            this.addUltPoint(p, 1);
            this.broadcast({ type: 'sfx', kind: 'orb', playerId: p.id });
            this.send(p.ws, { type: 'round_event', kind: 'orb_picked', text: '+1 ULTIMATE POINT' });
          }
        }
      }
    }

    // Phase state machine
    if (this.phase === 'agent_select' && now >= this.phaseEndsAt) {
      this.startMatch();
    } else if (this.phase === 'buy' && now >= this.phaseEndsAt) {
      this.enterLivePhase();
    } else if (this.phase === 'live') {
      this.updateBots(dt, now);
      if (this.settings.mode !== 'deathmatch' && this.settings.mode !== 'range') {
        this.updateSpike(dt, now);
        if (this.spike.state !== 'planted' && now >= this.phaseEndsAt) {
          this.endRound('defense', 'TIME EXPIRED');
        }
      }
    } else if (this.phase === 'post' && now >= this.phaseEndsAt) {
      const swapThreshold = this.settings.roundsToWin - 1;
      if (!this.halftimeSwapped && this.round === swapThreshold) {
        this.halftimeSwapped = true;
        const tmp = this.scoreAttack; this.scoreAttack = this.scoreDefense; this.scoreDefense = tmp;
        for (const p of this.players.values()) p.team = p.team === 'attack' ? 'defense' : 'attack';
        this.broadcast({ type: 'round_event', kind: 'halftime' });
        this.startRound(true);
      } else {
        this.startRound(false);
      }
    }

    this.snapCounter += 1;
    if (this.phase !== 'lobby' || this.snapCounter % 10 === 0) {
      this.broadcastState();
    }
  }

  private updateProjectiles(dt: number, now: number) {
    for (let i = this.projectiles.length - 1; i >= 0; i--) {
      const pr = this.projectiles[i];

      // Paranoia passes through walls and nearsights enemies along path!
      if (pr.kind === 'paranoia') {
        pr.x += pr.vx * dt; pr.y += pr.vy * dt; pr.z += pr.vz * dt;
        for (const p of this.players.values()) {
          if (!p.alive || p.team === pr.team || p.id === pr.ownerId) continue;
          if (Math.hypot(p.x - pr.x, p.z - pr.z) < 3.4 && now >= p.blindUntil) {
            p.blindUntil = now + 2200; p.blindStrength = 0.95;
            if (p.ws) this.send(p.ws, { type: 'flash_detonate', x: pr.x, y: pr.y, z: pr.z, blindDuration: 2.2, strength: 0.95, color: '#6b3dff' });
          }
        }
        if (now >= pr.detonateAt) this.projectiles.splice(i, 1);
        continue;
      }

      // Stuck recon bolt pulses 3 times revealing enemies in LOS!
      if (pr.stuck && pr.kind === 'recon') {
        if (pr.pulsesLeft && pr.pulsesLeft > 0 && now >= (pr.nextPulseAt ?? 0)) {
          pr.pulsesLeft -= 1;
          pr.nextPulseAt = now + 1800;
          this.hazards.push({
            id: uid('pulse'), kind: 'recon_pulse', ownerId: pr.ownerId, team: pr.team,
            x: pr.x, y: 0.2, z: pr.z, radius: 16, createdAt: now, expiresAt: now + 900,
          });
          for (const p of this.players.values()) {
            if (!p.alive || p.team === pr.team) continue;
            if (Math.hypot(p.x - pr.x, p.z - pr.z) < 16 && hasLineOfSight({ x: pr.x, y: pr.y, z: pr.z }, { x: p.x, y: p.y + 1.2, z: p.z }, this.smokes, this.walls)) {
              p.revealedUntil = now + 1700;
            }
          }
        }
        if (!pr.pulsesLeft || pr.pulsesLeft <= 0 || now >= pr.detonateAt) this.projectiles.splice(i, 1);
        continue;
      }

      if (pr.kind === 'flash' && now >= pr.detonateAt) {
        this.detonateFlash(pr);
        this.projectiles.splice(i, 1);
        continue;
      }

      pr.vy -= 14.0 * dt;
      const spd = Math.hypot(pr.vx, pr.vy, pr.vz);
      const stepDist = spd * dt;
      if (stepDist > 0.001) {
        const dir = { x: pr.vx / spd, y: pr.vy / spd, z: pr.vz / spd };
        const hit = raycastMap({ x: pr.x, y: pr.y, z: pr.z }, dir, stepDist + 0.16, this.walls);
        if (hit) {
          if (pr.kind === 'molly' || pr.kind === 'slow') {
            if (hit.normal.y > 0.5) {
              this.hazards.push({
                id: uid(pr.kind), kind: pr.kind, ownerId: pr.ownerId, team: pr.team,
                x: hit.point.x, y: hit.point.y + 0.05, z: hit.point.z,
                radius: pr.kind === 'molly' ? 4.4 : 5.2,
                createdAt: now, expiresAt: now + (pr.kind === 'molly' ? 5000 : 7000),
              });
              this.broadcast({ type: 'sfx', kind: pr.kind, x: hit.point.x, y: hit.point.y, z: hit.point.z });
              this.projectiles.splice(i, 1);
              continue;
            }
          } else if (pr.kind === 'recon') {
            pr.stuck = true; pr.x = hit.point.x; pr.y = hit.point.y; pr.z = hit.point.z;
            pr.vx = 0; pr.vy = 0; pr.vz = 0;
            pr.nextPulseAt = now + 250;
            continue;
          }
          const dot = pr.vx * hit.normal.x + pr.vy * hit.normal.y + pr.vz * hit.normal.z;
          pr.vx = (pr.vx - 2 * dot * hit.normal.x) * 0.55;
          pr.vy = (pr.vy - 2 * dot * hit.normal.y) * 0.55;
          pr.vz = (pr.vz - 2 * dot * hit.normal.z) * 0.55;
          pr.x = hit.point.x + hit.normal.x * 0.18;
          pr.y = hit.point.y + hit.normal.y * 0.18;
          pr.z = hit.point.z + hit.normal.z * 0.18;
        } else {
          pr.x += pr.vx * dt; pr.y += pr.vy * dt; pr.z += pr.vz * dt;
        }
      }
    }
  }

  private detonateFlash(orb: ProjectileSnapshot) {
    const now = Date.now();
    const pos = { x: orb.x, y: orb.y, z: orb.z };
    for (const p of this.players.values()) {
      if (!p.alive) continue;
      const eye = { x: p.x, y: p.y + (p.crouching ? EYE_CROUCH_HEIGHT : EYE_HEIGHT), z: p.z };
      const dx = pos.x - eye.x; const dy = pos.y - eye.y; const dz = pos.z - eye.z;
      const dist = Math.hypot(dx, dy, dz);
      if (dist > 38) continue;
      if (!hasLineOfSight(eye, pos, this.smokes, this.walls)) continue;

      const dot = (-Math.sin(p.yaw) * Math.cos(p.pitch) * dx + Math.sin(p.pitch) * dy - Math.cos(p.yaw) * Math.cos(p.pitch) * dz) / (dist || 1);
      let strength = dot > 0.45 ? 1.0 : dot > 0.05 ? 0.65 : dot > -0.35 ? 0.3 : 0.12;
      if (p.team === orb.team) strength *= p.id === orb.ownerId ? 0.38 : 0.48;
      strength *= Math.max(0.35, 1 - dist / 44);
      const dur = 2.0 * strength;
      if (dur > 0.2) { p.blindUntil = Math.max(p.blindUntil, now + dur * 1000); p.blindStrength = Math.max(p.blindStrength, strength); }
      if (p.ws) this.send(p.ws, { type: 'flash_detonate', x: orb.x, y: orb.y, z: orb.z, blindDuration: dur, strength, color: '#fff3a0' });
    }
    this.broadcast({ type: 'flash_detonate', x: orb.x, y: orb.y, z: orb.z, blindDuration: 0, strength: 0, color: '#fff3a0' });
  }

  private updateSpike(dt: number, now: number) {
    if (this.spike.state === 'dropped') {
      for (const p of this.players.values()) {
        if (!p.alive || p.team !== 'attack') continue;
        if (Math.hypot(p.x - this.spike.x, p.z - this.spike.z) < 1.9 && Math.abs(p.y - this.spike.y) < 1.6) {
          p.hasSpike = true; this.spike.state = 'carried'; this.spike.carrierId = p.id; break;
        }
      }
    }

    if (this.spike.state === 'carried' && this.spike.carrierId) {
      const carrier = this.players.get(this.spike.carrierId);
      if (!carrier || !carrier.alive) { if (carrier) this.dropSpike(carrier.x, carrier.y, carrier.z); return; }
      this.spike.x = carrier.x; this.spike.y = carrier.y; this.spike.z = carrier.z;
      const site = getSiteAt(carrier.x, carrier.z);
      const wantsPlant = carrier.interacting && !!site && Math.hypot(carrier.vx, carrier.vz) < 1.5 && carrier.grounded;
      if (wantsPlant && site) {
        if (!carrier.planting) { carrier.planting = true; this.spike.planterId = carrier.id; this.broadcast({ type: 'sfx', kind: 'plant_start' }); }
        this.spike.plantProgress += dt / SPIKE_PLANT_TIME;
        if (this.spike.plantProgress >= 1) {
          carrier.planting = false; carrier.hasSpike = false; carrier.plants += 1;
          carrier.credits = Math.min(ECONOMY.maxCredits, carrier.credits + ECONOMY.plantReward);
          this.addUltPoint(carrier, 1);
          this.spike.state = 'planted'; this.spike.carrierId = null; this.spike.planterId = null; this.spike.plantProgress = 0;
          this.spike.site = site.id; this.spike.plantedAt = now; this.spike.detonateAt = now + SPIKE_FUSE_TIME * 1000;
          this.spike.defuseProgress = 0; this.spike.defuserId = null;
          this.broadcast({ type: 'round_event', kind: 'spike_planted', site: site.id });
        }
      } else { carrier.planting = false; this.spike.planterId = null; this.spike.plantProgress = 0; }
    }

    if (this.spike.state === 'planted') {
      if (now >= this.spike.detonateAt) {
        this.spike.state = 'detonated';
        this.broadcast({ type: 'round_event', kind: 'spike_exploded', site: this.spike.site ?? 'A' });
        for (const p of this.players.values()) {
          if (!p.alive) continue;
          const d = Math.hypot(p.x - this.spike.x, p.z - this.spike.z);
          if (d < 22) this.applyDamage(p, null, Math.round((1 - d / 26) * 240), 'body', 'spike');
        }
        this.endRound('attack', 'SPIKE DETONATED');
        return;
      }

      let defuser: ServerPlayer | null = null;
      for (const p of this.players.values()) {
        if (!p.alive || p.team !== 'defense' || !p.interacting) continue;
        if (Math.hypot(p.x - this.spike.x, p.z - this.spike.z) < 2.6 && Math.abs(p.y - this.spike.y) < 1.6) { defuser = p; break; }
      }
      for (const p of this.players.values()) if (p !== defuser) p.defusing = false;
      if (defuser) {
        if (!defuser.defusing) { defuser.defusing = true; this.spike.defuserId = defuser.id; this.broadcast({ type: 'sfx', kind: 'defuse_start' }); }
        this.spike.defuseProgress += dt / SPIKE_DEFUSE_TIME;
        if (this.spike.defuseProgress >= 0.5 && !this.defuseHalfNotified) {
          this.defuseHalfNotified = true; this.broadcast({ type: 'sfx', kind: 'defuse_half' });
        }
        if (this.spike.defuseProgress >= 1) {
          defuser.defusing = false; defuser.defuses += 1;
          defuser.credits = Math.min(ECONOMY.maxCredits, defuser.credits + ECONOMY.defuseReward);
          this.addUltPoint(defuser, 1);
          this.spike.state = 'defused'; this.spike.defuserId = null;
          this.broadcast({ type: 'round_event', kind: 'spike_defused', site: this.spike.site ?? 'A' });
          this.endRound('defense', 'SPIKE DEFUSED');
        }
      } else {
        this.spike.defuserId = null;
        this.spike.defuseProgress = this.spike.defuseProgress >= 0.5 ? 0.5 : 0;
      }
    }
  }

  private updateBots(dt: number, now: number) {
    for (const bot of this.players.values()) {
      if (!bot.isBot || !bot.alive || !bot.bot) continue;
      const mem = bot.bot;

      // Range strafing target dummies — pure shooting practice!
      if (bot.isTargetDummy) {
        const phase = (mem.rangePhase ?? 0) + now * 0.0011;
        const nx = (mem.rangeBaseX ?? 0) + Math.sin(phase) * (mem.rangeAmp ?? 3);
        bot.vx = (nx - bot.x) / (dt || 0.05);
        bot.x = nx;
        bot.yaw = 0;
        continue;
      }

      const isBlind = now < bot.blindUntil;
      const isSlowed = now < bot.slowedUntil;
      const eye: Vec3 = { x: bot.x, y: bot.y + EYE_HEIGHT, z: bot.z };
      bot.interacting = false;

      let bestEnemy: ServerPlayer | null = null;
      let bestDist = Infinity;
      if (!isBlind) {
        for (const en of this.players.values()) {
          if (!en.alive || en.id === bot.id) continue;
          if (this.settings.mode !== 'deathmatch' && en.team === bot.team) continue;
          const enEye = { x: en.x, y: en.y + (en.crouching ? EYE_CROUCH_HEIGHT : EYE_HEIGHT), z: en.z };
          const d = Math.hypot(enEye.x - eye.x, enEye.z - eye.z);
          if (d < 56 && hasLineOfSight(eye, enEye, this.smokes, this.walls) && d < bestDist) {
            bestDist = d; bestEnemy = en;
          }
        }
      }

      if (bestEnemy) {
        if (mem.enemyId !== bestEnemy.id) { mem.enemyId = bestEnemy.id; mem.reactionReadyAt = now + 290 + Math.random() * 200; mem.burstCount = 0; }
        const dx = bestEnemy.x - bot.x;
        const dy = bestEnemy.y + (bestEnemy.crouching ? 0.95 : 1.32) - eye.y;
        const dz = bestEnemy.z - bot.z;
        bot.yaw = angleLerp(bot.yaw, Math.atan2(-dx, -dz), dt * 7.5);
        bot.pitch += (Math.atan2(dy, Math.hypot(dx, dz) || 0.001) - bot.pitch) * Math.min(1, dt * 6.5);

        if (now > mem.nextStrafeSwapAt) { mem.strafeDir = Math.random() > 0.5 ? 1 : -1; mem.nextStrafeSwapAt = now + 650 + Math.random() * 650; }
        const speed = (bestDist > 12 && mem.burstCount % 2 === 0 ? 0.8 : 2.9) * (isSlowed ? 0.5 : 1);
        const sx = Math.cos(bot.yaw) * mem.strafeDir * speed;
        const sz = -Math.sin(bot.yaw) * mem.strafeDir * speed;
        const moved = resolvePlayerPosition(bot.x + sx * dt, bot.y, bot.z + sz * dt, false, false, this.walls);
        bot.x = moved.x; bot.y = moved.floorY; bot.z = moved.z; bot.vx = sx; bot.vz = sz;

        if (now >= mem.reactionReadyAt && now >= mem.nextShotAt && !bot.reloading) {
          const def = WEAPONS[bot.weapon];
          const aim = normalizeVec({ x: dx, y: dy, z: dz });
          const spread = def.id === 'vandal' || def.id === 'phantom' ? 0.048 : 0.058;
          this.handleShoot(bot, eye, applySpread(aim, spread), bot.weapon, false, false, spread, now);
          mem.burstCount += 1;
          mem.nextShotAt = now + (mem.burstCount >= 3 ? 420 + Math.random() * 240 : Math.max(150, 1000 / def.fireRate + 70));
          if (mem.burstCount >= 3) mem.burstCount = 0;
        }
        continue;
      }

      mem.enemyId = null;

      let goalPos: Vec3 | null = null;
      if (this.settings.mode === 'deathmatch') {
        const other = [...this.players.values()].find((p) => p.alive && p.id !== bot.id);
        if (other) goalPos = { x: other.x, y: 0, z: other.z };
      } else if (this.spike.state === 'planted') {
        if (bot.team === 'defense') {
          if (Math.hypot(this.spike.x - bot.x, this.spike.z - bot.z) < 2.2) { bot.vx = 0; bot.vz = 0; bot.interacting = true; continue; }
          goalPos = { x: this.spike.x, y: this.spike.y, z: this.spike.z };
        } else {
          const site = SITE_ZONES.find((s) => s.id === this.spike.site) ?? SITE_ZONES[0];
          if (Math.hypot(site.x - bot.x, site.z - bot.z) < 7.5) {
            bot.vx = 0; bot.vz = 0; bot.yaw = angleLerp(bot.yaw, Math.atan2(-(this.spike.x - bot.x), -(this.spike.z - bot.z)), dt * 3); continue;
          }
          goalPos = { x: site.x, y: 0, z: site.z };
        }
      } else if (bot.team === 'attack' && bot.hasSpike) {
        const site = SITE_ZONES.find((s) => s.id === this.roundTargetSite) ?? SITE_ZONES[0];
        if (getSiteAt(bot.x, bot.z)?.id === site.id) { bot.vx = 0; bot.vz = 0; bot.interacting = true; continue; }
        goalPos = { x: site.x, y: 0, z: site.z };
      } else if (bot.team === 'attack' && this.spike.state === 'dropped') {
        goalPos = { x: this.spike.x, y: 0, z: this.spike.z };
      }

      if (!mem.smokedThisRound && (bot.agent === 'umbra' || bot.agent === 'zephyr') && bot.charges.E > 0 && Math.random() < 0.004) {
        const site = SITE_ZONES.find((s) => s.id === this.roundTargetSite)!;
        if (Math.hypot(bot.x - site.x, bot.z - site.z) < 26) {
          mem.smokedThisRound = true;
          bot.charges.E -= 1;
          this.deploySmoke(bot.team, site.x + (Math.random() - 0.5) * 4, 0, site.z + (bot.team === 'attack' ? -5 : 6), 4.2, 10, 0x2d2052);
        }
      }

      if (now - mem.lastRepathAt > 2200 || mem.targetWpPath.length === 0) {
        mem.lastRepathAt = now;
        const startId = findNearestWaypoint(bot.x, bot.z);
        const goalWpId = goalPos ? findNearestWaypoint(goalPos.x, goalPos.z) : bot.team === 'attack' ? (mem.goalTag === 'site_a' ? 'site_a' : 'site_b') : mem.goalTag === 'def_a' ? 'site_a' : mem.goalTag === 'def_b' ? 'site_b' : 'mid_n_l';
        mem.targetWpPath = findPath(startId, goalWpId);
      }

      const nextWp = mem.targetWpPath[0] ? WAYPOINT_BY_ID.get(mem.targetWpPath[0]) : null;
      const moveTarget = mem.targetWpPath.length === 0 && goalPos ? goalPos : nextWp ?? goalPos;
      if (!moveTarget) { bot.vx = 0; bot.vz = 0; continue; }
      const dx = moveTarget.x - bot.x; const dz = moveTarget.z - bot.z;
      const dist = Math.hypot(dx, dz);
      if (nextWp && dist < 2.1) mem.targetWpPath.shift();
      if (this.settings.mode !== 'deathmatch' && bot.team === 'defense' && this.spike.state !== 'planted' && mem.targetWpPath.length === 0 && dist < 2.8) {
        bot.vx = 0; bot.vz = 0; bot.yaw = angleLerp(bot.yaw, Math.PI + Math.sin(now * 0.0008 + bot.x) * 0.5, dt * 2); continue;
      }

      const speed = BASE_MOVE_SPEED * WEAPONS[bot.weapon].moveSpeedMult * (isBlind ? 0.4 : 0.72) * (isSlowed ? 0.5 : 1);
      const vx = (dx / (dist || 1)) * speed; const vz = (dz / (dist || 1)) * speed;
      const moved = resolvePlayerPosition(bot.x + vx * dt, bot.y, bot.z + vz * dt, false, false, this.walls);
      bot.x = moved.x; bot.y = moved.floorY; bot.z = moved.z; bot.vx = vx; bot.vz = vz;
      bot.yaw = angleLerp(bot.yaw, Math.atan2(-vx, -vz), dt * 6); bot.pitch *= 0.85;
      if (Math.abs(bot.x) > MAP_HALF_W || Math.abs(bot.z) > MAP_HALF_D) {
        bot.x = Math.max(-MAP_HALF_W + 2, Math.min(MAP_HALF_W - 2, bot.x));
        bot.z = Math.max(-MAP_HALF_D + 2, Math.min(MAP_HALF_D - 2, bot.z));
      }
    }
  }

  private broadcastState() {
    this.broadcast({ type: 'state', room: this.toSnapshot() });
  }

  toSnapshot(): RoomSnapshot {
    const players: PlayerSnapshot[] = [];
    for (const p of this.players.values()) {
      players.push({
        id: p.id, name: p.name, team: p.team, agent: p.agent, agentLocked: p.agentLocked,
        isBot: p.isBot, isTargetDummy: p.isTargetDummy, connected: p.connected, ready: p.ready,
        alive: p.alive, hp: p.hp, shield: p.shield,
        x: Number(p.x.toFixed(3)), y: Number(p.y.toFixed(3)), z: Number(p.z.toFixed(3)),
        vx: Number(p.vx.toFixed(2)), vy: Number(p.vy.toFixed(2)), vz: Number(p.vz.toFixed(2)),
        yaw: Number(p.yaw.toFixed(4)), pitch: Number(p.pitch.toFixed(4)),
        crouching: p.crouching, walking: p.walking, grounded: p.grounded,
        weapon: p.weapon, primary: p.primary, secondary: p.secondary,
        ammo: { ...p.ammo }, reserve: { ...p.reserve },
        reloading: p.reloading, reloadEnd: p.reloadEnd,
        credits: p.credits, kills: p.kills, roundKills: p.roundKills, deaths: p.deaths,
        assists: p.assists, headshots: p.headshots, plants: p.plants, defuses: p.defuses,
        hasSpike: p.hasSpike,
        charges: { ...p.charges },
        ultPoints: p.ultPoints, ultRequired: AGENTS[p.agent].ultPoints,
        ultActive: p.ultActive, ultEndAt: p.ultEndAt,
        blindUntil: p.blindUntil, blindStrength: p.blindStrength,
        revealedUntil: p.revealedUntil, slowedUntil: p.slowedUntil,
        radarJammedUntil: p.radarJammedUntil, healingUntil: p.healingUntil,
        planting: p.planting, defusing: p.defusing, dashTimer: p.dashTimer,
        lastShotAt: p.lastShotAt, hitFlashUntil: p.hitFlashUntil,
      });
    }
    return {
      code: this.code, hostId: this.hostId, phase: this.phase, round: this.round,
      scoreAttack: this.scoreAttack, scoreDefense: this.scoreDefense,
      phaseEndsAt: this.phaseEndsAt, serverTime: Date.now(),
      settings: { ...this.settings }, halftimeSwapped: this.halftimeSwapped,
      lastRoundWinner: this.lastRoundWinner, lastRoundReason: this.lastRoundReason,
      matchWinner: this.matchWinner, dmWinnerName: this.dmWinnerName,
      players, smokes: this.smokes, hazards: this.hazards,
      projectiles: this.projectiles, walls: this.walls,
      ultOrbs: this.ultOrbs, spike: { ...this.spike }, killFeed: this.killFeed,
    };
  }
}

import type { AgentId } from './agents.js';
import type { WeaponId } from './weapons.js';

export type Team = 'attack' | 'defense';
export type GameMode = 'unrated' | 'swiftplay' | 'deathmatch' | 'range';
export type RoundPhase = 'lobby' | 'agent_select' | 'buy' | 'live' | 'post' | 'ended';
export type SpikeState = 'carried' | 'dropped' | 'planted' | 'defused' | 'detonated';
export type HitZone = 'head' | 'body' | 'legs';

export interface Vec3 {
  x: number;
  y: number;
  z: number;
}

export interface CombatRecord {
  otherId: string;
  otherName: string;
  otherAgent: AgentId;
  dealt: number;
  dealtHead: number;
  dealtBody: number;
  dealtLegs: number;
  received: number;
  receivedHead: number;
  receivedBody: number;
  receivedLegs: number;
}

export interface PlayerSnapshot {
  id: string;
  name: string;
  team: Team;
  agent: AgentId;
  agentLocked: boolean;
  isBot: boolean;
  isTargetDummy?: boolean;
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
  ultPoints: number;
  ultRequired: number;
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
}

export interface SmokeSnapshot {
  id: string;
  x: number;
  y: number;
  z: number;
  radius: number;
  createdAt: number;
  expiresAt: number;
  team: Team;
  color: number;
}

export interface HazardZoneSnapshot {
  id: string;
  kind: 'molly' | 'slow' | 'recon_pulse';
  ownerId: string;
  team: Team;
  x: number;
  y: number;
  z: number;
  radius: number;
  createdAt: number;
  expiresAt: number;
}

export interface ProjectileSnapshot {
  id: string;
  kind: 'flash' | 'molly' | 'slow' | 'recon' | 'paranoia';
  ownerId: string;
  team: Team;
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  detonateAt: number;
  stuck?: boolean;
  pulsesLeft?: number;
  nextPulseAt?: number;
}

export interface IceWallSegment {
  id: string;
  wallId: string;
  x: number;
  y: number;
  z: number;
  w: number;
  h: number;
  d: number;
  hp: number;
  maxHp: number;
  expiresAt: number;
  team: Team;
}

export interface UltOrbSnapshot {
  id: string;
  x: number;
  y: number;
  z: number;
  active: boolean;
}

export interface SpikeSnapshot {
  state: SpikeState;
  carrierId: string | null;
  x: number;
  y: number;
  z: number;
  site: 'A' | 'B' | null;
  plantedAt: number;
  detonateAt: number;
  defuseProgress: number;
  defuserId: string | null;
  plantProgress: number;
  planterId: string | null;
}

export interface RoomSettings {
  mode: GameMode;
  botFill: boolean;
  teamSize: number;
  roundsToWin: number;
}

export interface KillFeedEntry {
  id: string;
  killerId: string;
  killerName: string;
  killerTeam: Team;
  killerAgent: AgentId;
  victimId: string;
  victimName: string;
  victimTeam: Team;
  victimAgent: AgentId;
  weapon: WeaponId | 'spike' | 'ability';
  headshot: boolean;
  timestamp: number;
}

export interface RoomSnapshot {
  code: string;
  hostId: string;
  phase: RoundPhase;
  round: number;
  scoreAttack: number;
  scoreDefense: number;
  phaseEndsAt: number;
  serverTime: number;
  settings: RoomSettings;
  halftimeSwapped: boolean;
  lastRoundWinner: Team | null;
  lastRoundReason: string;
  matchWinner: Team | null;
  dmWinnerName: string | null;
  players: PlayerSnapshot[];
  smokes: SmokeSnapshot[];
  hazards: HazardZoneSnapshot[];
  projectiles: ProjectileSnapshot[];
  walls: IceWallSegment[];
  ultOrbs: UltOrbSnapshot[];
  spike: SpikeSnapshot;
  killFeed: KillFeedEntry[];
}

export type BuyItemId =
  | Exclude<WeaponId, 'knife' | 'stormblade'>
  | 'light_shield'
  | 'heavy_shield'
  | 'charge_C'
  | 'charge_Q'
  | 'charge_E'
  | 'full_buy'
  | 'eco';

export type C2SMessage =
  | { type: 'create_room'; name: string; mode?: GameMode; agent?: AgentId; instantStart?: boolean }
  | { type: 'join_room'; code: string; name: string; agent?: AgentId }
  | { type: 'leave_room' }
  | { type: 'update_settings'; settings: Partial<RoomSettings> }
  | { type: 'switch_team'; team: Team }
  | { type: 'enter_agent_select' }
  | { type: 'select_agent'; agent: AgentId; lock?: boolean }
  | { type: 'start_match' }
  | { type: 'rematch' }
  | { type: 'back_to_lobby' }
  | { type: 'ready_buy' }
  | {
      type: 'input';
      seq: number;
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
    }
  | { type: 'switch_weapon'; weapon: WeaponId }
  | {
      type: 'shoot';
      origin: Vec3;
      dir: Vec3;
      weapon: WeaponId;
      altFire?: boolean;
      ads?: boolean;
      spread: number;
      clientTime: number;
    }
  | { type: 'reload' }
  | { type: 'buy'; item: BuyItemId }
  | { type: 'sell'; item: 'primary' | 'secondary' | 'shield' | 'charge_C' | 'charge_Q' | 'charge_E' }
  | { type: 'cast_ability'; slot: 'C' | 'Q' | 'E' | 'X'; origin: Vec3; dir: Vec3; target?: Vec3; moveDirX?: number; moveDirZ?: number; alt?: boolean };

export type S2CMessage =
  | { type: 'welcome'; playerId: string; room: RoomSnapshot }
  | { type: 'room_error'; message: string }
  | { type: 'state'; room: RoomSnapshot }
  | {
      type: 'shot';
      shooterId: string;
      weapon: WeaponId;
      origin: Vec3;
      ends: Vec3[];
      hitPlayerIds: string[];
      wallHits: { point: Vec3; normal: Vec3 }[];
      hitZone: HitZone | null;
      killed: boolean;
    }
  | { type: 'damage_feedback'; victimId: string; damage: number; zone: HitZone; killed: boolean; victimName: string; roundKills: number; isAce: boolean }
  | { type: 'took_damage'; attackerId: string; attackerName: string; damage: number; zone: HitZone; killed: boolean }
  | { type: 'combat_report'; records: CombatRecord[] }
  | { type: 'flash_detonate'; x: number; y: number; z: number; blindDuration: number; strength: number; color: string }
  | { type: 'dash_event'; playerId: string; x: number; y: number; z: number; dirX: number; dirZ: number; color: number }
  | { type: 'teleport_event'; playerId: string; from: Vec3; to: Vec3; color: number }
  | { type: 'beam_event'; ownerId: string; from: Vec3; to: Vec3; color: number }
  | { type: 'updraft_event'; playerId: string; vy: number }
  | { type: 'smoke_deploy'; smoke: SmokeSnapshot }
  | { type: 'round_event'; kind: 'buy_start' | 'round_start' | 'spike_planted' | 'spike_defused' | 'spike_exploded' | 'round_end' | 'halftime' | 'match_end' | 'revive' | 'orb_picked'; winner?: Team; reason?: string; site?: 'A' | 'B'; text?: string }
  | { type: 'sfx'; kind: 'reload' | 'buy' | 'sell' | 'plant_start' | 'defuse_start' | 'defuse_half' | 'knife_swing' | 'heal' | 'wall' | 'recon' | 'molly' | 'slow' | 'eclipse' | 'orb' | 'revive' | 'ult_ready'; playerId?: string; x?: number; y?: number; z?: number };

export const PLAYER_RADIUS = 0.42;
export const PLAYER_HEIGHT = 1.82;
export const PLAYER_CROUCH_HEIGHT = 1.28;
export const EYE_HEIGHT = 1.62;
export const EYE_CROUCH_HEIGHT = 1.12;
export const BASE_MOVE_SPEED = 6.3;
export const WALK_SPEED_MULT = 0.56;
export const CROUCH_SPEED_MULT = 0.48;
export const JUMP_VELOCITY = 7.5;
export const GRAVITY = 22.0;
export const STEP_HEIGHT = 0.56;
export const SPIKE_PLANT_TIME = 3.0;
export const SPIKE_DEFUSE_TIME = 4.5;
export const SPIKE_FUSE_TIME = 35.0;
export const BUY_PHASE_TIME = 18.0;
export const AGENT_SELECT_TIME = 25.0;
export const LIVE_PHASE_TIME = 95.0;
export const POST_ROUND_TIME = 4.5;
export const DM_KILL_GOAL = 20;

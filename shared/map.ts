import type { Team, Vec3 } from './protocol.js';

export type MaterialKind =
  | 'sandstone'
  | 'plaster'
  | 'concrete'
  | 'darkstone'
  | 'woodcrate'
  | 'radianite'
  | 'metal'
  | 'accent_teal'
  | 'accent_coral'
  | 'roof'
  | 'ground'
  | 'barrier'
  | 'glass';

export interface BoxDef {
  id: string;
  x: number;
  y: number;
  z: number;
  w: number;
  h: number;
  d: number;
  mat: MaterialKind;
  collides: boolean;
  blocksSight: boolean;
  decorative?: boolean;
  barrierTeam?: 'both';
}

export interface SiteZone {
  id: 'A' | 'B';
  x: number;
  z: number;
  halfW: number;
  halfD: number;
  y: number;
}

export interface Waypoint {
  id: string;
  x: number;
  y: number;
  z: number;
  neighbors: string[];
  tag?: 'att_spawn' | 'def_spawn' | 'site_a' | 'site_b' | 'mid' | 'a_main' | 'b_main' | 'a_link' | 'b_link' | 'a_back' | 'b_back';
}

export interface CalloutZone {
  name: string;
  x: number;
  z: number;
  halfW: number;
  halfD: number;
}

export const MAP_NAME = 'SOLIS';
export const MAP_HALF_W = 42;
export const MAP_HALF_D = 44;

export const SITE_ZONES: SiteZone[] = [
  { id: 'A', x: -25.5, z: -8.5, halfW: 5.5, halfD: 5.5, y: 0 },
  { id: 'B', x: 25.5, z: -8.5, halfW: 5.5, halfD: 5.5, y: 0 },
];

export const ULT_ORB_POSITIONS: { id: string; x: number; y: number; z: number }[] = [
  { id: 'orb_a', x: -29.5, y: 1.15, z: 12.2 },
  { id: 'orb_b', x: 29.5, y: 1.15, z: 12.2 },
];

export const SPAWN_POINTS: Record<Team, Vec3[]> = {
  attack: [
    { x: 0, y: 0, z: 36.5 },
    { x: -4.5, y: 0, z: 36.5 },
    { x: 4.5, y: 0, z: 36.5 },
    { x: -8.5, y: 0, z: 38.0 },
    { x: 8.5, y: 0, z: 38.0 },
  ],
  defense: [
    { x: 0, y: 0, z: -36.5 },
    { x: -4.5, y: 0, z: -36.5 },
    { x: 4.5, y: 0, z: -36.5 },
    { x: -8.5, y: 0, z: -38.0 },
    { x: 8.5, y: 0, z: -38.0 },
  ],
};

export const DM_SPAWN_POINTS: Vec3[] = [
  { x: 0, y: 0, z: 36 },
  { x: 0, y: 0, z: -36 },
  { x: -28, y: 0, z: 26 },
  { x: 28, y: 0, z: 26 },
  { x: -28, y: 0, z: -28 },
  { x: 28, y: 0, z: -28 },
  { x: -34, y: 0, z: -8 },
  { x: 34, y: 0, z: -8 },
  { x: -6, y: 0, z: 16 },
  { x: 6, y: 0, z: -15 },
];

export const CALLOUTS: CalloutZone[] = [
  { name: 'A SITE', x: -25.5, z: -8.5, halfW: 11, halfD: 10 },
  { name: 'B SITE', x: 25.5, z: -8.5, halfW: 11, halfD: 10 },
  { name: 'A HEAVEN', x: -26.5, z: -24.5, halfW: 10, halfD: 4 },
  { name: 'B DECK', x: 26.5, z: -24.5, halfW: 10, halfD: 4 },
  { name: 'A MAIN', x: -28, z: 12, halfW: 12, halfD: 10 },
  { name: 'B MAIN', x: 28, z: 12, halfW: 12, halfD: 10 },
  { name: 'MID COURTYARD', x: 0, z: -2, halfW: 11, halfD: 20 },
  { name: 'ATK SPAWN', x: 0, z: 36, halfW: 22, halfD: 8 },
  { name: 'DEF SPAWN', x: 0, z: -36, halfW: 22, halfD: 8 },
];

export function getCallout(x: number, z: number): string {
  for (const c of CALLOUTS) {
    if (Math.abs(x - c.x) <= c.halfW && Math.abs(z - c.z) <= c.halfD) return c.name;
  }
  return 'SOLIS';
}

function wall(id: string, x: number, z: number, w: number, h: number, d: number, mat: MaterialKind = 'sandstone', y = 0): BoxDef {
  return { id, x, y, z, w, h, d, mat, collides: true, blocksSight: true };
}

function crate(id: string, x: number, z: number, w: number, h: number, d: number, mat: MaterialKind = 'woodcrate', y = 0): BoxDef {
  return { id, x, y, z, w, h, d, mat, collides: true, blocksSight: true };
}

function deco(id: string, x: number, y: number, z: number, w: number, h: number, d: number, mat: MaterialKind): BoxDef {
  return { id, x, y, z, w, h, d, mat, collides: false, blocksSight: false, decorative: true };
}

function barrier(id: string, x: number, z: number, w: number, d: number): BoxDef {
  return { id, x, y: 0, z, w, h: 4.8, d, mat: 'barrier', collides: true, blocksSight: false, barrierTeam: 'both' };
}

export const MAP_BOXES: BoxDef[] = [
  // Outer Perimeter
  wall('outer_s', 0, 44, 88, 9.5, 2, 'plaster'),
  wall('outer_n', 0, -44, 88, 9.5, 2, 'plaster'),
  wall('outer_w', -42, 0, 2, 9.5, 90, 'plaster'),
  wall('outer_e', 42, 0, 2, 9.5, 90, 'plaster'),

  deco('trim_s', 0, 9.5, 44, 89, 0.7, 2.8, 'roof'),
  deco('trim_n', 0, 9.5, -44, 89, 0.7, 2.8, 'roof'),
  deco('trim_w', -42, 9.5, 0, 2.8, 0.7, 91, 'roof'),
  deco('trim_e', 42, 9.5, 0, 2.8, 0.7, 91, 'roof'),

  // Attacker Spawn Framing
  wall('att_split_l', -18.5, 31, 9, 6.2, 2.2, 'sandstone'),
  wall('att_split_r', 18.5, 31, 9, 6.2, 2.2, 'sandstone'),
  wall('att_corner_sw', -35.5, 35, 11, 7.2, 16, 'plaster'),
  wall('att_corner_se', 35.5, 35, 11, 7.2, 16, 'plaster'),
  deco('att_arch_top', 0, 7.2, 29, 16, 1.1, 2.0, 'roof'),
  deco('att_accent_band', 0, 6.95, 29, 16.2, 0.25, 2.2, 'accent_coral'),
  crate('att_cover_c', 0, 24.5, 3.6, 1.35, 2.0, 'darkstone'),

  // Defender Spawn Framing
  wall('def_split_l', -17.5, -31.5, 9.5, 6.5, 2.4, 'concrete'),
  wall('def_split_r', 17.5, -31.5, 9.5, 6.5, 2.4, 'concrete'),
  wall('def_corner_nw', -36, -36, 10, 7.5, 14, 'plaster'),
  wall('def_corner_ne', 36, -36, 10, 7.5, 14, 'plaster'),
  deco('def_arch_top', 0, 7.2, -29.5, 16, 1.1, 2.0, 'accent_teal'),
  crate('def_cover_c', 0, -25.0, 3.6, 1.4, 1.8, 'darkstone'),

  // Lane Dividers (A Link & B Market doorways)
  wall('div_l_south', -12.5, 10.5, 2.2, 6.8, 22, 'sandstone'),
  wall('div_l_mid', -12.5, -18.5, 2.2, 6.8, 13, 'sandstone'),
  wall('div_l_top', -12.5, -3.5, 2.2, 2.2, 11, 'plaster', 4.6),
  deco('div_l_win', -12.5, 2.8, 10.5, 2.32, 1.6, 4.5, 'glass'),

  wall('div_r_south', 12.5, 10.5, 2.2, 6.8, 22, 'sandstone'),
  wall('div_r_mid', 12.5, -18.5, 2.2, 6.8, 13, 'sandstone'),
  wall('div_r_top', 12.5, -3.5, 2.2, 2.2, 11, 'plaster', 4.6),
  deco('div_r_win', 12.5, 2.8, 10.5, 2.32, 1.6, 4.5, 'glass'),

  // South Choke Walls
  wall('a_main_inner', -21.5, 16, 11, 5.6, 2.2, 'plaster'),
  wall('a_main_outer', -37.5, 16, 7, 5.6, 2.2, 'plaster'),
  wall('b_main_inner', 21.5, 16, 11, 5.6, 2.2, 'plaster'),
  wall('b_main_outer', 37.5, 16, 7, 5.6, 2.2, 'plaster'),
  deco('a_main_awning', -29.5, 4.5, 16, 9, 0.35, 3.2, 'accent_coral'),
  deco('b_main_awning', 29.5, 4.5, 16, 9, 0.35, 3.2, 'accent_teal'),

  crate('a_main_box', -29.5, 9.5, 2.4, 2.2, 2.4, 'woodcrate'),
  crate('a_main_peek', -18.5, 6.2, 2.0, 1.3, 2.0, 'darkstone'),
  crate('b_main_box', 29.5, 9.5, 2.4, 2.2, 2.4, 'woodcrate'),
  crate('b_main_peek', 18.5, 6.2, 2.0, 1.3, 2.0, 'darkstone'),

  // A SITE
  crate('a_rad_tall', -25.0, -8.5, 2.8, 2.8, 2.8, 'radianite'),
  crate('a_rad_low', -22.2, -9.0, 2.0, 1.35, 2.0, 'radianite'),
  crate('a_back_box1', -34.2, -11.5, 3.0, 2.4, 2.6, 'woodcrate'),
  crate('a_back_box2', -34.2, -2.5, 2.2, 1.45, 2.8, 'darkstone'),
  crate('a_gen_box', -23.5, -1.5, 2.6, 2.3, 2.2, 'concrete'),

  wall('a_heaven_deck', -26.5, -24.5, 16, 2.0, 7.0, 'concrete', 0),
  crate('a_heaven_parapet', -26.5, -21.3, 7.2, 1.05, 0.7, 'accent_teal', 2.0),
  wall('a_stair_1', -14.8, -24.5, 1.2, 0.5, 4.2, 'darkstone', 0),
  wall('a_stair_2', -16.0, -24.5, 1.2, 1.0, 4.2, 'darkstone', 0),
  wall('a_stair_3', -17.2, -24.5, 1.2, 1.5, 4.2, 'darkstone', 0),
  wall('a_stair_4', -18.4, -24.5, 1.2, 2.0, 4.2, 'darkstone', 0),
  wall('a_ramp_w1', -35.2, -20.0, 4.2, 1.5, 1.6, 'darkstone', 0),
  wall('a_ramp_w2', -35.2, -18.4, 4.2, 1.0, 1.6, 'darkstone', 0),
  wall('a_ramp_w3', -35.2, -16.8, 4.2, 0.5, 1.6, 'darkstone', 0),

  deco('a_roof_w', -38.5, 5.2, -8.5, 5.0, 0.6, 22, 'roof'),
  deco('a_accent_strip', -25.5, 0.02, -8.5, 11.2, 0.04, 11.2, 'accent_coral'),

  // B SITE
  crate('b_rad_tall', 25.0, -9.2, 2.7, 2.8, 2.7, 'radianite'),
  crate('b_rad_side', 27.6, -8.2, 1.9, 1.35, 2.0, 'woodcrate'),
  crate('b_back_wall', 33.8, -11.0, 2.6, 3.2, 5.0, 'concrete'),
  crate('b_corner_box', 33.5, -1.5, 2.4, 1.45, 2.4, 'darkstone'),
  crate('b_entry_box', 21.8, -1.8, 2.5, 2.2, 2.4, 'woodcrate'),

  wall('b_deck', 26.5, -24.5, 16, 2.0, 7.0, 'concrete', 0),
  crate('b_deck_parapet', 26.5, -21.3, 7.2, 1.05, 0.7, 'accent_coral', 2.0),
  wall('b_stair_1', 14.8, -24.5, 1.2, 0.5, 4.2, 'darkstone', 0),
  wall('b_stair_2', 16.0, -24.5, 1.2, 1.0, 4.2, 'darkstone', 0),
  wall('b_stair_3', 17.2, -24.5, 1.2, 1.5, 4.2, 'darkstone', 0),
  wall('b_stair_4', 18.4, -24.5, 1.2, 2.0, 4.2, 'darkstone', 0),
  wall('b_ramp_e1', 35.2, -20.0, 4.2, 1.5, 1.6, 'darkstone', 0),
  wall('b_ramp_e2', 35.2, -18.4, 4.2, 1.0, 1.6, 'darkstone', 0),
  wall('b_ramp_e3', 35.2, -16.8, 4.2, 0.5, 1.6, 'darkstone', 0),

  deco('b_roof_e', 38.5, 5.2, -8.5, 5.0, 0.6, 22, 'roof'),
  deco('b_accent_strip', 25.5, 0.02, -8.5, 11.2, 0.04, 11.2, 'accent_teal'),

  // MID COURTYARD
  crate('mid_plinth', 0, -2.0, 5.0, 0.5, 5.0, 'darkstone'),
  wall('mid_obelisk', 0, -2.0, 2.4, 6.2, 2.4, 'plaster', 0.5),
  deco('mid_cap', 0, 6.7, -2.0, 3.0, 0.55, 3.0, 'accent_teal'),
  crate('mid_box_sw', -6.8, 12.2, 2.6, 1.6, 2.4, 'woodcrate'),
  crate('mid_box_se', 6.8, 9.8, 2.4, 2.4, 2.4, 'radianite'),
  crate('mid_box_nw', -6.8, -14.8, 2.8, 1.35, 2.0, 'darkstone'),
  crate('mid_box_ne', 6.6, -14.2, 2.5, 2.2, 2.2, 'woodcrate'),
  deco('mid_arch_beam_s', 0, 6.2, 14.5, 23, 0.9, 1.4, 'roof'),
  deco('mid_arch_beam_n', 0, 6.2, -18.5, 23, 0.9, 1.4, 'roof'),

  // Skyline Towers
  deco('tower_nw', -38, 9.5, -39, 9, 8.5, 9, 'sandstone'),
  deco('tower_nw_cap', -38, 18.0, -39, 10.2, 1.1, 10.2, 'roof'),
  deco('tower_ne', 38, 9.5, -39, 9, 11.5, 9, 'plaster'),
  deco('tower_ne_cap', 38, 21.0, -39, 10.2, 1.1, 10.2, 'accent_teal'),
  deco('tower_sw', -38, 9.5, 39, 10, 7.0, 8, 'sandstone'),
  deco('tower_se', 38, 9.5, 39, 8, 9.8, 10, 'sandstone'),
  deco('tower_se_cap', 38, 19.3, 39, 9.2, 1.1, 11.2, 'roof'),

  // Buy-Phase Barriers
  barrier('bar_att_mid', 0, 22.0, 25.0, 0.35),
  barrier('bar_att_a', -27.0, 22.0, 30.0, 0.35),
  barrier('bar_att_b', 27.0, 22.0, 30.0, 0.35),
  barrier('bar_def_mid', 0, -21.5, 25.0, 0.35),
  barrier('bar_def_a', -27.5, -20.2, 30.0, 0.35),
  barrier('bar_def_b', 27.5, -20.2, 30.0, 0.35),
];

export const COLLISION_BOXES: BoxDef[] = MAP_BOXES.filter((b) => b.collides && !b.barrierTeam);
export const BARRIER_BOXES: BoxDef[] = MAP_BOXES.filter((b) => b.barrierTeam === 'both');

// Tactical bot navigation graph
export const WAYPOINTS: Waypoint[] = [
  { id: 'att_spawn', x: 0, y: 0, z: 34, tag: 'att_spawn', neighbors: ['att_a', 'att_mid', 'att_b'] },
  { id: 'att_a', x: -25, y: 0, z: 27, neighbors: ['att_spawn', 'a_main_s', 'att_mid'] },
  { id: 'att_mid', x: 0, y: 0, z: 21, neighbors: ['att_spawn', 'att_a', 'att_b', 'mid_s_l', 'mid_s_r'] },
  { id: 'att_b', x: 25, y: 0, z: 27, neighbors: ['att_spawn', 'b_main_s', 'att_mid'] },

  { id: 'a_main_s', x: -29.5, y: 0, z: 16, tag: 'a_main', neighbors: ['att_a', 'a_main_n'] },
  { id: 'a_main_n', x: -26.0, y: 0, z: 4.5, neighbors: ['a_main_s', 'site_a_front', 'site_a_west'] },
  { id: 'site_a_front', x: -20.5, y: 0, z: -4.5, neighbors: ['a_main_n', 'a_link', 'site_a'] },
  { id: 'site_a_west', x: -30.5, y: 0, z: -7.5, neighbors: ['a_main_n', 'site_a', 'a_back'] },
  { id: 'site_a', x: -25.5, y: 0, z: -13.5, tag: 'site_a', neighbors: ['site_a_front', 'site_a_west', 'a_link', 'a_back'] },
  { id: 'a_link', x: -12.5, y: 0, z: -7.5, tag: 'a_link', neighbors: ['site_a_front', 'site_a', 'mid_n_l'] },
  { id: 'a_back', x: -28.0, y: 0, z: -18.5, tag: 'a_back', neighbors: ['site_a', 'site_a_west', 'def_a'] },

  { id: 'b_main_s', x: 29.5, y: 0, z: 16, tag: 'b_main', neighbors: ['att_b', 'b_main_n'] },
  { id: 'b_main_n', x: 26.0, y: 0, z: 4.5, neighbors: ['b_main_s', 'site_b_front', 'site_b_east'] },
  { id: 'site_b_front', x: 20.5, y: 0, z: -4.5, neighbors: ['b_main_n', 'b_link', 'site_b'] },
  { id: 'site_b_east', x: 30.5, y: 0, z: -7.5, neighbors: ['b_main_n', 'site_b', 'b_back'] },
  { id: 'site_b', x: 25.5, y: 0, z: -13.5, tag: 'site_b', neighbors: ['site_b_front', 'site_b_east', 'b_link', 'b_back'] },
  { id: 'b_link', x: 12.5, y: 0, z: -7.5, tag: 'b_link', neighbors: ['site_b_front', 'site_b', 'mid_n_r'] },
  { id: 'b_back', x: 28.0, y: 0, z: -18.5, tag: 'b_back', neighbors: ['site_b', 'site_b_east', 'def_b'] },

  { id: 'mid_s_l', x: -5.5, y: 0, z: 6.0, tag: 'mid', neighbors: ['att_mid', 'mid_n_l', 'mid_s_r'] },
  { id: 'mid_s_r', x: 5.5, y: 0, z: 6.0, tag: 'mid', neighbors: ['att_mid', 'mid_n_r', 'mid_s_l'] },
  { id: 'mid_n_l', x: -5.5, y: 0, z: -8.5, tag: 'mid', neighbors: ['mid_s_l', 'a_link', 'mid_top'] },
  { id: 'mid_n_r', x: 5.5, y: 0, z: -8.5, tag: 'mid', neighbors: ['mid_s_r', 'b_link', 'mid_top'] },
  { id: 'mid_top', x: 0, y: 0, z: -19.5, neighbors: ['mid_n_l', 'mid_n_r', 'def_spawn'] },

  { id: 'def_spawn', x: 0, y: 0, z: -34, tag: 'def_spawn', neighbors: ['mid_top', 'def_a', 'def_b'] },
  { id: 'def_a', x: -24, y: 0, z: -31, neighbors: ['def_spawn', 'a_back', 'mid_top'] },
  { id: 'def_b', x: 24, y: 0, z: -31, neighbors: ['def_spawn', 'b_back', 'mid_top'] },
];

export const WAYPOINT_BY_ID = new Map(WAYPOINTS.map((w) => [w.id, w]));

export function getSiteAt(x: number, z: number): SiteZone | null {
  for (const s of SITE_ZONES) {
    if (Math.abs(x - s.x) <= s.halfW && Math.abs(z - s.z) <= s.halfD) return s;
  }
  return null;
}

export function clampToMap(x: number, z: number, margin = 1.6): { x: number; z: number } {
  return {
    x: Math.max(-MAP_HALF_W + margin, Math.min(MAP_HALF_W - margin, x)),
    z: Math.max(-MAP_HALF_D + margin, Math.min(MAP_HALF_D - margin, z)),
  };
}

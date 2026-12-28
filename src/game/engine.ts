import * as THREE from 'three';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import type { AgentId } from '../../shared/agents.js';
import { getCallout } from '../../shared/map.js';
import { raycastMap, resolvePlayerPosition } from '../../shared/physics.js';
import {
  BASE_MOVE_SPEED,
  CROUCH_SPEED_MULT,
  EYE_CROUCH_HEIGHT,
  EYE_HEIGHT,
  GRAVITY,
  JUMP_VELOCITY,
  WALK_SPEED_MULT,
  type BuyItemId,
  type CombatRecord,
  type PlayerSnapshot,
  type RoomSnapshot,
  type S2CMessage,
} from '../../shared/protocol.js';
import { WEAPONS, type WeaponId } from '../../shared/weapons.js';
import { SoundEngine } from './audio.js';
import { CharacterMesh } from './character.js';
import type { GameNetwork } from './network.js';
import { ArenaScene } from './scene.js';
import { Viewmodel } from './viewmodel.js';

export interface LocalFrameState {
  x: number; y: number; z: number; yaw: number; pitch: number;
  weapon: WeaponId; spread: number; ads: boolean; scopeStage: number;
  pointerLocked: boolean; flashAlpha: number; flashColor: string;
  damageVignette: number; hitmarkerAlpha: number; hitmarkerHeadshot: boolean;
  spectatingName: string | null; callout: string;
  speed: number; crouching: boolean;
}

export interface EngineCallbacks {
  onRoomUpdate: (room: RoomSnapshot, myId: string) => void;
  onKillBanner: (roundKills: number, victimName: string, headshot: boolean, isAce: boolean) => void;
  onCombatReport: (records: CombatRecord[]) => void;
  onRoundBanner: (eyebrow: string, title: string, sub: string, color?: string) => void;
  onPointerLockChange: (locked: boolean) => void;
  onToast: (msg: string) => void;
  onHudTick: (local: LocalFrameState) => void;
  onToggleBuy: () => void;
  onScoreboardChange: (open: boolean) => void;
}

export class GameEngine {
  private renderer: THREE.WebGLRenderer;
  private camera: THREE.PerspectiveCamera;
  private arena: ArenaScene;
  private viewmodel: Viewmodel;
  private sound = new SoundEngine();
  private network: GameNetwork;
  private cb: EngineCallbacks;
  private chars = new Map<string, CharacterMesh>();

  // 3D Agent Preview turntable for Lobby / Agent Select!
  private previewRoot = new THREE.Group();
  private previewMesh: CharacterMesh | null = null;
  private previewAgent: AgentId = 'zephyr';
  private showPreview = true;

  room: RoomSnapshot | null = null;
  myId = '';

  private px = 0; private py = 0; private pz = 36;
  private vx = 0; private vy = 0; private vz = 0;
  private yaw = 0; private pitch = 0;
  private eyeH = EYE_HEIGHT;
  private grounded = true;
  private crouching = false;
  private walking = false;
  private interacting = false;
  private dashVelX = 0; private dashVelZ = 0; private dashTime = 0;

  private keys = new Set<string>();
  private firing = false;
  private dragAiming = false;
  private lastDragX = 0; private lastDragY = 0;
  private ads = false;
  private scopeStage = 0;
  private sensitivity = 1.0;
  private recoilSpread = 0;
  private viewKickPitch = 0;
  private viewKickYaw = 0;
  private nextShotAt = 0;
  private weapon: WeaponId = 'classic';
  private inputSeq = 0;
  private lastNetSend = 0;
  private footstepDist = 0;
  private nextSpikeBeepAt = 0;
  private lastPhase = '';
  private lastRound = -1;

  private flashAlpha = 0;
  private flashColor = '#fff7c2';
  private flashEndAt = 0;
  private damageVignette = 0;
  private hitmarkerAlpha = 0;
  private hitmarkerHeadshot = false;
  private pointerLocked = false;
  private uiBlocked = true;
  private orbitTime = 0;
  private rafId = 0;
  private lastFrame = performance.now();
  private spectatingName: string | null = null;

  constructor(canvas: HTMLCanvasElement, network: GameNetwork, cb: EngineCallbacks) {
    this.network = network;
    this.cb = cb;

    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    this.renderer.setSize(window.innerWidth, window.innerHeight);
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.08;

    const pmrem = new THREE.PMREMGenerator(this.renderer);
    const envTex = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
    this.arena = new ArenaScene();
    this.arena.scene.environment = envTex;
    pmrem.dispose();

    this.camera = new THREE.PerspectiveCamera(78, window.innerWidth / window.innerHeight, 0.06, 360);
    this.camera.rotation.order = 'YXZ';

    this.viewmodel = new Viewmodel();
    this.camera.add(this.viewmodel.group);
    this.arena.scene.add(this.camera);

    // Stage pedestal in center courtyard for Lobby / Agent Select preview
    const pedestal = new THREE.Mesh(
      new THREE.CylinderGeometry(1.15, 1.35, 0.25, 24),
      new THREE.MeshStandardMaterial({ color: 0x1c2633, roughness: 0.35, metalness: 0.65 })
    );
    pedestal.position.set(0, 0.12, 16);
    const pedRing = new THREE.Mesh(
      new THREE.TorusGeometry(1.18, 0.035, 8, 32),
      new THREE.MeshBasicMaterial({ color: 0x2de2e6 })
    );
    pedRing.rotation.x = Math.PI / 2; pedRing.position.set(0, 0.25, 16);
    this.previewRoot.position.set(0, 0.25, 16);
    this.arena.scene.add(pedestal, pedRing, this.previewRoot);
    this.setPreviewAgent('zephyr');

    this.bindEvents(canvas);
    this.network.subscribe((msg) => this.handleServerMessage(msg));
    this.loop();
  }

  setPreviewAgent(agent: AgentId) {
    if (this.previewAgent === agent && this.previewMesh) return;
    this.previewAgent = agent;
    if (this.previewMesh) this.previewRoot.remove(this.previewMesh.root);
    this.previewMesh = new CharacterMesh(agent, 'defense', agent.toUpperCase(), true);
    this.previewMesh.setWeapon('vandal');
    this.previewMesh.root.position.set(0, 0, 0);
    this.previewRoot.add(this.previewMesh.root);
  }

  setSensitivity(v: number) { this.sensitivity = Math.max(0.2, Math.min(2.5, v)); }
  setMuted(m: boolean) { this.sound.muted = m; }

  setUiBlocked(blocked: boolean) {
    this.uiBlocked = blocked;
    if (blocked) { this.firing = false; this.keys.clear(); this.interacting = false; this.dragAiming = false; }
  }

  requestPointerLock() {
    this.sound.unlock();
    const canvas = this.renderer.domElement;
    if (document.pointerLockElement !== canvas) {
      try {
        const res = canvas.requestPointerLock?.() as unknown as Promise<void> | undefined;
        res?.catch?.(() => {});
      } catch {}
    }
  }

  exitPointerLock() {
    if (document.pointerLockElement) document.exitPointerLock?.();
  }

  buyItem(item: BuyItemId) { this.sound.unlock(); this.network.send({ type: 'buy', item }); }
  sellItem(item: 'primary' | 'secondary' | 'shield' | 'charge_C' | 'charge_Q' | 'charge_E') { this.sound.unlock(); this.network.send({ type: 'sell', item }); }
  readyBuy() { this.network.send({ type: 'ready_buy' }); this.cb.onToast('READY FOR ROUND START'); }

  getMe(): PlayerSnapshot | null {
    if (!this.room || !this.myId) return null;
    return this.room.players.find((p) => p.id === this.myId) ?? null;
  }

  private bindEvents(canvas: HTMLCanvasElement) {
    window.addEventListener('resize', () => {
      this.camera.aspect = window.innerWidth / window.innerHeight;
      this.camera.updateProjectionMatrix();
      this.renderer.setSize(window.innerWidth, window.innerHeight);
    });

    document.addEventListener('pointerlockchange', () => {
      this.pointerLocked = document.pointerLockElement === canvas;
      if (!this.pointerLocked) { this.firing = false; this.keys.clear(); this.interacting = false; }
      this.cb.onPointerLockChange(this.pointerLocked);
    });

    document.addEventListener('mousemove', (e) => {
      if (this.uiBlocked) return;
      if (this.pointerLocked) {
        this.applyLookDelta(e.movementX, e.movementY);
      } else if (this.dragAiming) {
        this.applyLookDelta(e.clientX - this.lastDragX, e.clientY - this.lastDragY);
        this.lastDragX = e.clientX;
        this.lastDragY = e.clientY;
      }
    });

    canvas.addEventListener('mousedown', (e) => {
      this.sound.unlock();
      if (!this.isPlayablePhase()) return;
      if (this.uiBlocked) return;

      if (!this.pointerLocked) {
        this.requestPointerLock();
        // Smooth fallback if pointer lock is blocked by browser/iframe
        this.dragAiming = true;
        this.lastDragX = e.clientX;
        this.lastDragY = e.clientY;
      }

      if (e.button === 0) {
        this.firing = true;
        this.tryShoot(false);
      } else if (e.button === 2) {
        this.handleRightClick();
      }
    });

    window.addEventListener('mouseup', (e) => {
      this.dragAiming = false;
      if (e.button === 0) this.firing = false;
      if (e.button === 2 && WEAPONS[this.weapon].adsZoomStages === undefined) this.ads = false;
    });

    canvas.addEventListener('contextmenu', (e) => e.preventDefault());

    canvas.addEventListener('wheel', (e) => {
      if (this.uiBlocked || !this.room) return;
      const me = this.getMe(); if (!me || !me.alive) return;
      const list: WeaponId[] = [];
      if (me.primary) list.push(me.primary);
      list.push(me.secondary, 'knife');
      if (me.ultActive) list.push('stormblade');
      const idx = Math.max(0, list.indexOf(this.weapon));
      this.switchWeapon(list[(idx + (e.deltaY > 0 ? 1 : -1) + list.length) % list.length]);
    }, { passive: true });

    window.addEventListener('keydown', (e) => {
      if (['Tab', 'Space', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'].includes(e.code) && this.isPlayablePhase()) {
        e.preventDefault();
      }
      if (e.code === 'Tab' && this.isPlayablePhase()) { this.cb.onScoreboardChange(true); return; }
      if (!this.isPlayablePhase()) return;

      if (e.code === 'Escape' && !e.repeat) {
        if (document.getElementById('buy-overlay') && !document.getElementById('buy-overlay')!.classList.contains('hidden')) {
          this.cb.onToggleBuy();
        } else if (!this.pointerLocked) {
          this.cb.onPointerLockChange(false);
        }
        return;
      }
      if (e.code === 'KeyB' && !e.repeat) { this.cb.onToggleBuy(); return; }
      if (e.code === 'F1' && !e.repeat && this.room?.phase === 'buy') { this.readyBuy(); return; }
      if (this.uiBlocked) return;

      this.keys.add(e.code);
      if (e.code === 'KeyF' || e.code === 'Digit4') this.interacting = true;
      if (e.code === 'KeyR' && !e.repeat) this.network.send({ type: 'reload' });
      if (e.code === 'Digit1' && !e.repeat) { const me = this.getMe(); if (me?.primary) this.switchWeapon(me.primary); }
      if (e.code === 'Digit2' && !e.repeat) { const me = this.getMe(); this.switchWeapon(me?.secondary ?? 'classic'); }
      if (e.code === 'Digit3' && !e.repeat) this.switchWeapon('knife');
      if (e.code === 'KeyC' && !e.repeat) this.castAbility('C');
      if (e.code === 'KeyQ' && !e.repeat) this.castAbility('Q');
      if (e.code === 'KeyE' && !e.repeat) this.castAbility('E');
      if (e.code === 'KeyX' && !e.repeat) this.castAbility('X');
    });

    window.addEventListener('keyup', (e) => {
      this.keys.delete(e.code);
      if (e.code === 'KeyF' || e.code === 'Digit4') this.interacting = false;
      if (e.code === 'Tab') this.cb.onScoreboardChange(false);
    });
  }

  private applyLookDelta(dx: number, dy: number) {
    const zoomScale = this.scopeStage === 2 ? 0.3 : this.scopeStage === 1 ? 0.5 : this.ads ? 0.78 : 1.0;
    const sens = 0.0021 * this.sensitivity * zoomScale;
    this.yaw -= dx * sens;
    this.pitch = Math.max(-Math.PI * 0.48, Math.min(Math.PI * 0.48, this.pitch - dy * sens));
    this.viewmodel.addSway(dx, dy);
  }

  private isPlayablePhase(): boolean {
    return !!this.room && (this.room.phase === 'buy' || this.room.phase === 'live' || this.room.phase === 'post');
  }

  private switchWeapon(id: WeaponId) {
    if (this.weapon === id) return;
    this.weapon = id; this.ads = false; this.scopeStage = 0; this.recoilSpread = 0;
    this.nextShotAt = performance.now() + WEAPONS[id].equipTime * 1000;
    this.viewmodel.setWeapon(id);
    this.network.send({ type: 'switch_weapon', weapon: id });
  }

  private handleRightClick() {
    const def = WEAPONS[this.weapon];
    if (def.category === 'melee' || this.weapon === 'classic' || this.weapon === 'stormblade') {
      this.tryShoot(true);
      return;
    }
    if (def.adsZoomStages) {
      this.scopeStage = (this.scopeStage + 1) % (def.adsZoomStages.length + 1);
      this.ads = this.scopeStage > 0;
    } else if (this.weapon === 'bulldog' && this.ads) {
      this.tryShoot(true);
    } else {
      this.ads = !this.ads;
    }
  }

  private getForwardVec() {
    const p = this.pitch + this.viewKickPitch;
    const y = this.yaw + this.viewKickYaw;
    return { x: -Math.sin(y) * Math.cos(p), y: Math.sin(p), z: -Math.cos(y) * Math.cos(p) };
  }

  private computeSpread(): number {
    const def = WEAPONS[this.weapon];
    let s = this.ads ? def.adsSpread : def.baseSpread;
    if (this.crouching) s *= def.crouchSpreadMult;
    const speed = Math.hypot(this.vx, this.vz);
    if (!this.grounded && this.weapon !== 'stormblade') s += def.airSpreadAdd;
    else if (speed > 1.2) s += def.moveSpreadAdd * Math.min(1, speed / BASE_MOVE_SPEED);
    return s + this.recoilSpread;
  }

  private tryShoot(altFire: boolean) {
    const me = this.getMe();
    if (!me || !me.alive || !this.room || (this.room.phase !== 'live' && this.room.phase !== 'post')) return;
    if (me.reloading) return;
    const now = performance.now();
    if (now < this.nextShotAt) return;
    const def = WEAPONS[this.weapon];
    if (def.magSize > 0 && me.ammo[this.weapon] <= 0 && this.room.settings.mode !== 'range') {
      this.network.send({ type: 'reload' });
      return;
    }
    this.nextShotAt = now + 1000 / def.fireRate;
    const origin = { x: this.px, y: this.py + this.eyeH, z: this.pz };
    const dir = this.getForwardVec();
    const spread = this.computeSpread();

    this.network.send({ type: 'shoot', origin, dir, weapon: this.weapon, altFire, ads: this.ads, spread, clientTime: Date.now() });

    this.viewmodel.triggerFire(this.weapon === 'operator' || this.weapon === 'judge' ? 1.8 : 1.0);
    this.sound.playShot(this.weapon, 0);
    this.recoilSpread = Math.min(def.maxRecoilSpread, this.recoilSpread + def.recoilSpreadPerShot);
    this.viewKickPitch = Math.min(0.14, this.viewKickPitch + def.kickPitch);
    this.viewKickYaw += (Math.random() - 0.5) * def.kickYaw * 2;
    if (def.adsZoomStages && this.scopeStage > 0) { this.scopeStage = 0; this.ads = false; }
  }

  private castAbility(slot: 'C' | 'Q' | 'E' | 'X') {
    const me = this.getMe();
    if (!me || !me.alive || !this.room || (this.room.phase !== 'live' && this.room.phase !== 'post')) return;
    const isRange = this.room.settings.mode === 'range';
    if (slot === 'X' && !isRange && me.ultPoints < me.ultRequired) {
      this.cb.onToast(`ULTIMATE: ${me.ultPoints}/${me.ultRequired} POINTS`);
      return;
    }
    if (slot !== 'X' && !isRange && me.charges[slot] <= 0) return;

    const origin = { x: this.px, y: this.py + this.eyeH, z: this.pz };
    const dir = this.getForwardVec();

    // Movement vector for directional dash (Zephyr E)
    let fwd = 0; let right = 0;
    if (this.keys.has('KeyW')) fwd += 1; if (this.keys.has('KeyS')) fwd -= 1;
    if (this.keys.has('KeyD')) right += 1; if (this.keys.has('KeyA')) right -= 1;
    if (fwd === 0 && right === 0) fwd = 1;
    const moveDirX = -Math.sin(this.yaw) * fwd + Math.cos(this.yaw) * right;
    const moveDirZ = -Math.cos(this.yaw) * fwd - Math.sin(this.yaw) * right;
    const ml = Math.hypot(moveDirX, moveDirZ) || 1;

    // Immediate local wind feel for Zephyr Dash/Updraft
    if (me.agent === 'zephyr' && slot === 'E') {
      this.dashVelX = (moveDirX / ml) * 22;
      this.dashVelZ = (moveDirZ / ml) * 22;
      this.dashTime = 0.24;
      this.vy = Math.max(this.vy, 2.2);
      this.sound.playDash();
    } else if (me.agent === 'zephyr' && slot === 'Q') {
      this.vy = 11.8;
      this.grounded = false;
      this.sound.playDash();
    } else if (slot === 'C' || slot === 'Q' || slot === 'E') {
      this.sound.playShot('stormblade', 0);
    }

    const hit = raycastMap(origin, dir, me.agent === 'umbra' && slot === 'E' ? 44 : 30, this.room.walls);
    const target = hit ? { x: hit.point.x, y: 0, z: hit.point.z } : undefined;
    this.network.send({ type: 'cast_ability', slot, origin, dir, target, moveDirX: moveDirX / ml, moveDirZ: moveDirZ / ml });
  }

  private handleServerMessage(msg: S2CMessage) {
    if (msg.type === 'welcome') { this.myId = msg.playerId; this.applySnapshot(msg.room, true); return; }
    if (msg.type === 'state') { this.applySnapshot(msg.room, false); return; }
    if (msg.type === 'combat_report') { this.cb.onCombatReport(msg.records); return; }

    if (msg.type === 'shot') {
      const isMe = msg.shooterId === this.myId;
      const shooter = this.room?.players.find((p) => p.id === msg.shooterId);
      const isEnemy = shooter ? shooter.team !== this.getMe()?.team : true;
      for (const end of msg.ends) {
        this.arena.spawnTracer(msg.origin, end, msg.weapon === 'stormblade' ? 0x5ce1ff : isEnemy ? 0xff9f52 : 0xfff3b0, msg.weapon === 'operator' ? 0.14 : 0.085, msg.weapon === 'operator' ? 0.025 : 0.015);
      }
      for (const wh of msg.wallHits) {
        this.arena.spawnImpactSparks(wh.point, wh.normal, false);
        this.arena.spawnBulletDecal(wh.point, wh.normal);
      }
      if (msg.hitPlayerIds.length > 0 && msg.ends[0]) {
        this.arena.spawnImpactSparks(msg.ends[0], { x: 0, y: 1, z: 0 }, true);
      }
      if (!isMe) {
        const d = Math.hypot(msg.origin.x - this.px, msg.origin.z - this.pz);
        this.sound.playShot(msg.weapon, d);
      }
      return;
    }

    if (msg.type === 'damage_feedback') {
      this.hitmarkerAlpha = 1.0; this.hitmarkerHeadshot = msg.zone === 'head';
      if (msg.killed) {
        this.sound.playKill(msg.roundKills, msg.zone === 'head');
        this.cb.onKillBanner(msg.roundKills, msg.victimName, msg.zone === 'head', msg.isAce);
      } else {
        this.sound.playHit(msg.zone === 'head');
      }
      return;
    }

    if (msg.type === 'took_damage') {
      this.damageVignette = Math.min(1, this.damageVignette + (msg.killed ? 1.0 : 0.65));
      if (!msg.killed) this.sound.playHit(false);
      return;
    }

    if (msg.type === 'flash_detonate') {
      this.arena.spawnFlashPop(msg.x, msg.y, msg.z, msg.color === '#6b3dff' ? 0x7c4dff : 0xfff3a0);
      if (msg.blindDuration > 0.1) {
        this.flashColor = msg.color;
        this.flashAlpha = Math.max(this.flashAlpha, Math.min(1, msg.strength * 1.15));
        this.flashEndAt = Math.max(this.flashEndAt, performance.now() + msg.blindDuration * 1000);
        this.sound.playFlash(msg.strength);
      }
      return;
    }

    if (msg.type === 'dash_event') {
      this.arena.spawnDashRing(msg.x, msg.y, msg.z, msg.dirX, msg.dirZ, msg.color);
      if (msg.playerId !== this.myId) this.sound.playDash();
      return;
    }

    if (msg.type === 'teleport_event') {
      this.arena.spawnFlashPop(msg.from.x, msg.from.y + 1, msg.from.z, msg.color);
      this.arena.spawnFlashPop(msg.to.x, msg.to.y + 1, msg.to.z, msg.color);
      if (msg.playerId === this.myId) { this.px = msg.to.x; this.py = msg.to.y; this.pz = msg.to.z; }
      this.sound.playSmoke();
      return;
    }

    if (msg.type === 'beam_event') {
      this.arena.spawnTracer(msg.from, msg.to, msg.color, 0.45, 0.42);
      return;
    }

    if (msg.type === 'smoke_deploy') { this.sound.playSmoke(); return; }

    if (msg.type === 'round_event') {
      const me = this.getMe();
      if (msg.kind === 'round_start') {
        this.sound.playRoundStinger('start');
        this.cb.onRoundBanner(`ROUND ${this.room?.round ?? 1}`, msg.text ?? 'ROUND START', 'PLAY TO WIN', '#2de2e6');
      } else if (msg.kind === 'spike_planted') {
        this.sound.playRoundStinger('plant');
        this.cb.onRoundBanner('ALERT', `SPIKE PLANTED — ${msg.site}`, 'DEFUSE OR DETONATE', '#ff4655');
      } else if (msg.kind === 'spike_defused') {
        this.sound.playRoundStinger('defuse');
        this.cb.onRoundBanner('DEFENSE', 'SPIKE DEFUSED', '', '#2de2e6');
      } else if (msg.kind === 'spike_exploded') {
        this.sound.playShot('operator', 0);
        this.cb.onRoundBanner('DETONATION', 'SPIKE EXPLODED', '', '#f5c542');
      } else if (msg.kind === 'round_end' && msg.winner) {
        const won = me ? msg.winner === me.team : false;
        this.sound.playRoundStinger(won ? 'win' : 'loss');
        this.cb.onRoundBanner(won ? 'ROUND WON' : 'ROUND LOST', msg.winner === 'attack' ? 'ATTACKERS WIN' : 'DEFENDERS WIN', msg.reason ?? '', won ? '#39ff9f' : '#ff4655');
      } else if (msg.kind === 'halftime') {
        this.cb.onRoundBanner('HALFTIME', 'SIDES SWAPPED', 'PISTOL ROUND RESET', '#f5c542');
      } else if (msg.text) {
        this.cb.onToast(msg.text);
      }
      return;
    }

    if (msg.type === 'sfx') {
      if (msg.kind === 'buy') this.sound.playBuy();
      if (msg.kind === 'sell') this.sound.playSell();
      if (msg.kind === 'reload' && msg.playerId === this.myId) this.sound.playReload();
      if (msg.kind === 'heal') this.sound.playHeal();
      if (msg.kind === 'wall') this.sound.playWall();
      if (msg.kind === 'recon') this.sound.playRecon();
      if (msg.kind === 'orb') this.sound.playOrb();
      if (msg.kind === 'ult_ready') { this.sound.playUltReady(); this.cb.onToast('ULTIMATE READY [X]'); }
      if (msg.kind === 'plant_start') this.cb.onToast('SPIKE PLANTING...');
      if (msg.kind === 'defuse_start') this.cb.onToast('SPIKE DEFUSING...');
      if (msg.kind === 'defuse_half') this.cb.onToast('DEFUSE HALFWAY CHECKPOINT');
    }
  }

  private applySnapshot(room: RoomSnapshot, initial: boolean) {
    this.room = room;
    const me = this.getMe();
    const inStage = room.phase === 'lobby' || room.phase === 'agent_select' || room.phase === 'ended';
    this.showPreview = inStage;

    if (me && (initial || room.round !== this.lastRound || ((this.lastPhase === 'lobby' || this.lastPhase === 'agent_select') && (room.phase === 'buy' || room.phase === 'live')))) {
      this.px = me.x; this.py = me.y; this.pz = me.z;
      this.vx = 0; this.vy = 0; this.vz = 0; this.yaw = me.yaw; this.pitch = 0;
      this.dashTime = 0; this.ads = false; this.scopeStage = 0; this.recoilSpread = 0; this.flashAlpha = 0;
      this.weapon = me.weapon;
      this.viewmodel.setAgent(me.agent);
      this.viewmodel.setWeapon(me.weapon);
      this.lastRound = room.round;
    } else if (me && me.weapon !== this.weapon && (room.phase === 'buy' || me.ultActive || (me.weapon !== 'knife' && this.weapon === 'stormblade'))) {
      this.weapon = me.weapon;
      this.viewmodel.setWeapon(me.weapon);
    }

    // Sync teleport/respawn jumps (e.g. DM respawn)
    if (me && me.alive && Math.hypot(me.x - this.px, me.z - this.pz) > 12 && room.phase === 'live') {
      this.px = me.x; this.py = me.y; this.pz = me.z;
    }
    this.lastPhase = room.phase;

    const activeIds = new Set<string>();
    for (const p of room.players) {
      if (p.id === this.myId) continue;
      activeIds.add(p.id);
      const isAlly = me ? (room.settings.mode !== 'deathmatch' && p.team === me.team) : false;
      let ch = this.chars.get(p.id);
      if (!ch || ch.getAgent() !== p.agent) {
        if (ch) this.arena.scene.remove(ch.root);
        ch = new CharacterMesh(p.agent, p.team, p.name, isAlly);
        ch.root.position.set(p.x, p.y, p.z);
        this.arena.scene.add(ch.root);
        this.chars.set(p.id, ch);
      }
    }
    for (const [id, ch] of this.chars.entries()) {
      if (!activeIds.has(id)) { this.arena.scene.remove(ch.root); this.chars.delete(id); }
    }

    this.cb.onRoomUpdate(room, this.myId);
  }

  private updateMovement(dt: number, me: PlayerSnapshot) {
    if (!this.room || !me.alive) return;
    this.crouching = !this.uiBlocked && (this.keys.has('ControlLeft') || this.keys.has('ControlRight'));
    this.walking = !this.uiBlocked && (this.keys.has('ShiftLeft') || this.keys.has('ShiftRight'));

    // Optional keyboard look arrows for accessibility
    if (!this.uiBlocked) {
      if (this.keys.has('ArrowLeft')) this.yaw += dt * 2.2;
      if (this.keys.has('ArrowRight')) this.yaw -= dt * 2.2;
      if (this.keys.has('ArrowUp')) this.pitch = Math.min(1.4, this.pitch + dt * 1.4);
      if (this.keys.has('ArrowDown')) this.pitch = Math.max(-1.4, this.pitch - dt * 1.4);
    }

    let fwd = 0; let right = 0;
    if (!this.uiBlocked) {
      if (this.keys.has('KeyW')) fwd += 1; if (this.keys.has('KeyS')) fwd -= 1;
      if (this.keys.has('KeyD')) right += 1; if (this.keys.has('KeyA')) right -= 1;
    }

    const def = WEAPONS[this.weapon];
    let maxSpd = BASE_MOVE_SPEED * def.moveSpeedMult;
    if (this.crouching) maxSpd *= CROUCH_SPEED_MULT;
    else if (this.walking) maxSpd *= WALK_SPEED_MULT;
    if (this.ads) maxSpd *= 0.78;
    if (Date.now() < me.slowedUntil) maxSpd *= 0.5;
    if (me.planting || me.defusing) maxSpd = 0;

    let wishX = -Math.sin(this.yaw) * fwd + Math.cos(this.yaw) * right;
    let wishZ = -Math.cos(this.yaw) * fwd - Math.sin(this.yaw) * right;
    const wl = Math.hypot(wishX, wishZ);
    if (wl > 0) { wishX /= wl; wishZ /= wl; }

    if (this.dashTime > 0) {
      this.dashTime = Math.max(0, this.dashTime - dt);
      this.vx = this.dashVelX; this.vz = this.dashVelZ;
      this.dashVelX *= Math.pow(0.08, dt); this.dashVelZ *= Math.pow(0.08, dt);
    } else {
      const accel = this.grounded ? (wl > 0 ? 18 : 22) : 4.2;
      this.vx += (wishX * maxSpd - this.vx) * Math.min(1, accel * dt);
      this.vz += (wishZ * maxSpd - this.vz) * Math.min(1, accel * dt);
    }

    if (!this.uiBlocked && this.keys.has('Space') && this.grounded && !me.planting && !me.defusing) {
      this.vy = JUMP_VELOCITY; this.grounded = false;
    }

    this.vy -= GRAVITY * dt;
    const res = resolvePlayerPosition(this.px + this.vx * dt, this.py + this.vy * dt, this.pz + this.vz * dt, this.crouching, this.room.phase === 'buy', this.room.walls);
    this.px = res.x; this.pz = res.z;
    if (this.py + this.vy * dt <= res.floorY + 0.02 && this.vy <= 0) {
      this.py = res.floorY; this.vy = 0; this.grounded = true;
    } else {
      this.py = res.y;
      this.grounded = this.py <= res.floorY + 0.05 && this.vy <= 0;
      if (this.grounded) this.py = res.floorY;
    }

    this.eyeH += ((this.crouching ? EYE_CROUCH_HEIGHT : EYE_HEIGHT) - this.eyeH) * Math.min(1, dt * 16);
    const spd = Math.hypot(this.vx, this.vz);
    if (this.grounded && spd > 2.0 && !this.walking && !this.crouching) {
      this.footstepDist += spd * dt;
      if (this.footstepDist > 2.35) { this.footstepDist = 0; this.sound.playFootstep(0.08); }
    }

    const now = performance.now();
    if (now - this.lastNetSend >= 38) {
      this.lastNetSend = now;
      this.network.send({
        type: 'input', seq: ++this.inputSeq, x: this.px, y: this.py, z: this.pz,
        vx: this.vx, vy: this.vy, vz: this.vz, yaw: this.yaw, pitch: this.pitch,
        crouching: this.crouching, walking: this.walking, grounded: this.grounded, interacting: this.interacting,
      });
    }
  }

  private loop = () => {
    this.rafId = requestAnimationFrame(this.loop);
    const nowP = performance.now();
    const dt = Math.min(0.05, (nowP - this.lastFrame) / 1000);
    this.lastFrame = nowP;
    const nowMs = Date.now();
    const room = this.room;
    const me = this.getMe();

    this.arena.updateBarriers(room?.phase === 'buy', nowMs);
    if (room) {
      this.arena.updateSmokes(room.smokes, nowMs, dt);
      this.arena.updateHazards(room.hazards, nowMs);
      this.arena.updateProjectiles(room.projectiles, dt);
      this.arena.updateWalls(room.walls);
      this.arena.updateUltOrbs(room.ultOrbs, nowMs, dt);
      this.arena.updateSpike(room.spike, nowMs, dt);

      if (room.spike.state === 'planted' && nowP >= this.nextSpikeBeepAt) {
        const rem = Math.max(0, (room.spike.detonateAt - nowMs) / 1000);
        this.nextSpikeBeepAt = nowP + (rem < 5 ? 140 : rem < 10 ? 280 : rem < 20 ? 520 : 950);
        this.sound.playSpikeBeep(1 - Math.min(1, rem / 35));
      }

      for (const p of room.players) {
        if (p.id === this.myId) continue;
        const ch = this.chars.get(p.id);
        const isAlly = me ? (room.settings.mode !== 'deathmatch' && p.team === me.team) : false;
        if (ch) ch.update(p, dt, nowMs, isAlly);
      }
    }
    this.arena.updateEffects(dt);

    const def = WEAPONS[this.weapon];
    this.recoilSpread = Math.max(0, this.recoilSpread - def.recoilRecovery * dt);
    this.viewKickPitch *= Math.pow(0.0005, dt);
    this.viewKickYaw *= Math.pow(0.0005, dt);
    this.damageVignette = Math.max(0, this.damageVignette - dt * 1.9);
    this.hitmarkerAlpha = Math.max(0, this.hitmarkerAlpha - dt * 4.5);
    if (nowP > this.flashEndAt) this.flashAlpha = Math.max(0, this.flashAlpha - dt * 1.8);

    if (this.firing && !this.uiBlocked && def.automatic) this.tryShoot(false);

    // Stage showcase camera for Lobby / Agent Select / Arsenal
    this.previewRoot.visible = this.showPreview;
    if (this.showPreview || !room || !me || room.phase === 'lobby' || room.phase === 'agent_select' || room.phase === 'ended') {
      this.viewmodel.group.visible = false;
      this.orbitTime += dt * 0.4;
      if (this.previewMesh) {
        this.previewMesh.root.rotation.y = Math.sin(this.orbitTime * 0.65) * 0.42 + Math.PI;
        this.previewMesh.animateShowcase(dt);
      }
      this.camera.position.set(0.18, 1.48, 19.65);
      this.camera.lookAt(-0.08, 1.24, 16);
      this.camera.fov = 50;
      this.camera.updateProjectionMatrix();
      this.spectatingName = null;
    } else if (me.alive) {
      this.spectatingName = null;
      this.updateMovement(dt, me);
      this.camera.position.set(this.px, this.py + this.eyeH, this.pz);
      this.camera.rotation.set(this.pitch + this.viewKickPitch, this.yaw + this.viewKickYaw, 0, 'YXZ');

      let fov = 78;
      if (def.adsZoomStages && this.scopeStage > 0) fov = 78 * def.adsZoomStages[this.scopeStage - 1];
      else if (this.ads) fov = 78 * def.adsFovMult;
      if (this.dashTime > 0) fov += 11;
      this.camera.fov += (fov - this.camera.fov) * Math.min(1, dt * 16);
      this.camera.updateProjectionMatrix();

      this.viewmodel.update(dt, Math.hypot(this.vx, this.vz), this.grounded, this.ads, me.reloading, !!def.adsZoomStages && this.scopeStage > 0, me.ammo.stormblade);
    } else {
      this.viewmodel.group.visible = false;
      const ally = room.players.find((p) => p.alive && p.team === me.team) ?? room.players.find((p) => p.alive);
      if (ally) {
        this.spectatingName = ally.name;
        this.camera.position.lerp(new THREE.Vector3(ally.x + Math.sin(ally.yaw) * 3.8, ally.y + 3.2, ally.z + Math.cos(ally.yaw) * 3.8), Math.min(1, dt * 6));
        this.camera.lookAt(ally.x, ally.y + 1.35, ally.z);
      }
      this.camera.fov = 72; this.camera.updateProjectionMatrix();
    }

    this.renderer.render(this.arena.scene, this.camera);

    this.cb.onHudTick({
      x: this.px, y: this.py, z: this.pz, yaw: this.yaw, pitch: this.pitch,
      weapon: this.weapon, spread: this.computeSpread(), ads: this.ads, scopeStage: this.scopeStage,
      pointerLocked: this.pointerLocked, flashAlpha: this.flashAlpha, flashColor: this.flashColor,
      damageVignette: this.damageVignette, hitmarkerAlpha: this.hitmarkerAlpha, hitmarkerHeadshot: this.hitmarkerHeadshot,
      spectatingName: this.spectatingName, callout: getCallout(this.px, this.pz),
      speed: Math.hypot(this.vx, this.vz), crouching: this.crouching,
    });
  };

  dispose() { cancelAnimationFrame(this.rafId); this.renderer.dispose(); }
  getPreviewAgent(): AgentId { return this.previewAgent; }
}

import { AGENT_LIST, AGENTS, type AgentId } from '../../shared/agents.js';
import { COLLISION_BOXES, MAP_HALF_D, MAP_HALF_W, SITE_ZONES, getSiteAt } from '../../shared/map.js';
import type { BuyItemId, CombatRecord, GameMode, PlayerSnapshot, RoomSnapshot } from '../../shared/protocol.js';
import {
  ARSENAL_LIST,
  BUYABLE_RIFLES,
  BUYABLE_SIDEARMS,
  BUYABLE_SMGS_SHOTGUNS,
  BUYABLE_SNIPERS_HEAVY,
  SHIELD_COSTS,
  WEAPONS,
  type WeaponId,
} from '../../shared/weapons.js';
import type { LocalFrameState } from '../game/engine.js';

function $(id: string): HTMLElement { return document.getElementById(id)!; }

export interface MatchHistoryEntry {
  date: string;
  mode: GameMode;
  agent: AgentId;
  result: 'WIN' | 'LOSS' | 'DONE';
  score: string;
  kda: string;
}

export interface HudActions {
  onPlayClicked: (name: string, mode: GameMode) => void;
  onQuickRange: (name: string) => void;
  onCreateParty: (name: string, mode: GameMode) => void;
  onJoinRoom: (code: string, name: string) => void;
  onLeaveRoom: () => void;
  onSettingsChange: (patch: { botFill?: boolean; teamSize?: number; roundsToWin?: number; mode?: GameMode }) => void;
  onSelectAgent: (agent: AgentId, lock: boolean) => void;
  onPreviewAgent: (agent: AgentId) => void;
  onBuy: (item: BuyItemId) => void;
  onSell: (item: 'primary' | 'secondary' | 'shield' | 'charge_C' | 'charge_Q' | 'charge_E') => void;
  onCloseBuy: () => void;
  onResume: () => void;
  onRematch: () => void;
  onBackToLobby: () => void;
  onSensitivity: (val: number) => void;
  onMute: (muted: boolean) => void;
  onCopyInvite: () => void;
  onInstallApp: () => void;
}

export class HudManager {
  private actions: HudActions;
  private minimapCtx: CanvasRenderingContext2D;
  private lastRoom: RoomSnapshot | null = null;
  private myId = '';
  private selectedMode: GameMode = 'unrated';
  private pickedAgent: AgentId = 'zephyr';
  private bannerTimer = 0;
  private killTimer = 0;
  private toastTimer = 0;
  private reportTimer = 0;
  private lastAsStripKey = '';

  constructor(actions: HudActions) {
    this.actions = actions;
    this.minimapCtx = ($('minimap-canvas') as HTMLCanvasElement).getContext('2d')!;
    this.bindUI();
    this.renderPartyCards(null);
    this.renderAgentsTab('zephyr');
    this.renderArsenalTab();
    this.renderCareerTab();
    this.setCrosshairColor('#39ff9f');
  }

  private getName(): string {
    const val = ($('input-name') as HTMLInputElement).value.trim().toUpperCase().slice(0, 14) || 'STRIKER';
    localStorage.setItem('valence_name', val);
    return val;
  }

  private bindUI() {
    const nameIn = $('input-name') as HTMLInputElement;
    const saved = localStorage.getItem('valence_name');
    if (saved) nameIn.value = saved;

    // Top Nav tabs
    document.querySelectorAll<HTMLButtonElement>('.nav-tab').forEach((btn) => {
      btn.addEventListener('click', () => {
        const tab = btn.dataset.tab!;
        document.querySelectorAll('.nav-tab').forEach((b) => b.classList.toggle('active', b === btn));
        document.querySelectorAll('.tab-view').forEach((v) => v.classList.toggle('active', v.id === `tab-${tab}`));
        if (tab === 'career') this.renderCareerTab();
      });
    });

    // Mode pills
    document.querySelectorAll<HTMLButtonElement>('.mode-pill').forEach((btn) => {
      btn.addEventListener('click', () => {
        const mode = btn.dataset.mode as GameMode;
        this.selectedMode = mode;
        document.querySelectorAll('.mode-pill').forEach((b) => b.classList.toggle('active', b === btn));
        $('play-mode-sub').textContent = `${mode.toUpperCase()} • SOLIS`;
        if (this.lastRoom && this.lastRoom.phase === 'lobby' && this.lastRoom.hostId === this.myId) {
          this.actions.onSettingsChange({ mode });
        }
      });
    });

    $('btn-play-main').addEventListener('click', () => this.actions.onPlayClicked(this.getName(), this.selectedMode));
    $('btn-quick-range').addEventListener('click', () => this.actions.onQuickRange(this.getName()));
    $('btn-create-party').addEventListener('click', () => this.actions.onCreateParty(this.getName(), this.selectedMode));
    $('btn-join-room').addEventListener('click', () => {
      const code = ($('input-room') as HTMLInputElement).value.trim().toUpperCase();
      if (!code) { this.setLobbyStatus('Enter a room code.', true); return; }
      this.actions.onJoinRoom(code, this.getName());
    });
    $('btn-leave-party').addEventListener('click', () => this.actions.onLeaveRoom());
    $('btn-copy-link').addEventListener('click', () => this.actions.onCopyInvite());
    $('btn-copy-link-pause').addEventListener('click', () => this.actions.onCopyInvite());
    $('btn-leave-room').addEventListener('click', () => this.actions.onLeaveRoom());
    $('btn-as-back').addEventListener('click', () => this.actions.onLeaveRoom());
    $('btn-install-app').addEventListener('click', () => this.actions.onInstallApp());

    $('toggle-bots').addEventListener('change', (e) => this.actions.onSettingsChange({ botFill: (e.target as HTMLInputElement).checked }));
    $('select-team-size').addEventListener('change', (e) => this.actions.onSettingsChange({ teamSize: Number((e.target as HTMLSelectElement).value) }));
    $('select-rounds').addEventListener('change', (e) => this.actions.onSettingsChange({ roundsToWin: Number((e.target as HTMLSelectElement).value) }));

    $('btn-lock-in').addEventListener('click', () => this.actions.onSelectAgent(this.pickedAgent, true));

    $('btn-buy-close').addEventListener('click', () => this.actions.onCloseBuy());
    $('btn-full-buy').addEventListener('click', () => this.actions.onBuy('full_buy'));
    $('btn-eco-buy').addEventListener('click', () => this.actions.onBuy('eco'));
    $('btn-resume').addEventListener('click', () => this.actions.onResume());
    $('btn-rematch').addEventListener('click', () => this.actions.onRematch());
    $('btn-end-lobby').addEventListener('click', () => this.actions.onBackToLobby());

    const sens = $('set-sens') as HTMLInputElement;
    sens.addEventListener('input', () => {
      const v = Number(sens.value);
      $('set-sens-val').textContent = v.toFixed(2);
      this.actions.onSensitivity(v);
    });
    $('set-ch-color').addEventListener('change', (e) => this.setCrosshairColor((e.target as HTMLSelectElement).value));
    $('set-mute').addEventListener('change', (e) => this.actions.onMute((e.target as HTMLInputElement).checked));
  }

  private setCrosshairColor(color: string) {
    $('crosshair').style.setProperty('--ch-color', color);
  }

  showInstallButton(show: boolean) {
    $('btn-install-app').classList.toggle('hidden', !show);
  }

  prefillRoomCode(code: string) {
    ($('input-room') as HTMLInputElement).value = code.toUpperCase();
    this.setLobbyStatus(`Invite code ${code.toUpperCase()} ready — click JOIN.`, false);
  }

  setLobbyStatus(msg: string, isErr: boolean) {
    const el = $('lobby-status');
    el.textContent = msg;
    el.style.color = isErr ? '#ff6a76' : '#5ef2f6';
  }

  private renderPartyCards(room: RoomSnapshot | null) {
    const wrap = $('party-cards');
    wrap.innerHTML = '';
    const humans = room ? room.players.filter((p) => !p.isBot) : [];
    for (let i = 0; i < 5; i++) {
      const p = humans[i];
      const card = document.createElement('div');
      card.className = `party-slot ${p ? 'filled' : 'empty'}`;
      if (p) {
        const ag = AGENTS[p.agent];
        card.innerHTML = `<div class="ps-agent" style="color:${ag.accentHex}">${ag.name}</div><div class="ps-name">${p.name}</div><div class="ps-role">${ag.role}</div>`;
      } else if (i === 0 && !room) {
        const ag = AGENTS[this.pickedAgent];
        card.className = 'party-slot filled';
        card.innerHTML = `<div class="ps-agent" style="color:${ag.accentHex}">${ag.name}</div><div class="ps-name">${this.getName()}</div><div class="ps-role">${ag.role} • READY</div>`;
      } else {
        card.innerHTML = `<div class="ps-plus">+</div><div class="ps-role">INVITE / BOT</div>`;
      }
      wrap.appendChild(card);
    }
  }

  private renderAgentsTab(selected: AgentId) {
    this.pickedAgent = selected;
    this.actions.onPreviewAgent(selected);
    const roster = $('agents-roster');
    roster.innerHTML = '';
    for (const id of AGENT_LIST) {
      const ag = AGENTS[id];
      const btn = document.createElement('button');
      btn.className = `agent-tile ${id === selected ? 'active' : ''}`;
      btn.style.borderLeftColor = ag.accentHex;
      btn.innerHTML = `<strong>${ag.name}</strong><span>${ag.role}</span>`;
      btn.addEventListener('click', () => this.renderAgentsTab(id));
      roster.appendChild(btn);
    }

    const ag = AGENTS[selected];
    const detail = $('agent-detail');
    detail.innerHTML = `
      <div class="ad-role" style="color:${ag.accentHex}">${ag.role}</div>
      <h1>${ag.name}</h1>
      <p>${ag.tagline}</p>
      <div class="ad-abilities">
        ${(['C', 'Q', 'E', 'X'] as const).map((k) => {
          const ab = ag.abilities[k];
          return `<div class="ad-ab-card">
            <div class="ad-ab-head"><span class="ad-key">${k}</span><strong>${ab.name}</strong><span class="ad-cost">${ab.isUlt ? `${ab.ultCost} PTS` : ab.cost === 0 ? 'SIGNATURE' : `$${ab.cost}`}</span></div>
            <div class="ad-ab-desc">${ab.summary}</div>
          </div>`;
        }).join('')}
      </div>
    `;
  }

  private renderArsenalTab() {
    const grid = $('arsenal-grid');
    grid.innerHTML = ARSENAL_LIST.map((id) => {
      const w = WEAPONS[id];
      return `<div class="ars-card">
        <div class="ars-top"><span>${w.name}</span><strong>${w.cost === 0 ? 'FREE' : `$${w.cost}`}</strong></div>
        <div class="ars-cat">${w.category.toUpperCase()}${w.silenced ? ' • SILENCED' : ''}${w.pellets > 1 ? ` • ${w.pellets} PELLETS` : ''}</div>
        <div class="ars-stats">
          <div>HEAD <span>${w.damageHead}</span></div>
          <div>BODY <span>${w.damageBody}</span></div>
          <div>MAG <span>${w.magSize || '∞'}</span></div>
          <div>ROF <span>${w.fireRate.toFixed(1)}</span></div>
        </div>
        <div class="ars-desc">${w.summary}</div>
      </div>`;
    }).join('');
  }

  saveMatchHistory(entry: MatchHistoryEntry) {
    try {
      const raw = localStorage.getItem('valence_history');
      const list: MatchHistoryEntry[] = raw ? JSON.parse(raw) : [];
      list.unshift(entry);
      localStorage.setItem('valence_history', JSON.stringify(list.slice(0, 15)));
    } catch {}
  }

  private renderCareerTab() {
    let list: MatchHistoryEntry[] = [];
    try { list = JSON.parse(localStorage.getItem('valence_history') || '[]'); } catch {}
    const wins = list.filter((m) => m.result === 'WIN').length;
    $('career-summary').innerHTML = `
      <div class="cs-box"><strong>${list.length}</strong><span>MATCHES</span></div>
      <div class="cs-box"><strong>${wins}</strong><span>WINS</span></div>
      <div class="cs-box"><strong>${list.length ? Math.round((wins / list.length) * 100) : 0}%</strong><span>WIN RATE</span></div>
    `;
    $('career-list').innerHTML = list.length
      ? list.map((m) => `<div class="cl-row ${m.result.toLowerCase()}">
          <strong>${m.result}</strong>
          <span>${m.mode.toUpperCase()}</span>
          <span>${AGENTS[m.agent]?.name ?? m.agent.toUpperCase()}</span>
          <span>${m.score}</span>
          <span>${m.kda}</span>
          <span class="cl-date">${m.date}</span>
        </div>`).join('')
      : `<div class="cl-empty">Play a match to populate your Career Match History!</div>`;
  }

  showLobby() {
    $('lobby-shell').classList.remove('hidden');
    $('agent-select-screen').classList.add('hidden');
    $('hud').classList.add('hidden');
    $('buy-overlay').classList.add('hidden');
    $('pause-overlay').classList.add('hidden');
    $('end-overlay').classList.add('hidden');
    $('scoreboard').classList.add('hidden');
    $('crosshair').classList.add('hidden');
    $('party-box-entry').classList.remove('hidden');
    $('party-box-room').classList.add('hidden');
    this.renderPartyCards(null);
  }

  showBuy(open: boolean) {
    $('buy-overlay').classList.toggle('hidden', !open);
    if (open && this.lastRoom) this.renderBuyMenu(this.lastRoom);
  }
  isBuyOpen() { return !$('buy-overlay').classList.contains('hidden'); }
  showPause(open: boolean) {
    $('pause-overlay').classList.toggle('hidden', !open);
    if (open && this.lastRoom) $('pause-room-code').textContent = this.lastRoom.code;
  }
  showScoreboard(open: boolean) {
    $('scoreboard').classList.toggle('hidden', !open);
    if (open && this.lastRoom) this.renderScoreboard(this.lastRoom);
  }

  showRoundBanner(eyebrow: string, title: string, sub: string, color = '#fff') {
    $('banner-eyebrow').textContent = eyebrow;
    const t = $('banner-title'); t.textContent = title; t.style.color = color;
    $('banner-sub').textContent = sub;
    $('round-banner').classList.remove('hidden');
    window.clearTimeout(this.bannerTimer);
    this.bannerTimer = window.setTimeout(() => $('round-banner').classList.add('hidden'), 2500);
  }

  showKillBanner(roundKills: number, victimName: string, headshot: boolean, isAce: boolean) {
    const el = $('kill-banner');
    $('kb-num').textContent = isAce ? 'ACE' : String(Math.max(1, roundKills));
    $('kb-text').textContent = isAce ? `ACE // ${victimName}` : headshot ? `HEADSHOT // ${victimName}` : `${victimName}`;
    $('kb-ring').style.borderColor = isAce ? '#f5c542' : headshot ? '#ff4655' : '#2de2e6';
    el.classList.remove('hidden');
    window.clearTimeout(this.killTimer);
    this.killTimer = window.setTimeout(() => el.classList.add('hidden'), 1800);
  }

  showCombatReport(records: CombatRecord[]) {
    const el = $('combat-report');
    if (records.length === 0) { el.classList.add('hidden'); return; }
    el.innerHTML = `<div class="cr-head">COMBAT REPORT</div>` + records.slice(0, 4).map((r) => `
      <div class="cr-row">
        <div class="cr-name">${r.otherName}</div>
        <div class="cr-dealt">OUT <strong>${r.dealt}</strong> <span>(${r.dealtHead}H ${r.dealtBody}B ${r.dealtLegs}L)</span></div>
        <div class="cr-recv">IN <strong>${r.received}</strong> <span>(${r.receivedHead}H ${r.receivedBody}B ${r.receivedLegs}L)</span></div>
      </div>`).join('');
    el.classList.remove('hidden');
    window.clearTimeout(this.reportTimer);
    this.reportTimer = window.setTimeout(() => el.classList.add('hidden'), 7500);
  }

  showToast(msg: string) {
    const el = $('toast-msg');
    el.textContent = msg;
    el.classList.remove('hidden');
    window.clearTimeout(this.toastTimer);
    this.toastTimer = window.setTimeout(() => el.classList.add('hidden'), 2200);
  }

  updateRoom(room: RoomSnapshot, myId: string) {
    this.lastRoom = room; this.myId = myId;
    const me = room.players.find((p) => p.id === myId) ?? null;

    if (room.phase === 'lobby') {
      $('lobby-shell').classList.remove('hidden');
      $('agent-select-screen').classList.add('hidden');
      $('hud').classList.add('hidden');
      $('end-overlay').classList.add('hidden');
      $('party-box-entry').classList.add('hidden');
      $('party-box-room').classList.remove('hidden');
      $('room-code-display').textContent = room.code;
      const isHost = room.hostId === myId;
      ($('toggle-bots') as HTMLInputElement).checked = room.settings.botFill;
      ($('toggle-bots') as HTMLInputElement).disabled = !isHost;
      ($('select-team-size') as HTMLSelectElement).value = String(room.settings.teamSize);
      ($('select-team-size') as HTMLSelectElement).disabled = !isHost;
      ($('select-rounds') as HTMLSelectElement).value = String(room.settings.roundsToWin);
      ($('select-rounds') as HTMLSelectElement).disabled = !isHost;
      this.renderPartyCards(room);
      return;
    }

    if (room.phase === 'agent_select') {
      $('lobby-shell').classList.add('hidden');
      $('agent-select-screen').classList.remove('hidden');
      $('hud').classList.add('hidden');
      this.renderAgentSelect(room, me);
      return;
    }

    // Active Match / End
    $('lobby-shell').classList.add('hidden');
    $('agent-select-screen').classList.add('hidden');
    $('hud').classList.remove('hidden');

    if (room.phase === 'ended') {
      $('end-overlay').classList.remove('hidden');
      $('buy-overlay').classList.add('hidden');
      $('pause-overlay').classList.add('hidden');
      const isDm = room.settings.mode === 'deathmatch';
      const won = isDm ? room.dmWinnerName === me?.name : room.matchWinner === me?.team;
      const et = $('end-title');
      et.textContent = isDm ? `${room.dmWinnerName} WINS!` : won ? 'VICTORY' : 'DEFEAT';
      et.style.color = won ? '#39ff9f' : '#ff4655';
      $('end-att').textContent = isDm ? String(me?.kills ?? 0) : String(room.scoreAttack);
      $('end-def').textContent = isDm ? '20' : String(room.scoreDefense);
    } else $('end-overlay').classList.add('hidden');

    const isRange = room.settings.mode === 'range';
    const isDm = room.settings.mode === 'deathmatch';
    $('label-att').textContent = isRange ? 'KILLS' : isDm ? 'YOU' : 'ATK';
    $('label-def').textContent = isRange ? 'HS' : isDm ? 'GOAL' : 'DEF';
    $('score-att').textContent = isRange || isDm ? String(me?.kills ?? 0) : String(room.scoreAttack);
    $('score-def').textContent = isRange ? String(me?.headshots ?? 0) : isDm ? '20' : String(room.scoreDefense);

    const now = room.serverTime;
    let sec = Math.max(0, Math.ceil((room.phaseEndsAt - now) / 1000));
    const pt = $('phase-tag');
    if (isRange) { pt.textContent = 'PRACTICE RANGE'; pt.style.color = '#39ff9f'; $('spike-top-badge').classList.add('hidden'); }
    else if (isDm) { pt.textContent = 'DEATHMATCH'; pt.style.color = '#f5c542'; $('spike-top-badge').classList.add('hidden'); }
    else if (room.spike.state === 'planted') {
      sec = Math.max(0, Math.ceil((room.spike.detonateAt - now) / 1000));
      pt.textContent = `SPIKE // ${room.spike.site ?? 'A'}`; pt.style.color = '#ff4655';
      $('spike-top-badge').classList.remove('hidden');
    } else {
      $('spike-top-badge').classList.add('hidden');
      pt.textContent = room.phase === 'buy' ? 'BUY PHASE' : room.phase === 'post' ? 'ROUND END' : `ROUND ${room.round}`;
      pt.style.color = room.phase === 'buy' ? '#f5c542' : '#d5e2eb';
    }
    $('round-timer').textContent = isRange ? '∞' : `${Math.floor(sec / 60)}:${String(sec % 60).padStart(2, '0')}`;

    const renderPips = (id: string, team: 'attack' | 'defense') => {
      const el = $(id); el.innerHTML = '';
      for (const p of room.players.filter((pl) => pl.team === team)) {
        const d = document.createElement('span');
        d.className = `alive-pip ${team} ${p.alive ? '' : 'dead'}`;
        el.appendChild(d);
      }
    };
    renderPips('alive-att', 'attack');
    renderPips('alive-def', 'defense');

    $('buy-hint').classList.toggle('hidden', room.phase !== 'buy' && !isRange && !isDm);
    $('buy-hint').textContent = isRange || isDm ? '[B] SWITCH GUNS ANYTIME • [X] ULTIMATE' : '[B] BUY MENU • [F1] READY';

    // Kill feed
    const kf = $('kill-feed'); kf.innerHTML = '';
    for (const e of room.killFeed.slice(0, 5)) {
      const r = document.createElement('div'); r.className = 'kf-row';
      r.innerHTML = `<span class="${e.killerTeam === 'attack' ? 'att-text' : 'def-text'}">${e.killerName}</span>
        <span class="kf-weapon">${e.headshot ? '◎ ' : ''}${e.weapon.toUpperCase()}</span>
        <span class="${e.victimTeam === 'attack' ? 'att-text' : 'def-text'}">${e.victimName}</span>`;
      kf.appendChild(r);
    }

    if (me) {
      const ag = AGENTS[me.agent];
      $('hud-credits').textContent = isRange || isDm ? '∞' : String(me.credits);
      $('hud-agent-name').textContent = ag.name;
      $('hud-agent-name').style.color = ag.accentHex;
      $('hud-hp').textContent = String(me.hp);
      $('hud-shield').textContent = String(me.shield);
      $('hp-fill').style.width = `${Math.max(0, Math.min(100, me.hp))}%`;
      $('hp-fill').style.background = me.hp <= 30 ? '#ff4655' : me.hp <= 60 ? '#f5c542' : '#fff';

      const w = WEAPONS[me.weapon];
      $('hud-weapon-name').textContent = me.reloading ? 'RELOADING...' : w.name;
      $('hud-ammo').textContent = w.magSize === 0 ? '∞' : String(me.ammo[me.weapon]);
      $('hud-reserve').textContent = w.magSize === 0 || isRange ? '' : String(me.reserve[me.weapon]);

      $('slot-1').className = `w-pip ${me.primary ? (me.weapon === me.primary ? 'active' : '') : 'empty'}`;
      $('slot-2').className = `w-pip ${me.weapon === me.secondary ? 'active' : ''}`;
      $('slot-3').className = `w-pip ${me.weapon === 'knife' ? 'active' : ''}`;
      $('slot-4').classList.toggle('hidden', !me.ultActive);
      $('slot-4').classList.toggle('active', me.weapon === 'stormblade');

      // Agent-specific ability HUD slots!
      (['C', 'Q', 'E'] as const).forEach((k) => {
        const ab = ag.abilities[k];
        const low = k.toLowerCase();
        $(`ab-${low}-icon`).textContent = ab.icon;
        $(`ab-${low}-name`).textContent = ab.name.split(' ')[0];
        $(`ab-${low}-ch`).textContent = isRange ? '∞' : String(me.charges[k]);
        $(`ab-${low}`).classList.toggle('depleted', !isRange && me.charges[k] <= 0);
      });
      const ux = ag.abilities.X;
      $('ab-x-icon').textContent = ux.icon;
      $('ab-x-name').textContent = ux.name.split(' ')[0];
      $('ab-x-ch').textContent = isRange || me.ultPoints >= me.ultRequired ? 'READY' : `${me.ultPoints}/${me.ultRequired}`;
      $('ab-x').classList.toggle('ult-ready', isRange || me.ultPoints >= me.ultRequired);
      $('ab-spike').classList.toggle('hidden', !me.hasSpike);

      // Context prompts
      if (room.spike.plantProgress > 0 && room.spike.planterId === myId) {
        $('progress-wrap').classList.remove('hidden');
        $('progress-label').textContent = 'PLANTING SPIKE';
        $('progress-fill').style.width = `${room.spike.plantProgress * 100}%`;
        $('progress-half').classList.add('hidden');
        $('action-prompt').classList.add('hidden');
      } else if (room.spike.defuseProgress > 0 && room.spike.defuserId === myId) {
        $('progress-wrap').classList.remove('hidden');
        $('progress-label').textContent = 'DEFUSING SPIKE';
        $('progress-fill').style.width = `${room.spike.defuseProgress * 100}%`;
        $('progress-half').classList.remove('hidden');
        $('action-prompt').classList.add('hidden');
      } else {
        $('progress-wrap').classList.add('hidden');
        const site = getSiteAt(me.x, me.z);
        const nearOrb = room.ultOrbs.find((o) => o.active && Math.hypot(o.x - me.x, o.z - me.z) < 2.4);
        if (me.alive && room.phase === 'live' && nearOrb) {
          $('action-prompt').textContent = 'HOLD [F] TO CAPTURE ULT ORB';
          $('action-prompt').classList.remove('hidden');
        } else if (me.alive && room.phase === 'live' && me.hasSpike && site) {
          $('action-prompt').textContent = `HOLD [F] TO PLANT SPIKE — SITE ${site.id}`;
          $('action-prompt').classList.remove('hidden');
        } else if (me.alive && room.phase === 'live' && me.team === 'defense' && room.spike.state === 'planted' && Math.hypot(me.x - room.spike.x, me.z - room.spike.z) < 2.8) {
          $('action-prompt').textContent = 'HOLD [F] TO DEFUSE SPIKE';
          $('action-prompt').classList.remove('hidden');
        } else $('action-prompt').classList.add('hidden');
      }
    }

    if (this.isBuyOpen()) this.renderBuyMenu(room);
    if (!$('scoreboard').classList.contains('hidden')) this.renderScoreboard(room);
  }

  private renderAgentSelect(room: RoomSnapshot, me: PlayerSnapshot | null) {
    $('as-mode-label').textContent = room.settings.mode.toUpperCase();
    $('as-timer').textContent = String(Math.max(0, Math.ceil((room.phaseEndsAt - room.serverTime) / 1000)));
    const myTeam = me?.team ?? 'attack';
    const teamPlayers = room.players.filter((p) => p.team === myTeam);
    $('as-team-col').innerHTML = teamPlayers.map((p) => {
      const ag = AGENTS[p.agent];
      return `<div class="as-teammate ${p.agentLocked ? 'locked' : ''}" style="border-left-color:${ag.accentHex}">
        <strong>${p.name}</strong><span>${ag.name} • ${p.agentLocked ? 'LOCKED' : 'PICKING'}</span>
      </div>`;
    }).join('');

    const cur = me?.agent ?? this.pickedAgent;
    this.pickedAgent = cur;
    this.actions.onPreviewAgent(cur);
    const ag = AGENTS[cur];
    $('as-picked-name').textContent = me?.agentLocked ? 'LOCKED' : ag.name;
    ($('btn-lock-in') as HTMLButtonElement).disabled = !!me?.agentLocked;

    $('as-info-col').innerHTML = `
      <div class="ad-role" style="color:${ag.accentHex}">${ag.role}</div>
      <h2>${ag.name}</h2>
      <p>${ag.tagline}</p>
      <div class="ad-abilities">${(['C', 'Q', 'E', 'X'] as const).map((k) => {
        const ab = ag.abilities[k];
        return `<div class="ad-ab-card"><div class="ad-ab-head"><span class="ad-key">${k}</span><strong>${ab.name}</strong></div><div class="ad-ab-desc">${ab.summary}</div></div>`;
      }).join('')}</div>`;

    const stripKey = `${cur}_${!!me?.agentLocked}`;
    if (stripKey !== this.lastAsStripKey) {
      this.lastAsStripKey = stripKey;
      const strip = $('as-agent-strip');
      strip.innerHTML = '';
      for (const id of AGENT_LIST) {
        const a = AGENTS[id];
        const b = document.createElement('button');
        b.className = `as-pick-btn ${id === cur ? 'active' : ''}`;
        b.style.borderBottomColor = a.accentHex;
        b.innerHTML = `<strong>${a.name}</strong><span>${a.role}</span>`;
        b.disabled = !!me?.agentLocked;
        b.addEventListener('click', () => this.actions.onSelectAgent(id, false));
        strip.appendChild(b);
      }
    }
  }

  private renderBuyMenu(room: RoomSnapshot) {
    const me = room.players.find((p) => p.id === this.myId);
    if (!me) return;
    const isFree = room.settings.mode === 'deathmatch' || room.settings.mode === 'range';
    const canBuy = isFree || (room.phase === 'buy' && me.alive);
    const ag = AGENTS[me.agent];
    $('buy-agent-header').textContent = `${ag.name} — ${room.settings.mode.toUpperCase()} ARMORY`;
    $('buy-credits').textContent = isFree ? '∞' : String(me.credits);

    const makeWeaponBtn = (id: WeaponId) => {
      const w = WEAPONS[id];
      const owned = me.primary === id || me.secondary === id;
      const btn = document.createElement('button');
      btn.className = `buy-item ${owned ? 'owned' : ''}`;
      btn.disabled = !canBuy || (!isFree && !owned && me.credits < w.cost);
      btn.innerHTML = `<div class="bi-top"><span>${w.name}</span><strong>${owned ? 'OWNED' : isFree || w.cost === 0 ? 'FREE' : `$${w.cost}`}</strong></div>
        <div class="bi-sub">HS ${w.damageHead} • BD ${w.damageBody}${w.silenced ? ' • SIL' : ''}${w.pellets > 1 ? ` • ${w.pellets}P` : ''}</div>`;
      btn.addEventListener('click', () => this.actions.onBuy(id as BuyItemId));
      btn.addEventListener('contextmenu', (e) => {
        e.preventDefault();
        if (owned && !isFree) this.actions.onSell(w.slot === 1 ? 'primary' : 'secondary');
      });
      return btn;
    };

    const fill = (cid: string, list: WeaponId[]) => { const c = $(cid); c.innerHTML = ''; list.forEach((id) => c.appendChild(makeWeaponBtn(id))); };
    fill('buy-sidearms', BUYABLE_SIDEARMS);
    fill('buy-smgs', BUYABLE_SMGS_SHOTGUNS);
    fill('buy-rifles', BUYABLE_RIFLES);
    fill('buy-heavy', BUYABLE_SNIPERS_HEAVY);

    const sh = $('buy-shields'); sh.innerHTML = '';
    for (const [key, def] of Object.entries(SHIELD_COSTS)) {
      const owned = me.shield >= def.value;
      const b = document.createElement('button');
      b.className = `buy-item ${owned ? 'owned' : ''}`;
      b.disabled = !canBuy || (!isFree && !owned && me.credits < def.cost);
      b.innerHTML = `<div class="bi-top"><span>${def.label}</span><strong>${owned ? 'OWNED' : isFree ? 'FREE' : `$${def.cost}`}</strong></div><div class="bi-sub">+${def.value} Armor</div>`;
      b.addEventListener('click', () => this.actions.onBuy(key === 'light' ? 'light_shield' : 'heavy_shield'));
      b.addEventListener('contextmenu', (e) => { e.preventDefault(); if (owned && !isFree) this.actions.onSell('shield'); });
      sh.appendChild(b);
    }

    const abBar = $('buy-abilities-bar'); abBar.innerHTML = '';
    (['C', 'Q', 'E'] as const).forEach((slot) => {
      const ab = ag.abilities[slot];
      const full = me.charges[slot] >= ab.maxCharges;
      const b = document.createElement('button');
      b.className = `buy-ab ${full ? 'owned' : ''}`;
      b.disabled = !canBuy || ab.cost === 0 || (!isFree && !full && me.credits < ab.cost);
      b.innerHTML = `<span class="ad-key">${slot}</span><strong>${ab.icon} ${ab.name}</strong><span>${me.charges[slot]}/${ab.maxCharges} • ${ab.cost === 0 ? 'FREE' : `$${ab.cost}`}</span>`;
      b.addEventListener('click', () => this.actions.onBuy(`charge_${slot}`));
      b.addEventListener('contextmenu', (e) => { e.preventDefault(); this.actions.onSell(`charge_${slot}`); });
      abBar.appendChild(b);
    });
  }

  private renderScoreboard(room: RoomSnapshot) {
    $('sb-mode').textContent = room.settings.mode.toUpperCase();
    $('sb-room-code').textContent = room.code;
    $('sb-att-score').textContent = String(room.scoreAttack);
    $('sb-def-score').textContent = String(room.scoreDefense);
    const fill = (id: string, team: 'attack' | 'defense') => {
      const ps = room.players.filter((p) => p.team === team).sort((a, b) => b.kills - a.kills);
      $(id).innerHTML = `<thead><tr><th>AGENT</th><th>K / D / A</th><th>ULT</th><th>WEAPON</th><th>$</th><th>STATUS</th></tr></thead><tbody>${ps
        .map((p: PlayerSnapshot) => `<tr class="${p.id === this.myId ? 'me-row' : ''}">
          <td>${p.name} <small style="color:${AGENTS[p.agent].accentHex}">[${AGENTS[p.agent].name}]</small>${p.hasSpike ? ' ◆' : ''}</td>
          <td>${p.kills}/${p.deaths}/${p.assists}</td>
          <td>${p.ultPoints}/${p.ultRequired}</td>
          <td>${WEAPONS[p.primary ?? p.secondary].name}</td>
          <td>$${p.credits}</td>
          <td>${p.alive ? 'ALIVE' : 'DEAD'}</td>
        </tr>`).join('')}</tbody>`;
    };
    fill('sb-att-table', 'attack');
    fill('sb-def-table', 'defense');
  }

  updateFrame(local: LocalFrameState) {
    const room = this.lastRoom;
    const inGame = !!room && (room.phase === 'buy' || room.phase === 'live' || room.phase === 'post');
    const flashEl = $('flash-overlay');
    flashEl.style.background = local.flashColor;
    flashEl.style.opacity = String(Math.min(1, local.flashAlpha));
    $('damage-vignette').style.opacity = String(Math.min(0.85, local.damageVignette));

    const def = WEAPONS[local.weapon];
    const isScoped = inGame && !!def.adsZoomStages && local.scopeStage > 0;
    $('scope-overlay').style.display = isScoped ? 'block' : 'none';

    const showCross = inGame && !isScoped && !local.spectatingName && !this.isBuyOpen();
    $('crosshair').classList.toggle('hidden', !showCross);
    if (showCross) {
      $('crosshair').style.setProperty('--ch-gap', `${Math.max(4, Math.min(34, 4 + local.spread * 290)).toFixed(1)}px`);
    }

    $('click-aim-chip').classList.toggle('hidden', !(inGame && !local.pointerLocked && !this.isBuyOpen() && $('pause-overlay').classList.contains('hidden')));

    $('hitmarker').style.opacity = String(local.hitmarkerAlpha);
    $('hitmarker').classList.toggle('hs', local.hitmarkerHeadshot);

    if (local.spectatingName && inGame) {
      $('spectate-bar').classList.remove('hidden'); $('spectate-name').textContent = local.spectatingName;
    } else $('spectate-bar').classList.add('hidden');

    if (inGame && room) {
      $('minimap-callout').textContent = local.callout;
      this.drawMinimap(room, local);
    }
  }

  private drawMinimap(room: RoomSnapshot, local: LocalFrameState) {
    const ctx = this.minimapCtx; const w = 210; const h = 220;
    ctx.clearRect(0, 0, w, h);
    ctx.fillStyle = 'rgba(13,19,28,0.88)'; ctx.fillRect(0, 0, w, h);
    const me = room.players.find((p) => p.id === this.myId);
    if (me && Date.now() < me.radarJammedUntil) {
      ctx.fillStyle = 'rgba(142,100,255,0.28)'; ctx.fillRect(0, 0, w, h);
      ctx.fillStyle = '#c2a6ff'; ctx.font = 'bold 12px sans-serif'; ctx.textAlign = 'center';
      ctx.fillText('RADAR JAMMED', w / 2, h / 2);
      return;
    }

    const toX = (wx: number) => ((wx + MAP_HALF_W) / (MAP_HALF_W * 2)) * (w - 16) + 8;
    const toY = (wz: number) => ((wz + MAP_HALF_D) / (MAP_HALF_D * 2)) * (h - 16) + 8;
    const sx = (w - 16) / (MAP_HALF_W * 2); const sz = (h - 16) / (MAP_HALF_D * 2);

    for (const s of SITE_ZONES) {
      ctx.fillStyle = s.id === 'A' ? 'rgba(255,70,85,0.24)' : 'rgba(45,226,230,0.24)';
      ctx.fillRect(toX(s.x - s.halfW), toY(s.z - s.halfD), s.halfW * 2 * sx, s.halfD * 2 * sz);
      ctx.fillStyle = s.id === 'A' ? '#ff7581' : '#5ef2f6';
      ctx.font = 'bold 12px sans-serif'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
      ctx.fillText(s.id, toX(s.x), toY(s.z));
    }

    ctx.fillStyle = 'rgba(195,206,218,0.42)';
    for (const b of COLLISION_BOXES) if (b.h >= 0.8) ctx.fillRect(toX(b.x - b.w / 2), toY(b.z - b.d / 2), Math.max(1.5, b.w * sx), Math.max(1.5, b.d * sz));

    for (const sm of room.smokes) { ctx.beginPath(); ctx.arc(toX(sm.x), toY(sm.z), sm.radius * sx, 0, Math.PI * 2); ctx.fillStyle = 'rgba(140,170,195,0.65)'; ctx.fill(); }
    for (const o of room.ultOrbs) if (o.active) { ctx.beginPath(); ctx.arc(toX(o.x), toY(o.z), 3.4, 0, Math.PI * 2); ctx.fillStyle = '#c9a6ff'; ctx.fill(); }

    if (room.spike.state === 'dropped' || room.spike.state === 'planted') {
      const px = toX(room.spike.x); const py = toY(room.spike.z);
      ctx.fillStyle = room.spike.state === 'planted' ? '#ff4655' : '#f5c542';
      ctx.beginPath(); ctx.moveTo(px, py - 5); ctx.lineTo(px + 5, py); ctx.lineTo(px, py + 5); ctx.lineTo(px - 5, py); ctx.closePath(); ctx.fill();
    }

    const now = room.serverTime;
    for (const p of room.players) {
      if (!p.alive || p.id === this.myId) continue;
      const isAlly = me ? (room.settings.mode !== 'deathmatch' && p.team === me.team) : false;
      const show = isAlly || now < p.revealedUntil || now - p.lastShotAt < 1200 || Math.hypot(p.x - local.x, p.z - local.z) < 16 || !!p.isTargetDummy;
      if (!show) continue;
      ctx.beginPath(); ctx.arc(toX(p.x), toY(p.z), 4.1, 0, Math.PI * 2);
      ctx.fillStyle = isAlly ? '#2de2e6' : '#ff4655'; ctx.fill();
      ctx.strokeStyle = '#0c1118'; ctx.lineWidth = 1.2; ctx.stroke();
    }

    if (me && me.alive) {
      ctx.save(); ctx.translate(toX(local.x), toY(local.z)); ctx.rotate(-local.yaw - Math.PI / 2);
      ctx.beginPath(); ctx.moveTo(0, 0); ctx.arc(0, 0, 22, -0.55, 0.55); ctx.closePath(); ctx.fillStyle = 'rgba(57,255,159,0.16)'; ctx.fill();
      ctx.beginPath(); ctx.moveTo(6.5, 0); ctx.lineTo(-4.5, -4); ctx.lineTo(-2.5, 0); ctx.lineTo(-4.5, 4); ctx.closePath(); ctx.fillStyle = '#39ff9f'; ctx.fill();
      ctx.restore();
    }
  }
}

import './styles.css';
import type { AgentId } from '../shared/agents.js';
import type { GameMode } from '../shared/protocol.js';
import { GameEngine } from './game/engine.js';
import { GameNetwork } from './game/network.js';
import { HudManager } from './ui/hud.js';

const canvas = document.getElementById('game-canvas') as HTMLCanvasElement;
const network = new GameNetwork();

let currentRoomCode = '';
let buyOpen = false;
let inMatch = false;
let lastPhase = 'lobby';
let pendingAgent: AgentId = 'zephyr';
let engine: GameEngine | null = null;
let deferredInstallPrompt: { prompt: () => Promise<void>; userChoice: Promise<{ outcome: string }> } | null = null;

const hud = new HudManager({
  onPlayClicked: async (name, mode) => {
    hud.setLobbyStatus('Connecting...', false);
    try {
      await network.connect();
      if (currentRoomCode && engine?.room?.phase === 'lobby') {
        network.send({ type: 'update_settings', settings: { mode } });
        network.send({ type: 'enter_agent_select' });
      } else {
        const agent = engine?.getPreviewAgent() ?? pendingAgent;
        network.send({ type: 'create_room', name, mode, agent, instantStart: mode === 'range' });
        if (mode !== 'range') {
          const off = network.subscribe((m) => {
            if (m.type === 'welcome') {
              off();
              network.send({ type: 'enter_agent_select' });
            }
          });
        }
      }
    } catch (err) {
      hud.setLobbyStatus((err as Error).message, true);
    }
  },
  onQuickRange: async (name) => {
    hud.setLobbyStatus('Opening Practice Range...', false);
    try {
      await network.connect();
      network.send({ type: 'create_room', name, mode: 'range', agent: engine?.getPreviewAgent() ?? pendingAgent, instantStart: true });
    } catch (err) {
      hud.setLobbyStatus((err as Error).message, true);
    }
  },
  onCreateParty: async (name, mode) => {
    hud.setLobbyStatus('Creating room...', false);
    try {
      await network.connect();
      network.send({ type: 'create_room', name, mode, agent: engine?.getPreviewAgent() ?? pendingAgent, instantStart: false });
    } catch (err) {
      hud.setLobbyStatus((err as Error).message, true);
    }
  },
  onJoinRoom: async (code, name) => {
    hud.setLobbyStatus(`Joining ${code}...`, false);
    try {
      await network.connect();
      network.send({ type: 'join_room', code, name, agent: engine?.getPreviewAgent() ?? pendingAgent });
    } catch (err) {
      hud.setLobbyStatus((err as Error).message, true);
    }
  },
  onLeaveRoom: () => {
    network.send({ type: 'leave_room' });
    currentRoomCode = '';
    inMatch = false;
    buyOpen = false;
    lastPhase = 'lobby';
    if (engine) {
      engine.exitPointerLock();
      engine.setUiBlocked(true);
      engine.room = null;
    }
    history.replaceState(null, '', window.location.pathname);
    hud.showLobby();
  },
  onSettingsChange: (settings) => network.send({ type: 'update_settings', settings }),
  onSelectAgent: (agent: AgentId, lock: boolean) => {
    pendingAgent = agent;
    engine?.setPreviewAgent(agent);
    network.send({ type: 'select_agent', agent, lock });
  },
  onPreviewAgent: (agent: AgentId) => {
    pendingAgent = agent;
    engine?.setPreviewAgent(agent);
  },
  onBuy: (item) => engine?.buyItem(item),
  onSell: (item) => engine?.sellItem(item),
  onCloseBuy: () => setBuyOpen(false),
  onResume: () => {
    hud.showPause(false);
    engine?.setUiBlocked(false);
    engine?.requestPointerLock();
  },
  onRematch: () => network.send({ type: 'rematch' }),
  onBackToLobby: () => network.send({ type: 'back_to_lobby' }),
  onSensitivity: (val) => engine?.setSensitivity(val),
  onMute: (muted) => engine?.setMuted(muted),
  onCopyInvite: () => {
    if (!currentRoomCode) return;
    const url = `${window.location.origin}${window.location.pathname}?room=${currentRoomCode}`;
    navigator.clipboard
      ?.writeText(url)
      .then(() => hud.showToast(`INVITE LINK COPIED (${currentRoomCode})`))
      .catch(() => prompt('Copy invite link:', url));
  },
  onInstallApp: async () => {
    if (!deferredInstallPrompt) return;
    await deferredInstallPrompt.prompt();
    deferredInstallPrompt = null;
    hud.showInstallButton(false);
  },
});

engine = new GameEngine(canvas, network, {
  onRoomUpdate: (room, myId) => {
    currentRoomCode = room.code;
    const wasInMatch = inMatch;
    inMatch = room.phase === 'buy' || room.phase === 'live' || room.phase === 'post';

    if (window.location.search !== `?room=${room.code}`) {
      history.replaceState(null, '', `${window.location.pathname}?room=${room.code}`);
    }

    if (lastPhase !== 'ended' && room.phase === 'ended' && room.settings.mode !== 'range') {
      const me = room.players.find((p) => p.id === myId);
      if (me) {
        const won = room.settings.mode === 'deathmatch' ? room.dmWinnerName === me.name : room.matchWinner === me.team;
        hud.saveMatchHistory({
          date: new Date().toLocaleDateString(),
          mode: room.settings.mode as GameMode,
          agent: me.agent,
          result: won ? 'WIN' : 'LOSS',
          score: room.settings.mode === 'deathmatch' ? `${me.kills}/20` : `${room.scoreAttack}-${room.scoreDefense}`,
          kda: `${me.kills}/${me.deaths}/${me.assists}`,
        });
      }
    }
    lastPhase = room.phase;

    hud.updateRoom(room, myId);

    if (inMatch && !wasInMatch) {
      buyOpen = false;
      hud.showBuy(false);
      hud.showPause(false);
      engine?.setUiBlocked(false);
      engine?.requestPointerLock();
    } else if (!inMatch && wasInMatch) {
      buyOpen = false;
      hud.showBuy(false);
      hud.showPause(false);
      engine?.setUiBlocked(true);
      engine?.exitPointerLock();
    }

    if (room.phase === 'live' && buyOpen && room.settings.mode !== 'deathmatch' && room.settings.mode !== 'range') {
      setBuyOpen(false);
    }
  },
  onKillBanner: (rk, name, hs, isAce) => hud.showKillBanner(rk, name, hs, isAce),
  onCombatReport: (recs) => hud.showCombatReport(recs),
  onRoundBanner: (eb, title, sub, col) => hud.showRoundBanner(eb, title, sub, col),
  onPointerLockChange: (locked) => {
    if (!inMatch) return;
    if (locked) {
      hud.showPause(false);
      if (!buyOpen) engine?.setUiBlocked(false);
    } else if (!buyOpen) {
      hud.showPause(true);
      engine?.setUiBlocked(true);
    }
  },
  onToast: (msg) => hud.showToast(msg),
  onHudTick: (local) => hud.updateFrame(local),
  onToggleBuy: () => setBuyOpen(!buyOpen),
  onScoreboardChange: (open) => hud.showScoreboard(open),
});

engine.setPreviewAgent(pendingAgent);

function setBuyOpen(open: boolean) {
  if (!inMatch) return;
  buyOpen = open;
  hud.showBuy(open);
  if (open) {
    engine?.setUiBlocked(true);
    engine?.exitPointerLock();
  } else {
    hud.showPause(false);
    engine?.setUiBlocked(false);
    engine?.requestPointerLock();
  }
}

network.subscribe((msg) => {
  if (msg.type === 'room_error') hud.setLobbyStatus(msg.message, true);
});

network.onDisconnect = () => {
  if (currentRoomCode) {
    hud.setLobbyStatus('Disconnected from server.', true);
    hud.showLobby();
    inMatch = false;
    currentRoomCode = '';
    lastPhase = 'lobby';
    engine?.setUiBlocked(true);
    engine?.exitPointerLock();
  }
};

// PWA Service Worker + Install Prompt (after hud is ready)
if ('serviceWorker' in navigator) {
  navigator.serviceWorker.register('/sw.js').catch(() => {});
}
window.addEventListener('beforeinstallprompt', (e) => {
  e.preventDefault();
  deferredInstallPrompt = e as unknown as typeof deferredInstallPrompt;
  hud.showInstallButton(true);
});

const params = new URLSearchParams(window.location.search);
const inv = params.get('room');
if (inv) hud.prefillRoomCode(inv);

export type AgentId = 'zephyr' | 'umbra' | 'solar' | 'bastion';
export type AgentRole = 'DUELIST' | 'CONTROLLER' | 'INITIATOR' | 'SENTINEL';

export interface AbilitySpec {
  slot: 'C' | 'Q' | 'E' | 'X';
  name: string;
  cost: number; // 0 for signature/free or ult
  maxCharges: number;
  freeCharges: number;
  icon: string;
  summary: string;
  isUlt?: boolean;
  ultCost?: number;
}

export interface AgentDef {
  id: AgentId;
  name: string;
  role: AgentRole;
  tagline: string;
  accentHex: string;
  primaryColor: number;
  suitColor: number;
  visorColor: number;
  hairColor: number;
  ultPoints: number;
  abilities: {
    C: AbilitySpec;
    Q: AbilitySpec;
    E: AbilitySpec;
    X: AbilitySpec;
  };
}

export const AGENTS: Record<AgentId, AgentDef> = {
  zephyr: {
    id: 'zephyr',
    name: 'ZEPHYR',
    role: 'DUELIST',
    tagline: 'Agile wind striker built to take explosive first duels and escape untouched.',
    accentHex: '#5ce1ff',
    primaryColor: 0x5ce1ff,
    suitColor: 0x263547,
    visorColor: 0xb8f6ff,
    hairColor: 0xe6f2ff,
    ultPoints: 7,
    abilities: {
      C: {
        slot: 'C',
        name: 'CLOUDBURST',
        cost: 200,
        maxCharges: 2,
        freeCharges: 1,
        icon: '☁',
        summary: 'Throw a quick-bloom wind smoke sphere (4.8s) to cross choke points.',
      },
      Q: {
        slot: 'Q',
        name: 'UPDRAFT',
        cost: 150,
        maxCharges: 1,
        freeCharges: 0,
        icon: '⇪',
        summary: 'Launch high upward on a blast of wind to claim unexpected elevation.',
      },
      E: {
        slot: 'E',
        name: 'TAILWIND',
        cost: 0,
        maxCharges: 1,
        freeCharges: 1,
        icon: '»',
        summary: 'Signature: High-speed directional dash. Recharges every 2 kills!',
      },
      X: {
        slot: 'X',
        name: 'STORM BLADES',
        cost: 0,
        maxCharges: 1,
        freeCharges: 0,
        icon: '✦',
        summary: 'Arm 5 pinpoint throwing knives (perfect in mid-air). Kills reset all blades! RMB fires burst.',
        isUlt: true,
        ultCost: 7,
      },
    },
  },
  umbra: {
    id: 'umbra',
    name: 'UMBRA',
    role: 'CONTROLLER',
    tagline: 'Shadow tactician who bends sightlines, blinds choke holds, and teleports unseen.',
    accentHex: '#a57dff',
    primaryColor: 0x8e64ff,
    suitColor: 0x1c182c,
    visorColor: 0x5ef2ff,
    hairColor: 0x120f1e,
    ultPoints: 7,
    abilities: {
      C: {
        slot: 'C',
        name: 'SHROUD STEP',
        cost: 100,
        maxCharges: 2,
        freeCharges: 1,
        icon: '◈',
        summary: 'Short-range blink teleport (up to 16m) to cross gaps or outplay angles.',
      },
      Q: {
        slot: 'Q',
        name: 'PARANOIA',
        cost: 250,
        maxCharges: 1,
        freeCharges: 0,
        icon: '◉',
        summary: 'Launch a piercing shadow wave through walls that blinds enemies caught inside.',
      },
      E: {
        slot: 'E',
        name: 'DARK COVER',
        cost: 150,
        maxCharges: 2,
        freeCharges: 2,
        icon: '●',
        summary: 'Signature: Deploy a long-lasting hollow shadow smoke dome (14s) up to 44m away.',
      },
      X: {
        slot: 'X',
        name: 'ECLIPSE',
        cost: 0,
        maxCharges: 1,
        freeCharges: 0,
        icon: '☾',
        summary: 'Shadow-leap across the battlefield to your aimed lane & jam enemy radar for 6s.',
        isUlt: true,
        ultCost: 7,
      },
    },
  },
  solar: {
    id: 'solar',
    name: 'SOLAR',
    role: 'INITIATOR',
    tagline: 'Relentless breaker who flashes corners, burns out cover, and reveals defenders.',
    accentHex: '#ff9642',
    primaryColor: 0xff8c3a,
    suitColor: 0x2c2420,
    visorColor: 0xffe26b,
    hairColor: 0xff6f2c,
    ultPoints: 6,
    abilities: {
      C: {
        slot: 'C',
        name: 'CURVE FLASH',
        cost: 250,
        maxCharges: 2,
        freeCharges: 1,
        icon: '◐',
        summary: 'Bouncing solar flare orb. Turn away to dodge the blind!',
      },
      Q: {
        slot: 'Q',
        name: 'EMBER POOL',
        cost: 200,
        maxCharges: 1,
        freeCharges: 0,
        icon: '♨',
        summary: 'Lob an incendiary charge that burns enemies inside its fire zone (5s).',
      },
      E: {
        slot: 'E',
        name: 'RECON BOLT',
        cost: 0,
        maxCharges: 1,
        freeCharges: 1,
        icon: '◎',
        summary: 'Signature: Fire a sonar dart that pulses 3× revealing visible enemies through walls!',
      },
      X: {
        slot: 'X',
        name: 'ORBITAL FURY',
        cost: 0,
        maxCharges: 1,
        freeCharges: 0,
        icon: '✹',
        summary: 'Unleash a piercing solar blast lane dealing massive damage to enemies ahead.',
        isUlt: true,
        ultCost: 6,
      },
    },
  },
  bastion: {
    id: 'bastion',
    name: 'BASTION',
    role: 'SENTINEL',
    tagline: 'Defensive anchor who fortifies sites with crystal barriers, slows, and healing.',
    accentHex: '#39f0a4',
    primaryColor: 0x2ce39b,
    suitColor: 0x1e2f2e,
    visorColor: 0x9effd6,
    hairColor: 0x132022,
    ultPoints: 7,
    abilities: {
      C: {
        slot: 'C',
        name: 'CRYSTAL WALL',
        cost: 400,
        maxCharges: 1,
        freeCharges: 0,
        icon: '▬',
        summary: 'Raise a solid 4-segment breakable barrier blocking bullets & movement.',
      },
      Q: {
        slot: 'Q',
        name: 'FROST ORB',
        cost: 200,
        maxCharges: 2,
        freeCharges: 1,
        icon: '❄',
        summary: 'Shatter a freezing field on the ground that slows players by 50% (7s).',
      },
      E: {
        slot: 'E',
        name: 'VITAL MEND',
        cost: 0,
        maxCharges: 1,
        freeCharges: 1,
        icon: '✚',
        summary: 'Signature: Restore health up to 100 HP (heals targeted ally or yourself!).',
      },
      X: {
        slot: 'X',
        name: 'SECOND WIND',
        cost: 0,
        maxCharges: 1,
        freeCharges: 0,
        icon: '↺',
        summary: 'Resurrect your nearest fallen teammate back into the fight at full health.',
        isUlt: true,
        ultCost: 7,
      },
    },
  },
};

export const AGENT_LIST: AgentId[] = ['zephyr', 'umbra', 'solar', 'bastion'];

# VALENCE v2 — Tactical FPS & Desktop App

Valorant-inspired 3D tactical FPS built with **Three.js**, **TypeScript**, **Vite**, and an authoritative **Node.js WebSocket** server — playable in the browser, as an **installable PWA desktop app**, or via the included **Windows desktop launcher** / **Electron shell**.

## What's Inside
- **Valorant-Style Shell Lobby**: `PLAY` | `AGENTS` | `ARSENAL` | `CAREER` (persistent match history) | `SETTINGS`, mode selector tabs (`UNRATED`, `SWIFTPLAY`, `DEATHMATCH`, `THE RANGE`), 5-slot Party Cards, and a live 3D rotating Agent Showcase pedestal.
- **Agent Select**: Live countdown, squad lock-in panel, ability cards, and 4 unique Agents with full **4-skill + Ultimate (`C/Q/E/X`)** kits:
  - **ZEPHYR** (*Duelist*): Cloudburst smoke, Updraft vertical boost, Tailwind dash (recharges every 2 kills!), **Storm Blades** ult (5 pinpoint mid-air knives, resets on kill!)
  - **UMBRA** (*Controller*): Shroud Step blink, Paranoia piercing blind, Dark Cover long smoke, **Eclipse** ult (map teleport + radar jam!)
  - **SOLAR** (*Initiator*): Curve Flash orb, Ember Pool molly, Recon Bolt sonar dart (3× wall-scan reveal!), **Orbital Fury** ult (solar blast lane!)
  - **BASTION** (*Sentinel*): Crystal Wall (4-segment breakable barrier!), Frost Orb slow field, Vital Mend heal, **Second Wind** ult (ally revive!)
- **12 Weapons + Full 4-Column Buy Menu (`B`)**: `CLASSIC` (RMB 3-burst), `GHOST`, `SHERIFF`, `SPECTRE`, `JUDGE` (10-pellet auto shotgun), `BULLDOG` (ADS 3-burst), `PHANTOM`, `VANDAL`, `MARSHAL`, `OPERATOR` (2-stage scope), `ODIN` (100-rd LMG), `TACTICAL KNIFE` — right-click owned items to **sell/refund**!
- **4 Modes**: `UNRATED` (Spike Defuse, Ult Orbs, Combat Report, Kill Banners/ACE), `SWIFTPLAY` (fast FT4), `DEATHMATCH` (instant respawn, first to 20 kills), and `THE RANGE` (6 strafing target dummies, infinite ammo/skills, swap weapons anytime).

## Running as a Desktop App
1. **Instant Windows Desktop App (no extra download):** Double-click **`Launch-VALENCE-App.bat`** — auto-starts the local server and opens VALENCE in a frameless standalone Edge/Chrome app window!
2. **Installable PWA:** Open `http://localhost:3000` in Chrome or Edge and click the **Install App** button in the address bar (or lobby header).
3. **Electron Desktop App:** Run `npm i -D electron` once, then `npm run app`.

## Running via Terminal
```bash
npm install
npm run build
npm start
```
Open `http://localhost:3000` and share `http://<your-ip>:3000/?room=CODE` with friends.

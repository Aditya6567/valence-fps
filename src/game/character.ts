import * as THREE from 'three';
import { AGENTS, type AgentId } from '../../shared/agents.js';
import type { PlayerSnapshot, Team } from '../../shared/protocol.js';
import { WEAPONS, type WeaponId } from '../../shared/weapons.js';

function createWeaponProp(id: WeaponId): THREE.Group {
  const g = new THREE.Group();
  const dark = new THREE.MeshStandardMaterial({ color: 0x1a2029, roughness: 0.34, metalness: 0.82 });
  const mid = new THREE.MeshStandardMaterial({ color: 0x3b4656, roughness: 0.38, metalness: 0.68 });
  const accent = new THREE.MeshStandardMaterial({ color: WEAPONS[id].accentColor, roughness: 0.28, metalness: 0.62 });

  if (id === 'classic' || id === 'ghost' || id === 'sheriff') {
    const len = id === 'ghost' ? 0.34 : id === 'sheriff' ? 0.28 : 0.22;
    const slide = new THREE.Mesh(new THREE.BoxGeometry(0.048, 0.058, len), mid);
    slide.position.set(0, 0.025, -len * 0.35);
    const frame = new THREE.Mesh(new THREE.BoxGeometry(0.044, 0.036, len * 0.85), dark);
    frame.position.set(0, -0.015, -len * 0.28);
    const grip = new THREE.Mesh(new THREE.BoxGeometry(0.042, 0.12, 0.055), dark);
    grip.position.set(0, -0.075, 0.02); grip.rotation.x = 0.22;
    if (id === 'ghost') {
      const sil = new THREE.Mesh(new THREE.CylinderGeometry(0.016, 0.016, 0.2, 12), dark);
      sil.rotation.x = Math.PI / 2; sil.position.set(0, 0.025, -len * 0.95);
      g.add(sil);
    }
    g.add(slide, frame, grip);
  } else if (id === 'knife' || id === 'stormblade') {
    const hilt = new THREE.Mesh(new THREE.CylinderGeometry(0.016, 0.018, 0.12, 10), dark);
    hilt.rotation.x = Math.PI / 2;
    const blade = new THREE.Mesh(new THREE.ConeGeometry(0.026, 0.28, 4), accent);
    blade.rotation.x = -Math.PI / 2; blade.position.set(0, 0, -0.18);
    g.add(hilt, blade);
  } else if (id === 'operator' || id === 'marshal') {
    const stock = new THREE.Mesh(new THREE.BoxGeometry(0.058, 0.105, 0.36), mid);
    stock.position.set(0, 0, 0.12);
    const rec = new THREE.Mesh(new THREE.BoxGeometry(0.068, 0.1, 0.42), dark);
    rec.position.set(0, 0.02, -0.2);
    const barrel = new THREE.Mesh(new THREE.CylinderGeometry(0.015, 0.018, id === 'operator' ? 0.64 : 0.48, 12), dark);
    barrel.rotation.x = Math.PI / 2; barrel.position.set(0, 0.032, -0.68);
    const scope = new THREE.Mesh(new THREE.CylinderGeometry(0.028, 0.032, 0.28, 14), mid);
    scope.rotation.x = Math.PI / 2; scope.position.set(0, 0.105, -0.18);
    const lens = new THREE.Mesh(new THREE.CylinderGeometry(0.025, 0.025, 0.015, 14), accent);
    lens.rotation.x = Math.PI / 2; lens.position.set(0, 0.105, -0.325);
    g.add(stock, rec, barrel, scope, lens);
  } else {
    const rec = new THREE.Mesh(new THREE.BoxGeometry(0.072, 0.11, 0.44), dark);
    rec.position.set(0, 0.01, -0.12);
    const shroud = new THREE.Mesh(new THREE.BoxGeometry(0.058, 0.07, 0.28), mid);
    shroud.position.set(0, 0.02, -0.42);
    const stock = new THREE.Mesh(new THREE.BoxGeometry(0.054, 0.09, 0.24), dark);
    stock.position.set(0, 0, 0.18);
    const stripe = new THREE.Mesh(new THREE.BoxGeometry(0.078, 0.02, 0.26), accent);
    stripe.position.set(0, 0.03, -0.14);
    const barrel = new THREE.Mesh(new THREE.CylinderGeometry(0.014, 0.016, id === 'phantom' || id === 'spectre' ? 0.3 : 0.2, 12), dark);
    barrel.rotation.x = Math.PI / 2; barrel.position.set(0, 0.028, -0.62);
    const mag = new THREE.Mesh(new THREE.BoxGeometry(0.04, 0.18, 0.07), dark);
    mag.position.set(0, -0.1, -0.14); mag.rotation.x = 0.2;
    g.add(rec, shroud, stock, stripe, barrel, mag);
  }
  return g;
}

/**
 * Sculpted, anatomically proportioned 3D tactical operator (total height ~1.82m, feet at y=0).
 * Uses smooth capsules, contoured armor vest, articulated hip/knee/shoulder/elbow joints,
 * sculpted head/hair/visor/earpiece, combat boots, backpack & agent-unique accessories.
 */
export class CharacterMesh {
  readonly root = new THREE.Group();
  private bodyPivot = new THREE.Group();
  private upperBody = new THREE.Group();
  private headGroup = new THREE.Group();
  private leftHip = new THREE.Group();
  private rightHip = new THREE.Group();
  private leftKnee = new THREE.Group();
  private rightKnee = new THREE.Group();
  private leftShoulder = new THREE.Group();
  private rightShoulder = new THREE.Group();
  private gunMount = new THREE.Group();
  private blindHalo: THREE.Mesh;
  private revealedDiamond: THREE.Mesh;
  private healRing: THREE.Mesh;
  private teamRing: THREE.Mesh;
  private contactShadow: THREE.Mesh;
  private spikePack: THREE.Mesh;
  private nameTag: THREE.Sprite;
  private visorMat: THREE.MeshStandardMaterial;
  private currentWeapon: WeaponId | null = null;
  private flashMats: THREE.MeshStandardMaterial[] = [];
  private origColors: number[] = [];
  private stridePhase = 0;
  private idleTime = Math.random() * 6;
  private deathFall = 0;
  private wasAlive = true;
  private isAllyState: boolean;
  private agentId: AgentId;
  private team: Team;
  private scarfOrCape: THREE.Object3D | null = null;

  constructor(agent: AgentId, team: Team, name: string, isAlly: boolean) {
    this.agentId = agent;
    this.team = team;
    this.isAllyState = isAlly;
    const def = AGENTS[agent];
    const isEnemy = !isAlly;

    // Realistic PBR materials
    const suitMat = new THREE.MeshStandardMaterial({ color: def.suitColor, roughness: 0.72, metalness: 0.14 });
    const clothDark = new THREE.MeshStandardMaterial({ color: 0x161b22, roughness: 0.84, metalness: 0.08 });
    const armorMat = new THREE.MeshStandardMaterial({ color: 0x242c37, roughness: 0.44, metalness: 0.56 });
    const accentMat = new THREE.MeshStandardMaterial({
      color: def.primaryColor, roughness: 0.34, metalness: 0.48,
      emissive: new THREE.Color(def.primaryColor), emissiveIntensity: 0.18,
    });
    const leatherMat = new THREE.MeshStandardMaterial({ color: 0x1b1918, roughness: 0.62, metalness: 0.16 });
    const skinTone = agent === 'umbra' ? 0xc29e8c : agent === 'solar' ? 0xc79270 : agent === 'bastion' ? 0xd2a88d : 0xdcb89e;
    const skinMat = new THREE.MeshStandardMaterial({ color: skinTone, roughness: 0.58, metalness: 0.04 });
    const hairMat = new THREE.MeshStandardMaterial({ color: def.hairColor, roughness: 0.68, metalness: 0.1 });
    this.visorMat = new THREE.MeshStandardMaterial({
      color: isEnemy ? 0xff4655 : def.visorColor,
      roughness: 0.1, metalness: 0.88,
      emissive: new THREE.Color(isEnemy ? 0xff4655 : def.primaryColor),
      emissiveIntensity: 0.85,
    });

    this.flashMats = [suitMat, accentMat, armorMat];
    this.origColors = [suitMat.color.getHex(), accentMat.color.getHex(), armorMat.color.getHex()];

    // Soft grounded contact shadow
    this.contactShadow = new THREE.Mesh(
      new THREE.CircleGeometry(0.46, 20),
      new THREE.MeshBasicMaterial({ color: 0x05080d, transparent: true, opacity: 0.32, depthWrite: false })
    );
    this.contactShadow.rotation.x = -Math.PI / 2;
    this.contactShadow.position.y = 0.025;
    this.root.add(this.contactShadow);

    // ---- ARTICULATED LEGS (Hip -> Thigh -> Knee -> Shin -> Combat Boot) ----
    const buildLeg = (hipGroup: THREE.Group, kneeGroup: THREE.Group, side: number) => {
      hipGroup.position.set(side * 0.135, 0.9, 0);

      // Thigh capsule
      const thigh = new THREE.Mesh(new THREE.CapsuleGeometry(0.1, 0.28, 6, 12), suitMat);
      thigh.position.set(0, -0.22, 0); thigh.castShadow = true;
      // Tactical thigh holster / strap on right leg
      const strap = new THREE.Mesh(new THREE.CylinderGeometry(0.106, 0.102, 0.055, 12), armorMat);
      strap.position.set(0, -0.24, 0);
      hipGroup.add(thigh, strap);
      if (side > 0) {
        const holster = new THREE.Mesh(new THREE.BoxGeometry(0.065, 0.15, 0.11), leatherMat);
        holster.position.set(0.105, -0.24, 0.01);
        hipGroup.add(holster);
      }

      // Knee joint + armored knee pad
      kneeGroup.position.set(0, -0.44, 0);
      const kneePad = new THREE.Mesh(new THREE.SphereGeometry(0.072, 10, 8), armorMat);
      kneePad.scale.set(1.0, 1.15, 0.8);
      kneePad.position.set(0, 0, -0.055);
      // Shin / calf
      const shin = new THREE.Mesh(new THREE.CapsuleGeometry(0.078, 0.26, 6, 12), clothDark);
      shin.position.set(0, -0.2, 0); shin.castShadow = true;
      // Boot (ankle + rounded sole + toe)
      const bootAnkle = new THREE.Mesh(new THREE.CylinderGeometry(0.078, 0.088, 0.13, 12), leatherMat);
      bootAnkle.position.set(0, -0.37, 0.01); bootAnkle.castShadow = true;
      const bootToe = new THREE.Mesh(new THREE.CapsuleGeometry(0.068, 0.12, 6, 10), leatherMat);
      bootToe.rotation.x = Math.PI / 2;
      bootToe.scale.set(1.0, 1.0, 0.72);
      bootToe.position.set(0, -0.425, -0.075); bootToe.castShadow = true;
      const bootSole = new THREE.Mesh(new THREE.BoxGeometry(0.125, 0.032, 0.25), accentMat);
      bootSole.position.set(0, -0.45, -0.055);

      kneeGroup.add(kneePad, shin, bootAnkle, bootToe, bootSole);
      hipGroup.add(kneeGroup);
    };

    buildLeg(this.leftHip, this.leftKnee, -1);
    buildLeg(this.rightHip, this.rightKnee, 1);

    // ---- PELVIS & WAIST ----
    const pelvis = new THREE.Mesh(new THREE.CylinderGeometry(0.2, 0.18, 0.18, 14), suitMat);
    pelvis.scale.set(1.12, 1, 0.78);
    pelvis.position.set(0, 0.9, 0); pelvis.castShadow = true;
    const belt = new THREE.Mesh(new THREE.CylinderGeometry(0.215, 0.21, 0.065, 16), leatherMat);
    belt.scale.set(1.12, 1, 0.8);
    belt.position.set(0, 0.98, 0);
    const buckle = new THREE.Mesh(new THREE.BoxGeometry(0.09, 0.068, 0.04), accentMat);
    buckle.position.set(0, 0.98, -0.17);
    // Belt utility pouches
    for (const px of [-0.19, 0.19]) {
      const pouch = new THREE.Mesh(new THREE.BoxGeometry(0.075, 0.09, 0.065), armorMat);
      pouch.position.set(px, 0.96, -0.08);
      this.bodyPivot.add(pouch);
    }

    // ---- UPPER BODY (Chest, Plate Carrier, Pouches, Harness, Backpack) ----
    this.upperBody.position.set(0, 1.0, 0);

    const abdomen = new THREE.Mesh(new THREE.CylinderGeometry(0.2, 0.185, 0.24, 14), suitMat);
    abdomen.scale.set(1.1, 1, 0.76);
    abdomen.position.set(0, 0.1, 0); abdomen.castShadow = true;

    const chest = new THREE.Mesh(new THREE.CylinderGeometry(0.23, 0.2, 0.34, 14), suitMat);
    chest.scale.set(1.22, 1, 0.76);
    chest.position.set(0, 0.33, 0); chest.castShadow = true;

    // Contoured Tactical Plate Carrier Vest
    const vestFront = new THREE.Mesh(new THREE.BoxGeometry(0.38, 0.32, 0.085), armorMat);
    vestFront.position.set(0, 0.32, -0.14); vestFront.castShadow = true;
    const vestBack = new THREE.Mesh(new THREE.BoxGeometry(0.36, 0.31, 0.08), armorMat);
    vestBack.position.set(0, 0.32, 0.135);
    const chestStripe = new THREE.Mesh(new THREE.BoxGeometry(0.28, 0.042, 0.092), accentMat);
    chestStripe.position.set(0, 0.42, -0.142);
    // 3 sculpted magazine pouches on front rig
    for (const mx of [-0.1, 0, 0.1]) {
      const mp = new THREE.Mesh(new THREE.BoxGeometry(0.072, 0.11, 0.042), clothDark);
      mp.position.set(mx, 0.23, -0.19);
      this.upperBody.add(mp);
    }
    // Shoulder straps connecting front & back plates
    for (const sx of [-0.14, 0.14]) {
      const strap = new THREE.Mesh(new THREE.BoxGeometry(0.068, 0.055, 0.31), leatherMat);
      strap.position.set(sx, 0.485, 0);
      this.upperBody.add(strap);
    }
    // Tactical Collar / Neck Guard
    const collar = new THREE.Mesh(new THREE.CylinderGeometry(0.115, 0.145, 0.085, 14), armorMat);
    collar.position.set(0, 0.505, 0);

    // Tactical Backpack + comms antenna
    const pack = new THREE.Mesh(new THREE.BoxGeometry(0.24, 0.28, 0.11), clothDark);
    pack.position.set(0, 0.32, 0.205); pack.castShadow = true;
    const antenna = new THREE.Mesh(new THREE.CylinderGeometry(0.006, 0.008, 0.24, 6), armorMat);
    antenna.position.set(-0.09, 0.54, 0.22);
    this.upperBody.add(abdomen, chest, vestFront, vestBack, chestStripe, collar, pack, antenna);

    // ---- AGENT-UNIQUE SILHOUETTE ACCESSORIES ----
    if (agent === 'zephyr') {
      const scarfWrap = new THREE.Mesh(new THREE.TorusGeometry(0.14, 0.042, 8, 18), accentMat);
      scarfWrap.rotation.x = Math.PI / 2; scarfWrap.position.set(0, 0.51, 0);
      const scarfTail = new THREE.Mesh(new THREE.CapsuleGeometry(0.042, 0.38, 6, 10), accentMat);
      scarfTail.position.set(0.08, 0.33, 0.28); scarfTail.rotation.set(0.32, 0.15, -0.18);
      this.scarfOrCape = scarfTail;
      this.upperBody.add(scarfWrap, scarfTail);
    } else if (agent === 'umbra') {
      const mantle = new THREE.Mesh(new THREE.CylinderGeometry(0.24, 0.36, 0.62, 14, 1, true, Math.PI * 0.15, Math.PI * 0.7), suitMat);
      mantle.material = suitMat.clone();
      (mantle.material as THREE.MeshStandardMaterial).side = THREE.DoubleSide;
      mantle.position.set(0, 0.14, 0.06);
      this.scarfOrCape = mantle;
      this.upperBody.add(mantle);
    } else if (agent === 'solar') {
      const flareRing = new THREE.Mesh(new THREE.TorusGeometry(0.17, 0.022, 8, 20), accentMat);
      flareRing.rotation.x = Math.PI / 2; flareRing.position.set(0, 0.51, 0);
      this.upperBody.add(flareRing);
    } else if (agent === 'bastion') {
      const crystal = new THREE.Mesh(new THREE.OctahedronGeometry(0.125, 0), accentMat);
      crystal.scale.set(0.8, 1.5, 0.8);
      crystal.position.set(-0.34, 0.52, 0);
      this.upperBody.add(crystal);
    }

    // ---- ARTICULATED ARMS (Shoulder -> Bicep -> Elbow -> Forearm -> Glove) ----
    const buildArm = (group: THREE.Group, side: number) => {
      group.position.set(side * 0.295, 0.43, -0.02);
      // Rounded Pauldron Shoulder Pad
      const pad = new THREE.Mesh(new THREE.SphereGeometry(0.105, 12, 10), armorMat);
      pad.scale.set(1.05, 0.9, 1.1);
      pad.position.set(side * 0.02, 0.02, 0); pad.castShadow = true;
      const padTrim = new THREE.Mesh(new THREE.TorusGeometry(0.088, 0.015, 6, 14), accentMat);
      padTrim.rotation.y = Math.PI / 2; padTrim.position.set(side * 0.07, 0.02, 0);
      // Upper arm
      const upper = new THREE.Mesh(new THREE.CapsuleGeometry(0.068, 0.2, 6, 10), suitMat);
      upper.rotation.x = side < 0 ? 1.05 : 1.38;
      upper.position.set(side * 0.02, -0.1, -0.11); upper.castShadow = true;
      // Forearm reaching toward rifle grip
      const fore = new THREE.Mesh(new THREE.CapsuleGeometry(0.056, 0.2, 6, 10), clothDark);
      fore.rotation.x = Math.PI / 2 + (side < 0 ? -0.1 : 0.04);
      fore.rotation.z = side < 0 ? -0.52 : 0.08;
      fore.position.set(side < 0 ? 0.14 : -0.01, -0.14, -0.32); fore.castShadow = true;
      // Tactical gloved hand
      const hand = new THREE.Mesh(new THREE.SphereGeometry(0.056, 10, 8), leatherMat);
      hand.position.set(side < 0 ? 0.22 : -0.02, -0.135, -0.44);
      group.add(pad, padTrim, upper, fore, hand);
    };

    buildArm(this.leftShoulder, -1);
    buildArm(this.rightShoulder, 1);

    this.gunMount.position.set(0.24, 0.3, -0.44);

    // ---- SCULPTED HEAD, NECK, HAIR/HOOD, EARPIECE & VISOR ----
    this.headGroup.position.set(0, 0.56, 0);
    const neck = new THREE.Mesh(new THREE.CylinderGeometry(0.062, 0.072, 0.12, 12), skinMat);
    neck.position.set(0, -0.02, 0);
    // Smooth oval head cranium + slight jaw taper
    const cranium = new THREE.Mesh(new THREE.SphereGeometry(0.145, 16, 14), skinMat);
    cranium.scale.set(0.92, 1.08, 0.98);
    cranium.position.set(0, 0.12, -0.005); cranium.castShadow = true;
    const jaw = new THREE.Mesh(new THREE.CylinderGeometry(0.105, 0.075, 0.11, 12), skinMat);
    jaw.position.set(0, 0.045, -0.022);
    // Subtle nose ridge for human silhouette depth
    const nose = new THREE.Mesh(new THREE.ConeGeometry(0.022, 0.055, 6), skinMat);
    nose.rotation.x = -Math.PI * 0.45;
    nose.position.set(0, 0.105, -0.148);
    // Tactical earpiece comms headset
    const ear = new THREE.Mesh(new THREE.CylinderGeometry(0.044, 0.044, 0.028, 12), armorMat);
    ear.rotation.z = Math.PI / 2; ear.position.set(0.132, 0.115, 0.01);
    const mic = new THREE.Mesh(new THREE.CylinderGeometry(0.006, 0.006, 0.12, 6), armorMat);
    mic.rotation.x = Math.PI / 2; mic.rotation.z = 0.55;
    mic.position.set(0.095, 0.068, -0.07);

    // Sculpted Visor (curved glass shield across eyes!)
    const visor = new THREE.Mesh(
      new THREE.CylinderGeometry(0.142, 0.142, 0.065, 18, 1, false, Math.PI * 0.65, Math.PI * 0.7),
      this.visorMat
    );
    visor.position.set(0, 0.13, -0.015);
    visor.scale.set(0.94, 1, 1.02);

    // Distinct Hair / Helmet / Hood per Agent
    if (agent === 'umbra') {
      const hood = new THREE.Mesh(new THREE.SphereGeometry(0.168, 16, 14), suitMat);
      hood.scale.set(1.0, 1.12, 1.08); hood.position.set(0, 0.14, 0.02); hood.castShadow = true;
      const cowl = new THREE.Mesh(new THREE.TorusGeometry(0.135, 0.032, 8, 18), clothDark);
      cowl.position.set(0, 0.13, -0.08);
      this.headGroup.add(hood, cowl);
    } else if (agent === 'bastion') {
      const helm = new THREE.Mesh(new THREE.SphereGeometry(0.158, 16, 14, 0, Math.PI * 2, 0, Math.PI * 0.6), armorMat);
      helm.position.set(0, 0.145, 0); helm.castShadow = true;
      const crest = new THREE.Mesh(new THREE.BoxGeometry(0.055, 0.065, 0.24), accentMat);
      crest.position.set(0, 0.285, -0.01);
      this.headGroup.add(helm, crest);
    } else if (agent === 'zephyr') {
      const hairCap = new THREE.Mesh(new THREE.SphereGeometry(0.154, 16, 12, 0, Math.PI * 2, 0, Math.PI * 0.56), hairMat);
      hairCap.position.set(0, 0.145, 0.005);
      const bun = new THREE.Mesh(new THREE.SphereGeometry(0.068, 10, 10), hairMat);
      bun.position.set(0, 0.22, 0.14);
      const headband = new THREE.Mesh(new THREE.TorusGeometry(0.138, 0.014, 6, 20), accentMat);
      headband.rotation.x = Math.PI / 2 - 0.12; headband.position.set(0, 0.19, 0);
      this.headGroup.add(hairCap, bun, headband);
    } else {
      // SOLAR spiky tactical hair + visor band
      const hairCap = new THREE.Mesh(new THREE.SphereGeometry(0.155, 16, 12, 0, Math.PI * 2, 0, Math.PI * 0.55), hairMat);
      hairCap.position.set(0, 0.145, 0.005);
      const spike1 = new THREE.Mesh(new THREE.ConeGeometry(0.045, 0.14, 6), hairMat);
      spike1.position.set(0, 0.295, -0.05); spike1.rotation.x = -0.35;
      const spike2 = new THREE.Mesh(new THREE.ConeGeometry(0.038, 0.12, 6), accentMat);
      spike2.position.set(-0.07, 0.275, -0.04); spike2.rotation.set(-0.25, 0, 0.35);
      this.headGroup.add(hairCap, spike1, spike2);
    }

    this.headGroup.add(neck, cranium, jaw, nose, ear, mic, visor);

    // Spike Pack (visible when carrying Spike)
    this.spikePack = new THREE.Mesh(
      new THREE.CylinderGeometry(0.14, 0.16, 0.34, 6),
      new THREE.MeshStandardMaterial({ color: 0xf5c542, emissive: new THREE.Color(0xd19412), emissiveIntensity: 0.65, metalness: 0.4, roughness: 0.3 })
    );
    this.spikePack.position.set(0, 0.32, 0.3);
    this.spikePack.visible = false;

    this.upperBody.add(this.leftShoulder, this.rightShoulder, this.gunMount, this.headGroup, this.spikePack);
    this.bodyPivot.add(pelvis, belt, buckle, this.leftHip, this.rightHip, this.upperBody);
    this.root.add(this.bodyPivot);

    // Status FX
    this.blindHalo = new THREE.Mesh(
      new THREE.TorusGeometry(0.32, 0.038, 8, 24),
      new THREE.MeshBasicMaterial({ color: 0xffe46b, transparent: true, opacity: 0.92 })
    );
    this.blindHalo.rotation.x = Math.PI / 2; this.blindHalo.position.set(0, 1.98, 0); this.blindHalo.visible = false;

    this.revealedDiamond = new THREE.Mesh(
      new THREE.OctahedronGeometry(0.24, 0),
      new THREE.MeshBasicMaterial({ color: 0xff4655, depthTest: false, transparent: true, opacity: 0.95 })
    );
    this.revealedDiamond.position.set(0, 2.24, 0); this.revealedDiamond.renderOrder = 999; this.revealedDiamond.visible = false;

    this.healRing = new THREE.Mesh(
      new THREE.TorusGeometry(0.54, 0.036, 6, 24),
      new THREE.MeshBasicMaterial({ color: 0x39ff9f, transparent: true, opacity: 0.8 })
    );
    this.healRing.rotation.x = Math.PI / 2; this.healRing.position.set(0, 0.12, 0); this.healRing.visible = false;

    this.teamRing = new THREE.Mesh(
      new THREE.RingGeometry(0.41, 0.47, 28),
      new THREE.MeshBasicMaterial({ color: isAlly ? 0x2de2e6 : 0xff4655, side: THREE.DoubleSide, transparent: true, opacity: isAlly ? 0.4 : 0.72 })
    );
    this.teamRing.rotation.x = -Math.PI / 2; this.teamRing.position.y = 0.035;

    this.nameTag = this.createNameSprite(name, isAlly ? '#5ef2f6' : '#ff4655');
    this.nameTag.position.set(0, 2.22, 0); this.nameTag.visible = isAlly;
    this.root.add(this.blindHalo, this.revealedDiamond, this.healRing, this.teamRing, this.nameTag);

    this.setWeapon('classic');
  }

  private createNameSprite(text: string, color: string): THREE.Sprite {
    const c = document.createElement('canvas'); c.width = 256; c.height = 64;
    const ctx = c.getContext('2d')!;
    ctx.fillStyle = 'rgba(11,17,25,0.78)'; ctx.fillRect(22, 12, 212, 38);
    ctx.fillStyle = color; ctx.font = 'bold 23px sans-serif'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    ctx.fillText(text, 128, 32);
    const tex = new THREE.CanvasTexture(c); tex.colorSpace = THREE.SRGBColorSpace;
    const sp = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex, transparent: true, depthTest: false }));
    sp.scale.set(1.62, 0.4, 1);
    return sp;
  }

  setWeapon(id: WeaponId) {
    if (this.currentWeapon === id) return;
    this.currentWeapon = id;
    while (this.gunMount.children.length > 0) this.gunMount.remove(this.gunMount.children[0]);
    this.gunMount.add(createWeaponProp(id));
  }

  getAgent(): AgentId { return this.agentId; }
  getTeam(): Team { return this.team; }

  /** Subtle breathing & scarf sway animation for Lobby/Agent Select showcase stage. */
  animateShowcase(dt: number) {
    this.idleTime += dt;
    this.upperBody.position.y = 1.0 + Math.sin(this.idleTime * 2.1) * 0.014;
    this.headGroup.rotation.y = Math.sin(this.idleTime * 0.9) * 0.14;
    this.headGroup.rotation.x = Math.sin(this.idleTime * 1.4) * 0.04;
    this.leftHip.rotation.x = 0; this.rightHip.rotation.x = 0;
    this.leftKnee.rotation.x = 0; this.rightKnee.rotation.x = 0;
    if (this.scarfOrCape) this.scarfOrCape.rotation.x = 0.25 + Math.sin(this.idleTime * 3.0) * 0.08;
    this.teamRing.visible = false;
    this.nameTag.visible = false;
  }

  update(snap: PlayerSnapshot, dt: number, now: number, isAlly: boolean) {
    this.idleTime += dt;

    // Smooth collapse animation on death (instead of disappearing instantaneously!)
    if (!snap.alive) {
      if (this.wasAlive) {
        this.wasAlive = false;
        this.deathFall = 0;
      }
      this.deathFall = Math.min(1, this.deathFall + dt * 3.2);
      this.bodyPivot.rotation.x = this.deathFall * (Math.PI * 0.48);
      this.bodyPivot.position.y = -this.deathFall * 0.65;
      this.blindHalo.visible = false;
      this.revealedDiamond.visible = false;
      this.healRing.visible = false;
      this.teamRing.visible = false;
      this.nameTag.visible = false;
      this.root.visible = this.deathFall < 0.98;
      return;
    }

    if (!this.wasAlive) {
      this.wasAlive = true;
      this.deathFall = 0;
      this.bodyPivot.rotation.x = 0;
      this.bodyPivot.position.y = 0;
    }

    this.root.visible = true;
    this.teamRing.visible = true;

    const alpha = Math.min(1, dt * 18);
    this.root.position.x += (snap.x - this.root.position.x) * alpha;
    this.root.position.y += (snap.y - this.root.position.y) * alpha;
    this.root.position.z += (snap.z - this.root.position.z) * alpha;

    let dyaw = snap.yaw - this.root.rotation.y;
    while (dyaw > Math.PI) dyaw -= Math.PI * 2;
    while (dyaw < -Math.PI) dyaw += Math.PI * 2;
    this.root.rotation.y += dyaw * alpha;

    // Upper body tracks aim pitch cleanly
    const aimP = Math.max(-0.55, Math.min(0.55, snap.pitch * 0.72));
    this.headGroup.rotation.x = aimP;
    this.gunMount.rotation.x = aimP;
    this.leftShoulder.rotation.x = aimP * 0.6;
    this.rightShoulder.rotation.x = aimP * 0.75;

    // Natural crouch drop & bent knee stance
    const targetBodyY = snap.crouching ? -0.34 : 0;
    this.bodyPivot.position.y += (targetBodyY - this.bodyPivot.position.y) * Math.min(1, dt * 14);
    this.upperBody.position.y = 1.0 + Math.sin(this.idleTime * 2.2) * 0.01;

    // Articulated hip + knee run cycle
    const speed = Math.hypot(snap.vx, snap.vz);
    if (speed > 0.35 && snap.grounded) {
      this.stridePhase += dt * Math.min(15, speed * 2.35);
      const swing = Math.sin(this.stridePhase);
      this.leftHip.rotation.x = swing * 0.58;
      this.rightHip.rotation.x = -swing * 0.58;
      this.leftKnee.rotation.x = Math.max(0, -swing) * 0.68;
      this.rightKnee.rotation.x = Math.max(0, swing) * 0.68;
      this.upperBody.rotation.z = swing * 0.03;
    } else if (snap.crouching) {
      this.leftHip.rotation.x = -0.6; this.rightHip.rotation.x = -0.38;
      this.leftKnee.rotation.x = 0.95; this.rightKnee.rotation.x = 0.65;
    } else {
      this.leftHip.rotation.x *= 0.8; this.rightHip.rotation.x *= 0.8;
      this.leftKnee.rotation.x *= 0.8; this.rightKnee.rotation.x *= 0.8;
      this.upperBody.rotation.z *= 0.8;
    }

    if (this.scarfOrCape) {
      this.scarfOrCape.rotation.x = 0.22 + Math.min(0.45, speed * 0.06) + Math.sin(this.idleTime * 4) * 0.06;
    }

    // Team swap visor / ring / nameplate sync
    if (this.isAllyState !== isAlly || this.team !== snap.team) {
      this.isAllyState = isAlly;
      this.team = snap.team;
      const def = AGENTS[this.agentId];
      this.visorMat.color.setHex(isAlly ? def.visorColor : 0xff4655);
      this.visorMat.emissive.setHex(isAlly ? def.primaryColor : 0xff4655);
      (this.teamRing.material as THREE.MeshBasicMaterial).color.setHex(isAlly ? 0x2de2e6 : 0xff4655);
    }

    this.setWeapon(snap.weapon);
    this.spikePack.visible = snap.hasSpike;
    this.nameTag.visible = isAlly;

    this.blindHalo.visible = now < snap.blindUntil;
    if (this.blindHalo.visible) this.blindHalo.rotation.z += dt * 7;

    this.revealedDiamond.visible = !isAlly && now < snap.revealedUntil;
    if (this.revealedDiamond.visible) this.revealedDiamond.rotation.y += dt * 5;

    this.healRing.visible = now < snap.healingUntil;
    if (this.healRing.visible) this.healRing.position.y = 0.2 + ((now * 0.002) % 1.4);

    const hit = now < snap.hitFlashUntil;
    for (let i = 0; i < this.flashMats.length; i++) {
      this.flashMats[i].color.setHex(hit ? 0xffffff : this.origColors[i]);
    }
  }
}

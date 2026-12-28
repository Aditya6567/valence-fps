import * as THREE from 'three';
import { AGENTS, type AgentId } from '../../shared/agents.js';
import { WEAPONS, type WeaponId } from '../../shared/weapons.js';

export class Viewmodel {
  readonly group = new THREE.Group();
  private weaponPivot = new THREE.Group();
  private muzzleFlash: THREE.Mesh;
  private currentWeapon: WeaponId = 'classic';
  private recoilZ = 0;
  private recoilPitch = 0;
  private swayX = 0;
  private swayY = 0;
  private bobTime = 0;
  private equipAlpha = 1;
  private reloadAlpha = 0;
  private slashTimer = 0;
  private flashTimer = 0;
  private bladeGroup = new THREE.Group();
  private accentMat: THREE.MeshStandardMaterial;

  constructor() {
    this.accentMat = new THREE.MeshStandardMaterial({
      color: 0x5ce1ff, roughness: 0.3, metalness: 0.5,
      emissive: new THREE.Color(0x0b5258), emissiveIntensity: 0.45,
    });
    this.muzzleFlash = new THREE.Mesh(
      new THREE.OctahedronGeometry(0.11, 0),
      new THREE.MeshBasicMaterial({ color: 0xfff0a0, transparent: true, opacity: 0.9, blending: THREE.AdditiveBlending, depthWrite: false })
    );
    this.muzzleFlash.visible = false;
    this.group.add(this.weaponPivot);
    this.weaponPivot.add(this.muzzleFlash);
    this.buildWeapon('classic');
  }

  setAgent(agent: AgentId) {
    const def = AGENTS[agent];
    this.accentMat.color.setHex(def.primaryColor);
    this.accentMat.emissive.setHex(def.primaryColor);
    this.accentMat.emissiveIntensity = 0.28;
  }

  setWeapon(id: WeaponId) {
    if (id === this.currentWeapon) return;
    this.currentWeapon = id;
    this.equipAlpha = 0;
    this.slashTimer = 0;
    this.buildWeapon(id);
  }

  triggerFire(intensity = 1) {
    if (this.currentWeapon === 'knife') { this.slashTimer = 1.0; return; }
    this.recoilZ = Math.min(0.14, this.recoilZ + 0.062 * intensity);
    this.recoilPitch = Math.min(0.28, this.recoilPitch + 0.115 * intensity);
    const w = WEAPONS[this.currentWeapon];
    if (!w.silenced && this.currentWeapon !== 'stormblade') {
      this.flashTimer = 0.05;
      this.muzzleFlash.rotation.z = Math.random() * Math.PI * 2;
      this.muzzleFlash.scale.setScalar(0.75 + Math.random() * 0.45);
    }
  }

  addSway(dx: number, dy: number) {
    this.swayX = Math.max(-0.04, Math.min(0.04, this.swayX - dx * 0.00018));
    this.swayY = Math.max(-0.04, Math.min(0.04, this.swayY + dy * 0.00018));
  }

  private buildWeapon(id: WeaponId) {
    for (let i = this.weaponPivot.children.length - 1; i >= 0; i--) {
      const ch = this.weaponPivot.children[i];
      if (ch !== this.muzzleFlash) this.weaponPivot.remove(ch);
    }
    this.bladeGroup = new THREE.Group();

    const metalDark = new THREE.MeshStandardMaterial({ color: 0x1a212c, roughness: 0.28, metalness: 0.86 });
    const metalMid = new THREE.MeshStandardMaterial({ color: 0x3f4c5e, roughness: 0.34, metalness: 0.72 });
    const gunAccent = new THREE.MeshStandardMaterial({ color: WEAPONS[id].accentColor, roughness: 0.26, metalness: 0.62 });
    const sleeve = new THREE.MeshStandardMaterial({ color: 0x202733, roughness: 0.78, metalness: 0.12 });
    const glove = new THREE.MeshStandardMaterial({ color: 0x16191f, roughness: 0.62, metalness: 0.18 });
    const skin = new THREE.MeshStandardMaterial({ color: 0xd4ad92, roughness: 0.56 });

    // Sculpted rounded tactical right forearm + wrist + gloved palm
    const rArm = new THREE.Mesh(new THREE.CapsuleGeometry(0.056, 0.34, 6, 12), sleeve);
    rArm.rotation.x = Math.PI / 2 + 0.18;
    rArm.rotation.z = -0.15;
    rArm.position.set(0.08, -0.14, 0.31);
    const rCuff = new THREE.Mesh(new THREE.CylinderGeometry(0.052, 0.052, 0.04, 12), this.accentMat);
    rCuff.rotation.x = Math.PI / 2;
    rCuff.position.set(0.03, -0.105, 0.19);
    const rHand = new THREE.Mesh(new THREE.SphereGeometry(0.052, 10, 8), glove);
    rHand.scale.set(0.95, 0.85, 1.15);
    rHand.position.set(0.0, -0.09, 0.12);
    const rThumb = new THREE.Mesh(new THREE.CapsuleGeometry(0.015, 0.04, 4, 6), skin);
    rThumb.rotation.z = 0.7; rThumb.position.set(-0.042, -0.055, 0.1);

    if (id === 'stormblade') {
      // 5 floating spinning cyan wind knives!
      for (let i = 0; i < 5; i++) {
        const ang = ((i - 2) * 0.34);
        const kn = new THREE.Mesh(
          new THREE.ConeGeometry(0.022, 0.28, 4),
          new THREE.MeshBasicMaterial({ color: 0x5ce1ff })
        );
        kn.rotation.x = -Math.PI / 2;
        kn.position.set(Math.sin(ang) * 0.28 - 0.15, 0.05 + Math.cos(ang) * 0.14, -0.25);
        this.bladeGroup.add(kn);
      }
      this.weaponPivot.add(this.bladeGroup);
      return;
    }

    this.weaponPivot.add(rArm, rCuff, rHand, rThumb);

    const addLeftArm = () => {
      const lArm = new THREE.Mesh(new THREE.CapsuleGeometry(0.048, 0.34, 6, 12), sleeve);
      lArm.position.set(-0.1, -0.11, -0.09);
      lArm.rotation.set(Math.PI / 2 + 0.16, 0.0, -0.46);
      const lHand = new THREE.Mesh(new THREE.SphereGeometry(0.046, 10, 8), glove);
      lHand.scale.set(1.0, 0.85, 1.15);
      lHand.position.set(-0.015, -0.068, -0.255);
      this.weaponPivot.add(lArm, lHand);
    };

    if (id === 'classic' || id === 'ghost') {
      const slide = new THREE.Mesh(new THREE.BoxGeometry(0.058, 0.072, 0.32), metalMid); slide.position.set(0, 0.02, -0.05);
      const frame = new THREE.Mesh(new THREE.BoxGeometry(0.054, 0.048, 0.28), metalDark); frame.position.set(0, -0.03, -0.03);
      const grip = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.15, 0.07), metalDark); grip.position.set(0, -0.11, 0.06); grip.rotation.x = 0.22;
      const stripe = new THREE.Mesh(new THREE.BoxGeometry(0.064, 0.015, 0.14), gunAccent); stripe.position.set(0, 0.02, -0.08);
      this.weaponPivot.add(slide, frame, grip, stripe);
      if (id === 'ghost') {
        const sil = new THREE.Mesh(new THREE.CylinderGeometry(0.022, 0.022, 0.22, 10), metalDark);
        sil.rotation.x = Math.PI / 2; sil.position.set(0, 0.02, -0.32);
        this.weaponPivot.add(sil);
        this.muzzleFlash.position.set(0, 0.02, -0.45);
      } else this.muzzleFlash.position.set(0, 0.02, -0.26);
    } else if (id === 'sheriff') {
      const body = new THREE.Mesh(new THREE.BoxGeometry(0.058, 0.088, 0.22), metalMid); body.position.set(0, 0.02, -0.02);
      const cyl = new THREE.Mesh(new THREE.CylinderGeometry(0.042, 0.042, 0.09, 10), gunAccent); cyl.rotation.x = Math.PI / 2; cyl.position.set(0, 0.015, -0.05);
      const barrel = new THREE.Mesh(new THREE.BoxGeometry(0.042, 0.058, 0.26), metalDark); barrel.position.set(0, 0.035, -0.22);
      this.muzzleFlash.position.set(0, 0.035, -0.38);
      this.weaponPivot.add(body, cyl, barrel);
    } else if (id === 'spectre') {
      const body = new THREE.Mesh(new THREE.BoxGeometry(0.074, 0.105, 0.42), metalDark); body.position.set(0, 0.01, -0.1);
      const sil = new THREE.Mesh(new THREE.CylinderGeometry(0.026, 0.026, 0.28, 10), metalMid); sil.rotation.x = Math.PI / 2; sil.position.set(0, 0.015, -0.42);
      const band = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.022, 0.18), gunAccent); band.position.set(0, 0.02, -0.1);
      const mag = new THREE.Mesh(new THREE.BoxGeometry(0.04, 0.22, 0.06), metalDark); mag.position.set(0, -0.12, -0.14);
      this.muzzleFlash.position.set(0, 0.015, -0.58);
      this.weaponPivot.add(body, sil, band, mag); addLeftArm();
    } else if (id === 'judge') {
      const body = new THREE.Mesh(new THREE.BoxGeometry(0.092, 0.12, 0.56), metalDark); body.position.set(0, 0.01, -0.18);
      const drum = new THREE.Mesh(new THREE.CylinderGeometry(0.085, 0.085, 0.14, 14), gunAccent); drum.rotation.z = Math.PI / 2; drum.position.set(0, -0.06, -0.15);
      const barrel = new THREE.Mesh(new THREE.CylinderGeometry(0.032, 0.035, 0.3, 10), metalMid); barrel.rotation.x = Math.PI / 2; barrel.position.set(0, 0.03, -0.56);
      this.muzzleFlash.position.set(0, 0.03, -0.74);
      this.weaponPivot.add(body, drum, barrel); addLeftArm();
    } else if (id === 'bulldog' || id === 'phantom' || id === 'vandal') {
      const len = id === 'phantom' ? 0.58 : 0.54;
      const body = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.11, len), metalDark); body.position.set(0, 0.01, -0.15);
      const shroud = new THREE.Mesh(new THREE.BoxGeometry(0.066, 0.075, 0.3), metalMid); shroud.position.set(0, 0.015, -0.48);
      const stripe = new THREE.Mesh(new THREE.BoxGeometry(0.086, 0.025, 0.3), gunAccent); stripe.position.set(0, 0.03, -0.14);
      const mag = new THREE.Mesh(new THREE.BoxGeometry(0.048, 0.22, 0.085), metalDark); mag.position.set(0, -0.13, id === 'bulldog' ? 0.04 : -0.16); mag.rotation.x = 0.22;
      const optic = new THREE.Mesh(new THREE.BoxGeometry(0.052, 0.048, 0.08), metalMid); optic.position.set(0, 0.088, -0.04);
      this.weaponPivot.add(body, shroud, stripe, mag, optic);
      if (id === 'phantom') {
        const sil = new THREE.Mesh(new THREE.CylinderGeometry(0.022, 0.022, 0.26, 10), metalDark); sil.rotation.x = Math.PI / 2; sil.position.set(0, 0.02, -0.72);
        this.weaponPivot.add(sil);
        this.muzzleFlash.position.set(0, 0.02, -0.88);
      } else {
        const barrel = new THREE.Mesh(new THREE.CylinderGeometry(0.016, 0.018, 0.24, 8), metalDark); barrel.rotation.x = Math.PI / 2; barrel.position.set(0, 0.02, -0.68);
        this.weaponPivot.add(barrel);
        this.muzzleFlash.position.set(0, 0.02, -0.84);
      }
      addLeftArm();
    } else if (id === 'marshal' || id === 'operator') {
      const body = new THREE.Mesh(new THREE.BoxGeometry(0.085, 0.11, 0.62), metalDark); body.position.set(0, 0, -0.18);
      const barrel = new THREE.Mesh(new THREE.CylinderGeometry(0.018, 0.022, id === 'operator' ? 0.72 : 0.56, 8), metalMid); barrel.rotation.x = Math.PI / 2; barrel.position.set(0, 0.02, -0.74);
      const scope = new THREE.Mesh(new THREE.CylinderGeometry(0.036, 0.04, 0.34, 12), metalDark); scope.rotation.x = Math.PI / 2; scope.position.set(0, 0.115, -0.14);
      const ring = new THREE.Mesh(new THREE.CylinderGeometry(0.043, 0.043, 0.035, 12), gunAccent); ring.rotation.x = Math.PI / 2; ring.position.set(0, 0.115, -0.26);
      this.muzzleFlash.position.set(0, 0.02, -1.12);
      this.weaponPivot.add(body, barrel, scope, ring); addLeftArm();
    } else if (id === 'odin') {
      const body = new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.14, 0.72), metalDark); body.position.set(0, 0.01, -0.2);
      const boxMag = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.18, 0.2), gunAccent); boxMag.position.set(0, -0.13, -0.18);
      const barrel = new THREE.Mesh(new THREE.CylinderGeometry(0.032, 0.034, 0.42, 10), metalMid); barrel.rotation.x = Math.PI / 2; barrel.position.set(0, 0.02, -0.7);
      this.muzzleFlash.position.set(0, 0.02, -0.94);
      this.weaponPivot.add(body, boxMag, barrel); addLeftArm();
    } else {
      const handle = new THREE.Mesh(new THREE.BoxGeometry(0.038, 0.05, 0.16), metalDark); handle.position.set(0, -0.02, 0.04);
      const guard = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.09, 0.03), metalMid); guard.position.set(0, -0.01, -0.04);
      const blade = new THREE.Mesh(new THREE.BoxGeometry(0.014, 0.068, 0.36), metalMid); blade.position.set(0, 0.01, -0.22);
      const edge = new THREE.Mesh(new THREE.BoxGeometry(0.018, 0.018, 0.37), this.accentMat); edge.position.set(0, -0.026, -0.225);
      this.weaponPivot.add(handle, guard, blade, edge);
    }
  }

  update(dt: number, speed: number, grounded: boolean, ads: boolean, reloading: boolean, isScoped: boolean, bladesLeft: number) {
    this.group.visible = !isScoped;
    if (isScoped) return;

    this.recoilZ *= Math.pow(0.002, dt);
    this.recoilPitch *= Math.pow(0.004, dt);
    this.swayX *= Math.pow(0.001, dt);
    this.swayY *= Math.pow(0.001, dt);

    if (this.equipAlpha < 1) this.equipAlpha = Math.min(1, this.equipAlpha + dt * 3.8);
    this.reloadAlpha += ((reloading ? 1 : 0) - this.reloadAlpha) * Math.min(1, dt * 10);
    if (this.flashTimer > 0) { this.flashTimer -= dt; this.muzzleFlash.visible = true; } else this.muzzleFlash.visible = false;
    if (this.slashTimer > 0) this.slashTimer = Math.max(0, this.slashTimer - dt * 4.5);

    if (this.currentWeapon === 'stormblade') {
      this.bladeGroup.children.forEach((b, idx) => {
        b.visible = idx < bladesLeft;
        b.position.y += Math.sin(performance.now() * 0.006 + idx) * 0.0008;
      });
    }

    if (grounded && speed > 0.3) this.bobTime += dt * Math.min(12, speed * 1.9);
    const bobMult = ads ? 0.22 : 1.0;
    const bobX = Math.cos(this.bobTime) * 0.013 * bobMult * Math.min(1, speed / 4);
    const bobY = Math.abs(Math.sin(this.bobTime)) * 0.015 * bobMult * Math.min(1, speed / 4);

    const targetX = ads ? 0.0 : 0.28;
    const targetY = ads ? -0.168 : -0.215;
    const targetZ = ads ? -0.33 : -0.45;
    const equipDrop = (1 - this.equipAlpha) * -0.26;
    const reloadDrop = this.reloadAlpha * -0.18;
    const slashX = Math.sin(this.slashTimer * Math.PI) * -0.28;
    const slashRotY = Math.sin(this.slashTimer * Math.PI) * 1.15;

    this.weaponPivot.position.set(targetX + bobX + this.swayX + slashX, targetY - bobY + this.swayY + equipDrop + reloadDrop, targetZ + this.recoilZ);
    this.weaponPivot.rotation.set(this.recoilPitch - (1 - this.equipAlpha) * 0.6 - this.reloadAlpha * 0.45, slashRotY, this.reloadAlpha * 0.55 + this.swayX * 0.8);
  }
}

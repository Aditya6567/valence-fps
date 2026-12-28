import * as THREE from 'three';
import { MAP_BOXES, SITE_ZONES } from '../../shared/map.js';
import type {
  HazardZoneSnapshot,
  IceWallSegment,
  ProjectileSnapshot,
  SmokeSnapshot,
  SpikeSnapshot,
  UltOrbSnapshot,
  Vec3,
} from '../../shared/protocol.js';
import { TextureLibrary } from './textures.js';

interface TimedMesh { mesh: THREE.Object3D; life: number; maxLife: number; vel?: THREE.Vector3; grow?: number; }

export class ArenaScene {
  readonly scene = new THREE.Scene();
  readonly textures = new TextureLibrary();
  private barrierMeshes: THREE.Mesh[] = [];
  private smokeMeshes = new Map<string, THREE.Group>();
  private hazardMeshes = new Map<string, THREE.Mesh>();
  private projMeshes = new Map<string, THREE.Mesh>();
  private wallMeshes = new Map<string, THREE.Mesh>();
  private orbMeshes = new Map<string, THREE.Group>();
  private decals: THREE.Mesh[] = [];
  private effects: TimedMesh[] = [];
  private spikeGroup = new THREE.Group();
  private spikeCore!: THREE.Mesh;
  private spikeRing!: THREE.Mesh;
  private spikeLight!: THREE.PointLight;

  constructor() {
    this.scene.fog = new THREE.FogExp2(0xd8e8f2, 0.0048);
    this.buildSkyAndLights();
    this.buildMap();
    this.buildSpike();
  }

  private buildSkyAndLights() {
    const sky = new THREE.Mesh(
      new THREE.SphereGeometry(220, 28, 16),
      new THREE.ShaderMaterial({
        side: THREE.BackSide, depthWrite: false,
        uniforms: { topColor: { value: new THREE.Color(0x3a82c9) }, midColor: { value: new THREE.Color(0x8bc4ea) }, horizonColor: { value: new THREE.Color(0xf4e3cf) } },
        vertexShader: `varying vec3 vW; void main(){ vec4 p=modelMatrix*vec4(position,1.0); vW=p.xyz; gl_Position=projectionMatrix*viewMatrix*p; }`,
        fragmentShader: `uniform vec3 topColor,midColor,horizonColor; varying vec3 vW; void main(){ float h=clamp(normalize(vW).y,0.0,1.0); vec3 c=mix(horizonColor,midColor,smoothstep(0.0,0.28,h)); c=mix(c,topColor,smoothstep(0.28,0.85,h)); gl_FragColor=vec4(c,1.0); }`,
      })
    );
    this.scene.add(sky);

    const sunDisc = new THREE.Mesh(new THREE.CircleGeometry(14, 24), new THREE.MeshBasicMaterial({ color: 0xfff5d6, fog: false }));
    sunDisc.position.set(85, 110, -90); sunDisc.lookAt(0, 0, 0); this.scene.add(sunDisc);

    this.scene.add(new THREE.HemisphereLight(0xbce0ff, 0xa89278, 0.94));
    const sun = new THREE.DirectionalLight(0xfff1d6, 1.55);
    sun.position.set(42, 68, -28); sun.castShadow = true;
    sun.shadow.mapSize.set(2048, 2048);
    sun.shadow.camera.near = 10; sun.shadow.camera.far = 180;
    const d = 56;
    sun.shadow.camera.left = -d; sun.shadow.camera.right = d; sun.shadow.camera.top = d; sun.shadow.camera.bottom = -d;
    sun.shadow.bias = -0.0005;
    this.scene.add(sun);

    const fill = new THREE.DirectionalLight(0x9ad5ff, 0.48); fill.position.set(-40, 28, 35); this.scene.add(fill);

    // Cinematic showcase lights around the Lobby / Agent Select pedestal at (0, 0.25, 16)
    const stageKey = new THREE.PointLight(0xfff4e0, 2.2, 14);
    stageKey.position.set(2.2, 3.2, 19.2);
    const stageRim = new THREE.PointLight(0x45e8ff, 2.0, 12);
    stageRim.position.set(-2.4, 2.4, 14.0);
    const stageWarm = new THREE.PointLight(0xff5a6a, 1.4, 10);
    stageWarm.position.set(2.4, 1.5, 14.2);
    this.scene.add(stageKey, stageRim, stageWarm);
  }

  private buildMap() {
    const floor = new THREE.Mesh(new THREE.PlaneGeometry(92, 96), this.textures.get('ground'));
    floor.rotation.x = -Math.PI / 2; floor.receiveShadow = true; this.scene.add(floor);

    const apron = new THREE.Mesh(new THREE.PlaneGeometry(360, 360), new THREE.MeshStandardMaterial({ color: 0xd5cbb8, roughness: 1 }));
    apron.rotation.x = -Math.PI / 2; apron.position.y = -0.25; this.scene.add(apron);

    for (const b of MAP_BOXES) {
      const mesh = new THREE.Mesh(new THREE.BoxGeometry(b.w, b.h, b.d), this.textures.get(b.mat));
      mesh.position.set(b.x, b.y + b.h * 0.5, b.z);
      if (!b.barrierTeam) { mesh.castShadow = b.h > 0.1; mesh.receiveShadow = true; }
      else { mesh.renderOrder = 2; this.barrierMeshes.push(mesh); }
      this.scene.add(mesh);
    }

    for (const s of SITE_ZONES) {
      const decal = new THREE.Mesh(new THREE.PlaneGeometry(s.halfW * 2 - 0.6, s.halfD * 2 - 0.6), this.textures.getSiteDecal(s.id));
      decal.rotation.x = -Math.PI / 2; decal.position.set(s.x, 0.05, s.z); this.scene.add(decal);
    }

    const trunkMat = new THREE.MeshStandardMaterial({ color: 0x5c422e, roughness: 0.9 });
    const leafMat = new THREE.MeshStandardMaterial({ color: 0x3f6e49, roughness: 0.85 });
    for (const [tx, ty, tz] of [[-48, 0, -24], [-50, 0, 8], [48, 0, -18], [49, 0, 14], [-20, 0, -52], [22, 0, -51], [-12, 0, 52], [18, 0, 50]]) {
      const t = new THREE.Mesh(new THREE.CylinderGeometry(0.45, 0.6, 5, 7), trunkMat); t.position.set(tx, ty + 2.5, tz);
      const c = new THREE.Mesh(new THREE.ConeGeometry(2.6, 13.5, 8), leafMat); c.position.set(tx, ty + 11.2, tz);
      this.scene.add(t, c);
    }
  }

  private buildSpike() {
    const base = new THREE.Mesh(new THREE.CylinderGeometry(0.26, 0.34, 0.42, 6), new THREE.MeshStandardMaterial({ color: 0x1e2530, roughness: 0.35, metalness: 0.72 }));
    base.position.y = 0.21; base.castShadow = true;
    this.spikeCore = new THREE.Mesh(new THREE.OctahedronGeometry(0.18, 0), new THREE.MeshStandardMaterial({ color: 0xf5c542, emissive: new THREE.Color(0xf59d1a), emissiveIntensity: 1.4 }));
    this.spikeCore.position.y = 0.56;
    this.spikeRing = new THREE.Mesh(new THREE.RingGeometry(0.65, 0.82, 28), new THREE.MeshBasicMaterial({ color: 0xff4655, side: THREE.DoubleSide, transparent: true, opacity: 0.8 }));
    this.spikeRing.rotation.x = -Math.PI / 2; this.spikeRing.position.y = 0.08;
    this.spikeLight = new THREE.PointLight(0xff6b42, 2.2, 10); this.spikeLight.position.y = 0.8;
    this.spikeGroup.add(base, this.spikeCore, this.spikeRing, this.spikeLight);
    this.spikeGroup.visible = false;
    this.scene.add(this.spikeGroup);
  }

  spawnTracer(origin: Vec3, end: Vec3, color = 0xfff3b0, life = 0.085, thick = 0.016) {
    const s = new THREE.Vector3(origin.x, origin.y - 0.04, origin.z);
    const f = new THREE.Vector3(end.x, end.y, end.z);
    const d = f.clone().sub(s);
    const len = d.length();
    if (len < 0.2) return;
    const geo = new THREE.CylinderGeometry(thick, thick, len, 5); geo.rotateX(Math.PI / 2);
    const mesh = new THREE.Mesh(geo, new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.9, blending: THREE.AdditiveBlending, depthWrite: false }));
    mesh.position.copy(s).addScaledVector(d, 0.5); mesh.lookAt(f);
    this.scene.add(mesh);
    this.effects.push({ mesh, life, maxLife: life });
  }

  spawnBulletDecal(point: Vec3, normal: Vec3) {
    const mesh = new THREE.Mesh(new THREE.PlaneGeometry(0.24, 0.24), this.textures.bulletHoleMat);
    mesh.position.set(point.x + normal.x * 0.02, point.y + normal.y * 0.02, point.z + normal.z * 0.02);
    mesh.lookAt(point.x + normal.x, point.y + normal.y, point.z + normal.z);
    this.scene.add(mesh);
    this.decals.push(mesh);
    if (this.decals.length > 65) {
      const old = this.decals.shift()!;
      this.scene.remove(old); old.geometry.dispose();
    }
  }

  spawnImpactSparks(point: Vec3, normal: Vec3, isBlood = false) {
    const count = isBlood ? 8 : 5;
    const color = isBlood ? 0xff4655 : 0xffe8a3;
    const geo = new THREE.BoxGeometry(0.065, 0.065, 0.065);
    for (let i = 0; i < count; i++) {
      const mesh = new THREE.Mesh(geo, new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 1 }));
      mesh.position.set(point.x, point.y, point.z);
      const vel = new THREE.Vector3(normal.x * 2.5 + (Math.random() - 0.5) * 4.5, Math.max(0.5, normal.y * 2.5 + Math.random() * 3.5), normal.z * 2.5 + (Math.random() - 0.5) * 4.5);
      this.scene.add(mesh);
      this.effects.push({ mesh, life: 0.28, maxLife: 0.28, vel });
    }
  }

  spawnDashRing(x: number, y: number, z: number, dirX: number, dirZ: number, color = 0x5ce1ff) {
    const ring = new THREE.Mesh(new THREE.TorusGeometry(0.65, 0.065, 8, 24), new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.9 }));
    ring.position.set(x, y, z); ring.lookAt(x + dirX, y, z + dirZ); this.scene.add(ring);
    this.effects.push({ mesh: ring, life: 0.35, maxLife: 0.35, grow: 2.2 });
  }

  spawnFlashPop(x: number, y: number, z: number, color = 0xfff3a3) {
    const pop = new THREE.Mesh(new THREE.SphereGeometry(0.45, 16, 12), new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.95 }));
    pop.position.set(x, y, z); this.scene.add(pop);
    this.effects.push({ mesh: pop, life: 0.28, maxLife: 0.28, grow: 7.5 });
  }

  updateBarriers(buyPhase: boolean, now: number) {
    for (const m of this.barrierMeshes) m.visible = buyPhase;
    if (buyPhase && this.textures.barrierMat.map) {
      this.textures.barrierMat.map.offset.y = (now * 0.00035) % 1;
      this.textures.barrierMat.opacity = 0.62 + Math.sin(now * 0.005) * 0.1;
    }
  }

  updateSmokes(smokes: SmokeSnapshot[], now: number, dt: number) {
    const ids = new Set(smokes.map((s) => s.id));
    for (const [id, g] of this.smokeMeshes.entries()) if (!ids.has(id)) { this.scene.remove(g); this.smokeMeshes.delete(id); }
    for (const s of smokes) {
      let g = this.smokeMeshes.get(s.id);
      if (!g) {
        g = new THREE.Group();
        const outer = new THREE.Mesh(new THREE.SphereGeometry(s.radius, 24, 18), new THREE.MeshStandardMaterial({ color: s.color, roughness: 0.95, transparent: true, opacity: 0.93, side: THREE.DoubleSide }));
        outer.position.y = s.radius * 0.48;
        const rim = new THREE.Mesh(new THREE.TorusGeometry(s.radius * 0.92, 0.1, 8, 36), new THREE.MeshBasicMaterial({ color: s.team === 'attack' ? 0xff4655 : 0x2de2e6, transparent: true, opacity: 0.85 }));
        rim.rotation.x = Math.PI / 2; rim.position.y = 0.14;
        g.add(outer, rim); g.position.set(s.x, s.y, s.z); g.scale.setScalar(0.1);
        this.scene.add(g); this.smokeMeshes.set(s.id, g);
      }
      const age = (now - s.createdAt) / 1000;
      const rem = (s.expiresAt - now) / 1000;
      const sc = Math.min(1, age * 4) * (rem < 1 ? Math.max(0.05, rem) : 1);
      g.scale.lerp(new THREE.Vector3(sc, sc, sc), Math.min(1, dt * 12));
      g.rotation.y += dt * 0.45;
    }
  }

  updateHazards(hazards: HazardZoneSnapshot[], now: number) {
    const ids = new Set(hazards.map((h) => h.id));
    for (const [id, m] of this.hazardMeshes.entries()) if (!ids.has(id)) { this.scene.remove(m); this.hazardMeshes.delete(id); }
    for (const h of hazards) {
      let m = this.hazardMeshes.get(h.id);
      if (!m) {
        if (h.kind === 'recon_pulse') {
          m = new THREE.Mesh(new THREE.RingGeometry(0.8, 1.0, 32), new THREE.MeshBasicMaterial({ color: 0xffa63a, side: THREE.DoubleSide, transparent: true, opacity: 0.85 }));
        } else {
          const color = h.kind === 'molly' ? 0xff5a22 : 0x6ce8ff;
          m = new THREE.Mesh(new THREE.CircleGeometry(h.radius, 28), new THREE.MeshBasicMaterial({ color, side: THREE.DoubleSide, transparent: true, opacity: h.kind === 'molly' ? 0.58 : 0.48 }));
        }
        m.rotation.x = -Math.PI / 2; m.position.set(h.x, h.y + 0.08, h.z);
        this.scene.add(m); this.hazardMeshes.set(h.id, m);
      }
      if (h.kind === 'recon_pulse') {
        const p = Math.min(1, (now - h.createdAt) / 900);
        m.scale.setScalar(1 + p * h.radius);
        (m.material as THREE.MeshBasicMaterial).opacity = (1 - p) * 0.85;
      } else if (h.kind === 'molly') {
        (m.material as THREE.MeshBasicMaterial).opacity = 0.48 + Math.sin(now * 0.018) * 0.14;
      }
    }
  }

  updateProjectiles(projs: ProjectileSnapshot[], dt: number) {
    const ids = new Set(projs.map((p) => p.id));
    for (const [id, m] of this.projMeshes.entries()) if (!ids.has(id)) { this.scene.remove(m); this.projMeshes.delete(id); }
    for (const p of projs) {
      let m = this.projMeshes.get(p.id);
      if (!m) {
        const col = p.kind === 'flash' ? 0xffe46b : p.kind === 'molly' ? 0xff5a22 : p.kind === 'slow' ? 0x73f3ff : p.kind === 'paranoia' ? 0x7a42ff : 0xffaa3b;
        const size = p.kind === 'paranoia' ? 1.2 : 0.24;
        m = new THREE.Mesh(new THREE.OctahedronGeometry(size, p.kind === 'paranoia' ? 1 : 0), new THREE.MeshBasicMaterial({ color: col, transparent: p.kind === 'paranoia', opacity: p.kind === 'paranoia' ? 0.6 : 1 }));
        this.scene.add(m); this.projMeshes.set(p.id, m);
      }
      m.position.set(p.x, p.y, p.z); m.rotation.x += dt * 10; m.rotation.y += dt * 12;
    }
  }

  updateWalls(walls: IceWallSegment[]) {
    const ids = new Set(walls.map((w) => w.id));
    for (const [id, m] of this.wallMeshes.entries()) if (!ids.has(id)) { this.scene.remove(m); this.wallMeshes.delete(id); }
    for (const w of walls) {
      let m = this.wallMeshes.get(w.id);
      if (!m) {
        m = new THREE.Mesh(new THREE.BoxGeometry(w.w, w.h, w.d), new THREE.MeshStandardMaterial({ color: 0x62f5c8, roughness: 0.18, metalness: 0.25, transparent: true, opacity: 0.86, emissive: new THREE.Color(0x168065), emissiveIntensity: 0.35 }));
        m.position.set(w.x, w.y + w.h * 0.5, w.z); m.castShadow = true; m.receiveShadow = true;
        this.scene.add(m); this.wallMeshes.set(w.id, m);
      }
      (m.material as THREE.MeshStandardMaterial).opacity = 0.42 + (w.hp / w.maxHp) * 0.48;
    }
  }

  updateUltOrbs(orbs: UltOrbSnapshot[], now: number, dt: number) {
    for (const o of orbs) {
      let g = this.orbMeshes.get(o.id);
      if (!g) {
        g = new THREE.Group();
        const core = new THREE.Mesh(new THREE.SphereGeometry(0.32, 16, 12), new THREE.MeshBasicMaterial({ color: 0x181226 }));
        const ring = new THREE.Mesh(new THREE.TorusGeometry(0.46, 0.045, 8, 24), new THREE.MeshBasicMaterial({ color: 0xe8e2ff }));
        g.add(core, ring); g.position.set(o.x, o.y, o.z);
        this.scene.add(g); this.orbMeshes.set(o.id, g);
      }
      g.visible = o.active;
      if (o.active) {
        g.position.y = o.y + Math.sin(now * 0.0035) * 0.16;
        g.children[1].rotation.x += dt * 2.2;
        g.children[1].rotation.y += dt * 3.1;
      }
    }
  }

  updateSpike(spike: SpikeSnapshot, now: number, dt: number) {
    const show = spike.state === 'dropped' || spike.state === 'planted';
    this.spikeGroup.visible = show;
    if (!show) return;
    this.spikeGroup.position.set(spike.x, spike.y, spike.z);
    this.spikeCore.rotation.y += dt * (spike.state === 'planted' ? 4.5 : 1.5);
    this.spikeCore.position.y = 0.56 + Math.sin(now * 0.006) * 0.06;
    if (spike.state === 'planted') {
      const rem = Math.max(0, (spike.detonateAt - now) / 1000);
      const urg = rem < 5 ? 16 : rem < 12 ? 9 : rem < 20 ? 4.5 : 2.2;
      const pulse = (Math.sin(now * 0.001 * urg * Math.PI) + 1) * 0.5;
      this.spikeLight.color.setHex(rem < 10 ? 0xff2a3b : 0xffaa2a);
      this.spikeLight.intensity = 1.6 + pulse * 3.8;
      const s = 0.8 + ((now * 0.001 * (urg * 0.35)) % 1) * 2.8;
      this.spikeRing.scale.setScalar(s);
      (this.spikeRing.material as THREE.MeshBasicMaterial).opacity = Math.max(0, 1 - (s - 0.8) / 2.8) * 0.7;
    } else {
      this.spikeLight.color.setHex(0xf5c542); this.spikeLight.intensity = 1.4;
      this.spikeRing.scale.setScalar(1.0);
      (this.spikeRing.material as THREE.MeshBasicMaterial).opacity = 0.45;
    }
  }

  updateEffects(dt: number) {
    for (let i = this.effects.length - 1; i >= 0; i--) {
      const e = this.effects[i];
      e.life -= dt;
      if (e.life <= 0) {
        this.scene.remove(e.mesh);
        this.effects.splice(i, 1);
      } else {
        const p = 1 - e.life / e.maxLife;
        if (e.vel) { e.vel.y -= 14 * dt; e.mesh.position.addScaledVector(e.vel, dt); }
        if (e.grow) e.mesh.scale.setScalar(1 + p * e.grow);
        const mat = (e.mesh as THREE.Mesh).material as THREE.MeshBasicMaterial;
        if (mat && typeof mat.opacity === 'number') mat.opacity = (1 - p) * 0.9;
      }
    }
  }
}

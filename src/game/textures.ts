import * as THREE from 'three';
import type { MaterialKind } from '../../shared/map.js';

function makeCanvas(w = 256, h = 256): [HTMLCanvasElement, CanvasRenderingContext2D] {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  return [c, c.getContext('2d')!];
}

function addNoise(ctx: CanvasRenderingContext2D, w: number, h: number, amount = 12, seed = 1) {
  let s = seed;
  const rand = () => { s = (s * 16807) % 2147483647; return (s - 1) / 2147483646; };
  for (let i = 0; i < w * h * 0.25; i++) {
    const x = Math.floor(rand() * w);
    const y = Math.floor(rand() * h);
    const v = Math.floor((rand() - 0.5) * amount);
    ctx.fillStyle = v > 0 ? `rgba(255,255,255,${v / 255})` : `rgba(0,0,0,${-v / 255})`;
    ctx.fillRect(x, y, 2, 2);
  }
}

function toTex(c: HTMLCanvasElement, rx = 1, ry = 1): THREE.CanvasTexture {
  const t = new THREE.CanvasTexture(c);
  t.wrapS = THREE.RepeatWrapping;
  t.wrapT = THREE.RepeatWrapping;
  t.repeat.set(rx, ry);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4;
  return t;
}

export class TextureLibrary {
  private mats = new Map<MaterialKind, THREE.Material>();
  private siteDecals = new Map<'A' | 'B', THREE.MeshBasicMaterial>();
  barrierMat: THREE.MeshBasicMaterial;
  bulletHoleMat: THREE.MeshBasicMaterial;

  constructor() {
    this.mats.set('sandstone', this.sandstone());
    this.mats.set('plaster', this.plaster());
    this.mats.set('concrete', this.concrete());
    this.mats.set('darkstone', this.darkStone());
    this.mats.set('woodcrate', this.woodCrate());
    this.mats.set('radianite', this.radianite());
    this.mats.set('metal', new THREE.MeshStandardMaterial({ color: 0x3b4754, roughness: 0.35, metalness: 0.72 }));
    this.mats.set('accent_teal', new THREE.MeshStandardMaterial({ color: 0x1eb9bd, roughness: 0.5, metalness: 0.18 }));
    this.mats.set('accent_coral', new THREE.MeshStandardMaterial({ color: 0xe64856, roughness: 0.5, metalness: 0.18 }));
    this.mats.set('glass', new THREE.MeshStandardMaterial({ color: 0x6cb8db, roughness: 0.12, metalness: 0.65, transparent: true, opacity: 0.55 }));
    this.mats.set('roof', this.roof());
    this.mats.set('ground', this.ground());
    this.barrierMat = this.barrier();
    this.mats.set('barrier', this.barrierMat);
    this.bulletHoleMat = this.bulletHole();

    this.siteDecals.set('A', this.siteDecal('A', '#ff4655'));
    this.siteDecals.set('B', this.siteDecal('B', '#2de2e6'));
  }

  get(kind: MaterialKind): THREE.Material {
    return this.mats.get(kind) ?? this.mats.get('plaster')!;
  }
  getSiteDecal(site: 'A' | 'B'): THREE.MeshBasicMaterial {
    return this.siteDecals.get(site)!;
  }

  private sandstone(): THREE.MeshStandardMaterial {
    const [c, ctx] = makeCanvas(256, 256);
    ctx.fillStyle = '#d7be9b'; ctx.fillRect(0, 0, 256, 256);
    ctx.strokeStyle = 'rgba(110,82,52,0.28)'; ctx.lineWidth = 3;
    for (let r = 0; r < 4; r++) {
      const y = r * 64;
      ctx.fillStyle = r % 2 === 0 ? 'rgba(255,245,225,0.12)' : 'rgba(155,118,78,0.1)';
      ctx.fillRect(0, y, 256, 64);
      ctx.beginPath(); ctx.moveTo(0, y); ctx.lineTo(256, y); ctx.stroke();
      for (let x = r % 2 === 0 ? 0 : 64; x < 256; x += 128) {
        ctx.beginPath(); ctx.moveTo(x, y); ctx.lineTo(x, y + 64); ctx.stroke();
      }
    }
    addNoise(ctx, 256, 256, 14, 17);
    return new THREE.MeshStandardMaterial({ map: toTex(c), roughness: 0.88, metalness: 0.02 });
  }

  private plaster(): THREE.MeshStandardMaterial {
    const [c, ctx] = makeCanvas(256, 256);
    const g = ctx.createLinearGradient(0, 0, 0, 256);
    g.addColorStop(0, '#f3eee3'); g.addColorStop(1, '#dfd6c7');
    ctx.fillStyle = g; ctx.fillRect(0, 0, 256, 256);
    ctx.strokeStyle = 'rgba(130,120,108,0.2)'; ctx.lineWidth = 2; ctx.strokeRect(4, 4, 248, 248);
    ctx.fillStyle = 'rgba(110,104,96,0.12)'; ctx.fillRect(0, 224, 256, 32);
    addNoise(ctx, 256, 256, 10, 42);
    return new THREE.MeshStandardMaterial({ map: toTex(c), roughness: 0.86, metalness: 0.03 });
  }

  private concrete(): THREE.MeshStandardMaterial {
    const [c, ctx] = makeCanvas(256, 256);
    ctx.fillStyle = '#9aa3ad'; ctx.fillRect(0, 0, 256, 256);
    ctx.strokeStyle = 'rgba(55,64,75,0.35)'; ctx.lineWidth = 3;
    for (let x = 0; x <= 256; x += 128) { ctx.beginPath(); ctx.moveTo(x, 0); ctx.lineTo(x, 256); ctx.stroke(); }
    for (let y = 0; y <= 256; y += 128) { ctx.beginPath(); ctx.moveTo(0, y); ctx.lineTo(256, y); ctx.stroke(); }
    addNoise(ctx, 256, 256, 14, 99);
    return new THREE.MeshStandardMaterial({ map: toTex(c), roughness: 0.78, metalness: 0.1 });
  }

  private darkStone(): THREE.MeshStandardMaterial {
    const [c, ctx] = makeCanvas(128, 128);
    ctx.fillStyle = '#48505a'; ctx.fillRect(0, 0, 128, 128);
    ctx.strokeStyle = 'rgba(255,255,255,0.08)'; ctx.lineWidth = 2; ctx.strokeRect(4, 4, 120, 120);
    addNoise(ctx, 128, 128, 16, 123);
    return new THREE.MeshStandardMaterial({ map: toTex(c), roughness: 0.72, metalness: 0.14 });
  }

  private woodCrate(): THREE.MeshStandardMaterial {
    const [c, ctx] = makeCanvas(256, 256);
    ctx.fillStyle = '#a87d52'; ctx.fillRect(0, 0, 256, 256);
    ctx.strokeStyle = 'rgba(65,42,22,0.45)'; ctx.lineWidth = 4;
    for (let y = 0; y < 256; y += 36) { ctx.beginPath(); ctx.moveTo(0, y); ctx.lineTo(256, y); ctx.stroke(); }
    ctx.strokeStyle = '#6b4726'; ctx.lineWidth = 22; ctx.strokeRect(11, 11, 234, 234);
    ctx.lineWidth = 14; ctx.beginPath(); ctx.moveTo(22, 234); ctx.lineTo(234, 22); ctx.stroke();
    addNoise(ctx, 256, 256, 12, 77);
    return new THREE.MeshStandardMaterial({ map: toTex(c), roughness: 0.85 });
  }

  private radianite(): THREE.MeshStandardMaterial {
    const [c, ctx] = makeCanvas(256, 256);
    const g = ctx.createLinearGradient(0, 0, 256, 256);
    g.addColorStop(0, '#0f5c5c'); g.addColorStop(0.5, '#198d84'); g.addColorStop(1, '#0c4749');
    ctx.fillStyle = g; ctx.fillRect(0, 0, 256, 256);
    ctx.fillStyle = '#33e6c6'; ctx.fillRect(46, 56, 164, 144);
    ctx.strokeStyle = '#24303a'; ctx.lineWidth = 26; ctx.strokeRect(13, 13, 230, 230);
    ctx.fillStyle = '#f5c542'; ctx.fillRect(0, 212, 256, 18);
    ctx.fillStyle = '#1d2630';
    for (let x = -20; x < 280; x += 32) {
      ctx.beginPath(); ctx.moveTo(x, 212); ctx.lineTo(x + 14, 212); ctx.lineTo(x + 4, 230); ctx.lineTo(x - 10, 230); ctx.closePath(); ctx.fill();
    }
    return new THREE.MeshStandardMaterial({ map: toTex(c), roughness: 0.32, metalness: 0.45, emissive: new THREE.Color(0x0b4c47), emissiveIntensity: 0.35 });
  }

  private roof(): THREE.MeshStandardMaterial {
    const [c, ctx] = makeCanvas(256, 128);
    ctx.fillStyle = '#b95941'; ctx.fillRect(0, 0, 256, 128);
    ctx.strokeStyle = 'rgba(72,26,16,0.45)'; ctx.lineWidth = 3;
    for (let x = 0; x < 256; x += 32) { ctx.beginPath(); ctx.moveTo(x, 0); ctx.lineTo(x, 128); ctx.stroke(); }
    addNoise(ctx, 256, 128, 12, 31);
    return new THREE.MeshStandardMaterial({ map: toTex(c, 2, 1), roughness: 0.85 });
  }

  private ground(): THREE.MeshStandardMaterial {
    const [c, ctx] = makeCanvas(256, 256);
    ctx.fillStyle = '#c8bfad'; ctx.fillRect(0, 0, 256, 256);
    for (let gx = 0; gx < 256; gx += 64) {
      for (let gy = 0; gy < 256; gy += 64) {
        ctx.fillStyle = (gx / 64 + gy / 64) % 2 === 0 ? 'rgba(255,250,240,0.12)' : 'rgba(90,82,70,0.08)';
        ctx.fillRect(gx, gy, 64, 64);
        ctx.strokeStyle = 'rgba(105,95,80,0.28)'; ctx.lineWidth = 2; ctx.strokeRect(gx, gy, 64, 64);
      }
    }
    addNoise(ctx, 256, 256, 12, 64);
    return new THREE.MeshStandardMaterial({ map: toTex(c, 22, 22), roughness: 0.92 });
  }

  private barrier(): THREE.MeshBasicMaterial {
    const [c, ctx] = makeCanvas(256, 256);
    ctx.fillStyle = 'rgba(45,226,230,0.2)'; ctx.fillRect(0, 0, 256, 256);
    ctx.strokeStyle = 'rgba(120,250,255,0.65)'; ctx.lineWidth = 5;
    for (let y = -256; y < 512; y += 36) { ctx.beginPath(); ctx.moveTo(0, y); ctx.lineTo(256, y + 80); ctx.stroke(); }
    ctx.strokeStyle = 'rgba(255,255,255,0.9)'; ctx.lineWidth = 8; ctx.strokeRect(0, 0, 256, 256);
    return new THREE.MeshBasicMaterial({ map: toTex(c, 4, 1), transparent: true, opacity: 0.7, side: THREE.DoubleSide, depthWrite: false });
  }

  private bulletHole(): THREE.MeshBasicMaterial {
    const [c, ctx] = makeCanvas(64, 64);
    const g = ctx.createRadialGradient(32, 32, 2, 32, 32, 26);
    g.addColorStop(0, 'rgba(12,12,14,0.95)');
    g.addColorStop(0.35, 'rgba(24,22,20,0.75)');
    g.addColorStop(1, 'rgba(24,22,20,0)');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, 64, 64);
    return new THREE.MeshBasicMaterial({ map: new THREE.CanvasTexture(c), transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -1 });
  }

  private siteDecal(letter: 'A' | 'B', color: string): THREE.MeshBasicMaterial {
    const [c, ctx] = makeCanvas(256, 256);
    ctx.strokeStyle = color; ctx.lineWidth = 10; ctx.strokeRect(14, 14, 228, 228);
    ctx.setLineDash([18, 12]); ctx.lineWidth = 4; ctx.strokeRect(30, 30, 196, 196); ctx.setLineDash([]);
    ctx.fillStyle = color; ctx.globalAlpha = 0.85; ctx.font = 'bold 140px sans-serif'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    ctx.fillText(letter, 128, 134);
    const tex = new THREE.CanvasTexture(c); tex.colorSpace = THREE.SRGBColorSpace;
    return new THREE.MeshBasicMaterial({ map: tex, transparent: true, depthWrite: false, opacity: 0.78 });
  }
}

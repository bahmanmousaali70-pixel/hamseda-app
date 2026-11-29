import * as THREE from 'three';
import type {PetBehavior, PetHitZone, PetMode} from '../../services/petStateService';

export type FaceMood =
  | 'normal'
  | 'happy'
  | 'love'
  | 'surprised'
  | 'thinking'
  | 'sleeping'
  | 'eating'
  | 'drinking';

interface FaceRenderKey {
  mood: FaceMood;
  blinkStep: number;
  mouthStep: number;
  lookXStep: number;
  lookYStep: number;
  speakingStep: number;
  dimmed: boolean;
}

/**
 * Procedural OLED visor texture renderer for Refigho Pet.
 * Redraws onto canvas only when quantized visual state changes to keep CPU/GPU usage low.
 */
class FaceDisplayRenderer {
  readonly canvas: HTMLCanvasElement;
  readonly texture: THREE.CanvasTexture;
  private readonly ctx: CanvasRenderingContext2D;
  private lastKey: FaceRenderKey | null = null;

  constructor() {
    this.canvas = document.createElement('canvas');
    this.canvas.width = 512;
    this.canvas.height = 320;
    const context = this.canvas.getContext('2d');
    if (!context) {
      throw new Error('Unable to initialize 2D context for Refigho face display');
    }
    this.ctx = context;
    this.texture = new THREE.CanvasTexture(this.canvas);
    this.texture.colorSpace = THREE.SRGBColorSpace;
    this.texture.minFilter = THREE.LinearFilter;
    this.texture.magFilter = THREE.LinearFilter;
    this.render('normal', 0, 0, 0, 0, 0, false);
  }

  render(
    mood: FaceMood,
    blinkAmount: number,
    mouthOpen: number,
    lookX: number,
    lookY: number,
    speakingPulse: number,
    dimmed: boolean
  ): void {
    const key: FaceRenderKey = {
      mood,
      blinkStep: Math.round(blinkAmount * 14),
      mouthStep: Math.round(mouthOpen * 12),
      lookXStep: Math.round(lookX * 14),
      lookYStep: Math.round(lookY * 14),
      speakingStep: Math.round(speakingPulse * 10),
      dimmed,
    };

    if (
      this.lastKey &&
      this.lastKey.mood === key.mood &&
      this.lastKey.blinkStep === key.blinkStep &&
      this.lastKey.mouthStep === key.mouthStep &&
      this.lastKey.lookXStep === key.lookXStep &&
      this.lastKey.lookYStep === key.lookYStep &&
      this.lastKey.speakingStep === key.speakingStep &&
      this.lastKey.dimmed === key.dimmed
    ) {
      return;
    }
    this.lastKey = key;

    const {ctx, canvas} = this;
    const w = canvas.width;
    const h = canvas.height;

    ctx.clearRect(0, 0, w, h);

    const bg = ctx.createRadialGradient(w * 0.5, h * 0.42, 18, w * 0.5, h * 0.5, w * 0.76);
    bg.addColorStop(0, dimmed ? '#101b38' : '#142653');
    bg.addColorStop(0.62, '#081735');
    bg.addColorStop(1, '#030a1d');
    ctx.fillStyle = bg;
    ctx.fillRect(0, 0, w, h);

    ctx.strokeStyle = dimmed ? 'rgba(56, 189, 248, 0.08)' : 'rgba(56, 189, 248, 0.22)';
    ctx.lineWidth = 4;
    this.roundRect(ctx, 10, 10, w - 20, h - 20, 44);
    ctx.stroke();

    const eyeGlow = dimmed ? 'rgba(210,230,255,0.18)' : 'rgba(255,255,255,0.22)';
    const eyeCore = dimmed ? '#dbeafe' : '#ffffff';
    const offsetX = lookX * 18;
    const offsetY = -lookY * 12;

    const leftEyeX = w * 0.34 + offsetX;
    const rightEyeX = w * 0.66 + offsetX;
    const eyeY = h * 0.43 + offsetY;

    if (mood === 'happy' || mood === 'love' || mood === 'eating' || mood === 'drinking') {
      ctx.save();
      ctx.fillStyle = 'rgba(251, 113, 133, 0.28)';
      ctx.beginPath();
      ctx.ellipse(leftEyeX - 38, eyeY + 58, 28, 13, 0, 0, Math.PI * 2);
      ctx.ellipse(rightEyeX + 38, eyeY + 58, 28, 13, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }

    if (mood === 'sleeping') {
      this.drawSleepingEye(ctx, leftEyeX, eyeY + 8, eyeGlow);
      this.drawSleepingEye(ctx, rightEyeX, eyeY + 8, eyeGlow);
      ctx.fillStyle = 'rgba(103, 232, 249, 0.62)';
      ctx.font = '700 28px system-ui, sans-serif';
      ctx.fillText('z', w * 0.81, h * 0.24);
      ctx.font = '700 20px system-ui, sans-serif';
      ctx.fillText('z', w * 0.86, h * 0.16);
    } else if (mood === 'happy' || mood === 'love' || mood === 'eating' || mood === 'drinking') {
      if (blinkAmount > 0.65) {
        this.drawBlinkLine(ctx, leftEyeX, eyeY, eyeGlow);
        this.drawBlinkLine(ctx, rightEyeX, eyeY, eyeGlow);
      } else {
        this.drawHappyArcEye(ctx, leftEyeX, eyeY + 4, eyeCore, eyeGlow);
        this.drawHappyArcEye(ctx, rightEyeX, eyeY + 4, eyeCore, eyeGlow);
      }
      if (mood === 'love' || mood === 'eating') {
        this.drawTinyHeart(ctx, w * 0.84, h * 0.22, 13, '#fb7185');
      }
    } else if (mood === 'surprised') {
      this.drawOpenEye(ctx, leftEyeX, eyeY, 34, 42, blinkAmount, eyeGlow, eyeCore, 1.15);
      this.drawOpenEye(ctx, rightEyeX, eyeY, 34, 42, blinkAmount, eyeGlow, eyeCore, 1.15);
      ctx.fillStyle = '#fbbf24';
      ctx.font = '800 34px system-ui, sans-serif';
      ctx.fillText('!', w * 0.84, h * 0.25);
    } else if (mood === 'thinking') {
      this.drawOpenEye(ctx, leftEyeX, eyeY + 4, 28, 30, blinkAmount, eyeGlow, eyeCore, 0.92);
      this.drawOpenEye(ctx, rightEyeX, eyeY - 4, 31, 37, blinkAmount, eyeGlow, eyeCore, 1.0);
      ctx.strokeStyle = eyeCore;
      ctx.lineWidth = 6;
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.moveTo(rightEyeX - 24, eyeY - 48);
      ctx.quadraticCurveTo(rightEyeX, eyeY - 58, rightEyeX + 24, eyeY - 45);
      ctx.stroke();
      ctx.fillStyle = '#38bdf8';
      ctx.font = '800 34px system-ui, sans-serif';
      ctx.fillText('؟', w * 0.84, h * 0.25);
    } else {
      // Refigho's signature face: two soft white smiling arcs, matching the approved mascot icon.
      if (blinkAmount > 0.78) {
        this.drawBlinkLine(ctx, leftEyeX, eyeY, eyeCore);
        this.drawBlinkLine(ctx, rightEyeX, eyeY, eyeCore);
      } else {
        this.drawHappyArcEye(ctx, leftEyeX, eyeY + 4, eyeCore, eyeGlow);
        this.drawHappyArcEye(ctx, rightEyeX, eyeY + 4, eyeCore, eyeGlow);
      }
    }

    const mouthX = w * 0.5 + offsetX * 0.45;
    const mouthY = h * 0.72 + offsetY * 0.35;
    this.drawMouth(ctx, mouthX, mouthY, mood, mouthOpen, speakingPulse, eyeCore);

    this.texture.needsUpdate = true;
  }

  private drawOpenEye(
    ctx: CanvasRenderingContext2D,
    x: number,
    y: number,
    rx: number,
    ry: number,
    blinkAmount: number,
    glow: string,
    core: string,
    pupilScale: number
  ): void {
    const openFactor = Math.max(0.06, 1 - blinkAmount);
    const currentRy = ry * openFactor;

    if (openFactor <= 0.14) {
      this.drawBlinkLine(ctx, x, y, core);
      return;
    }

    ctx.save();
    ctx.shadowColor = glow;
    ctx.shadowBlur = 22;
    ctx.fillStyle = core;
    ctx.beginPath();
    ctx.ellipse(x, y, rx, currentRy, 0, 0, Math.PI * 2);
    ctx.fill();

    ctx.shadowBlur = 0;
    ctx.fillStyle = '#ffffff';
    ctx.beginPath();
    ctx.ellipse(
      x - rx * 0.28,
      y - currentRy * 0.32,
      7 * pupilScale,
      9 * openFactor * pupilScale,
      -0.25,
      0,
      Math.PI * 2
    );
    ctx.fill();

    ctx.fillStyle = 'rgba(255,255,255,0.75)';
    ctx.beginPath();
    ctx.arc(x + rx * 0.24, y + currentRy * 0.22, 3.6 * openFactor, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }

  private drawHappyArcEye(
    ctx: CanvasRenderingContext2D,
    x: number,
    y: number,
    core: string,
    glow: string
  ): void {
    ctx.save();
    ctx.shadowColor = glow;
    ctx.shadowBlur = 16;
    ctx.strokeStyle = core;
    ctx.lineWidth = 10;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.arc(x, y + 10, 27, Math.PI * 1.12, Math.PI * 1.88, false);
    ctx.stroke();
    ctx.restore();
  }

  private drawSleepingEye(
    ctx: CanvasRenderingContext2D,
    x: number,
    y: number,
    color: string
  ): void {
    ctx.save();
    ctx.strokeStyle = color;
    ctx.lineWidth = 8;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.arc(x, y - 6, 25, Math.PI * 0.14, Math.PI * 0.86, false);
    ctx.stroke();
    ctx.restore();
  }

  private drawBlinkLine(
    ctx: CanvasRenderingContext2D,
    x: number,
    y: number,
    color: string
  ): void {
    ctx.save();
    ctx.strokeStyle = color;
    ctx.lineWidth = 8;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(x - 26, y);
    ctx.quadraticCurveTo(x, y + 6, x + 26, y);
    ctx.stroke();
    ctx.restore();
  }

  private drawMouth(
    ctx: CanvasRenderingContext2D,
    x: number,
    y: number,
    mood: FaceMood,
    mouthOpen: number,
    speakingPulse: number,
    color: string
  ): void {
    ctx.save();
    const smileColor = mood === 'normal' || mood === 'happy' || mood === 'love'
      || mood === 'eating' || mood === 'drinking' ? '#ff875d' : color;
    ctx.strokeStyle = smileColor;
    ctx.fillStyle = smileColor;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.shadowColor = color;
    ctx.shadowBlur = 10;

    if (mood === 'surprised') {
      ctx.lineWidth = 6;
      ctx.beginPath();
      ctx.ellipse(x, y + 2, 13, 17, 0, 0, Math.PI * 2);
      ctx.stroke();
      ctx.restore();
      return;
    }

    if (mood === 'sleeping') {
      ctx.lineWidth = 5;
      ctx.beginPath();
      ctx.arc(x, y - 2, 11, Math.PI * 0.15, Math.PI * 0.85, false);
      ctx.stroke();
      ctx.restore();
      return;
    }

    if (mood === 'thinking') {
      ctx.lineWidth = 6;
      ctx.beginPath();
      ctx.moveTo(x - 16, y + 4);
      ctx.quadraticCurveTo(x + 2, y - 4, x + 20, y + 2);
      ctx.stroke();
      ctx.restore();
      return;
    }

    const combinedOpen = Math.min(1, Math.max(mouthOpen, speakingPulse * 0.85));
    if (combinedOpen > 0.16) {
      const openH = 12 + combinedOpen * 19;
      ctx.beginPath();
      ctx.moveTo(x - 32, y - 4);
      ctx.quadraticCurveTo(x, y + 2, x + 32, y - 4);
      ctx.quadraticCurveTo(x, y + openH * 1.45, x - 32, y - 4);
      ctx.closePath();
      ctx.fill();
      ctx.restore();
      return;
    }

    if (mood === 'normal' || mood === 'happy' || mood === 'love'
      || mood === 'eating' || mood === 'drinking') {
      // Small warm orange open smile, as in the Refigho reference artwork.
      ctx.beginPath();
      ctx.moveTo(x - 29, y - 5);
      ctx.quadraticCurveTo(x, y + 5, x + 29, y - 5);
      ctx.quadraticCurveTo(x + 27, y + 24, x, y + 27);
      ctx.quadraticCurveTo(x - 27, y + 24, x - 29, y - 5);
      ctx.closePath();
      ctx.fill();
    } else {
      ctx.lineWidth = 7;
      ctx.beginPath();
      ctx.moveTo(x - 28, y - 3);
      ctx.quadraticCurveTo(x, y + 14, x + 28, y - 3);
      ctx.stroke();
    }
    ctx.restore();
  }

  private drawTinyHeart(
    ctx: CanvasRenderingContext2D,
    x: number,
    y: number,
    size: number,
    color: string
  ): void {
    ctx.save();
    ctx.fillStyle = color;
    ctx.translate(x, y);
    ctx.beginPath();
    ctx.moveTo(0, size * 0.35);
    ctx.bezierCurveTo(-size, -size * 0.4, -size * 1.25, size * 0.5, 0, size * 1.15);
    ctx.bezierCurveTo(size * 1.25, size * 0.5, size, -size * 0.4, 0, size * 0.35);
    ctx.fill();
    ctx.restore();
  }

  private roundRect(
    ctx: CanvasRenderingContext2D,
    x: number,
    y: number,
    w: number,
    h: number,
    r: number
  ): void {
    ctx.beginPath();
    ctx.moveTo(x + r, y);
    ctx.arcTo(x + w, y, x + w, y + h, r);
    ctx.arcTo(x + w, y + h, x, y + h, r);
    ctx.arcTo(x, y + h, x, y, r);
    ctx.arcTo(x, y, x + w, y, r);
    ctx.closePath();
  }

  dispose(): void {
    this.texture.dispose();
  }
}

/**
 * Articulated, interactive 3D Refigho Robot Pet character built natively in Three.js.
 * Features white ergonomic shell, dark animated visor face, turquoise headphones,
 * articulated neck/shoulders/elbows/hands/hips/feet, and 11+ smooth damped behaviors.
 */
export class RefighoPetModel {
  readonly root = new THREE.Group();
  readonly hitTargets: THREE.Object3D[] = [];

  private readonly characterPivot = new THREE.Group();
  private readonly torsoPivot = new THREE.Group();
  private readonly neckPivot = new THREE.Group();
  private readonly headPivot = new THREE.Group();
  private readonly leftShoulderPivot = new THREE.Group();
  private readonly leftElbowPivot = new THREE.Group();
  private readonly rightShoulderPivot = new THREE.Group();
  private readonly rightElbowPivot = new THREE.Group();
  private readonly leftHipPivot = new THREE.Group();
  private readonly leftFootPivot = new THREE.Group();
  private readonly rightHipPivot = new THREE.Group();
  private readonly rightFootPivot = new THREE.Group();

  private readonly foodProp = new THREE.Group();
  private readonly waterProp = new THREE.Group();
  private readonly groundShadow: THREE.Mesh;
  private readonly coreGlowMat: THREE.MeshStandardMaterial;
  private readonly ledRingMat: THREE.MeshStandardMaterial;
  private readonly visorGlassMat: THREE.MeshPhysicalMaterial;
  private readonly faceRenderer = new FaceDisplayRenderer();

  private readonly geometries: THREE.BufferGeometry[] = [];
  private readonly materials: THREE.Material[] = [];
  private readonly textures: THREE.Texture[] = [];

  private mode: PetMode = 'active';
  private activeBehavior: PetBehavior = 'idle';
  private behaviorTimer = 0;
  private behaviorDuration = 0;
  private isSpeaking = false;

  private nextAutoTimer = 5.5;
  private blinkTimer = 3.2;
  private blinkPhase = 0;
  private blinkDoublePending = false;
  private elapsedTotal = 0;

  private lookX = 0;
  private lookY = 0;
  private targetLookX = 0;
  private targetLookY = 0;
  private mouthOpen = 0;
  private faceMood: FaceMood = 'normal';

  private onBehaviorSettled?: (finishedBehavior: PetBehavior) => void;

  constructor(onBehaviorSettled?: (finishedBehavior: PetBehavior) => void) {
    this.onBehaviorSettled = onBehaviorSettled;

    const whiteShellMat = this.trackMat(
      new THREE.MeshPhysicalMaterial({
        color: 0xf8fafc,
        roughness: 0.24,
        metalness: 0.04,
        clearcoat: 0.45,
        clearcoatRoughness: 0.2,
      })
    );
    const softGreyTrimMat = this.trackMat(
      new THREE.MeshStandardMaterial({
        color: 0xe2e8f0,
        roughness: 0.38,
        metalness: 0.14,
      })
    );
    const darkJointMat = this.trackMat(
      new THREE.MeshStandardMaterial({
        color: 0x1e293b,
        roughness: 0.45,
        metalness: 0.28,
      })
    );
    const turquoiseMat = this.trackMat(
      new THREE.MeshPhysicalMaterial({
        color: 0x06b6d4,
        roughness: 0.22,
        metalness: 0.18,
        clearcoat: 0.55,
        clearcoatRoughness: 0.16,
      })
    );
    const tealAccentMat = this.trackMat(
      new THREE.MeshStandardMaterial({
        color: 0x0ea5e9,
        roughness: 0.28,
        metalness: 0.25,
      })
    );
    this.ledRingMat = this.trackMat(
      new THREE.MeshStandardMaterial({
        color: 0x22d3ee,
        emissive: 0x06b6d4,
        emissiveIntensity: 0.9,
        roughness: 0.2,
      })
    );
    this.coreGlowMat = this.trackMat(
      new THREE.MeshStandardMaterial({
        color: 0x67e8f9,
        emissive: 0x14b8a6,
        emissiveIntensity: 0.85,
        roughness: 0.18,
      })
    );

    const visorFrameMat = this.trackMat(
      new THREE.MeshStandardMaterial({
        color: 0x0f172a,
        roughness: 0.25,
        metalness: 0.4,
      })
    );
    this.visorGlassMat = this.trackMat(
      new THREE.MeshPhysicalMaterial({
        map: this.faceRenderer.texture,
        emissive: 0xffffff,
        emissiveMap: this.faceRenderer.texture,
        emissiveIntensity: 0.95,
        roughness: 0.12,
        metalness: 0.05,
        clearcoat: 0.7,
        clearcoatRoughness: 0.08,
      })
    );

    const shadowTex = this.createContactShadowTexture();
    this.textures.push(shadowTex);
    const shadowGeo = this.trackGeo(new THREE.PlaneGeometry(1.9, 1.9));
    const shadowMat = this.trackMat(
      new THREE.MeshBasicMaterial({
        map: shadowTex,
        transparent: true,
        opacity: 0.36,
        depthWrite: false,
      })
    );
    this.groundShadow = new THREE.Mesh(shadowGeo, shadowMat);
    this.groundShadow.rotation.x = -Math.PI / 2;
    this.groundShadow.position.y = 0.004;
    this.root.add(this.groundShadow);

    const floorRingGeo = this.trackGeo(new THREE.RingGeometry(0.68, 0.72, 48));
    const floorRingMat = this.trackMat(
      new THREE.MeshBasicMaterial({
        color: 0x14b8a6,
        transparent: true,
        opacity: 0.18,
        side: THREE.DoubleSide,
        depthWrite: false,
      })
    );
    const floorRing = new THREE.Mesh(floorRingGeo, floorRingMat);
    floorRing.rotation.x = -Math.PI / 2;
    floorRing.position.y = 0.006;
    this.root.add(floorRing);

    this.root.add(this.characterPivot);
    this.characterPivot.add(this.torsoPivot);
    this.torsoPivot.position.set(0, 0.78, 0);

    const torsoPoints = [
      new THREE.Vector2(0.0, -0.32),
      new THREE.Vector2(0.18, -0.31),
      new THREE.Vector2(0.31, -0.22),
      new THREE.Vector2(0.37, -0.04),
      new THREE.Vector2(0.34, 0.17),
      new THREE.Vector2(0.25, 0.3),
      new THREE.Vector2(0.13, 0.34),
      new THREE.Vector2(0.0, 0.35),
    ];
    const torsoGeo = this.trackGeo(new THREE.LatheGeometry(torsoPoints, 28));
    torsoGeo.scale(1.04, 1.0, 0.88);
    const torsoMesh = this.registerHitMesh(new THREE.Mesh(torsoGeo, whiteShellMat), 'torso');
    this.torsoPivot.add(torsoMesh);

    // Oval audio emblem with five cyan waveform bars, echoing the approved Refigho icon.
    const badgePlateGeo = this.trackGeo(new THREE.SphereGeometry(1, 28, 20));
    const badgePlate = this.registerHitMesh(new THREE.Mesh(badgePlateGeo, darkJointMat), 'torso');
    badgePlate.position.set(0, 0.06, 0.323);
    badgePlate.scale.set(0.235, 0.145, 0.026);
    this.torsoPivot.add(badgePlate);

    const waveHeights = [0.065, 0.105, 0.155, 0.105, 0.065];
    const waveXs = [-0.12, -0.06, 0, 0.06, 0.12];
    waveHeights.forEach((height, index) => {
      const waveGeo = this.trackGeo(new THREE.CapsuleGeometry(0.016, Math.max(0.012, height - 0.032), 5, 8));
      const wave = new THREE.Mesh(waveGeo, this.ledRingMat);
      wave.position.set(waveXs[index], 0.06, 0.354);
      this.torsoPivot.add(wave);
    });

    const backPackGeo = this.trackGeo(new THREE.CapsuleGeometry(0.12, 0.18, 8, 16));
    const backPack = this.registerHitMesh(new THREE.Mesh(backPackGeo, softGreyTrimMat), 'torso');
    backPack.position.set(0, 0.04, -0.27);
    backPack.scale.set(1.15, 0.95, 0.55);
    this.torsoPivot.add(backPack);

    const waistGeo = this.trackGeo(new THREE.TorusGeometry(0.275, 0.02, 10, 28));
    const waist = this.registerHitMesh(new THREE.Mesh(waistGeo, softGreyTrimMat), 'torso');
    waist.rotation.x = Math.PI / 2;
    waist.position.set(0, -0.22, 0);
    waist.scale.set(1.04, 0.88, 1);
    this.torsoPivot.add(waist);

    this.neckPivot.position.set(0, 0.35, 0);
    this.torsoPivot.add(this.neckPivot);

    const neckCollarGeo = this.trackGeo(new THREE.CylinderGeometry(0.11, 0.14, 0.09, 20));
    const neckCollar = this.registerHitMesh(new THREE.Mesh(neckCollarGeo, darkJointMat), 'head');
    neckCollar.position.y = 0.03;
    this.neckPivot.add(neckCollar);

    this.headPivot.position.set(0, 0.37, 0.02);
    this.neckPivot.add(this.headPivot);

    const headGeo = this.trackGeo(new THREE.SphereGeometry(0.46, 32, 24));
    headGeo.scale(1.16, 0.88, 0.96);
    const headMesh = this.registerHitMesh(new THREE.Mesh(headGeo, whiteShellMat), 'head');
    this.headPivot.add(headMesh);

    const antStemGeo = this.trackGeo(new THREE.CylinderGeometry(0.016, 0.024, 0.09, 12));
    const antStem = this.registerHitMesh(new THREE.Mesh(antStemGeo, softGreyTrimMat), 'head');
    antStem.position.set(0, 0.42, -0.02);
    this.headPivot.add(antStem);

    const antTipGeo = this.trackGeo(new THREE.SphereGeometry(0.036, 16, 12));
    const antTip = this.registerHitMesh(new THREE.Mesh(antTipGeo, this.ledRingMat), 'head');
    antTip.position.set(0, 0.48, -0.02);
    this.headPivot.add(antTip);

    const visorShape = this.createRoundedRectShape(0.76, 0.48, 0.16);
    const visorBezelGeo = this.trackGeo(
      new THREE.ExtrudeGeometry(visorShape, {
        depth: 0.06,
        bevelEnabled: true,
        bevelThickness: 0.025,
        bevelSize: 0.025,
        bevelSegments: 4,
      })
    );
    visorBezelGeo.center();
    const visorBezel = this.registerHitMesh(new THREE.Mesh(visorBezelGeo, visorFrameMat), 'head');
    visorBezel.position.set(0, -0.01, 0.375);
    this.headPivot.add(visorBezel);

    const screenGeo = this.trackGeo(
      new THREE.ShapeGeometry(this.createRoundedRectShape(0.69, 0.42, 0.13))
    );
    const screenMesh = this.registerHitMesh(
      new THREE.Mesh(screenGeo, this.visorGlassMat),
      'head'
    );
    screenMesh.position.set(0, -0.01, 0.432);
    this.headPivot.add(screenMesh);

    const headbandCurve = new THREE.CatmullRomCurve3([
      new THREE.Vector3(-0.54, 0.03, -0.01),
      new THREE.Vector3(-0.52, 0.28, -0.01),
      new THREE.Vector3(-0.34, 0.44, -0.01),
      new THREE.Vector3(0, 0.485, -0.01),
      new THREE.Vector3(0.34, 0.44, -0.01),
      new THREE.Vector3(0.52, 0.28, -0.01),
      new THREE.Vector3(0.54, 0.03, -0.01),
    ]);
    const bandGeo = this.trackGeo(new THREE.TubeGeometry(headbandCurve, 32, 0.044, 12, false));
    const bandMesh = this.registerHitMesh(new THREE.Mesh(bandGeo, turquoiseMat), 'headphones');
    this.headPivot.add(bandMesh);

    const innerPadCurve = new THREE.CatmullRomCurve3([
      new THREE.Vector3(-0.32, 0.39, -0.01),
      new THREE.Vector3(0, 0.445, -0.01),
      new THREE.Vector3(0.32, 0.39, -0.01),
    ]);
    const innerPadGeo = this.trackGeo(new THREE.TubeGeometry(innerPadCurve, 18, 0.028, 10, false));
    const innerPad = this.registerHitMesh(new THREE.Mesh(innerPadGeo, darkJointMat), 'headphones');
    this.headPivot.add(innerPad);

    this.buildEarcup(-1, turquoiseMat, tealAccentMat, darkJointMat);
    this.buildEarcup(1, turquoiseMat, tealAccentMat, darkJointMat);

    this.buildArm(
      'left',
      this.leftShoulderPivot,
      this.leftElbowPivot,
      whiteShellMat,
      darkJointMat,
      turquoiseMat
    );
    this.buildArm(
      'right',
      this.rightShoulderPivot,
      this.rightElbowPivot,
      whiteShellMat,
      darkJointMat,
      turquoiseMat
    );

    this.buildLeg(
      'left',
      this.leftHipPivot,
      this.leftFootPivot,
      whiteShellMat,
      darkJointMat,
      turquoiseMat
    );
    this.buildLeg(
      'right',
      this.rightHipPivot,
      this.rightFootPivot,
      whiteShellMat,
      darkJointMat,
      turquoiseMat
    );

    this.buildFoodProp();
    this.buildWaterProp();
  }

  private buildEarcup(
    side: -1 | 1,
    turquoiseMat: THREE.Material,
    tealAccentMat: THREE.Material,
    darkJointMat: THREE.Material
  ): void {
    const cupGroup = new THREE.Group();
    cupGroup.position.set(side * 0.555, 0.0, -0.01);
    cupGroup.rotation.z = side * -0.08;
    this.headPivot.add(cupGroup);

    const cushionGeo = this.trackGeo(new THREE.CylinderGeometry(0.145, 0.155, 0.065, 22));
    cushionGeo.rotateZ(Math.PI / 2);
    const cushion = this.registerHitMesh(new THREE.Mesh(cushionGeo, darkJointMat), 'headphones');
    cushion.position.x = -side * 0.025;
    cupGroup.add(cushion);

    const shellGeo = this.trackGeo(new THREE.CylinderGeometry(0.125, 0.145, 0.085, 22));
    shellGeo.rotateZ(Math.PI / 2);
    const shell = this.registerHitMesh(new THREE.Mesh(shellGeo, turquoiseMat), 'headphones');
    shell.position.x = side * 0.04;
    cupGroup.add(shell);

    const capGeo = this.trackGeo(new THREE.SphereGeometry(0.12, 20, 14));
    capGeo.scale(0.45, 1, 1);
    const cap = this.registerHitMesh(new THREE.Mesh(capGeo, tealAccentMat), 'headphones');
    cap.position.x = side * 0.085;
    cupGroup.add(cap);

    const ringGeo = this.trackGeo(new THREE.TorusGeometry(0.095, 0.012, 10, 24));
    ringGeo.rotateY(Math.PI / 2);
    const ring = this.registerHitMesh(new THREE.Mesh(ringGeo, this.ledRingMat), 'headphones');
    ring.position.x = side * 0.098;
    cupGroup.add(ring);
  }

  private buildArm(
    side: 'left' | 'right',
    shoulderPivot: THREE.Group,
    elbowPivot: THREE.Group,
    whiteMat: THREE.Material,
    darkMat: THREE.Material,
    turquoiseMat: THREE.Material
  ): void {
    const sign = side === 'left' ? -1 : 1;
    shoulderPivot.position.set(sign * 0.39, 0.18, 0.01);
    this.torsoPivot.add(shoulderPivot);

    const jointGeo = this.trackGeo(new THREE.SphereGeometry(0.072, 16, 12));
    const shoulderJoint = this.registerHitMesh(new THREE.Mesh(jointGeo, darkMat), 'limbs');
    shoulderPivot.add(shoulderJoint);

    const upperArmGeo = this.trackGeo(new THREE.CapsuleGeometry(0.062, 0.15, 8, 14));
    const upperArm = this.registerHitMesh(new THREE.Mesh(upperArmGeo, whiteMat), 'limbs');
    upperArm.position.set(0, -0.11, 0);
    shoulderPivot.add(upperArm);

    elbowPivot.position.set(0, -0.22, 0);
    shoulderPivot.add(elbowPivot);

    const elbowJointGeo = this.trackGeo(new THREE.SphereGeometry(0.056, 14, 10));
    const elbowJoint = this.registerHitMesh(new THREE.Mesh(elbowJointGeo, darkMat), 'limbs');
    elbowPivot.add(elbowJoint);

    const forearmGeo = this.trackGeo(new THREE.CapsuleGeometry(0.056, 0.13, 8, 14));
    const forearm = this.registerHitMesh(new THREE.Mesh(forearmGeo, whiteMat), 'limbs');
    forearm.position.set(0, -0.1, 0);
    elbowPivot.add(forearm);

    const cuffGeo = this.trackGeo(new THREE.CylinderGeometry(0.062, 0.062, 0.025, 16));
    const cuff = this.registerHitMesh(new THREE.Mesh(cuffGeo, turquoiseMat), 'limbs');
    cuff.position.set(0, -0.175, 0);
    elbowPivot.add(cuff);

    const handGeo = this.trackGeo(new THREE.SphereGeometry(0.074, 16, 12));
    handGeo.scale(0.95, 1.05, 0.85);
    const hand = this.registerHitMesh(new THREE.Mesh(handGeo, whiteMat), 'limbs');
    hand.position.set(0, -0.23, 0.01);
    elbowPivot.add(hand);

    const thumbGeo = this.trackGeo(new THREE.SphereGeometry(0.032, 12, 10));
    const thumb = this.registerHitMesh(new THREE.Mesh(thumbGeo, whiteMat), 'limbs');
    thumb.position.set(-sign * 0.055, -0.21, 0.045);
    elbowPivot.add(thumb);
  }

  private buildLeg(
    side: 'left' | 'right',
    hipPivot: THREE.Group,
    footPivot: THREE.Group,
    whiteMat: THREE.Material,
    darkMat: THREE.Material,
    turquoiseMat: THREE.Material
  ): void {
    const sign = side === 'left' ? -1 : 1;
    hipPivot.position.set(sign * 0.155, -0.28, 0);
    this.torsoPivot.add(hipPivot);

    const hipJointGeo = this.trackGeo(new THREE.SphereGeometry(0.075, 16, 12));
    const hipJoint = this.registerHitMesh(new THREE.Mesh(hipJointGeo, darkMat), 'limbs');
    hipPivot.add(hipJoint);

    const legGeo = this.trackGeo(new THREE.CapsuleGeometry(0.072, 0.16, 8, 16));
    const legMesh = this.registerHitMesh(new THREE.Mesh(legGeo, whiteMat), 'limbs');
    legMesh.position.set(0, -0.14, 0);
    hipPivot.add(legMesh);

    footPivot.position.set(0, -0.29, 0);
    hipPivot.add(footPivot);

    const shoeUpperGeo = this.trackGeo(new THREE.SphereGeometry(0.11, 18, 14));
    shoeUpperGeo.scale(0.92, 0.72, 1.38);
    const shoeUpper = this.registerHitMesh(new THREE.Mesh(shoeUpperGeo, whiteMat), 'limbs');
    shoeUpper.position.set(0, -0.05, 0.04);
    footPivot.add(shoeUpper);

    const soleGeo = this.trackGeo(new THREE.CylinderGeometry(0.105, 0.112, 0.038, 18));
    soleGeo.scale(0.92, 1, 1.36);
    const sole = this.registerHitMesh(new THREE.Mesh(soleGeo, turquoiseMat), 'limbs');
    sole.position.set(0, -0.105, 0.04);
    footPivot.add(sole);
  }

  private buildFoodProp(): void {
    const plateMat = this.trackMat(
      new THREE.MeshStandardMaterial({color: 0xffffff, roughness: 0.25, metalness: 0.08})
    );
    const treatMat = this.trackMat(
      new THREE.MeshPhysicalMaterial({
        color: 0xf59e0b,
        emissive: 0xd97706,
        emissiveIntensity: 0.28,
        roughness: 0.3,
        clearcoat: 0.4,
      })
    );
    const berryMat = this.trackMat(
      new THREE.MeshStandardMaterial({color: 0x10b981, roughness: 0.35})
    );

    const plateGeo = this.trackGeo(new THREE.CylinderGeometry(0.18, 0.13, 0.045, 22));
    this.foodProp.add(new THREE.Mesh(plateGeo, plateMat));

    const treatGeo = this.trackGeo(new THREE.SphereGeometry(0.095, 18, 14));
    treatGeo.scale(1.1, 0.78, 1.1);
    const treat = new THREE.Mesh(treatGeo, treatMat);
    treat.position.set(0, 0.07, 0);
    this.foodProp.add(treat);

    const leafGeo = this.trackGeo(new THREE.SphereGeometry(0.032, 10, 8));
    leafGeo.scale(1.4, 0.6, 0.9);
    const leaf = new THREE.Mesh(leafGeo, berryMat);
    leaf.position.set(0.03, 0.145, 0.01);
    leaf.rotation.z = -0.35;
    this.foodProp.add(leaf);

    this.foodProp.visible = false;
    this.foodProp.position.set(0, 0.72, 0.68);
    this.characterPivot.add(this.foodProp);
  }

  private buildWaterProp(): void {
    const cupMat = this.trackMat(
      new THREE.MeshPhysicalMaterial({
        color: 0xe0f2fe,
        roughness: 0.15,
        metalness: 0.05,
        transparent: true,
        opacity: 0.84,
        clearcoat: 0.6,
      })
    );
    const waterCoreMat = this.trackMat(
      new THREE.MeshStandardMaterial({
        color: 0x06b6d4,
        emissive: 0x0891b2,
        emissiveIntensity: 0.38,
        roughness: 0.18,
      })
    );

    const cupGeo = this.trackGeo(new THREE.CylinderGeometry(0.09, 0.07, 0.19, 20));
    const cup = new THREE.Mesh(cupGeo, cupMat);
    this.waterProp.add(cup);

    const waterGeo = this.trackGeo(new THREE.CylinderGeometry(0.076, 0.06, 0.13, 18));
    const water = new THREE.Mesh(waterGeo, waterCoreMat);
    water.position.y = -0.015;
    this.waterProp.add(water);

    const rimGeo = this.trackGeo(new THREE.TorusGeometry(0.09, 0.01, 10, 22));
    rimGeo.rotateX(Math.PI / 2);
    const rim = new THREE.Mesh(rimGeo, waterCoreMat);
    rim.position.y = 0.095;
    this.waterProp.add(rim);

    this.waterProp.visible = false;
    this.waterProp.position.set(0.28, 0.84, 0.56);
    this.characterPivot.add(this.waterProp);
  }

  setMode(nextMode: PetMode): void {
    if (this.mode === nextMode) return;
    this.mode = nextMode;
    this.nextAutoTimer =
      nextMode === 'active' ? 6.0 + Math.random() * 3.5 : 10.5 + Math.random() * 4;
  }

  setSpeaking(speaking: boolean): void {
    this.isSpeaking = speaking;
  }

  triggerBehavior(behavior: PetBehavior): void {
    this.activeBehavior = behavior;
    this.behaviorTimer = 0;

    switch (behavior) {
      case 'idle':
        this.behaviorDuration = 0;
        break;
      case 'look_around':
        this.behaviorDuration = 3.2;
        break;
      case 'walk':
        this.behaviorDuration = 3.6;
        break;
      case 'jump_happy':
        this.behaviorDuration = 1.9;
        break;
      case 'wave':
        this.behaviorDuration = 2.4;
        break;
      case 'knock_glass':
        this.behaviorDuration = 1.65;
        break;
      case 'knock_glass_hard':
        this.behaviorDuration = 2.1;
        break;
      case 'sit_rest':
        this.behaviorDuration = 6.5;
        break;
      case 'sleep':
        this.behaviorDuration = Infinity;
        break;
      case 'wake_up':
        this.behaviorDuration = 1.8;
        break;
      case 'tap_react':
        this.behaviorDuration = 1.65;
        break;
      case 'think_surprise':
        this.behaviorDuration = 2.5;
        break;
      case 'celebrate':
        this.behaviorDuration = 2.2;
        break;
      case 'eat':
        this.behaviorDuration = 2.5;
        break;
      case 'drink':
        this.behaviorDuration = 2.5;
        break;
    }

    this.nextAutoTimer =
      this.mode === 'active' ? 6.0 + Math.random() * 3.5 : 10.5 + Math.random() * 4;
  }

  getActiveBehavior(): PetBehavior {
    return this.activeBehavior;
  }

  update(rawDelta: number): void {
    const dt = Math.min(rawDelta, 0.08);
    if (dt <= 0) return;

    this.elapsedTotal += dt;
    this.behaviorTimer += dt;

    if (this.activeBehavior === 'sleep') {
      this.blinkPhase = 0;
    } else {
      this.blinkTimer -= dt;
      if (this.blinkTimer <= 0 && this.blinkPhase <= 0) {
        this.blinkPhase = 0.001;
        this.blinkDoublePending = Math.random() < 0.24;
      }
      if (this.blinkPhase > 0) {
        this.blinkPhase += dt * 5.6;
        if (this.blinkPhase >= 1) {
          if (this.blinkDoublePending) {
            this.blinkDoublePending = false;
            this.blinkPhase = 0.001;
          } else {
            this.blinkPhase = 0;
            this.blinkTimer = 2.6 + Math.random() * 3.1;
          }
        }
      }
    }

    const blinkAmount = this.blinkPhase > 0 ? Math.sin(this.blinkPhase * Math.PI) : 0;

    if (
      this.activeBehavior !== 'idle' &&
      this.activeBehavior !== 'sleep' &&
      this.behaviorTimer >= this.behaviorDuration
    ) {
      const finished = this.activeBehavior;
      if (this.mode === 'sleep') {
        this.activeBehavior = 'sleep';
        this.behaviorTimer = 0;
        this.behaviorDuration = Infinity;
      } else {
        this.activeBehavior = 'idle';
        this.behaviorTimer = 0;
        this.behaviorDuration = 0;
      }
      this.onBehaviorSettled?.(finished);
    }

    if (this.activeBehavior === 'idle' && this.mode !== 'sleep') {
      this.nextAutoTimer -= dt;
      if (this.nextAutoTimer <= 0) {
        if (this.mode === 'active') {
          const pool: PetBehavior[] = ['look_around', 'walk', 'wave', 'think_surprise'];
          const pick = pool[Math.floor(Math.random() * pool.length)];
          this.triggerBehavior(pick);
        } else {
          const calmPool: PetBehavior[] = ['look_around', 'sit_rest'];
          const pick = calmPool[Math.floor(Math.random() * calmPool.length)];
          this.triggerBehavior(pick);
        }
      }
    }

    const t = this.elapsedTotal;
    const bt = this.behaviorTimer;
    const damp = THREE.MathUtils.damp;

    let charX = 0;
    let charY = 0;
    let charZ = 0;
    let charRotY = 0;
    let charScaleY = 1;
    let charScaleXZ = 1;

    let torsoRotX = Math.sin(t * 1.8) * 0.025;
    let torsoRotY = Math.sin(t * 0.9) * 0.035;
    let torsoRotZ = Math.cos(t * 1.1) * 0.02;
    let torsoY = 0.78 + Math.sin(t * 2.2) * 0.016;

    let neckRotX = 0;
    const neckRotY = 0;
    let headRotX = Math.sin(t * 1.4) * 0.035;
    let headRotY = Math.sin(t * 0.7) * 0.06;
    let headRotZ = Math.cos(t * 1.0) * 0.025;

    let lShoulderX = 0.08 + Math.sin(t * 1.8) * 0.04;
    let lShoulderZ = 0.16 + Math.sin(t * 2.2) * 0.03;
    let lElbowX = -0.22;

    let rShoulderX = 0.08 - Math.sin(t * 1.8) * 0.04;
    let rShoulderZ = -0.16 - Math.sin(t * 2.2) * 0.03;
    let rElbowX = -0.22;

    let lHipX = 0;
    let rHipX = 0;
    let lHipZ = 0.03;
    let rHipZ = -0.03;
    let lFootX = 0;
    let rFootX = 0;

    this.targetLookX = Math.sin(t * 0.65) * 0.25;
    this.targetLookY = Math.sin(t * 0.9) * 0.1;
    this.mouthOpen = 0;
    this.faceMood = 'normal';
    this.foodProp.visible = false;
    this.waterProp.visible = false;

    let ledIntensity = this.mode === 'calm' ? 0.65 : 0.95;

    switch (this.activeBehavior) {
      case 'look_around': {
        const sweep = Math.sin((bt / 3.2) * Math.PI * 2);
        headRotY = sweep * 0.48;
        headRotX = -0.08 + Math.cos((bt / 3.2) * Math.PI * 3) * 0.11;
        torsoRotY = sweep * 0.18;
        this.targetLookX = sweep * 0.85;
        this.targetLookY = Math.sin(bt * 2.8) * 0.3;
        break;
      }

      case 'walk': {
        const p = bt / 3.6;
        const path = Math.sin(p * Math.PI * 2);
        charX = path * 0.42;
        charRotY = Math.cos(p * Math.PI * 2) >= 0 ? 0.52 : -0.52;
        const step = bt * 9.5;
        const bounce = Math.abs(Math.sin(step));
        charY = bounce * 0.055;
        lHipX = Math.sin(step) * 0.46;
        rHipX = -Math.sin(step) * 0.46;
        lShoulderX = -Math.sin(step) * 0.42;
        rShoulderX = Math.sin(step) * 0.42;
        lElbowX = -0.45;
        rElbowX = -0.45;
        torsoRotZ = Math.cos(step) * 0.055;
        headRotY = -charRotY * 0.4;
        this.faceMood = 'happy';
        break;
      }

      case 'jump_happy': {
        const p = Math.min(1, bt / 1.9);
        if (p < 0.2) {
          const c = p / 0.2;
          charY = -0.09 * c;
          charScaleY = 1 - 0.12 * c;
          charScaleXZ = 1 + 0.09 * c;
          lHipX = -0.3 * c;
          rHipX = -0.3 * c;
        } else if (p < 0.72) {
          const air = (p - 0.2) / 0.52;
          const arc = Math.abs(Math.sin(air * Math.PI * 2));
          charY = arc * 0.52;
          charScaleY = 1 + arc * 0.07;
          charScaleXZ = 1 - arc * 0.04;
          charRotY = Math.sin(air * Math.PI * 2) * 0.35;
          lShoulderZ = 1.25;
          rShoulderZ = -1.25;
          lShoulderX = -0.35;
          rShoulderX = -0.35;
          lElbowX = -0.45;
          rElbowX = -0.45;
          lHipX = 0.22 * arc;
          rHipX = -0.22 * arc;
        } else {
          const land = 1 - (p - 0.72) / 0.28;
          charY = -0.05 * Math.sin(land * Math.PI);
          charScaleY = 1 - 0.08 * Math.sin(land * Math.PI);
          charScaleXZ = 1 + 0.06 * Math.sin(land * Math.PI);
        }
        this.faceMood = 'happy';
        this.mouthOpen = 0.65;
        ledIntensity = 1.35;
        break;
      }

      case 'wave': {
        this.faceMood = 'happy';
        this.mouthOpen = 0.4;
        headRotZ = -0.14;
        headRotY = 0.12;
        torsoRotZ = -0.06;
        rShoulderZ = -2.25;
        rShoulderX = -0.28;
        rElbowX = -0.35 + Math.sin(bt * 10) * 0.28;
        lShoulderZ = 0.22;
        break;
      }

      case 'knock_glass': {
        const phase = bt * 11;
        const reach = bt < 0.22 ? bt / 0.22 : bt < 1.2 ? 1 : Math.max(0, 1 - (bt - 1.2) / 0.45);
        const tapPulse = Math.pow(Math.max(0, Math.sin(phase)), 8);
        this.faceMood = 'surprised';
        this.mouthOpen = 0.26 + tapPulse * 0.2;
        headRotX = -0.12;
        headRotY = 0.08;
        rShoulderZ = -2.62 * reach;
        rShoulderX = -1.05 * reach;
        rElbowX = -1.12 * reach + tapPulse * 0.24;
        charZ = 0.12 * tapPulse;
        torsoRotX = -0.06 * reach;
        ledIntensity = 1.15 + tapPulse * 0.5;
        break;
      }

      case 'knock_glass_hard': {
        const p = Math.min(1, bt / 2.1);
        const windup = Math.max(0, Math.min(1, (p - 0.08) / 0.28));
        const impact = Math.exp(-Math.pow((p - 0.48) / 0.075, 2));
        const recoil = Math.exp(-Math.pow((p - 0.58) / 0.11, 2));
        this.faceMood = p < 0.55 ? 'surprised' : 'happy';
        this.mouthOpen = 0.38 + impact * 0.35;
        headRotX = -0.18 + recoil * 0.18;
        headRotZ = recoil * 0.12;
        rShoulderZ = -2.78 * windup;
        rShoulderX = -1.28 * windup + impact * 0.18;
        rElbowX = -1.28 * windup + impact * 0.34;
        charZ = 0.18 * impact - 0.09 * recoil;
        charY = -0.045 * impact + 0.055 * recoil;
        torsoRotX = -0.11 * impact + 0.08 * recoil;
        torsoRotZ = 0.06 * recoil;
        ledIntensity = 1.45 + impact * 0.8;
        break;
      }

      case 'sit_rest': {
        torsoY = 0.51 + Math.sin(t * 1.4) * 0.012;
        torsoRotX = 0.08;
        lHipX = -1.18;
        rHipX = -1.18;
        lHipZ = 0.14;
        rHipZ = -0.14;
        lFootX = 0.35 + Math.sin(t * 2.0) * 0.08;
        rFootX = 0.35 - Math.sin(t * 2.0) * 0.08;
        lShoulderX = -0.35;
        rShoulderX = -0.35;
        lShoulderZ = 0.22;
        rShoulderZ = -0.22;
        lElbowX = -0.55;
        rElbowX = -0.55;
        headRotX = 0.06 + Math.sin(t * 0.9) * 0.04;
        this.targetLookY = -0.15;
        break;
      }

      case 'sleep': {
        this.faceMood = 'sleeping';
        this.targetLookX = 0;
        this.targetLookY = 0;
        ledIntensity = 0.25;
        torsoY = 0.5 + Math.sin(t * 1.05) * 0.014;
        torsoRotX = 0.24;
        neckRotX = 0.22;
        headRotX = 0.28 + Math.sin(t * 1.05) * 0.025;
        headRotZ = 0.12;
        lHipX = -1.25;
        rHipX = -1.25;
        lHipZ = 0.16;
        rHipZ = -0.16;
        lShoulderX = -0.25;
        rShoulderX = -0.25;
        lShoulderZ = 0.26;
        rShoulderZ = -0.26;
        lElbowX = -0.72;
        rElbowX = -0.72;
        break;
      }

      case 'wake_up': {
        const p = Math.min(1, bt / 1.8);
        if (p < 0.45) {
          const s = p / 0.45;
          torsoY = 0.55 + s * 0.25;
          lShoulderZ = 0.3 + s * 0.9;
          rShoulderZ = -0.3 - s * 0.9;
          lShoulderX = -0.8 * s;
          rShoulderX = -0.8 * s;
          headRotX = -0.25 * s;
          this.faceMood = 'surprised';
          this.mouthOpen = 0.55 * s;
        } else {
          this.faceMood = 'happy';
          this.mouthOpen = 0.35;
          headRotZ = Math.sin(bt * 7) * 0.09;
        }
        break;
      }

      case 'tap_react': {
        const p = Math.min(1, bt / 1.65);
        const wobble = Math.sin(p * Math.PI * 4) * (1 - p);
        charY = Math.abs(Math.sin(p * Math.PI * 2)) * 0.14;
        charScaleY = 1 - wobble * 0.1;
        charScaleXZ = 1 + wobble * 0.08;
        headRotZ = wobble * 0.24;
        headRotX = -0.15 * (1 - p);
        lShoulderZ = 0.72;
        rShoulderZ = -0.72;
        lElbowX = -0.8;
        rElbowX = -0.8;
        this.faceMood = p < 0.35 ? 'surprised' : 'love';
        this.mouthOpen = p < 0.35 ? 0.3 : 0.6;
        ledIntensity = 1.3;
        break;
      }

      case 'think_surprise': {
        const p = Math.min(1, bt / 2.5);
        if (p < 0.42) {
          this.faceMood = 'surprised';
          charY = Math.sin((p / 0.42) * Math.PI) * 0.16;
          headRotX = -0.16;
          lShoulderZ = 0.65;
          rShoulderZ = -0.65;
          this.targetLookY = 0.3;
        } else {
          this.faceMood = 'thinking';
          headRotZ = 0.18;
          headRotY = -0.22;
          rShoulderX = -1.05;
          rShoulderZ = -0.22;
          rElbowX = -1.15;
          lShoulderZ = 0.2;
          this.targetLookX = -0.6;
          this.targetLookY = 0.45;
        }
        break;
      }

      case 'celebrate': {
        const wiggle = Math.sin(bt * 10);
        this.faceMood = 'love';
        this.mouthOpen = 0.7;
        charY = Math.abs(Math.sin(bt * 6.5)) * 0.2;
        torsoRotZ = wiggle * 0.1;
        headRotZ = -wiggle * 0.12;
        lShoulderZ = 1.15 + wiggle * 0.22;
        rShoulderZ = -1.15 + wiggle * 0.22;
        lShoulderX = -0.5;
        rShoulderX = -0.5;
        lElbowX = -0.65;
        rElbowX = -0.65;
        ledIntensity = 1.4;
        break;
      }

      case 'eat': {
        const p = Math.min(1, bt / 2.5);
        this.faceMood = 'eating';
        this.foodProp.visible = true;
        const lift = Math.sin(Math.min(1, p * 1.4) * Math.PI * 0.5);
        const remaining = Math.max(0.18, 1 - Math.max(0, p - 0.3) * 1.1);
        this.foodProp.position.set(0, 0.72 + lift * 0.26, 0.66 - lift * 0.12);
        this.foodProp.scale.setScalar(remaining);
        this.foodProp.rotation.y = bt * 1.8;

        headRotX = 0.14 + Math.sin(bt * 12) * 0.08;
        lShoulderX = -0.75;
        rShoulderX = -0.75;
        lShoulderZ = 0.35;
        rShoulderZ = -0.35;
        lElbowX = -0.65;
        rElbowX = -0.65;
        this.mouthOpen = Math.abs(Math.sin(bt * 11)) * 0.78;
        ledIntensity = 1.25;
        break;
      }

      case 'drink': {
        const p = Math.min(1, bt / 2.5);
        this.faceMood = 'drinking';
        this.waterProp.visible = true;
        const sipCurve = Math.sin(p * Math.PI);
        rShoulderX = -0.45 - sipCurve * 0.95;
        rShoulderZ = -0.22 + sipCurve * 0.18;
        rElbowX = -0.5 - sipCurve * 0.75;
        this.waterProp.position.set(
          0.26 - sipCurve * 0.24,
          0.8 + sipCurve * 0.33,
          0.54 - sipCurve * 0.06
        );
        this.waterProp.rotation.x = -sipCurve * 0.68;
        this.waterProp.rotation.z = sipCurve * 0.24;
        headRotX = -sipCurve * 0.24;
        this.mouthOpen = sipCurve * 0.45;
        ledIntensity = 1.2;
        break;
      }

      case 'idle':
      default: {
        if (this.mode === 'calm') {
          torsoY = 0.76 + Math.sin(t * 1.35) * 0.012;
          headRotX = Math.sin(t * 0.9) * 0.025;
          headRotY = Math.sin(t * 0.45) * 0.04;
        }
        break;
      }
    }

    const speed = 9.5;
    this.characterPivot.position.x = damp(this.characterPivot.position.x, charX, speed, dt);
    this.characterPivot.position.y = damp(this.characterPivot.position.y, charY, speed, dt);
    this.characterPivot.position.z = damp(this.characterPivot.position.z, charZ, speed, dt);
    this.characterPivot.rotation.y = damp(this.characterPivot.rotation.y, charRotY, speed, dt);
    this.characterPivot.scale.y = damp(this.characterPivot.scale.y, charScaleY, 12, dt);
    const curXZ = damp(this.characterPivot.scale.x, charScaleXZ, 12, dt);
    this.characterPivot.scale.x = curXZ;
    this.characterPivot.scale.z = curXZ;

    this.torsoPivot.position.y = damp(this.torsoPivot.position.y, torsoY, speed, dt);
    this.torsoPivot.rotation.x = damp(this.torsoPivot.rotation.x, torsoRotX, speed, dt);
    this.torsoPivot.rotation.y = damp(this.torsoPivot.rotation.y, torsoRotY, speed, dt);
    this.torsoPivot.rotation.z = damp(this.torsoPivot.rotation.z, torsoRotZ, speed, dt);

    this.neckPivot.rotation.x = damp(this.neckPivot.rotation.x, neckRotX, speed, dt);
    this.neckPivot.rotation.y = damp(this.neckPivot.rotation.y, neckRotY, speed, dt);

    this.headPivot.rotation.x = damp(this.headPivot.rotation.x, headRotX, speed, dt);
    this.headPivot.rotation.y = damp(this.headPivot.rotation.y, headRotY, speed, dt);
    this.headPivot.rotation.z = damp(this.headPivot.rotation.z, headRotZ, speed, dt);

    this.leftShoulderPivot.rotation.x = damp(this.leftShoulderPivot.rotation.x, lShoulderX, speed, dt);
    this.leftShoulderPivot.rotation.z = damp(this.leftShoulderPivot.rotation.z, lShoulderZ, speed, dt);
    this.leftElbowPivot.rotation.x = damp(this.leftElbowPivot.rotation.x, lElbowX, speed, dt);

    this.rightShoulderPivot.rotation.x = damp(
      this.rightShoulderPivot.rotation.x,
      rShoulderX,
      speed,
      dt
    );
    this.rightShoulderPivot.rotation.z = damp(
      this.rightShoulderPivot.rotation.z,
      rShoulderZ,
      speed,
      dt
    );
    this.rightElbowPivot.rotation.x = damp(this.rightElbowPivot.rotation.x, rElbowX, speed, dt);

    this.leftHipPivot.rotation.x = damp(this.leftHipPivot.rotation.x, lHipX, speed, dt);
    this.leftHipPivot.rotation.z = damp(this.leftHipPivot.rotation.z, lHipZ, speed, dt);
    this.leftFootPivot.rotation.x = damp(this.leftFootPivot.rotation.x, lFootX, speed, dt);

    this.rightHipPivot.rotation.x = damp(this.rightHipPivot.rotation.x, rHipX, speed, dt);
    this.rightHipPivot.rotation.z = damp(this.rightHipPivot.rotation.z, rHipZ, speed, dt);
    this.rightFootPivot.rotation.x = damp(this.rightFootPivot.rotation.x, rFootX, speed, dt);

    this.groundShadow.position.x = this.characterPivot.position.x;
    const airRatio = Math.max(0.42, 1 - this.characterPivot.position.y * 0.9);
    this.groundShadow.scale.setScalar(airRatio);
    (this.groundShadow.material as THREE.MeshBasicMaterial).opacity = 0.36 * airRatio;

    const speakingGlow = this.isSpeaking ? 0.35 + Math.abs(Math.sin(t * 14)) * 0.45 : 0;
    this.ledRingMat.emissiveIntensity = damp(
      this.ledRingMat.emissiveIntensity,
      ledIntensity + speakingGlow * 0.4,
      8,
      dt
    );
    this.coreGlowMat.emissiveIntensity = damp(
      this.coreGlowMat.emissiveIntensity,
      ledIntensity * 0.9 + speakingGlow,
      8,
      dt
    );
    this.visorGlassMat.emissiveIntensity = damp(
      this.visorGlassMat.emissiveIntensity,
      this.activeBehavior === 'sleep' ? 0.55 : 0.95,
      6,
      dt
    );

    this.lookX = damp(this.lookX, this.targetLookX, 7, dt);
    this.lookY = damp(this.lookY, this.targetLookY, 7, dt);
    const speakingPulse = this.isSpeaking ? Math.abs(Math.sin(t * 15)) : 0;

    this.faceRenderer.render(
      this.faceMood,
      blinkAmount,
      this.mouthOpen,
      this.lookX,
      this.lookY,
      speakingPulse,
      this.activeBehavior === 'sleep'
    );
  }

  private createRoundedRectShape(width: number, height: number, radius: number): THREE.Shape {
    const shape = new THREE.Shape();
    const x = -width / 2;
    const y = -height / 2;
    shape.moveTo(x + radius, y);
    shape.lineTo(x + width - radius, y);
    shape.quadraticCurveTo(x + width, y, x + width, y + radius);
    shape.lineTo(x + width, y + height - radius);
    shape.quadraticCurveTo(x + width, y + height, x + width - radius, y + height);
    shape.lineTo(x + radius, y + height);
    shape.quadraticCurveTo(x, y + height, x, y + height - radius);
    shape.lineTo(x, y + radius);
    shape.quadraticCurveTo(x, y, x + radius, y);
    return shape;
  }

  private createContactShadowTexture(): THREE.CanvasTexture {
    const canvas = document.createElement('canvas');
    canvas.width = 128;
    canvas.height = 128;
    const ctx = canvas.getContext('2d');
    if (ctx) {
      const grad = ctx.createRadialGradient(64, 64, 6, 64, 64, 60);
      grad.addColorStop(0, 'rgba(6, 24, 34, 0.85)');
      grad.addColorStop(0.5, 'rgba(6, 24, 34, 0.35)');
      grad.addColorStop(1, 'rgba(6, 24, 34, 0)');
      ctx.fillStyle = grad;
      ctx.fillRect(0, 0, 128, 128);
    }
    const tex = new THREE.CanvasTexture(canvas);
    tex.colorSpace = THREE.SRGBColorSpace;
    return tex;
  }

  private registerHitMesh<T extends THREE.Object3D>(mesh: T, zone: PetHitZone): T {
    mesh.userData.hitZone = zone;
    this.hitTargets.push(mesh);
    return mesh;
  }

  private trackGeo<T extends THREE.BufferGeometry>(geo: T): T {
    this.geometries.push(geo);
    return geo;
  }

  private trackMat<T extends THREE.Material>(mat: T): T {
    this.materials.push(mat);
    return mat;
  }

  dispose(): void {
    this.faceRenderer.dispose();
    for (const geo of this.geometries) geo.dispose();
    for (const mat of this.materials) mat.dispose();
    for (const tex of this.textures) tex.dispose();
    this.geometries.length = 0;
    this.materials.length = 0;
    this.textures.length = 0;
    this.hitTargets.length = 0;
    this.root.clear();
  }
}

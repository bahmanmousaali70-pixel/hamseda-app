import React, {useEffect, useRef, useState} from 'react';
import * as THREE from 'three';
import {RoomEnvironment} from 'three/examples/jsm/environments/RoomEnvironment.js';
import type {PetBehavior, PetHitZone, PetMode} from '../../services/petStateService';
import {RefighoPetModel} from './RefighoPetModel';

interface RefighoPetCanvasProps {
  mode: PetMode;
  behavior: PetBehavior;
  behaviorNonce: number;
  isSpeaking: boolean;
  onTapPet: (zone: PetHitZone) => void;
  onBehaviorSettled: (finishedBehavior: PetBehavior) => void;
}

export const RefighoPetCanvas: React.FC<RefighoPetCanvasProps> = ({
  mode,
  behavior,
  behaviorNonce,
  isSpeaking,
  onTapPet,
  onBehaviorSettled,
}) => {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const modelRef = useRef<RefighoPetModel | null>(null);
  const modeRef = useRef<PetMode>(mode);
  const behaviorRef = useRef<PetBehavior>(behavior);
  const behaviorNonceRef = useRef<number>(behaviorNonce);
  const lastDispatchedNonceRef = useRef<number>(behaviorNonce);
  const isSpeakingRef = useRef<boolean>(isSpeaking);
  const onTapRef = useRef(onTapPet);
  const onSettledRef = useRef(onBehaviorSettled);
  const [webglError, setWebglError] = useState(false);
  const [restoreEpoch, setRestoreEpoch] = useState(0);

  modeRef.current = mode;
  behaviorRef.current = behavior;
  behaviorNonceRef.current = behaviorNonce;
  isSpeakingRef.current = isSpeaking;
  onTapRef.current = onTapPet;
  onSettledRef.current = onBehaviorSettled;

  useEffect(() => {
    modelRef.current?.setMode(mode);
  }, [mode]);

  useEffect(() => {
    if (behaviorNonce === 0 || lastDispatchedNonceRef.current === behaviorNonce) return;
    lastDispatchedNonceRef.current = behaviorNonce;
    modelRef.current?.triggerBehavior(behaviorRef.current);
  }, [behaviorNonce]);

  useEffect(() => {
    modelRef.current?.setSpeaking(isSpeaking);
  }, [isSpeaking]);

  useEffect(() => {
    const container = containerRef.current;
    if (!container) return;

    let renderer: THREE.WebGLRenderer;
    try {
      renderer = new THREE.WebGLRenderer({
        antialias: true,
        alpha: true,
        powerPreference: 'default',
      });
    } catch {
      setWebglError(true);
      return;
    }

    const gl = renderer.getContext();
    if (!gl || gl.isContextLost()) {
      renderer.dispose();
      setWebglError(true);
      return;
    }

    let isSoftwareGl = false;
    try {
      const dbg = gl.getExtension('WEBGL_debug_renderer_info');
      const gpuName = dbg
        ? String(gl.getParameter(dbg.UNMASKED_RENDERER_WEBGL) || '')
        : String(gl.getParameter(gl.RENDERER) || '');
      isSoftwareGl = /SwiftShader|llvmpipe|Software Rasterizer/i.test(gpuName);
    } catch {
      isSoftwareGl = false;
    }

    const maxDpr = isSoftwareGl ? 1 : 1.5;
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, maxDpr));
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.04;
    renderer.domElement.style.width = '100%';
    renderer.domElement.style.height = '100%';
    renderer.domElement.style.display = 'block';
    renderer.domElement.style.touchAction = 'pan-y';
    container.replaceChildren(renderer.domElement);

    const scene = new THREE.Scene();

    const pmremGenerator = new THREE.PMREMGenerator(renderer);
    const roomEnvironment = new RoomEnvironment();
    const envTarget = pmremGenerator.fromScene(roomEnvironment, 0.04);
    scene.environment = envTarget.texture;
    roomEnvironment.dispose();
    pmremGenerator.dispose();

    const hemiLight = new THREE.HemisphereLight(0xf0fdfa, 0x334155, 0.65);
    scene.add(hemiLight);

    const keyLight = new THREE.DirectionalLight(0xfffbeb, 1.35);
    keyLight.position.set(2.4, 3.6, 3.2);
    scene.add(keyLight);

    const rimLight = new THREE.DirectionalLight(0x22d3ee, 0.72);
    rimLight.position.set(-2.6, 2.2, -2.8);
    scene.add(rimLight);

    const initialW = Math.max(1, container.clientWidth);
    const initialH = Math.max(1, container.clientHeight);
    const camera = new THREE.PerspectiveCamera(34, initialW / initialH, 0.1, 30);
    camera.position.set(0, 1.18, 3.45);
    camera.lookAt(0, 0.92, 0);
    renderer.setSize(initialW, initialH, false);

    const petModel = new RefighoPetModel((finished) => {
      onSettledRef.current(finished);
    });
    petModel.setMode(modeRef.current);
    petModel.setSpeaking(isSpeakingRef.current);
    if (behaviorRef.current !== 'idle') {
      petModel.triggerBehavior(behaviorRef.current);
    }
    lastDispatchedNonceRef.current = behaviorNonceRef.current;
    scene.add(petModel.root);
    modelRef.current = petModel;

    let targetYaw = 0;
    let currentYaw = 0;
    let targetPitch = 0;
    let currentPitch = 0;
    let isDragging = false;
    let dragDistance = 0;
    let pointerDownX = 0;
    let pointerDownY = 0;
    let activePointerId: number | null = null;

    const raycaster = new THREE.Raycaster();
    const pointerNdc = new THREE.Vector2();
    const lookTarget = new THREE.Vector3(0, 0.94, 0);

    let rafId = 0;
    let lastTickMs = performance.now();
    let lastRenderMs = lastTickMs;
    let disposed = false;
    let isContextLost = false;
    let restoreRequested = false;

    const stopLoop = () => {
      if (rafId !== 0) {
        cancelAnimationFrame(rafId);
        rafId = 0;
      }
    };

    const tick = (nowMs: number) => {
      if (disposed || isContextLost) {
        rafId = 0;
        return;
      }
      rafId = requestAnimationFrame(tick);

      if (document.hidden) {
        lastTickMs = nowMs;
        return;
      }

      const activePetBehavior = petModel.getActiveBehavior();
      const minFrameMs = isSoftwareGl
        ? 33
        : modeRef.current === 'sleep' && activePetBehavior === 'sleep'
          ? 50
          : modeRef.current === 'calm' && activePetBehavior === 'idle'
            ? 28
            : 12;

      if (minFrameMs > 0 && nowMs - lastRenderMs < minFrameMs) {
        return;
      }

      const dt = Math.min((nowMs - lastTickMs) / 1000, 0.08);
      lastTickMs = nowMs;
      lastRenderMs = nowMs;

      if (!isDragging) {
        targetYaw = THREE.MathUtils.damp(targetYaw, 0, 1.35, dt);
        targetPitch = THREE.MathUtils.damp(targetPitch, 0, 1.8, dt);
      }
      currentYaw = THREE.MathUtils.damp(currentYaw, targetYaw, 8, dt);
      currentPitch = THREE.MathUtils.damp(currentPitch, targetPitch, 8, dt);

      const radius = 3.45;
      camera.position.x = Math.sin(currentYaw) * radius;
      camera.position.z = Math.cos(currentYaw) * radius;
      camera.position.y = 1.18 + currentPitch * 0.9;
      camera.lookAt(lookTarget);

      petModel.update(dt);
      renderer.render(scene, camera);
    };

    const startLoop = () => {
      if (disposed || isContextLost || rafId !== 0) return;
      lastTickMs = performance.now();
      lastRenderMs = lastTickMs;
      rafId = requestAnimationFrame(tick);
    };

    const handlePointerDown = (e: PointerEvent) => {
      if (isContextLost || activePointerId !== null) return;
      activePointerId = e.pointerId;
      isDragging = true;
      dragDistance = 0;
      pointerDownX = e.clientX;
      pointerDownY = e.clientY;
    };

    const handlePointerMove = (e: PointerEvent) => {
      if (isContextLost || !isDragging || e.pointerId !== activePointerId) return;
      const dx = e.clientX - pointerDownX;
      const dy = e.clientY - pointerDownY;
      dragDistance += Math.hypot(dx, dy);
      pointerDownX = e.clientX;
      pointerDownY = e.clientY;
      targetYaw = THREE.MathUtils.clamp(targetYaw + dx * 0.0085, -1.05, 1.05);
      targetPitch = THREE.MathUtils.clamp(targetPitch + dy * 0.0045, -0.25, 0.35);
    };

    const handlePointerUp = (e: PointerEvent) => {
      if (e.pointerId !== activePointerId) return;
      const wasTap = dragDistance < 10;
      isDragging = false;
      activePointerId = null;

      if (!wasTap || isContextLost) return;

      const rect = renderer.domElement.getBoundingClientRect();
      if (rect.width <= 0 || rect.height <= 0) return;
      pointerNdc.x = ((e.clientX - rect.left) / rect.width) * 2 - 1;
      pointerNdc.y = -((e.clientY - rect.top) / rect.height) * 2 + 1;

      raycaster.setFromCamera(pointerNdc, camera);
      const hits = raycaster.intersectObjects(petModel.hitTargets, false);
      const hitZone = hits.length > 0
        ? ((hits[0].object.userData.hitZone as PetHitZone | undefined) ?? 'torso')
        : 'torso';
      onTapRef.current(hitZone);
    };

    const handlePointerCancel = () => {
      isDragging = false;
      activePointerId = null;
    };

    const canvasEl = renderer.domElement;
    canvasEl.addEventListener('pointerdown', handlePointerDown);
    window.addEventListener('pointermove', handlePointerMove, {passive: true});
    window.addEventListener('pointerup', handlePointerUp);
    window.addEventListener('pointercancel', handlePointerCancel);

    const onContextLost = (event: Event) => {
      event.preventDefault();
      if (disposed) return;
      isContextLost = true;
      isDragging = false;
      activePointerId = null;
      stopLoop();
      setWebglError(true);
    };

    const onContextRestored = () => {
      if (disposed || restoreRequested) return;
      restoreRequested = true;
      isContextLost = false;
      setWebglError(false);
      setRestoreEpoch((epoch) => epoch + 1);
    };

    canvasEl.addEventListener('webglcontextlost', onContextLost);
    canvasEl.addEventListener('webglcontextrestored', onContextRestored);

    const resizeObserver = new ResizeObserver((entries) => {
      if (disposed || isContextLost) return;
      for (const entry of entries) {
        const width = Math.max(1, Math.floor(entry.contentRect.width));
        const height = Math.max(1, Math.floor(entry.contentRect.height));
        camera.aspect = width / height;
        camera.updateProjectionMatrix();
        renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, maxDpr));
        renderer.setSize(width, height, false);
      }
    });
    resizeObserver.observe(container);

    const handleVisibility = () => {
      if (!document.hidden && !isContextLost) {
        lastTickMs = performance.now();
      }
    };
    document.addEventListener('visibilitychange', handleVisibility);

    setWebglError(false);
    startLoop();

    return () => {
      disposed = true;
      stopLoop();
      document.removeEventListener('visibilitychange', handleVisibility);
      resizeObserver.disconnect();
      canvasEl.removeEventListener('pointerdown', handlePointerDown);
      window.removeEventListener('pointermove', handlePointerMove);
      window.removeEventListener('pointerup', handlePointerUp);
      window.removeEventListener('pointercancel', handlePointerCancel);
      canvasEl.removeEventListener('webglcontextlost', onContextLost);
      canvasEl.removeEventListener('webglcontextrestored', onContextRestored);

      modelRef.current = null;
      petModel.dispose();
      scene.environment = null;
      scene.clear();
      envTarget.dispose();
      renderer.dispose();
      if (canvasEl.parentNode === container) {
        container.removeChild(canvasEl);
      }
    };
  }, [restoreEpoch]);

  return (
    <div className="relative w-full h-full">
      <div
        ref={containerRef}
        className={
          webglError
            ? 'w-full h-full opacity-0 pointer-events-none'
            : 'relative w-full h-full select-none cursor-grab active:cursor-grabbing'
        }
        aria-label="شخصیت سه‌بعدی تعاملی پت رفیقو"
        aria-hidden={webglError}
      />

      {webglError && (
        <div className="absolute inset-0 flex flex-col items-center justify-center p-6 text-center rounded-3xl bg-[var(--luxury-subtle)] border border-[var(--luxury-border)]">
          <div className="w-16 h-16 rounded-2xl bg-cyan-500/15 border border-cyan-500/35 flex items-center justify-center text-cyan-600 dark:text-cyan-300 font-extrabold text-xl mb-3">
            رفیقو
          </div>
          <p className="text-sm font-bold text-slate-800 dark:text-slate-100">
            نمایش سه‌بعدی در این مرورگر موقتاً غیرفعال شد
          </p>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
            شتاب‌دهنده گرافیکی WebGL در دسترس نبود، اما دکمه‌های تعامل و صدای رفیقو فعال هستند.
          </p>
        </div>
      )}
    </div>
  );
};

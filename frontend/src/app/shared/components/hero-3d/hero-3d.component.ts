import {
  AfterViewInit,
  ChangeDetectionStrategy,
  Component,
  ElementRef,
  NgZone,
  OnDestroy,
  PLATFORM_ID,
  ViewChild,
  inject,
  input,
} from '@angular/core';
import { isPlatformBrowser } from '@angular/common';
import * as THREE from 'three';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import gsap from 'gsap';

export type Hero3dVariant = 'knot' | 'crystal' | 'orb';
export type Hero3dPlacement = 'inline' | 'background';

/**
 * Interactive 3D centrepiece: an iridescent sculpture wrapped in orbit rings,
 * with floating crystals and coloured lights. Follows the pointer and can be dragged.
 */
@Component({
  selector: 'app-hero-3d',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `<canvas #canvas class="hero3d-canvas" aria-hidden="true"></canvas>`,
  styles: [
    `
      :host {
        display: block;
        position: relative;
        width: 100%;
        height: 100%;
        min-height: 280px;
        touch-action: pan-y;
        cursor: grab;
      }
      :host(:active) {
        cursor: grabbing;
      }
      .hero3d-canvas {
        position: absolute;
        inset: 0;
        width: 100%;
        height: 100%;
        display: block;
      }
    `,
  ],
})
export class Hero3dComponent implements AfterViewInit, OnDestroy {
  readonly variant = input<Hero3dVariant>('knot');
  /** 'background': fills the screen and sits beside the form (left on desktop, top on phones). */
  readonly placement = input<Hero3dPlacement>('inline');
  /** Background mode: which side of a wide screen the sculpture sits on. */
  readonly side = input<'left' | 'right' | 'center'>('left');
  /** Background mode: size of the composition. */
  readonly sceneScale = input(0.82);
  /** Background mode on narrow screens: vertical offset as a fraction of the visible height (0 = centred). */
  readonly narrowOffsetY = input(0.27);
  /** Background mode on wide screens: exact [x, y] position as fractions of the visible width/height (overrides side). */
  readonly wideOffset = input<[number, number] | null>(null);

  @ViewChild('canvas', { static: true })
  private readonly canvasRef!: ElementRef<HTMLCanvasElement>;

  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);
  private readonly ngZone = inject(NgZone);
  private readonly isBrowser = isPlatformBrowser(inject(PLATFORM_ID));

  private renderer?: THREE.WebGLRenderer;
  private scene?: THREE.Scene;
  private camera?: THREE.PerspectiveCamera;
  private root = new THREE.Group();
  /** Outer group used to size the composition per layout (root is animated by GSAP). */
  private stage = new THREE.Group();
  private core?: THREE.Mesh;
  private shell?: THREE.Mesh;
  private rings: THREE.Group[] = [];
  private floaters: Array<{ mesh: THREE.Mesh; base: THREE.Vector3; speed: number; phase: number }> = [];
  private lights: THREE.PointLight[] = [];
  /** Shared time uniform for the morphing orb shader. */
  private readonly orbTime = { value: 0 };
  private frameId = 0;
  private resizeObserver?: ResizeObserver;
  private readonly clock = new THREE.Clock();
  private readonly pointer = new THREE.Vector2();
  private dragging = false;
  private dragStartX = 0;
  private dragRotation = 0;
  private dragVelocity = 0;
  private reducedMotion = false;
  private visible = true;
  private baseX = 0;
  private baseY = 0;
  private intersection?: IntersectionObserver;

  private readonly onPointerMove = (e: PointerEvent) => {
    this.pointer.set((e.clientX / window.innerWidth) * 2 - 1, -((e.clientY / window.innerHeight) * 2 - 1));
    if (this.dragging) {
      const dx = e.clientX - this.dragStartX;
      this.dragStartX = e.clientX;
      this.dragVelocity = dx * 0.008;
      this.dragRotation += this.dragVelocity;
    }
  };
  private readonly onPointerDown = (e: PointerEvent) => {
    this.dragging = true;
    this.dragStartX = e.clientX;
  };
  private readonly onPointerUp = () => (this.dragging = false);

  ngAfterViewInit(): void {
    if (!this.isBrowser) return;
    this.reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    this.ngZone.runOutsideAngular(() => {
      try {
        this.init();
      } catch {
        return;
      }
      const el = this.host.nativeElement;
      el.addEventListener('pointerdown', this.onPointerDown);
      window.addEventListener('pointermove', this.onPointerMove, { passive: true });
      window.addEventListener('pointerup', this.onPointerUp);
      this.resizeObserver = new ResizeObserver(() => this.resize());
      this.resizeObserver.observe(el);
      this.intersection = new IntersectionObserver(([entry]) => {
        this.visible = entry.isIntersecting;
        if (this.visible && !this.frameId && !this.reducedMotion) this.loop();
      });
      this.intersection.observe(el);
      this.resize();
      this.intro();
      if (this.reducedMotion) this.render(1.5);
      else this.loop();
    });
  }

  private init(): void {
    const canvas = this.canvasRef.nativeElement;
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.15;
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;

    this.scene = new THREE.Scene();
    const pmrem = new THREE.PMREMGenerator(this.renderer);
    this.scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
    pmrem.dispose();

    this.camera = new THREE.PerspectiveCamera(35, 1, 0.1, 100);
    this.camera.position.set(0, 0, 9);
    this.stage.add(this.root);
    this.scene.add(this.stage);

    // Coloured key lights that orbit the sculpture for moving reflections.
    const lightColors = ['#8b5cf6', '#22d3ee', '#f472b6'];
    lightColors.forEach((c) => {
      const l = new THREE.PointLight(c, 40, 20, 1.6);
      this.lights.push(l);
      this.scene!.add(l);
    });
    this.scene.add(new THREE.AmbientLight('#6366f1', 0.25));

    const sculptureMat = new THREE.MeshPhysicalMaterial({
      color: '#c4b5fd',
      metalness: 0.55,
      roughness: 0.14,
      clearcoat: 1,
      clearcoatRoughness: 0.08,
      iridescence: 1,
      iridescenceIOR: 1.6,
      iridescenceThicknessRange: [180, 820],
      envMapIntensity: 1.4,
    });

    if (this.variant() === 'orb') {
      this.core = new THREE.Mesh(new THREE.SphereGeometry(1.45, 192, 192), this.makeOrbMaterial(sculptureMat));
    } else if (this.variant() === 'crystal') {
      this.core = new THREE.Mesh(new THREE.IcosahedronGeometry(1.35, 0), sculptureMat);
      this.core.geometry.computeVertexNormals();
      const shellGeo = new THREE.IcosahedronGeometry(1.95, 1);
      this.shell = new THREE.Mesh(
        shellGeo,
        new THREE.MeshBasicMaterial({ color: '#67e8f9', wireframe: true, transparent: true, opacity: 0.22 })
      );
      this.root.add(this.shell);
    } else {
      this.core = new THREE.Mesh(new THREE.TorusKnotGeometry(1.05, 0.34, 260, 40, 2, 3), sculptureMat);
    }
    this.root.add(this.core);

    // Inner glow sprite behind the sculpture.
    const glowTex = this.makeGlowTexture();
    const glow = new THREE.Sprite(
      new THREE.SpriteMaterial({ map: glowTex, color: '#7c3aed', transparent: true, opacity: 0.85, depthWrite: false, blending: THREE.AdditiveBlending })
    );
    glow.scale.setScalar(7.5);
    glow.position.z = -1.5;
    this.root.add(glow);

    // Orbit rings with glowing nodes.
    const ringSpecs = [
      { r: 2.55, tilt: [1.2, 0.2], color: '#a78bfa', nodes: 3 },
      { r: 3.05, tilt: [0.5, -0.9], color: '#22d3ee', nodes: 2 },
      { r: 3.5, tilt: [1.75, 0.6], color: '#f472b6', nodes: 1 },
    ];
    ringSpecs.forEach((s) => {
      const g = new THREE.Group();
      const ring = new THREE.Mesh(
        new THREE.TorusGeometry(s.r, 0.008, 8, 220),
        new THREE.MeshBasicMaterial({ color: s.color, transparent: true, opacity: 0.55 })
      );
      g.add(ring);
      for (let i = 0; i < s.nodes; i++) {
        const a = (i / s.nodes) * Math.PI * 2;
        const node = new THREE.Mesh(new THREE.SphereGeometry(0.065, 16, 16), new THREE.MeshBasicMaterial({ color: s.color }));
        node.position.set(Math.cos(a) * s.r, Math.sin(a) * s.r, 0);
        const halo = new THREE.Sprite(
          new THREE.SpriteMaterial({ map: glowTex, color: s.color, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending })
        );
        halo.scale.setScalar(0.7);
        node.add(halo);
        g.add(node);
      }
      g.rotation.set(s.tilt[0], s.tilt[1], 0);
      this.rings.push(g);
      this.root.add(g);
    });

    // Floating crystals.
    const floaterGeos = [
      new THREE.OctahedronGeometry(0.22, 0),
      new THREE.TetrahedronGeometry(0.2, 0),
      new THREE.IcosahedronGeometry(0.16, 0),
      new THREE.BoxGeometry(0.22, 0.22, 0.22),
    ];
    const floaterMat = new THREE.MeshPhysicalMaterial({
      color: '#e0e7ff',
      metalness: 0.3,
      roughness: 0.2,
      iridescence: 1,
      clearcoat: 1,
      envMapIntensity: 1.2,
    });
    for (let i = 0; i < 14; i++) {
      const m = new THREE.Mesh(floaterGeos[i % floaterGeos.length], floaterMat);
      const a = (i / 14) * Math.PI * 2 + Math.random() * 0.4;
      const rad = 3.3 + Math.random() * 1.6;
      const base = new THREE.Vector3(Math.cos(a) * rad, (Math.random() - 0.5) * 4.2, Math.sin(a) * rad * 0.6 - 0.5);
      m.position.copy(base);
      m.scale.setScalar(0.6 + Math.random() * 0.9);
      m.rotation.set(Math.random() * 3, Math.random() * 3, 0);
      this.floaters.push({ mesh: m, base, speed: 0.4 + Math.random() * 0.6, phase: Math.random() * 10 });
      this.root.add(m);
    }
  }

  /** Liquid-glass orb: the iridescent material with a slow, noise-driven surface morph. */
  private makeOrbMaterial(base: THREE.MeshPhysicalMaterial): THREE.MeshPhysicalMaterial {
    const mat = base.clone();
    mat.color.set('#a78bfa');
    mat.metalness = 0.85;
    mat.roughness = 0.1;
    mat.iridescenceThicknessRange = [260, 900];
    mat.envMapIntensity = 1.8;
    mat.onBeforeCompile = (shader) => {
      shader.uniforms['uTime'] = this.orbTime;
      shader.vertexShader = shader.vertexShader
        .replace(
          '#include <common>',
          `#include <common>
          uniform float uTime;
          float orbDisp(vec3 p) {
            float t = uTime * 0.55;
            return 0.12 * sin(p.x * 1.6 + t) * sin(p.y * 1.8 + t * 0.8) * sin(p.z * 1.5 + t * 1.1)
                 + 0.045 * sin(p.x * 3.2 + p.y * 2.4 - t * 1.3)
                 + 0.02 * sin(p.z * 4.6 - p.x * 2.1 + t * 1.7);
          }
          vec3 orbPoint(vec3 p) { return p + normalize(p) * orbDisp(p); }`
        )
        .replace(
          '#include <beginnormal_vertex>',
          `vec3 orbN = normalize(position);
          vec3 orbT = normalize(cross(orbN, abs(orbN.y) < 0.99 ? vec3(0.0, 1.0, 0.0) : vec3(1.0, 0.0, 0.0)));
          vec3 orbB = cross(orbN, orbT);
          float orbR = length(position);
          vec3 orbP0 = orbPoint(position);
          vec3 orbP1 = orbPoint(normalize(position + orbT * 0.01) * orbR);
          vec3 orbP2 = orbPoint(normalize(position + orbB * 0.01) * orbR);
          vec3 objectNormal = normalize(cross(orbP1 - orbP0, orbP2 - orbP0));
          #ifdef USE_TANGENT
            vec3 objectTangent = vec3(tangent.xyz);
          #endif`
        )
        .replace('#include <begin_vertex>', 'vec3 transformed = orbPoint(position);');
    };
    return mat;
  }

  private makeGlowTexture(): THREE.Texture {
    const c = document.createElement('canvas');
    c.width = c.height = 128;
    const ctx = c.getContext('2d')!;
    const g = ctx.createRadialGradient(64, 64, 0, 64, 64, 64);
    g.addColorStop(0, 'rgba(255,255,255,1)');
    g.addColorStop(0.25, 'rgba(255,255,255,0.45)');
    g.addColorStop(1, 'rgba(255,255,255,0)');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, 128, 128);
    const tex = new THREE.CanvasTexture(c);
    tex.colorSpace = THREE.SRGBColorSpace;
    return tex;
  }

  private intro(): void {
    this.root.position.set(this.baseX, this.baseY, 0);
    if (this.reducedMotion) return;
    this.root.scale.setScalar(0.4);
    this.root.rotation.y = -1.2;
    gsap.to(this.root.scale, { x: 1, y: 1, z: 1, duration: 1.8, ease: 'expo.out', delay: 0.1 });
    gsap.to(this.root.rotation, { y: 0, duration: 2.2, ease: 'expo.out', delay: 0.1 });
    this.rings.forEach((r, i) => {
      r.scale.setScalar(0.01);
      gsap.to(r.scale, { x: 1, y: 1, z: 1, duration: 1.6, ease: 'back.out(1.6)', delay: 0.35 + i * 0.15 });
    });
  }

  private resize(): void {
    if (!this.renderer || !this.camera) return;
    const { clientWidth: w, clientHeight: h } = this.host.nativeElement;
    if (!w || !h) return;
    this.renderer.setSize(w, h, false);
    this.camera.aspect = w / h;
    const aspect = w / h;
    if (this.placement() === 'background') {
      // Full-screen: sit in the free space beside (desktop) or above (phone) the form.
      const wide = aspect > 1.05;
      this.camera.position.z = wide ? 12 : 17;
      const visH = 2 * this.camera.position.z * Math.tan(THREE.MathUtils.degToRad(this.camera.fov / 2));
      const visW = visH * aspect;
      const k = wide ? this.sceneScale() : this.sceneScale() * 0.98;
      this.stage.scale.setScalar(k);
      const custom = this.wideOffset();
      const sideX = custom ? custom[0] : { left: -0.24, right: 0.2, center: 0 }[this.side()];
      const wideY = custom ? visH * custom[1] : 0.35;
      // root lives inside the scaled stage, so convert screen offsets into stage units.
      this.baseX = (wide ? visW * sideX : 0) / k;
      this.baseY = (wide ? wideY : visH * this.narrowOffsetY()) / k;
    } else {
      // Pull the camera back on narrow containers so the rings stay in frame.
      this.camera.position.z = aspect < 0.9 ? 13.5 : 11.5;
    }
    this.camera.updateProjectionMatrix();
    if (this.reducedMotion) this.render(1.5);
  }

  private render(t: number): void {
    if (!this.renderer || !this.scene || !this.camera || !this.core) return;

    if (!this.dragging) {
      this.dragVelocity *= 0.95;
      this.dragRotation += this.dragVelocity;
    }

    this.orbTime.value = t;
    this.core.rotation.x = t * 0.18;
    this.core.rotation.y = t * 0.26 + this.dragRotation;
    if (this.shell) {
      this.shell.rotation.y = -t * 0.12 - this.dragRotation * 0.5;
      this.shell.rotation.z = t * 0.07;
    }
    this.rings.forEach((r, i) => (r.rotation.z = t * (0.12 + i * 0.07) * (i % 2 ? -1 : 1)));

    this.floaters.forEach((f) => {
      f.mesh.position.y = f.base.y + Math.sin(t * f.speed + f.phase) * 0.28;
      f.mesh.rotation.x += 0.004 * f.speed;
      f.mesh.rotation.y += 0.006 * f.speed;
    });

    this.lights.forEach((l, i) => {
      const a = t * 0.5 + (i * Math.PI * 2) / 3;
      l.position.set(Math.cos(a) * 4.5, Math.sin(a * 1.3) * 2.5, Math.sin(a) * 4.5 + 1.5);
    });

    // Gentle pointer parallax on the whole composition.
    this.root.rotation.x += (this.pointer.y * 0.25 - this.root.rotation.x) * 0.05;
    this.root.position.x += (this.baseX + this.pointer.x * 0.3 - this.root.position.x) * 0.05;
    this.root.position.y = this.baseY + Math.sin(t * 0.8) * 0.1;

    this.renderer.render(this.scene, this.camera);
  }

  private loop = (): void => {
    if (!this.visible) {
      this.frameId = 0;
      return;
    }
    this.frameId = requestAnimationFrame(this.loop);
    this.render(this.clock.getElapsedTime());
  };

  ngOnDestroy(): void {
    if (!this.isBrowser) return;
    cancelAnimationFrame(this.frameId);
    this.host.nativeElement.removeEventListener('pointerdown', this.onPointerDown);
    window.removeEventListener('pointermove', this.onPointerMove);
    window.removeEventListener('pointerup', this.onPointerUp);
    this.resizeObserver?.disconnect();
    this.intersection?.disconnect();
    gsap.killTweensOf(this.root.scale);
    gsap.killTweensOf(this.root.rotation);
    this.rings.forEach((r) => gsap.killTweensOf(r.scale));
    this.scene?.traverse((o) => {
      const m = o as THREE.Mesh;
      m.geometry?.dispose();
      const mat = m.material as THREE.Material | THREE.Material[] | undefined;
      if (Array.isArray(mat)) mat.forEach((x) => x.dispose());
      else mat?.dispose();
    });
    this.scene?.environment?.dispose();
    this.renderer?.dispose();
  }
}

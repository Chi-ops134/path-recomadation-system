import {
  AfterViewInit,
  Component,
  ElementRef,
  Inject,
  NgZone,
  OnDestroy,
  PLATFORM_ID,
  ViewChild,
  signal,
} from '@angular/core';
import { CommonModule, isPlatformBrowser } from '@angular/common';
import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';

@Component({
  selector: 'app-robot-scene',
  standalone: true,
  imports: [CommonModule],
  templateUrl: './robot-scene.component.html',
  styleUrl: './robot-scene.component.scss',
})
export class RobotSceneComponent implements AfterViewInit, OnDestroy {
  @ViewChild('robotCanvas', { static: false })
  canvasRef?: ElementRef<HTMLCanvasElement>;

  readonly modelLoaded = signal(false);
  readonly useStaticFallback = signal(false);
  readonly reducedMotion = signal(false);

  private renderer?: THREE.WebGLRenderer;
  private scene?: THREE.Scene;
  private camera?: THREE.PerspectiveCamera;
  private robotGroup?: THREE.Object3D;
  private headBone?: THREE.Object3D;
  private frameId = 0;
  private resizeObserver?: ResizeObserver;
  private mouseX = 0;
  private mouseY = 0;
  private isDestroyed = false;

  private readonly onPointerMoveBound = (e: PointerEvent) => {
    if (!this.isBrowser) return;
    const nx = (e.clientX / window.innerWidth) * 2 - 1;
    const ny = (e.clientY / window.innerHeight) * 2 - 1;
    this.mouseX = THREE.MathUtils.clamp(nx, -1, 1);
    this.mouseY = THREE.MathUtils.clamp(ny, -1, 1);
  };

  private readonly onWindowResizeBound = () => this.updateSize();
  private readonly isBrowser: boolean;

  constructor(
    private readonly ngZone: NgZone,
    @Inject(PLATFORM_ID) platformId: object
  ) {
    this.isBrowser = isPlatformBrowser(platformId);
  }

  ngAfterViewInit(): void {
    if (!this.isBrowser) {
      this.useStaticFallback.set(true);
      return;
    }

    const prefersReduced =
      typeof window.matchMedia === 'function' &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    if (prefersReduced) {
      this.reducedMotion.set(true);
      this.useStaticFallback.set(true);
      return;
    }

    const canvas = this.canvasRef?.nativeElement;
    if (!canvas || !this.supportsWebGL(canvas)) {
      this.useStaticFallback.set(true);
      return;
    }

    this.initScene(canvas);
  }

  private supportsWebGL(canvas: HTMLCanvasElement): boolean {
    try {
      const testCanvas = document.createElement('canvas');
      return !!(
        testCanvas.getContext('webgl2') ||
        testCanvas.getContext('webgl') ||
        testCanvas.getContext('experimental-webgl')
      );
    } catch {
      return false;
    }
  }

  private initScene(canvas: HTMLCanvasElement): void {
    const width = canvas.clientWidth || 380;
    const height = canvas.clientHeight || 420;

    const scene = new THREE.Scene();
    this.scene = scene;

    const camera = new THREE.PerspectiveCamera(36, width / height, 0.1, 100);
    camera.position.set(0, 0.35, 4.4);
    this.camera = camera;

    const renderer = new THREE.WebGLRenderer({
      canvas,
      alpha: true,
      antialias: true,
      powerPreference: 'high-performance',
    });
    renderer.setClearColor(0x000000, 0);
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    renderer.setSize(width, height, false);
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer = renderer;

    // Lights: soft ambient, hemisphere fill, purple point, blue point, white key light
    const ambient = new THREE.AmbientLight(0xe4dfff, 1.35);
    scene.add(ambient);

    const hemi = new THREE.HemisphereLight(0xf3e8ff, 0x1e1b4b, 1.1);
    scene.add(hemi);

    const keyLight = new THREE.DirectionalLight(0xffffff, 2.4);
    keyLight.position.set(2.5, 4, 4.5);
    scene.add(keyLight);

    const purpleLight = new THREE.PointLight(0x7c3aed, 8, 16);
    purpleLight.position.set(-2.4, 1.2, 2.4);
    scene.add(purpleLight);

    const blueLight = new THREE.PointLight(0x38bdf8, 7, 16);
    blueLight.position.set(2.4, -1.0, 2.6);
    scene.add(blueLight);

    // Load GLTF model
    const loader = new GLTFLoader();
    loader.load(
      '/assets/models/robot.glb',
      (gltf) => {
        if (this.isDestroyed) return;
        const model = gltf.scene;

        // Auto-center and scale model nicely
        const box = new THREE.Box3().setFromObject(model);
        const size = box.getSize(new THREE.Vector3());
        const center = box.getCenter(new THREE.Vector3());
        const maxAxis = Math.max(size.x, size.y, size.z) || 1;
        const targetScale = 2.55 / maxAxis;
        model.scale.setScalar(targetScale);
        model.position.set(
          -center.x * targetScale,
          -center.y * targetScale - 0.04,
          -center.z * targetScale
        );

        const pivot = new THREE.Group();
        pivot.add(model);
        scene.add(pivot);
        this.robotGroup = pivot;
        this.headBone = model.getObjectByName('RobotHead') ?? undefined;

        this.ngZone.run(() => {
          this.modelLoaded.set(true);
        });
        this.updateSize();
        this.startRenderLoop();
      },
      undefined,
      () => {
        if (!this.isDestroyed) {
          this.ngZone.run(() => {
            this.useStaticFallback.set(true);
          });
        }
      }
    );

    window.addEventListener('pointermove', this.onPointerMoveBound, { passive: true });
    window.addEventListener('resize', this.onWindowResizeBound, { passive: true });

    if (typeof ResizeObserver !== 'undefined' && canvas.parentElement) {
      this.resizeObserver = new ResizeObserver(() => this.updateSize());
      this.resizeObserver.observe(canvas.parentElement);
    }
  }

  private updateSize(): void {
    const canvas = this.canvasRef?.nativeElement;
    if (!canvas || !this.renderer || !this.camera) return;
    const parent = canvas.parentElement;
    const width = parent?.clientWidth || canvas.clientWidth || 380;
    const height = parent?.clientHeight || canvas.clientHeight || 420;
    if (width <= 0 || height <= 0) return;

    this.camera.aspect = width / height;
    this.camera.updateProjectionMatrix();
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    this.renderer.setSize(width, height, false);
  }

  private startRenderLoop(): void {
    const clock = new THREE.Clock();
    this.ngZone.runOutsideAngular(() => {
      const render = () => {
        if (this.isDestroyed) return;
        this.frameId = requestAnimationFrame(render);
        const elapsed = clock.getElapsedTime();

        if (this.robotGroup) {
          // Gentle hover float
          this.robotGroup.position.y = Math.sin(elapsed * 1.8) * 0.1;
          // Subtle overall tilt toward pointer
          const targetBodyY = this.mouseX * 0.28 - 0.14;
          this.robotGroup.rotation.y += (targetBodyY - this.robotGroup.rotation.y) * 0.06;
        }

        if (this.headBone) {
          const targetHeadY = this.mouseX * 0.35;
          const targetHeadX = this.mouseY * 0.2;
          this.headBone.rotation.y += (targetHeadY - this.headBone.rotation.y) * 0.09;
          this.headBone.rotation.x += (targetHeadX - this.headBone.rotation.x) * 0.09;
        }

        this.renderer?.render(this.scene!, this.camera!);
      };
      render();
    });
  }

  ngOnDestroy(): void {
    this.isDestroyed = true;
    if (this.frameId) {
      cancelAnimationFrame(this.frameId);
    }
    if (this.isBrowser) {
      window.removeEventListener('pointermove', this.onPointerMoveBound);
      window.removeEventListener('resize', this.onWindowResizeBound);
    }
    this.resizeObserver?.disconnect();

    if (this.scene) {
      this.scene.traverse((obj) => {
        if (obj instanceof THREE.Mesh) {
          obj.geometry?.dispose();
          if (Array.isArray(obj.material)) {
            obj.material.forEach((m) => m.dispose());
          } else {
            obj.material?.dispose();
          }
        }
      });
    }
    this.renderer?.dispose();
  }
}

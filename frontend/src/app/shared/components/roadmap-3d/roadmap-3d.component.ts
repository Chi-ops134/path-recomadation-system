import {
  AfterViewInit,
  Component,
  ElementRef,
  EventEmitter,
  Inject,
  Input,
  NgZone,
  OnChanges,
  OnDestroy,
  Output,
  PLATFORM_ID,
  SimpleChanges,
  ViewChild,
  signal,
} from '@angular/core';
import { CommonModule, isPlatformBrowser } from '@angular/common';
import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { RoadmapNode3D } from '../../../core/models/learning-path.model';

@Component({
  selector: 'app-roadmap-3d',
  standalone: true,
  imports: [CommonModule],
  templateUrl: './roadmap-3d.component.html',
  styleUrl: './roadmap-3d.component.scss',
})
export class Roadmap3dComponent implements AfterViewInit, OnChanges, OnDestroy {
  @ViewChild('roadmapCanvas', { static: false })
  canvasRef?: ElementRef<HTMLCanvasElement>;

  @Input() nodes: RoadmapNode3D[] = [
    {
      id: 'step-1',
      step: 1,
      title: 'Foundations',
      courseName: 'HTML, Modern CSS & Git Essentials',
      duration: '2 weeks',
      state: 'done',
      summary: 'Master semantic layouts, responsive Flexbox/Grid, and clean Git workflows.',
      topics: ['Semantic HTML5', 'Grid & Flexbox', 'Git Branching'],
    },
    {
      id: 'step-2',
      step: 2,
      title: 'Core Logic',
      courseName: 'TypeScript & Interactive DOM Systems',
      duration: '3 weeks',
      state: 'done',
      summary: 'Build strongly typed async interfaces, state machines, and REST integrations.',
      topics: ['TypeScript Types', 'Async/Await', 'REST APIs'],
    },
    {
      id: 'step-3',
      step: 3,
      title: '3D & Frameworks',
      courseName: 'Angular Standalone + Three.js WebGL',
      duration: '3 weeks',
      state: 'current',
      summary: 'Combine reactive Angular signals with hardware-accelerated Three.js scenes.',
      topics: ['Angular Signals', 'Three.js Meshes', 'Shaders & Lighting'],
    },
    {
      id: 'step-4',
      step: 4,
      title: 'Backend Scale',
      courseName: 'Django REST, Redis Caching & Auth',
      duration: '2 weeks',
      state: 'locked',
      summary: 'Ship secure JWT authentication, rate limiting, and Redis-cached endpoints.',
      topics: ['JWT Rotation', 'Redis Cache', 'Rate Limiting'],
    },
    {
      id: 'step-5',
      step: 5,
      title: 'Production',
      courseName: 'Testing, CI/CD & Cloud Deployment',
      duration: '2 weeks',
      state: 'locked',
      summary: 'Automate tests via GitHub Actions and deploy behind HTTPS & CDN.',
      topics: ['Unit & API Tests', 'GitHub Actions', 'Zero-Downtime Deploy'],
    },
  ];

  @Output() startCourse = new EventEmitter<RoadmapNode3D>();

  readonly selectedNode = signal<RoadmapNode3D | null>(null);
  readonly webglSupported = signal(true);
  readonly hoveredId = signal<string | null>(null);

  private renderer?: THREE.WebGLRenderer;
  private scene?: THREE.Scene;
  private camera?: THREE.PerspectiveCamera;
  private controls?: OrbitControls;
  private raycaster = new THREE.Raycaster();
  private pointer = new THREE.Vector2();
  private nodeMeshes: THREE.Mesh[] = [];
  private currentHalo?: THREE.Mesh;
  private frameId = 0;
  private resizeObserver?: ResizeObserver;
  private isDestroyed = false;
  private pointerDownPos = { x: 0, y: 0 };

  private readonly isBrowser: boolean;

  constructor(
    private readonly ngZone: NgZone,
    @Inject(PLATFORM_ID) platformId: object
  ) {
    this.isBrowser = isPlatformBrowser(platformId);
  }

  ngAfterViewInit(): void {
    const active =
      this.nodes.find((n) => n.state === 'current') ?? this.nodes[0] ?? null;
    this.selectedNode.set(active);

    if (!this.isBrowser) {
      this.webglSupported.set(false);
      return;
    }

    const canvas = this.canvasRef?.nativeElement;
    if (!canvas || !this.checkWebGL()) {
      this.webglSupported.set(false);
      return;
    }

    this.initScene(canvas);
  }

  ngOnChanges(changes: SimpleChanges): void {
    if (changes['nodes'] && !changes['nodes'].firstChange) {
      const active =
        this.nodes.find((n) => n.state === 'current') ?? this.nodes[0] ?? null;
      this.selectedNode.set(active);
      if (this.scene) {
        this.rebuildNodes();
      }
    }
  }

  selectNode(node: RoadmapNode3D): void {
    this.selectedNode.set(node);
  }

  onStartClick(): void {
    const node = this.selectedNode();
    if (node) {
      this.startCourse.emit(node);
    }
  }

  private checkWebGL(): boolean {
    try {
      const c = document.createElement('canvas');
      return !!(c.getContext('webgl2') || c.getContext('webgl'));
    } catch {
      return false;
    }
  }

  private initScene(canvas: HTMLCanvasElement): void {
    const width = canvas.clientWidth || 640;
    const height = canvas.clientHeight || 400;

    const scene = new THREE.Scene();
    this.scene = scene;

    const camera = new THREE.PerspectiveCamera(42, width / height, 0.1, 100);
    camera.position.set(0, 2.2, 8.6);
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
    this.renderer = renderer;

    const controls = new OrbitControls(camera, canvas);
    controls.enableDamping = true;
    controls.dampingFactor = 0.07;
    controls.enableZoom = false;
    controls.enablePan = false;
    controls.minPolarAngle = Math.PI * 0.25;
    controls.maxPolarAngle = Math.PI * 0.68;
    this.controls = controls;

    // Lighting
    scene.add(new THREE.AmbientLight(0xdcd6ff, 1.0));
    const purpleLight = new THREE.PointLight(0x7c3aed, 12, 22);
    purpleLight.position.set(-4, 3, 4);
    scene.add(purpleLight);
    const blueLight = new THREE.PointLight(0x38bdf8, 10, 22);
    blueLight.position.set(4, -2, 4);
    scene.add(blueLight);

    // Subtle floating star particles
    const starPositions = new Float32Array(90 * 3);
    for (let i = 0; i < 90; i++) {
      starPositions[i * 3] = (Math.random() - 0.5) * 14;
      starPositions[i * 3 + 1] = (Math.random() - 0.5) * 6;
      starPositions[i * 3 + 2] = (Math.random() - 0.5) * 6 - 1;
    }
    const starGeo = new THREE.BufferGeometry();
    starGeo.setAttribute('position', new THREE.BufferAttribute(starPositions, 3));
    const starMat = new THREE.PointsMaterial({
      color: 0xa78bfa,
      size: 0.055,
      transparent: true,
      opacity: 0.55,
    });
    scene.add(new THREE.Points(starGeo, starMat));

    this.rebuildNodes();

    canvas.addEventListener('pointerdown', this.onPointerDown);
    canvas.addEventListener('pointerup', this.onPointerUp);
    canvas.addEventListener('pointermove', this.onPointerMove);

    if (typeof ResizeObserver !== 'undefined' && canvas.parentElement) {
      this.resizeObserver = new ResizeObserver(() => this.updateSize());
      this.resizeObserver.observe(canvas.parentElement);
    }

    const prefersReduced =
      typeof window.matchMedia === 'function' &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches;

    const clock = new THREE.Clock();
    this.ngZone.runOutsideAngular(() => {
      const animate = () => {
        if (this.isDestroyed) return;
        this.frameId = requestAnimationFrame(animate);
        const t = clock.getElapsedTime();

        if (!prefersReduced && this.currentHalo) {
          const pulse = 1 + Math.sin(t * 3.2) * 0.14;
          this.currentHalo.scale.setScalar(pulse);
          this.currentHalo.rotation.z = t * 0.9;
        }

        controls.update();
        renderer.render(scene, camera);
      };
      animate();
    });
  }

  private rebuildNodes(): void {
    if (!this.scene) return;

    // Remove previous roadmap objects tagged as roadmapNodeOrTube
    const toRemove: THREE.Object3D[] = [];
    this.scene.traverse((obj) => {
      if (obj.userData['isRoadmapPart']) {
        toRemove.push(obj);
      }
    });
    toRemove.forEach((obj) => {
      this.scene!.remove(obj);
      if (obj instanceof THREE.Mesh) {
        obj.geometry.dispose();
        if (Array.isArray(obj.material)) obj.material.forEach((m) => m.dispose());
        else obj.material.dispose();
      }
    });

    this.nodeMeshes = [];
    this.currentHalo = undefined;
    if (!this.nodes.length) return;

    const count = this.nodes.length;
    const points: THREE.Vector3[] = this.nodes.map((_, i) => {
      const progress = count === 1 ? 0.5 : i / (count - 1);
      const x = (progress - 0.5) * 7.2;
      const y = Math.sin(progress * Math.PI * 1.4) * 0.95;
      const z = Math.cos(progress * Math.PI * 1.6) * 0.85;
      return new THREE.Vector3(x, y, z);
    });

    if (points.length >= 2) {
      const curve = new THREE.CatmullRomCurve3(points);
      const tubeGeo = new THREE.TubeGeometry(curve, 64, 0.045, 12, false);
      const tubeMat = new THREE.MeshStandardMaterial({
        color: 0x6d28d9,
        emissive: 0x4c1d95,
        emissiveIntensity: 0.9,
        transparent: true,
        opacity: 0.85,
      });
      const tube = new THREE.Mesh(tubeGeo, tubeMat);
      tube.userData['isRoadmapPart'] = true;
      this.scene.add(tube);
    }

    this.nodes.forEach((node, idx) => {
      const pos = points[idx];
      let color = 0x3b3556;
      let emissive = 0x1e1836;
      let emissiveIntensity = 0.4;
      let radius = 0.36;

      if (node.state === 'done') {
        color = 0x38bdf8;
        emissive = 0x0ea5e9;
        emissiveIntensity = 1.4;
        radius = 0.4;
      } else if (node.state === 'current') {
        color = 0xa78bfa;
        emissive = 0x7c3aed;
        emissiveIntensity = 2.0;
        radius = 0.48;
      }

      const geo = new THREE.SphereGeometry(radius, 28, 22);
      const mat = new THREE.MeshStandardMaterial({
        color,
        emissive,
        emissiveIntensity,
        metalness: 0.35,
        roughness: 0.22,
        transparent: node.state === 'locked',
        opacity: node.state === 'locked' ? 0.65 : 1,
      });
      const mesh = new THREE.Mesh(geo, mat);
      mesh.position.copy(pos);
      mesh.userData = { isRoadmapPart: true, nodeData: node };
      this.scene!.add(mesh);
      this.nodeMeshes.push(mesh);

      // Ring around done/current nodes
      if (node.state !== 'locked') {
        const ringGeo = new THREE.TorusGeometry(radius + 0.16, 0.025, 12, 36);
        const ringMat = new THREE.MeshBasicMaterial({
          color: node.state === 'current' ? 0xc4b5fd : 0x7dd3fc,
          transparent: true,
          opacity: node.state === 'current' ? 0.95 : 0.65,
        });
        const ring = new THREE.Mesh(ringGeo, ringMat);
        ring.position.copy(pos);
        ring.rotation.x = Math.PI * 0.32;
        ring.userData['isRoadmapPart'] = true;
        this.scene!.add(ring);
        if (node.state === 'current') {
          this.currentHalo = ring;
        }
      }
    });
  }

  private readonly onPointerDown = (e: PointerEvent) => {
    this.pointerDownPos = { x: e.clientX, y: e.clientY };
  };

  private readonly onPointerUp = (e: PointerEvent) => {
    const dist = Math.hypot(e.clientX - this.pointerDownPos.x, e.clientY - this.pointerDownPos.y);
    if (dist > 6) return; // Ignore drag rotations

    const canvas = this.canvasRef?.nativeElement;
    if (!canvas || !this.camera) return;

    const rect = canvas.getBoundingClientRect();
    this.pointer.x = ((e.clientX - rect.left) / rect.width) * 2 - 1;
    this.pointer.y = -((e.clientY - rect.top) / rect.height) * 2 + 1;

    this.raycaster.setFromCamera(this.pointer, this.camera);
    const hits = this.raycaster.intersectObjects(this.nodeMeshes, false);
    if (hits.length > 0) {
      const node = hits[0].object.userData['nodeData'] as RoadmapNode3D | undefined;
      if (node) {
        this.ngZone.run(() => this.selectedNode.set(node));
      }
    }
  };

  private readonly onPointerMove = (e: PointerEvent) => {
    const canvas = this.canvasRef?.nativeElement;
    if (!canvas || !this.camera) return;

    const rect = canvas.getBoundingClientRect();
    this.pointer.x = ((e.clientX - rect.left) / rect.width) * 2 - 1;
    this.pointer.y = -((e.clientY - rect.top) / rect.height) * 2 + 1;

    this.raycaster.setFromCamera(this.pointer, this.camera);
    const hits = this.raycaster.intersectObjects(this.nodeMeshes, false);
    if (hits.length > 0) {
      const node = hits[0].object.userData['nodeData'] as RoadmapNode3D | undefined;
      canvas.style.cursor = 'pointer';
      this.hoveredId.set(node?.id ?? null);
    } else {
      canvas.style.cursor = 'grab';
      this.hoveredId.set(null);
    }
  };

  private updateSize(): void {
    const canvas = this.canvasRef?.nativeElement;
    if (!canvas || !this.renderer || !this.camera) return;
    const parent = canvas.parentElement;
    const width = parent?.clientWidth || canvas.clientWidth || 640;
    const height = parent?.clientHeight || canvas.clientHeight || 400;
    if (width <= 0 || height <= 0) return;

    this.camera.aspect = width / height;
    this.camera.updateProjectionMatrix();
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    this.renderer.setSize(width, height, false);
  }

  ngOnDestroy(): void {
    this.isDestroyed = true;
    if (this.frameId) cancelAnimationFrame(this.frameId);
    const canvas = this.canvasRef?.nativeElement;
    if (canvas) {
      canvas.removeEventListener('pointerdown', this.onPointerDown);
      canvas.removeEventListener('pointerup', this.onPointerUp);
      canvas.removeEventListener('pointermove', this.onPointerMove);
    }
    this.resizeObserver?.disconnect();
    this.controls?.dispose();
    if (this.scene) {
      this.scene.traverse((obj) => {
        if (obj instanceof THREE.Mesh || obj instanceof THREE.Points) {
          obj.geometry?.dispose();
          if (Array.isArray(obj.material)) obj.material.forEach((m) => m.dispose());
          else obj.material?.dispose();
        }
      });
    }
    this.renderer?.dispose();
  }
}

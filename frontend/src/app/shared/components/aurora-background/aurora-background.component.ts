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

/**
 * Full-screen WebGL backdrop: a flowing aurora shader with a parallax starfield.
 * Fixed behind page content; pointer-events disabled so it never blocks the UI.
 */
@Component({
  selector: 'app-aurora-background',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <canvas #canvas class="aurora-canvas" aria-hidden="true"></canvas>
    <div #light class="cursor-light" aria-hidden="true"></div>
    <div class="aurora-vignette" aria-hidden="true"></div>
    <div class="aurora-grain" aria-hidden="true"></div>
  `,
  styles: [
    `
      :host {
        position: fixed;
        inset: 0;
        z-index: 0;
        pointer-events: none;
        background: radial-gradient(120% 80% at 50% 0%, #120d2e 0%, var(--ink, #06060e) 60%);
      }
      .aurora-canvas {
        position: absolute;
        inset: 0;
        width: 100%;
        height: 100%;
        display: block;
      }
      .cursor-light {
        position: absolute;
        top: 0;
        left: 0;
        width: 720px;
        height: 720px;
        margin: -360px 0 0 -360px;
        border-radius: 50%;
        background: radial-gradient(
          circle,
          rgba(167, 139, 250, 0.26) 0%,
          rgba(99, 102, 241, 0.14) 28%,
          rgba(34, 211, 238, 0.06) 50%,
          transparent 70%
        );
        mix-blend-mode: screen;
        opacity: 0;
        transition: opacity 0.6s ease;
        will-change: transform;
      }
      .cursor-light.on {
        opacity: 1;
      }
      .aurora-vignette {
        position: absolute;
        inset: 0;
        background: radial-gradient(130% 100% at 50% 45%, transparent 45%, rgba(4, 4, 10, 0.85) 100%);
      }
      .aurora-grain {
        position: absolute;
        inset: 0;
        opacity: 0.06;
        mix-blend-mode: overlay;
        background-image: url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='160' height='160'%3E%3Cfilter id='n'%3E%3CfeTurbulence type='fractalNoise' baseFrequency='0.9' numOctaves='3' stitchTiles='stitch'/%3E%3C/filter%3E%3Crect width='100%25' height='100%25' filter='url(%23n)'/%3E%3C/svg%3E");
      }
    `,
  ],
})
export class AuroraBackgroundComponent implements AfterViewInit, OnDestroy {
  /** Overall brightness of the aurora (0–1.5). */
  readonly intensity = input(1);
  /** Number of stars in the particle field. */
  readonly starCount = input(1400);

  @ViewChild('canvas', { static: true })
  private readonly canvasRef!: ElementRef<HTMLCanvasElement>;

  @ViewChild('light', { static: true })
  private readonly lightRef!: ElementRef<HTMLDivElement>;
  private readonly lightPos = { x: 0, y: 0, tx: 0, ty: 0 };

  private readonly ngZone = inject(NgZone);
  private readonly isBrowser = isPlatformBrowser(inject(PLATFORM_ID));

  private renderer?: THREE.WebGLRenderer;
  private scene?: THREE.Scene;
  private camera?: THREE.PerspectiveCamera;
  private auroraMat?: THREE.ShaderMaterial;
  private stars?: THREE.Points;
  private frameId = 0;
  private readonly clock = new THREE.Clock();
  private readonly pointer = new THREE.Vector2(0, 0);
  private readonly pointerSmooth = new THREE.Vector2(0, 0);
  private reducedMotion = false;

  private readonly onPointerMove = (e: PointerEvent) => {
    this.pointer.set((e.clientX / window.innerWidth) * 2 - 1, -((e.clientY / window.innerHeight) * 2 - 1));
    this.lightPos.tx = e.clientX;
    this.lightPos.ty = e.clientY;
    if (e.pointerType === 'mouse') this.lightRef.nativeElement.classList.add('on');
  };
  private readonly onResize = () => this.resize();
  private readonly onVisibility = () => {
    if (document.hidden) {
      cancelAnimationFrame(this.frameId);
      this.frameId = 0;
    } else if (!this.reducedMotion && !this.frameId) {
      this.clock.getDelta();
      this.loop();
    }
  };

  ngAfterViewInit(): void {
    if (!this.isBrowser) return;
    this.reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    this.ngZone.runOutsideAngular(() => {
      try {
        this.init();
      } catch {
        // WebGL unavailable: the CSS gradient on :host remains as the fallback.
        return;
      }
      window.addEventListener('pointermove', this.onPointerMove, { passive: true });
      window.addEventListener('resize', this.onResize);
      document.addEventListener('visibilitychange', this.onVisibility);
      if (this.reducedMotion) this.render(4);
      else this.loop();
    });
  }

  private init(): void {
    const canvas = this.canvasRef.nativeElement;
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: false, alpha: true, powerPreference: 'high-performance' });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, 1.75));
    this.renderer.setClearColor(0x000000, 0);

    this.scene = new THREE.Scene();
    this.camera = new THREE.PerspectiveCamera(60, 1, 0.1, 100);
    this.camera.position.z = 5;

    // Aurora: full-screen quad rendered in clip space.
    this.auroraMat = new THREE.ShaderMaterial({
      depthWrite: false,
      depthTest: false,
      transparent: true,
      uniforms: {
        uTime: { value: 0 },
        uRes: { value: new THREE.Vector2(1, 1) },
        uPointer: { value: new THREE.Vector2() },
        uIntensity: { value: this.intensity() },
        uC1: { value: new THREE.Color('#6366f1') }, // indigo
        uC2: { value: new THREE.Color('#a855f7') }, // violet
        uC3: { value: new THREE.Color('#22d3ee') }, // cyan
        uC4: { value: new THREE.Color('#f472b6') }, // rose
      },
      vertexShader: /* glsl */ `
        varying vec2 vUv;
        void main() {
          vUv = uv;
          gl_Position = vec4(position.xy, 0.0, 1.0);
        }
      `,
      fragmentShader: /* glsl */ `
        precision highp float;
        varying vec2 vUv;
        uniform float uTime;
        uniform vec2 uRes;
        uniform vec2 uPointer;
        uniform float uIntensity;
        uniform vec3 uC1, uC2, uC3, uC4;

        vec2 hash(vec2 p) {
          p = vec2(dot(p, vec2(127.1, 311.7)), dot(p, vec2(269.5, 183.3)));
          return -1.0 + 2.0 * fract(sin(p) * 43758.5453123);
        }
        float noise(vec2 p) {
          vec2 i = floor(p), f = fract(p);
          vec2 u = f * f * (3.0 - 2.0 * f);
          return mix(mix(dot(hash(i), f), dot(hash(i + vec2(1, 0)), f - vec2(1, 0)), u.x),
                     mix(dot(hash(i + vec2(0, 1)), f - vec2(0, 1)), dot(hash(i + vec2(1, 1)), f - vec2(1, 1)), u.x), u.y);
        }
        float fbm(vec2 p) {
          float v = 0.0, a = 0.5;
          for (int i = 0; i < 5; i++) { v += a * noise(p); p = p * 2.02 + 3.1; a *= 0.5; }
          return v;
        }

        void main() {
          vec2 uv = vUv;
          vec2 p = (uv - 0.5) * vec2(uRes.x / uRes.y, 1.0);
          p += uPointer * 0.04;
          float t = uTime * 0.06;

          // Domain-warped flowing ribbons.
          vec2 q = vec2(fbm(p * 1.4 + t), fbm(p * 1.4 - t + 4.0));
          vec2 r = vec2(fbm(p * 1.8 + q * 1.6 + vec2(1.7, 9.2) + t * 1.3),
                        fbm(p * 1.8 + q * 1.6 + vec2(8.3, 2.8) - t));
          float f = fbm(p * 1.2 + r * 1.8);

          vec3 col = mix(uC1, uC2, smoothstep(-0.3, 0.5, q.x));
          col = mix(col, uC3, smoothstep(0.05, 0.6, r.y) * 0.75);
          col = mix(col, uC4, smoothstep(0.25, 0.75, f) * 0.45);

          // Concentrate light in sweeping bands near the top, fading downward.
          float band = smoothstep(0.65, -0.1, abs(p.y - 0.25 - f * 0.55));
          float topGlow = smoothstep(-0.9, 0.7, p.y);
          float glow = (0.18 + band * 0.75) * topGlow * (0.55 + f * 0.9);

          // Soft halo following the pointer.
          float halo = exp(-4.0 * length(p - uPointer * vec2(uRes.x / uRes.y, 1.0) * 0.5)) * 0.18;

          vec3 outCol = col * (glow + halo) * uIntensity;
          float alpha = clamp(max(outCol.r, max(outCol.g, outCol.b)) * 1.3, 0.0, 0.92);
          gl_FragColor = vec4(outCol, alpha);
        }
      `,
    });
    const quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), this.auroraMat);
    quad.frustumCulled = false;
    quad.renderOrder = -1;
    this.scene.add(quad);

    // Starfield with twinkle.
    const count = this.starCount();
    const pos = new Float32Array(count * 3);
    const seed = new Float32Array(count);
    const size = new Float32Array(count);
    for (let i = 0; i < count; i++) {
      pos[i * 3] = (Math.random() - 0.5) * 22;
      pos[i * 3 + 1] = (Math.random() - 0.5) * 14;
      pos[i * 3 + 2] = -Math.random() * 12;
      seed[i] = Math.random() * 100;
      size[i] = Math.random() < 0.08 ? 2.6 + Math.random() * 2 : 0.8 + Math.random() * 1.4;
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    geo.setAttribute('aSeed', new THREE.BufferAttribute(seed, 1));
    geo.setAttribute('aSize', new THREE.BufferAttribute(size, 1));
    const starMat = new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      uniforms: { uTime: { value: 0 }, uPR: { value: this.renderer.getPixelRatio() } },
      vertexShader: /* glsl */ `
        attribute float aSeed;
        attribute float aSize;
        uniform float uTime;
        uniform float uPR;
        varying float vTw;
        varying float vSeed;
        void main() {
          vec4 mv = modelViewMatrix * vec4(position, 1.0);
          gl_Position = projectionMatrix * mv;
          vTw = 0.55 + 0.45 * sin(uTime * (0.6 + fract(aSeed) * 1.6) + aSeed);
          vSeed = aSeed;
          gl_PointSize = aSize * uPR * (6.0 / -mv.z);
        }
      `,
      fragmentShader: /* glsl */ `
        varying float vTw;
        varying float vSeed;
        void main() {
          float d = length(gl_PointCoord - 0.5);
          float a = smoothstep(0.5, 0.0, d);
          vec3 c = mix(vec3(0.75, 0.8, 1.0), vec3(0.85, 0.7, 1.0), fract(vSeed * 0.37));
          gl_FragColor = vec4(c, a * a * vTw * 0.9);
        }
      `,
    });
    this.stars = new THREE.Points(geo, starMat);
    this.scene.add(this.stars);

    this.resize();
  }

  private resize(): void {
    if (!this.renderer || !this.camera || !this.auroraMat) return;
    const w = window.innerWidth;
    const h = window.innerHeight;
    this.renderer.setSize(w, h, false);
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
    this.auroraMat.uniforms['uRes'].value.set(w, h);
    if (this.reducedMotion) this.render(4);
  }

  private moveLight(): void {
    const l = this.lightPos;
    l.x += (l.tx - l.x) * 0.14;
    l.y += (l.ty - l.y) * 0.14;
    this.lightRef.nativeElement.style.transform = `translate3d(${l.x}px, ${l.y}px, 0)`;
  }

  private render(elapsed: number): void {
    this.moveLight();
    if (!this.renderer || !this.scene || !this.camera || !this.auroraMat || !this.stars) return;
    this.pointerSmooth.lerp(this.pointer, 0.04);
    this.auroraMat.uniforms['uTime'].value = elapsed;
    this.auroraMat.uniforms['uPointer'].value.copy(this.pointerSmooth);
    (this.stars.material as THREE.ShaderMaterial).uniforms['uTime'].value = elapsed;
    this.stars.rotation.y = elapsed * 0.008 + this.pointerSmooth.x * 0.06;
    this.stars.rotation.x = this.pointerSmooth.y * 0.04;
    this.renderer.render(this.scene, this.camera);
  }

  private loop = (): void => {
    this.frameId = requestAnimationFrame(this.loop);
    this.render(this.clock.getElapsedTime());
  };

  ngOnDestroy(): void {
    if (!this.isBrowser) return;
    cancelAnimationFrame(this.frameId);
    window.removeEventListener('pointermove', this.onPointerMove);
    window.removeEventListener('resize', this.onResize);
    document.removeEventListener('visibilitychange', this.onVisibility);
    this.scene?.traverse((o) => {
      const m = o as THREE.Mesh;
      m.geometry?.dispose();
      const mat = m.material as THREE.Material | undefined;
      mat?.dispose();
    });
    this.renderer?.dispose();
  }
}

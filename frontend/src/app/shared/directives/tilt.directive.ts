import { Directive, ElementRef, NgZone, OnDestroy, OnInit, PLATFORM_ID, inject, input } from '@angular/core';
import { isPlatformBrowser } from '@angular/common';

/**
 * Subtle 3D tilt toward the cursor, plus --mx / --my CSS variables for a sheen.
 * Usage: <div appTilt [tiltMax]="6"></div>
 */
@Directive({
  selector: '[appTilt]',
  standalone: true,
})
export class TiltDirective implements OnInit, OnDestroy {
  readonly tiltMax = input(5);

  private readonly el = inject<ElementRef<HTMLElement>>(ElementRef);
  private readonly zone = inject(NgZone);
  private readonly isBrowser = isPlatformBrowser(inject(PLATFORM_ID));
  private enabled = false;

  private readonly onMove = (e: PointerEvent) => {
    const node = this.el.nativeElement;
    const r = node.getBoundingClientRect();
    const px = (e.clientX - r.left) / r.width;
    const py = (e.clientY - r.top) / r.height;
    node.style.setProperty('--mx', `${px * 100}%`);
    node.style.setProperty('--my', `${py * 100}%`);
    if (!this.enabled) return;
    const max = this.tiltMax();
    node.style.transform = `rotateX(${(0.5 - py) * max}deg) rotateY(${(px - 0.5) * max}deg)`;
  };
  private readonly onLeave = () => {
    this.el.nativeElement.style.transform = '';
  };

  ngOnInit(): void {
    if (!this.isBrowser) return;
    this.enabled =
      !window.matchMedia('(prefers-reduced-motion: reduce)').matches && window.matchMedia('(hover: hover)').matches;
    this.zone.runOutsideAngular(() => {
      this.el.nativeElement.addEventListener('pointermove', this.onMove);
      this.el.nativeElement.addEventListener('pointerleave', this.onLeave);
    });
  }

  ngOnDestroy(): void {
    if (!this.isBrowser) return;
    this.el.nativeElement.removeEventListener('pointermove', this.onMove);
    this.el.nativeElement.removeEventListener('pointerleave', this.onLeave);
  }
}

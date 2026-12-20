import { AfterViewInit, Component, ElementRef, OnDestroy, PLATFORM_ID, inject, signal } from '@angular/core';
import { CommonModule, isPlatformBrowser } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { Router, RouterModule } from '@angular/router';
import gsap from 'gsap';
import { AuthService } from '../../core/services/auth.service';
import { NavbarComponent } from '../../shared/components/navbar/navbar.component';
import { AuroraBackgroundComponent } from '../../shared/components/aurora-background/aurora-background.component';
import { Hero3dComponent } from '../../shared/components/hero-3d/hero-3d.component';
import { TiltDirective } from '../../shared/directives/tilt.directive';

@Component({
  selector: 'app-login',
  standalone: true,
  imports: [CommonModule, FormsModule, RouterModule, NavbarComponent, AuroraBackgroundComponent, Hero3dComponent, TiltDirective],
  template: `
    <div class="auth-page">
      <app-aurora-background />
      <div class="bg-3d reveal-3d" aria-hidden="true">
        <app-hero-3d variant="knot" placement="background" />
      </div>

      <div class="auth-layer">
        <app-navbar />

        <main class="auth-main">
          <section class="intro">
            <span class="eyebrow reveal"><span class="eyebrow-dot"></span>Your AI learning co-pilot</span>
            <h1 class="display reveal">
              Pick up right<br /><span class="gradient-text">where you left off.</span>
            </h1>
          </section>

          <!-- Form -->
          <section class="card-wrap">
            <div class="auth-card reveal-card" appTilt [tiltMax]="4">
              <header class="card-head">
                <span class="kicker">Welcome back</span>
                <h2>Sign in</h2>
                <p>Continue your learning journey.</p>
              </header>

              @if (error()) {
                <div class="alert-err" role="alert">
                  <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="12" cy="12" r="10"/><path d="M12 8v4M12 16h.01"/></svg>
                  <span>{{ error() }}</span>
                </div>
              }

              <form (ngSubmit)="submit()" novalidate>
                <div class="field">
                  <label for="login-username">Username</label>
                  <div class="input-wrap">
                    <svg class="icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><circle cx="12" cy="8" r="4"/><path d="M4 21c0-4 3.6-7 8-7s8 3 8 7"/></svg>
                    <input id="login-username" type="text" [(ngModel)]="username" name="username" placeholder="Your username" autocomplete="username" required />
                  </div>
                </div>

                <div class="field">
                  <label for="login-password">Password</label>
                  <div class="input-wrap">
                    <svg class="icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><rect x="4" y="11" width="16" height="10" rx="2.5"/><path d="M8 11V7a4 4 0 0 1 8 0v4"/></svg>
                    <input id="login-password" [type]="showPass() ? 'text' : 'password'" [(ngModel)]="password" name="password" placeholder="Your password" autocomplete="current-password" required />
                    <button type="button" class="toggle-pass" (click)="showPass.set(!showPass())" [attr.aria-label]="showPass() ? 'Hide password' : 'Show password'">
                      {{ showPass() ? 'Hide' : 'Show' }}
                    </button>
                  </div>
                </div>

                <button type="submit" class="btn-submit" [disabled]="loading()">
                  @if (loading()) {
                    <span class="spinner" aria-hidden="true"></span>Signing in…
                  } @else {
                    Sign in →
                  }
                </button>
              </form>

              <div class="divider">or</div>
              <p class="switch-link">New to LearnPath? <a routerLink="/register">Create a free account</a></p>

              <div class="trust">
                <span><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M12 3l8 3v6c0 5-3.5 8-8 9-4.5-1-8-4-8-9V6z"/></svg>JWT secured</span>
                <span><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M5 12l5 5L20 7"/></svg>Free forever</span>
              </div>
            </div>
          </section>
        </main>
      </div>
    </div>
  `,
  styleUrl: './auth-shell.scss',
})
export class LoginComponent implements AfterViewInit, OnDestroy {
  private readonly auth = inject(AuthService);
  private readonly router = inject(Router);
  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);
  private readonly isBrowser = isPlatformBrowser(inject(PLATFORM_ID));
  private ctx?: gsap.Context;

  username = '';
  password = '';
  readonly showPass = signal(false);
  readonly loading = signal(false);
  readonly error = signal('');

  ngAfterViewInit(): void {
    if (!this.isBrowser || window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    this.ctx = gsap.context(() => {
      const tl = gsap.timeline({ defaults: { ease: 'expo.out' } });
      tl.from('.reveal-3d', { opacity: 0, duration: 1.6 })
        .from('.reveal', { y: 28, opacity: 0, filter: 'blur(8px)', duration: 1.1, stagger: 0.09 }, 0.15)
        .from('.reveal-card', { y: 40, opacity: 0, rotateX: 12, duration: 1.3 }, 0.25)
        .from('.reveal-card .field, .reveal-card .btn-submit', { y: 14, opacity: 0, duration: 0.8, stagger: 0.06 }, 0.55);
    }, this.host.nativeElement);
  }

  ngOnDestroy(): void {
    this.ctx?.revert();
  }

  submit(): void {
    if (!this.username.trim() || !this.password) {
      this.error.set('Please enter both username and password.');
      this.shake();
      return;
    }
    this.loading.set(true);
    this.error.set('');
    this.auth.login(this.username.trim(), this.password).subscribe({
      next: () => {
        this.loading.set(false);
        this.router.navigate(['/dashboard']);
      },
      error: (err) => {
        this.loading.set(false);
        this.error.set(err?.error?.error || 'Login failed. Please check your credentials.');
        this.shake();
      },
    });
  }

  private shake(): void {
    if (!this.isBrowser) return;
    const card = this.host.nativeElement.querySelector('.auth-card');
    if (card) gsap.fromTo(card, { x: -8 }, { x: 0, duration: 0.5, ease: 'elastic.out(1, 0.3)' });
  }
}

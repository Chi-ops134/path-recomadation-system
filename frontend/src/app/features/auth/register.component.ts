import { AfterViewInit, Component, ElementRef, OnDestroy, PLATFORM_ID, computed, inject, signal } from '@angular/core';
import { CommonModule, isPlatformBrowser } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { Router, RouterModule } from '@angular/router';
import gsap from 'gsap';
import { AuthService } from '../../core/services/auth.service';
import { NavbarComponent } from '../../shared/components/navbar/navbar.component';
import { AuroraBackgroundComponent } from '../../shared/components/aurora-background/aurora-background.component';
import { Hero3dComponent } from '../../shared/components/hero-3d/hero-3d.component';
import { TiltDirective } from '../../shared/directives/tilt.directive';

type Level = 'beginner' | 'intermediate' | 'advanced';

@Component({
  selector: 'app-register',
  standalone: true,
  imports: [CommonModule, FormsModule, RouterModule, NavbarComponent, AuroraBackgroundComponent, Hero3dComponent, TiltDirective],
  template: `
    <div class="auth-page">
      <app-aurora-background />
      <div class="bg-3d reveal-3d" aria-hidden="true">
        <app-hero-3d variant="crystal" placement="background" />
      </div>

      <div class="auth-layer">
        <app-navbar />

        <main class="auth-main wide-card">
          <section class="intro">
            <span class="eyebrow reveal"><span class="eyebrow-dot"></span>Free · No credit card</span>
            <h1 class="display reveal">
              Build skills on a<br /><span class="gradient-text">path made for you.</span>
            </h1>
          </section>

          <!-- Form -->
          <section class="card-wrap">
            <div class="auth-card wide reveal-card" appTilt [tiltMax]="3">
              <header class="card-head">
                <span class="kicker">Start free</span>
                <h2>Create your account</h2>
                <p>Personalize AI roadmaps around your skills and goals.</p>
              </header>

              @if (error()) {
                <div class="alert-err" role="alert">
                  <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="12" cy="12" r="10"/><path d="M12 8v4M12 16h.01"/></svg>
                  <span>{{ error() }}</span>
                </div>
              }

              <form (ngSubmit)="submit()" novalidate>
                <div class="grid2">
                  <div class="field">
                    <label for="reg-fullname">Full name</label>
                    <div class="input-wrap">
                      <svg class="icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><circle cx="12" cy="8" r="4"/><path d="M4 21c0-4 3.6-7 8-7s8 3 8 7"/></svg>
                      <input id="reg-fullname" type="text" [(ngModel)]="full_name" name="full_name" placeholder="Alex Rivera" autocomplete="name" />
                    </div>
                  </div>
                  <div class="field">
                    <label for="reg-username">Username</label>
                    <div class="input-wrap">
                      <svg class="icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><circle cx="12" cy="12" r="4"/><path d="M16 12v1.5a2.5 2.5 0 0 0 5 0V12a9 9 0 1 0-3.5 7.1"/></svg>
                      <input id="reg-username" type="text" [(ngModel)]="username" name="username" placeholder="alexdev" autocomplete="username" required />
                    </div>
                  </div>
                </div>

                <div class="grid2">
                  <div class="field">
                    <label for="reg-email">Email</label>
                    <div class="input-wrap">
                      <svg class="icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><rect x="3" y="5" width="18" height="14" rx="2.5"/><path d="M3.5 6.5l8.5 6 8.5-6"/></svg>
                      <input id="reg-email" type="email" [(ngModel)]="email" name="email" placeholder="alex@example.com" autocomplete="email" required />
                    </div>
                  </div>

                  <div class="field">
                    <label for="reg-pass">Password</label>
                    <div class="input-wrap">
                      <svg class="icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><rect x="4" y="11" width="16" height="10" rx="2.5"/><path d="M8 11V7a4 4 0 0 1 8 0v4"/></svg>
                      <input id="reg-pass" [type]="showPass() ? 'text' : 'password'" [ngModel]="password()" (ngModelChange)="password.set($event)" name="password" placeholder="Min. 8 chars" autocomplete="new-password" required />
                      <button type="button" class="toggle-pass" (click)="showPass.set(!showPass())" [attr.aria-label]="showPass() ? 'Hide password' : 'Show password'">
                        {{ showPass() ? 'Hide' : 'Show' }}
                      </button>
                    </div>
                    <div class="strength" [attr.data-level]="strength()" aria-hidden="true"><i></i><i></i><i></i><i></i></div>
                  </div>
                </div>

                <div class="field">
                  <label id="reg-level-label">Experience level</label>
                  <div class="level-pills" role="radiogroup" aria-labelledby="reg-level-label">
                    @for (lv of levels; track lv.id) {
                      <button type="button" role="radio" [attr.aria-checked]="experience_level() === lv.id" [class.active]="experience_level() === lv.id" (click)="experience_level.set(lv.id)">
                        {{ lv.label }}
                      </button>
                    }
                  </div>
                </div>

                <div class="grid2">
                  <div class="field">
                    <label for="reg-skills">Current skills</label>
                    <div class="input-wrap">
                      <svg class="icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><path d="M8 6l-6 6 6 6M16 6l6 6-6 6"/></svg>
                      <input id="reg-skills" type="text" [(ngModel)]="skills" name="skills" placeholder="Python, HTML, SQL" />
                    </div>
                  </div>
                  <div class="field">
                    <label for="reg-goals">Learning goal</label>
                    <div class="input-wrap">
                      <svg class="icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><circle cx="12" cy="12" r="9"/><circle cx="12" cy="12" r="5"/><circle cx="12" cy="12" r="1.2"/></svg>
                      <input id="reg-goals" type="text" [(ngModel)]="learning_goals" name="learning_goals" placeholder="Full-Stack AI Engineer" />
                    </div>
                  </div>
                </div>

                <button type="submit" class="btn-submit" [disabled]="loading()">
                  @if (loading()) {
                    <span class="spinner" aria-hidden="true"></span>Creating account…
                  } @else {
                    Create account & continue →
                  }
                </button>
              </form>

              <div class="divider">or</div>
              <p class="switch-link">Already have an account? <a routerLink="/login">Sign in</a></p>
            </div>
          </section>
        </main>
      </div>
    </div>
  `,
  styleUrl: './auth-shell.scss',
})
export class RegisterComponent implements AfterViewInit, OnDestroy {
  private readonly auth = inject(AuthService);
  private readonly router = inject(Router);
  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);
  private readonly isBrowser = isPlatformBrowser(inject(PLATFORM_ID));
  private ctx?: gsap.Context;

  readonly levels: Array<{ id: Level; label: string }> = [
    { id: 'beginner', label: 'Beginner' },
    { id: 'intermediate', label: 'Intermediate' },
    { id: 'advanced', label: 'Advanced' },
  ];

  full_name = '';
  username = '';
  email = '';
  skills = '';
  learning_goals = '';
  readonly password = signal('');
  readonly experience_level = signal<Level>('beginner');
  readonly showPass = signal(false);
  readonly loading = signal(false);
  readonly error = signal('');

  /** 0–4 rough password strength for the meter. */
  readonly strength = computed(() => {
    const p = this.password();
    if (!p) return 0;
    let s = 0;
    if (p.length >= 8) s++;
    if (/[A-Z]/.test(p) && /[a-z]/.test(p)) s++;
    if (/\d/.test(p)) s++;
    if (/[^A-Za-z0-9]/.test(p) || p.length >= 14) s++;
    return Math.max(1, s);
  });

  ngAfterViewInit(): void {
    if (!this.isBrowser || window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    this.ctx = gsap.context(() => {
      const tl = gsap.timeline({ defaults: { ease: 'expo.out' } });
      tl.from('.reveal-3d', { opacity: 0, duration: 1.6 })
        .from('.reveal', { y: 28, opacity: 0, filter: 'blur(8px)', duration: 1.1, stagger: 0.09 }, 0.15)
        .from('.reveal-card', { y: 40, opacity: 0, rotateX: 12, duration: 1.3 }, 0.25)
        .from('.reveal-card .field, .reveal-card .btn-submit', { y: 14, opacity: 0, duration: 0.8, stagger: 0.05 }, 0.5);
    }, this.host.nativeElement);
  }

  ngOnDestroy(): void {
    this.ctx?.revert();
  }

  submit(): void {
    if (!this.username.trim() || !this.email.trim() || !this.password()) {
      this.error.set('Username, email, and password are required.');
      this.shake();
      return;
    }
    this.loading.set(true);
    this.error.set('');
    this.auth
      .register({
        full_name: this.full_name.trim() || this.username.trim(),
        username: this.username.trim(),
        email: this.email.trim(),
        password: this.password(),
        experience_level: this.experience_level(),
        skills: this.skills.trim(),
        interests: this.learning_goals.trim(),
        learning_goals: this.learning_goals.trim(),
      })
      .subscribe({
        next: () => {
          this.loading.set(false);
          this.router.navigate(['/dashboard']);
        },
        error: (err) => {
          this.loading.set(false);
          this.error.set(err?.error?.error || 'Could not register account.');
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

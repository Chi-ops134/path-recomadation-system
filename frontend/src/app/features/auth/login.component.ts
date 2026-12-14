import { Component, inject, signal } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { Router, RouterModule } from '@angular/router';
import { AuthService } from '../../core/services/auth.service';
import { NavbarComponent } from '../../shared/components/navbar/navbar.component';

@Component({
  selector: 'app-login',
  standalone: true,
  imports: [CommonModule, FormsModule, RouterModule, NavbarComponent],
  template: `
    <div class="auth-page">
      <app-navbar />
      <main class="auth-wrap">
        <div class="auth-card">
          <span class="kicker">Welcome Back</span>
          <h1>Sign in to LearnPath AI</h1>
          <p class="sub">Access your saved AI roadmaps, YouTube playlists, and progress.</p>

          @if (error()) {
            <div class="alert-err" role="alert">{{ error() }}</div>
          }

          <form (ngSubmit)="submit()" novalidate>
            <div class="field">
              <label for="login-username">Username</label>
              <input id="login-username" type="text" [(ngModel)]="username" name="username" placeholder="Your username" required />
            </div>
            <div class="field">
              <label for="login-password">Password</label>
              <input id="login-password" type="password" [(ngModel)]="password" name="password" placeholder="Your password" required />
            </div>
            <button type="submit" class="btn-submit" [disabled]="loading()">
              {{ loading() ? 'Signing in...' : 'Sign In →' }}
            </button>
          </form>

          <p class="switch-link">New here? <a routerLink="/register">Create a free account</a></p>
        </div>
      </main>
    </div>
  `,
  styles: [`
    .auth-page { min-height: 100vh; background: radial-gradient(circle at 50% 0%, #1a0b3b 0%, #000000 58%); }
    .auth-wrap { display: flex; justify-content: center; padding: 48px 16px; }
    .auth-card { width: 100%; max-width: 440px; padding: 36px; border-radius: 28px; background: rgba(16, 14, 30, 0.88); border: 1px solid rgba(255,255,255,0.12); backdrop-filter: blur(18px); }
    .kicker { font-size: 0.76rem; text-transform: uppercase; letter-spacing: 0.08em; color: #a78bfa; font-weight: 600; }
    h1 { margin: 8px 0 6px; font-size: 1.85rem; font-weight: 500; }
    .sub { margin: 0 0 24px; color: #9b9fb8; font-size: 0.92rem; }
    .alert-err { padding: 12px 14px; border-radius: 12px; background: rgba(248,113,113,0.14); border: 1px solid rgba(248,113,113,0.4); color: #fecaca; font-size: 0.86rem; margin-bottom: 18px; }
    .field { margin-bottom: 16px; }
    label { display: block; font-size: 0.84rem; color: #cbd0e6; margin-bottom: 6px; }
    input { width: 100%; padding: 12px 14px; border-radius: 14px; background: rgba(255,255,255,0.05); border: 1px solid rgba(255,255,255,0.14); color: #fff; outline: none; }
    input:focus { border-color: #a78bfa; }
    .btn-submit { width: 100%; padding: 13px; border-radius: 16px; border: none; background: linear-gradient(135deg, #6d28d9, #7c3aed); color: #fff; font-weight: 600; cursor: pointer; box-shadow: 0 0 22px rgba(124,58,237,0.5); margin-top: 6px; }
    .switch-link { text-align: center; margin: 20px 0 0; font-size: 0.88rem; color: #9b9fb8; }
    .switch-link a { color: #a78bfa; font-weight: 600; }
  `],
})
export class LoginComponent {
  private readonly auth = inject(AuthService);
  private readonly router = inject(Router);

  username = '';
  password = '';
  readonly loading = signal(false);
  readonly error = signal('');

  submit(): void {
    if (!this.username.trim() || !this.password) {
      this.error.set('Please enter both username and password.');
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
      },
    });
  }
}

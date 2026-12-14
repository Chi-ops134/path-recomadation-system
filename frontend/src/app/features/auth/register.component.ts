import { Component, inject, signal } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { Router, RouterModule } from '@angular/router';
import { AuthService } from '../../core/services/auth.service';
import { NavbarComponent } from '../../shared/components/navbar/navbar.component';

@Component({
  selector: 'app-register',
  standalone: true,
  imports: [CommonModule, FormsModule, RouterModule, NavbarComponent],
  template: `
    <div class="auth-page">
      <app-navbar />
      <main class="auth-wrap">
        <div class="auth-card">
          <span class="kicker">Start Free</span>
          <h1>Create your LearnPath profile</h1>
          <p class="sub">Personalize AI roadmaps around your skills, goals, and experience level.</p>

          @if (error()) {
            <div class="alert-err" role="alert">{{ error() }}</div>
          }

          <form (ngSubmit)="submit()" novalidate>
            <div class="grid2">
              <div class="field">
                <label for="reg-fullname">Full Name</label>
                <input id="reg-fullname" type="text" [(ngModel)]="full_name" name="full_name" placeholder="Alex Rivera" required />
              </div>
              <div class="field">
                <label for="reg-username">Username</label>
                <input id="reg-username" type="text" [(ngModel)]="username" name="username" placeholder="alexdev" required />
              </div>
            </div>

            <div class="field">
              <label for="reg-email">Email</label>
              <input id="reg-email" type="email" [(ngModel)]="email" name="email" placeholder="alex@example.com" required />
            </div>

            <div class="grid2">
              <div class="field">
                <label for="reg-pass">Password</label>
                <input id="reg-pass" type="password" [(ngModel)]="password" name="password" placeholder="Min. 8 chars" required />
              </div>
              <div class="field">
                <label for="reg-level">Level</label>
                <select id="reg-level" [(ngModel)]="experience_level" name="experience_level">
                  <option value="beginner">Beginner</option>
                  <option value="intermediate">Intermediate</option>
                  <option value="advanced">Advanced</option>
                </select>
              </div>
            </div>

            <div class="field">
              <label for="reg-skills">Current Skills (comma separated)</label>
              <input id="reg-skills" type="text" [(ngModel)]="skills" name="skills" placeholder="Python, HTML, SQL" />
            </div>

            <div class="field">
              <label for="reg-goals">Learning Goal</label>
              <input id="reg-goals" type="text" [(ngModel)]="learning_goals" name="learning_goals" placeholder="Become a Full-Stack AI Engineer" />
            </div>

            <button type="submit" class="btn-submit" [disabled]="loading()">
              {{ loading() ? 'Creating account...' : 'Create Account & Continue →' }}
            </button>
          </form>

          <p class="switch-link">Already registered? <a routerLink="/login">Sign in</a></p>
        </div>
      </main>
    </div>
  `,
  styles: [`
    .auth-page { min-height: 100vh; background: radial-gradient(circle at 50% 0%, #1a0b3b 0%, #000000 58%); }
    .auth-wrap { display: flex; justify-content: center; padding: 36px 16px; }
    .auth-card { width: 100%; max-width: 540px; padding: 36px; border-radius: 28px; background: rgba(16, 14, 30, 0.88); border: 1px solid rgba(255,255,255,0.12); backdrop-filter: blur(18px); }
    .kicker { font-size: 0.76rem; text-transform: uppercase; letter-spacing: 0.08em; color: #a78bfa; font-weight: 600; }
    h1 { margin: 8px 0 6px; font-size: 1.85rem; font-weight: 500; }
    .sub { margin: 0 0 22px; color: #9b9fb8; font-size: 0.92rem; }
    .alert-err { padding: 12px 14px; border-radius: 12px; background: rgba(248,113,113,0.14); border: 1px solid rgba(248,113,113,0.4); color: #fecaca; font-size: 0.86rem; margin-bottom: 16px; }
    .grid2 { display: grid; grid-template-columns: 1fr 1fr; gap: 12px; }
    .field { margin-bottom: 14px; }
    label { display: block; font-size: 0.82rem; color: #cbd0e6; margin-bottom: 6px; }
    input, select { width: 100%; padding: 11px 14px; border-radius: 14px; background: rgba(255,255,255,0.05); border: 1px solid rgba(255,255,255,0.14); color: #fff; outline: none; }
    select option { background: #12101f; color: #fff; }
    input:focus, select:focus { border-color: #a78bfa; }
    .btn-submit { width: 100%; padding: 13px; border-radius: 16px; border: none; background: linear-gradient(135deg, #6d28d9, #7c3aed); color: #fff; font-weight: 600; cursor: pointer; box-shadow: 0 0 22px rgba(124,58,237,0.5); margin-top: 6px; }
    .switch-link { text-align: center; margin: 18px 0 0; font-size: 0.88rem; color: #9b9fb8; }
    .switch-link a { color: #a78bfa; font-weight: 600; }
    @media (max-width: 560px) { .grid2 { grid-template-columns: 1fr; } }
  `],
})
export class RegisterComponent {
  private readonly auth = inject(AuthService);
  private readonly router = inject(Router);

  full_name = '';
  username = '';
  email = '';
  password = '';
  experience_level = 'beginner';
  skills = '';
  learning_goals = '';

  readonly loading = signal(false);
  readonly error = signal('');

  submit(): void {
    if (!this.username.trim() || !this.email.trim() || !this.password) {
      this.error.set('Username, email, and password are required.');
      return;
    }
    this.loading.set(true);
    this.error.set('');
    this.auth
      .register({
        full_name: this.full_name.trim() || this.username.trim(),
        username: this.username.trim(),
        email: this.email.trim(),
        password: this.password,
        experience_level: this.experience_level,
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
        },
      });
  }
}

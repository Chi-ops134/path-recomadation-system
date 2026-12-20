import { Component, OnInit, inject, signal } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { RouterModule } from '@angular/router';
import { AuthService } from '../../core/services/auth.service';
import { RecommendationService } from '../../core/services/recommendation.service';
import { LearningPathResponse } from '../../core/models/learning-path.model';
import { NavbarComponent } from '../../shared/components/navbar/navbar.component';
import { AuroraBackgroundComponent } from '../../shared/components/aurora-background/aurora-background.component';

@Component({
  selector: 'app-dashboard',
  standalone: true,
  imports: [CommonModule, FormsModule, RouterModule, NavbarComponent, AuroraBackgroundComponent],
  template: `
    <app-aurora-background [intensity]="0.75" />
    <div class="dash-page">
      <app-navbar />
      <main class="dash-wrap">
        <header class="dash-header">
          <div>
            <span class="kicker">Student Dashboard</span>
            <h1>Welcome, {{ auth.currentUser()?.full_name || 'Learner' }}</h1>
            <p>Level: <strong>{{ auth.currentUser()?.experience_level || 'beginner' | titlecase }}</strong></p>
          </div>
          <a routerLink="/" class="btn-home">← Explore 3D Home</a>
        </header>

        <section class="gen-box">
          <form (ngSubmit)="generateNew()" class="gen-form">
            <input type="text" [(ngModel)]="newGoal" name="newGoal" placeholder="Generate & save a new AI roadmap..." />
            <button type="submit" [disabled]="generating()">
              {{ generating() ? 'Generating...' : 'Generate Roadmap' }}
            </button>
          </form>
        </section>

        <section class="paths-list">
          <h2>Your Saved Learning Paths ({{ paths().length }})</h2>
          @if (loading()) {
            <p class="muted">Loading your saved roadmaps...</p>
          } @else if (!paths().length) {
            <p class="muted">No saved roadmaps yet. Generate your first one above!</p>
          } @else {
            <div class="cards-grid">
              @for (p of paths(); track p.id) {
                <article class="path-card">
                  <div class="path-top">
                    <span class="badge">{{ p.roadmap_json.total_weeks }} Weeks</span>
                    <button type="button" class="btn-del" (click)="removePath(p.id!)">Delete</button>
                  </div>
                  <h3>{{ p.title }}</h3>
                  <p class="goal">{{ p.goal }}</p>
                  <p class="summary">{{ p.roadmap_json.summary }}</p>
                </article>
              }
            </div>
          }
        </section>
      </main>
    </div>
  `,
  styles: [`
    .dash-page { position: relative; z-index: 1; min-height: 100vh; background: transparent; }
    .dash-wrap { max-width: 1100px; margin: 0 auto; padding: 36px 20px 64px; }
    .dash-header { display: flex; justify-content: space-between; align-items: center; flex-wrap: wrap; gap: 16px; margin-bottom: 28px; }
    .kicker { font-size: 0.76rem; text-transform: uppercase; letter-spacing: 0.08em; color: #a78bfa; font-weight: 600; }
    h1 { margin: 6px 0; font-size: 2rem; font-weight: 500; }
    .dash-header p { margin: 0; color: #a9add1; }
    .btn-home { padding: 10px 18px; border-radius: 14px; background: rgba(255,255,255,0.06); border: 1px solid rgba(255,255,255,0.14); }
    .gen-box { margin-bottom: 32px; }
    .gen-form { display: flex; gap: 10px; padding: 8px; border-radius: 20px; background: rgba(16,14,30,0.9); border: 1px solid rgba(255,255,255,0.12); }
    .gen-form input { flex: 1; background: transparent; border: none; color: #fff; padding: 10px 14px; outline: none; }
    .gen-form button { padding: 12px 22px; border-radius: 14px; border: none; background: linear-gradient(135deg, #6d28d9, #7c3aed); color: #fff; font-weight: 600; cursor: pointer; }
    .paths-list h2 { font-size: 1.35rem; font-weight: 500; margin-bottom: 18px; }
    .muted { color: #9b9fb8; }
    .cards-grid { display: grid; grid-template-columns: repeat(auto-fill, minmax(290px, 1fr)); gap: 16px; }
    .path-card { padding: 22px; border-radius: 22px; background: rgba(18,16,32,0.88); border: 1px solid rgba(255,255,255,0.1); }
    .path-top { display: flex; justify-content: space-between; align-items: center; margin-bottom: 12px; }
    .badge { padding: 4px 10px; border-radius: 999px; background: rgba(124,58,237,0.22); color: #ddd6fe; font-size: 0.76rem; }
    .btn-del { background: transparent; border: 1px solid rgba(248,113,113,0.35); color: #fca5a5; padding: 4px 10px; border-radius: 10px; cursor: pointer; font-size: 0.76rem; }
    .path-card h3 { margin: 0 0 6px; font-size: 1.15rem; font-weight: 500; }
    .goal { margin: 0 0 10px; color: #a78bfa; font-size: 0.84rem; }
    .summary { margin: 0; color: #aeb2cc; font-size: 0.86rem; line-height: 1.5; }
  `],
})
export class DashboardComponent implements OnInit {
  readonly auth = inject(AuthService);
  private readonly rec = inject(RecommendationService);

  readonly paths = signal<LearningPathResponse[]>([]);
  readonly loading = signal(true);
  readonly generating = signal(false);
  newGoal = '';

  ngOnInit(): void {
    this.loadPaths();
  }

  loadPaths(): void {
    this.loading.set(true);
    this.rec.getMyPaths().subscribe({
      next: (items) => {
        this.paths.set(items);
        this.loading.set(false);
      },
      error: () => this.loading.set(false),
    });
  }

  generateNew(): void {
    if (!this.newGoal.trim()) return;
    this.generating.set(true);
    this.rec.generatePreview(this.newGoal.trim(), this.auth.currentUser()?.experience_level || 'beginner').subscribe({
      next: () => {
        this.newGoal = '';
        this.generating.set(false);
        this.loadPaths();
      },
      error: () => this.generating.set(false),
    });
  }

  removePath(id: number): void {
    this.rec.deletePath(id).subscribe(() => this.loadPaths());
  }
}

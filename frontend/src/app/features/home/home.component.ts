import {
  AfterViewInit,
  Component,
  ElementRef,
  Inject,
  PLATFORM_ID,
  ViewChild,
  computed,
  inject,
  signal,
} from '@angular/core';
import { CommonModule, isPlatformBrowser } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { RouterModule } from '@angular/router';
import gsap from 'gsap';
import { NavbarComponent } from '../../shared/components/navbar/navbar.component';
import { Hero3dComponent } from '../../shared/components/hero-3d/hero-3d.component';
import { AuroraBackgroundComponent } from '../../shared/components/aurora-background/aurora-background.component';
import { RecommendationService } from '../../core/services/recommendation.service';
import {
  CareerOutlookResponse,
  LearningPathResponse,
  PopularPathItem,
  TechNewsItem,
  YoutubeVideo,
} from '../../core/models/learning-path.model';

@Component({
  selector: 'app-home',
  standalone: true,
  imports: [
    CommonModule,
    FormsModule,
    RouterModule,
    NavbarComponent,
    Hero3dComponent,
    AuroraBackgroundComponent,
  ],
  templateUrl: './home.component.html',
  styleUrl: './home.component.scss',
})
export class HomeComponent implements AfterViewInit {
  private readonly recService = inject(RecommendationService);
  private readonly isBrowser: boolean;

  @ViewChild('resultsSection', { static: false })
  resultsRef?: ElementRef<HTMLElement>;

  readonly goalInput = signal('');
  readonly selectedLevel = signal<'beginner' | 'intermediate' | 'advanced'>('beginner');
  readonly validationError = signal('');
  readonly apiError = signal('');
  readonly isSearching = signal(false);
  readonly generatedPath = signal<LearningPathResponse | null>(null);
  readonly cardTilts = signal<Record<string, string>>({});
  readonly newsItems = signal<TechNewsItem[]>([]);
  readonly newsLoading = signal(true);
  readonly newsCategory = signal<string>('all');
  readonly newsCategories = signal<Array<{ id: string; label: string }>>([]);
  readonly newsUpdatedAt = signal<string | null>(null);
  readonly filteredNews = computed(() => {
    const cat = this.newsCategory();
    const items = this.newsItems();
    return (cat === 'all' ? items : items.filter((i) => i.category_id === cat)).slice(0, 12);
  });

  readonly careers = signal<CareerOutlookResponse | null>(null);
  readonly careersLoading = signal(true);
  readonly careerMax = computed(() => Math.max(1, ...(this.careers()?.careers ?? []).map((c) => c.share)));

  readonly skillChips = ['Python', 'Web Dev', 'Data Science', 'UI/UX'];
  readonly levels: Array<{ id: 'beginner' | 'intermediate' | 'advanced'; label: string }> = [
    { id: 'beginner', label: 'Beginner' },
    { id: 'intermediate', label: 'Intermediate' },
    { id: 'advanced', label: 'Advanced' },
  ];

  readonly popularPaths: PopularPathItem[] = [
    {
      id: 'web-dev',
      title: 'Web Development',
      goalQuery: 'Full-Stack Web Development with Angular and Django',
      icon: 'code',
      stepsCount: 6,
      duration: '12 weeks',
      level: 'Beginner Friendly',
      accent: 'purple',
      description: 'HTML, modern CSS, TypeScript, Angular, REST APIs, and cloud deployment.',
    },
    {
      id: 'data-science',
      title: 'Data Science',
      goalQuery: 'Data Science with Python, SQL, Pandas and Visualization',
      icon: 'chart',
      stepsCount: 5,
      duration: '10 weeks',
      level: 'Beginner to Pro',
      accent: 'blue',
      description: 'Python analytics, SQL querying, statistics, storytelling dashboards, and labs.',
    },
    {
      id: 'ai-ml',
      title: 'AI / ML',
      goalQuery: 'Machine Learning and Applied Generative AI Engineering',
      icon: 'spark',
      stepsCount: 7,
      duration: '14 weeks',
      level: 'Intermediate',
      accent: 'violet',
      description: 'Scikit-learn, neural networks, LLM orchestration, RAG pipelines, and evaluation.',
    },
    {
      id: 'ui-ux',
      title: 'UI / UX Design',
      goalQuery: 'Product UI/UX Design Systems and Interactive Prototyping',
      icon: 'layers',
      stepsCount: 5,
      duration: '8 weeks',
      level: 'Beginner Friendly',
      accent: 'cyan',
      description: 'User research, wireframing, Figma design systems, accessibility, and motion.',
    },
  ];

  readonly youtubeGroups = computed(() => {
    const path = this.generatedPath();
    if (!path) return [] as Array<{ week: string; topic: string; videos: YoutubeVideo[]; searchUrl: string }>;
    // Every week gets an entry: when the API returned no videos, the template links to a YouTube search.
    return path.roadmap_json.weeks.map((week) => {
      const query = week.youtube_search || `${path.goal} ${week.topic}`;
      return {
        week: week.week_range,
        topic: week.topic,
        videos: path.youtube_json?.[week.week_range] ?? [],
        searchUrl: `https://www.youtube.com/results?search_query=${encodeURIComponent(query)}`,
      };
    });
  });

  constructor(@Inject(PLATFORM_ID) platformId: object) {
    this.isBrowser = isPlatformBrowser(platformId);
  }

  ngAfterViewInit(): void {
    if (!this.isBrowser) return;

    const prefersReduced =
      typeof window.matchMedia === 'function' &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches;

    if (!prefersReduced) {
      gsap.from('.hero-stagger', {
        y: 20,
        opacity: 0,
        duration: 0.65,
        stagger: 0.08,
        ease: 'power3.out',
        clearProps: 'transform,opacity',
      });
    }

    this.loadTechNews();
    this.loadCareers();
  }

  loadTechNews(): void {
    this.newsLoading.set(true);
    this.recService.getTechNews('all').subscribe({
      next: (res) => {
        this.newsItems.set(res.results || []);
        this.newsCategories.set(res.categories || []);
        this.newsUpdatedAt.set(res.updated_at);
        this.newsLoading.set(false);
      },
      error: () => this.newsLoading.set(false),
    });
  }

  loadCareers(): void {
    this.careersLoading.set(true);
    this.recService.getCareerOutlook().subscribe({
      next: (res) => {
        this.careers.set(res);
        this.careersLoading.set(false);
      },
      error: () => this.careersLoading.set(false),
    });
  }

  onCareerSelect(name: string): void {
    this.goalInput.set(`${name} career path`);
    this.validationError.set('');
    this.scrollToSearch();
    this.onSearchSubmit();
  }

  /** "5 min ago", "3 h ago", "2 days ago". */
  timeAgo(iso: string): string {
    const diff = Date.now() - new Date(iso).getTime();
    if (!Number.isFinite(diff)) return '';
    const min = Math.max(0, Math.round(diff / 60000));
    if (min < 1) return 'just now';
    if (min < 60) return `${min} min ago`;
    const h = Math.round(min / 60);
    if (h < 24) return `${h} h ago`;
    const d = Math.round(h / 24);
    return d === 1 ? 'yesterday' : `${d} days ago`;
  }

  onSearchSubmit(): void {
    if (this.isSearching()) {
      return;
    }
    const query = this.goalInput().trim();
    if (!query) {
      this.validationError.set('Please tell us what skill or career goal you want to learn.');
      return;
    }

    this.validationError.set('');
    this.apiError.set('');
    this.isSearching.set(true);

    this.recService.generatePreview(query, this.selectedLevel()).subscribe({
      next: (res) => {
        this.generatedPath.set(res);
        this.isSearching.set(false);
        setTimeout(() => {
          this.resultsRef?.nativeElement.scrollIntoView({ behavior: 'smooth', block: 'start' });
        }, 80);
      },
      error: (err) => {
        this.isSearching.set(false);
        const msg =
          err?.error?.error ||
          err?.error?.detail ||
          'Could not reach the recommendation API. Ensure the backend server is running.';
        this.apiError.set(msg);
      },
    });
  }

  onChipSelect(chip: string): void {
    this.goalInput.set(chip);
    this.validationError.set('');
    this.onSearchSubmit();
  }

  onPopularPathSelect(item: PopularPathItem): void {
    this.goalInput.set(item.goalQuery);
    this.validationError.set('');
    this.onSearchSubmit();
  }

  onCardMouseMove(event: MouseEvent, cardId: string): void {
    if (!this.isBrowser) return;
    if (
      typeof window.matchMedia === 'function' &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches
    ) {
      return;
    }
    const card = event.currentTarget as HTMLElement;
    const rect = card.getBoundingClientRect();
    const x = (event.clientX - rect.left) / rect.width - 0.5;
    const y = (event.clientY - rect.top) / rect.height - 0.5;
    const rotateY = (x * 11).toFixed(2);
    const rotateX = (-y * 11).toFixed(2);
    this.cardTilts.update((prev) => ({
      ...prev,
      [cardId]: `perspective(900px) rotateX(${rotateX}deg) rotateY(${rotateY}deg) translateY(-4px)`,
    }));
  }

  resetCardTilt(cardId: string): void {
    this.cardTilts.update((prev) => ({
      ...prev,
      [cardId]: 'perspective(900px) rotateX(0deg) rotateY(0deg) translateY(0px)',
    }));
  }

  scrollToSearch(): void {
    if (!this.isBrowser) return;
    const input = document.getElementById('hero-goal-input');
    input?.scrollIntoView({ behavior: 'smooth', block: 'center' });
    input?.focus();
  }
}

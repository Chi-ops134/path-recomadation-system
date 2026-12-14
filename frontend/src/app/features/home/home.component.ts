import {
  AfterViewInit,
  Component,
  ElementRef,
  Inject,
  OnDestroy,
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
import { RobotSceneComponent } from '../../shared/components/robot-scene/robot-scene.component';
import { Roadmap3dComponent } from '../../shared/components/roadmap-3d/roadmap-3d.component';
import { RecommendationService } from '../../core/services/recommendation.service';
import {
  LearningPathResponse,
  PopularPathItem,
  RoadmapNode3D,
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
    RobotSceneComponent,
    Roadmap3dComponent,
  ],
  templateUrl: './home.component.html',
  styleUrl: './home.component.scss',
})
export class HomeComponent implements AfterViewInit, OnDestroy {
  private readonly recService = inject(RecommendationService);
  private readonly isBrowser: boolean;

  @ViewChild('howItWorksSection', { static: false })
  howItWorksRef?: ElementRef<HTMLElement>;

  @ViewChild('resultsSection', { static: false })
  resultsRef?: ElementRef<HTMLElement>;

  readonly goalInput = signal('');
  readonly selectedLevel = signal<'beginner' | 'intermediate' | 'advanced'>('beginner');
  readonly validationError = signal('');
  readonly apiError = signal('');
  readonly isSearching = signal(false);
  readonly generatedPath = signal<LearningPathResponse | null>(null);
  readonly howLineActive = signal(false);
  readonly cardTilts = signal<Record<string, string>>({});
  readonly newsItems = signal<TechNewsItem[]>([]);
  readonly newsLoading = signal(false);
  readonly newsCategory = signal<'all' | 'ai' | 'jobs' | 'layoffs'>('all');
  readonly newsTabs: Array<{ id: 'all' | 'ai' | 'jobs' | 'layoffs'; label: string }> = [
    { id: 'all', label: 'All Updates' },
    { id: 'ai', label: 'AI & New Tech' },
    { id: 'jobs', label: 'Job Market' },
    { id: 'layoffs', label: 'Layoffs & Hiring' },
  ];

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

  readonly roadmapNodes = computed<RoadmapNode3D[]>(() => {
    const live = this.generatedPath();
    if (!live || !live.roadmap_json?.weeks?.length) {
      return [
        {
          id: 'sample-1',
          step: 1,
          title: 'Foundations',
          courseName: 'HTML, Modern CSS & Git Essentials',
          duration: '2 weeks',
          state: 'done',
          summary: 'Build responsive semantic layouts and version-control every project.',
          topics: ['HTML5', 'CSS Grid', 'Git'],
        },
        {
          id: 'sample-2',
          step: 2,
          title: 'Core Logic',
          courseName: 'TypeScript & Async Web APIs',
          duration: '3 weeks',
          state: 'done',
          summary: 'Master type-safe client logic, RxJS streams, and REST data handling.',
          topics: ['TypeScript', 'RxJS', 'REST'],
        },
        {
          id: 'sample-3',
          step: 3,
          title: '3D & UI',
          courseName: 'Angular Standalone + Three.js WebGL',
          duration: '3 weeks',
          state: 'current',
          summary: 'Design high-contrast interactive WebGL experiences and smooth UI motion.',
          topics: ['Angular', 'Three.js', 'WebGL'],
        },
        {
          id: 'sample-4',
          step: 4,
          title: 'Backend Scale',
          courseName: 'Django REST, Redis & Rate Limiting',
          duration: '2 weeks',
          state: 'locked',
          summary: 'Protect endpoints with JWT rotation, throttling, and fast Redis caching.',
          topics: ['Django REST', 'Redis', 'JWT'],
        },
        {
          id: 'sample-5',
          step: 5,
          title: 'Launch',
          courseName: 'Testing, CI/CD & Production Deploy',
          duration: '2 weeks',
          state: 'locked',
          summary: 'Ship tested builds automatically with GitHub Actions, HTTPS, and CDN.',
          topics: ['Tests', 'GitHub Actions', 'HTTPS'],
        },
      ];
    }

    return live.roadmap_json.weeks.map((week, idx) => ({
      id: `live-step-${idx + 1}`,
      step: idx + 1,
      title: week.week_range,
      courseName: week.topic,
      duration: week.week_range,
      state: idx === 0 ? 'done' : idx === 1 ? 'current' : 'locked',
      summary: week.description,
      topics: week.resources.slice(0, 3),
    }));
  });

  readonly youtubeGroups = computed(() => {
    const path = this.generatedPath();
    if (!path?.youtube_json) return [] as Array<{ week: string; videos: YoutubeVideo[] }>;
    return Object.entries(path.youtube_json)
      .filter(([, videos]) => Array.isArray(videos) && videos.length > 0)
      .map(([week, videos]) => ({ week, videos }));
  });

  private intersectionObserver?: IntersectionObserver;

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

    if (typeof IntersectionObserver !== 'undefined' && this.howItWorksRef?.nativeElement) {
      this.intersectionObserver = new IntersectionObserver(
        (entries) => {
          if (entries.some((e) => e.isIntersecting)) {
            this.howLineActive.set(true);
          }
        },
        { threshold: 0.3 }
      );
      this.intersectionObserver.observe(this.howItWorksRef.nativeElement);
    } else {
      this.howLineActive.set(true);
    }

    this.loadTechNews('all');
  }

  loadTechNews(category: 'all' | 'ai' | 'jobs' | 'layoffs'): void {
    this.newsCategory.set(category);
    this.newsLoading.set(true);
    this.recService.getTechNews(category).subscribe({
      next: (res) => {
        this.newsItems.set((res.results || []).slice(0, 10));
        this.newsLoading.set(false);
      },
      error: () => {
        this.newsLoading.set(false);
      },
    });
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

  onStartRoadmapNode(node: RoadmapNode3D): void {
    if (!this.generatedPath()) {
      this.goalInput.set(node.courseName);
      this.onSearchSubmit();
    } else {
      this.resultsRef?.nativeElement.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }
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

  ngOnDestroy(): void {
    this.intersectionObserver?.disconnect();
  }
}

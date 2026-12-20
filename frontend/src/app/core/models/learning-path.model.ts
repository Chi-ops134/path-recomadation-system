export interface YoutubeVideo {
  title: string;
  channel: string;
  thumbnail: string;
  url: string;
  video_id: string;
}

export interface RoadmapWeek {
  week_range: string;
  topic: string;
  description: string;
  resources: string[];
  youtube_search?: string;
}

export interface RoadmapData {
  title: string;
  summary: string;
  total_weeks: number;
  weeks: RoadmapWeek[];
  skills_gained: string[];
  final_outcome: string;
  tips: string[];
}

export interface LearningPathResponse {
  id?: number;
  title: string;
  goal: string;
  level?: string;
  cached?: boolean;
  why_recommended?: string;
  roadmap_json: RoadmapData;
  youtube_json: Record<string, YoutubeVideo[]>;
  created_at?: string;
}

export interface PopularPathItem {
  id: string;
  title: string;
  goalQuery: string;
  icon: string;
  stepsCount: number;
  duration: string;
  level: string;
  accent: string;
  description: string;
}

export interface TechNewsItem {
  id: string;
  title: string;
  url: string;
  source: string;
  category: string;
  category_id: string;
  published_at: string;
}

export interface TechNewsResponse {
  count: number;
  updated_at: string | null;
  categories: Array<{ id: string; label: string }>;
  results: TechNewsItem[];
}

export interface CareerTrend {
  id: string;
  name: string;
  share: number;
  previous_share: number;
  change: number;
  outlook: 'rising' | 'steady' | 'cooling';
}

export interface CareerOutlookResponse {
  updated_at: string | null;
  source?: string;
  source_url?: string;
  current_month?: string;
  baseline_month?: string;
  posts_analyzed?: number;
  careers: CareerTrend[];
}

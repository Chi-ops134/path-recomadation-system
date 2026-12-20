import { Injectable, inject } from '@angular/core';
import { HttpClient, HttpHeaders } from '@angular/common/http';
import { Observable } from 'rxjs';
import { CareerOutlookResponse, LearningPathResponse, TechNewsResponse } from '../models/learning-path.model';
import { AuthService } from './auth.service';

@Injectable({ providedIn: 'root' })
export class RecommendationService {
  private readonly http = inject(HttpClient);
  private readonly auth = inject(AuthService);

  generatePreview(goal: string, level = 'beginner'): Observable<LearningPathResponse> {
    const token = this.auth.getToken();
    const headers = token
      ? new HttpHeaders({ Authorization: `Bearer ${token}` })
      : undefined;

    return this.http.post<LearningPathResponse>(
      '/api/v1/recommendations/preview/',
      { goal, level },
      { headers, withCredentials: true }
    );
  }

  getMyPaths(): Observable<LearningPathResponse[]> {
    const token = this.auth.getToken();
    const headers = token
      ? new HttpHeaders({ Authorization: `Bearer ${token}` })
      : undefined;

    return this.http.get<LearningPathResponse[]>('/api/v1/paths/', {
      headers,
      withCredentials: true,
    });
  }

  deletePath(id: number): Observable<void> {
    const token = this.auth.getToken();
    const headers = token
      ? new HttpHeaders({ Authorization: `Bearer ${token}` })
      : undefined;

    return this.http.delete<void>(`/api/v1/paths/${id}/`, {
      headers,
      withCredentials: true,
    });
  }

  getTechNews(category = 'all'): Observable<TechNewsResponse> {
    return this.http.get<TechNewsResponse>('/api/v1/news/', {
      params: { category },
    });
  }

  getCareerOutlook(): Observable<CareerOutlookResponse> {
    return this.http.get<CareerOutlookResponse>('/api/v1/careers/outlook/');
  }
}

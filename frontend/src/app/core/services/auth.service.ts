import { Injectable, signal, inject } from '@angular/core';
import { HttpClient } from '@angular/common/http';
import { Router } from '@angular/router';
import { Observable, tap, catchError, of } from 'rxjs';

export interface UserProfile {
  id: number;
  username: string;
  email: string;
  role: 'admin' | 'student';
  full_name: string;
  bio: string;
  skills: string;
  interests: string;
  learning_goals: string;
  experience_level: 'beginner' | 'intermediate' | 'advanced';
  profile_picture?: string | null;
}

export interface AuthResponse {
  user: UserProfile;
  access: string;
}

@Injectable({ providedIn: 'root' })
export class AuthService {
  private readonly http = inject(HttpClient);
  private readonly router = inject(Router);
  private readonly tokenKey = 'learnpath_access_token';

  readonly currentUser = signal<UserProfile | null>(null);
  readonly isAuthenticated = signal<boolean>(false);

  constructor() {
    if (typeof window !== 'undefined') {
      const token = localStorage.getItem(this.tokenKey);
      if (token) {
        this.isAuthenticated.set(true);
        this.fetchMe().subscribe();
      }
    }
  }

  getToken(): string | null {
    if (typeof window === 'undefined') return null;
    return localStorage.getItem(this.tokenKey);
  }

  login(username: string, password: string): Observable<AuthResponse> {
    return this.http
      .post<AuthResponse>('/api/v1/auth/login/', { username, password }, { withCredentials: true })
      .pipe(
        tap((res) => {
          localStorage.setItem(this.tokenKey, res.access);
          this.currentUser.set(res.user);
          this.isAuthenticated.set(true);
        })
      );
  }

  register(payload: Record<string, string>): Observable<AuthResponse> {
    return this.http
      .post<AuthResponse>('/api/v1/auth/register/', payload, { withCredentials: true })
      .pipe(
        tap((res) => {
          localStorage.setItem(this.tokenKey, res.access);
          this.currentUser.set(res.user);
          this.isAuthenticated.set(true);
        })
      );
  }

  fetchMe(): Observable<UserProfile | null> {
    const token = this.getToken();
    if (!token) return of(null);
    return this.http
      .get<UserProfile>('/api/v1/auth/me/', {
        headers: { Authorization: `Bearer ${token}` },
        withCredentials: true,
      })
      .pipe(
        tap((user) => {
          this.currentUser.set(user);
          this.isAuthenticated.set(true);
        }),
        catchError(() => {
          this.clearSession();
          return of(null);
        })
      );
  }

  logout(): void {
    const token = this.getToken();
    this.http
      .post(
        '/api/v1/auth/logout/',
        {},
        {
          headers: token ? { Authorization: `Bearer ${token}` } : {},
          withCredentials: true,
        }
      )
      .pipe(catchError(() => of(null)))
      .subscribe(() => {
        this.clearSession();
        this.router.navigate(['/']);
      });
  }

  private clearSession(): void {
    if (typeof window !== 'undefined') {
      localStorage.removeItem(this.tokenKey);
    }
    this.currentUser.set(null);
    this.isAuthenticated.set(false);
  }
}

import logging
import time
from django.conf import settings
from django.contrib.auth import authenticate
from django.contrib.auth.models import User
from django.contrib.auth.password_validation import validate_password
from django.core.cache import cache
from django.core.exceptions import ValidationError as DjangoValidationError
from django.db import connection, transaction
from django.http import HttpResponse
from django.shortcuts import get_object_or_404
from rest_framework import permissions, status, throttling
from rest_framework.response import Response
from rest_framework.views import APIView

from .jwt_auth import (
    JWTCookieOrHeaderAuthentication,
    REFRESH_TTL_SECONDS,
    create_token,
    decode_token,
    revoke_token,
)
from .models import Course, LearningPath, StudentProfile
from .serializers import CourseSerializer, LearningPathSerializer
from .market import fetch_career_outlook, fetch_daily_news
from .services import generate_full_path

logger = logging.getLogger(__name__)


class AIPreviewThrottle(throttling.AnonRateThrottle):
    scope = 'ai_preview'


class LoginRateThrottle(throttling.AnonRateThrottle):
    scope = 'login'


class RegisterRateThrottle(throttling.AnonRateThrottle):
    scope = 'register'


class MarketDataThrottle(throttling.AnonRateThrottle):
    """News and career data are cached, but cap scrapers hammering the endpoints."""
    scope = 'market'


def client_ip(request) -> str:
    """Real client IP, honouring REST_FRAMEWORK['NUM_PROXIES'] (same logic as the throttles)."""
    return throttling.BaseThrottle().get_ident(request) or 'unknown'


def _serialize_user(user: User) -> dict:
    profile = getattr(user, 'profile', None)
    return {
        'id': user.id,
        'username': user.username,
        'email': user.email,
        'role': 'admin' if user.is_staff else 'student',
        'full_name': profile.full_name if profile else user.get_full_name() or user.username,
        'bio': profile.bio if profile else '',
        'skills': profile.skills if profile else '',
        'interests': profile.interests if profile else '',
        'learning_goals': profile.learning_goals if profile else '',
        'experience_level': profile.experience_level if profile else 'beginner',
        'profile_picture': profile.profile_picture.url if (profile and profile.profile_picture) else None,
    }


def _set_refresh_cookie(response: Response, refresh_token: str) -> None:
    response.set_cookie(
        key='learnpath_refresh',
        value=refresh_token,
        max_age=REFRESH_TTL_SECONDS,
        httponly=True,
        secure=not settings.DEBUG,
        samesite='Lax',
        path='/api/v1/auth/',
    )


class TechNewsAPIView(APIView):
    """Today's IT headlines (AI, security, hiring, layoffs, languages), refreshed hourly."""
    authentication_classes = [JWTCookieOrHeaderAuthentication]
    permission_classes = [permissions.AllowAny]
    throttle_classes = [MarketDataThrottle]

    def get(self, request):
        data = fetch_daily_news(category=request.query_params.get('category', 'all'))
        return Response({'count': len(data['results']), **data})


class CareerOutlookAPIView(APIView):
    """Demand for each career path in real job posts, this month vs ~6 months ago."""
    authentication_classes = [JWTCookieOrHeaderAuthentication]
    permission_classes = [permissions.AllowAny]
    throttle_classes = [MarketDataThrottle]

    def get(self, request):
        return Response(fetch_career_outlook())


class HealthCheckAPIView(APIView):
    permission_classes = [permissions.AllowAny]
    authentication_classes = []

    def get(self, request):
        db_ok = True
        try:
            with connection.cursor() as cursor:
                cursor.execute('SELECT 1')
        except Exception:
            db_ok = False

        cache_ok = True
        try:
            cache.set('health_ping', 'ok', timeout=5)
            cache_ok = cache.get('health_ping') == 'ok'
        except Exception:
            cache_ok = False

        cache_backend = settings.CACHES['default']['BACKEND'].rsplit('.', 1)[-1]
        status_code = status.HTTP_200_OK if (db_ok and cache_ok) else status.HTTP_503_SERVICE_UNAVAILABLE
        return Response({
            'status': 'healthy' if (db_ok and cache_ok) else 'degraded',
            'database': 'up' if db_ok else 'down',
            'cache': cache_backend if cache_ok else 'down',
            'timestamp': int(time.time()),
        }, status=status_code)


class RegisterAPIView(APIView):
    permission_classes = [permissions.AllowAny]
    authentication_classes = []
    throttle_classes = [RegisterRateThrottle]

    @transaction.atomic
    def post(self, request):
        data = request.data
        username = (data.get('username') or '').strip()
        email = (data.get('email') or '').strip().lower()
        password = data.get('password') or ''
        full_name = (data.get('full_name') or username).strip()
        skills = (data.get('skills') or '').strip()
        interests = (data.get('interests') or '').strip()
        learning_goals = (data.get('learning_goals') or '').strip()
        experience_level = data.get('experience_level') or 'beginner'

        if not username or not email or not password:
            return Response(
                {'error': 'username, email, and password are required.'},
                status=status.HTTP_400_BAD_REQUEST,
            )
        if experience_level not in {'beginner', 'intermediate', 'advanced'}:
            return Response(
                {'error': 'experience_level must be beginner, intermediate, or advanced.'},
                status=status.HTTP_400_BAD_REQUEST,
            )
        if User.objects.filter(username__iexact=username).exists():
            return Response({'error': 'Username is already taken.'}, status=status.HTTP_409_CONFLICT)
        if User.objects.filter(email__iexact=email).exists():
            return Response({'error': 'Email is already registered.'}, status=status.HTTP_409_CONFLICT)

        try:
            validate_password(password)
        except DjangoValidationError as exc:
            return Response({'error': ' '.join(exc.messages)}, status=status.HTTP_400_BAD_REQUEST)

        user = User.objects.create_user(username=username, email=email, password=password)
        StudentProfile.objects.create(
            user=user,
            full_name=full_name,
            skills=skills,
            interests=interests,
            learning_goals=learning_goals,
            experience_level=experience_level,
        )

        access_token, _ = create_token(user, 'access')
        refresh_token, _ = create_token(user, 'refresh')
        resp = Response({'user': _serialize_user(user), 'access': access_token}, status=status.HTTP_201_CREATED)
        _set_refresh_cookie(resp, refresh_token)
        return resp


class LoginAPIView(APIView):
    permission_classes = [permissions.AllowAny]
    authentication_classes = []
    throttle_classes = [LoginRateThrottle]

    def post(self, request):
        username = (request.data.get('username') or '').strip()
        password = request.data.get('password') or ''
        ip = client_ip(request)
        lock_key = f'login_attempts:{ip}:{username.lower()}'
        attempts = cache.get(lock_key, 0)

        if attempts >= 5:
            return Response(
                {'error': 'Too many failed login attempts. Please try again in 5 minutes.'},
                status=status.HTTP_429_TOO_MANY_REQUESTS,
            )

        user = authenticate(request, username=username, password=password)
        if not user:
            cache.set(lock_key, attempts + 1, timeout=300)
            return Response(
                {'error': 'Invalid username or password.'},
                status=status.HTTP_401_UNAUTHORIZED,
            )

        cache.delete(lock_key)
        StudentProfile.objects.get_or_create(
            user=user,
            defaults={
                'full_name': user.get_full_name() or user.username,
                'skills': '',
                'interests': '',
                'learning_goals': '',
                'experience_level': 'beginner',
            },
        )
        access_token, _ = create_token(user, 'access')
        refresh_token, _ = create_token(user, 'refresh')
        resp = Response({'user': _serialize_user(user), 'access': access_token})
        _set_refresh_cookie(resp, refresh_token)
        return resp


class RefreshAPIView(APIView):
    permission_classes = [permissions.AllowAny]
    authentication_classes = []

    def post(self, request):
        refresh_token = request.COOKIES.get('learnpath_refresh') or request.data.get('refresh')
        if not refresh_token:
            return Response({'error': 'Refresh token missing.'}, status=status.HTTP_401_UNAUTHORIZED)

        payload = decode_token(refresh_token, expected_type='refresh')
        revoke_token(payload.get('jti', ''))

        user = get_object_or_404(User, pk=int(payload['sub']), is_active=True)
        new_access, _ = create_token(user, 'access')
        new_refresh, _ = create_token(user, 'refresh')
        resp = Response({'access': new_access})
        _set_refresh_cookie(resp, new_refresh)
        return resp


class LogoutAPIView(APIView):
    permission_classes = [permissions.AllowAny]

    def post(self, request):
        refresh_token = request.COOKIES.get('learnpath_refresh')
        if refresh_token:
            try:
                payload = decode_token(refresh_token, expected_type='refresh')
                revoke_token(payload.get('jti', ''))
            except Exception:
                pass
        resp = Response({'detail': 'Logged out successfully.'})
        resp.delete_cookie('learnpath_refresh', path='/api/v1/auth/')
        return resp


class MeAPIView(APIView):
    authentication_classes = [JWTCookieOrHeaderAuthentication]
    permission_classes = [permissions.IsAuthenticated]

    def get(self, request):
        return Response(_serialize_user(request.user))


class RecommendationPreviewAPIView(APIView):
    authentication_classes = [JWTCookieOrHeaderAuthentication]
    permission_classes = [permissions.AllowAny]
    throttle_classes = [AIPreviewThrottle]

    def post(self, request):
        goal = (request.data.get('goal') or '').strip()
        level = (request.data.get('level') or 'beginner').strip().lower()
        if level not in {'beginner', 'intermediate', 'advanced'}:
            level = 'beginner'

        if not goal:
            return Response(
                {'error': 'Please enter what you want to learn.'},
                status=status.HTTP_400_BAD_REQUEST,
            )
        if len(goal) > 300:
            return Response(
                {'error': 'Goal must be 300 characters or fewer.'},
                status=status.HTTP_400_BAD_REQUEST,
            )

        if request.user and request.user.is_authenticated:
            profile, _ = StudentProfile.objects.get_or_create(
                user=request.user,
                defaults={
                    'full_name': request.user.get_full_name() or request.user.username,
                    'skills': '',
                    'interests': goal,
                    'learning_goals': goal,
                    'experience_level': level,
                },
            )
            subject = profile
            why_reason = f"Matches your goal + {profile.experience_level} level + current skills"
        else:
            subject = {
                'full_name': 'Explorer',
                'experience_level': level,
                'skills': '',
                'interests': goal,
            }
            why_reason = f"Matches your goal + {level} level"

        roadmap, youtube_videos, was_cached = generate_full_path(subject, goal, use_cache=True)

        saved_id = None
        if request.user and request.user.is_authenticated and hasattr(request.user, 'profile'):
            path_obj = LearningPath.objects.create(
                student=request.user.profile,
                title=roadmap.get('title', goal.title())[:200],
                goal=goal,
                experience_level=level,
                roadmap_json=roadmap,
                youtube_json=youtube_videos,
            )
            saved_id = path_obj.id

        return Response({
            'id': saved_id,
            'title': roadmap.get('title', goal),
            'goal': goal,
            'level': level,
            'cached': was_cached,
            'why_recommended': why_reason,
            'roadmap_json': roadmap,
            'youtube_json': youtube_videos,
        }, status=status.HTTP_200_OK)


class LearningPathListCreateAPIView(APIView):
    authentication_classes = [JWTCookieOrHeaderAuthentication]
    permission_classes = [permissions.IsAuthenticated]

    def get(self, request):
        if request.user.is_staff:
            qs = LearningPath.objects.select_related('student').all()
        else:
            profile = get_object_or_404(StudentProfile, user=request.user)
            qs = LearningPath.objects.filter(student=profile)
        return Response(LearningPathSerializer(qs[:50], many=True).data)

    def post(self, request):
        profile = get_object_or_404(StudentProfile, user=request.user)
        goal = (request.data.get('goal') or '').strip()
        if not goal:
            return Response({'error': 'goal is required.'}, status=status.HTTP_400_BAD_REQUEST)
        roadmap, youtube_videos, _ = generate_full_path(profile, goal, use_cache=True)
        path_obj = LearningPath.objects.create(
            student=profile,
            title=roadmap.get('title', 'My Learning Path')[:200],
            goal=goal,
            experience_level=profile.experience_level,
            roadmap_json=roadmap,
            youtube_json=youtube_videos,
        )
        return Response(LearningPathSerializer(path_obj).data, status=status.HTTP_201_CREATED)


class LearningPathDetailAPIView(APIView):
    authentication_classes = [JWTCookieOrHeaderAuthentication]
    permission_classes = [permissions.IsAuthenticated]

    def _get_object(self, request, pk: int) -> LearningPath:
        if request.user.is_staff:
            return get_object_or_404(LearningPath, pk=pk)
        profile = get_object_or_404(StudentProfile, user=request.user)
        return get_object_or_404(LearningPath, pk=pk, student=profile)

    def get(self, request, pk: int):
        return Response(LearningPathSerializer(self._get_object(request, pk)).data)

    def patch(self, request, pk: int):
        path_obj = self._get_object(request, pk)
        completed = request.data.get('completed_weeks')
        if isinstance(completed, list):
            path_obj.completed_weeks = [str(item) for item in completed]
            path_obj.save(update_fields=['completed_weeks'])
        return Response(LearningPathSerializer(path_obj).data)

    def delete(self, request, pk: int):
        path_obj = self._get_object(request, pk)
        path_obj.delete()
        return Response(status=status.HTTP_204_NO_CONTENT)


class CourseCatalogAPIView(APIView):
    permission_classes = [permissions.AllowAny]

    def get(self, request):
        qs = Course.objects.all().order_by('id')
        return Response(CourseSerializer(qs, many=True).data)


class OpenAPISchemaAPIView(APIView):
    permission_classes = [permissions.AllowAny]
    authentication_classes = []

    def get(self, request):
        schema = {
            'openapi': '3.0.3',
            'info': {
                'title': 'LearnPath AI API',
                'version': '1.0.0',
                'description': 'REST API for personalized AI learning path generation, YouTube tutorial curation, and user progress.',
            },
            'paths': {
                '/api/v1/health/': {'get': {'summary': 'Service, DB, and Cache health check'}},
                '/api/v1/auth/register/': {'post': {'summary': 'Register user + StudentProfile and issue JWT'}},
                '/api/v1/auth/login/': {'post': {'summary': 'Login with brute-force protection and JWT'}},
                '/api/v1/auth/refresh/': {'post': {'summary': 'Rotate refresh token and issue new access JWT'}},
                '/api/v1/auth/logout/': {'post': {'summary': 'Revoke refresh token cookie'}},
                '/api/v1/auth/me/': {'get': {'summary': 'Get authenticated student profile'}},
                '/api/v1/recommendations/preview/': {'post': {'summary': 'Generate cached AI roadmap + YouTube videos'}},
                '/api/v1/paths/': {'get': {'summary': 'List user paths'}, 'post': {'summary': 'Create saved learning path'}},
                '/api/v1/paths/{id}/': {'get': {'summary': 'Retrieve path'}, 'patch': {'summary': 'Update completed steps'}, 'delete': {'summary': 'Delete path'}},
                '/api/v1/courses/': {'get': {'summary': 'List available courses'}},
            },
        }
        return Response(schema)


class SwaggerUIView(APIView):
    permission_classes = [permissions.AllowAny]
    authentication_classes = []

    def get(self, request):
        html = """<!doctype html>
<html>
<head>
  <title>LearnPath AI — API Docs</title>
  <link rel="stylesheet" href="https://unpkg.com/swagger-ui-dist@5/swagger-ui.css">
</head>
<body style="margin:0;background:#0a0912;">
  <div id="swagger-ui"></div>
  <script src="https://unpkg.com/swagger-ui-dist@5/swagger-ui-bundle.js"></script>
  <script>
    SwaggerUIBundle({ url: '/api/v1/schema/', dom_id: '#swagger-ui' });
  </script>
</body>
</html>"""
        return HttpResponse(html)

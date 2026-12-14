from unittest.mock import patch
from django.contrib.auth.models import User
from django.core.cache import cache
from django.test import TestCase
from rest_framework import status
from rest_framework.test import APIClient

from annonymous.models import LearningPath, StudentProfile


class ApiV1SecurityAndWorkflowTests(TestCase):
    def setUp(self):
        cache.clear()
        self.client = APIClient()

    def test_health_endpoint_ok(self):
        resp = self.client.get('/api/v1/health/')
        self.assertEqual(resp.status_code, status.HTTP_200_OK)
        self.assertEqual(resp.data['status'], 'healthy')
        self.assertEqual(resp.data['database'], 'up')

    def test_legacy_and_v1_paths_require_auth(self):
        self.assertEqual(self.client.get('/api/v1/paths/').status_code, status.HTTP_401_UNAUTHORIZED)
        self.assertEqual(self.client.get('/api/paths/').status_code, status.HTTP_401_UNAUTHORIZED)
        self.assertEqual(self.client.get('/api/students/').status_code, status.HTTP_401_UNAUTHORIZED)

    def test_register_login_refresh_and_me_flow(self):
        reg = self.client.post('/api/v1/auth/register/', {
            'username': 'alice',
            'email': 'alice@example.com',
            'password': 'StrongPassword!2026',
            'full_name': 'Alice Dev',
            'skills': 'Python',
            'interests': 'AI',
            'learning_goals': 'ML Engineer',
            'experience_level': 'beginner',
        }, format='json')
        self.assertEqual(reg.status_code, status.HTTP_201_CREATED)
        token = reg.data['access']

        me = self.client.get('/api/v1/auth/me/', HTTP_AUTHORIZATION=f'Bearer {token}')
        self.assertEqual(me.status_code, status.HTTP_200_OK)
        self.assertEqual(me.data['username'], 'alice')
        self.assertEqual(me.data['role'], 'student')

        # Refresh token rotation
        refresh_resp = self.client.post('/api/v1/auth/refresh/')
        self.assertEqual(refresh_resp.status_code, status.HTTP_200_OK)
        self.assertIn('access', refresh_resp.data)

    def test_login_brute_force_protection(self):
        User.objects.create_user(username='bob', email='bob@example.com', password='StrongPassword!2026')
        for _ in range(5):
            r = self.client.post('/api/v1/auth/login/', {'username': 'bob', 'password': 'wrong'}, format='json')
            self.assertEqual(r.status_code, status.HTTP_401_UNAUTHORIZED)

        locked = self.client.post('/api/v1/auth/login/', {'username': 'bob', 'password': 'StrongPassword!2026'}, format='json')
        self.assertEqual(locked.status_code, status.HTTP_429_TOO_MANY_REQUESTS)

    def test_recommendation_preview_validation_and_generation(self):
        bad = self.client.post('/api/v1/recommendations/preview/', {'goal': '   '}, format='json')
        self.assertEqual(bad.status_code, status.HTTP_400_BAD_REQUEST)

        fake_roadmap = {
            'title': 'Python Web Mastery',
            'summary': 'Structured plan.',
            'total_weeks': 8,
            'weeks': [
                {
                    'week_range': 'Week 1-2',
                    'topic': 'Python Basics',
                    'description': 'Syntax and data structures.',
                    'resources': ['Official Docs'],
                }
            ],
            'skills_gained': ['Python'],
            'final_outcome': 'Build APIs.',
            'tips': ['Practice daily'],
        }
        fake_yt = {
            'Week 1-2': [
                {
                    'title': 'Python Full Course',
                    'channel': 'TechChannel',
                    'thumbnail': 'https://i.ytimg.com/vi/test/mqdefault.jpg',
                    'url': 'https://www.youtube.com/watch?v=test',
                    'video_id': 'test',
                }
            ]
        }
        with patch('annonymous.api_v1.generate_full_path', return_value=(fake_roadmap, fake_yt, False)):
            ok = self.client.post('/api/v1/recommendations/preview/', {'goal': 'Python', 'level': 'beginner'}, format='json')
        self.assertEqual(ok.status_code, status.HTTP_200_OK)
        self.assertEqual(ok.data['title'], 'Python Web Mastery')
        self.assertIn('Week 1-2', ok.data['youtube_json'])

    def test_user_cannot_access_other_users_learning_path(self):
        u1 = User.objects.create_user(username='u1', email='u1@example.com', password='StrongPassword!2026')
        p1 = StudentProfile.objects.create(user=u1, full_name='U1', skills='Py', interests='AI', learning_goals='ML')
        lp = LearningPath.objects.create(
            student=p1,
            title='U1 Path',
            goal='ML',
            roadmap_json={'title': 'U1 Path', 'weeks': [], 'total_weeks': 4},
        )

        self.client.post('/api/v1/auth/register/', {
            'username': 'u2',
            'email': 'u2@example.com',
            'password': 'StrongPassword!2026',
            'full_name': 'U2',
        }, format='json')
        login = self.client.post('/api/v1/auth/login/', {'username': 'u2', 'password': 'StrongPassword!2026'}, format='json')
        u2_token = login.data['access']

        forbidden = self.client.get(f'/api/v1/paths/{lp.id}/', HTTP_AUTHORIZATION=f'Bearer {u2_token}')
        self.assertEqual(forbidden.status_code, status.HTTP_404_NOT_FOUND)

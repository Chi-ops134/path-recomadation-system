from unittest.mock import MagicMock, patch
from django.contrib.auth.models import User
from django.conf import settings
from django.core.cache import cache
from django.test import TestCase, override_settings
from rest_framework import status
from rest_framework.settings import api_settings
from rest_framework.test import APIClient

from annonymous import videos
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


GOOGLE_RSS = b"""<?xml version="1.0"?><rss><channel>
<item><title>Bank hit by AI-powered cyberattack - Reuters</title><link>https://example.com/a</link>
<pubDate>Fri, 18 Dec 2026 10:00:00 GMT</pubDate><source url="https://reuters.com">Reuters</source></item>
<item><title>Bank hit by AI-powered cyberattack - Mint</title><link>https://example.com/dup</link>
<pubDate>Fri, 18 Dec 2026 09:00:00 GMT</pubDate><source url="https://mint.com">Mint</source></item>
</channel></rss>"""


class _FakeResp:
    def __init__(self, status=200, content=b"", payload=None):
        self.status_code, self.content, self._payload = status, content, payload

    def raise_for_status(self):
        if self.status_code >= 400:
            raise RuntimeError(f"HTTP {self.status_code}")

    def json(self):
        return self._payload


class MarketDataTests(TestCase):
    def setUp(self):
        cache.clear()
        self.client = APIClient()

    def _fake_get(self, url, params=None, **kwargs):
        if "news.google.com" in url:
            if "cyberattack" in params["q"]:
                return _FakeResp(content=GOOGLE_RSS)
            # A distinct story per category search.
            topic = params["q"].split()[0].strip("(")
            return _FakeResp(content=GOOGLE_RSS.replace(b"Bank hit by AI-powered cyberattack", f"Story on {topic}".encode()))
        if url.endswith("/search"):  # HN stories
            return _FakeResp(payload={"hits": [
                {"objectID": "1", "title": "Rust 2.0 released", "url": "https://example.com/rust", "created_at_i": 1797000000},
            ]})
        if url.endswith("/search_by_date"):  # hiring threads, newest first
            return _FakeResp(payload={"hits": [
                {"objectID": str(100 - i), "title": f"Ask HN: Who is hiring? (Month {i})"} for i in range(8)
            ]})
        if "/items/100" in url:  # current month: 2 posts, both Python, one Rust
            return _FakeResp(payload={"children": [{"text": "Python &amp; Rust engineers"}, {"text": "Senior <b>Python</b> dev"}]})
        if "/items/" in url:  # baseline: 4 posts, one Python
            return _FakeResp(payload={"children": [{"text": "Python"}, {"text": "Java"}, {"text": "PHP"}, {"text": "Go"}]})
        raise AssertionError(f"unexpected url {url}")

    def test_news_endpoint_returns_deduplicated_live_items(self):
        with patch("annonymous.market.requests.get", side_effect=self._fake_get):
            resp = self.client.get("/api/v1/news/")
        self.assertEqual(resp.status_code, status.HTTP_200_OK)
        titles = [i["title"] for i in resp.data["results"]]
        # " - Source" suffix stripped and the same story from two outlets kept once per category.
        self.assertIn("Bank hit by AI-powered cyberattack", titles)
        self.assertEqual(titles.count("Bank hit by AI-powered cyberattack"), 1)
        self.assertIn("Rust 2.0 released", titles)
        self.assertTrue(resp.data["updated_at"])
        self.assertEqual({c["id"] for c in resp.data["categories"]}, {"ai", "security", "jobs", "layoffs", "dev"})

    def test_news_category_filter(self):
        with patch("annonymous.market.requests.get", side_effect=self._fake_get):
            resp = self.client.get("/api/v1/news/?category=dev")
        self.assertTrue(resp.data["results"])
        self.assertTrue(all(i["category_id"] == "dev" for i in resp.data["results"]))

    def test_news_serves_last_good_copy_when_sources_fail(self):
        with patch("annonymous.market.requests.get", side_effect=self._fake_get):
            first = self.client.get("/api/v1/news/").data
        cache.delete("market:news:v4")  # fresh copy expired
        with patch("annonymous.market.requests.get", side_effect=RuntimeError("offline")), \
             patch("annonymous.market.threading.Thread"):
            second = self.client.get("/api/v1/news/").data
        self.assertEqual(first["results"], second["results"])

    def test_career_outlook_counts_real_posts(self):
        with patch("annonymous.market.requests.get", side_effect=self._fake_get):
            resp = self.client.get("/api/v1/careers/outlook/")
        self.assertEqual(resp.status_code, status.HTTP_200_OK)
        self.assertEqual(resp.data["posts_analyzed"], 2)
        self.assertEqual(resp.data["current_month"], "Month 0")
        self.assertEqual(resp.data["baseline_month"], "Month 6")
        by_id = {c["id"]: c for c in resp.data["careers"]}
        self.assertEqual(by_id["python"]["share"], 100.0)
        self.assertEqual(by_id["python"]["previous_share"], 25.0)
        self.assertEqual(by_id["python"]["outlook"], "rising")
        self.assertEqual(by_id["rust"]["share"], 50.0)
        self.assertEqual(by_id["php"]["outlook"], "cooling")
        self.assertEqual(resp.data["careers"][0]["id"], "python")  # sorted by demand


class ProxyAwareRateLimitTests(TestCase):
    """Behind the load balancer every request comes from the proxy's IP; limits must use the client IP."""

    def setUp(self):
        cache.clear()
        self.client = APIClient()
        User.objects.create_user(username='bob', password='Str0ng-pass!')

    def _bad_login(self, client_ip):
        return self.client.post(
            '/api/v1/auth/login/',
            {'username': 'bob', 'password': 'wrong'},
            format='json',
            REMOTE_ADDR='10.0.0.2',  # the load balancer
            HTTP_X_FORWARDED_FOR=client_ip,
        )

    def test_lockout_is_per_client_ip_behind_proxy(self):
        rf = {**settings.REST_FRAMEWORK, 'NUM_PROXIES': 1}
        with override_settings(REST_FRAMEWORK=rf):
            api_settings.reload()
            try:
                for _ in range(5):
                    self.assertEqual(self._bad_login('203.0.113.7').status_code, status.HTTP_401_UNAUTHORIZED)
                # Attacker is now locked out...
                self.assertEqual(self._bad_login('203.0.113.7').status_code, status.HTTP_429_TOO_MANY_REQUESTS)
                # ...but a different real user behind the same load balancer is not.
                self.assertEqual(self._bad_login('198.51.100.9').status_code, status.HTTP_401_UNAUTHORIZED)
            finally:
                api_settings.reload()

    def test_spoofed_forwarded_for_cannot_dodge_lockout(self):
        rf = {**settings.REST_FRAMEWORK, 'NUM_PROXIES': 1}
        with override_settings(REST_FRAMEWORK=rf):
            api_settings.reload()
            try:
                # Client sends a fake X-Forwarded-For; the proxy appends the real IP last.
                for i in range(5):
                    self._bad_login(f'1.2.3.{i}, 203.0.113.7')
                self.assertEqual(
                    self._bad_login('9.9.9.9, 203.0.113.7').status_code,
                    status.HTTP_429_TOO_MANY_REQUESTS,
                )
            finally:
                api_settings.reload()


@override_settings(YOUTUBE_API_KEY='test-key')
class BestVideoTests(TestCase):
    """Each step gets one relevant, well-received video, and no video is repeated."""

    def setUp(self):
        cache.clear()

    @staticmethod
    def _item(video_id, title, views, duration='PT2H', language='en'):
        return {
            'id': video_id,
            'snippet': {'title': title, 'channelTitle': 'Channel', 'publishedAt': '2025-06-01T00:00:00Z',
                        'defaultAudioLanguage': language},
            'statistics': {'viewCount': str(views), 'likeCount': str(views // 30)},
            'contentDetails': {'duration': duration},
        }

    def _youtube(self, items):
        def fake_get(url, **kwargs):
            response = MagicMock()
            response.json.return_value = (
                {'items': [{'id': {'videoId': i['id']}} for i in items]} if url.endswith('/search') else {'items': items}
            )
            return response
        return patch('annonymous.videos.requests.get', side_effect=fake_get)

    def test_prefers_on_topic_popular_video_and_skips_shorts_and_other_languages(self):
        items = [
            self._item('short', 'Kafka Streaming', 9_000_000, duration='PT45S'),
            self._item('tamil', 'Kafka Streaming in Tamil', 9_000_000),
            self._item('french', 'Kafka Streaming', 9_000_000, language='fr'),
            self._item('offtopic', 'My day at the office', 9_000_000),
            self._item('small', 'Kafka Streaming', 1_200),
            self._item('best', 'Kafka Streaming Full Course', 2_000_000),
        ]
        with self._youtube(items):
            ids = [v['video_id'] for v in videos.fetch_youtube_videos('kafka streaming')]
        self.assertEqual(ids[0], 'best')
        self.assertEqual(set(ids), {'best', 'small', 'offtopic'})

    def test_one_video_per_week_without_repeats(self):
        weeks = [{'week_range': f'Week {n}', 'topic': 'Kafka'} for n in (1, 2)]
        with self._youtube([self._item('a', 'Kafka', 900_000), self._item('b', 'Kafka', 90_000)]):
            result = videos.best_video_per_week('kafka', weeks)
        self.assertEqual([[v['video_id'] for v in result[w['week_range']]] for w in weeks], [['a'], ['b']])

    @override_settings(YOUTUBE_API_KEY=None)
    def test_library_is_used_without_a_key(self):
        weeks = [{'week_range': f'Week {n}', 'topic': 'x'} for n in range(1, 5)]
        result = videos.best_video_per_week('Data Engineer', weeks)
        ids = [result[w['week_range']][0]['video_id'] for w in weeks]
        self.assertEqual(len(set(ids)), 4)
        self.assertEqual(videos.best_video_per_week('playing guitar', weeks[:1]), {'Week 1': []})

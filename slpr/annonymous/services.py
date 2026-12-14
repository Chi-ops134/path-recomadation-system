from concurrent.futures import ThreadPoolExecutor
import hashlib
import html
import json
import logging
import re
import requests
from groq import Groq
from django.conf import settings
from django.core.cache import cache

logger = logging.getLogger(__name__)


def _extract_json(raw: str) -> dict:
    text = raw.strip()
    if text.startswith("```"):
        parts = text.split("```")
        if len(parts) >= 2:
            text = parts[1]
            if text.startswith("json"):
                text = text[4:]
            text = text.strip()
    try:
        return json.loads(text)
    except json.JSONDecodeError:
        match = re.search(r"\{.*\}", text, re.DOTALL)
        if match:
            return json.loads(match.group(0))
        raise


def _build_fallback_roadmap(goal: str, level: str) -> dict:
    clean_goal = goal.strip().title() or "Modern Software Engineering"
    return {
        "title": f"{clean_goal} Mastery Path",
        "summary": (
            f"A structured {level}-friendly roadmap designed to take you from core "
            f"fundamentals to portfolio-ready {clean_goal} projects."
        ),
        "total_weeks": 10,
        "weeks": [
            {
                "week_range": "Week 1-2",
                "topic": f"{clean_goal} Foundations & Tooling",
                "description": f"Set up your workflow, learn core terminology, and build your first mini exercise in {clean_goal}.",
                "resources": ["Official Documentation Quickstart", "Interactive Sandbox Exercises"],
                "youtube_search": f"{clean_goal} full course for beginners",
            },
            {
                "week_range": "Week 3-5",
                "topic": f"Core Architecture & Problem Solving in {clean_goal}",
                "description": "Master essential workflows, data modeling, debugging, and reusable component patterns.",
                "resources": ["Guided Practice Labs", "Open-Source Starter Templates"],
                "youtube_search": f"{clean_goal} intermediate tutorial project",
            },
            {
                "week_range": "Week 6-8",
                "topic": f"Real-World {clean_goal} Portfolio Project",
                "description": "Build an end-to-end project with authentication, testing, and performance best practices.",
                "resources": ["Architecture Checklist", "Code Review Rubric"],
                "youtube_search": f"build {clean_goal} real world project",
            },
            {
                "week_range": "Week 9-10",
                "topic": "Deployment, Optimization & Interview Prep",
                "description": "Deploy your project live, optimize speed, and prepare case studies for recruiters.",
                "resources": ["Production Deployment Guide", "Mock Interview Prompts"],
                "youtube_search": f"{clean_goal} deployment and interview preparation",
            },
        ],
        "skills_gained": [clean_goal, "System Thinking", "Project Architecture", "Deployment"],
        "final_outcome": f"You will graduate with a deployed {clean_goal} portfolio project and clear next steps.",
        "tips": [
            "Code or practice at least 45 minutes daily rather than cramming once a week.",
            "Publish every milestone to GitHub with screenshots and a clean README.",
        ],
    }


def _profile_attr(student, attr: str, default: str = "") -> str:
    if isinstance(student, dict):
        return str(student.get(attr, default) or default)
    return str(getattr(student, attr, default) or default)


def generate_roadmap(student, goal: str) -> dict:
    full_name = _profile_attr(student, "full_name", "Learner")
    level = _profile_attr(student, "experience_level", "beginner")
    skills = _profile_attr(student, "skills", "None listed")
    interests = _profile_attr(student, "interests", goal)

    api_key = getattr(settings, "GROQ_API_KEY", None)
    if not api_key:
        logger.warning("GROQ_API_KEY missing; returning structured fallback roadmap.")
        return _build_fallback_roadmap(goal, level)

    client = Groq(api_key=api_key)
    prompt = f"""
You are an expert AI learning coach. Create a detailed personalized learning roadmap.

STUDENT PROFILE:
- Name: {full_name}
- Experience Level: {level}
- Current Skills: {skills}
- Interests: {interests}

STUDENT GOAL:
{goal}

Respond ONLY with this exact JSON format (no extra text):

{{
  "title": "Short roadmap title",
  "summary": "2-3 sentence personalized summary",
  "total_weeks": 12,
  "weeks": [
    {{
      "week_range": "Week 1-2",
      "topic": "Topic Name",
      "description": "What to learn and why",
      "resources": ["Resource 1", "Resource 2"],
      "youtube_search": "exact search query for YouTube"
    }}
  ],
  "skills_gained": ["skill1", "skill2"],
  "final_outcome": "What student can do after completing this path",
  "tips": ["Tip 1", "Tip 2"]
}}
"""
    try:
        response = client.chat.completions.create(
            model="openai/gpt-oss-120b",
            messages=[{"role": "user", "content": prompt}],
            max_tokens=2500,
            timeout=25,
        )
        raw = response.choices[0].message.content or ""
        return _extract_json(raw)
    except Exception as exc:
        logger.exception("Groq roadmap generation failed; falling back gracefully: %s", exc)
        return _build_fallback_roadmap(goal, level)


def fetch_youtube_videos(query: str, max_results: int = 2) -> list[dict]:
    cache_key = "yt2:" + hashlib.sha256(f"{query.lower().strip()}:{max_results}".encode()).hexdigest()
    cached = cache.get(cache_key)
    if cached is not None:
        return cached

    api_key = getattr(settings, "YOUTUBE_API_KEY", None)
    if not api_key:
        return []

    try:
        url = "https://www.googleapis.com/youtube/v3/search"
        params = {
            "q": f"{query} free full tutorial",
            "type": "video",
            "key": api_key,
            "maxResults": max_results,
            "part": "snippet",
            "order": "relevance",
        }
        response = requests.get(url, params=params, timeout=8)
        response.raise_for_status()
        data = response.json()
        videos = []
        for item in data.get("items", []):
            vid_id = item.get("id", {}).get("videoId")
            snip = item.get("snippet", {})
            if not vid_id:
                continue
            thumb = (
                snip.get("thumbnails", {}).get("medium", {}).get("url")
                or f"https://i.ytimg.com/vi/{vid_id}/mqdefault.jpg"
            )
            videos.append({
                "title": html.unescape(snip.get("title", "Tutorial Video")),
                "channel": html.unescape(snip.get("channelTitle", "YouTube")),
                "thumbnail": thumb,
                "url": f"https://www.youtube.com/watch?v={vid_id}",
                "video_id": vid_id,
            })
        cache.set(cache_key, videos, timeout=3600)
        return videos
    except Exception as exc:
        logger.warning("YouTube API error for query '%s': %s", query, exc)
        return []


def generate_full_path(student, goal: str, use_cache: bool = True) -> tuple[dict, dict, bool]:
    level = _profile_attr(student, "experience_level", "beginner")
    skills = _profile_attr(student, "skills", "")
    cache_key = "path2:" + hashlib.sha256(
        f"{goal.lower().strip()}|{level.lower()}|{skills.lower()}".encode()
    ).hexdigest()

    if use_cache:
        cached = cache.get(cache_key)
        if cached:
            return cached["roadmap"], cached["videos"], True

    roadmap = generate_roadmap(student, goal)
    weeks = roadmap.get("weeks", [])
    all_videos: dict[str, list[dict]] = {}

    def _fetch_for_week(week: dict) -> tuple[str, list[dict]]:
        week_range = week.get("week_range", "Week 1")
        search_query = week.get("youtube_search") or week.get("topic") or goal
        return week_range, fetch_youtube_videos(search_query, max_results=2)

    if weeks:
        with ThreadPoolExecutor(max_workers=min(4, len(weeks))) as pool:
            for week_range, videos in pool.map(_fetch_for_week, weeks):
                all_videos[week_range] = videos

    if use_cache:
        cache.set(cache_key, {"roadmap": roadmap, "videos": all_videos}, timeout=1800)

    return roadmap, all_videos, False


def _classify_news_category(title: str) -> str:
    lower = title.lower()
    if any(k in lower for k in ("layoff", "laid off", "firing", "downsiz", "hiring freeze", "cut")):
        return "Layoffs & Hiring"
    if any(k in lower for k in ("job", "career", "salary", "recruit", "hiring", "developer market", "remote")):
        return "Job Market"
    return "AI & New Tech"


def fetch_tech_news(category: str = "all") -> list[dict]:
    cache_key = "tech_news:v3"
    items = cache.get(cache_key)

    if items is None:
        items = []
        try:
            resp = requests.get(
                "https://hn.algolia.com/api/v1/search_by_date",
                params={
                    "query": "AI LLM hiring layoffs",
                    "tags": "story",
                    "hitsPerPage": 12,
                },
                timeout=6,
            )
            resp.raise_for_status()
            for hit in resp.json().get("hits", []):
                title = html.unescape(hit.get("title") or "").strip()
                url = hit.get("url") or f"https://news.ycombinator.com/item?id={hit.get('objectID')}"
                if not title:
                    continue
                cat = _classify_news_category(title)
                items.append({
                    "id": str(hit.get("objectID", len(items))),
                    "title": title,
                    "url": url,
                    "source": hit.get("author") or "Hacker News",
                    "category": cat,
                    "published_at": (hit.get("created_at") or "")[:10],
                })
        except Exception as exc:
            logger.warning("Tech news fetch failed; using curated fallback: %s", exc)

        if len(items) < 6:
            items = [
                {
                    "id": "mkt-1",
                    "title": "Hiring Surge: Companies like NVIDIA, OpenAI, Anthropic, and Google DeepMind are actively hiring AI Engineers, MLOps, and Python/Rust backend developers.",
                    "url": "#",
                    "source": "Market Pulse",
                    "category": "Job Market",
                    "published_at": "2026-12-14",
                },
                {
                    "id": "mkt-2",
                    "title": "LLM & Data Science Leaders: OpenAI, Anthropic (Claude), Google (Gemini), and Meta (Llama) are driving enterprise adoption of agentic AI and RAG pipelines.",
                    "url": "#",
                    "source": "AI Radar",
                    "category": "AI & New Tech",
                    "published_at": "2026-12-14",
                },
                {
                    "id": "mkt-3",
                    "title": "Tech Stack Shift: High-throughput AI startups are pairing Python ML services with Rust, Go, and TypeScript/Angular frontends for lower latency.",
                    "url": "#",
                    "source": "Tech Radar",
                    "category": "AI & New Tech",
                    "published_at": "2026-12-14",
                },
                {
                    "id": "mkt-4",
                    "title": "Layoffs & Restructuring: Several legacy IT services and traditional SaaS firms are reducing manual QA, L1 support, and non-automated ops roles.",
                    "url": "#",
                    "source": "Layoffs Tracker",
                    "category": "Layoffs & Hiring",
                    "published_at": "2026-12-14",
                },
                {
                    "id": "mkt-5",
                    "title": "Hiring Freeze Alert: Entry-level generic coding roles without cloud, API, or AI-integration skills face slower hiring across mid-size outsourcing firms.",
                    "url": "#",
                    "source": "Career Wire",
                    "category": "Layoffs & Hiring",
                    "published_at": "2026-12-14",
                },
                {
                    "id": "mkt-6",
                    "title": "Cloud & DevOps Demand: AWS, GCP, and Azure teams are expanding hiring for Kubernetes, CI/CD automation, and FinOps cost-optimization engineers.",
                    "url": "#",
                    "source": "Cloud Watch",
                    "category": "Job Market",
                    "published_at": "2026-12-14",
                },
                {
                    "id": "mkt-7",
                    "title": "Interactive 3D Web: WebGL, Three.js, and WebGPU are booming in product dashboards, AI assistants, and recruiter-ready developer portfolios.",
                    "url": "#",
                    "source": "Frontend Pulse",
                    "category": "AI & New Tech",
                    "published_at": "2026-12-14",
                },
                {
                    "id": "mkt-8",
                    "title": "Data Science & Analytics: SQL, PostgreSQL, Redis caching, and real-time streaming pipelines remain top required skills in 2026 technical interviews.",
                    "url": "#",
                    "source": "Data Wire",
                    "category": "Job Market",
                    "published_at": "2026-12-14",
                },
            ]
        cache.set(cache_key, items, timeout=1800)

    cat_filter = category.strip().lower()
    if cat_filter in ("ai", "ai & new tech"):
        return [i for i in items if i["category"] == "AI & New Tech"]
    if cat_filter in ("jobs", "job market"):
        return [i for i in items if i["category"] == "Job Market"]
    if cat_filter in ("layoffs", "layoffs & hiring"):
        return [i for i in items if i["category"] == "Layoffs & Hiring"]
    return items

import hashlib
import json
import logging
import re
from groq import Groq
from django.conf import settings
from django.core.cache import cache

from .videos import best_video_per_week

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
      "youtube_search": "specific YouTube search for the one best tutorial on this topic, naming the technology"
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


def generate_full_path(student, goal: str, use_cache: bool = True) -> tuple[dict, dict, bool]:
    level = _profile_attr(student, "experience_level", "beginner")
    skills = _profile_attr(student, "skills", "")
    cache_key = "path3:" + hashlib.sha256(
        f"{goal.lower().strip()}|{level.lower()}|{skills.lower()}".encode()
    ).hexdigest()

    if use_cache:
        cached = cache.get(cache_key)
        if cached:
            return cached["roadmap"], cached["videos"], True

    roadmap = generate_roadmap(student, goal)
    all_videos = best_video_per_week(goal, roadmap.get("weeks", []))

    if use_cache:
        # Keep incomplete results only briefly, so videos appear soon after an API hiccup.
        complete = bool(all_videos) and all(all_videos.values())
        cache.set(cache_key, {"roadmap": roadmap, "videos": all_videos}, timeout=1800 if complete else 60)

    return roadmap, all_videos, False

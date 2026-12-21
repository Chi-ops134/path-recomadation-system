"""Choose the single best YouTube tutorial for each step of a learning path.

With a YOUTUBE_API_KEY, candidates come from YouTube search and are ranked by topic match,
popularity, likes, length and age. Without a key (or when the daily quota runs out), steps are
filled from `video_library.json`, a checked set of tutorials for popular career paths.
"""
from concurrent.futures import ThreadPoolExecutor
from datetime import datetime, timezone
from functools import lru_cache
from pathlib import Path
import hashlib
import html
import json
import logging
import math
import re

import requests
from django.conf import settings
from django.core.cache import cache

logger = logging.getLogger(__name__)

YOUTUBE_API = "https://www.googleapis.com/youtube/v3"
CANDIDATES = 10
VIDEO_CACHE_SECONDS = 24 * 3600
MIN_MINUTES = 5  # skips Shorts and trailers

_STOPWORDS = frozenset(
    "a an and best build for free from full how in of on or project the to tutorial tutorials course "
    "courses learn learning beginner beginners intermediate advanced with your you using video "
    "complete guide path career real world".split()
)


def _words(text: str) -> set[str]:
    return {w for w in re.findall(r"[a-z0-9+#.]+", text.lower()) if w.strip(".") and w not in _STOPWORDS}


def _minutes(iso_duration: str) -> float:
    match = re.fullmatch(r"P(?:(\d+)D)?T?(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?", iso_duration or "")
    if not match:
        return 0.0
    days, hours, minutes, seconds = (int(g or 0) for g in match.groups())
    return days * 1440 + hours * 60 + minutes + seconds / 60


# Regional languages other than English and Hindi: most visitors could not follow these.
_OTHER_LANGUAGE = re.compile(
    r"\b(tamil|telugu|bangla|bengali|kannada|malayalam|marathi|gujarati|punjabi|urdu|arabic|indonesia|espa[nñ]ol)\b"
    r"|[\u0600-\u06ff\u0980-\u0dff]", re.IGNORECASE,
)


def _is_understandable(snippet: dict) -> bool:
    spoken = (snippet.get("defaultAudioLanguage") or "en").lower()[:2]
    return spoken in ("en", "hi") and not _OTHER_LANGUAGE.search(snippet.get("title", ""))


def _score(item: dict, query: str, position: int) -> float:
    """Higher is better. Topic match matters most, then how viewers received the video."""
    snippet, stats = item.get("snippet", {}), item.get("statistics", {})
    wanted = _words(query)
    match = len(wanted & _words(snippet.get("title", ""))) / len(wanted) if wanted else 0.5
    views = int(stats.get("viewCount", 0))
    likes = int(stats.get("likeCount", 0))
    popularity = min(max(math.log10(views + 1) - 3, 0) / 4, 1.0)  # 1k views = 0, 10M = 1
    liked = min((likes / views) / 0.04, 1.0) if views else 0.0
    minutes = _minutes(item.get("contentDetails", {}).get("duration", ""))
    length = 1.0 if minutes >= 20 else 0.5
    try:
        published = datetime.fromisoformat(snippet.get("publishedAt", "").replace("Z", "+00:00"))
        age_years = (datetime.now(timezone.utc) - published).days / 365
    except (ValueError, TypeError):
        age_years = 5
    fresh = max(0.0, 1 - age_years / 8)
    relevance = 1 - position / CANDIDATES
    return 4 * match + 2.5 * popularity + 1.5 * relevance + liked + fresh + 0.5 * length


def _as_video(item: dict) -> dict:
    video_id, snippet = item["id"], item.get("snippet", {})
    return {
        "title": html.unescape(snippet.get("title", "Tutorial Video")),
        "channel": html.unescape(snippet.get("channelTitle", "YouTube")),
        "thumbnail": f"https://i.ytimg.com/vi/{video_id}/mqdefault.jpg",
        "url": f"https://www.youtube.com/watch?v={video_id}",
        "video_id": video_id,
    }


def fetch_youtube_videos(query: str, max_results: int = 5) -> list[dict]:
    """Best tutorials for `query`, best first. Empty if there is no key or the API fails."""
    cache_key = "yt3:" + hashlib.sha256(query.lower().strip().encode()).hexdigest()
    cached = cache.get(cache_key)
    if cached is not None:
        return cached[:max_results]

    api_key = getattr(settings, "YOUTUBE_API_KEY", None)
    if not api_key:
        return []

    try:
        search = requests.get(
            f"{YOUTUBE_API}/search",
            params={
                "part": "id", "type": "video", "q": f"{query} tutorial", "maxResults": CANDIDATES,
                "relevanceLanguage": "en", "safeSearch": "strict", "key": api_key,
            },
            timeout=8,
        )
        search.raise_for_status()
        ids = [i["id"]["videoId"] for i in search.json().get("items", []) if i.get("id", {}).get("videoId")]
        if not ids:
            return []
        details = requests.get(
            f"{YOUTUBE_API}/videos",
            params={"part": "snippet,statistics,contentDetails", "id": ",".join(ids), "key": api_key},
            timeout=8,
        )
        details.raise_for_status()
        items = [
            i for i in details.json().get("items", [])
            if _minutes(i.get("contentDetails", {}).get("duration", "")) >= MIN_MINUTES
            and _is_understandable(i.get("snippet", {}))
        ]
        items.sort(key=lambda i: _score(i, query, ids.index(i["id"])), reverse=True)
        videos = [_as_video(i) for i in items]
        cache.set(cache_key, videos, timeout=VIDEO_CACHE_SECONDS)
        return videos[:max_results]
    except (requests.RequestException, ValueError, KeyError) as exc:
        # Log only the kind of error: the exception text contains the request URL, key included.
        status = getattr(getattr(exc, "response", None), "status_code", None)
        logger.warning("YouTube API error for query '%s': %s (HTTP %s)", query, type(exc).__name__, status)
        return []


@lru_cache(maxsize=1)
def _library() -> list[dict]:
    return json.loads((Path(__file__).parent / "video_library.json").read_text(encoding="utf-8"))


def library_videos(goal: str) -> list[dict]:
    """Checked tutorials for a popular path, in learning order. Empty if the goal is not covered."""
    for entry in _library():
        if re.search(entry["match"], goal, re.IGNORECASE):
            return [_as_video({"id": v["id"], "snippet": {"title": v["title"], "channelTitle": v["channel"]}})
                    for v in entry["videos"]]
    return []


def best_video_per_week(goal: str, weeks: list[dict]) -> dict[str, list[dict]]:
    """Map each week_range to a list holding its one best video, without repeats."""
    if not weeks:
        return {}

    def candidates(week: dict) -> list[dict]:
        return fetch_youtube_videos(week.get("youtube_search") or f"{goal} {week.get('topic', '')}".strip())

    with ThreadPoolExecutor(max_workers=min(4, len(weeks))) as pool:
        found = list(pool.map(candidates, weeks))

    used: set[str] = set()
    result: dict[str, list[dict]] = {}
    empty: list[str] = []
    for week, videos in zip(weeks, found):
        name = week.get("week_range", "Week 1")
        pick = next((v for v in videos if v["video_id"] not in used), None)
        result[name] = [pick] if pick else []
        if pick:
            used.add(pick["video_id"])
        else:
            empty.append(name)

    spare = [v for v in library_videos(goal) if v["video_id"] not in used] if empty else []
    for name, video in zip(empty, spare):
        result[name] = [video]
    return result

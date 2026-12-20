"""Live IT-market data: daily tech news and a career-demand outlook.

News comes from Google News RSS searches and Hacker News; the career outlook is
computed from real job posts in Hacker News' monthly "Ask HN: Who is hiring?" thread.
Everything is cached, with a longer-lived "last good" copy used if a source is down.
"""

from __future__ import annotations

import html
import logging
import re
import threading
import time
import xml.etree.ElementTree as ET
from concurrent.futures import ThreadPoolExecutor
from datetime import datetime, timezone
from email.utils import parsedate_to_datetime

import requests
from django.core.cache import cache

logger = logging.getLogger(__name__)

HTTP_HEADERS = {"User-Agent": "Mozilla/5.0 (compatible; LearnPathAI/1.0)"}
HN_SEARCH = "https://hn.algolia.com/api/v1/search"
HN_SEARCH_BY_DATE = "https://hn.algolia.com/api/v1/search_by_date"
HN_ITEM = "https://hn.algolia.com/api/v1/items/{id}"
GOOGLE_NEWS_RSS = "https://news.google.com/rss/search"

NEWS_TTL = 60 * 60  # refresh hourly
CAREERS_TTL = 12 * 60 * 60  # job threads are monthly; twice a day is plenty
LAST_GOOD_TTL = 7 * 24 * 60 * 60

def _cached(key: str, ttl: int, build) -> dict:
    """Fresh copy if cached; else the last good copy now while a background thread
    rebuilds it (stale-while-revalidate); else build synchronously (first ever call).
    `build` returns the new payload, or None when every source failed."""
    data = cache.get(key)
    if data is not None:
        return data

    def refresh() -> dict | None:
        fresh = build()
        if fresh is not None:
            cache.set(key, fresh, timeout=ttl)
            cache.set(key + ":last_good", fresh, timeout=LAST_GOOD_TTL)
        else:
            cache.set(key + ":refreshing", 1, timeout=5 * 60)  # back off before retrying
        return fresh

    stale = cache.get(key + ":last_good")
    if stale is not None:
        if cache.add(key + ":refreshing", 1, timeout=120):
            threading.Thread(target=refresh, daemon=True).start()
        return stale
    return refresh()


# ── News ────────────────────────────────────────────────────────────────

# id, label, Google News query, Hacker News query (or None)
NEWS_CATEGORIES = [
    ("ai", "AI & New Tech", "(artificial intelligence OR OpenAI OR Anthropic OR Gemini OR LLM) when:2d", "AI"),
    ("security", "Cyber Security", "(cyberattack OR data breach OR hacked OR ransomware) when:3d", "breach"),
    ("jobs", "Jobs & Hiring", "(tech hiring OR IT jobs OR software engineer jobs OR AI jobs) when:3d", None),
    ("layoffs", "Layoffs", "(tech layoffs OR IT layoffs OR job cuts tech) when:3d", "layoffs"),
    ("dev", "Languages & Tools", "(programming language OR Rust OR Python OR PHP OR JavaScript developers) when:5d", "Rust OR Python OR PHP OR TypeScript"),
]
NEWS_PER_CATEGORY = 6

# A headline must mention one of these to stay in its category (search engines return loose matches).
NEWS_RELEVANCE = {
    "ai": re.compile(r"\b(ai|a\.i\.|artificial intelligence|openai|anthropic|claude|gemini|llms?|chatgpt|gpt-?\d*|copilot|agents?|machine learning|deepmind|nvidia)\b", re.I),
    "security": re.compile(r"(breach|hack|cyber|ransomware|malware|leak|vulnerab|exploit|phishing|exposed|attack|spyware|scam)", re.I),
    "jobs": re.compile(r"(job|hiring|hire|salar|recruit|career|talent|workforce|employ|graduate|fresher|skills?)", re.I),
    "layoffs": re.compile(r"(layoff|lay off|laid off|job cuts|cuts? \d|cut(s|ting)? (jobs|staff|workforce)|redundanc|fired|downsiz)", re.I),
    "dev": re.compile(r"\b(rust|python|php|javascript|typescript|java|golang|kotlin|swift|c\+\+|programming|language|compiler|developers?|coding|code|open[- ]source|github|framework|library|sdk|api)\b", re.I),
}
NEWS_CATEGORY_IDS = {c[0] for c in NEWS_CATEGORIES}


def _iso(dt: datetime) -> str:
    return dt.astimezone(timezone.utc).isoformat(timespec="seconds").replace("+00:00", "Z")


def _norm_title(title: str) -> str:
    return re.sub(r"[^a-z0-9]+", " ", title.lower()).strip()[:80]


def _google_news(cat_id: str, label: str, query: str) -> list[dict]:
    params = {"q": query, "hl": "en-IN", "gl": "IN", "ceid": "IN:en"}
    resp = requests.get(GOOGLE_NEWS_RSS, params=params, headers=HTTP_HEADERS, timeout=8)
    if resp.status_code == 429:  # rate-limited: back off once
        time.sleep(2.5)
        resp = requests.get(GOOGLE_NEWS_RSS, params=params, headers=HTTP_HEADERS, timeout=8)
    resp.raise_for_status()
    root = ET.fromstring(resp.content)
    out = []
    for item in root.iter("item"):
        title = html.unescape(item.findtext("title") or "").strip()
        source = (item.findtext("source") or "").strip()
        # Google appends " - Source" to every headline.
        if source and title.endswith(f" - {source}"):
            title = title[: -len(source) - 3].strip()
        link = (item.findtext("link") or "").strip()
        try:
            published = parsedate_to_datetime(item.findtext("pubDate") or "")
        except (TypeError, ValueError):
            continue
        if not title or not link:
            continue
        out.append({
            "title": title,
            "url": link,
            "source": source or "Google News",
            "category": label,
            "category_id": cat_id,
            "published_at": _iso(published),
        })
    return out


def _hacker_news(cat_id: str, label: str, query: str) -> list[dict]:
    since = int(time.time()) - 3 * 24 * 3600
    resp = requests.get(
        HN_SEARCH,
        params={
            "query": query,
            "tags": "story",
            "numericFilters": f"created_at_i>{since},points>40",
            "hitsPerPage": 8,
        },
        headers=HTTP_HEADERS,
        timeout=8,
    )
    resp.raise_for_status()
    out = []
    for hit in resp.json().get("hits", []):
        title = html.unescape(hit.get("title") or "").strip()
        if not title or title.lower().startswith(("ask hn", "tell hn")):
            continue
        out.append({
            "title": title,
            "url": hit.get("url") or f"https://news.ycombinator.com/item?id={hit.get('objectID')}",
            "source": "Hacker News",
            "category": label,
            "category_id": cat_id,
            "published_at": _iso(datetime.fromtimestamp(hit.get("created_at_i", since), tz=timezone.utc)),
        })
    return out


def _fetch_category(spec: tuple) -> list[dict]:
    cat_id, label, g_query, hn_query = spec
    items: list[dict] = []
    for fn, q in ((_google_news, g_query), (_hacker_news, hn_query)):
        if not q:
            continue
        try:
            items.extend(fn(cat_id, label, q))
        except Exception as exc:  # one source failing must not drop the category
            logger.warning("News source failed for %s: %s", cat_id, exc)
    relevant = NEWS_RELEVANCE.get(cat_id)
    if relevant is not None:
        items = [i for i in items if relevant.search(i["title"])]
    items.sort(key=lambda i: i["published_at"], reverse=True)
    return items


def fetch_daily_news(category: str = "all") -> dict:
    """Return {'updated_at', 'categories', 'results'} with today's IT headlines."""
    def build() -> dict | None:
        # Two at a time: Google News rate-limits bursts of parallel searches.
        with ThreadPoolExecutor(max_workers=2) as pool:
            per_cat = list(pool.map(_fetch_category, NEWS_CATEGORIES))

        seen: set[str] = set()
        results: list[dict] = []
        for items in per_cat:
            kept = 0
            for item in items:
                key = _norm_title(item["title"])
                if key in seen:
                    continue
                seen.add(key)
                item["id"] = f"{item['category_id']}-{len(results)}"
                results.append(item)
                kept += 1
                if kept >= NEWS_PER_CATEGORY:
                    break
        if not results:
            return None
        results.sort(key=lambda i: i["published_at"], reverse=True)
        return {"updated_at": _iso(datetime.now(timezone.utc)), "results": results}

    data = _cached("market:news:v4", NEWS_TTL, build) or {"updated_at": None, "results": []}
    results = data["results"]
    cat = (category or "all").strip().lower()
    if cat in NEWS_CATEGORY_IDS:
        results = [i for i in results if i["category_id"] == cat]
    return {
        "updated_at": data["updated_at"],
        "categories": [{"id": c[0], "label": c[1]} for c in NEWS_CATEGORIES],
        "results": results,
    }


# ── Career outlook ──────────────────────────────────────────────────────

# id, career path, regex over job-post text, case-sensitive?
CAREER_PATTERNS = [
    ("ai", "AI / ML Engineer", r"\b(llms?|machine learning|ml engineer|mlops|ai engineer|genai|deep learning|pytorch|computer vision)\b", False),
    ("python", "Python Backend", r"\bpython\b|\bdjango\b|\bfastapi\b", False),
    ("frontend", "Frontend (React / TypeScript)", r"\breact\b|\btypescript\b|\bnext\.?js\b|\bangular\b|\bvue\b", False),
    ("cloud", "Cloud & DevOps", r"\b(kubernetes|k8s|terraform|devops|sre|aws|gcp|azure)\b", False),
    ("data", "Data Engineering", r"\b(data engineer(ing)?|spark|airflow|snowflake|dbt|kafka|databricks)\b", False),
    ("go", "Go", r"\bgolang\b|\bGo\b", True),
    ("rust", "Rust", r"\brust\b", False),
    ("java", "Java / Kotlin", r"\bjava\b|\bkotlin\b|\bspring boot\b", False),
    ("mobile", "Mobile (iOS / Android)", r"\b(ios|android|swift|swiftui|react native|flutter)\b", False),
    ("security", "Cyber Security", r"\b(security engineer|appsec|infosec|cybersecurity|penetration|threat detection)\b", False),
    ("php", "PHP", r"\bphp\b|\blaravel\b", False),
]
_CAREER_RX = [(cid, name, re.compile(rx, 0 if cs else re.IGNORECASE)) for cid, name, rx, cs in CAREER_PATTERNS]
BASELINE_MONTHS_BACK = 6


def _hiring_threads() -> list[dict]:
    resp = requests.get(
        HN_SEARCH_BY_DATE,
        params={"tags": "story,author_whoishiring", "query": "Who is hiring", "hitsPerPage": 20},
        headers=HTTP_HEADERS,
        timeout=10,
    )
    resp.raise_for_status()
    threads = [
        {"id": h["objectID"], "title": h["title"], "month": re.search(r"\(([^)]+)\)", h["title"]).group(1)}
        for h in resp.json().get("hits", [])
        if h.get("title", "").startswith("Ask HN: Who is hiring?") and re.search(r"\(([^)]+)\)", h["title"])
    ]
    return threads  # newest first


def _job_posts(thread_id: str) -> list[str]:
    resp = requests.get(HN_ITEM.format(id=thread_id), headers=HTTP_HEADERS, timeout=25)
    resp.raise_for_status()
    posts = []
    for child in resp.json().get("children", []):
        text = child.get("text")
        if text:
            posts.append(html.unescape(re.sub(r"<[^>]+>", " ", text)))
    return posts


def _shares(posts: list[str]) -> dict[str, float]:
    total = len(posts) or 1
    return {cid: 100.0 * sum(1 for p in posts if rx.search(p)) / total for cid, _, rx in _CAREER_RX}


def _outlook(change: float) -> str:
    if change >= 1.5:
        return "rising"
    if change <= -1.5:
        return "cooling"
    return "steady"


def fetch_career_outlook() -> dict:
    """Share of real job posts mentioning each career path, now vs ~6 months ago."""
    def build() -> dict | None:
        try:
            threads = _hiring_threads()
            if not threads:
                raise ValueError("no hiring threads found")
            current = threads[0]
            baseline = threads[min(BASELINE_MONTHS_BACK, len(threads) - 1)]
            with ThreadPoolExecutor(max_workers=2) as pool:
                cur_posts, base_posts = pool.map(_job_posts, [current["id"], baseline["id"]])
            if not cur_posts:
                raise ValueError("current hiring thread has no posts yet")
        except Exception as exc:
            logger.warning("Career outlook fetch failed: %s", exc)
            return None

        now, before = _shares(cur_posts), _shares(base_posts)
        careers = []
        for cid, name, _ in _CAREER_RX:
            change = round(now[cid] - before[cid], 1)
            careers.append({
                "id": cid,
                "name": name,
                "share": round(now[cid], 1),
                "previous_share": round(before[cid], 1),
                "change": change,
                "outlook": _outlook(change),
            })
        careers.sort(key=lambda c: c["share"], reverse=True)
        return {
            "updated_at": _iso(datetime.now(timezone.utc)),
            "source": "Hacker News — Ask HN: Who is hiring?",
            "source_url": f"https://news.ycombinator.com/item?id={current['id']}",
            "current_month": current["month"],
            "baseline_month": baseline["month"],
            "posts_analyzed": len(cur_posts),
            "careers": careers,
        }

    return _cached("market:careers:v1", CAREERS_TTL, build) or {"updated_at": None, "careers": []}

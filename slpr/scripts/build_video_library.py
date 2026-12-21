"""Rebuild annonymous/video_library.json. Run from slpr/:  python scripts/build_video_library.py
Uses 3 YouTube searches per path (about 45 in total) from the key's daily quota."""
from concurrent.futures import ThreadPoolExecutor
import json
import os
from pathlib import Path
import sys

import requests

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT))
os.environ.setdefault("DJANGO_SETTINGS_MODULE", "slpr.settings")
import django  # noqa: E402

django.setup()
from django.conf import settings  # noqa: E402
from annonymous.videos import YOUTUBE_API, fetch_youtube_videos  # noqa: E402

# First match wins, so specific paths come before broad ones.
PATHS = [
    ("Data Engineering", r"data engineer|etl|airflow|spark"),
    ("Data Analyst", r"data analy|power bi|tableau|excel"),
    ("Machine Learning", r"machine learning|deep learning|\bml\b|\bai\b|artificial intel|llm|gen ?ai"),
    ("Data Science", r"data scien|pandas"),
    ("Cyber Security", r"cyber|security|hacking|penetration"),
    ("DevOps", r"devops|cloud|\baws\b|azure|kubernetes|docker|\bsre\b"),
    ("UI UX Design", r"\bui\b|\bux\b|figma|product design"),
    ("Android Development", r"android|mobile|flutter|\bios\b|app develop|react native"),
    ("PHP Laravel", r"\bphp\b|laravel"),
    ("Golang", r"golang|\bgo (lang|dev|career|back)|^go$"),
    ("Rust Programming", r"\brust\b"),
    ("Full Stack Web Development", r"full.?stack|web dev|mern|mean stack|website"),
    ("Frontend Development", r"front.?end|react|angular|\bvue\b|javascript|typescript|html|css"),
    ("Java", r"\bjava\b|spring|kotlin"),
    ("Python", r"python|django|flask|fastapi|back.?end|programming|software|coding"),
]

# Hand-picked replacements: {path: {position: video id}}.
PICKS = {
    "Machine Learning": {0: "i_LwzRVP7bg", 1: "V_xro1bcAuA"},
    "Data Analyst": {1: "HXV3zeQKqGY"},
    "UI UX Design": {2: "FTFaQWZBqQ8"},
    "PHP Laravel": {0: "OK_JCtrrv-c", 1: "MYyJ4PuL4pY", 2: "ImtZ5yENzgE"},
    "Frontend Development": {0: "pQN-pnXPaVg"},
    "Python": {2: "8ext9G7xspg"},
}


def apply_picks(library):
    """Swap in PICKS, reading titles from YouTube so a removed video is caught."""
    ids = [v for picks in PICKS.values() for v in picks.values()]
    response = requests.get(
        f"{YOUTUBE_API}/videos",
        params={"part": "snippet", "id": ",".join(ids), "key": settings.YOUTUBE_API_KEY},
        timeout=10,
    )
    if not response.ok:
        sys.exit(f"YouTube error {response.status_code}")
    found = {i["id"]: i["snippet"] for i in response.json()["items"]}
    missing = set(ids) - set(found)
    if missing:
        sys.exit(f"Not saved: videos no longer exist: {missing}")
    for path in library:
        for position, video_id in PICKS.get(path["name"], {}).items():
            path["videos"][position] = {
                "id": video_id, "title": found[video_id]["title"], "channel": found[video_id]["channelTitle"],
            }


def build(path):
    name, match = path
    course = fetch_youtube_videos(f"{name} full course", 10)
    project = fetch_youtube_videos(f"{name} project", 10)
    interview = fetch_youtube_videos(f"{name} interview questions", 10)
    chosen = []
    for pool in (course, course, project, interview):  # basics, core skills, project, interview prep
        pick = next((v for v in pool if v["video_id"] not in {c["id"] for c in chosen}), None)
        if pick:
            chosen.append({"id": pick["video_id"], "title": pick["title"], "channel": pick["channel"]})
    return {"name": name, "match": match, "videos": chosen}


if __name__ == "__main__":
    with ThreadPoolExecutor(max_workers=4) as pool:
        library = list(pool.map(build, PATHS))
    short = [p["name"] for p in library if len(p["videos"]) < 4]
    if short:
        sys.exit(f"Not saved: too few videos for {short} (quota used up?)")
    apply_picks(library)
    out = ROOT / "annonymous" / "video_library.json"
    out.write_text(json.dumps(library, indent=2, ensure_ascii=False) + "\n", encoding="utf-8")
    print(f"Saved {len(library)} paths to {out.name}")

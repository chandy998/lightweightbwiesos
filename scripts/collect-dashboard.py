"""Build a small, public-only dashboard snapshot for GitHub Pages."""
import csv
from concurrent.futures import ThreadPoolExecutor
from datetime import datetime, timedelta, timezone
from email.utils import parsedate_to_datetime
import io
import json
import math
from pathlib import Path
import re
from urllib.request import Request, urlopen
from xml.etree import ElementTree


LEAGUES = {
    "NFL": "football/nfl",
    "NBA": "basketball/nba",
    "NHL": "hockey/nhl",
    "CFB": "football/college-football",
    "CBB": "basketball/mens-college-basketball",
}
ESPN = "https://site.api.espn.com/apis/site/v2/sports/"


def download(url):
    request = Request(url, headers={"User-Agent": "LightweightBweisOS/6 public dashboard"})
    with urlopen(request, timeout=14) as response:
        return response.read(10_000_001)


def sport(league, now):
    today = now.date()
    start, end = today - timedelta(days=3), today + timedelta(days=7)
    dates = start.strftime("%Y%m%d") + "-" + end.strftime("%Y%m%d")
    groups = {"CFB": "&groups=80", "CBB": "&groups=50"}.get(league, "")
    url = ESPN + LEAGUES[league] + "/scoreboard?limit=300&dates=" + dates + groups
    events = json.loads(download(url))["events"]
    if not isinstance(events, list):
        raise ValueError("Expected an ESPN events list")
    games = []
    for event in events:
        competition = (event.get("competitions") or [{}])[0]
        status = competition.get("status", event.get("status", {})).get("type", {})
        state = status.get("state")
        date = event.get("date", "")
        if not date or state not in ("pre", "in", "post"):
            continue
        teams = {entry.get("homeAway"): entry for entry in competition.get("competitors", [])}
        away, home = teams.get("away", {}), teams.get("home", {})
        names = [team.get("team", {}).get("abbreviation") for team in (away, home)]
        scores = [str(team.get("score", "")) for team in (away, home)]
        if not all(names):
            continue
        matchup = " @ ".join(names)
        status_name = status.get("name", "")
        if state != "pre" and all(score.isdigit() for score in scores) and not any(
            word in status_name for word in ("CANCEL", "POSTPON", "SUSPEND")
        ):
            matchup = names[0] + " " + scores[0] + "  ·  " + names[1] + " " + scores[1]
        when = datetime.fromisoformat(date.replace("Z", "+00:00"))
        if state == "pre" and (when < now or "POSTPON" in status_name):
            continue
        games.append({
            "state": state, "date": when.isoformat(), "matchup": matchup,
            "status": status.get("shortDetail") or status.get("description") or "",
        })

    live = [game for game in games if game["state"] == "in"]
    final = sorted((game for game in games if game["state"] == "post"),
                   key=lambda game: game["date"], reverse=True)
    upcoming = sorted((game for game in games if game["state"] == "pre"),
                      key=lambda game: game["date"])
    return {"games": (live + final)[:2] + upcoming[:2]}


def market(now):
    start = (now.date() - timedelta(days=16)).isoformat()
    raw = download("https://fred.stlouisfed.org/graph/fredgraph.csv?id=SP500&cosd=" + start)
    rows = {}
    for row in csv.DictReader(io.StringIO(raw.decode("utf-8-sig"))):
        date = row.get("observation_date") or row.get("DATE") or ""
        value = row.get("SP500", "")
        if not re.fullmatch(r"\d{4}-\d{2}-\d{2}", date) or value in ("", "."):
            continue
        price = float(value)
        if math.isfinite(price) and price > 0:
            rows[date] = price
    previous, latest = sorted(rows)[-2:]
    close, prior = rows[latest], rows[previous]
    return {"date": latest, "value": close, "points": round(close - prior, 2),
            "percent": round((close / prior - 1) * 100, 2)}


def news(now):
    root = ElementTree.fromstring(download("https://feeds.bbci.co.uk/news/rss.xml"))
    items = []
    titles = set()
    for item in root.findall("./channel/item"):
        title = " ".join((item.findtext("title") or "").split())
        date = item.findtext("pubDate")
        if not title or not date or title in titles:
            continue
        published = parsedate_to_datetime(date)
        if now - timedelta(days=3) <= published <= now + timedelta(minutes=10):
            items.append({"title": title, "date": published.isoformat()})
            titles.add(title)
        if len(items) == 8:
            break
    if not items:
        raise ValueError("No recent headlines")
    return {"items": items}


def main():
    now = datetime.now(timezone.utc)
    with ThreadPoolExecutor(max_workers=7) as pool:
        tasks = {league: pool.submit(sport, league, now) for league in LEAGUES}
        tasks.update(market=pool.submit(market, now), news=pool.submit(news, now))
        snapshot = {}
        for name, task in tasks.items():
            try:
                snapshot[name] = {"checked": now.isoformat(), **task.result()}
                print(f"{name}: received")
            except Exception as error:
                print(f"::warning::{name} unavailable ({error})")
    if not snapshot:
        raise SystemExit("Every feed failed. Keeping the previous Pages deployment.")
    Path("docs/feeds.json").write_text(json.dumps(snapshot, ensure_ascii=False), encoding="utf-8")


if __name__ == "__main__":
    main()

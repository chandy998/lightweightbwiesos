"""Build a small, public-only dashboard snapshot for GitHub Pages."""
import csv
from concurrent.futures import ThreadPoolExecutor
from datetime import date, datetime, timedelta, timezone
from email.utils import parsedate_to_datetime
import io
import json
import math
from pathlib import Path
from urllib.parse import urlencode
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
COLLEGE_GROUPS = {"CFB": 80, "CBB": 50}
FRED_SP500 = "https://fred.stlouisfed.org/graph/fredgraph.csv"
CBOE_SPX = "https://cdn.cboe.com/api/global/us_indices/daily_prices/SPX_History.csv"


def download(url, *, accept="*/*", timeout=14):
    request = Request(url, headers={
        "User-Agent": "LightweightBweisOS/6 public dashboard",
        "Accept": accept,
    })
    limit = 10_000_000
    with urlopen(request, timeout=timeout) as response:
        body = response.read(limit + 1)
    if len(body) > limit:
        raise ValueError("Feed response exceeded the size limit")
    return body


def scoreboard(league, day):
    # ESPN rejects dash-separated date ranges with HTTP 400.
    params = {"dates": day.strftime("%Y%m%d")}
    if league in COLLEGE_GROUPS:
        params.update(groups=COLLEGE_GROUPS[league], limit=400)
    url = ESPN + LEAGUES[league] + "/scoreboard?" + urlencode(params)
    try:
        payload = json.loads(download(url, accept="application/json", timeout=8))
        if not isinstance(payload, dict) or not isinstance(payload.get("events"), list):
            raise ValueError("Expected an ESPN events list")
        return payload["events"]
    except (OSError, ValueError) as error:
        raise ValueError(f"{url}: {error}") from error


def sport(league, now):
    today = now.date()
    games = {}

    def collect(day):
        for event in scoreboard(league, day):
            game = parse_game(event, now)
            if game:
                key = event.get("id") or (game["date"], game["matchup"])
                games.setdefault(key, game)

    for days_ago in range(4):
        collect(today - timedelta(days=days_ago))
        if sum(game["state"] != "pre" for game in games.values()) >= 2:
            break
    for days_ahead in range(1, 8):
        if sum(game["state"] == "pre" for game in games.values()) >= 2:
            break
        collect(today + timedelta(days=days_ahead))

    live = [game for game in games.values() if game["state"] == "in"]
    final = sorted((game for game in games.values() if game["state"] == "post"),
                   key=lambda game: game["date"], reverse=True)
    upcoming = sorted((game for game in games.values() if game["state"] == "pre"),
                      key=lambda game: game["date"])
    return {"games": (live + final)[:2] + upcoming[:2]}


def parse_game(event, now):
    competition = (event.get("competitions") or [{}])[0]
    status = competition.get("status", event.get("status", {})).get("type", {})
    state = status.get("state")
    date = event.get("date", "")
    if not date or state not in ("pre", "in", "post"):
        return None
    teams = {entry.get("homeAway"): entry for entry in competition.get("competitors", [])}
    away, home = teams.get("away", {}), teams.get("home", {})
    names = [team.get("team", {}).get("abbreviation") for team in (away, home)]
    scores = [str(team.get("score", "")) for team in (away, home)]
    if not all(names):
        return None
    matchup = " @ ".join(names)
    status_name = status.get("name", "")
    if state != "pre" and all(score.isdigit() for score in scores) and not any(
        word in status_name for word in ("CANCEL", "POSTPON", "SUSPEND")
    ):
        matchup = names[0] + " " + scores[0] + "  ·  " + names[1] + " " + scores[1]
    when = datetime.fromisoformat(date.replace("Z", "+00:00"))
    if when.tzinfo is None:
        return None
    when = when.astimezone(timezone.utc)
    if state == "pre" and (when < now or "POSTPON" in status_name):
        return None
    return {
        "state": state, "date": when.isoformat(), "matchup": matchup,
        "status": status.get("shortDetail") or status.get("description") or "",
    }


def market_closes(url, source, today):
    raw = download(url, accept="text/csv, application/octet-stream;q=0.9, */*;q=0.1", timeout=8)
    rows = {}
    reader = csv.DictReader(io.StringIO(raw.decode("utf-8-sig")))
    column = "SP500" if source == "FRED" else "SPX"
    if column not in (reader.fieldnames or []):
        raise ValueError(f"Expected the {column} index column")
    for row in reader:
        day = row.get("observation_date") or row.get("DATE") or ""
        try:
            session = (datetime.strptime(day, "%m/%d/%Y").date() if source == "Cboe"
                       else date.fromisoformat(day))
            price = float(row[column])
        except (TypeError, ValueError):
            continue
        if today - timedelta(days=16) <= session <= today and math.isfinite(price) and price > 0:
            rows[session] = round(price, 2)
    if len(rows) < 2:
        raise ValueError("Fewer than two recent daily closes")
    previous, latest = sorted(rows)[-2:]
    if today - latest >= timedelta(days=7):
        raise ValueError("Latest daily close is stale")
    close, prior = rows[latest], rows[previous]
    return {"date": latest.isoformat(), "source": source, "value": close,
            "points": round(close - prior, 2), "percent": round((close / prior - 1) * 100, 2)}


def market(now):
    today = now.date()
    start = (today - timedelta(days=16)).isoformat()
    fred_url = FRED_SP500 + "?" + urlencode({"id": "SP500", "cosd": start})
    try:
        return market_closes(fred_url, "FRED", today)
    except (OSError, ValueError, csv.Error) as error:
        print(f"::warning::FRED SP500 unavailable ({error}); trying Cboe SPX")
    return market_closes(CBOE_SPX, "Cboe", today)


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

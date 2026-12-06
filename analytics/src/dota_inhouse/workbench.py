"""Run a dedicated analysis workbench parser against the Worker API."""
import argparse
from collections import Counter
import json
import os
from pathlib import Path
import secrets
import shutil
import subprocess
import sys
import tempfile
import time
from urllib.parse import urlsplit
from urllib.request import HTTPRedirectHandler, Request, build_opener

from gem.errors import ReplayDataError
from google.protobuf.message import DecodeError

from .analysis.report import match_report
from .parser.replay import parse_replay


class NoRedirect(HTTPRedirectHandler):
    def redirect_request(self, req, fp, code, msg, headers, newurl):
        return None


def parse_document(path):
    replay = parse_replay(path, secrets.token_bytes(32))
    summary = replay.summary
    if not summary["winner"]:
        raise ValueError("Missing winner")
    data = match_report(replay, {"lobbyType": None})
    players = []
    for row in data["players"].values():
        players.append({
            **{key: row[key] for key in ("name", "team", "hero", "kills", "deaths", "assists")},
            **{key: row["economy"][key] for key in ("gpm", "xpm", "net_worth", "last_hits", "denies")},
            "heroDamage": row["combat"]["hero_damage"],
        })
    match = data["global_data"]
    vision = Counter((ward["team"], ward["kind"]) for ward in match["vision"])
    return {
        **{key: summary[key] for key in ("matchId", "playedDate", "duration", "winner", "radiantScore", "direScore")},
        "patch": summary.get("patch"),
        "players": players,
        "advantage": match["advantage"][::max(1, len(match["advantage"]) // 240)],
        "wards": {team: {kind: vision[team, kind] for kind in ("observer", "sentry")} for team in ("radiant", "dire")},
        "teamfights": len(match["teamfights"]),
    }


def run_job(open_request, job):
    path = "/internal/workbench/" + job["id"]
    headers = {"X-Workbench-Lease": job["lease"]}
    with tempfile.TemporaryDirectory() as directory:
        replay = Path(directory) / "replay.dem"
        output = Path(directory) / "report.json"
        with replay.open("wb") as target:
            for index in range(job["parts"]):
                with open_request(f"{path}/parts/{index}", headers=headers) as source:
                    shutil.copyfileobj(source, target, length=1024 * 1024)
        if replay.stat().st_size != job["bytes"]:
            raise OSError("Incomplete part download")
        try:
            child_env = {key: value for key, value in os.environ.items() if key != "WORKBENCH_TOKEN"}
            elapsed = time.monotonic()
            result = subprocess.run(
                [sys.executable, "-m", "dota_inhouse.workbench", "--parse", str(replay), str(output)],
                timeout=600, env=child_env, capture_output=True,
            )
            if result.returncode == 0:
                payload = {"report": json.loads(output.read_text(encoding="utf-8"))}
            else:
                payload = {"error": "invalid" if result.returncode == 2 else "runtime"}
            print(f"{job['id']}: parse took {time.monotonic() - elapsed:.1f}s", flush=True)
        except subprocess.TimeoutExpired:
            payload = {"error": "timeout"}
        with open_request(f"{path}/report", payload, headers) as response:
            response.read()
        print(f"{job['id']}: {'complete' if 'report' in payload else payload['error']}", flush=True)


def worker(base, token, once):
    url = urlsplit(base)
    if not (url.scheme == "https" or (url.scheme == "http" and url.hostname in ("localhost", "127.0.0.1", "::1"))):
        raise SystemExit("Use an HTTPS Worker URL, or localhost for testing.")
    if url.username or url.password or url.query or url.fragment or not token:
        raise SystemExit("Provide a clean base URL and WORKBENCH_TOKEN.")
    client = build_opener(NoRedirect())

    def open_request(path, data=None, headers=None):
        body = json.dumps(data, ensure_ascii=False, allow_nan=False).encode() if data is not None else None
        return client.open(Request(
            base.rstrip("/") + path, data=body,
            headers={"Authorization": "Bearer " + token, "Content-Type": "application/json",
                     "User-Agent": "DotaReplayWorkbench/1.0", **(headers or {})},
        ), timeout=45)

    while True:
        try:
            with open_request("/internal/workbench/claim", {}) as response:
                job = json.load(response)["job"]
            if job:
                run_job(open_request, job)
        except (OSError, ValueError, KeyError) as error:
            print(f"Workbench job or connection interrupted: {type(error).__name__}", file=sys.stderr, flush=True)
            if once:
                raise
        if once:
            return
        time.sleep(3)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    action = parser.add_mutually_exclusive_group(required=True)
    action.add_argument("--url")
    action.add_argument("--parse", nargs=2, metavar=("REPLAY", "OUTPUT"))
    parser.add_argument("--once", action="store_true")
    args = parser.parse_args()
    if args.parse:
        try:
            payload = parse_document(Path(args.parse[0]))
            Path(args.parse[1]).write_text(json.dumps(payload, ensure_ascii=False, allow_nan=False), encoding="utf-8")
        except (ValueError, DecodeError, ReplayDataError):
            return 2
    else:
        worker(args.url, os.environ.get("WORKBENCH_TOKEN"), args.once)
    return 0


if __name__ == "__main__":
    sys.exit(main())

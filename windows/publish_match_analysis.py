import json
from hashlib import sha256
from urllib.request import Request, build_opener

from dota_inhouse.config import SCHEMA_VERSION
from dota_inhouse.analysis.website import analysis_document, history_index

from upload_replays import RejectRedirects


def publish_pending_analysis(db, archive, endpoint, token):
    db.execute("""CREATE TABLE IF NOT EXISTS analysis_uploads (
        endpoint TEXT NOT NULL, match_id TEXT NOT NULL, stamp TEXT NOT NULL,
        PRIMARY KEY (endpoint, match_id)
    )""")
    receipts = dict(db.execute("SELECT match_id, stamp FROM analysis_uploads WHERE endpoint = ?", (endpoint,)))
    dates = dict(db.execute("""SELECT uploads.match_id, json_extract(matches.summary, '$.playedDate')
        FROM uploads JOIN matches ON matches.id = uploads.match_id WHERE uploads.endpoint = ?""", (endpoint,)))
    client = build_opener(RejectRedirects())
    failed = False
    paths = sorted((archive / f"v{SCHEMA_VERSION}").glob("*.json"))
    pending = [path for path in paths if path.stem in dates]
    stamps = {path.stem: path.stat().st_mtime_ns for path in pending if path.is_file()}
    earlier = {}
    digest = sha256()
    for match_id in sorted(stamps, key=lambda mid: (dates[mid] or "", mid)):
        date = dates[match_id]
        if date:
            earlier.setdefault(date, digest.hexdigest())
            digest.update(f"{match_id}:{stamps[match_id]}\n".encode())
    history = None
    for path in pending:
        match_id = path.stem
        try:
            stamp = f"{path.stat().st_mtime_ns}:{earlier.get(dates[match_id], '')}"
            if receipts.get(match_id) == stamp:
                continue
            if history is None:
                history = history_index(pending)
            document = analysis_document(json.loads(path.read_text(encoding="utf-8")), history)
            if document["matchId"] != match_id:
                raise ValueError("Analysis archive ID does not match file name")
            url = f"{endpoint}/{match_id}/analysis"
            request = Request(url, data=json.dumps(document, ensure_ascii=False, separators=(",", ":"), allow_nan=False).encode(),
                              method="POST", headers={"Authorization": f"Bearer {token}", "Content-Type": "application/json",
                                                      "User-Agent": "DotaInhouseUploader/1.0"})
            with client.open(request, timeout=15) as response:
                if json.load(response).get("matchId") != match_id:
                    raise ValueError("Server did not acknowledge analysis")
            with db:
                db.execute("INSERT OR REPLACE INTO analysis_uploads VALUES (?, ?, ?)", (endpoint, match_id, stamp))
            print(f"{match_id}: analysis published", flush=True)
        except (OSError, ValueError) as error:
            failed = True
            print(f"{match_id}: analysis upload will retry ({error})", flush=True)
    return failed

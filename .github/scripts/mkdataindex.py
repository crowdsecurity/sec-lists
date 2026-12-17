#!/usr/bin/env python3
"""Generate .data-index.json: the data files served by hub-data.crowdsec.net and every version ever published.

Every file in a subdirectory of the repository is a data file, keyed by its path (the hub-data URL path).
A version is identified by its sha256: the previous index is read back, a known digest keeps its first publication
date, a new one is added with the date of the commit being indexed, and latest is the digest in the repository.

Like hub-data (R2, updated incrementally, never deleted from), the index only grows: a file removed from the
repository keeps its entry and its latest version, which hub-data still serves. HAPI (hapi_data_sync) uploads
the result for every synced branch.
"""

import argparse
import hashlib
import json
import subprocess
import sys
from datetime import datetime, timezone
from pathlib import Path

INDEX_FILE = ".data-index.json"
FORMAT = 1
SOURCE = "sec-lists"
PUBLISHER = "crowdsecurity"


def git(root: Path, *args: str) -> str:
    return subprocess.run(["git", *args], cwd=root, check=True, capture_output=True, text=True).stdout


def data_files(root: Path) -> list[str]:
    """Tracked files in a subdirectory that isn't hidden (.github, ...): top-level files aren't data."""
    paths = [p for p in git(root, "ls-files", "-z").split("\0") if p]
    return sorted(p for p in paths if "/" in p and not any(part.startswith(".") for part in p.split("/")))


def commit_date(root: Path) -> str:
    """Date of the indexed commit, in UTC: the same commit always gives the same index."""
    date = datetime.fromisoformat(git(root, "log", "-1", "--format=%cI").strip())
    return date.astimezone(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")


def previous_files(index_path: Path) -> dict:
    if not index_path.exists():
        return {}
    previous = json.loads(index_path.read_text())
    if previous.get("format") != FORMAT:
        # an index in an older format (numbered versions) has no publication dates: start over
        return {}
    return previous.get("files", {})


def file_entry(path: Path, previous: dict, published_at: str) -> dict:
    content = path.read_bytes()
    digest = hashlib.sha256(content).hexdigest()
    versions = dict(previous.get("versions", {}))
    versions.setdefault(digest, {"size": len(content), "published_at": published_at})
    return {
        "visibility": "public",
        "publisher": PUBLISHER,
        "source": SOURCE,
        "latest": digest,
        "versions": versions,
    }


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    parser.add_argument("--root", type=Path, default=Path("."), help="Repository root")
    args = parser.parse_args()

    index_path = args.root / INDEX_FILE
    # files removed from the repository keep their entry: the index never shrinks
    files = previous_files(index_path)
    published_at = commit_date(args.root)
    for path in data_files(args.root):
        files[path] = file_entry(args.root / path, files.get(path, {}), published_at)

    index = {"format": FORMAT, "files": dict(sorted(files.items()))}
    index_path.write_text(json.dumps(index, indent=2, sort_keys=True) + "\n")
    print(f"{INDEX_FILE}: {len(files)} files", file=sys.stderr)
    return 0


if __name__ == "__main__":
    sys.exit(main())

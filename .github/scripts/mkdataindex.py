#!/usr/bin/env python3
"""Generate .data-index.json: the versioned list of the data files served by hub-data.crowdsec.net.

Every file in a subdirectory of the repository is a data file, keyed by its path (the hub-data URL path).
Versions follow the hub's .index.json convention: the previous index is read back, a file keeps its version
while its sha256 matches one already listed, and a new content gets the next version (+0.1). Removed files
are dropped from the index. HAPI (hapi_data_sync) uploads the result for every synced branch.
"""

import argparse
import decimal
import hashlib
import json
import subprocess
import sys
from pathlib import Path

INDEX_FILE = ".data-index.json"


def data_files(root: Path) -> list[str]:
    """Tracked files in a subdirectory that isn't hidden (.github, ...): top-level files aren't data."""
    out = subprocess.run(["git", "ls-files", "-z"], cwd=root, check=True, capture_output=True).stdout
    paths = [p for p in out.decode().split("\0") if p]
    return sorted(p for p in paths if "/" in p and not any(part.startswith(".") for part in p.split("/")))


def file_entry(path: Path, previous: dict) -> dict:
    content = path.read_bytes()
    digest = hashlib.sha256(content).hexdigest()
    versions = dict(previous.get("versions", {}))
    current = next((number for number, detail in versions.items() if detail["digest"] == digest), None)
    if current is None:
        last = max((decimal.Decimal(number) for number in versions), default=decimal.Decimal("0.0"))
        current = str(last + decimal.Decimal("0.1"))
        versions[current] = {"digest": digest, "size": len(content)}
    return {"version": current, "versions": versions}


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    parser.add_argument("--root", type=Path, default=Path("."), help="Repository root")
    args = parser.parse_args()

    index_path = args.root / INDEX_FILE
    previous = json.loads(index_path.read_text()).get("data-files", {}) if index_path.exists() else {}

    index = {
        "data-files": {
            path: file_entry(args.root / path, previous.get(path, {})) for path in data_files(args.root)
        }
    }
    index_path.write_text(json.dumps(index, indent=2, sort_keys=True) + "\n")
    print(f"{INDEX_FILE}: {len(index['data-files'])} files", file=sys.stderr)
    return 0


if __name__ == "__main__":
    sys.exit(main())

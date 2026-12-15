"""Compare two complete, independently downloaded Storage trees as bucket/object paths."""

import argparse
import hashlib
import json
from pathlib import Path


def inventory(directory):
    if not directory.is_dir() or directory.is_symlink():
        raise ValueError("Folder Storage harus berupa direktori biasa.")
    files = {}
    for path in sorted(directory.rglob("*")):
        if path.is_symlink():
            raise ValueError("Folder Storage mengandung symlink.")
        if path.is_dir():
            continue
        if not path.is_file():
            raise ValueError("Folder Storage mengandung entri selain file biasa.")
        relative = path.relative_to(directory)
        if len(relative.parts) < 2:
            raise ValueError("Simpan file sebagai bucket/object-path.")
        with path.open("rb") as stream:
            size = 0
            digest = hashlib.sha256()
            for chunk in iter(lambda: stream.read(1024 * 1024), b""):
                size += len(chunk)
                digest.update(chunk)
        files[relative.as_posix()] = (size, digest.hexdigest())
    return files


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("source", type=Path)
    parser.add_argument("candidate", type=Path)
    options = parser.parse_args()
    source_root, candidate_root = options.source.resolve(), options.candidate.resolve()
    if source_root == candidate_root or source_root in candidate_root.parents or candidate_root in source_root.parents:
        parser.error("Gunakan dua direktori terpisah yang tidak saling menampung.")
    try:
        source, candidate = inventory(options.source), inventory(options.candidate)
    except (OSError, ValueError) as error:
        parser.error(str(error))
    common = source.keys() & candidate.keys()
    matched = sum(source[key] == candidate[key] for key in common)
    result = {
        "status": "PASS" if source and matched == len(source) == len(candidate) else "FAIL",
        "source_count": len(source),
        "candidate_count": len(candidate),
        "matched": matched,
        "missing": len(source.keys() - candidate.keys()),
        "unexpected": len(candidate.keys() - source.keys()),
        "changed": len(common) - matched,
    }
    print(json.dumps(result, indent=2))
    return 0 if result["status"] == "PASS" else 1


if __name__ == "__main__":
    raise SystemExit(main())

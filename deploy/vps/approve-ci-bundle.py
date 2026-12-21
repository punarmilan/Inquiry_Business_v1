"""Import a CI artifact whose SHA-256 was independently approved by the root operator."""

import hashlib
import json
import os
from pathlib import Path, PurePosixPath
import re
import shutil
import sys
import tarfile
import tempfile


def approve(stage, sha, archive, expected):
    if os.geteuid() != 0 or stage not in ("staging", "production"):
        raise ValueError("Expected root and a valid stage")
    if not re.fullmatch(r"[0-9a-f]{40}", sha) or not re.fullmatch(r"[0-9a-f]{64}", expected):
        raise ValueError("Expected full commit SHA and bundle SHA-256")
    parent = Path("/var/lib/inquiry-ci/releases") / stage
    destination = parent / sha
    required = {
        "environment", "images.env", "release.meta.json", "compose.vps.json",
        "gateway.vps.conf", "deploy/vps/check-staging.cjs",
    }
    os.umask(0o077)
    with tempfile.TemporaryDirectory(prefix=".approve-", dir=parent) as temp:
        temp = Path(temp)
        bundle = temp / "candidate.tgz"
        with open(archive, "rb") as source, bundle.open("xb") as copy:
            data = source.read(16 * 1024 * 1024 + 1)
            if len(data) > 16 * 1024 * 1024 or hashlib.sha256(data).hexdigest() != expected:
                raise ValueError("Bundle size or approved SHA-256 mismatch")
            copy.write(data)
        tree = temp / "release"
        tree.mkdir()
        files = set()
        seen = set()
        total = 0
        with tarfile.open(bundle, "r:gz") as tar:
            for item in tar:
                name = PurePosixPath(item.name)
                if (item.name != name.as_posix() or name.is_absolute() or ".." in name.parts
                        or not re.fullmatch(r"[A-Za-z0-9_./-]+", item.name)
                        or item.name in seen or item.name == ".approved-sha256"):
                    raise ValueError("Invalid archive member path")
                seen.add(item.name)
                total += item.size
                if len(seen) > 1000 or total > 64 * 1024 * 1024:
                    raise ValueError("Expanded archive exceeds limits")
                target = tree.joinpath(*name.parts)
                if item.isdir():
                    target.mkdir(parents=True, exist_ok=True)
                elif item.isfile():
                    target.parent.mkdir(parents=True, exist_ok=True)
                    with tar.extractfile(item) as source, target.open("xb") as output:
                        shutil.copyfileobj(source, output)
                    # Compose services may read individual bind mounts as non-root.
                    target.chmod(0o644)
                    files.add(item.name)
                else:
                    raise ValueError("Archive contains a link or special file")
        if not required <= files or (tree / "environment").read_text().strip() != stage:
            raise ValueError("Incomplete bundle or wrong environment")
        if json.loads((tree / "release.meta.json").read_text())["sha"] != sha:
            raise ValueError("Bundle commit does not match requested SHA")
        for directory in tree.rglob("*"):
            if directory.is_dir():
                directory.chmod(0o755)
        (tree / ".approved-sha256").write_text(expected + "\n")
        if destination.exists() or destination.is_symlink():
            if (destination.is_symlink() or not (destination / ".approved-sha256").is_file()
                    or (destination / ".approved-sha256").read_text().strip() != expected):
                raise ValueError("A different bundle is already approved for this commit")
        else:
            tree.rename(destination)
    print(f"CI_BUNDLE_APPROVED stage={stage} sha={sha} sha256={expected}")


if __name__ == "__main__":
    try:
        approve(*sys.argv[1:])
    except (OSError, ValueError, KeyError, TypeError, tarfile.TarError) as exc:
        sys.exit(f"Bundle approval failed: {exc}")

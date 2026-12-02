#!/usr/bin/env python3
"""Collect deterministic, read-only local context for a software release."""

from __future__ import annotations

import argparse
import json
import re
import subprocess
from pathlib import Path
from typing import Any
from urllib.parse import urlsplit, urlunsplit


def run(repo: Path, *args: str) -> str | None:
    result = subprocess.run(
        ["git", "-C", str(repo), *args],
        check=False,
        capture_output=True,
        text=True,
    )
    return result.stdout.strip() if result.returncode == 0 else None


def read_json(path: Path) -> dict[str, Any] | None:
    try:
        value = json.loads(path.read_text(encoding="utf-8"))
    except (OSError, UnicodeDecodeError, json.JSONDecodeError):
        return None
    return value if isinstance(value, dict) else None


def remote_slug(remote: str | None) -> str | None:
    if not remote:
        return None
    match = re.search(r"(?:github\.com[:/])([^/]+/[^/]+?)(?:\.git)?$", remote)
    return match.group(1) if match else None


def safe_remote(remote: str | None) -> str | None:
    """Remove HTTP credentials before emitting a remote URL."""
    if not remote or "://" not in remote:
        return remote
    parsed = urlsplit(remote)
    hostname = parsed.hostname or ""
    if parsed.port:
        hostname = f"{hostname}:{parsed.port}"
    return urlunsplit((parsed.scheme, hostname, parsed.path, parsed.query, parsed.fragment))


def tracked_files(repo: Path) -> list[str]:
    output = run(repo, "ls-files")
    return output.splitlines() if output else []


def manifest_versions(repo: Path, files: list[str]) -> list[dict[str, str]]:
    versions: list[dict[str, str]] = []
    for rel in files:
        path = repo / rel
        if path.name == "package.json":
            data = read_json(path)
            if data and isinstance(data.get("version"), str):
                versions.append({"path": rel, "kind": "npm", "version": data["version"]})
        elif path.name in {"pyproject.toml", "Cargo.toml"}:
            try:
                text = path.read_text(encoding="utf-8")
            except (OSError, UnicodeDecodeError):
                continue
            match = re.search(r"(?m)^version\s*=\s*[\"']([^\"']+)[\"']", text)
            if match:
                kind = "python" if path.name == "pyproject.toml" else "cargo"
                versions.append({"path": rel, "kind": kind, "version": match.group(1)})
    return versions


def main() -> int:
    parser = argparse.ArgumentParser()
    parser.add_argument("--repo", default=".", help="Path inside the Git repository")
    parser.add_argument("--pretty", action="store_true")
    args = parser.parse_args()

    requested = Path(args.repo).expanduser().resolve()
    root_text = run(requested, "rev-parse", "--show-toplevel")
    if not root_text:
        parser.error(f"not a Git repository: {requested}")
    repo = Path(root_text)
    files = tracked_files(repo)
    latest_tag = run(repo, "describe", "--tags", "--abbrev=0")
    origin = run(repo, "remote", "get-url", "origin")

    changelogs = [
        rel for rel in files
        if Path(rel).name.lower() in {"changelog.md", "changes.md", "history.md", "news.md"}
    ]
    release_files = [
        rel for rel in files
        if (
            rel.startswith(".changeset/")
            or rel.startswith(".github/workflows/") and any(
                word in Path(rel).name.lower() for word in ("release", "publish", "deploy")
            )
            or Path(rel).name in {
                ".releaserc", ".releaserc.json", "release-please-config.json",
                ".release-please-manifest.json", "goreleaser.yml", ".goreleaser.yml",
            }
        )
    ]

    range_spec = f"{latest_tag}..HEAD" if latest_tag else "HEAD"
    commits = run(repo, "log", "--max-count=75", "--format=%H%x09%an%x09%s", range_spec)
    changed = run(repo, "diff", "--name-status", range_spec)

    context = {
        "repo_root": str(repo),
        "github_repository": remote_slug(origin),
        "origin": safe_remote(origin),
        "branch": run(repo, "branch", "--show-current"),
        "head": run(repo, "rev-parse", "HEAD"),
        "status": (run(repo, "status", "--short") or "").splitlines(),
        "latest_tag": latest_tag,
        "tags_at_head": (run(repo, "tag", "--points-at", "HEAD") or "").splitlines(),
        "manifest_versions": manifest_versions(repo, files),
        "changelog_files": changelogs,
        "release_automation_files": release_files,
        "commits_since_latest_tag": commits.splitlines() if commits else [],
        "changes_since_latest_tag": changed.splitlines() if changed else [],
    }
    print(json.dumps(context, indent=2 if args.pretty else None, sort_keys=True))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())

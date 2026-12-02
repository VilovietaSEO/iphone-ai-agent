#!/usr/bin/env python3
"""Collect deterministic Git and changelog context for changelog curation."""

from __future__ import annotations

import argparse
import json
import re
import subprocess
import sys
from pathlib import Path


CHANGELOG_NAMES = ("CHANGELOG.md", "CHANGELOG", "HISTORY.md", "NEWS.md", "RELEASES.md")
VERSION_HEADING = re.compile(
    r"^##\s+\[?(?P<version>[^\]\s]+)\]?"
    r"(?:\s+-\s+(?P<date>\d{4}-\d{2}-\d{2}))?"
    r"(?:\s+\[YANKED\])?\s*$",
    re.IGNORECASE,
)


def run_git(*args: str, required: bool = True) -> str | None:
    result = subprocess.run(
        ["git", *args],
        text=True,
        stdout=subprocess.PIPE,
        stderr=subprocess.PIPE,
        check=False,
    )
    if result.returncode == 0:
        return result.stdout.strip()
    if required:
        raise RuntimeError(result.stderr.strip() or f"git {' '.join(args)} failed")
    return None


def find_changelog(repo_root: Path, explicit: str | None) -> Path | None:
    if explicit:
        candidate = Path(explicit).expanduser()
        if not candidate.is_absolute():
            candidate = repo_root / candidate
        return candidate.resolve()
    for name in CHANGELOG_NAMES:
        candidate = repo_root / name
        if candidate.is_file():
            return candidate
    return None


def changelog_summary(path: Path | None) -> dict[str, object]:
    if path is None:
        return {"exists": False, "path": None, "releases": [], "has_unreleased": False}
    if not path.is_file():
        return {"exists": False, "path": str(path), "releases": [], "has_unreleased": False}

    releases: list[dict[str, str | None]] = []
    has_unreleased = False
    for line in path.read_text(encoding="utf-8").splitlines():
        match = VERSION_HEADING.match(line)
        if not match:
            continue
        version = match.group("version")
        if version.lower() == "unreleased":
            has_unreleased = True
            continue
        releases.append(
            {
                "version": version,
                "date": match.group("date"),
                "yanked": "[YANKED]" in line.upper(),
            }
        )
    return {
        "exists": True,
        "path": str(path),
        "has_unreleased": has_unreleased,
        "releases": releases,
    }


def status_entries(raw: str) -> list[dict[str, str]]:
    entries: list[dict[str, str]] = []
    for line in raw.splitlines():
        if len(line) < 4:
            continue
        entries.append({"index": line[0], "worktree": line[1], "path": line[3:]})
    return entries


def remote_url() -> str | None:
    raw = run_git("remote", "get-url", "origin", required=False)
    if not raw:
        return None
    # Remote URLs are useful for link construction, but strip embedded credentials.
    return re.sub(r"(https?://)[^/@]+@", r"\1", raw)


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--base", help="Explicit release base revision or tag")
    parser.add_argument("--changelog", help="Explicit changelog path")
    args = parser.parse_args()

    try:
        repo_root = Path(run_git("rev-parse", "--show-toplevel") or "").resolve()
        changelog = find_changelog(repo_root, args.changelog)
        latest_tag = run_git("describe", "--tags", "--abbrev=0", required=False)
        base = args.base or latest_tag
        commit_range = f"{base}..HEAD" if base else None
        empty_tree = run_git("hash-object", "-t", "tree", "/dev/null") if not base else None
        diff_range = f"{base}...HEAD" if base else f"{empty_tree}..HEAD"

        commits: list[list[str]] = []
        if commit_range:
            raw_commits = run_git("log", "--format=%h%x09%s", commit_range, required=False) or ""
        else:
            raw_commits = run_git(
                "log", "--max-count=200", "--format=%h%x09%s", required=False
            ) or ""
        commits = [line.split("\t", 1) for line in raw_commits.splitlines() if line]

        raw_tags = run_git(
            "for-each-ref",
            "--sort=-creatordate",
            "--format=%(refname:short)%09%(creatordate:short)",
            "refs/tags",
            required=False,
        ) or ""
        tags = [line.split("\t", 1) for line in raw_tags.splitlines()[:30] if line]

        context = {
            "repo_root": str(repo_root),
            "branch": run_git("branch", "--show-current", required=False),
            "head": run_git("rev-parse", "--short", "HEAD"),
            "origin": remote_url(),
            "changelog": changelog_summary(changelog),
            "latest_reachable_tag": latest_tag,
            "selected_base": base,
            "commits_since_base": [
                {"sha": item[0], "subject": item[1] if len(item) > 1 else ""}
                for item in commits
            ],
            "committed_diff_stat": run_git("diff", "--stat", diff_range, required=False),
            "staged_diff_stat": run_git("diff", "--cached", "--stat", required=False),
            "unstaged_diff_stat": run_git("diff", "--stat", required=False),
            "working_tree": status_entries(run_git("status", "--porcelain=v1") or ""),
            "recent_tags": [
                {"tag": item[0], "date": item[1] if len(item) > 1 else None} for item in tags
            ],
        }
        print(json.dumps(context, indent=2, sort_keys=True))
        return 0
    except (OSError, RuntimeError, UnicodeError) as error:
        print(f"Unable to collect changelog context: {error}", file=sys.stderr)
        return 2


if __name__ == "__main__":
    raise SystemExit(main())

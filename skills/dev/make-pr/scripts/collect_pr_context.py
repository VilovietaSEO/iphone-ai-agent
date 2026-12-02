#!/usr/bin/env python3
"""Collect read-only Git context for preparing a pull request."""

from __future__ import annotations

import argparse
import json
import subprocess
import sys
from pathlib import Path


def git(*args: str, check: bool = True) -> str:
    process = subprocess.run(
        ["git", *args],
        check=False,
        stdout=subprocess.PIPE,
        stderr=subprocess.PIPE,
        text=True,
    )
    if check and process.returncode != 0:
        message = process.stderr.strip() or process.stdout.strip()
        raise RuntimeError(message or f"git {' '.join(args)} failed")
    return process.stdout.rstrip("\r\n")


def optional_git(*args: str) -> str | None:
    value = git(*args, check=False)
    return value or None


def ref_exists(ref: str) -> bool:
    process = subprocess.run(
        ["git", "show-ref", "--verify", "--quiet", ref],
        check=False,
        stdout=subprocess.DEVNULL,
        stderr=subprocess.DEVNULL,
    )
    return process.returncode == 0


def infer_base(explicit_base: str | None) -> tuple[str | None, str | None]:
    if explicit_base:
        return explicit_base, explicit_base

    remote_head = optional_git("symbolic-ref", "--quiet", "--short", "refs/remotes/origin/HEAD")
    if remote_head:
        branch = remote_head.removeprefix("origin/")
        return branch, remote_head

    for branch in ("main", "master"):
        if ref_exists(f"refs/remotes/origin/{branch}"):
            return branch, f"origin/{branch}"
        if ref_exists(f"refs/heads/{branch}"):
            return branch, branch
    return None, None


def parse_status(raw_status: str) -> dict[str, object]:
    entries: list[dict[str, str]] = []
    staged = 0
    unstaged = 0
    untracked = 0

    for line in raw_status.splitlines():
        if len(line) < 3:
            continue
        index_status, worktree_status, path = line[0], line[1], line[3:]
        entries.append({"index": index_status, "worktree": worktree_status, "path": path})
        if index_status == "?" and worktree_status == "?":
            untracked += 1
            continue
        if index_status != " ":
            staged += 1
        if worktree_status != " ":
            unstaged += 1

    return {
        "counts": {"staged": staged, "unstaged": unstaged, "untracked": untracked},
        "entries": entries,
    }


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--base", help="Explicit base branch or revision")
    args = parser.parse_args()

    try:
        repo_root = Path(git("rev-parse", "--show-toplevel"))
    except RuntimeError as error:
        print(f"Not a Git repository: {error}", file=sys.stderr)
        return 2

    branch = optional_git("branch", "--show-current")
    head = optional_git("rev-parse", "--short", "HEAD")
    upstream = optional_git("rev-parse", "--abbrev-ref", "--symbolic-full-name", "@{upstream}")
    ahead = behind = None
    if upstream:
        counts = optional_git("rev-list", "--left-right", "--count", f"HEAD...{upstream}")
        if counts:
            ahead_text, behind_text = counts.split()
            ahead, behind = int(ahead_text), int(behind_text)

    base_branch, base_ref = infer_base(args.base)
    commits: list[str] = []
    committed_diff_stat = None
    if base_ref:
        commits_text = optional_git("log", "--format=%h %s", f"{base_ref}..HEAD")
        commits = commits_text.splitlines() if commits_text else []
        committed_diff_stat = optional_git("diff", "--stat", f"{base_ref}...HEAD")

    context = {
        "repo_root": str(repo_root),
        "branch": branch,
        "head": head,
        "upstream": upstream,
        "ahead": ahead,
        "behind": behind,
        "base_branch": base_branch,
        "base_ref": base_ref,
        "commits_from_base": commits,
        "committed_diff_stat": committed_diff_stat,
        "staged_diff_stat": optional_git("diff", "--cached", "--stat"),
        "unstaged_diff_stat": optional_git("diff", "--stat"),
        "status": parse_status(git("status", "--porcelain=v1")),
    }
    print(json.dumps(context, indent=2, sort_keys=True))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())

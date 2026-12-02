#!/usr/bin/env python3
"""Inventory database-related files and matched line numbers without judging quality."""

from __future__ import annotations

import argparse
import json
import os
import re
from pathlib import Path


SKIP_DIRS = {
    ".git", ".next", ".turbo", ".venv", "venv", "node_modules", "dist",
    "build", "coverage", "archive", "archives", "tmp",
    ".pytest_cache", "__pycache__",
}
SKIP_NAMES = {".env", ".env.local", ".env.production", ".env.development"}
TEXT_SUFFIXES = {
    ".cjs", ".go", ".js", ".json", ".jsx", ".md", ".mjs", ".prisma",
    ".py", ".rb", ".rs", ".sh", ".sql", ".toml", ".ts", ".tsx",
    ".yaml", ".yml",
}
MAX_BYTES = 2_000_000

PATTERNS = {
    "connection_bindings": re.compile(
        r"DATABASE_URL|DIRECT_URL|TURSO_DATABASE_URL|TURSO_AUTH_TOKEN|"
        r"@libsql|better-sqlite3|sqlite3|drizzle|prisma|\bpg\b|neon\(", re.I
    ),
    "schema_ddl": re.compile(
        r"\bCREATE\s+(?:TABLE|INDEX|UNIQUE\s+INDEX|TRIGGER|VIEW)|"
        r"\bALTER\s+TABLE|\bDROP\s+(?:TABLE|INDEX|VIEW)", re.I
    ),
    "integrity": re.compile(
        r"\bPRIMARY\s+KEY|\bFOREIGN\s+KEY|\bREFERENCES\b|\bNOT\s+NULL|"
        r"\bCHECK\s*\(|\bUNIQUE\b|ON\s+DELETE", re.I
    ),
    "transactions_concurrency": re.compile(
        r"\bBEGIN\b|\bCOMMIT\b|\bROLLBACK\b|transaction\s*\(|"
        r"FOR\s+UPDATE|SKIP\s+LOCKED|advisory|busy_timeout|Promise\.race|"
        r"idempoten|claim_token|lease", re.I
    ),
    "lifecycle": re.compile(
        r"retention|cleanup|erasure|deleted_at|deletedAt|expires_at|expiresAt|"
        r"\bVACUUM\b|autovacuum|checkpoint", re.I
    ),
    "queries_indexes": re.compile(
        r"\bEXPLAIN\b|pg_stat|sqlite_master|pragma_|CREATE\s+(?:UNIQUE\s+)?INDEX|"
        r"\.where\s*\(|\.orderBy\s*\(|ON\s+CONFLICT", re.I
    ),
    "database_tests": re.compile(
        r"db\.test|database test|migration.*test|concurren.*test|"
        r"idempoten.*test|schema.*drift|test.*database", re.I
    ),
}


def should_skip(path: Path) -> bool:
    return path.name in SKIP_NAMES or any(part in SKIP_DIRS for part in path.parts)


def iter_files(root: Path):
    for dirpath, dirnames, filenames in os.walk(root):
        dirnames[:] = sorted(d for d in dirnames if d not in SKIP_DIRS)
        base = Path(dirpath)
        for filename in sorted(filenames):
            path = base / filename
            if should_skip(path) or path.suffix.lower() not in TEXT_SUFFIXES:
                continue
            try:
                if path.stat().st_size > MAX_BYTES:
                    continue
            except OSError:
                continue
            yield path


def inventory(root: Path) -> dict:
    categories: dict[str, list[dict]] = {name: [] for name in PATTERNS}
    scanned = 0
    unreadable: list[str] = []
    for path in iter_files(root):
        rel = path.relative_to(root).as_posix()
        try:
            text = path.read_text(encoding="utf-8", errors="replace")
        except OSError:
            unreadable.append(rel)
            continue
        scanned += 1
        lines = text.splitlines()
        for name, pattern in PATTERNS.items():
            matched = [index for index, line in enumerate(lines, 1) if pattern.search(line)]
            if name == "database_tests" and pattern.search(rel) and 1 not in matched:
                matched.insert(0, 1)
            if matched:
                categories[name].append({"path": rel, "lines": matched})

    return {
        "contract": "database-surface-inventory.v1",
        "root": str(root.resolve()),
        "files_scanned": scanned,
        "categories": categories,
        "unreadable": sorted(unreadable),
        "limitations": [
            "Keyword inventory only; it does not establish correctness, authority, or live parity.",
            "Environment files, dependencies, archives, generated outputs, large files, and binary formats are excluded.",
            "Line numbers identify matched evidence locations; source must be read before drawing conclusions.",
        ],
    }


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("root", type=Path, help="Repository or bounded source directory")
    parser.add_argument("--pretty", action="store_true", help="Pretty-print JSON")
    parser.add_argument("--output", type=Path, help="Optional JSON output path")
    args = parser.parse_args()

    if not args.root.is_dir():
        parser.error(f"root is not a directory: {args.root}")
    result = inventory(args.root)
    rendered = json.dumps(result, indent=2 if args.pretty else None, sort_keys=True) + "\n"
    if args.output:
        args.output.parent.mkdir(parents=True, exist_ok=True)
        args.output.write_text(rendered, encoding="utf-8")
    else:
        print(rendered, end="")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())

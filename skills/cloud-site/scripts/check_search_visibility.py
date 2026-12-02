#!/usr/bin/env python3
"""Require index/follow HTML directives for a publishable Cloud Site package."""

import argparse
import json
import sys
from html.parser import HTMLParser
from pathlib import Path


class RobotMetaParser(HTMLParser):
    def __init__(self):
        super().__init__()
        self.directives = []
        self.in_head = False

    def handle_starttag(self, tag, attrs):
        if tag.lower() == "head":
            self.in_head = True
        if tag.lower() != "meta":
            return
        values = {key.lower(): value for key, value in attrs if key and value is not None}
        name = values.get("name", "").lower()
        if name == "robots" or "bot" in name or name in {"slurp", "baiduspider"}:
            self.directives.append((name, values.get("content", ""), self.in_head))

    def handle_endtag(self, tag):
        if tag.lower() == "head":
            self.in_head = False


def check(site_dir: Path, record_path: Path) -> list[str]:
    record = json.loads(record_path.read_text(encoding="utf-8"))
    if record.get("search_visibility") != "index_follow":
        return ["site-record.json search_visibility must be index_follow for a published Cloud Site"]
    errors = []
    pages = sorted(site_dir.rglob("*.html"))
    if not pages:
        return ["site directory has no HTML pages"]
    for page in pages:
        parser = RobotMetaParser()
        parser.feed(page.read_text(encoding="utf-8"))
        robots = [content for name, content, in_head in parser.directives if name == "robots" and in_head]
        if len(robots) != 1:
            errors.append(f"{page.relative_to(site_dir)}: expected exactly one robots meta tag")
            continue
        tokens = {part.strip().lower() for part in robots[0].split(",")}
        if not {"index", "follow"}.issubset(tokens):
            errors.append(f"{page.relative_to(site_dir)}: robots meta must explicitly contain index, follow")
        for name, content, _ in parser.directives:
            directives = {part.strip().lower() for part in content.split(",")}
            if directives & {"noindex", "nofollow", "none"}:
                errors.append(f"{page.relative_to(site_dir)}: {name} contains a restrictive directive")
    return errors


def main() -> int:
    ap = argparse.ArgumentParser(description=__doc__)
    ap.add_argument("--site-dir", type=Path, required=True)
    ap.add_argument("--record", type=Path, required=True)
    args = ap.parse_args()
    try:
        errors = check(args.site_dir, args.record)
    except (OSError, ValueError, json.JSONDecodeError) as exc:
        print(f"search visibility check failed: {exc}", file=sys.stderr)
        return 2
    if errors:
        for error in errors:
            print(error, file=sys.stderr)
        return 1
    print(f"index_follow PASS: {len(list(args.site_dir.rglob('*.html')))} HTML pages")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())

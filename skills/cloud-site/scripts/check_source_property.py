#!/usr/bin/env python3
"""Check the hard source-property and per-page identity contract.

Usage: check_source_property.py --site-record site-record.json --source-url https://example.com
       [--out report.json] site/*.html

This helper measures mechanical requirements only: one verified source-property URL, one visible
absolute source link per page, and unique property/content IDs, titles and H1s inside the property.
Content quality and substantive uniqueness remain operator judgements backed by check_overlap.py.
"""
import argparse, html, json, re, sys
from urllib.parse import urlsplit, urlunsplit

def norm(url):
    p = urlsplit(url.strip())
    if p.scheme not in ("http", "https") or not p.netloc:
        return ""
    path = p.path or "/"
    if path != "/": path = path.rstrip("/") + "/"
    return urlunsplit((p.scheme.lower(), p.netloc.lower(), path, "", ""))

def first(pattern, text):
    m = re.search(pattern, text, re.I | re.S)
    return re.sub(r"\s+", " ", re.sub(r"<[^>]+>", " ", html.unescape(m.group(1)))).strip() if m else ""

def meta(name, text):
    m = re.search(r'<meta[^>]+name=["\']' + re.escape(name) + r'["\'][^>]*>', text, re.I)
    if not m:
        m = re.search(r'<meta[^>]+content=["\']([^"\']+)["\'][^>]+name=["\']' + re.escape(name) + r'["\'][^>]*>', text, re.I)
        return html.unescape(m.group(1)).strip() if m else ""
    c = re.search(r'content=["\']([^"\']*)["\']', m.group(0), re.I)
    return html.unescape(c.group(1)).strip() if c else ""

def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--site-record", required=True)
    ap.add_argument("--source-url", required=True)
    ap.add_argument("--out")
    ap.add_argument("pages", nargs="+")
    a = ap.parse_args()
    problems = []
    try: record = json.load(open(a.site_record))
    except Exception as e:
        print(f"malformed site record: {e}"); return 2
    source = norm(a.source_url)
    stored = norm(record.get("source_property", {}).get("url", ""))
    prop = record.get("property_id", "")
    if not source: problems.append("--source-url is not an absolute http(s) URL")
    if stored != source: problems.append(f"site-record source_property.url does not match {a.source_url!r}")
    if not record.get("source_property", {}).get("verified"): problems.append("source_property.verified is not true")
    if not prop: problems.append("site-record property_id is empty")
    seen = {"content_id": {}, "title": {}, "h1": {}}
    rows = []
    for path in a.pages:
        try: text = open(path, errors="ignore").read()
        except Exception as e:
            problems.append(f"{path}: unreadable: {e}"); continue
        hrefs = [html.unescape(x) for x in re.findall(r'<a[^>]+href=["\']([^"\']+)["\']', text, re.I)]
        source_links = [x for x in hrefs if norm(x) == source]
        cid = meta("cloud-site-content-id", text)
        pid = meta("cloud-site-property-id", text)
        title = first(r"<title[^>]*>(.*?)</title>", text)
        h1 = first(r"<h1[^>]*>(.*?)</h1>", text)
        row = {"page": path, "property_id": pid, "content_id": cid, "title": title, "h1": h1, "source_links": len(source_links)}
        rows.append(row)
        if not source_links: problems.append(f"{path}: missing exact source-property link")
        if prop and pid != prop: problems.append(f"{path}: property id {pid!r} does not match site record")
        if not cid: problems.append(f"{path}: cloud-site-content-id is empty")
        for label, value in (("content_id", cid), ("title", title), ("h1", h1)):
            if not value: problems.append(f"{path}: {label} is empty")
            elif value in seen[label]: problems.append(f"{path}: duplicate {label} with {seen[label][value]}")
            else: seen[label][value] = path
    report = {"source_url": a.source_url, "property_id": prop, "pages": rows, "passed": not problems, "problems": problems}
    if a.out: json.dump(report, open(a.out, "w"), indent=2)
    print(json.dumps(report, indent=2))
    return 1 if problems else 0

if __name__ == "__main__": sys.exit(main())

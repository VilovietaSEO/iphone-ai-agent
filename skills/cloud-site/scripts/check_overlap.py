#!/usr/bin/env python3
"""Measure text overlap between pages of one business's cloud sites.

Usage: check_overlap.py [--max-jaccard 0.20] [--shared-block <file>] [--out report.json] <page ...>
  page: a local .html path or an http(s) URL (fetched). Give the new site's pages plus every page
  already live for the business (from network.json).
Reports, per pair, the 8-word-shingle Jaccard similarity and the verbatim blocks (p/li of 8+ words)
they share; blocks that also appear in --shared-block (the network's declared shared text, e.g. the
checklist definition) are ignored. Exit 1 when any pair exceeds --max-jaccard or shares an undeclared
verbatim block; exit 0 otherwise. It measures; which page to rewrite is the operator's call."""
import argparse, itertools, json, re, sys, urllib.request

def load(src):
    if re.match(r'https?://', src):
        with urllib.request.urlopen(urllib.request.Request(src, headers={"User-Agent": "cloud-site-check-overlap"}), timeout=60) as r:
            return r.read().decode("utf-8", "ignore")
    return open(src, errors="ignore").read()

def body(html):
    html = re.sub(r"<script.*?</script>|<style.*?</style>", "", html, flags=re.S)
    return html.split("</head>", 1)[-1]

def blocks(b):
    out = []
    for x in re.findall(r"<(?:p|li)[^>]*>(.*?)</(?:p|li)>", b, re.S):
        t = re.sub(r"\s+", " ", re.sub(r"<[^>]+>", " ", x)).strip().lower()
        if len(t.split()) >= 8: out.append(t)
    return set(out)

def shingles(b, n=8):
    w = re.sub(r"\s+", " ", re.sub(r"<[^>]+>", " ", b)).lower().split()
    return set(" ".join(w[i:i + n]) for i in range(max(0, len(w) - n + 1)))

def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--max-jaccard", type=float, default=0.20)
    ap.add_argument("--shared-block", action="append", default=[])
    ap.add_argument("--out")
    ap.add_argument("pages", nargs="+")
    a = ap.parse_args()
    declared = set()
    for f in a.shared_block: declared |= blocks("<p>" + open(f, errors="ignore").read() + "</p>") | blocks(open(f, errors="ignore").read())
    P = {}
    for src in a.pages:
        try: b = body(load(src))
        except Exception as e: print(f"unreadable {src}: {e}", file=sys.stderr); continue
        P[src] = {"words": len(re.sub(r"<[^>]+>", " ", b).split()), "blocks": blocks(b), "sh": shingles(b)}
    pairs, fail = [], False
    for x, y in itertools.combinations(P, 2):
        A, B = P[x]["sh"], P[y]["sh"]; j = len(A & B) / max(1, len(A | B))
        shared = sorted(P[x]["blocks"] & P[y]["blocks"] - declared, key=len, reverse=True)
        over = j > a.max_jaccard or bool(shared)
        fail |= over
        pairs.append({"a": x, "b": y, "jaccard": round(j, 3), "undeclared_shared_blocks": shared[:10], "over": over})
    pairs.sort(key=lambda p: -p["jaccard"])
    report = {"max_jaccard": a.max_jaccard, "pages": {k: {"words": v["words"], "blocks": len(v["blocks"])} for k, v in P.items()}, "pairs": pairs}
    if a.out: json.dump(report, open(a.out, "w"), indent=1)
    for p in pairs[:15]:
        flag = "OVER" if p["over"] else "ok  "
        print(f"{flag} {p['jaccard']:.3f} shared_blocks={len(p['undeclared_shared_blocks'])}  {p['a'][-60:]}  ~  {p['b'][-60:]}")
    print(f"pages={len(P)} pairs={len(pairs)} over={sum(p['over'] for p in pairs)}")
    return 1 if fail else 0

if __name__ == "__main__":
    sys.exit(main())

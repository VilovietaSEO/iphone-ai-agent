#!/usr/bin/env python3
"""Count the voice and entity floors of a cloud-site page.
Usage: check_voice.py --business "<name>" --city "<city>" [--website <url>] <page.html ...>
Counts we/our, promotional words, business and city mentions, the Key Takeaways / Quick Answer / FAQ blocks,
and the JSON-LD LocalBusiness @id, sameAs and telephone. Exit 1 when a floor fails. It counts; the operator reads."""
import argparse, json, re, sys

PROMO = ("premier", "trusted", "expert", "experts", "affordable", "world-class", "top-rated", "leading", "unbeatable", "luxury", "dream")

def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--business", required=True); ap.add_argument("--city", required=True); ap.add_argument("--website")
    ap.add_argument("pages", nargs="+")
    a = ap.parse_args(); fail = False
    for f in a.pages:
        h = open(f, errors="ignore").read()
        body = re.sub(r"<script.*?</script>|<style.*?</style>", "", h, flags=re.S).split("</head>", 1)[-1]
        t = re.sub(r"\s+", " ", re.sub(r"<[^>]+>", " ", body))
        low = t.lower(); words = re.findall(r"[a-z']+", low)
        we = sum(words.count(w) for w in ("we", "our", "we're", "us"))
        promo = {w: words.count(w) for w in PROMO if words.count(w)}
        biz = low.count(a.business.lower()); city = low.count(a.city.lower())
        h1 = re.search(r"<h1[^>]*>(.*?)</h1>", body, re.S); h1 = re.sub(r"<[^>]+>", "", h1.group(1)) if h1 else ""
        qa = re.search(r"Quick Answer(.{0,600})", t); qa = qa.group(1) if qa else ""
        blocks = {k: bool(re.search(k, t, re.I)) for k in ("Key Takeaways", "Quick Answer", "Frequently Asked Questions")}
        faq_h3 = len(re.findall(r"<h3[^>]*>[^<]*\?", body))
        lb = None; faqpage = 0
        for s in re.findall(r'<script type="application/ld\+json">(.*?)</script>', h, re.S):
            try: d = json.loads(s)
            except Exception: continue
            for n in d.get("@graph", [d]):
                if n.get("@type") == "LocalBusiness": lb = n
                if n.get("@type") == "FAQPage": faqpage = len(n.get("mainEntity", []))
        problems = []
        if we: problems.append(f"we/our/us used {we}x")
        if sum(promo.values()) > 2: problems.append(f"promotional words {promo}")
        if biz < 3: problems.append(f"business named only {biz}x in the body")
        if not (a.city.lower() in (h1 + qa).lower()): problems.append("city not named in H1 or Quick Answer")
        for k, v in blocks.items():
            if not v: problems.append(f"missing {k}")
        if lb is None: problems.append("no LocalBusiness node")
        else:
            i = lb.get("@id", "")
            if not i.startswith("http"): problems.append(f"LocalBusiness @id is relative: {i!r}")
            if not lb.get("sameAs"): problems.append("LocalBusiness sameAs empty")
            if a.website and lb.get("url") != a.website: problems.append(f"LocalBusiness url {lb.get('url')!r} != facts")
        if faq_h3 and faqpage != faq_h3: problems.append(f"FAQPage has {faqpage} questions, page has {faq_h3}")
        status = "FAIL" if problems else "ok  "
        fail |= bool(problems)
        print(f"{status} {f[-60:]} words={len(words)} we={we} promo={sum(promo.values())} business={biz} city={city} faq={faq_h3}")
        for p in problems: print("      - " + p)
    return 1 if fail else 0

if __name__ == "__main__":
    sys.exit(main())

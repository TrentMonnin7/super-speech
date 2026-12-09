"""Command line.

  python3 -m superspeech_gen batch [--limit N] [--category C] [--top 50] [--out output/batch-001.json]
  python3 -m superspeech_gen alternatives "An arm and a leg" [-n 20]
  python3 -m superspeech_gen score "A NORMAN DULL EGG" "An arm and a leg" [--familiarity 5]

`batch` never touches the game or the approved database: everything it writes is
status pending_review, in generator/output/.
"""
import argparse
import json
import os
import sys

from .pipeline import candidates_for, number, run, save
from .scoring import score

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.dirname(HERE)
PHRASES = os.path.join(ROOT, "data", "phrases.json")
APPROVED = os.path.join(ROOT, "data", "approved.json")


VISUAL_REASONS = {"Too visually obvious", "Too easy"}


def _giveaways(puzzle, answer):
    """Puzzle words that spell a 3+ letter piece of the answer: what made it look too close."""
    ans = [a for a in answer.lower().replace("-", " ").split() if len(a) >= 3]
    out = set()
    for w in puzzle.lower().split():
        if len(w) >= 3 and any(w[i:i + 3] in a for a in ans for i in range(len(w) - 2)):
            out.add(w.upper())
    return out


def _approved():
    """Approved puzzles and answers; reviewed puzzles that must not come back; and, per answer,
    words a reviewer found too revealing."""
    puzzles, answers, blocked = [], set(), {}
    if os.path.exists(APPROVED):
        data = json.load(open(APPROVED))
        data = data.get("puzzles", []) if isinstance(data, dict) else data
        puzzles += [p["puzzle"] for p in data]
        answers |= {p["answer"].lower() for p in data}
    rdir = os.path.join(ROOT, "data", "reviews")
    for name in sorted(os.listdir(rdir)) if os.path.isdir(rdir) else []:
        if name.endswith(".json"):
            for r in json.load(open(os.path.join(rdir, name))).get("reviews", []):
                if r.get("status") in ("rejected", "needs_revision"):
                    puzzles.append(r["puzzle"])
                rv = r.get("review", {})
                visual = VISUAL_REASONS & set(rv.get("reasons", [])) or "close" in rv.get("note", "").lower()
                if r.get("status") == "rejected" and visual:
                    blocked.setdefault(r["answer"].lower(), set()).update(_giveaways(r["puzzle"], r["answer"]))
    return puzzles, answers, blocked


def _pick(accepted, top):
    """Best `top` puzzles by quality, spread across categories."""
    by_cat = {}
    for r in sorted(accepted, key=lambda r: -r["qualityScore"]):
        by_cat.setdefault(r["category"], []).append(r)
    out = []
    while len(out) < top and any(by_cat.values()):
        for cat in sorted(by_cat, key=lambda c: -(by_cat[c][0]["qualityScore"] if by_cat[c] else 0)):
            if by_cat[cat] and len(out) < top:
                out.append(by_cat[cat].pop(0))
    return sorted(out, key=lambda r: -r["qualityScore"])


def main(argv=None):
    ap = argparse.ArgumentParser(prog="superspeech_gen", description=__doc__,
                                 formatter_class=argparse.RawDescriptionHelpFormatter)
    sp = ap.add_subparsers(dest="cmd", required=True)
    b = sp.add_parser("batch", help="generate puzzles for the phrase database")
    b.add_argument("--limit", type=int)
    b.add_argument("--phrases", default=PHRASES, help="phrase file to read")
    b.add_argument("--category")
    b.add_argument("--top", type=int, default=50, help="how many to keep for review")
    b.add_argument("--out", default=os.path.join(ROOT, "output", "batch-001.json"))
    a = sp.add_parser("alternatives", help="regenerate candidates for one answer")
    a.add_argument("answer")
    a.add_argument("-n", type=int, default=20)
    a.add_argument("--familiarity", type=int, default=4)
    s = sp.add_parser("score", help="score a hand-written puzzle")
    s.add_argument("puzzle")
    s.add_argument("answer")
    s.add_argument("--familiarity", type=int, default=4)
    args = ap.parse_args(argv)

    if args.cmd == "score":
        print(json.dumps(score(args.puzzle, args.answer, args.familiarity), indent=1))
    elif args.cmd == "alternatives":
        for c in candidates_for(args.answer, args.familiarity, keep=args.n):
            s = c["scores"]
            print(f"{c['qualityScore']:5} phon {s['phoneticAccuracy']:4} disr {s['wordBoundaryDisruption']:4} "
                  f"vis {s['visualDeception']:4} {c['difficulty']:6} {c['status']:14} {c['puzzle']}")
    else:
        phrases = json.load(open(args.phrases))["phrases"]
        if args.category:
            phrases = [p for p in phrases if p["category"].lower() == args.category.lower()]
        existing_puzzles, existing_answers, blocked = _approved()
        phrases = [p for p in phrases if p["answer"].lower() not in existing_answers]
        if args.limit:
            phrases = phrases[: args.limit]
        accepted, rejected = run(phrases, existing_puzzles, blocked=blocked, log=lambda m: print(m, file=sys.stderr))
        kept = number(_pick(accepted, args.top))
        os.makedirs(os.path.dirname(args.out), exist_ok=True)
        save(args.out, {"generated": len(phrases), "passed": len(accepted), "kept": len(kept), "puzzles": kept})
        save(args.out.replace(".json", "-rejected.json"), rejected)
        print(f"{len(phrases)} phrases, {len(accepted)} passed, {len(kept)} kept -> {args.out}", file=sys.stderr)


if __name__ == "__main__":
    main()

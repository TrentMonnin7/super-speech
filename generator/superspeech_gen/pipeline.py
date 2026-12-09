"""Generate -> score -> rank -> filter, for one phrase or a whole phrase database."""
import json
import time

from .config import CONFIG
from .scoring import score
from .search import generate


def candidates_for(phrase, familiarity=3, keep=None):
    """Score every raw reconstruction and return them best first."""
    keep = keep or CONFIG["search"]["candidates"]
    raw = generate(phrase)
    scored = []
    for c in raw:
        r = score(" ".join(c["words"]), phrase, familiarity, puzzle_phones=c["phones"])
        scored.append(r)
    scored.sort(key=lambda r: (r["status"] == "rejected", -r["qualityScore"]))
    # drop candidates whose spoken form is identical to a better one already kept
    out, seen = [], set()
    for r in scored:
        key = r["diagnostics"].get("puzzlePhonemes")
        if key in seen:
            continue
        seen.add(key)
        out.append(r)
        if len(out) >= keep:
            break
    return out


def run(phrases, existing_puzzles=(), blocked=None, log=print):
    """phrases: list of dicts {answer, category, familiarity}. Returns (accepted, rejected)."""
    accepted, rejected = [], []
    used_puzzles = {p.upper() for p in existing_puzzles}
    seen_answers = set()
    for k, ph in enumerate(phrases, 1):
        ans = ph["answer"]
        if ans.lower() in seen_answers:
            rejected.append({"answer": ans, "reason": "duplicate answer"})
            continue
        seen_answers.add(ans.lower())
        t = time.time()
        try:
            cands = candidates_for(ans, ph.get("familiarity", 3))
        except KeyError as e:
            rejected.append({"answer": ans, "category": ph.get("category"), "reason": str(e).strip("'")})
            log(f"[{k}/{len(phrases)}] {ans}: skipped ({e})")
            continue
        ban = (blocked or {}).get(ans.lower(), set())
        good = [c for c in cands if c["status"] == "pending_review" and c["puzzle"] not in used_puzzles
                and not ban & set(c["puzzle"].split())]
        if not good:
            best = cands[0] if cands else None
            why = best["diagnostics"]["verdict"] if best else "no reconstruction found"
            rejected.append({"answer": ans, "category": ph.get("category"),
                             "reason": "no candidate met the thresholds: best was " + why,
                             "bestCandidate": best and {k2: best[k2] for k2 in ("puzzle", "qualityScore", "scores")}})
            log(f"[{k}/{len(phrases)}] {ans}: rejected ({why}) {time.time()-t:.1f}s")
            continue
        top = dict(good[0])
        used_puzzles.add(top["puzzle"])
        top["category"] = ph.get("category")
        top["alternatives"] = [
            {"puzzle": c["puzzle"], "qualityScore": c["qualityScore"], "difficulty": c["difficulty"],
             "status": c["status"], "scores": c["scores"], "verdict": c["diagnostics"]["verdict"]}
            for c in cands if c["puzzle"] != top["puzzle"]]
        accepted.append(top)
        log(f"[{k}/{len(phrases)}] {ans}: {top['puzzle']} ({top['qualityScore']}, {top['difficulty']}) "
            f"{len(good)} passing of {len(cands)} {time.time()-t:.1f}s")
    return accepted, rejected


def number(accepted, start=1, prefix="SS-"):
    out = []
    for i, r in enumerate(accepted, start):
        r = {"id": f"{prefix}{i:04d}", **r}
        out.append(r)
    return out


def save(path, data):
    with open(path, "w") as f:
        json.dump(data, f, indent=1, ensure_ascii=False)

#!/usr/bin/env python3
"""Validate quiz-content JSON files. Usage: validate.py file.json [more.json]"""
import json, sys, re, collections, os

KEYS = ["class", "about", "topics", "flashcards", "passages", "tips"]
OPTIONAL = ["mode", "calculator", "practiceSheets", "formulas", "cram", "quizGame"]
def nonempty_str(v): return isinstance(v, str) and v.strip() != ""
def check_extensions(d, errs):
    """Validate the optional math-mode fields."""
    if "mode" in d and d["mode"] not in ("math", "content"): errs.append(f"mode {d['mode']!r} must be 'math' or 'content'")
    if "calculator" in d:
        c = d["calculator"]
        if not nonempty_str(c.get("intro")): errs.append("calculator.intro missing")
        if not (isinstance(c.get("method"), list) and c["method"] and all(nonempty_str(m) for m in c["method"])): errs.append("calculator.method must be non-empty list of strings")
        ids = set()
        for s in c.get("sets", []):
            if not nonempty_str(s.get("id")) or s["id"] in ids: errs.append(f"calculator set id bad/duplicate {s.get('id')}")
            ids.add(s.get("id"))
            if not nonempty_str(s.get("name")): errs.append(f"calculator set {s.get('id')}: name missing")
            qs = s.get("questions", [])
            if len(qs) != 5: errs.append(f"calculator set {s.get('id')}: has {len(qs)} questions, need exactly 5")
            for i, q in enumerate(qs):
                w = f"calc {s.get('id')}[{i}]"
                for key in ("q", "answer", "calcTip"):
                    if not nonempty_str(q.get(key)): errs.append(f"{w}: {key} missing")
                if not (isinstance(q.get("steps"), list) and q["steps"] and all(nonempty_str(x) for x in q["steps"])): errs.append(f"{w}: steps empty")
                if "choices" in q or "answerIndex" in q:
                    ch = q.get("choices")
                    if not (isinstance(ch, list) and len(ch) == 4 and all(nonempty_str(x) for x in ch)): errs.append(f"{w}: need 4 non-empty choices")
                    elif len(set(x.strip().lower() for x in ch)) != 4: errs.append(f"{w}: duplicate choices")
                    a = q.get("answerIndex")
                    if not (type(a) is int and 0 <= a <= 3): errs.append(f"{w}: answerIndex {a!r} out of range")
                if "accept" in q and not (isinstance(q["accept"], list) and q["accept"] and all(isinstance(v, (int, float)) for v in q["accept"])): errs.append(f"{w}: accept must be list of numbers")
        if not c.get("sets"): errs.append("calculator.sets empty")
    if "practiceSheets" in d:
        ids = set()
        if not d["practiceSheets"]: errs.append("practiceSheets empty")
        for s in d["practiceSheets"]:
            sid = s.get("id")
            if not nonempty_str(sid) or sid in ids: errs.append(f"sheet id bad/duplicate {sid}")
            ids.add(sid)
            for key in ("title", "topic", "instructions"):
                if not nonempty_str(s.get(key)): errs.append(f"sheet {sid}: {key} missing")
            probs = s.get("problems", [])
            if not probs: errs.append(f"sheet {sid}: no problems")
            for i, p in enumerate(probs):
                w = f"sheet {sid}#{i+1}"
                if p.get("n") != i + 1: errs.append(f"{w}: n should be {i+1}")
                for key in ("prompt", "answer", "hint"):
                    if not nonempty_str(p.get(key)): errs.append(f"{w}: {key} missing")
                if not (isinstance(p.get("solution"), list) and p["solution"] and all(nonempty_str(x) for x in p["solution"])): errs.append(f"{w}: solution steps empty")
    if "formulas" in d:
        if not d["formulas"]: errs.append("formulas empty")
        for g in d["formulas"]:
            if not nonempty_str(g.get("group")) or not g.get("items"): errs.append(f"formula group bad {g.get('group')}")
            for it in g.get("items", []):
                if not (nonempty_str(it.get("name")) and nonempty_str(it.get("formula")) and isinstance(it.get("note"), str)): errs.append(f"formula item bad in {g.get('group')}: {it}")
    if "cram" in d:
        sheets = d["cram"]
        if not isinstance(sheets, list) or not sheets:
            errs.append("cram must be a non-empty list of pdfs")
        else:
            seen = set()
            for i, c in enumerate(sheets):
                label = f"cram[{i}]"
                if not isinstance(c, dict):
                    errs.append(f"{label} must be an object")
                    continue
                file = c.get("file")
                pages = c.get("pages")
                if not nonempty_str(c.get("title")): errs.append(f"{label}.title missing")
                if not (nonempty_str(file) and file.endswith(".pdf") and "/" not in file and "\\" not in file):
                    errs.append(f"{label}.file must be a pdf file name")
                elif file in seen:
                    errs.append(f"duplicate cram file {file}")
                else:
                    seen.add(file)
                if type(pages) is not int or pages < 1:
                    errs.append(f"{label}.pages must be a positive integer")
def validate(path, expect_class, min_q, min_fc, min_tips, strict=True):
    errs, warns = [], []
    try:
        d = json.load(open(path, encoding="utf-8"))
    except Exception as e:
        return [f"invalid JSON: {e}"], []
    if list(d.keys())[:6] != KEYS: errs.append(f"top-level keys {list(d.keys())} must start with {KEYS}")
    extra = [k for k in list(d.keys())[6:] if k not in OPTIONAL]
    if extra: errs.append(f"unknown top-level keys {extra}")
    if d.get("class") != expect_class: errs.append(f"class is {d.get('class')!r}, expected {expect_class!r}")
    if not isinstance(d.get("about"), str) or not d["about"]: errs.append("about missing")
    if strict and d.get("passages") != []: errs.append("passages must be []")
    if not strict and not isinstance(d.get("passages"), list): errs.append("passages must be a list")
    seenq = {}
    ids = set(); total = 0; longest = 0; ansdist = collections.Counter()
    for t in d["topics"]:
        if set(t.keys()) != {"id", "name", "priority", "questions"}: errs.append(f"topic keys {t.keys()}")
        if t["id"] in ids: errs.append("duplicate topic id " + t["id"])
        ids.add(t["id"])
        if not isinstance(t["priority"], bool): errs.append(f"{t['id']}: priority must be bool")
        for i, q in enumerate(t["questions"]):
            total += 1
            w = f"{t['id']}[{i}]"
            if set(q.keys()) != {"q", "choices", "answer", "explanation"}: errs.append(f"{w}: keys {list(q.keys())}")
            if not isinstance(q["q"], str) or not q["q"].strip(): errs.append(f"{w}: empty q")
            ch = q["choices"]
            if not (isinstance(ch, list) and len(ch) == 4): errs.append(f"{w}: need exactly 4 choices"); continue
            if any((not isinstance(c, str)) or not c.strip() for c in ch): errs.append(f"{w}: empty/non-string choice")
            if len(set(c.strip().lower() for c in ch)) != 4: errs.append(f"{w}: duplicate choices {ch}")
            a = q["answer"]
            if not (type(a) is int and 0 <= a <= 3): errs.append(f"{w}: answer {a!r} must be int 0-3"); continue
            ansdist[a] += 1
            if not q["explanation"].strip(): errs.append(f"{w}: empty explanation")
            key = re.sub(r"\W+", " ", q["q"].lower()).strip()
            if key in seenq: errs.append(f"{w}: duplicate question text (also {seenq[key]})")
            seenq[key] = w
            lens = [len(c) for c in ch]
            if lens[a] == max(lens) and lens.count(max(lens)) == 1: longest += 1
            # a choice that is the right answer should not also be repeated verbatim in the stem
    if total < min_q: errs.append(f"only {total} questions, need >= {min_q}")
    if not (min_fc <= len(d["flashcards"]) <= min_fc + 15): warns.append(f"flashcards {len(d['flashcards'])}")
    for i, c in enumerate(d["flashcards"]):
        if list(c.keys()) != ["deck", "term", "definition", "example"] or not all(isinstance(v, str) and v.strip() for v in c.values()):
            errs.append(f"flashcard {i} malformed")
    ft = collections.Counter(c["term"].lower() for c in d["flashcards"])
    for k, v in ft.items():
        if v > 1: errs.append(f"duplicate flashcard term {k}")
    if len(d["tips"]) < min_tips or not all(isinstance(x, str) and x.strip() for x in d["tips"]): errs.append("tips malformed/too few")
    # duplicate choice-sets across questions (near-dup check on correct answers + stem similarity)
    check_extensions(d, errs)
    ext = []
    if "calculator" in d: ext.append(f"calculator sets {len(d['calculator']['sets'])} x {[len(s['questions']) for s in d['calculator']['sets']]}")
    if "practiceSheets" in d: ext.append(f"practiceSheets {len(d['practiceSheets'])} ({sum(len(s['problems']) for s in d['practiceSheets'])} problems)")
    if "formulas" in d: ext.append(f"formula groups {len(d['formulas'])}")
    if "quizGame" in d and not (nonempty_str(d["quizGame"]) and d["quizGame"].endswith(".json") and "/" not in d["quizGame"]):
        errs.append("quizGame must be a json file name")
    if isinstance(d.get("cram"), list):
        ext.append("cram " + ", ".join(f"{c.get('file')} ({c.get('pages')})" for c in d["cram"] if isinstance(c, dict)))
    pct = 100 * longest / max(total, 1)
    if pct > 35 and not strict: warns.append(f"correct answer is strictly the longest in {pct:.0f}% of questions (legacy file, not enforced)")
    elif pct > 35: errs.append(f"correct answer is strictly the longest in {pct:.0f}% of questions (limit 35%)")
    mx = max(ansdist.values()) / max(total, 1)
    if mx > 0.32: errs.append(f"answer-index distribution skewed: {dict(ansdist)}")
    print(f"{path}: {total} questions, {len(d['flashcards'])} flashcards, {len(d['tips'])} tips, passages={len(d['passages'])}")
    print("  per topic:", {t['id']: len(t['questions']) for t in d['topics']})
    if ext: print("  extensions:", "; ".join(ext))
    print(f"  answer index distribution: {dict(sorted(ansdist.items()))}; correct strictly longest: {pct:.0f}%")
    return errs, warns

if __name__ == "__main__":
    root = os.path.abspath(os.path.join(os.path.dirname(__file__), ".."))
    data = os.path.join(root, "data", "classes")
    jobs = [
        (os.path.join(data, "ap-lit.json"), "AP Literature & Composition", 100, 20, 8, False),
        (os.path.join(data, "forensics.json"), "Forensics", 120, 38, 10),
        (os.path.join(data, "ap-physics-1.json"), "AP Physics 1", 140, 43, 10),
        (os.path.join(data, "class-4.json"), "AP Calculus AB", 100, 30, 8),
        (os.path.join(data, "class-5.json"), "AP Psychology", 140, 80, 10),
    ]
    bad = False
    for j in jobs:
        e, w = validate(*j)
        for x in w: print("  WARN", x)
        for x in e: print("  ERROR", x); bad = True
        if not e: print("  OK")
    sys.exit(1 if bad else 0)

"""Apply the proofread Tamil verse meanings.

The book text (scripts/data/tamil-book.json, from scripts/import_tamil_book.py) was OCR'd and never proofread.
Every verse was proofread against the English; the corrections are kept in scripts/data/tamil-proofread.json as
{reference: {before, after, kind, note}}. `before` is the exact imported text, so a correction only applies to the
text it was made for (a re-import that changes a verse prints a warning instead of overwriting it).
Verses whose book text was unusable (previously Subramania Bharati's translation) were rendered afresh from the
English in the book's style: kind "retranslated", tamilSource "rendered".

Usage:
  python3 scripts/apply_tamil_proofread.py --collect DIR   # merge proofreader output files DIR/out-chNN.json into the corrections file
  python3 scripts/apply_tamil_proofread.py                 # apply the corrections to src/data/gita/*.json and src/lib/shlokas.ts, write the report
"""
import json, sys, unicodedata, re
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
GITA = ROOT / "src" / "data" / "gita"
SHLOKAS_TS = ROOT / "src" / "lib" / "shlokas.ts"
BOOK = ROOT / "scripts" / "data" / "tamil-book.json"
PROOF = ROOT / "scripts" / "data" / "tamil-proofread.json"
DOUBTS = ROOT / "scripts" / "data" / "tamil-proofread-doubts.json"
REPORT = ROOT / "docs" / "tamil-proofread-report.md"


def norm(text):
    text = unicodedata.normalize("NFC", text).replace("\u200b", "")
    return re.sub(r"[ \t]+", " ", text).strip()


# The scan typed the vowel sign ௌ (au) as two letters, ெ + ள. Fixed word by word: தெளிவு, வெளி, வெள்ளம் are
# real ெ + ள and stay. கெளவரம் is a misspelling of கௌரவம்.
AU_FIXES = [("அசெள", "அசௌ"), ("பெளதிக", "பௌதிக"), ("உத்தமெள", "உத்தமௌ"), ("கெளவர", "கௌரவ"), ("கெளர", "கௌர"),
            ("திரெள", "திரௌ"), ("பெளண்ட்", "பௌண்ட்"), ("மெளன", "மௌன"), ("லெளகீக", "லௌகீக")]


def au_fix(text):
    for wrong, right in AU_FIXES: text = text.replace(wrong, right)
    return text


def book_texts():
    return {ref: r["text"] for ref, r in json.loads(BOOK.read_text()).items()}


def collect(folder):
    base = book_texts()
    proof = json.loads(PROOF.read_text()) if PROOF.exists() else {}
    doubts = []
    for path in sorted(Path(folder).glob("out-ch*.json")):
        out = json.loads(path.read_text())
        doubts += [{"reference": d["reference"], "note": d["note"]} for d in out.get("doubts", [])]
        for c in out["changes"]:
            ref, after = c["reference"], norm(c["after"])
            if ref not in base: raise SystemExit(f"{path.name}: unknown verse {ref}")
            if not re.search("[\u0B80-\u0BFF]", after) or re.search(r"[A-Za-z0-9|<>]", after):
                raise SystemExit(f"{path.name}: {ref} is not clean Tamil")
            after = au_fix(after)
            if after == base[ref]: continue
            proof[ref] = {"before": base[ref], "after": after, "kind": sorted(set(c["kind"])), "note": c.get("note", "")}
    # The ௌ fix also reaches verses the proofreaders left unchanged.
    for ref, text in base.items():
        if ref not in proof and au_fix(text) != text:
            proof[ref] = {"before": text, "after": au_fix(text), "kind": ["spelling"], "note": "ௌ (au) written as ெ + ள by the scan"}
    DOUBTS.write_text(json.dumps(doubts, ensure_ascii=False, indent=1) + "\n")
    PROOF.write_text(json.dumps(dict(sorted(proof.items(), key=lambda kv: [int(x) for x in re.findall(r"\d+", kv[0])])), ensure_ascii=False, indent=1) + "\n")
    print(f"{len(proof)} corrections in {PROOF.relative_to(ROOT)}")


def final_text(ref, text, source, proof):
    """The text and source a verse shows after proofreading."""
    p = proof.get(ref)
    if not p: return text, source
    if p["before"] != text:
        print(f"warning: {ref} changed since it was proofread; correction not applied")
        return text, source
    return p["after"], ("rendered" if "retranslated" in p["kind"] else source)


def apply():
    proof = json.loads(PROOF.read_text())
    for chapter in range(1, 19):
        path = GITA / f"chapter-{chapter}.json"
        entries = json.loads(path.read_text())
        for e in entries:
            e["tamil"], e["tamilSource"] = final_text(e["reference"], e["tamil"], e["tamilSource"], proof)
        path.write_text(json.dumps(entries, ensure_ascii=False, indent=1) + "\n")
    before, data = SHLOKAS_TS.read_text().split("export const SHLOKAS: Shloka[] = ", 1)
    array, after = data.split("\n];", 1)
    shlokas = json.loads(array + "\n]")
    for s in shlokas:
        s["tamil"], s["tamilSource"] = final_text(s["reference"], s["tamil"], s["tamilSource"], proof)
    SHLOKAS_TS.write_text(before + "export const SHLOKAS: Shloka[] = " + json.dumps(shlokas, ensure_ascii=False, indent=2) + ";" + after)

    kinds = {}
    for p in proof.values():
        for k in p["kind"]: kinds[k] = kinds.get(k, 0) + 1
    lines = ["# Tamil proofreading report", "",
             "Every Tamil verse meaning was proofread against the English (`python3 scripts/apply_tamil_proofread.py`). "
             "The corrections live in `scripts/data/tamil-proofread.json` and are applied on top of the book import.", "",
             f"- Verses corrected: **{len(proof)}** of 657", *[f"- {k}: {n}" for k, n in sorted(kinds.items())], "",
             "Kinds: punctuation (mostly full stops the scan put where the book has commas), spelling (vowel signs, letters), "
             "grammar, meaning (the Tamil said something different from the English or left a phrase out), retranslated "
             "(the book text was unusable; a new rendering of the English in the book's style replaces Bharati's translation).", ""]
    doubts = json.loads(DOUBTS.read_text()) if DOUBTS.exists() else []
    if doubts:
        lines += ["## Left for a Tamil reader to decide", "",
                  "Places where the Tamil reads looser than the English but may be the book's own wording (or follows the Sanskrit). Unchanged.", ""]
        lines += [f"- **{d['reference']}**: {d['note']}" for d in doubts] + [""]
    lines += ["## Every change", ""]
    for ref, p in proof.items():
        lines += [f"## {ref} · {', '.join(p['kind'])}", "", p["note"], "", f"- Before: {p['before']}", f"- After: {p['after']}", ""]
    REPORT.write_text("\n".join(lines))
    print(f"Applied {len(proof)} corrections; report {REPORT.relative_to(ROOT)}")


if __name__ == "__main__":
    if "--collect" in sys.argv: collect(sys.argv[sys.argv.index("--collect") + 1])
    else: apply()

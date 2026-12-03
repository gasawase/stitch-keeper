"""Add readable text to a scanned knitting pattern PDF, and flag the parts
that may have been read wrongly.

A scanned PDF is only pictures of pages, so Stitch Keeper can't highlight
your size's numbers in it. This runs OCRmyPDF on it, which adds a hidden text
layer the app already knows how to read. Then it looks for places where the
OCR was unsure (numbers with low confidence, "{16)" instead of "(16)", "42%"
instead of "42½", size lists with the wrong number of sizes) and saves them
inside the PDF as an attachment named stitch-keeper-ocr.json, so the app can
mark them on the page. It also prints them here, so you can check them.

The attachment also keeps every word OCRmyPDF read, with its confidence
(0-100) and place, and the average confidence per page and for the whole
pattern. It's the same reading that became the text layer, so the flags
always match the text the app sees.

This tool is optional: the app can read scans itself. Use this on a PC for a
slightly cleaner read (pages are straightened, and cleaned if unpaper is
installed).

Usage:
    python tools/ocr_pattern.py INPUT.pdf [-o OUTPUT.pdf] [--force] [--open] [--redo-ocr]

    -o         where to save the result (default: the Patterns folder next to
               this tools folder, named "<name> (OCR).pdf", or "(OCR 2)" and so
               on if that's taken)
    --force    let -o replace a file that's already there
    --open     open the PDF when it's done
    --redo-ocr replace a text layer the PDF already has (done automatically
               when the existing text looks garbled)

The input PDF is never changed or overwritten, and neither is any other PDF
unless you say --force. Leave out INPUT to be asked
for it (or drop a PDF onto ocr-pattern.bat).

What you need installed (Windows):
    1. Python 3.10 or newer: https://www.python.org/downloads/
       (tick "Add python.exe to PATH" in the installer)
    2. OCRmyPDF (this also installs pikepdf), in a terminal:
           pip install ocrmypdf
    3. Tesseract, the OCR engine: the UB Mannheim installer from
           https://github.com/UB-Mannheim/tesseract/wiki
       English is included. Add C:\\Program Files\\Tesseract-OCR to PATH.
    4. Ghostscript: the official 64-bit installer from
           https://ghostscript.com/releases/gsdnld.html
       Add its bin folder (like C:\\Program Files\\gs\\gs10.04.0\\bin) to PATH.
       Keep it updated (10.03.1 or newer): it reads the PDFs you give it, and
       older versions have had security holes.
    Close and reopen the terminal after installing, so PATH is updated.
    (Tesseract and Ghostscript in their default install folders are found
    even if they're not on PATH.)

Tests (no Tesseract or Ghostscript needed):
    python -m unittest discover -s tools -p "test_*.py"
"""

import argparse
import glob
import json
import os
import re
import shutil
import subprocess
import sys
import tempfile
from datetime import datetime, timezone
from html.parser import HTMLParser
from pathlib import Path

ATTACHMENT_NAME = "stitch-keeper-ocr.json"
ROOT = Path(__file__).resolve().parent.parent

# A word is "unsure" below this Tesseract confidence (0-100) if it holds a
# number, a bracket, or a fraction: the things a wrong size number is made of.
LOW_CONFIDENCE = 75
# A page with fewer words than this was probably mostly unreadable.
MIN_PAGE_WORDS = 20
# Size lists need at least this many of one length to tell the size count.
MIN_LISTS_FOR_COUNT = 3

INSTALL_STEPS = {
    "python": "Python 3.10 or newer: install it from https://www.python.org/downloads/ "
              "(tick \"Add python.exe to PATH\").",
    "ocrmypdf": "OCRmyPDF: in a terminal, run   pip install ocrmypdf",
    "tesseract": "Tesseract: install the UB Mannheim build from "
                 "https://github.com/UB-Mannheim/tesseract/wiki (English is included), "
                 "then add C:\\Program Files\\Tesseract-OCR to PATH.",
    "ghostscript": "Ghostscript: install the 64-bit build from "
                   "https://ghostscript.com/releases/gsdnld.html, then add its bin folder "
                   "(like C:\\Program Files\\gs\\gs10.04.0\\bin) to PATH.",
}


# ---------------------------------------------------------------------------
# Size lists (a simpler copy of the patterns in sizes.js)
# ---------------------------------------------------------------------------

FRACTIONS = "½¼¾⅓⅔⅛⅜⅝⅞"
DASHES = "–—-"
NUM_TOKEN = rf"(?:\d+(?:[.,]\d+)?(?:\s?[{FRACTIONS}])?|[{FRACTIONS}]|[{DASHES}])"
NUM_TOKEN_NO_COMMA = rf"(?:\d+(?:\.\d+)?(?:\s?[{FRACTIONS}])?|[{FRACTIONS}]|[{DASHES}])"
LIST_START = rf"(?:^|[^\d.,{FRACTIONS}])"
QUOTE = '["”″]?'
NUM_RE = re.compile(NUM_TOKEN)
# 88 (88) 92 (96) 104, or 4 (4) 5 (5) 6 (6) 7
SIZE_RUN = re.compile(
    LIST_START
    + rf"({NUM_TOKEN}{QUOTE}(?:\s*\(\s*{NUM_TOKEN}\s*{QUOTE}\s*\)|\s+{NUM_TOKEN}(?![\d{FRACTIONS}]){QUOTE}){{2,}})"
)
# 64 (72, 80, 88)  or  58[64:74:84]
BRACKET_LIST = re.compile(
    rf"(?<![\d.,])\d+(?:\.\d+)?{QUOTE}\s*[\[(]\s*({NUM_TOKEN_NO_COMMA}(?:\s*[:,;/]\s*{NUM_TOKEN_NO_COMMA})+)\s*{QUOTE}[\])]"
)


def soften_misreads(text):
    """The same text, the same length, with the OCR slips that would hide a
    size list undone ("{16)" -> "(16)", "1l" -> "11"), for finding lists only."""
    t = re.sub(r"\{(?=\s*\d)", "(", text)
    t = re.sub(r"(?<=\d)(\s*)\}", lambda m: m.group(1) + ")", t)
    t = re.sub(r"(?<=\d)[lI](?=\d)", "1", t)
    t = re.sub(r"(?<=\d)O(?=\d)|(?<=\d)O\b|\bO(?=\d)", "0", t)
    return t


def find_size_lists(text):
    """Size-list-like runs in text: [(start, end, entries)]."""
    soft = soften_misreads(text)
    found = []
    for m in SIZE_RUN.finditer(soft):
        run = m.group(1)
        entries = len(NUM_RE.findall(run))
        if entries >= 3 and run.count("(") >= 2:
            found.append((m.start(1), m.end(1), entries))
    for m in BRACKET_LIST.finditer(soft):
        start, end = m.start(), m.end()
        if any(start < b and end > a for a, b, _ in found):
            continue
        found.append((start, end, len(re.split(r"[:,;/]", m.group(1))) + 1))
    return sorted(found)


def size_count(list_lengths):
    """The pattern's number of sizes: the most common size-list length, if it
    turns up at least MIN_LISTS_FOR_COUNT times. None if it can't be told."""
    tally = {}
    for n in list_lengths:
        if 2 <= n <= 15:
            tally[n] = tally.get(n, 0) + 1
    best, best_count = None, MIN_LISTS_FOR_COUNT - 1
    for n, c in sorted(tally.items()):
        if c > best_count or (c == best_count and best is not None and n > best):
            best, best_count = n, c
    return best


# ---------------------------------------------------------------------------
# Reading OCRmyPDF's hOCR files (the same reading that became the text layer)
# ---------------------------------------------------------------------------

# hOCR classes that hold one line of words.
HOCR_LINES = {"ocr_line", "ocr_caption", "ocr_header", "ocr_textfloat"}


class _HocrParser(HTMLParser):
    def __init__(self):
        super().__init__(convert_charrefs=True)
        self.width = self.height = 0
        self.words = []
        self.block = self.par = self.line = 0
        self.stack = []      # the class of each open element
        self.word = None     # the word being read

    @staticmethod
    def _title(attrs):
        title = dict(attrs).get("title") or ""
        box = re.search(r"bbox (-?\d+) (-?\d+) (-?\d+) (-?\d+)", title)
        conf = re.search(r"x_wconf (-?\d+(?:\.\d+)?)", title)
        return (tuple(int(v) for v in box.groups()) if box else None,
                float(conf.group(1)) if conf else -1.0)

    def handle_starttag(self, tag, attrs):
        cls = (dict(attrs).get("class") or "").split()
        cls = cls[0] if cls else ""
        self.stack.append(cls)
        box, conf = self._title(attrs)
        if cls == "ocr_page" and box:
            self.width, self.height = box[2] - box[0], box[3] - box[1]
        elif cls == "ocr_carea":
            self.block += 1
        elif cls == "ocr_par":
            self.par += 1
        elif cls in HOCR_LINES:
            self.line += 1
        elif cls == "ocrx_word" and box:
            self.word = {"text": "", "conf": conf, "line": (self.block, self.par, self.line),
                         "left": box[0], "top": box[1], "width": box[2] - box[0], "height": box[3] - box[1]}

    def handle_endtag(self, tag):
        cls = self.stack.pop() if self.stack else ""
        if cls == "ocrx_word" and self.word is not None:
            self.word["text"] = self.word["text"].strip()
            if self.word["text"]:
                self.words.append(self.word)
            self.word = None

    def handle_data(self, data):
        if self.word is not None:
            self.word["text"] += data


def parse_hocr(hocr_text):
    """hOCR for one page -> (page_width, page_height, words). Each word is a
    dict with text, conf (0-100, -1 if unknown), left, top, width, height
    (in the page image's pixels), and line = (block, paragraph, line)."""
    p = _HocrParser()
    p.feed(hocr_text)
    p.close()
    return p.width, p.height, p.words


# ---------------------------------------------------------------------------
# Flagging
# ---------------------------------------------------------------------------

# Words that follow a real percentage in a pattern ("100% wool", "50% of").
FIBER_WORD = re.compile(
    r"(wool|merino|cotton|alpaca|silk|nylon|polyamide|polyester|acrylic|mohair|linen|cashmere|"
    r"yak|bamboo|viscose|rayon|camel|angora|hemp|superwash|of|recycled|organic|extrafine|fine)\b",
    re.IGNORECASE)


URL = re.compile(r"https?://|www\.|\.(com|org|net|be|ly)/", re.IGNORECASE)


def word_reasons(word, next_word=""):
    """Why one OCR'd word may be wrong (a list of short reasons, maybe empty)."""
    text, reasons = word["text"], []
    if URL.search(text):
        return reasons  # web links are never knitting numbers
    has_digit = any(c.isdigit() for c in text)
    if 0 <= word["conf"] < LOW_CONFIDENCE and re.search(r"[\d()\[\]{}½¼¾]", text):
        reasons.append("low confidence")
    if re.search(r"\d\s*[{}]|[{}]\s*\d", text):
        reasons.append("'{' or '}' next to digits")
    if re.search(r"\d\s*\||\|\s*\d", text):
        reasons.append("'|' next to digits")
    # "42%" may be "42½"; "100% wool" is ordinary.
    if re.search(r"\d%", text) and not FIBER_WORD.match(next_word or ""):
        reasons.append("'%' after a number (may be ½)")
    if re.search(r"\dY2|^Y2$", text):
        reasons.append("'Y2' (may be ½)")
    if re.search(r"(?:^|[^\d/])(?:1/2|1/4|3/4)(?:$|[^\d/])", text):
        reasons.append("fraction typed as digits (may be ½, ¼, or ¾)")
    if re.search(r"\d[lI]\d", text):
        reasons.append("'l' or 'I' between digits (may be 1)")
    if has_digit and re.search(r"\dO|O\d", text):
        reasons.append("'O' among digits (may be 0)")
    return reasons


def _merge_area(words, reasons, page_w, page_h):
    left = min(w["left"] for w in words)
    top = min(w["top"] for w in words)
    right = max(w["left"] + w["width"] for w in words)
    bottom = max(w["top"] + w["height"] for w in words)
    confs = [w["conf"] for w in words if w["conf"] >= 0]
    clamp = lambda v: max(0.0, min(1.0, v))
    return {
        "x": round(clamp(left / page_w), 4),
        "y": round(clamp(top / page_h), 4),
        "w": round(clamp((right - left) / page_w), 4),
        "h": round(clamp((bottom - top) / page_h), 4),
        "text": " ".join(w["text"] for w in words),
        "conf": round(min(confs)) if confs else -1,
        "reason": "; ".join(dict.fromkeys(reasons)),
    }


def paragraphs(words):
    """Words grouped by paragraph (a size list may wrap onto the next line),
    each with its text and where each word starts and ends in it."""
    groups = {}
    for i, w in enumerate(words):
        groups.setdefault(w["line"][:2], []).append(i)
    out = []
    for idxs in groups.values():
        text, spans = "", []
        for i in idxs:
            if text:
                text += " "
            spans.append((i, len(text), len(text) + len(words[i]["text"])))
            text += words[i]["text"]
        out.append((text, spans))
    return out


def page_size_lists(words):
    """[(paragraph text, (start, end, entries), word indexes)] for one page."""
    found = []
    for text, spans in paragraphs(words):
        for start, end, n in find_size_lists(text):
            idxs = [i for i, a, b in spans if a < end and b > start]
            found.append((text, (start, end, n), idxs))
    return found


def unsure_areas(page_w, page_h, words, sizes=None):
    """The unsure areas on one page, merged per line. sizes = the pattern's
    number of sizes (from size_count), or None if unknown."""
    if not page_w or not page_h:
        return []
    if len(words) < MIN_PAGE_WORDS:
        return [{"x": 0, "y": 0, "w": 1, "h": 1, "text": " ".join(w["text"] for w in words),
                 "conf": -1, "reason": f"very little text read on this page ({len(words)} words)"}]

    flags = {}  # word index -> reasons
    in_text = words_in_text(words)
    for i, w in enumerate(words):
        if not in_text[i]:
            continue
        nxt = words[i + 1]["text"] if i + 1 < len(words) and words[i + 1]["line"] == w["line"] else ""
        r = word_reasons(w, nxt)
        if r:
            flags.setdefault(i, []).extend(r)
    if sizes:
        for _, (_, _, n), idxs in page_size_lists(words):
            if n != sizes:
                for i in idxs:
                    flags.setdefault(i, []).append(
                        f"size list has {n} entries, but the pattern has {sizes} sizes")

    by_line = {}
    for i in sorted(flags):
        by_line.setdefault(words[i]["line"], []).append(i)
    areas = []
    for line, idxs in by_line.items():
        span = list(range(idxs[0], idxs[-1] + 1))
        reasons = [r for i in idxs for r in flags[i]]
        areas.append(_merge_area([words[i] for i in span], reasons, page_w, page_h))
    areas.sort(key=lambda a: (a["y"], a["x"]))
    return areas


# Photos on a scanned page come back as a scatter of short, unsure "words". A word is in a
# picture if most words around it are very unsure; but a word close beside real text on its
# line stays, so an unsure number next to a photo isn't lost. Same rules as ocr.js.
PICTURE_CONF = 50        # a word below this counts as noise when deciding
PICTURE_KEEP_CONF = 85   # a word this sure is never taken for a picture
WORD_GAP = 0.75          # the most space between two words of a line, in word heights
TWO_ALNUM = re.compile(r"[A-Za-z0-9].*[A-Za-z0-9]")


def picture_words(words, page_w):
    """Indices of the words that are in photos (see above)."""
    n = len(words)
    if n < 3 or not page_w:
        return []
    heights = sorted(w["height"] for w in words)
    lh = heights[n // 2] or 1

    def gap_x(a, b):
        return max(a["left"], b["left"]) - min(a["left"] + a["width"], b["left"] + b["width"])

    def gap_y(a, b):
        return max(a["top"], b["top"]) - min(a["top"] + a["height"], b["top"] + b["height"])

    def same_line(a, b):
        return abs(a["top"] + a["height"] / 2 - (b["top"] + b["height"] / 2)) <= 0.6 * max(a["height"], b["height"])

    dx, dy = 0.04 * page_w, 1.5 * lh
    pic = []
    for w in words:
        if not w["conf"] < PICTURE_KEEP_CONF:
            pic.append(False)
            continue
        near = low = 0
        for v in words:
            if gap_x(w, v) <= dx and gap_y(w, v) <= dy:
                near += 1
                if 0 <= v["conf"] < PICTURE_CONF:
                    low += 1
        pic.append(near >= 3 and low * 2 >= near)
    # Bring back words beside real text on the same line, and words beside those. Only a word
    # with two letters or digits counts as text here: a photo can give a sure lone "A".
    text = [not pic[i] and bool(TWO_ALNUM.search(w["text"])) for i, w in enumerate(words)]
    changed, rounds = True, 0
    while changed and rounds < 50:
        changed, rounds = False, rounds + 1
        for i, w in enumerate(words):
            if not pic[i]:
                continue
            if any(text[k] and same_line(w, v) and gap_x(w, v) <= WORD_GAP * max(w["height"], v["height"])
                   for k, v in enumerate(words)):
                pic[i] = False
                text[i] = bool(TWO_ALNUM.search(w["text"]))
                changed = True
    return [i for i, p in enumerate(pic) if p]


ANCHOR_CONF = 60
LONG_WORD = re.compile(r"(?:[A-Za-z0-9][^A-Za-z0-9]*){6}")


def words_in_text(words):
    """Which words are part of the page's text, for flagging (same rules as ocr.js's
    ocrInText): a word of about the text's size that is fairly sure and has two letters or
    digits, or six or more of them, and the words linked to those along their line at word
    spacing. Leftovers of photos (a lone "33", a "7" twice the text's height) aren't."""
    n = len(words)
    if not n:
        return []
    heights = sorted(w["height"] for w in words)
    lh = heights[n // 2] or 1

    def ok_size(w):
        return 0.6 * lh <= w["height"] <= 2 * lh

    def same_line(a, b):
        return abs(a["top"] + a["height"] / 2 - (b["top"] + b["height"] / 2)) <= 0.6 * max(a["height"], b["height"])

    def gap_x(a, b):
        return max(a["left"], b["left"]) - min(a["left"] + a["width"], b["left"] + b["width"])

    in_text = [ok_size(w) and ((w["conf"] >= ANCHOR_CONF and bool(TWO_ALNUM.search(w["text"])))
                               or bool(LONG_WORD.search(w["text"]))) for w in words]
    changed, rounds = True, 0
    while changed and rounds < 200:
        changed, rounds = False, rounds + 1
        for i, w in enumerate(words):
            if in_text[i] or not ok_size(w):
                continue
            if any(in_text[k] and same_line(v, w) and gap_x(v, w) <= 1.5 * max(v["height"], w["height"])
                   for k, v in enumerate(words)):
                in_text[i] = True
                changed = True
    return in_text


def text_rows(entry):
    """A page entry's word rows without the words found in photos."""
    skip = set(entry.get("picture_words") or [])
    return [row for i, row in enumerate(entry.get("all_words", [])) if i not in skip]


def average_conf(words):
    """The mean confidence (0-100, one decimal) of words with a known one, or None."""
    confs = [w["conf"] for w in words if w["conf"] >= 0]
    return round(sum(confs) / len(confs), 1) if confs else None


def word_rows(page_w, page_h, words):
    """Every word with its confidence and place, compactly:
    [[text, conf, x, y, w, h]] (place as fractions of the page, from the top-left)."""
    clamp = lambda v: round(max(0.0, min(1.0, v)), 4)
    return [[w["text"], round(w["conf"]), clamp(w["left"] / page_w), clamp(w["top"] / page_h),
             clamp(w["width"] / page_w), clamp(w["height"] / page_h)] for w in words]


def analyze_pages(pages):
    """pages = [(page_w, page_h, words), or None for a page that kept its own
    text and wasn't OCR'd] -> (sizes, [page entry for the JSON],
    [(page number, size list text, entries)])."""
    # Words in photos are kept (with their confidences) but left out of everything else.
    pictures = [picture_words(page[2], page[0]) if page and page[0] else [] for page in pages]
    text_words = []
    for page, pic in zip(pages, pictures):
        skip = set(pic)
        text_words.append([w for i, w in enumerate(page[2]) if i not in skip] if page else [])
    lists = []
    lengths = []
    for n, page in enumerate(pages, 1):
        for text, (a, b, entries), _ in page_size_lists(text_words[n - 1]):
            lists.append((n, text[a:b], entries))
            lengths.append(entries)
    sizes = size_count(lengths)
    entries = []
    for n, page in enumerate(pages, 1):
        if not page or not page[0] or not page[1]:
            entries.append({"page": n, "source": "text", "words": 0, "avg_conf": None,
                            "unsure": [], "all_words": []})
            continue
        pw, ph, words = page
        entries.append({
            "page": n, "source": "ocr", "words": len(words), "avg_conf": average_conf(text_words[n - 1]),
            "unsure": unsure_areas(pw, ph, text_words[n - 1], sizes),
            "all_words": word_rows(pw, ph, words),
            "picture_words": pictures[n - 1],  # indices into all_words of the words found in photos
        })
    return sizes, entries, lists


def build_json(page_entries, engine, created=None):
    all_words = [{"conf": row[1]} for p in page_entries for row in text_rows(p)]
    return {
        "version": 1,
        "tool": "ocr_pattern.py",
        "engine": engine,
        "created": created or datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ"),
        "avg_conf": average_conf(all_words),
        "pages": page_entries,
    }


# ---------------------------------------------------------------------------
# An existing text layer that looks garbled (then OCR is redone)
# ---------------------------------------------------------------------------

def pages_without_text(texts):
    """The page numbers (from 1) whose text layer is missing or too thin to be the page's
    words: the pages a scan reader is needed for."""
    return [n for n, t in enumerate(texts, 1) if len(re.sub(r"\s", "", t)) < 20]


def text_looks_garbled(text):
    """True if a page's text layer looks like junk rather than words."""
    tokens = text.split()
    if len(tokens) < 10:
        return False
    good = sum(1 for t in tokens
               if re.fullmatch(r"[\"'(\[]?([A-Za-z]+(['’-][A-Za-z]+)*|[\d.,/½¼¾()–-]+)[\"')\].,:;!?]*", t)
               and (not t.isalpha() or re.search(r"[aeiouyAEIOUY]", t) or len(t) <= 3))
    return good / len(tokens) < 0.5


# ---------------------------------------------------------------------------
# Finding the programs
# ---------------------------------------------------------------------------

def _add_to_path(folder):
    os.environ["PATH"] = str(folder) + os.pathsep + os.environ.get("PATH", "")


def find_tesseract():
    exe = shutil.which("tesseract")
    if exe:
        return exe
    for folder in (r"C:\Program Files\Tesseract-OCR", r"C:\Program Files (x86)\Tesseract-OCR",
                   os.path.expandvars(r"%LOCALAPPDATA%\Programs\Tesseract-OCR")):
        if os.path.isfile(os.path.join(folder, "tesseract.exe")):
            _add_to_path(folder)  # so OCRmyPDF finds it too
            return os.path.join(folder, "tesseract.exe")
    return None


def find_ghostscript():
    for name in ("gswin64c", "gswin32c", "gs"):
        exe = shutil.which(name)
        if exe:
            return exe
    for pattern in (r"C:\Program Files\gs\gs*\bin\gswin64c.exe", r"C:\Program Files (x86)\gs\gs*\bin\gswin32c.exe"):
        hits = sorted(glob.glob(pattern))
        if hits:
            _add_to_path(os.path.dirname(hits[-1]))
            return hits[-1]
    return None


def check_requirements():
    """(tesseract, ghostscript) paths. Exits with install steps if anything's missing."""
    missing = []
    if sys.version_info < (3, 10):
        missing.append("python")
    try:
        import ocrmypdf  # noqa: F401
        import pikepdf  # noqa: F401
    except ImportError:
        missing.append("ocrmypdf")
    tesseract = find_tesseract()
    if not tesseract:
        missing.append("tesseract")
    elif "eng" not in _tesseract_languages(tesseract):
        missing.append("tesseract")
        print("Tesseract is installed, but without English. Reinstall it and keep English ticked.")
    gs = find_ghostscript()
    if not gs:
        missing.append("ghostscript")
    if missing:
        print("Some things this tool needs aren't installed yet:\n")
        for i, key in enumerate(missing, 1):
            print(f"  {i}. {INSTALL_STEPS[key]}")
        print("\nClose and reopen the terminal after installing, then run this again.")
        sys.exit(1)
    return tesseract, gs


def _tesseract_languages(tesseract):
    try:
        out = subprocess.run([tesseract, "--list-langs"], capture_output=True, text=True, timeout=60)
        return out.stdout + out.stderr
    except OSError:
        return ""


def engine_versions(tesseract):
    try:
        out = subprocess.run([tesseract, "--version"], capture_output=True, text=True, timeout=60)
        first = (out.stdout or out.stderr).splitlines()[0].strip()
        tess = first.replace(" v", " ")  # "tesseract v5.4.0" -> "tesseract 5.4.0"
    except (OSError, IndexError):
        tess = "tesseract"
    try:
        from importlib.metadata import version
        ocr = f"ocrmypdf {version('ocrmypdf')}"
    except Exception:
        ocr = "ocrmypdf"
    return f"{tess} / {ocr}"


# ---------------------------------------------------------------------------
# Running everything
# ---------------------------------------------------------------------------

def page_texts(gs, pdf, workdir):
    """The text layer of each page, by Ghostscript ('' for a page with none)."""
    out = Path(workdir) / "text"
    out.mkdir(exist_ok=True)
    # the full path, so a file named like an option ("-dNOSAFER.pdf") is still a file
    subprocess.run([gs, "-q", "-dNOPAUSE", "-dBATCH", "-dSAFER", "-sDEVICE=txtwrite",
                    f"-sOutputFile={out / 'p%04d.txt'}", str(Path(pdf).resolve())],
                   capture_output=True, check=False, cwd=workdir)
    return [p.read_text(encoding="utf-8", errors="replace") for p in sorted(out.glob("p*.txt"))]


def find_unpaper():
    """unpaper (optional), on PATH or where Chocolatey puts it (a terminal opened
    before installing it doesn't have it on PATH yet)."""
    exe = shutil.which("unpaper")
    if exe:
        return exe
    choco = os.path.join(os.environ.get("ChocolateyInstall", r"C:\ProgramData\chocolatey"), "bin")
    if os.path.isfile(os.path.join(choco, "unpaper.exe")):
        _add_to_path(choco)  # so OCRmyPDF finds it too
        return os.path.join(choco, "unpaper.exe")
    return None


def ocrmypdf_command(src, dst, redo, clean):
    """The command that runs OCRmyPDF on src, saving dst."""
    # -k keeps the working files; --pdf-renderer hocr makes the text layer from the
    # hOCR files, so the confidences read from them match the text the app sees.
    cmd = [sys.executable, "-m", "ocrmypdf", "-k", "--pdf-renderer", "hocr",
           "--rotate-pages", "--oversample", "300", "-l", "eng", "--output-type", "pdf"]
    # --clean tidies the page before reading it (not the saved image), but needs unpaper.
    if clean:
        cmd.append("--clean")
    # --redo-ocr can't be combined with --deskew (that would move the text under the old layer).
    cmd += ["--redo-ocr"] if redo else ["--deskew", "--skip-text"]
    # "--" and full paths: a file named "-x.pdf" or "@list.pdf" is never read as an option
    return cmd + ["--", str(Path(src).resolve()), str(Path(dst).resolve())]


def run_ocrmypdf(src, dst, redo, workdir):
    """Run OCRmyPDF, keeping its working files (the hOCR of each page) in workdir."""
    # unpaper has no Windows installer of its own, so --clean is used only when it's there
    clean = bool(find_unpaper())
    if not clean:
        print("(unpaper isn't installed, so pages aren't cleaned up before reading. That's fine.)")
    cmd = ocrmypdf_command(src, dst, redo, clean)
    # OCRmyPDF puts its working folder in the temp folder: point that at workdir.
    # UTF-8 everywhere, so its messages ("page is facing ⇩") don't fail in the console or
    # in the debug log that -k writes.
    # It runs in workdir, with PYTHONSAFEPATH, so an "ocrmypdf.py" in the current folder
    # (say, a Downloads folder) is never loaded in place of the real one.
    env = dict(os.environ, TMP=str(workdir), TEMP=str(workdir), TMPDIR=str(workdir),
               PYTHONIOENCODING="utf-8", PYTHONUTF8="1", PYTHONSAFEPATH="1")
    return subprocess.run(cmd, env=env, cwd=workdir).returncode


def output_path(src, output, force, out_dir):
    """Where to save the result: -o if given (refusing to replace a file unless
    force), else "<name> (OCR).pdf" in out_dir, numbered if that's taken.
    Exits with a message instead of overwriting."""
    src = Path(src)
    if output:
        dst = Path(output)
        if dst.exists() and not force:
            sys.exit(f"{dst} is already there. Choose another name with -o, or add --force to replace it.")
    else:
        dst = Path(out_dir) / f"{src.stem} (OCR).pdf"
        n = 2
        while dst.exists():
            dst = Path(out_dir) / f"{src.stem} (OCR {n}).pdf"
            n += 1
    if dst.resolve() == src.resolve():
        sys.exit("The output would overwrite the input. Choose another name with -o.")
    return dst


GS_SAFE_VERSION = (10, 3, 1)


def ghostscript_version_ok(version_text):
    """Whether a Ghostscript version ("10.04.0") is at least GS_SAFE_VERSION;
    True if it can't be told."""
    m = re.match(r"\s*(\d+)\.(\d+)(?:\.(\d+))?", version_text or "")
    if not m:
        return True
    return tuple(int(x or 0) for x in m.groups()) >= GS_SAFE_VERSION


def warn_old_ghostscript(gs):
    try:
        out = subprocess.run([gs, "--version"], capture_output=True, text=True, timeout=60).stdout
    except (OSError, subprocess.SubprocessError):
        return
    if not ghostscript_version_ok(out):
        print(f"Your Ghostscript is version {out.strip()}. Please update it to 10.03.1 or newer: "
              "older versions have security holes, and Ghostscript reads the PDFs you give it.\n")


def hocr_pages(workdir, page_count):
    """What OCRmyPDF read on each page: [(page_w, page_h, words), or None for a
    page it didn't OCR because it already had text]."""
    files = {}
    for f in Path(workdir).glob("ocrmypdf.io.*/*_ocr_hocr.hocr"):
        m = re.match(r"(\d+)_", f.name)
        if m:
            files[int(m.group(1))] = f
    return [parse_hocr(files[n].read_text(encoding="utf-8", errors="replace")) if n in files else None
            for n in range(1, page_count + 1)]


def count_pages(pdf_path):
    import pikepdf
    with pikepdf.open(pdf_path) as pdf:
        return len(pdf.pages)


def embed_json(pdf_path, data):
    import pikepdf
    with pikepdf.open(pdf_path, allow_overwriting_input=True) as pdf:
        # The app tells an OCR'd PDF by its Creator ("OCRmyPDF ... / Tesseract ...") or
        # Producer. Saving keeps the Creator; keep the Producer as OCRmyPDF left it too.
        producer = pdf.docinfo.get("/Producer")
        blob = json.dumps(data, ensure_ascii=False, separators=(",", ":")).encode("utf-8")
        pdf.attachments[ATTACHMENT_NAME] = pikepdf.AttachedFileSpec(
            pdf, blob, description="Stitch Keeper: what the OCR read, how sure it was, and where it was unsure",
            mime_type="application/json")
        with pdf.open_metadata(set_pikepdf_as_editor=False) as meta:
            if producer is not None:
                meta["pdf:Producer"] = str(producer)
        if producer is not None:
            pdf.docinfo["/Producer"] = producer
        pdf.save(pdf_path)


def print_report(pages, sizes, lists, entries):
    print()
    print("=" * 70)
    ocrd = [e for e in entries if e["source"] == "ocr"]
    print(f"Pages processed: {len(pages)} ({len(ocrd)} read with OCR, "
          f"{len(pages) - len(ocrd)} already had text and were kept as they were)")
    data_avg = average_conf([{"conf": r[1]} for e in ocrd for r in text_rows(e)])
    if data_avg is not None:
        by_page = ", ".join(f"{e['page']}: {e['avg_conf']}" for e in ocrd)
        print(f"Average confidence: {data_avg} out of 100 (by page: {by_page}; photos left out)")
    in_photos = sum(len(e.get("picture_words") or []) for e in ocrd)
    if in_photos:
        print(f"Words found in photos (kept, but not flagged or counted): {in_photos}")
    if sizes:
        print(f"Sizes in this pattern (from its size lists): {sizes}")
    elif len(ocrd) < len(pages):
        # the pages that kept their own text aren't looked at here; the app reads them itself
        print("Sizes weren't worked out here: only the pages read with OCR are looked at, and "
              "Stitch Keeper reads the others' text itself.")
    else:
        print("Couldn't tell how many sizes this pattern has (too few size lists found).")
    print()
    print("Lines that look like size lists:")
    if not lists:
        print("  (none found)")
    for page, text, n in lists:
        mark = "" if not sizes or n == sizes else "   <-- check: wrong number of sizes"
        print(f"  page {page}: {text}   [{n} entries]{mark}")
    print()
    total = sum(len(e["unsure"]) for e in entries)
    print(f"Places the OCR may have read wrongly: {total}")
    for e in entries:
        for a in e["unsure"]:
            text = a["text"] if len(a["text"]) <= 60 else a["text"][:57] + "..."
            print(f"  page {e['page']}: \"{text}\"  ({a['reason']})")
    print("=" * 70)
    print("Check these against the page before knitting from them.")


def ask_for_input():
    try:
        path = input("Drag the scanned pattern PDF here and press Enter: ").strip().strip('"')
    except EOFError:
        path = ""
    if not path:
        sys.exit("No PDF given.")
    return path


def main():
    if hasattr(sys.stdout, "reconfigure"):
        sys.stdout.reconfigure(errors="replace")
    ap = argparse.ArgumentParser(description="Add text to a scanned pattern PDF and flag unsure numbers.")
    ap.add_argument("input", nargs="?", help="the scanned pattern PDF")
    ap.add_argument("-o", "--output", help="where to save the result")
    ap.add_argument("--force", action="store_true", help="let -o replace a file that's already there")
    ap.add_argument("--open", action="store_true", help="open the PDF when done")
    ap.add_argument("--redo-ocr", action="store_true", help="replace an existing text layer")
    args = ap.parse_args()

    src = Path(args.input or ask_for_input())
    if not src.is_file():
        sys.exit(f"Can't find {src}")
    out_dir = ROOT / "Patterns"
    if not args.output:
        out_dir.mkdir(exist_ok=True)
    dst = output_path(src, args.output, args.force, out_dir)

    tesseract, gs = check_requirements()
    warn_old_ghostscript(gs)
    engine = engine_versions(tesseract)

    with tempfile.TemporaryDirectory(prefix="stitch-keeper-ocr-", ignore_cleanup_errors=True) as work:
        redo = args.redo_ocr
        if not redo:
            texts = page_texts(gs, src, work)
            bad = [n for n, t in enumerate(texts, 1) if text_looks_garbled(t)]
            if bad:
                print(f"The PDF already has text, but it looks garbled (page {', '.join(map(str, bad))}). "
                      "Redoing the OCR.")
                redo = True
            elif texts and not pages_without_text(texts):
                # Not a scan: nothing to read, so no new PDF (and no report saying no sizes were found).
                print(f"{src.name} already has its own text on every page, so it isn't a scan and doesn't need "
                      "this tool.\nAttach it in Stitch Keeper as it is: its sizes and numbers are read straight "
                      "from it.\n(To read it with OCR anyway, run this again with --redo-ocr.)")
                return
        print(f"Reading {src.name} with OCR (this can take a minute per page) ...")
        code = run_ocrmypdf(src, dst, redo, work)
        if code != 0:
            sys.exit(f"OCRmyPDF stopped with error code {code} (see the messages above).")

        print("Looking for places the OCR was unsure about ...")
        pages = hocr_pages(work, count_pages(dst))

    sizes, entries, lists = analyze_pages(pages)
    embed_json(dst, build_json(entries, engine))
    print_report(pages, sizes, lists, entries)
    print(f"\nSaved: {dst.resolve()}")
    print("Attach this new PDF to your project in Stitch Keeper.")

    if args.open:
        if sys.platform == "win32":
            os.startfile(dst)
        elif sys.platform == "darwin":
            subprocess.run(["open", str(dst)])
        else:
            subprocess.run(["xdg-open", str(dst)])


if __name__ == "__main__":
    main()

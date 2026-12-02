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
    python tools/ocr_pattern.py INPUT.pdf [-o OUTPUT.pdf] [--open] [--redo-ocr]

    -o         where to save the result (default: the Patterns folder next to
               this tools folder, named "<name> (OCR).pdf")
    --open     open the PDF when it's done
    --redo-ocr replace a text layer the PDF already has (done automatically
               when the existing text looks garbled)

The input PDF is never changed or overwritten. Leave out INPUT to be asked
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
    for i, w in enumerate(words):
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
    lists = []
    lengths = []
    for n, page in enumerate(pages, 1):
        for text, (a, b, entries), _ in page_size_lists(page[2] if page else []):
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
            "page": n, "source": "ocr", "words": len(words), "avg_conf": average_conf(words),
            "unsure": unsure_areas(pw, ph, words, sizes),
            "all_words": word_rows(pw, ph, words),
        })
    return sizes, entries, lists


def build_json(page_entries, engine, created=None):
    all_words = [{"conf": row[1]} for p in page_entries for row in p.get("all_words", [])]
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
    subprocess.run([gs, "-q", "-dNOPAUSE", "-dBATCH", "-dSAFER", "-sDEVICE=txtwrite",
                    f"-sOutputFile={out / 'p%04d.txt'}", str(pdf)],
                   capture_output=True, check=False)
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


def run_ocrmypdf(src, dst, redo, workdir):
    """Run OCRmyPDF, keeping its working files (the hOCR of each page) in workdir."""
    # -k keeps the working files; --pdf-renderer hocr makes the text layer from the
    # hOCR files, so the confidences read from them match the text the app sees.
    cmd = [sys.executable, "-m", "ocrmypdf", "-k", "--pdf-renderer", "hocr",
           "--rotate-pages", "--oversample", "300", "-l", "eng", "--output-type", "pdf"]
    # --clean tidies the page before reading it (not the saved image), but needs unpaper,
    # which has no Windows installer of its own, so it's used only when unpaper is there.
    if find_unpaper():
        cmd.append("--clean")
    else:
        print("(unpaper isn't installed, so pages aren't cleaned up before reading. That's fine.)")
    # --redo-ocr can't be combined with --deskew (that would move the text under the old layer).
    cmd += ["--redo-ocr"] if redo else ["--deskew", "--skip-text"]
    cmd += [str(src), str(dst)]
    # OCRmyPDF puts its working folder in the temp folder: point that at workdir.
    # UTF-8 everywhere, so its messages ("page is facing ⇩") don't fail in the console or
    # in the debug log that -k writes.
    env = dict(os.environ, TMP=str(workdir), TEMP=str(workdir), TMPDIR=str(workdir),
               PYTHONIOENCODING="utf-8", PYTHONUTF8="1")
    return subprocess.run(cmd, env=env).returncode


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
    data_avg = average_conf([{"conf": r[1]} for e in ocrd for r in e["all_words"]])
    if data_avg is not None:
        by_page = ", ".join(f"{e['page']}: {e['avg_conf']}" for e in ocrd)
        print(f"Average confidence: {data_avg} out of 100 (by page: {by_page})")
    if sizes:
        print(f"Sizes in this pattern (from its size lists): {sizes}")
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
    ap.add_argument("--open", action="store_true", help="open the PDF when done")
    ap.add_argument("--redo-ocr", action="store_true", help="replace an existing text layer")
    args = ap.parse_args()

    src = Path(args.input or ask_for_input())
    if not src.is_file():
        sys.exit(f"Can't find {src}")
    if args.output:
        dst = Path(args.output)
    else:
        out_dir = ROOT / "Patterns"
        out_dir.mkdir(exist_ok=True)
        dst = out_dir / f"{src.stem} (OCR).pdf"
    if dst.resolve() == src.resolve():
        sys.exit("The output would overwrite the input. Choose another name with -o.")

    tesseract, gs = check_requirements()
    engine = engine_versions(tesseract)

    with tempfile.TemporaryDirectory(prefix="stitch-keeper-ocr-", ignore_cleanup_errors=True) as work:
        redo = args.redo_ocr
        if not redo:
            bad = [n for n, t in enumerate(page_texts(gs, src, work), 1) if text_looks_garbled(t)]
            if bad:
                print(f"The PDF already has text, but it looks garbled (page {', '.join(map(str, bad))}). "
                      "Redoing the OCR.")
                redo = True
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

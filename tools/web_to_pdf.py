"""Save a knitting pattern web page (a blog post) as a clean PDF.

It downloads the page, keeps only the main article (title, text, photos, and
charts), drops menus, ads, pop-ups, share buttons, and comments, and prints
the result to PDF with Microsoft Edge or Google Chrome in the background.

Uses only the Python standard library, plus Edge or Chrome (Edge comes with
Windows).

Usage:
    python tools/web_to_pdf.py URL [-o OUTPUT.pdf] [--full] [--open]

    --full   print the whole page as the site shows it, instead of the
             cleaned-up article (use this if the clean version misses something)
    --open   open the PDF when it's done

By default the PDF goes in the Patterns folder next to this tools folder,
named after the page title.
"""

import argparse
import html
import os
import re
import shutil
import subprocess
import sys
import tempfile
import urllib.parse
import urllib.request
from html.parser import HTMLParser
from pathlib import Path

USER_AGENT = (
    "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 "
    "(KHTML, like Gecko) Chrome/130.0 Safari/537.36"
)

VOID_TAGS = {
    "area", "base", "br", "col", "embed", "hr", "img", "input", "link",
    "meta", "param", "source", "track", "wbr",
}

# Removed along with everything inside them.
DROP_TAGS = {
    "script", "style", "noscript", "iframe", "form", "button", "input",
    "select", "textarea", "label", "svg", "nav", "footer", "aside", "ins",
    "template", "object", "embed", "canvas", "dialog", "share", "link", "meta",
}

# class/id words that mark page furniture rather than pattern content.
JUNK_RE = re.compile(
    r"(^|[-_\s])(share|sharing|social|comment|comments|newsletter|subscribe|"
    r"related|popup|pop-up|modal|cookie|banner|breadcrumbs?|sidebar|"
    r"advert|ads|adsbygoogle|sponsor|promo|cart|drawer|search|menu|"
    r"pagination|author-bio|jp-relatedposts|sharedaddy)([-_\s]|$)",
    re.I,
)
# ("widget" isn't in the list: Blogger wraps the main post in a "widget Blog" box.)

# class/id names that mean "this is the post itself": never thrown out.
CONTENT_RE = re.compile(
    r"post-body|entry-content|post-content|article-body|articleBody|article__content",
    re.I,
)

# Images from these hosts are ads or trackers.
AD_HOSTS = ("shareasale", "doubleclick", "amazon-adsystem", "googlesyndication",
            "facebook.com/tr", "pinterest.com/v3", "pixel", "affiliate",
            "impactradius", "pxf.io", "eqcm.net", "display-ad", "awin1.com",
            "linksynergy", "avantlink", "adsrv", "/ads/")

# Attributes kept on the cleaned elements; everything else is dropped.
KEEP_ATTRS = {"href", "src", "alt", "colspan", "rowspan", "title"}

BLOCK_TEXT_TAGS = {"p", "li", "td", "th", "pre", "blockquote", "h2", "h3", "h4", "h5", "h6"}


# --- a tiny DOM -------------------------------------------------------------

class Node:
    def __init__(self, tag, attrs=None, parent=None):
        self.tag = tag
        self.attrs = dict(attrs or {})
        self.parent = parent
        self.children = []  # Node or str

    def text(self):
        out = []
        for c in self.children:
            out.append(c if isinstance(c, str) else c.text())
        return "".join(out)

    def iter(self):
        yield self
        for c in self.children:
            if isinstance(c, Node):
                yield from c.iter()


class TreeBuilder(HTMLParser):
    def __init__(self):
        super().__init__(convert_charrefs=True)
        self.root = Node("#root")
        self.cur = self.root

    def handle_starttag(self, tag, attrs):
        node = Node(tag, [(k, v or "") for k, v in attrs], self.cur)
        self.cur.children.append(node)
        if tag not in VOID_TAGS:
            self.cur = node

    def handle_startendtag(self, tag, attrs):
        self.cur.children.append(Node(tag, [(k, v or "") for k, v in attrs], self.cur))

    def handle_endtag(self, tag):
        n = self.cur
        while n is not self.root and n.tag != tag:
            n = n.parent
        if n is not self.root:  # ignore stray end tags
            self.cur = n.parent

    def handle_data(self, data):
        self.cur.children.append(data)


def parse(markup):
    b = TreeBuilder()
    b.feed(markup)
    b.close()
    return b.root


# --- fetching ---------------------------------------------------------------

def fetch(url):
    req = urllib.request.Request(url, headers={"User-Agent": USER_AGENT})
    with urllib.request.urlopen(req, timeout=30) as resp:
        raw = resp.read()
        charset = resp.headers.get_content_charset()
        final_url = resp.geturl()
    if not charset:
        m = re.search(rb'<meta[^>]+charset=["\']?([\w-]+)', raw[:4096], re.I)
        charset = m.group(1).decode() if m else "utf-8"
    return raw.decode(charset, errors="replace"), final_url


# --- picking the article ----------------------------------------------------

def is_junk(node):
    if node.tag in DROP_TAGS:
        return True
    ident = node.attrs.get("class", "") + " " + node.attrs.get("id", "")
    if CONTENT_RE.search(ident + " " + node.attrs.get("itemprop", "")):
        return False
    if JUNK_RE.search(ident):
        return True
    if node.attrs.get("aria-hidden") == "true" or "hidden" in node.attrs:
        return True
    style = node.attrs.get("style", "").replace(" ", "").lower()
    return "display:none" in style


def content_score(node, _cache={}):
    """Roughly: how much real text is in this element (paragraphs, list
    items, table cells, and loose lines separated by <br>), not counting
    menus, footers, and other junk."""
    key = id(node)
    if key not in _cache:
        score = 0
        for c in node.children:
            if isinstance(c, str):
                # older blogs write lines straight into a <div> with <br>s
                score += len(c.strip())
            elif not is_junk(c):
                if c.tag in BLOCK_TEXT_TAGS:
                    score += min(len(c.text().strip()), 400)
                else:
                    score += content_score(c)
        _cache[key] = (node, score)  # keep node alive so id() stays unique
    return _cache[key][1]


def find_article(root):
    for n in root.iter():
        if n.tag == "body":
            body = n
            break
    else:
        body = root

    # Start from the whole page and step down into whichever child holds
    # nearly all of the text, so wrappers that also hold the header,
    # announcement bars, and footers get left behind.
    best = body
    while True:
        total = content_score(best)
        kids = [c for c in best.children if isinstance(c, Node) and not is_junk(c)]
        top = max(kids, key=content_score, default=None)
        if top is None or total == 0 or content_score(top) < total * 0.85:
            break
        if top.tag in BLOCK_TEXT_TAGS:
            break
        best = top

    # Keep the surrounding <article> if there is one: it usually holds the
    # title and main photo next to the text.
    n = best
    while n is not None and n is not body:
        if n.tag == "article":
            return n
        n = n.parent

    # No <article>: step back up a few levels while that adds almost no
    # text, to pick up the post's title and photos sitting next to its body.
    for _ in range(3):
        p = best.parent
        if p is None or p is body or content_score(p) > content_score(best) * 1.1:
            break
        best = p
    return best


def page_title(root):
    for n in root.iter():
        if n.tag == "meta" and n.attrs.get("property") == "og:title":
            return n.attrs.get("content", "").strip()
    for n in root.iter():
        if n.tag == "h1" and n.text().strip():
            return n.text().strip()
    for n in root.iter():
        if n.tag == "title":
            return n.text().strip()
    return "pattern"


# --- cleaning and serialising -------------------------------------------------

def best_image_src(attrs, base):
    """The real image URL, handling lazy loading and srcset."""
    srcset = attrs.get("data-srcset") or attrs.get("srcset") or ""
    src = (attrs.get("data-src") or attrs.get("data-lazy-src")
           or attrs.get("data-original") or attrs.get("src") or "")
    if srcset:
        best_w, best_url = 0, None
        for part in srcset.split(","):
            bits = part.strip().split()
            if not bits:
                continue
            w = 0
            if len(bits) > 1 and bits[1].endswith("w"):
                try:
                    w = int(bits[1][:-1])
                except ValueError:
                    pass
            # biggest image up to 1600px wide is plenty for print
            if w <= 1600 and w >= best_w:
                best_w, best_url = w, bits[0]
        if best_url:
            src = best_url
    if not src or src.startswith("data:"):
        return None
    return urllib.parse.urljoin(base, src)


def serialise(node, base, out):
    if isinstance(node, str):
        out.append(html.escape(node, quote=False))
        return
    if is_junk(node):
        return
    tag = node.tag
    if tag == "img":
        src = best_image_src(node.attrs, base)
        if not src or any(h in src for h in AD_HOSTS):
            return
        alt = html.escape(node.attrs.get("alt", ""))
        out.append(f'<img src="{html.escape(src)}" alt="{alt}">')
        return
    if tag in ("picture", "source"):
        # keep only the <img> inside a <picture>
        for c in node.children:
            if isinstance(c, Node) and c.tag == "img":
                serialise(c, base, out)
        return

    attrs = []
    for k, v in node.attrs.items():
        if k not in KEEP_ATTRS:
            continue
        if k in ("href", "src"):
            v = urllib.parse.urljoin(base, v)
        attrs.append(f' {k}="{html.escape(v)}"')
    out.append(f"<{tag}{''.join(attrs)}>")
    if tag in VOID_TAGS:
        return
    for c in node.children:
        serialise(c, base, out)
    out.append(f"</{tag}>")


PRINT_CSS = """
@page { size: auto; margin: 16mm 15mm; }
body { font: 11pt/1.45 Georgia, "Times New Roman", serif; color: #111;
       max-width: 46em; margin: 0 auto; }
h1, h2, h3, h4 { font-family: "Segoe UI", Arial, sans-serif; line-height: 1.2;
                 break-after: avoid; }
h1 { font-size: 20pt; margin: 0 0 .3em; }
.source { font: 9pt "Segoe UI", Arial, sans-serif; color: #555; margin-bottom: 1.2em;
          word-break: break-all; }
img { max-width: 100%; height: auto; max-height: 16cm; display: block;
      margin: .6em auto; break-inside: avoid; }
table { border-collapse: collapse; margin: .6em 0; }
td, th { border: 1px solid #bbb; padding: 2px 6px; vertical-align: top; }
li, p { orphans: 3; widows: 3; }
a { color: inherit; text-decoration: none; }
details > summary { list-style: none; font-weight: bold; }
"""


def build_clean_html(markup, url):
    root = parse(markup)
    title = page_title(root)
    article = find_article(root)
    out = []
    for c in article.children:
        serialise(c, url, out)
    body = "".join(out)
    # collapse runs of empty paragraphs / line breaks left behind by removed bits
    body = re.sub(r"(<p>\s*(&nbsp;| )?\s*</p>\s*){2,}", "<p></p>", body)
    body = re.sub(r"(<br>\s*){3,}", "<br><br>", body)
    source = f"<div class='source'>Saved from {html.escape(url)}</div>"
    if "</h1>" not in body:
        # Blogs often title the post with an <h2> or <h3>: if the first
        # heading is the page title, make it the <h1> instead of adding another.
        m = re.search(r"<(h[2-4])>(.*?)</\1>", body, re.S)
        plain = lambda s: re.sub(r"\W+", " ", html.unescape(re.sub(r"<[^>]+>", "", s))).strip().lower()
        if m and plain(m.group(2)) and plain(m.group(2)) in plain(title):
            body = body[:m.start()] + f"<h1>{m.group(2)}</h1>" + body[m.end():]
    if "</h1>" in body:
        # put the source line under the article's own title
        body = body.replace("</h1>", "</h1>" + source, 1)
    else:
        body = f"<h1>{html.escape(title)}</h1>{source}{body}"
    doc = (
        "<!doctype html><html><head><meta charset='utf-8'>"
        f"<title>{html.escape(title)}</title><style>{PRINT_CSS}</style></head>"
        f"<body>{body}</body></html>"
    )
    return doc, title


# --- printing -----------------------------------------------------------------

def find_browser():
    env = os.environ.get("WEB_TO_PDF_BROWSER")
    if env and Path(env).exists():
        return env
    candidates = []
    for var in ("PROGRAMFILES", "PROGRAMFILES(X86)", "LOCALAPPDATA"):
        base = os.environ.get(var)
        if base:
            candidates += [
                Path(base, "Google/Chrome/Application/chrome.exe"),
                Path(base, "Microsoft/Edge/Application/msedge.exe"),
            ]
    candidates += [
        Path("/Applications/Google Chrome.app/Contents/MacOS/Google Chrome"),
        Path("/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge"),
    ]
    for c in candidates:
        if c.exists():
            return str(c)
    for name in ("google-chrome", "chromium", "chromium-browser", "microsoft-edge", "msedge", "chrome"):
        p = shutil.which(name)
        if p:
            return p
    return None


def print_to_pdf(browser, target, pdf_path):
    pdf_path = Path(pdf_path).resolve()
    with tempfile.TemporaryDirectory() as profile:
        cmd = [
            browser,
            "--headless=new",
            "--disable-gpu",
            "--no-first-run",
            "--no-default-browser-check",
            "--disable-extensions",
            f"--user-data-dir={profile}",
            "--no-pdf-header-footer",
            "--run-all-compositor-stages-before-draw",
            "--virtual-time-budget=15000",  # give images time to load
            f"--print-to-pdf={pdf_path}",
            target,
        ]
        subprocess.run(cmd, check=False, stdout=subprocess.DEVNULL,
                       stderr=subprocess.DEVNULL, timeout=120)
    if not pdf_path.exists() or pdf_path.stat().st_size == 0:
        raise RuntimeError("The browser didn't produce a PDF.")


def safe_filename(title):
    name = re.sub(r'[<>:"/\\|?*\x00-\x1f]', "", title).strip(" .")
    name = re.sub(r"\s+", " ", name)
    return (name[:100] or "pattern") + ".pdf"


def ask_yes_no(question):
    while True:
        answer = input(f"{question} (y/n): ").strip().lower()
        if answer in ("y", "yes"):
            return True
        if answer in ("n", "no", ""):
            return False
        print("Please type y or n.")


def main():
    ap = argparse.ArgumentParser(description="Save a pattern web page as a clean PDF.")
    ap.add_argument("url", nargs="?",
                    help="the web page address (leave out to be asked for "
                         "addresses one after another)")
    ap.add_argument("-o", "--output", help="where to save the PDF")
    ap.add_argument("--full", action="store_true",
                    help="print the whole page as-is instead of just the article")
    ap.add_argument("--open", action="store_true", help="open the PDF when done")
    args = ap.parse_args()

    browser = find_browser()
    if not browser:
        sys.exit("Couldn't find Microsoft Edge or Google Chrome. "
                 "Set WEB_TO_PDF_BROWSER to the browser's .exe path.")

    # An address on the command line is converted once, so scripts don't
    # wait for an answer. Without one, keep offering to convert another page.
    if args.url:
        convert(args.url, browser, args.output, args.full, args.open)
        return

    while True:
        url = input("Pattern web address: ").strip()
        if url:
            try:
                convert(url, browser, args.output, args.full, args.open)
            except Exception as e:  # keep going so one bad page doesn't end the session
                print(f"Couldn't make a PDF of that page: {e}")
        else:
            print("No address given.")
        print()
        if not ask_yes_no("Convert another website to a PDF?"):
            break


# Even a short pattern has more text than this. If the cleaned-up page has
# less, the article was probably missed, so the whole page is saved instead.
MIN_CLEAN_TEXT = 300


def clean_text_length(doc):
    """Characters of readable text in the cleaned page, not counting the
    title and the "Saved from" line."""
    body = doc.split("<body>", 1)[-1]
    body = re.sub(r"<h1>.*?</h1>|<div class='source'>.*?</div>", "", body, flags=re.S)
    text = html.unescape(re.sub(r"<[^>]+>", " ", body))
    return len(re.sub(r"\s+", " ", text).strip())


def convert(url, browser, output, full, open_when_done):
    if not re.match(r"https?://", url):
        url = "https://" + url

    print(f"Downloading {url} ...")
    markup, final_url = fetch(url)

    tmp_html = None
    if not full:
        doc, title = build_clean_html(markup, final_url)
        if clean_text_length(doc) < MIN_CLEAN_TEXT:
            print("Warning: the cleaned-up version came out nearly empty, so this "
                  "site's layout probably confused the tool.\n"
                  "Saving the whole page as the site shows it instead.")
            full = True
    if full:
        title = page_title(parse(markup))
        target = final_url
    else:
        fd, tmp_html = tempfile.mkstemp(suffix=".html")
        with os.fdopen(fd, "w", encoding="utf-8") as f:
            f.write(doc)
        target = Path(tmp_html).as_uri()

    if output:
        out = Path(output)
    else:
        out_dir = Path(__file__).resolve().parent.parent / "Patterns"
        out_dir.mkdir(exist_ok=True)
        out = out_dir / safe_filename(title)

    print("Making the PDF ...")
    try:
        print_to_pdf(browser, target, out)
    finally:
        if tmp_html:
            os.remove(tmp_html)

    print(f"Saved: {out.resolve()}")
    if open_when_done:
        if sys.platform == "win32":
            os.startfile(out)
        elif sys.platform == "darwin":
            subprocess.run(["open", str(out)])
        else:
            subprocess.run(["xdg-open", str(out)])


if __name__ == "__main__":
    main()

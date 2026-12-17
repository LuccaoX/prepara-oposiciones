"""Download consolidated legislation from the BOE open-data API into content/fuentes/.

Each law becomes ``content/fuentes/<KEY>.txt``: its current consolidated text (the
latest version of every block), one block per paragraph group. Units cite the law
with ``norma: <KEY>`` and the build checks every ``cita`` against this file.

Usage:
    python tools/fetch_boe.py KEY BOE-ID [--expect "text in the title"]
    python tools/fetch_boe.py --batch tools/fuentes.txt

The batch file has one ``KEY BOE-ID expected-title-fragment`` per line. Identifiers
that are not consolidated legislation (e.g. EU acts such as ``DOUE-L-2016-80807``)
are read from the document page ``buscar/doc.php`` instead; their text is the
published original, without later corrections.
"""

from __future__ import annotations

import argparse
import html
import re
import sys
import time
import urllib.request
import xml.etree.ElementTree as ET
from datetime import date
from pathlib import Path

API = "https://www.boe.es/datosabiertos/api/legislacion-consolidada/id/{id}{suffix}"
OUT = Path(__file__).resolve().parent.parent / "content" / "fuentes"
DOC = "https://www.boe.es/buscar/doc.php?id={id}"
HEADERS = {"Accept": "application/xml", "User-Agent": "prepara-oposiciones-build/1.0"}


def get(boe_id: str, suffix: str) -> ET.Element:
    """Fetch one API resource and return its parsed XML root.

    Args:
        boe_id: BOE identifier, e.g. ``BOE-A-1978-31229``.
        suffix: ``/metadatos`` or ``/texto``.

    Returns:
        The XML root element.

    Raises:
        RuntimeError: If the API answers with an error status.
    """
    request = urllib.request.Request(API.format(id=boe_id, suffix=suffix), headers=HEADERS)
    with urllib.request.urlopen(request, timeout=60) as response:
        root = ET.fromstring(response.read())
    code = root.findtext("status/code")
    if code != "200":
        raise RuntimeError(f"{boe_id}{suffix}: API status {code} {root.findtext('status/text')}")
    return root


def flatten(element: ET.Element) -> list[str]:
    """Return the paragraphs of a version element, tables as ``cell | cell`` rows."""
    lines: list[str] = []
    for child in element:
        if child.tag == "p":
            text = " ".join("".join(child.itertext()).split())
            if text:
                lines.append(text)
        elif child.tag == "tr":
            cells = [" ".join("".join(c.itertext()).split()) for c in child]
            row = " | ".join(c for c in cells if c)
            if row:
                lines.append(row)
        else:
            lines.extend(flatten(child))
    return lines


def consolidated_text(root: ET.Element) -> str:
    """Join the latest version of every block, blocks separated by blank lines."""
    blocks = []
    for bloque in root.iter("bloque"):
        versions = bloque.findall("version")
        if versions:
            paragraphs = flatten(versions[-1])
            if paragraphs:
                blocks.append("\n".join(paragraphs))
    return "\n\n".join(blocks) + "\n"


def document_text(boe_id: str) -> tuple[str, str]:
    """Read a published document page: returns its title and paragraph text."""
    request = urllib.request.Request(DOC.format(id=boe_id), headers={"User-Agent": HEADERS["User-Agent"]})
    with urllib.request.urlopen(request, timeout=60) as response:
        page = response.read().decode("utf-8")
    title_match = re.search(r"<title>BOE\.es - \S+ (.*?)</title>", page, re.DOTALL)
    start = page.find('id="textoxslt"')
    if not title_match or start < 0:
        raise RuntimeError(f"{boe_id}: no document text found")
    body = page[start:]
    paragraphs = []
    for chunk in re.findall(r"<(?:p|h\d|td)[^>]*>(.*?)</(?:p|h\d|td)>", body, re.DOTALL):
        text = " ".join(html.unescape(re.sub(r"<[^>]+>", " ", chunk)).split())
        if text:
            paragraphs.append(text)
    return " ".join(html.unescape(title_match.group(1)).split()), "\n".join(paragraphs) + "\n"


def fetch(key: str, boe_id: str, expect: str | None = None) -> Path:
    """Download one law and write ``content/fuentes/<key>.txt``.

    Args:
        key: Short norma key used by units, e.g. ``LPAC``.
        boe_id: BOE identifier.
        expect: Fragment that must appear in the official title (guards against a
            wrong identifier).

    Returns:
        The written path.

    Raises:
        RuntimeError: If the title does not contain ``expect`` or the text is empty.
    """
    consolidated = boe_id.startswith("BOE-A-")
    if consolidated:
        meta = get(boe_id, "/metadatos")
        title = " ".join((meta.findtext(".//titulo") or "").split())
        body = consolidated_text(get(boe_id, "/texto"))
    else:
        title, body = document_text(boe_id)
    if expect and expect.casefold() not in title.casefold():
        raise RuntimeError(f"{key}: {boe_id} is '{title}', expected '{expect}'")
    if len(body) < 200:
        raise RuntimeError(f"{key}: {boe_id} returned no text")
    OUT.mkdir(parents=True, exist_ok=True)
    path = OUT / f"{key}.txt"
    kind = "Texto consolidado del BOE" if consolidated else "Texto publicado"
    page = "act" if consolidated else "doc"
    header = (f"{title}\n{kind} ({boe_id}), descargado el {date.today().isoformat()} de "
              f"https://www.boe.es/buscar/{page}.php?id={boe_id}\n\n")
    path.write_text(header + body, encoding="utf-8")
    return path


def main(argv: list[str] | None = None) -> int:
    """Command-line entry point."""
    parser = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    parser.add_argument("key", nargs="?")
    parser.add_argument("boe_id", nargs="?")
    parser.add_argument("--expect")
    parser.add_argument("--batch", type=Path)
    args = parser.parse_args(argv)
    jobs: list[tuple[str, str, str | None]] = []
    if args.batch:
        for line in args.batch.read_text(encoding="utf-8").splitlines():
            if line.strip() and not line.startswith("#"):
                key, boe_id, *rest = line.split(maxsplit=2)
                jobs.append((key, boe_id, rest[0] if rest else None))
    elif args.key and args.boe_id:
        jobs.append((args.key, args.boe_id, args.expect))
    else:
        parser.error("give KEY BOE-ID or --batch FILE")
    failures = 0
    for key, boe_id, expect in jobs:
        try:
            path = fetch(key, boe_id, expect)
            print(f"ok   {key:10} {boe_id:22} {path.stat().st_size:>9} bytes")
        except Exception as exc:  # report every failure and keep going
            failures += 1
            print(f"FAIL {key:10} {boe_id:22} {exc}", file=sys.stderr)
        time.sleep(0.5)
    return 1 if failures else 0


if __name__ == "__main__":
    sys.exit(main())

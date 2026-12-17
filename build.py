"""Validate the study content and build the static site into ``dist/``.

Usage:
    python build.py            # validate and build into dist/
    python build.py --check    # validate only
    python build.py --serve    # build, then serve dist/ on http://localhost:8000

The build fails (exit code 1) on any content error, so nothing broken is published.
"""

from __future__ import annotations

import argparse
import functools
import hashlib
import http.server
import json
import re
import shutil
import sys
import unicodedata
from dataclasses import dataclass, field
from datetime import datetime, timezone
from pathlib import Path
from typing import Any

import markdown
import yaml

ROOT = Path(__file__).resolve().parent
UNIT_ID = re.compile(r"^[a-z]{2,4}-\d{2}$")
SECTION_TYPES = {"temario", "psicotecnico", "supuesto"}
FORBIDDEN_OPTION = re.compile(
    r"\b(todas|ninguna|ambas) (las|de las) (anteriores|respuestas|opciones)\b"
    r"|\blas (dos|tres) anteriores\b"
    r"|\b[a-d]\) y [a-d]\)",
    re.IGNORECASE,
)


class BuildError(Exception):
    """Raised when the content is invalid; carries every problem found."""

    def __init__(self, errors: list[str]) -> None:
        super().__init__(f"{len(errors)} content error(s)")
        self.errors = errors


@dataclass
class Unit:
    """A study unit: Markdown text plus its questions."""

    id: str
    meta: dict[str, Any]
    body: str
    questions: list[dict[str, Any]]
    path: Path


@dataclass
class Content:
    """Everything loaded from ``content/``."""

    units: dict[str, Unit] = field(default_factory=dict)
    oposiciones: dict[str, dict[str, Any]] = field(default_factory=dict)
    sources: dict[str, str] = field(default_factory=dict)
    warnings: list[str] = field(default_factory=list)
    # Files of a unit that could not be parsed; reported by validate().
    unit_problems: dict[str, list[str]] = field(default_factory=dict)


def normalize(text: str) -> str:
    """Normalise text for quote matching: no accents, case, punctuation or extra spaces.

    Args:
        text: Any text.

    Returns:
        Lower-case ASCII letters and digits separated by single spaces.
    """
    decomposed = unicodedata.normalize("NFKD", text)
    no_marks = "".join(c for c in decomposed if not unicodedata.combining(c))
    words = re.sub(r"[^0-9a-z]+", " ", no_marks.casefold())
    return " ".join(words.split())


def split_front_matter(raw: str, path: Path) -> tuple[dict[str, Any], str]:
    """Split a Markdown file into its YAML front matter and body.

    Args:
        raw: File contents.
        path: File path, for error messages.

    Returns:
        The parsed front matter and the Markdown body.

    Raises:
        BuildError: If the front matter is missing or is not a mapping.
    """
    match = re.match(r"^---\n(.*?)\n---\n(.*)$", raw, re.DOTALL)
    if not match:
        raise BuildError([f"{path}: missing YAML front matter between '---' lines"])
    meta = yaml.safe_load(match.group(1))
    if not isinstance(meta, dict):
        raise BuildError([f"{path}: front matter must be a mapping"])
    return meta, match.group(2).strip()


def load_content(content_dir: Path) -> Content:
    """Load units, oposiciones and source texts.

    Args:
        content_dir: The ``content/`` directory.

    Returns:
        The loaded content.

    Raises:
        BuildError: If a file cannot be parsed.
    """
    content = Content()
    errors: list[str] = []
    for src in sorted((content_dir / "fuentes").glob("*.txt")):
        content.sources[src.stem] = normalize(src.read_text(encoding="utf-8"))
    for md in sorted((content_dir / "unidades").glob("*/*.md")):
        problems: list[str] = []
        try:
            meta, body = split_front_matter(md.read_text(encoding="utf-8"), md)
        except BuildError as exc:
            meta, body, problems = {}, "", list(exc.errors)
        qfile = md.with_name(f"{md.stem}.preguntas.yaml")
        questions: Any = []
        if qfile.exists():
            try:
                questions = yaml.safe_load(qfile.read_text(encoding="utf-8")) or []
            except yaml.YAMLError as exc:
                problems.append(f"{qfile}: invalid YAML ({str(exc).splitlines()[0]})")
        unit_id = str(meta.get("id", md.stem))
        if unit_id != md.stem:
            errors.append(f"{md}: id '{unit_id}' must equal the file name")
            continue
        if unit_id in content.units:
            errors.append(f"{md}: duplicate unit id '{unit_id}'")
            continue
        content.units[unit_id] = Unit(unit_id, meta, body, questions, md)
        if problems:
            content.unit_problems[unit_id] = problems
    for op in sorted((content_dir / "oposiciones").glob("*.yaml")):
        data = yaml.safe_load(op.read_text(encoding="utf-8"))
        if not isinstance(data, dict):
            errors.append(f"{op}: must be a mapping")
            continue
        content.oposiciones[str(data.get("id", op.stem))] = data
    if errors:
        raise BuildError(errors)
    return content


def validate_unit(unit: Unit, sources: dict[str, str]) -> list[str]:
    """Check one unit and its questions against CONTENT_GUIDE.md.

    Args:
        unit: The unit to check.
        sources: Normalised source texts by norma key.

    Returns:
        The problems found (empty when valid).
    """
    where = str(unit.path)
    errors: list[str] = []
    meta = unit.meta
    if not UNIT_ID.match(unit.id):
        errors.append(f"{where}: id '{unit.id}' must match {UNIT_ID.pattern}")
    if meta.get("materia") != unit.path.parent.name:
        errors.append(f"{where}: materia must be '{unit.path.parent.name}'")
    if not str(meta.get("titulo", "")).strip():
        errors.append(f"{where}: titulo is required")
    minutes = meta.get("minutos")
    if not isinstance(minutes, int) or not 1 <= minutes <= 30:
        errors.append(f"{where}: minutos must be an integer between 1 and 30")
    fuentes = meta.get("fuentes")
    if not isinstance(fuentes, list) or not fuentes:
        errors.append(f"{where}: fuentes must be a non-empty list")
        fuentes = []
    if not unit.body:
        errors.append(f"{where}: the unit has no text")
    if not isinstance(unit.questions, list) or not unit.questions:
        errors.append(f"{where}: needs a non-empty {unit.path.stem}.preguntas.yaml")
        return errors
    norms = [
        str(f.get("norma")) for f in fuentes if isinstance(f, dict) and f.get("norma")
    ]
    texts = [sources[n] for n in norms if n in sources]
    qid = re.compile(rf"^{re.escape(unit.id)}-q\d{{2}}$")
    for i, q in enumerate(unit.questions):
        loc = f"{where}: question #{i + 1}"
        if not isinstance(q, dict):
            errors.append(f"{loc}: must be a mapping")
            continue
        loc = f"{where}: {q.get('id', f'question #{i + 1}')}"
        if not qid.match(str(q.get("id", ""))):
            errors.append(f"{loc}: id must match {unit.id}-qNN")
        for key in ("enunciado", "explicacion", "fuente"):
            if not str(q.get(key, "")).strip():
                errors.append(f"{loc}: {key} is required")
        options = q.get("opciones")
        if (
            not isinstance(options, list)
            or len(options) != 4
            or any(not str(o).strip() for o in options)
        ):
            errors.append(f"{loc}: opciones must be 4 non-empty strings")
        elif len({" ".join(str(o).casefold().split()) for o in options}) != 4:
            errors.append(f"{loc}: opciones must all be different")
        else:
            for option in options:
                if FORBIDDEN_OPTION.search(str(option)):
                    errors.append(f"{loc}: option refers to other options: '{option}'")
        if q.get("correcta") not in (0, 1, 2, 3):
            errors.append(f"{loc}: correcta must be 0, 1, 2 or 3")
        if q.get("dificultad") not in (1, 2, 3):
            errors.append(f"{loc}: dificultad must be 1, 2 or 3")
        cita = q.get("cita")
        if cita is not None and texts:
            needle = normalize(str(cita))
            if not needle or not any(needle in text for text in texts):
                errors.append(f"{loc}: cita not found in {', '.join(norms)}: '{cita}'")
    return errors


def validate_oposicion(op: dict[str, Any], units: dict[str, Unit]) -> list[str]:
    """Check an oposición: metadata, syllabus, unit references and exam format.

    Args:
        op: The parsed oposición YAML.
        units: All loaded units.

    Returns:
        The problems found (empty when valid).
    """
    where = f"oposicion {op.get('id', '?')}"
    errors: list[str] = []
    for key in ("id", "organismo", "organismo_corto", "cuerpo", "nombre_corto",
                "subgrupo", "convocatoria", "examen", "bloques"):
        if not op.get(key):
            errors.append(f"{where}: {key} is required")
    if errors:
        return errors
    block_ids: set[str] = set()
    for block in op["bloques"]:
        bid = str(block.get("id"))
        if bid in block_ids:
            errors.append(f"{where}: duplicate bloque '{bid}'")
        block_ids.add(bid)
        numbers: set[int] = set()
        for tema in block.get("temas", []):
            n = tema.get("n")
            if n in numbers:
                errors.append(f"{where}: duplicate tema {bid}.{n}")
            numbers.add(n)
            if not str(tema.get("titulo", "")).strip():
                errors.append(f"{where}: tema {bid}.{n} needs a titulo")
            for uid in tema.get("unidades", []):
                if uid not in units:
                    errors.append(f"{where}: tema {bid}.{n} references unknown unit '{uid}'")
    exam = op["examen"]
    if not isinstance(exam.get("minutos"), int) or exam["minutos"] <= 0:
        errors.append(f"{where}: examen.minutos must be a positive integer")
    penalty = exam.get("penalizacion")
    if not isinstance(penalty, (int, float)) or not 0 <= penalty <= 1:
        errors.append(f"{where}: examen.penalizacion must be between 0 and 1")
    part_ids: set[str] = set()
    for part in exam.get("partes", []):
        pid = str(part.get("id"))
        if pid in part_ids:
            errors.append(f"{where}: duplicate parte '{pid}'")
        part_ids.add(pid)
        for section in part.get("secciones", []):
            if section.get("tipo") not in SECTION_TYPES:
                errors.append(f"{where}: parte {pid} has an unknown tipo")
            for bid in section.get("bloques", []):
                if str(bid) not in block_ids:
                    errors.append(f"{where}: parte {pid} references unknown bloque '{bid}'")
    if not part_ids:
        errors.append(f"{where}: examen.partes is required")
    return errors


def validate(content: Content) -> None:
    """Validate all content and drop draft units.

    A unit that no oposición references yet is a draft (for example one still being
    written): it is left out of the build with a warning, even if it is invalid. Every
    unit an oposición references must be valid.

    Args:
        content: The loaded content.

    Raises:
        BuildError: With every problem found in the units that are used.
    """
    errors: list[str] = []
    used: set[str] = set()
    for op in content.oposiciones.values():
        errors.extend(validate_oposicion(op, content.units))
        for block in op.get("bloques", []):
            for tema in block.get("temas", []):
                used.update(tema.get("unidades", []))
    for uid in sorted(content.units):
        unit = content.units[uid]
        problems = content.unit_problems.get(uid) or validate_unit(unit, content.sources)
        if uid in used:
            errors.extend(problems)
            continue
        state = f"{len(problems)} problem(s), first: {problems[0]}" if problems else "valid"
        content.warnings.append(f"draft unit '{uid}' left out (in no temario yet; {state})")
        del content.units[uid]
    seen_questions: dict[str, str] = {}
    for unit in content.units.values():
        for q in unit.questions if isinstance(unit.questions, list) else []:
            qid = str(q.get("id")) if isinstance(q, dict) else ""
            if qid and qid in seen_questions:
                errors.append(f"{unit.path}: question id '{qid}' already used")
            seen_questions[qid] = unit.id
    if not content.oposiciones:
        errors.append("content/oposiciones/ has no oposición")
    if errors:
        raise BuildError(errors)


def short_hash(data: Any) -> str:
    """Return a stable 12-character hash of JSON-serialisable data."""
    blob = json.dumps(data, sort_keys=True, ensure_ascii=False).encode("utf-8")
    return hashlib.sha256(blob).hexdigest()[:12]


def render_unit(unit: Unit) -> tuple[dict[str, Any], dict[str, Any]]:
    """Turn a unit into the two files the app downloads on demand.

    The app downloads both when the oposición is chosen and keeps them on the device;
    each file carries its own hash, so later updates fetch only what changed.

    Args:
        unit: A validated unit.

    Returns:
        The text payload and the questions payload.
    """
    html = markdown.markdown(unit.body, extensions=["tables", "sane_lists"])
    keys = ("id", "enunciado", "opciones", "correcta", "explicacion", "fuente", "cita",
            "dificultad")
    text: dict[str, Any] = {
        "id": unit.id,
        "titulo": unit.meta["titulo"],
        "materia": unit.meta["materia"],
        "minutos": unit.meta["minutos"],
        "fuentes": unit.meta["fuentes"],
        "revisado": str(unit.meta.get("revisado", "")),
        "html": html,
    }
    text["hash"] = short_hash(text)
    questions: dict[str, Any] = {
        "id": unit.id,
        "preguntas": [{k: q[k] for k in keys if k in q} for q in unit.questions],
    }
    questions["hash"] = short_hash(questions)
    return text, questions


def render_oposicion(op: dict[str, Any],
                     rendered: dict[str, tuple[dict[str, Any], dict[str, Any]]]) -> dict[str, Any]:
    """Build an oposición index: syllabus, exam format and per-unit metadata.

    The index lists every unit's hashes, question ids and size, so the app can
    download the whole syllabus once and later fetch only the files that changed.

    Args:
        op: A validated oposición.
        rendered: Rendered (text, questions) payloads by unit id.

    Returns:
        The oposición payload.
    """
    unit_ids = [
        uid for block in op["bloques"] for tema in block["temas"] for uid in tema["unidades"]
    ]
    payload = json.loads(json.dumps(op, default=str))
    payload["unidades"] = {}
    for uid in dict.fromkeys(unit_ids):
        text, questions = rendered[uid]
        payload["unidades"][uid] = {
            "titulo": text["titulo"],
            "minutos": text["minutos"],
            "hash": text["hash"],
            "qhash": questions["hash"],
            "qids": [q["id"] for q in questions["preguntas"]],
            "bytes": len(json.dumps(text, ensure_ascii=False).encode("utf-8"))
            + len(json.dumps(questions, ensure_ascii=False).encode("utf-8")),
        }
    payload["hash"] = short_hash(payload)
    return payload


def summary(payload: dict[str, Any]) -> dict[str, Any]:
    """Return the catalogue entry of an oposición payload."""
    temas = [t for b in payload["bloques"] for t in b["temas"]]
    return {
        key: payload.get(key)
        for key in ("id", "organismo", "organismo_corto", "cuerpo", "nombre_corto",
                    "subgrupo", "acceso", "titulacion", "plazas", "convocatoria", "hash")
    } | {
        "temas": len(temas),
        "temas_con_contenido": sum(1 for t in temas if t["unidades"]),
        "unidades": len(payload["unidades"]),
        "preguntas": sum(len(u["qids"]) for u in payload["unidades"].values()),
        "bytes": sum(u["bytes"] for u in payload["unidades"].values()),
    }


def write_json(path: Path, data: Any) -> None:
    """Write compact UTF-8 JSON, creating parent folders."""
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(json.dumps(data, ensure_ascii=False, separators=(",", ":")),
                    encoding="utf-8")


def build(root: Path, out: Path) -> Content:
    """Validate the content and write the site into ``out``.

    Args:
        root: Project root (contains ``content/`` and ``app/``).
        out: Output directory; recreated from scratch.

    Returns:
        The loaded content (useful for reporting).

    Raises:
        BuildError: If the content is invalid.
    """
    content = load_content(root / "content")
    validate(content)
    if out.exists():
        shutil.rmtree(out)
    shutil.copytree(root / "app", out, ignore=shutil.ignore_patterns("sw.js"))
    rendered = {uid: render_unit(unit) for uid, unit in content.units.items()}
    used = {uid for op in content.oposiciones.values() for b in op["bloques"]
            for t in b["temas"] for uid in t["unidades"]}
    for uid in used:
        text, questions = rendered[uid]
        write_json(out / "data" / "unidades" / f"{uid}.json", text)
        write_json(out / "data" / "preguntas" / f"{uid}.json", questions)
    catalogue = []
    for op_id, op in sorted(content.oposiciones.items()):
        payload = render_oposicion(op, rendered)
        write_json(out / "data" / "oposiciones" / f"{op_id}.json", payload)
        catalogue.append(summary(payload))
    shell = sorted(
        p.relative_to(out).as_posix() for p in out.rglob("*")
        if p.is_file() and not p.relative_to(out).as_posix().startswith("data/")
    )
    version = short_hash({
        "catalogue": catalogue,
        "shell": {name: hashlib.sha256((out / name).read_bytes()).hexdigest()
                  for name in shell},
        "sw": hashlib.sha256((root / "app" / "sw.js").read_bytes()).hexdigest(),
    })
    write_json(out / "data" / "catalogo.json", {
        "version": version,
        "generado": datetime.now(timezone.utc).isoformat(timespec="seconds"),
        "oposiciones": catalogue,
    })
    precache = ["./"] + [name for name in shell if name != "index.html"] + [
        "index.html", "data/catalogo.json"]
    sw = (root / "app" / "sw.js").read_text(encoding="utf-8")
    sw = sw.replace('"__VERSION__"', json.dumps(version))
    sw = sw.replace("/*__PRECACHE__*/[]", json.dumps(precache, ensure_ascii=False))
    (out / "sw.js").write_text(sw, encoding="utf-8")
    (out / "version.json").write_text(json.dumps({"version": version}), encoding="utf-8")
    return content


def serve(directory: Path, port: int) -> None:
    """Serve a directory over HTTP for local testing."""
    handler = functools.partial(http.server.SimpleHTTPRequestHandler,
                                directory=str(directory))
    with http.server.ThreadingHTTPServer(("127.0.0.1", port), handler) as httpd:
        print(f"Serving {directory} on http://localhost:{port}/ (Ctrl+C to stop)")
        httpd.serve_forever()


def main(argv: list[str] | None = None) -> int:
    """Command-line entry point."""
    parser = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    parser.add_argument("--check", action="store_true", help="validate only")
    parser.add_argument("--serve", action="store_true", help="serve dist/ after building")
    parser.add_argument("--port", type=int, default=8000)
    parser.add_argument("--out", type=Path, default=ROOT / "dist")
    args = parser.parse_args(argv)
    try:
        if args.check:
            content = load_content(ROOT / "content")
            validate(content)
        else:
            content = build(ROOT, args.out)
    except BuildError as exc:
        print(f"Build failed with {len(exc.errors)} error(s):", file=sys.stderr)
        for error in exc.errors:
            print(f"  - {error}", file=sys.stderr)
        return 1
    for warning in content.warnings:
        print(f"warning: {warning}", file=sys.stderr)
    questions = sum(len(u.questions) for u in content.units.values())
    print(f"OK: {len(content.oposiciones)} oposiciones, {len(content.units)} units, "
          f"{questions} questions" + ("" if args.check else f" -> {args.out}"))
    if args.serve and not args.check:
        serve(args.out, args.port)
    return 0


if __name__ == "__main__":
    sys.exit(main())

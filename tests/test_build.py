"""Tests for build.py: content validation and site generation."""

from __future__ import annotations

import json
import shutil
from pathlib import Path

import pytest
import yaml

import build

ROOT = Path(__file__).resolve().parent.parent


def question(qid: str, **overrides: object) -> dict:
    """Return a valid question, with optional overrides."""
    data = {
        "id": qid,
        "enunciado": "¿Qué dice el artículo 1?",
        "opciones": ["Uno", "Dos", "Tres", "Cuatro"],
        "correcta": 0,
        "explicacion": "Porque sí.",
        "fuente": "CE art. 1",
        "dificultad": 1,
    }
    data.update(overrides)
    return data


@pytest.fixture()
def project(tmp_path: Path) -> Path:
    """A minimal valid project: one source, one unit, one oposición and the app."""
    content = tmp_path / "content"
    (content / "fuentes").mkdir(parents=True)
    (content / "fuentes" / "CE.txt").write_text(
        "Artículo 1\n\n1. España se constituye en un Estado social y democrático de Derecho.\n",
        encoding="utf-8",
    )
    unit_dir = content / "unidades" / "constitucion"
    unit_dir.mkdir(parents=True)
    (unit_dir / "ce-01.md").write_text(
        "---\nid: ce-01\ntitulo: Prueba\nmateria: constitucion\nminutos: 5\n"
        "fuentes:\n  - norma: CE\n    articulos: '1'\nrevisado: 2026-12-17\n---\n\n"
        "## Título\n\nTexto.\n",
        encoding="utf-8",
    )
    questions = [
        question("ce-01-q01", cita="Estado social y democrático de Derecho"),
        question("ce-01-q02"),
    ]
    (unit_dir / "ce-01.preguntas.yaml").write_text(
        yaml.safe_dump(questions, allow_unicode=True), encoding="utf-8"
    )
    (content / "oposiciones").mkdir()
    shutil.copy(ROOT / "content" / "oposiciones" / "age-c2-auxiliar.yaml",
                content / "oposiciones" / "age-c2-auxiliar.yaml")
    op_file = content / "oposiciones" / "age-c2-auxiliar.yaml"
    op = yaml.safe_load(op_file.read_text(encoding="utf-8"))
    for block in op["bloques"]:
        for tema in block["temas"]:
            tema["unidades"] = []
    op["bloques"][0]["temas"][0]["unidades"] = ["ce-01"]
    op_file.write_text(yaml.safe_dump(op, allow_unicode=True), encoding="utf-8")
    app = tmp_path / "app"
    app.mkdir()
    (app / "index.html").write_text("<!DOCTYPE html><title>x</title>", encoding="utf-8")
    (app / "sw.js").write_text(
        'const VERSION = "__VERSION__";\nconst PRECACHE = /*__PRECACHE__*/[];\n', encoding="utf-8"
    )
    return tmp_path


def unit_questions(project: Path) -> Path:
    """Path of the fixture unit's question file."""
    return project / "content" / "unidades" / "constitucion" / "ce-01.preguntas.yaml"


def write_questions(project: Path, questions: list[dict]) -> None:
    """Replace the fixture unit's questions."""
    unit_questions(project).write_text(yaml.safe_dump(questions, allow_unicode=True),
                                       encoding="utf-8")


def errors_for(project: Path) -> list[str]:
    """Load and validate the fixture; return the error list (empty when valid)."""
    try:
        build.validate(build.load_content(project / "content"))
    except build.BuildError as exc:
        return exc.errors
    return []


def test_normalize_ignores_accents_case_and_punctuation() -> None:
    assert build.normalize("  Artículo 1.º: «España»… ") == "articulo 1 o espana"


def test_valid_fixture_has_no_errors(project: Path) -> None:
    assert errors_for(project) == []


@pytest.mark.parametrize(
    ("override", "message"),
    [
        ({"opciones": ["a", "b", "c"]}, "opciones must be 4"),
        ({"opciones": ["a", "b", "c", "A"]}, "must all be different"),
        ({"opciones": ["a", "b", "c", "Todas las anteriores"]}, "refers to other options"),
        ({"opciones": ["a", "b", "c", "Las respuestas a) y b)"]}, "refers to other options"),
        ({"correcta": 4}, "correcta must be"),
        ({"dificultad": 0}, "dificultad must be"),
        ({"explicacion": ""}, "explicacion is required"),
        ({"cita": "Estado federal"}, "cita not found"),
        ({"id": "ce-01-1"}, "id must match"),
    ],
)
def test_invalid_question_is_reported(project: Path, override: dict, message: str) -> None:
    write_questions(project, [question("ce-01-q01", **override)])
    assert any(message in e for e in errors_for(project)), errors_for(project)


def test_cita_matching_ignores_accents_and_line_breaks(project: Path) -> None:
    write_questions(project, [question("ce-01-q01", cita="estado SOCIAL y\ndemocratico de derecho")])
    assert errors_for(project) == []


def test_duplicate_question_ids_are_reported(project: Path) -> None:
    write_questions(project, [question("ce-01-q01"), question("ce-01-q01")])
    assert any("already used" in e for e in errors_for(project))


def test_unknown_unit_in_oposicion_is_reported(project: Path) -> None:
    op_file = project / "content" / "oposiciones" / "age-c2-auxiliar.yaml"
    op = yaml.safe_load(op_file.read_text(encoding="utf-8"))
    op["bloques"][0]["temas"][1]["unidades"] = ["ce-99"]
    op_file.write_text(yaml.safe_dump(op, allow_unicode=True), encoding="utf-8")
    assert any("unknown unit 'ce-99'" in e for e in errors_for(project))


def test_unit_id_must_match_file_name(project: Path) -> None:
    md = project / "content" / "unidades" / "constitucion" / "ce-01.md"
    md.write_text(md.read_text(encoding="utf-8").replace("id: ce-01", "id: ce-02"),
                  encoding="utf-8")
    errors = errors_for(project)
    assert any("must equal the file name" in e for e in errors)


def test_build_writes_site(project: Path) -> None:
    out = project / "dist"
    build.build(project, out)
    catalogue = json.loads((out / "data" / "catalogo.json").read_text(encoding="utf-8"))
    entry = catalogue["oposiciones"][0]
    assert entry["id"] == "age-c2-auxiliar"
    assert entry["temas"] == 28
    assert entry["temas_con_contenido"] == 1
    assert entry["preguntas"] == 2
    unit = json.loads((out / "data" / "unidades" / "ce-01.json").read_text(encoding="utf-8"))
    questions = json.loads((out / "data" / "preguntas" / "ce-01.json").read_text(
        encoding="utf-8"))
    assert "<h2>Título</h2>" in unit["html"]
    assert "preguntas" not in unit
    assert questions["preguntas"][0]["cita"]
    op = json.loads((out / "data" / "oposiciones" / "age-c2-auxiliar.json").read_text(
        encoding="utf-8"))
    meta = op["unidades"]["ce-01"]
    assert meta["hash"] == unit["hash"]
    assert meta["qhash"] == questions["hash"]
    assert meta["qids"] == ["ce-01-q01", "ce-01-q02"]
    assert meta["bytes"] > 0
    sw = (out / "sw.js").read_text(encoding="utf-8")
    assert "__VERSION__" not in sw and "__PRECACHE__" not in sw
    assert catalogue["version"] in sw
    assert '"index.html"' in sw


def test_unmapped_units_are_drafts_left_out(project: Path) -> None:
    draft = project / "content" / "unidades" / "constitucion" / "ce-09.md"
    draft.write_text("---\nid: ce-09\n---\nA medio escribir.\n", encoding="utf-8")
    content = build.load_content(project / "content")
    build.validate(content)
    assert "ce-09" not in content.units
    assert any(w.startswith("draft unit 'ce-09'") for w in content.warnings)


def test_build_version_changes_with_content(project: Path) -> None:
    out = project / "dist"
    build.build(project, out)
    first = json.loads((out / "version.json").read_text(encoding="utf-8"))["version"]
    write_questions(project, [question("ce-01-q01", enunciado="Otra pregunta")])
    build.build(project, out)
    second = json.loads((out / "version.json").read_text(encoding="utf-8"))["version"]
    assert first != second


def test_repository_content_is_valid() -> None:
    content = build.load_content(ROOT / "content")
    build.validate(content)
    assert {"age-c2-auxiliar", "age-c1-administrativo"} <= set(content.oposiciones)
    assert all(w.startswith("draft unit") for w in content.warnings)

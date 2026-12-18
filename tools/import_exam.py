"""Draft a past-exam file from the text of an INAP booklet and its answer key.

The INAP publishes each exam as a PDF booklet (cuestionario) and a PDF answer key
(plantilla definitiva). Extract their text first (for example with pypdf), then:

    python tools/import_exam.py cuestionario.txt plantilla.txt --id inap-c2-2025 \\
        --oposicion age-c2-auxiliar > content/examenes/inap-c2-2025.yaml

The result is a draft: tables, supuesto statements and any text the booklet puts
between questions end up in ``revisar`` fields, which a person must turn into
``contextos`` (or delete) before the build accepts the file. See CONTENT_GUIDE.md.
"""

from __future__ import annotations

import argparse
import re
import sys
from pathlib import Path
from typing import Any

import yaml

PAGE_HEADER = re.compile(r"P[áa]gina \d+ de \d+", re.IGNORECASE)
# 2019 keys head the reserve block with a bare "Reserva"; later ones with
# "Preguntas de reserva".
SECTION = re.compile(
    r"^(PRIMERA PARTE|SEGUNDA PARTE|SUPUESTO I{1,2}|PREGUNTAS DE RESERVA|RESERVA)\s*$",
    re.IGNORECASE,
)
RESERVE = {"preguntas de reserva", "reserva"}
QUESTION = re.compile(r"^(\d{1,3})\.\s+(.*)$")
OPTION = re.compile(r"^([a-d])\)\s*(.*)$")
KEY_LINE = re.compile(r"^(\d{1,3})\.\s+([a-dA-D]|Anulada)\b", re.IGNORECASE)
LETTERS = "abcd"


def split_options(line: str) -> list[str]:
    """Split a line holding several options ("a) Uno. b) Dos.") into one per option.

    Only the next expected letter splits, so "artículo 3 b) de la ley" inside an
    option's text stays whole unless it follows that option.
    """
    first = OPTION.match(line)
    if not first:
        return [line]
    pieces = [line]
    letter = first.group(1)
    while letter != "d":
        letter = LETTERS[LETTERS.index(letter) + 1]
        match = re.search(rf"\s{letter}\)\s", pieces[-1])
        if not match:
            break
        pieces[-1:] = [pieces[-1][: match.start()], pieces[-1][match.start() + 1 :]]
    return pieces


def section_name(line: str) -> str:
    """Normalised section label of a header line."""
    return " ".join(line.split()).lower()


def parse_booklet(text: str) -> list[dict[str, Any]]:
    """Split a booklet into sections of numbered questions with four options.

    Args:
        text: Plain text of the booklet.

    Returns:
        One dict per section: ``nombre``, ``preambulo`` (text before the first
        question) and ``preguntas`` (each with ``n``, ``enunciado``, ``opciones``
        and, when the booklet has text between questions, ``revisar``).
    """
    sections: list[dict[str, Any]] = []
    current: dict[str, Any] | None = None
    question: dict[str, Any] | None = None
    loose: list[str] = []

    def close_question() -> None:
        nonlocal question
        if question is not None and current is not None:
            current["preguntas"].append(question)
        question = None

    lines = [
        piece
        for raw in text.splitlines()
        for piece in split_options(" ".join(raw.split()))
    ]
    for line in lines:
        if not line or PAGE_HEADER.search(line):
            continue
        header = SECTION.match(line)
        if header:
            close_question()
            name = section_name(header.group(1))
            if name in RESERVE and current is not None:
                current = {
                    "nombre": f"{current['nombre']} · reserva",
                    "preambulo": "",
                    "preguntas": [],
                    "parent": current["nombre"],
                }
            else:
                current = {"nombre": name, "preambulo": "", "preguntas": []}
            sections.append(current)
            loose = []
            continue
        if current is None:
            continue
        q = QUESTION.match(line)
        expects_question = question is None or len(question["opciones"]) == 4
        if q and expects_question:
            close_question()
            question = {"n": int(q.group(1)), "enunciado": q.group(2), "opciones": []}
            if loose:
                question["revisar"] = " ".join(loose)
                loose = []
            continue
        o = OPTION.match(line)
        if (
            o
            and question is not None
            and LETTERS.index(o.group(1)) == len(question["opciones"])
        ):
            question["opciones"].append(o.group(2))
            continue
        if question is None:
            current["preambulo"] = f"{current['preambulo']} {line}".strip()
        elif not question["opciones"]:
            question["enunciado"] += f" {line}"
        elif len(question["opciones"]) < 4 or not starts_new_text(
            line, question["opciones"][-1]
        ):
            question["opciones"][-1] += f" {line}"
        else:
            # Text after option d) that is not its continuation: a table, an
            # instruction for the next questions, a supuesto statement...
            loose.append(line)
    close_question()
    return sections


def starts_new_text(line: str, previous: str) -> bool:
    """Whether a line after option d) begins new text rather than continuing it."""
    return previous.rstrip().endswith((".", ":", "?")) and line[:1].isupper()


def parse_key(text: str) -> dict[str, dict[int, int | None]]:
    """Answers of the definitive key per section; ``None`` marks an annulled one.

    Args:
        text: Plain text of the answer key.

    Returns:
        Section label (as in :func:`parse_booklet`) to question number to the
        index of the right option.
    """
    keys: dict[str, dict[int, int | None]] = {}
    current = ""
    parent = ""
    for raw in text.splitlines():
        line = " ".join(raw.split())
        header = SECTION.match(line)
        if header:
            name = section_name(header.group(1))
            if name in RESERVE:
                current = f"{parent} · reserva"
            else:
                current = parent = name
            keys.setdefault(current, {})
            continue
        k = KEY_LINE.match(line)
        if k and current:
            answer = k.group(2).lower()
            keys[current][int(k.group(1))] = (
                None if answer == "anulada" else LETTERS.index(answer)
            )
    return keys


def draft(booklet: str, key: str, exam_id: str, oposicion: str) -> dict[str, Any]:
    """Build the draft exam: booklet questions with the key's answers.

    Args:
        booklet: Booklet text.
        key: Answer key text.
        exam_id: Id of the exam file.
        oposicion: Id of the oposición it belongs to.

    Returns:
        The exam as it will be written to YAML.
    """
    sections = parse_booklet(booklet)
    keys = parse_key(key)
    partes: list[dict[str, Any]] = []
    by_name: dict[str, dict[str, Any]] = {}
    for section in sections:
        answers = keys.get(section["nombre"], {})
        questions = []
        for q in section["preguntas"]:
            item: dict[str, Any] = {
                "n": q["n"],
                "enunciado": q["enunciado"],
                "opciones": q["opciones"],
            }
            answer = answers.get(q["n"], "falta")
            if answer is None:
                item["anulada"] = True
            elif answer == "falta":
                item["correcta"] = "REVISAR: sin respuesta en la plantilla"
            else:
                item["correcta"] = answer
            if "revisar" in q:
                item["revisar"] = q["revisar"]
            questions.append(item)
        if "parent" in section:
            by_name[section["parent"]]["reserva"] = questions
            continue
        part: dict[str, Any] = {
            "nombre": section["nombre"].capitalize(),
            "preguntas": questions,
        }
        if section["preambulo"]:
            part["revisar"] = section["preambulo"]
        partes.append(part)
        by_name[section["nombre"]] = part
    return {
        "id": exam_id,
        "oposicion": oposicion,
        "titulo": "REVISAR",
        "convocatoria": "REVISAR",
        "fecha": "REVISAR",
        "minutos": "REVISAR",
        "cuestionario": "REVISAR: URL del cuadernillo",
        "plantilla": "REVISAR: URL de la plantilla definitiva",
        "partes": partes,
    }


def main(argv: list[str] | None = None) -> int:
    """Command line entry point."""
    parser = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    parser.add_argument("booklet", type=Path)
    parser.add_argument("key", type=Path)
    parser.add_argument("--id", required=True)
    parser.add_argument("--oposicion", required=True)
    args = parser.parse_args(argv)
    exam = draft(
        args.booklet.read_text(encoding="utf-8"),
        args.key.read_text(encoding="utf-8"),
        args.id,
        args.oposicion,
    )
    yaml.safe_dump(exam, sys.stdout, allow_unicode=True, sort_keys=False, width=100)
    return 0


if __name__ == "__main__":
    sys.exit(main())

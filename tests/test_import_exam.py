"""Tests for tools/import_exam.py: drafting a past exam from booklet and key text."""

from __future__ import annotations

import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent.parent / "tools"))

import import_exam  # noqa: E402

BOOKLET = """2025 - AUX-L- MODELO A Página 1 de 14
PRIMERA PARTE
1. La Constitución Española de 1978 fue ratificada
por:
a) El pueblo español.
b) Las Cortes Generales.
c) El Rey. d) El Congreso de los Diputados.
Conteste las preguntas 2 y 3 según la tabla:
Oficina Solicitudes
2. ¿Qué oficina atendió más solicitudes?
a) Lugo. b) Vigo.
c) Ourense. d) A Coruña.
Preguntas de reserva
1. ¿Cuántos artículos tiene la Constitución?
a) 169. b) 179.
c) 189. d) 199.
SEGUNDA PARTE
1. Según el artículo 3 b) de la ley, el plazo es:
a) Diez días.
b) Quince días.
c) Un mes.
d) Dos meses.
"""

KEY = """Primera parte
1. a
2. Anulada
Preguntas de reserva
1. a
Segunda parte
1. c
"""


def test_split_options_only_at_the_next_letter() -> None:
    assert import_exam.split_options("a) Uno. b) Dos.") == ["a) Uno.", "b) Dos."]
    assert import_exam.split_options("c) Tres. d) Cuatro.") == [
        "c) Tres.",
        "d) Cuatro.",
    ]
    assert import_exam.split_options("a) Lo del artículo 3 c) de la ley.") == [
        "a) Lo del artículo 3 c) de la ley."
    ]


def test_parse_key_reads_sections_reserves_and_annulled() -> None:
    keys = import_exam.parse_key(KEY)
    assert keys == {
        "primera parte": {1: 0, 2: None},
        "primera parte · reserva": {1: 0},
        "segunda parte": {1: 2},
    }


def test_draft_joins_lines_splits_options_and_flags_loose_text() -> None:
    exam = import_exam.draft(BOOKLET, KEY, "inap-c2-conv2025", "age-c2-auxiliar")
    first, second = exam["partes"]
    q1, q2 = first["preguntas"]
    assert q1["enunciado"] == "La Constitución Española de 1978 fue ratificada por:"
    assert q1["opciones"][2:] == ["El Rey.", "El Congreso de los Diputados."]
    assert q1["correcta"] == 0
    assert q2["anulada"] is True and "correcta" not in q2
    assert q2["revisar"].startswith("Conteste las preguntas 2 y 3")
    assert first["reserva"][0]["opciones"] == ["169.", "179.", "189.", "199."]
    assert second["preguntas"][0]["enunciado"].startswith(
        "Según el artículo 3 b) de la ley"
    )
    assert second["preguntas"][0]["correcta"] == 2
    assert exam["titulo"] == "REVISAR"


def test_bare_reserva_heading_of_2019_keys_starts_the_reserve() -> None:
    keys = import_exam.parse_key(
        "Primera parte\n1. a\n2. b\nReserva\n1. d\nSupuesto I\n1. c\n"
    )
    assert keys == {
        "primera parte": {1: 0, 2: 1},
        "primera parte · reserva": {1: 3},
        "supuesto i": {1: 2},
    }

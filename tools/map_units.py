"""Add study units to the temas of the oposición files.

Usage:
    python tools/map_units.py mapping.yaml [--resolve "age-c1-administrativo:I.1"]

``mapping.yaml`` has the shape agents report::

    mapping:
      age-c2-auxiliar:
        I.2: [in-01, in-02]
      age-c1-administrativo:
        I.1: [in-01]

Units are appended to each tema in the given order, skipping ones already listed.
``--resolve`` removes the ``pendiente`` note of a tema once its content is complete.
"""

from __future__ import annotations

import argparse
import sys
from pathlib import Path

import yaml

OPOSICIONES = Path(__file__).resolve().parent.parent / "content" / "oposiciones"


def load(path: Path) -> tuple[list[str], dict]:
    """Return the leading comment lines and the parsed YAML of an oposición file."""
    text = path.read_text(encoding="utf-8")
    header = []
    for line in text.splitlines():
        if not line.startswith("#"):
            break
        header.append(line)
    return header, yaml.safe_load(text)


def save(path: Path, header: list[str], data: dict) -> None:
    """Write an oposición file back, keeping its header comments."""
    body = yaml.safe_dump(data, allow_unicode=True, sort_keys=False, width=100)
    path.write_text("\n".join(header) + ("\n" if header else "") + body, encoding="utf-8")


def find_tema(data: dict, key: str) -> dict:
    """Return the tema ``<bloque>.<n>`` of an oposición, or raise KeyError."""
    bloque, _, n = key.partition(".")
    for block in data["bloques"]:
        if str(block["id"]) == bloque:
            for tema in block["temas"]:
                if str(tema["n"]) == n:
                    return tema
    raise KeyError(f"{data['id']}: no tema {key}")


def main(argv: list[str] | None = None) -> int:
    """Command-line entry point."""
    parser = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    parser.add_argument("mapping", type=Path)
    parser.add_argument("--resolve", action="append", default=[],
                        help="oposicion-id:tema whose 'pendiente' note is removed")
    args = parser.parse_args(argv)
    mapping = (yaml.safe_load(args.mapping.read_text(encoding="utf-8")) or {}).get("mapping", {})
    targets = set(mapping) | {r.split(":")[0] for r in args.resolve}
    for op_id in sorted(targets):
        path = OPOSICIONES / f"{op_id}.yaml"
        header, data = load(path)
        added = 0
        for key, units in (mapping.get(op_id) or {}).items():
            tema = find_tema(data, str(key))
            for unit in units:
                if unit not in tema["unidades"]:
                    tema["unidades"].append(unit)
                    added += 1
        for item in args.resolve:
            rid, _, key = item.partition(":")
            if rid == op_id:
                find_tema(data, key).pop("pendiente", None)
        save(path, header, data)
        print(f"{op_id}: {added} unit(s) added")
    return 0


if __name__ == "__main__":
    sys.exit(main())

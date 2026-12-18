# Content guide

How study content is written for **prepara-oposiciones**. The build (`build.py`)
validates every rule marked **[checked]**; a violation fails the build and nothing
is published.

Content is in **Spanish** (it is what the candidate studies). This guide and the
code are in English.

## Layout

```
content/
  fuentes/                 # official texts used to verify quotes (see Sources)
    CE.txt                 # Constitución Española, current consolidated text
    LPAC.txt               # Ley 39/2015 ... one file per law key
  oposiciones/             # one YAML per oposición: syllabus, exam format, unit mapping
    age-c2-auxiliar.yaml
    age-c1-administrativo.yaml
  unidades/                # shared pool of study units, grouped by subject
    constitucion/
      ce-01.md             # unit text (front matter + Markdown)
      ce-01.preguntas.yaml # unit questions
    excel/
      xl-01.md
      xl-01.preguntas.yaml
```

A unit belongs to no oposición by itself: each oposición YAML lists the units of
each of its temas. One unit can serve several oposiciones.

## Sources (`content/fuentes/`)

Each file is the current official text of one law, named by its short key
(`LPAC.txt`, `TREBEP.txt`...). `tools/fuentes.txt` lists every key with its BOE
identifier. Files are produced by `tools/fetch_boe.py`, never edited by hand:

```bash
python tools/fetch_boe.py LPAC BOE-A-2015-10565 --expect "Procedimiento Administrativo Común"
python tools/fetch_boe.py --batch tools/fuentes.txt     # refresh all of them
```

`BOE-A-...` identifiers come from the consolidated-legislation API (latest
consolidated wording). Other BOE identifiers, such as EU acts published in the
DOUE (`DOUE-L-2016-80807` for the GDPR), are read from their document page and
keep the originally published wording. To find an identifier, search the
consolidated-legislation API by title:

```bash
curl -s -G -H "Accept: application/json" \
  --data-urlencode 'query={"query":{"query_string":{"query":"titulo:(General de Subvenciones)"}}}' \
  https://www.boe.es/datosabiertos/api/legislacion-consolidada
```

Content without an official text (ofimática, Agenda 2030...) has no source file:
its unit `fuentes` names the product or document, and its questions have no `cita`.

Unit id prefixes (one prefix per subject; never reuse one). `ps` is reserved for
psicotécnicos.

## Verbal psicotécnicos

Numeric and administrative psicotécnicos are generated from a seed
(`app/js/core/psico-numeric.js`, `psico-admin.js`, `psico-tables.js`), in the formats
of the INAP C2 exams. Retired formats stay in `psico-legacy.js` because saved tests
regenerate them; never change that file. Verbal ones (sinónimos, antónimos,
definiciones, analogías, ortografía, palabra intrusa) come from the hand-written bank
`app/js/core/verbal-bank.js`; its header gives the format (`palabra`, `definicion` or
`enunciado` items). The
bank is append only: saved tests refer to items by id, so never delete an item or
reuse an id. A wrong item is corrected in place, keeping its id; saved results then
show the corrected version.
Check every word against a Spanish dictionary, and make sure no distractor is also a
valid answer. `node --test tests/js/*.test.js` checks the format.

| Prefix | Folder | Subject |
|---|---|---|
| `ce` | constitucion | Constitución: structure, principles, rights, guarantees |
| `in` | instituciones | Tribunal Constitucional, reforma, Corona, Cortes, Defensor del Pueblo |
| `pj` | justicia | Poder Judicial |
| `go` | gobierno | Gobierno |
| `og` | organizacion | AGE, Comunidades Autónomas, Administración local |
| `ue` | ue | Unión Europea |
| `tr` | transparencia | Gobierno abierto, Agenda 2030, Ley 19/2013 |
| `pd` | datos | Protección de datos |
| `pa` | procedimiento | Fuentes, acto administrativo, procedimiento común |
| `rv` | recursos | Revisión, recursos, contencioso, responsabilidad, actividad administrativa |
| `fp`, `fd` | personal | Empleo público y funcionarios |
| `sl` | laboral | Personal laboral y Seguridad Social |
| `pr` | presupuesto | Presupuesto |
| `gp` | gasto | Ejecución del gasto, pagos, nóminas, control |
| `ct` | contratos | Contratos del sector público y subvenciones |
| `ig` | igualdad | Igualdad, violencia de género, LGTBI, discapacidad, dependencia |
| `of` | oficina | Atención al público, información, registro, archivo, e-Administración |
| `if` | informatica | Informática básica |
| `wi` | windows | Windows 11 and File Explorer |
| `wd` | word | Word 365 |
| `xl` | excel | Excel 365 |
| `ac` | access | Access 365 |
| `ol` | correo | Outlook 365, Teams, OneDrive |
| `nt` | internet | Internet, browsers, AI assistants |

## Unit file (`<id>.md`)

```markdown
---
id: ce-02                       # [checked] equals the file name; ^[a-z]{2,4}-\d{2}$
titulo: "Título preliminar: principios y valores superiores"
materia: constitucion           # [checked] equals the parent folder
minutos: 12                     # reading time, 5-15
fuentes:                        # [checked] at least one
  - norma: CE                   # key of a file in content/fuentes/ when one exists
    articulos: "1-9"
revisado: 2026-12-17            # date the text was checked against the source
---

Markdown body. Use `##` and `###` headings (never `#`), short paragraphs,
lists and tables. Quote the law literally when the exact wording matters
(plazos, mayorías, órganos) and cite the article: *(art. 1.3 CE)*.

> **Clave:** 3-6 bullet points that must be memorised.

> **Ojo:** typical exam traps (confusing articles, numbers, wording).
```

Leave a blank line before every list, also inside the boxes (`> **Clave:**`,
`>`, `> - …`); the build rejects list items that would render as plain text.

Rules:

- 600-1,200 words per unit: something a person reads in 10-15 minutes on a phone.
- Neutral, precise, no padding. Write for someone with ESO level.
- Never invent law: every legal statement comes from the source text.
- Prefer the literal wording for anything an exam can ask word by word.

## Questions file (`<id>.preguntas.yaml`)

A YAML list. Each item:

```yaml
- id: ce-02-q01                 # [checked] <unit id>-q<2 digits>, unique everywhere
  enunciado: "Según el artículo 1.3 de la Constitución, la forma política del Estado español es:"
  opciones:                     # [checked] exactly 4, non-empty, all different
    - "La Monarquía constitucional."
    - "La Monarquía parlamentaria."
    - "La Monarquía democrática."
    - "El Estado social y democrático de Derecho."
  correcta: 1                   # [checked] 0-based index of the right option
  explicacion: "El art. 1.3 CE dice literalmente que la forma política del Estado español es la Monarquía parlamentaria."
  fuente: "CE, art. 1.3"        # [checked] non-empty
  cita: "La forma política del Estado español es la Monarquía parlamentaria."
  dificultad: 1                 # [checked] 1 easy, 2 medium, 3 hard
```

- `cita` (optional but expected for legal questions): a **literal** fragment of
  the source that proves the right answer. **[checked]** When the unit's `norma`
  has a file in `content/fuentes/`, the build checks that the fragment appears in
  it (case, accents and spacing are normalised before comparing). Keep it short:
  one sentence or part of one.
- Options are shuffled when shown. Therefore **[checked]** no option may refer to
  other options ("todas las anteriores", "ninguna de las anteriores", "a y b son
  correctas"...).
- Exactly one option is right. Wrong options must be plausible: real numbers,
  real articles, real organs, wording close to the literal text.
- `explicacion` says why the right option is right and, when useful, why the most
  tempting wrong one is wrong.
- 10-15 questions per unit, mixing difficulty 1, 2 and 3.
- Do not copy questions from academies or commercial test books.

## Oposición file

See `content/oposiciones/age-c2-auxiliar.yaml`. Topic titles are copied literally
from the official call (convocatoria). `unidades` lists the unit ids that cover
each tema; an empty list means "content coming soon".

## Past exams (simulacro)

Real exams of earlier calls live in `content/examenes/<id>.yaml`, one file per sitting
(ordinary and extraordinary sittings are separate files). Questions, options and the
answer key are copied literally from the official booklet and the **definitive** key
(plantilla definitiva); never "fix" an official question. `tools/import_exam.py`
drafts a file from the text of both PDFs; every `REVISAR` value and every `revisar`
field it leaves must be resolved before the build accepts the file. Check its output
against the PDFs: it can merge two questions when a number has no space or dot after
it ("39.¿Cuál…", "5 En Excel…"), and it glues tables and page headers onto options.
If the booklet prints two identical options, keep them literal and explain it in a
`nota`.

```yaml
id: inap-c2-conv2025          # = file name: inap-<c1|c2>-<oepYYYY|convYYYY>[-extra]
oposicion: age-c2-auxiliar
titulo: Convocatoria 2025     # short label for the list
convocatoria: "Resolución de 18 de diciembre de 2025 (BOE-A-2025-26262)"
fecha: 2026-05-23             # day of the exam
minutos: 90                   # time of that exam, from its cover or its normas
modelo: A                     # booklet model transcribed
cuestionario: https://...     # official booklet PDF
plantilla: https://...        # official definitive key PDF
aviso: "..."                  # optional, shown before starting
contextos:                    # optional: material shared by several questions
  - id: t1
    titulo: Tabla para las preguntas 31 a 36
    tabla:                    # a table, cell by cell, as printed
      columnas: [Título, Editorial, Año]
      filas:
        - ["El faro", "Brisa", "1998"]
  - id: s1
    titulo: Supuesto I
    texto: |                  # or a Markdown text (supuesto statements)
      Doña ... presenta ...
partes:
  - id: p1                    # the part ids of the oposición's examen (p1, p2)
    nombre: Primera parte
    preguntas:
      - n: 1                  # number in the booklet, 1, 2, 3... in order
        enunciado: "..."
        opciones: ["...", "...", "...", "..."]
        correcta: 0           # 0-3 from the definitive key
        contexto: t1          # optional
        nota: "..."           # optional: why today's law would answer differently
      - n: 2
        enunciado: "..."
        opciones: [...]
        anulada: true         # annulled in the definitive key: no `correcta`
    reserva: [...]            # the reserve questions, same shape, n 1, 2, 3...
  - id: p2
    nombre: Segunda parte (supuesto práctico)
    supuestos:                # C1: two cases, the candidate answers one
      - nombre: Supuesto I
        contexto: s1
        preguntas: [...]
        reserva: [...]
      - nombre: Supuesto II
        contexto: s2
        preguntas: [...]
        reserva: [...]
```

In the simulacro, annulled questions are left out and the first reserve questions
take their places, as the tribunal does. Scores use the oposición's `examen` (parts,
maximum, minimum, penalty) and the exam's own `minutos`.

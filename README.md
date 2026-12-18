# prepara-oposiciones

A study app for Spanish civil-service exams (*oposiciones*). It works on mobile and
desktop, offline, and keeps progress on the device. The current MVP covers the
2027 calls of the **Administración General del Estado (AGE)**, open access (*turno
libre*):

| Oposición | Subgroup | Syllabus | Content so far |
|---|---|---|---|
| Cuerpo General Auxiliar (Auxiliar Administrativo) | C2 | 28 temas | All temas, psicotécnicos |
| Cuerpo General Administrativo (Administrativo) | C1 | 45 temas | All temas, past supuestos prácticos |

Syllabi are copied literally from the official call (BOE-A-2026-24839). A tema with
no content would show as *Próximamente*.

## What it does

- **Onboarding**: choose the oposición (grouped by organismo); its whole syllabus is downloaded once.
- **Hoy**: daily review of due questions (Leitner boxes, 1/3/7/14/30 days), the next
  short unit to read, and a 5-question mini-test (70 % completes the unit).
- **Temario**: official syllabus with per-tema progress; units in Markdown. Each tema
  has a printable version (all its units, optionally its questions with the answers
  at the end) that the browser prints or saves as PDF, named after the tema. The print
  layout saves paper: compact type, units run on, questions and answers in two
  columns, page numbers.
- **Tests**:
  - corrected after each answer: *por tema* (one or several temas or whole bloques,
    optionally mixed with psicotécnicos), *temario ya estudiado* and *libre*. A
    question can be skipped: it comes back when the other questions are done;
  - every result offers **Repetir** (new questions from the same unit, temas or
    exam, even after passing) and a way back to the screen the test was started
    from; the menu keeps that section highlighted during the test;
  - psicotécnicos (C2) follow the formats of the INAP exams 2018-2025: table
    interpretation in blocks of six questions, series, equations, problems,
    incomplete operations, coding, alphabetical ordering, filing, and verbal
    questions (sinónimos, antónimos, definiciones, analogías, ortografía, palabra
    intrusa) from a reviewed bank. The exam mix copies the last three exams;
  - corrected at the end: *ensayo de examen*, in the real format with questions from
    the whole syllabus, always the full official time, and the real penalty for
    wrong answers (for C1, the supuesto práctico is a random one from a past exam);
  - *simulacro de examen real*: the official INAP exams of earlier calls, literal,
    with their own time and definitive answer key; annulled questions are replaced
    by the reserve ones, as the tribunal does. Their answers never enter the
    review boxes.
- **Progreso**: % studied and % mastered, per-tema bars, exam-score chart with reference
  lines (e.g. last post awarded in Galicia), history.
- **Ajustes**: exam date, daily goal, font size, theme, `.ics` daily reminder,
  backup export/import (JSON, merged per item, never overwritten), syllabus storage
  and updates, and a full reset protected by typing `BORRAR`.

When an oposición is chosen, its whole syllabus (unit texts, questions and past exams,
a few MB of text) is downloaded into IndexedDB, so the app works offline from then
on. Each unit file is stored with its hash; on later visits the app compares hashes
with the published index and downloads only the files that changed. The saved index
switches to the new version only after all its files are stored.

Progress also lives in IndexedDB, per device. To move it between devices, export a
backup on one and import it on the other; imports merge.

## Stack

No framework and no bundler: vanilla ES modules, a hand-written service worker, and a
Python build that validates the content and writes a static site to `dist/`.

```
app/                 # the PWA shell (copied to dist/)
  js/core/           # pure logic: Leitner, selection, scoring, merge, psicotécnicos, storage
  js/views/          # screens
content/
  examenes/          # past official exams (INAP), one YAML per sitting
  fuentes/           # official source texts from the BOE consolidated API
  oposiciones/       # one YAML per oposición: syllabus, exam format, references
  unidades/<materia>/# study units (.md) and their questions (.preguntas.yaml)
build.py             # validate content + build dist/ (data JSON, versioned sw.js)
tests/               # pytest (build/content) and node:test (app logic)
tools/
  fetch_boe.py       # downloads a law's consolidated text into content/fuentes/
  fuentes.txt        # every source key with its BOE id
  map_units.py       # maps units to temas in the oposición YAMLs
  import_exam.py     # drafts a past exam from its booklet and answer key
  make_icons.py      # regenerates app/icons (needs Pillow)
```

Every change to the shell produces a new version hash: installed apps download it in
the background and show an "Actualizar" banner. Content updates are checked on every
start and from Ajustes, and only changed unit and exam files are downloaded.

How to write content: see [CONTENT_GUIDE.md](CONTENT_GUIDE.md). Every legal question
carries a literal `cita` that the build checks against the source text.

## Development

Requirements: Python 3.10+, Node 16.17+ (only for the JS tests).

```bash
python -m venv .venv
source .venv/bin/activate
pip install -r requirements-dev.txt

pytest -v                 # content and build tests (also validates all real content)
node --test tests/js/*.test.js  # app logic tests
python build.py --serve   # build and serve on http://localhost:8000
```

`python build.py --check` validates the content without writing anything.

## Deployment (GitHub Pages)

`.github/workflows/deploy.yml` runs the tests, builds `dist/` and publishes it with
GitHub Pages on every push to `main` or `master`.

One-time setup:

1. Create an empty **public** repository named `prepara-oposiciones` (Pages on a
   private repository needs a paid plan).
2. In the repository: **Settings → Pages → Build and deployment → Source: GitHub
   Actions**.
3. Push:

   ```bash
   git remote add origin git@github.com:<user>/prepara-oposiciones.git
   git push -u origin master
   ```

   With several GitHub accounts on one machine, use a dedicated SSH key and a host
   alias in `~/.ssh/config`:

   ```
   Host github-personal
     HostName github.com
     User git
     IdentityFile ~/.ssh/id_ed25519_github_personal
     IdentitiesOnly yes
   ```

   Then use `git@github-personal:<user>/prepara-oposiciones.git` as the remote.

The site is then served at `https://<user>.github.io/prepara-oposiciones/`.

## Disclaimer

This is not an official application. Content is written from the official texts
published in the BOE, but it may contain mistakes. The official call and the laws
themselves always prevail.

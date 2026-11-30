---
name: inpaas-import-layouts
description: Build and maintain inPaaS data import layouts (DATAIMP_LAYOUT / DATAIMP_LAYOUTFIELD) for CSV/TXT files — analyze a file, map its columns to an entity, simulate the platform importer to catch errors before importing, publish the layout, and create the import strategy source (onstart/onbeforevalidation/onrecord/afterset/onerror/onfinish) for conversions, lookups or manual persistence. Use whenever a request mentions layout de importação, carga/importação de arquivo, CSV, mapeamento de colunas para uma entidade, or an import strategy.
---

# inPaaS Import Layouts

A layout tells the existing importer
(`plusoftcrm.utils.businessdelegate.dataimportutils.importData`) how to read a
delimited file and write each line into one entity: one `DATAIMP_LAYOUTFIELD` per
file column, in order. Creating a layout never runs an import, creates logs or
touches the queue.

Full reference: `docs/import-layouts.md` in the shared knowledge base.

## Tool

`scripts/layout.js` (Node 18+). File paths are relative to the current folder;
`--root <project>` only locates `entities/` and the server config.

| Command | Use |
| --- | --- |
| `profile <file>` | Whole-file analysis: delimiter, qualifier, header, encoding (must be UTF-8), columns per line, per-column type/max length/empty %/uniqueness/examples, empty lines, unbalanced quotes, dates with time, thousands separators. |
| `map <file> --entity E --name "<Nome>" [--analysis col1,col2] [--out layout.json]` | Draft layout: header → physical column by name/alias/label (translations included), `G` for the rest, delimiter/qualifier/header/date mask/decimal separator; flags truncation, type mismatch, required columns without source, approximate matches, repeated analysis keys. |
| `simulate <layout.json\|"Nome"> --csv <file>` | Reproduces the importer line by line without importing: parser, actions, date masks as the importer transforms them, decimal separator, onlyNumbers, size checks, empty values, extra columns, empty lines, duplicate analysis keys. Shows sample insert/update objects and errors grouped with line numbers. Strategy logic is not simulated. |
| `get "<Nome>" [--out layout.json]` | Layout from the environment in the same JSON format (edit and republish). |
| `publish <layout.json> [--dry-run]` | Validates (entity, columns, actions, qualifier, strategy exists and exports `onrecord`) and publishes via `POST /api/vs-code/import-layouts/publish` (idempotent by name; fields replaced); checks id, count, order and actions afterwards. |
| `strategy <layout.json> --key <source.key> [--mode transform\|manual] [--create]` | Strategy template with all hooks and helpers (`toDate` with exact Java mask, `lookup` FK by code; manual mode with `to.columns` / `to.ignore`). `--create` creates the Business Delegate source in the **active module**, writes it (auto-publish) and sets `strategyKey` in the JSON. |

## Workflow

1. `profile` the real file (whole file, not a sample). Fix encoding (UTF-8)
   and structural problems first or plan them in the strategy.
2. `map … --out layout.json`; agree with the user on the layout name, target
   entity, analysis (business key) columns and anything approximate. The entity
   and its columns must exist (inpaas-entity-management).
3. Edit the JSON (actions, formats, onlyNumbers, ignored columns) and
   `simulate` until there are no errors you did not expect.
4. If needed, `strategy --key … --create` and implement the hooks; `simulate`
   again (base rules) and remember it does not run the strategy.
5. `publish --dry-run`, then `publish`. Running the actual import is the user's
   call through the platform screen.

## Importer rules to design around (current version)

- **Actions:** `I` written only on insert; `U` on insert **and** update (the
  update writes only `U` fields); `G` ignored. Without analysis fields every
  line is an insert.
- **Analysis:** fields marked form an AND filter on the main entity (raw value,
  only `onlyNumbers` applied); first match → update. Pick a reliable business
  key; repeated keys in the file update the same record.
- **Parsing:** values trimmed; last empty column dropped; a line with more
  columns than fields fails; empty lines become empty records; no line breaks
  inside quoted fields; the file must be UTF-8 (lines are re-read as
  ISO-8859-1→UTF-8).
- **Dates:** mask lowercased then `m`→`M` (`HH`→`hh`, `mm`→`MM`): date-only
  masks work; times don't — leave `format` empty and convert in `onrecord` with
  `toDate(value, 'dd/MM/yyyy HH:mm')`.
- **Numbers:** decimal separator replaced by `.`; thousands separators break —
  clean them in the strategy or the file. Leading zeros are lost in numeric
  columns.
- **Sizes:** text longer than the column fails the line (truncation).
- **CRM_PERSON:** phone area codes are cut to 3 characters.
- **Strategy hooks:** `onstart(import)`, `onbeforevalidation(columns,
  layoutfields, entity)` (may return new columns), `onrecord(to, import,
  lineNumber, toUpdate, haveRecord)` (keep `toUpdate` in sync for `U` fields),
  `afterset(to)`, `onerror(logError, import)`, `onfinish(log)`. Manual
  persistence: read `to.columns`, write yourself, set `to.ignore = true` and put
  the PK in `to[pk]` for the import log; throw to mark the line as error.

## Rules

- Layout name is the identity (`publish` updates the existing one; it refuses
  the same name for another entity) — confirm the name before publishing.
- Keep one field per file column, including ignored ones.
- Strategy sources are created only on request, in the plugin's active module
  (unless the user names another resource's module); never change
  `dataimportutils`.
- Never insert into `DATAIMP_*` tables by SQL and never create imports, logs or
  queue items to "test": use `simulate`.

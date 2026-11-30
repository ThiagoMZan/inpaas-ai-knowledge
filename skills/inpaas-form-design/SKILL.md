---
name: inpaas-form-design
description: Create or change the design (XML of fields and filters) of traditional inPaaS forms — layout rows/columns, inputs bound to entity columns, labels, buttons, widgets, modals, datatables, fixed filters — including product form strategies (`.strategy.*`/`.component.*`) and 1:1 detail sections such as extra Person data. Use whenever a request adds, moves, removes or changes fields in a form's `.xml`, builds a form from entity columns, creates a strategy section or modal, or asks to inspect, compare or validate a form design. Not for Vue/SFC forms, pure JS/CSS behavior changes or entity schema changes (use inpaas-entity-management).
---

# inPaaS Form Design

A traditional form lives in `forms/{key}/` as up to four independent
fragments named after the last key segment: `.html`, `.css`, `.js` and `.xml`
(design). The XML is `<design><fields>…</fields><filters>…</filters></design>`
and nothing else.

**Saving any fragment in `forms/` publishes the whole folder immediately**
(local auto-publish), and a present `<fields>`/`<filters>` section replaces the
remote one entirely. No confirmation is needed to publish forms, so validation
has to happen *before* the file is written.

Deep reference only when needed (shared knowledge base `inpaas-ai-knowledge`):
`docs/form-design.md` (contract, wizard, strategy, rendering) and
`docs/form-data-binding.md` (binding, save, master-detail, hooks).
Type/property catalog: `references/catalog.md` in this skill.

## Tool

`scripts/form.js` (Node 18+, no dependencies), run from the project root or
with `--root <project>`; remote checks use the kit's local server.

| Command | Use |
| --- | --- |
| `strategy <KEY>` | Extension map of a form: pattern, whether it calls `addForm`, hooks it forwards, `.strategy*`/`.component*` forms (fragments, roots, component targets), business sources and the hooks they export, plus alerts (hook not forwarded, component target missing or root, detail entity never loaded). Run it before any strategy work. Read-only SQL through the kit server. |
| `tree <KEY>` | Compact view of the field tree (type, name, #id, .class, binding, label, flags). Read this instead of the raw XML first. |
| `validate <KEY> [--file cand.xml] [--offline]` | Structure, types, catalog properties, unique names/ids, dependencies, `for`, modal frame, strategy section shape, filters enums; online: entity/column existence, label keys in `CORE_LABEL`, ids removed from the design but still used by the form JS. |
| `diff <KEY> [--file cand.xml] [--against old.xml]` | Field-level diff against the environment (or a file): added, removed, moved, changed props. |
| `generate fields --entity E --columns C1,C2\|all` | Wizard-standard rows (row → label column → input column) bound to the entity. |
| `generate section --entity E --columns … --master CRM_PERSON --widget-id wdg-… --title label.… [--hook]` | Navigable strategy section: `DIV.row#id > .col-xs-12 > WIDGET#id[title]`, hidden PK of the detail, master FK omitted, optional `beforeRender` for the 1:1 detail. |

Generate options: `--labels entity|wizard`, `--datetime date|datetime`,
`--textarea C1,C2`, `--prefix`, `--no-pk`. Entities are read from
`entities/{name}.entity.json` when present (unpublished models work), else from
the server.

## Workflow

1. **Locate.** The form must already exist in the Studio and be downloaded
   (`forms/{key}/`). A new form or strategy is created by the user or the
   kit command `inPaaS: New Form` with the active module — never implicitly.
2. **Understand.** `tree` the form; read its `.js` for selectors/events that
   depend on names and ids. For strategies, also read the base form tree.
3. **Write a candidate** outside `forms/` (scratch file), copying the current
   XML and changing only what is needed, or using `generate`.
4. **Check.** `validate <KEY> --file cand.xml` (fix every error) and
   `diff <KEY> --file cand.xml`; make sure the diff contains only the intended
   changes.
5. **Apply.** Write the candidate into `forms/{key}/{base}.xml` (this
   publishes). Then `diff <KEY>` should report no differences.
6. **Verify.** Open the form; if the old tree still renders, the instance form
   cache may hold it — the publish flow does not invalidate it.

## Rules

- **Preserve.** Keep names, ids, properties, bindings, `hardcode` and
  sections not related to the request. Never send `<fields/>` or `<filters/>`
  empty unless clearing is intended; omit a section to keep it untouched.
- **Names and ids** are the contract with JS, dependencies and strategies:
  unique, stable, lowercase with hyphens (`input-{entity}-{column}`,
  `lbl-…`, `row-…`, `col-…`). Renaming requires updating `depends-on`, `for`
  and the JS.
- **type** is the Java constant (`COMBOBOX_FK`, `DATATABLE_COLUMN`, `TAB_ITEM`,
  `HTMLEDITOR`, `FILELIST`, `FORM_INCLUDE`), never the Studio description.
- **Properties** come from the catalog; boolean ones use `Y`/`N`; label ones
  (`text`, `placeholder`, `title`, `help`) hold label keys. Custom attributes
  only as `data-*`. Don't invent properties by HTML analogy.
- **Structure in XML, behavior in JS.** Containers, labels, inputs, buttons and
  responsive layout are declared in the XML. JS handles events, validation and
  intrinsically dynamic content; for result lists declare only a stable
  container and build the DataTable in JS. Never assemble a screen with
  `append()`.
- **Fields from entity columns** follow the platform wizard (`generate`):
  row `row`; label column `col-xs-12 col-sm-6 col-md-3`; input column
  `col-xs-12 col-sm-6 col-md-5` (PK `col-xs-12 col-sm-3 col-md-2 col-lg-2`);
  FK → `COMBOBOX_FK` (`CORE_FILE` → `FILE`); ≤2-item boolean domain →
  `CHECKBOX`; default `$…` → `LABEL`; other domain → `COMBOBOX` (do not copy the
  domain into `hardcode`); text size -1 → `TEXTAREA`; else `TEXT` + `maxlength`.
  `DATE` → `format="fieldformat.date"`; `DATETIME` needs a decision (date vs
  date/time) from the column's meaning. PK `readonly=Y`; required column
  `required=Y`. Labels: `label.{entity}.{column}` (created by the entity
  skill); `--labels wizard` uses `label.id`, `label.inactive`,
  `label.{referenced_entity}`.
- **DataTables: always `plusoftcrm.libs.main.forms.dt`** (`$(container).dt(opts)`),
  never a hand-rolled DataTable — declare only a stable container in the XML; the
  libs are injected with `addFormLib` (strategies) or the pattern's `libs.forms`.
  Details in `docs/frontend-plugins.md`.
- **readonly, not disabled,** for fields that must still be saved: disabled
  inputs are not serialized.
- **Modal** = a separate registered form opened with `dynaform.modal(key, '',
  { onload })`, declaring `DIV.modal-dialog > .modal-content > .modal-header /
  .modal-body / .modal-footer` (footer may be empty). Filters in `DIV.row` +
  `col-xs-*`/`col-sm-*`, no `form-inline`. The parent listens to an event the
  modal emits; the modal knows nothing about the parent.

## Read-only fichas (ficha de atendimento)

Consultation screens follow the product ficha `plusoftcrm.ticket.forms.details`:
a v1 form whose **HTML is a full Mustache document** and whose pattern (Form
Business Delegate, type 3) prepares everything in `beforeRender`. Start from
`references/ficha-template.html` (same palette — `rgb(126,164,194)`,
`rgb(244,244,244)`, `rgb(64,101,123)`, `rgb(103,150,178)` — logo, section
chevron and print icon copied byte for byte, modernized CSS) and
`references/ficha-pattern.js`.

- The form points to the main entity (`id_objetobd`) so `/forms/{form}/{id}`
  delivers the PK in `data`; tolerate lower/upper case.
- Format dates in the pattern (`l10n.getFormatter('fieldformat.fulldatetime')`);
  lists as `java.util.ArrayList` of `TO`; empty state with a boolean +
  `{{^flag}}`; normalize `<br>` to `
` and render escaped in `white-space:
  pre-wrap`. No triple Mustache.
- XML keeps `<fields/>`; JS fragment neutral (no `dynaform.onload`).
- Open it in a popup like the product case list:
  `window.open('/forms/{form}/{id}?viewmode')`.
- Full procedure (create, link metadata, publish, verify): `docs/read-only-detail-forms.md`.
- New fragment files in a form folder are **not** auto-published — publish with
  `POST /__platform/publish?path=forms/{key}/{file}` and confirm remotely.

## Product forms and strategies

Strategy work (analysis, Person/Case sections, components, isolated business
sources, hooks, 1:1 detail loading) belongs to the **inpaas-form-strategy**
skill and `docs/form-strategy.md`. This skill supplies the XML pieces it uses:
`generate section`, `validate`, `diff` and `strategy <KEY>`.

- **Every WIDGET uses `class="widget-box widget-well"`** — the visual standard
  (`generate section` already does it; `validate` warns otherwise).
- Person-style navigable sections: `DIV.row` with stable `id` → `col-xs-12`
  → `WIDGET` with `id` and `title`.

## Never

- Edit a product base form or pattern to implement a customization (use
  inpaas-form-strategy).
- Write an unvalidated XML into `forms/` (it publishes at once).
- Remove or rename ids/names used by the JS without updating it.
- Build modals as `DIV`s inside the parent design, or screens via JS `append()`.

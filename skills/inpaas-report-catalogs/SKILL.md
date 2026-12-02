---
name: inpaas-report-catalogs
description: Build and change inPaaS Report Builder catalogs (REPORT_CATALOG / REPORT_CATALOGALIAS / REPORT_CATALOGFIELD) — add a table and its columns to a catalog, add new columns of a table already in it, FK description joins, labels/paths/types of catalog fields, duplicate a product catalog into a spec (espec) catalog, validate, diff and publish the catalog JSON through /api/reportbuilder/catalogs, and check which packer deployer ships it and which report views use a field. Use whenever a request mentions catálogo do report builder / relatório / rbuilder, "adicione a tabela X (ou os campos) no catálogo Y", catalog key `catalog.*`, or a catalog JSON.
---

# inPaaS Report Builder catalogs

A catalog is the model the Report Builder offers to users: a root entity, a
tree of joined tables (aliases) and the fields (columns) users can select,
filter, sort and group. Views (saved reports) reference fields **by key**.

Full reference: `docs/report-catalogs.md` in the shared knowledge base (model,
upload/execution internals, edge cases). This skill replaces reading it for
the usual tasks.

## Glossary (how requests are phrased)

| Term in the request | Meaning |
| --- | --- |
| catálogo (`catalog.*`) | `REPORT_CATALOG` + its alias tree; what the user picks when creating a report. |
| catálogo de produto / espec | Product catalog shipped by `plusoftcrm.*` deployers / project copy with its own key, kept in dev and shipped by the spec module's packer deployer. |
| tabela / entidade no catálogo, alias | A node of the tree (`REPORT_CATALOGALIAS`): table + SQL alias + join to its parent. |
| campo / coluna do catálogo | `REPORT_CATALOGFIELD`: column exposed to select/filter/sort/group, identified by its key. |
| grupo / pasta / caminho (path) | Where the field appears in the field picker (`path`, segments separated by `|`). |
| descrição da FK | Child alias joining the referenced table to show its text instead of the id. |
| visão / relatório | Saved report (`REPORT_VIEW`); references fields by key. |
| catálogo externo / oculto | `hidecatalog = Y` catalog plugged into another through `externalcatalogkey`. |
| publicar o catálogo / JSON do catálogo | `POST /api/reportbuilder/catalogs` with the full `/full` JSON (what the rbuilder forms and deployers do). |
| packer deployer | Source type 10 that packs (`fullCatalog`) and installs (`uploadCatalog`) catalogs with the module. |

## Tool

`scripts/catalog.js` (Node 22.5+, `shared/active-module.js`), run from the
project root with the project's local server running (`--server` if it is not
on 8080). Reads are SELECT/GET; the only write is
`POST /api/reportbuilder/catalogs`. Editing commands change the local working
copy `report-catalogs/{key}.json` (pulled automatically when missing) and
validate it; nothing reaches the environment until `publish`.

| Command | Use |
| --- | --- |
| `list [--all]` | Catalogs with entity, #aliases, #fields, #views (`--all` includes hidden external catalogs). |
| `show <catalog>` | Summary, packer deployers that ship it (marks PRODUTO), views, local file vs environment. |
| `pull <catalog> [--force]` | Download `/full` JSON to `report-catalogs/{key}.json` (refuses to overwrite a different local file). |
| `tree <catalog> [--fields] [--alias A] [--remote]` | Alias tree with joins; `--fields` lists key/label/path/type. |
| `entity <TABLE>` | Attributes, catalog type, PK, FK target, label existence, audit flags. |
| `add-table <catalog> --table T --parent ALIAS …` | New alias under ALIAS with join deduced from the FK (`--join-column`, `--join`), fields (`--fields`/`--exclude`), FK description child aliases (`--fk-desc COL=DESC`, `--no-fk-desc`), `--audit`, `--path`, `--alias`. |
| `add-fields <catalog> --alias A (--fields c1,c2 \| --all-new)` | Columns of a table already in the catalog (skips the join column to the parent). |
| `edit-field <catalog> --key K [--label --path --type --select/--filter/--sort/--group]` | Change one field. |
| `remove <catalog> (--keys … \| --alias A)` | Remove fields or an alias subtree; prints views/dashboards that use them. |
| `copy <catalog> --key <new> [--label …]` | Spec copy of a product catalog with every field key re-prefixed (hash-shortened when > 100 chars). |
| `validate <catalog> [--remote]` | Structural and environment checks (see Rules). Exit 1 on errors. |
| `diff <catalog>` | Local × environment: aliases/fields added, removed, changed + usage of removed keys. |
| `labels <catalog>` | Label keys used by the catalog that do not exist in `CORE_LABEL`. |
| `views <catalog> [--key fieldKey]` | Views of the catalog, or views/dashboards using a field key. |
| `publish <catalog> [--dry-run] [--allow-product] [--allow-removals]` | Validate, diff, backup (`report-catalogs/.backup/`), POST, re-download and verify. |

`<catalog>` is the key (`catalog.x`), the id, or a `.json` path.

## "Add table X to catalog Y" (main flow)

1. `show Y` — confirm Y is the **spec** catalog (not PRODUTO) and which
   deployer ships it. If only the product catalog exists, stop and propose
   `copy` (see Spec catalogs).
2. `entity X` — columns, FKs and label status. New CST tables normally have
   `label.{table}.{column}` labels from the entity skill; missing labels show
   as raw keys in the Report Builder.
3. `tree Y` — pick the parent alias (e.g. `CRM_CASE` for a 1:1 case detail
   table, `CASE_PERSON` for person data) and the path users expect.
4. `add-table Y --table X --parent ALIAS --dry-run`, review join, path,
   fields and FK descriptions with the user; run without `--dry-run`.
5. `diff Y`, then `publish Y` when the user asked for the change to be
   published (show the diff summary in the answer).
6. Remind that the change ships only through the spec module's packer
   deployer (`catalogs` list) — check with `show`.

For new columns of a table already in the catalog: `add-fields Y --alias A
--fields …` (or `--all-new`), then `diff`/`publish`.

## Conventions (generated by the CLI)

- Alias: table name; `{PARENT}_{TABLE}` when taken; FK description children
  `{ALIAS}_{COLUMN without ID_}`; uppercase, ≤ 50 chars, unique in the catalog.
- Join: `LEFT JOIN {TABLE} {ALIAS} ON ({ALIAS}.{FK} = {PARENT}.{PK})` (or the
  reverse when the parent holds the FK). The join column itself is not added
  as a field (the parent already exposes it).
- Field: key `{catalogKey}.{alias}.{column}` (lowercase, ≤ 100), label
  `label.{table}.{column}`, path = parent's most common path +
  ` | label.{table}` (segments separated by ` | `, label keys or text), type
  `N` number / `T` date / `G` everything else, select/filter/sort/group true.
- FK description: child alias joining the referenced table, field = its
  `DS_{SUFFIX}` (or single DS_ text column), label `label.{ref}.{column}`.
  Ambiguous → not added; pass `--fk-desc COL=DESC_COLUMN`.
- System columns (DT_CREATED, ID_USERCREATED, … not registered as entity
  attributes) need `campobdds` = column name; `--audit` adds created/updated
  date + user name (CRM_USER) with the generic labels `label.dt_created`, etc.

## Spec catalogs

Product catalogs (shipped by `plusoftcrm.*`/`inpaas.*` deployers) are
overwritten on product updates — never edit them (`publish` refuses without
`--allow-product`). A spec project keeps a **copy** in the dev environment:

1. `copy catalog.ticket.business --key catalog.{projeto}.ticket --label "…"` —
   field keys are globally unique per environment (execution resolves fields
   by key only), so every key gets the new prefix. Prefer short keys.
2. `publish` (creates it), then edit the copy as above.
3. The spec module's packer deployer ships it: `pack` exports the catalog
   from the dev database (`fullCatalog`) and `deploy` uploads it. With the
   libs helper:

```javascript
var args = {
  sourceKey: '{module}.packer.deployer',
  moduleKey: '{module}',
  catalogs: ['catalog.{projeto}.ticket']
};
scope.getFileName = function () { return args.moduleKey + '.data'; };
scope.pack = function (module) { return require('plusoftcrm.libs.main.packerdeployer').pack(module, args); };
scope.deploy = function (module, data) { require('plusoftcrm.libs.main.packerdeployer').deploy(module, data, args); };
```

Create/alter the deployer source only when the user asks (source rules of the
kit; module = plugin's active module).

## Rules

- Never write `REPORT_*` tables by SQL; only `publish` (`POST
  /api/reportbuilder/catalogs`). The upload deletes **all** aliases and fields
  of the catalog and reinserts them (new IDs) — always publish the complete
  JSON from `/full`, never a partial one.
- Field keys are the contract with saved views (`REPORT_VIEW.TX_STRUCTURE`
  stores `catalogFieldKey`). Renaming or removing a key breaks the views that
  use it: show `views --key`/`diff` impact and get explicit confirmation
  (`--allow-removals`). Changing label/path/type keeps views working.
- Validation errors block publish: missing entity (upload aborts after
  deleting aliases), field that is neither an entity attribute nor
  `campobdds` (upload drops it silently), duplicated alias/key, key used by
  another catalog, length limits, empty path, `hidecatalog` not `N`/`Y`,
  `restrictions` not a list. Warnings (odd joins, missing labels) are reported.
- `publish` keeps a backup of the environment version and re-downloads to
  verify; report any difference.
- Publishing a catalog is a data change in the environment: do it when the
  user asked to publish/apply; otherwise stop at the local file + `diff`.
- UI alternative: forms `plusoftcrm.libs.main.rbuilder.forms.list` / `.edit`
  (same POST). The edit form does not send `hidecatalog`.

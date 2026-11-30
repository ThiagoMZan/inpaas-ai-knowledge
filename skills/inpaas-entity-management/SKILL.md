---
name: inpaas-entity-management
description: Create or change inPaaS database entities (tables), fields/attributes, primary and foreign keys, indexes, domains and their labels/translations, and publish them through the local kit server. Use whenever an inPaaS project request creates a table/entity or adds, removes, renames or changes an entity field, reference, index, PK, domain or entity label, or asks to download, compare, validate or publish an `.entity.json`. Do not use for source-only or form-only edits.
---

# inPaaS Entity Management

Entities live locally as `entities/{entity-lowercase}.entity.json` in the
project. Publishing changes the database (DDL and metadata), so it is the only
step that needs the user's explicit confirmation. Sources and forms touched by
the request follow their normal flow.

Full contract and background, only when this file is not enough:
`docs/entity-management.md` and `docs/labels.md` in the shared knowledge base
(`inpaas-ai-knowledge`, sibling of the project folder).

## Tool

All remote work goes through `scripts/entity.js` in this skill folder
(Node 18+, no dependencies). Run it from the project root, or pass
`--root <project>`. It talks to the kit's local server
(`inpaas.serverUrl`, default `http://127.0.0.1:8080`); if it is down, ask the
user to start `start-local` — never call the remote environment directly.

| Command | What it does |
| --- | --- |
| `active-module` | Module selected in the plugin for this project (`id key title`). |
| `modules [filter]` | Lists modules: `id key title`. |
| `languages` | Environment locales (all are required in labels). |
| `exists <ENTITY>` | Checks whether the entity exists. |
| `get <ENTITY> [--force]` | Downloads model + labels (with translations) to `entities/`. Refuses to overwrite a local file that differs unless `--force`. |
| `diff <ENTITY\|file> [--module <id>]` | Markdown for the user: full structure (new) or diff (existing), labels to write, destructive changes, errors. |
| `validate <ENTITY\|file> [--module <id>]` | Same checks; exit code 1 on errors. |
| `publish <ENTITY\|file> [--module <id>] --confirmed [--allow-destructive]` | Validates, publishes, runs the environment refresh, downloads again and verifies. |
| `refresh` | `POST /api/instance/refresh` only. |

## Workflow

1. **Module.** Everything created (entity, attributes, labels) uses the module
   selected in the VS Code plugin for this project, unless the user explicitly
   names another resource's module. `active-module` reads it from the plugin's
   VS Code state (`shared/active-module.js`, read-only); `diff`, `validate` and
   `publish` use it by default when `--module` is omitted. Only if it cannot be
   read, ask the user. Never infer it from the entity name, a related entity or
   the subject.
2. **Current state.** `exists`, then `get` for an existing entity. A local file
   may contain unpublished work — read it as is; do not `get --force` unless
   the user asks or you must confirm divergence (say it overwrites the file).
3. **Name (new entity).** Decide product vs Espec and apply the
   [Naming](#naming) table. Propose the name and get approval; an exception to
   the convention needs explicit confirmation (record it in the project
   `AGENTS.md` when required).
4. **Edit the JSON** following the rules below.
5. **Show the change.** Run `diff`, fix every error, and present its output
   (structure or diff, labels with every translation, destructive items).
6. **Confirm.** Publish only after explicit confirmation of that exact content.
   Any later change to the model requires a new confirmation. Destructive items
   (field removal, rename, type change or size reduction, nullable → required,
   PK/FK changes, removals in collections) must be called out and explicitly
   approved; only then add `--allow-destructive`.
7. **Publish** with `publish … --confirmed`. It also refreshes the
   environment and re-downloads. Report the result and any divergence.
8. **Dependents.** If forms or sources bind or use the changed field, inspect
   them; change/publish them only if the request includes it.

## Naming

All physical names are uppercase; aliases and label keys lowercase. `validate`
and `diff` warn about anything new that breaks these rules (existing legacy
names are never renamed).

| Item | Rule | Example |
| --- | --- | --- |
| Espec table, independent | `CST_{DESCRICAO}` | `CST_DADOSLOJA` |
| Espec table, child of a product table | `CST_{PARENT_WITHOUT_PREFIX}_{DESCRICAO}` | `CRM_PERSON` → `CST_PERSON_NFL`; `CRM_CASE` → `CST_CASE_LOJAS` |
| Product table | domain prefix of the affected product (`CRM_`, `MKT_`, `DATA_`…); never on Espec tables just because they relate to product ones | `CRM_PERSONORIGIN` |
| Primary key | `ID_{TABLE}`, `Long`, alias `id`; constraint `XPK_{TABLE}` | `ID_CST_PERSON_NFL` |
| FK column | same name as the referenced PK | `ID_PERSON` |
| FK constraint | `FK_{REFERENCED}__{TABLE}_{COLUMN}`, alias = referenced concept | `FK_CRM_PERSON__CST_PERSON_NFL_ID_PERSON`, alias `person` |
| Index | `INDX_{TABLE}__{COLUMN}[_{COLUMN}…]`; FK of a 1:1 table saved by a form → `unique: false` | `INDX_CST_PERSON_NFL__ID_PERSON` |
| Text | `DS_` + `String`/`Unicode` with `size` | `DS_FAVORITETEAM` String(100) |
| Long text | `TX_` + `String` (large size or -1) | `TX_FOLLOWUP` |
| Flag / fixed options | `DO_` + `Char(1)` with domain; Y/N uses `label.boolean.yes` / `label.boolean.no` | `DO_LIKENFL` |
| Date / date-time | `DT_` + `Date` (no time) or `Datetime` | `DT_BORN` |
| Count / number | `NR_` + `Integer`/`Long` | `NR_EMPLOYEES` |
| Amount | `VL_` + `Numeric(size, scale)` | `VL_BILLINGAMOUNT` |
| Key / FK | `ID_` + `Long`/`Integer` (match the referenced PK type) | `ID_MARITALSTATUS` |
| Integration/corporate code | `DS_INTEGRATIONCODE`, alias `integrationcode` | — |
| Alias | lowercase column name without prefix | `DS_NICKNAME` → `nickname` |
| Entity label | `label.{table}` | `label.cst_person_nfl` |
| Column label | `label.{table}.{column}` | `label.cst_person_nfl.do_likenfl` |
| Domain option label | reuse `label.boolean.*` for Y/N; otherwise `label.{table}.{column}.{value}` — must exist in `CORE_LABEL` with translations (create via the labels API, `docs/labels.md`) before publishing; `validate` checks it | `label.crm_person.do_persontype.p` |

When the request does not make physical name, alias, size or requirement
obvious, copy an equivalent entity of the same project or ask for an example.

## Modeling rules

- **Whole collections.** `attributes` is always sent complete and replaces the
  current list — a partial list deletes fields. `references`, `indexes`,
  `queries` and `triggers` also replace the current list when present: keep
  the downloaded content, omit a collection only if the file never had it, and
  use `[]` only to clear it.
- **IDs.** Keep the downloaded `id` of the entity and of every existing
  attribute; new attributes have no `id`. Never copy IDs between entities.
- **New entity.** No `id`; `name` uppercase; `module` = active module; PK
  `ID_{ENTITY}` of type `Long` with `primaryKey: true`, `required: true`.
- **Follow the project.** Copy physical name, alias, type, size, `required`,
  `audit` and labels from an equivalent existing entity in the same project.
  Ask for an example when they cannot be inferred safely.
- **Types.** `String`→VARCHAR (size), `Unicode`→NVARCHAR (size), `Char`→CHAR(1),
  `Long`→BIGINT, `Integer`→INT, `Datetime`, `Date`, `Numeric` (size and scale),
  `Binary`→VARBINARY (size -1).
- **searchable** stays `false` unless full-text search is explicitly requested;
  it creates full-text infrastructure, not ordinary SQL filtering. Never on
  numeric types or load/history entities.
- **FKs and indexes** only when the business needs them. A 1:1 child saved by a
  form (e.g. of `CRM_PERSON`) has `ID_PERSON` BIGINT + FK + a **non-unique**
  index `INDX_{ENTITY}__ID_PERSON`: the platform's master-detail save inserts the
  new detail before deleting the old one, so a unique index breaks it. Removing
  an index from the JSON does not drop it from the database; change its
  properties instead (e.g. `unique` → `false`). Write references as
  `{ "name": "FK_{REFERENCED}__{TABLE}_{COLUMN}", "alias", "entity", "field", "fieldRef" }`;
  the downloaded form (`referenceEntity`, `fields[]`, `referenceFields[]`) is
  also accepted — one field each.
- **Queries** keep their SQL (`sql`/`query`); a query with key and empty SQL is
  rejected.

## Labels (mandatory)

Labels live in the JSON `labels` object, keyed in lowercase:
`label.{entity}` and `label.{entity}.{attribute}`.

```json
"label.cst_dadosloja.ds_nome": {
  "key": "label.cst_dadosloja.ds_nome",
  "text": "Nome",
  "translations": { "pt": "Nome", "en": "Name", "es": "Nombre", "fr": "Nom" },
  "pending": true
}
```

- New entity and every new attribute need a label; an existing label that is
  changed must be marked `pending: true`.
- Each of these needs `text` (not the key) and a translation for **every**
  locale returned by `languages` — otherwise the backend refuses the publish.
  Ask the user for the texts when they are not obvious; propose translations
  and show them in the confirmation.
- `CORE_LABEL` is global: if a key already exists with another meaning, show
  the current text and confirm before overwriting.
- The backend writes the labels after the entity, linked to `--module`, and
  ignores `title` (it sets `title` = key so the platform does not overwrite
  translations). Never write labels or metadata by SQL.

## Never

- Publish without the confirmation above, or with `--allow-destructive`
  without explicit approval of each destructive item.
- Repair `OBJETOBD`, `CAMPOBD`, labels, constraints or physical schema by SQL.
- Retry a failed publish with guessed payload variations. Capture the error,
  identify the failing layer (local server, `inpaas.studio.vscode.utils`
  adapter, entity service or schema) and fix the contract there.

---
name: inpaas-form-strategy
description: Extend inPaaS product forms (especially Person edit `plusoftcrm.person.forms.crm_ticket.crm_person.edit` and Case/Ocorrência edit `plusoftcrm.case.forms.crm_ticket.crm_case.edit`) through form strategies — new sections or tabs, extra fields stored in a 1:1 child table, components inserted before/after product fields, strategy JS/CSS, and business hooks (beforeRender/beforeSet/afterSet) — without touching the product form or pattern. Use whenever a request mentions form strategy, spec/customization of a product form, adding fields or a section to Person or Case, or analyzing which strategies/components/hooks a form has. Use with inpaas-entity-management (child table) and inpaas-form-design (XML details).
---

# inPaaS Form Strategy

Product forms are **read-only**. Customizations live in extension resources
discovered by the form key and applied by `plusoftcrm.libs.pattern.strategy`:

| Resource | Key | Role |
| --- | --- | --- |
| Strategy form (v1) | `{form}.strategy.{nomefuncional}` | Extra fields/sections (appended at the end of the form, key order), JS, CSS |
| Component form | `{form}.component.{nome}` | Root fields with `role=before.{name}` / `after.{name}` / `children`, or same name to replace |
| Isolated business source | same key as the strategy form | `beforeRender`, `beforeSet`, `afterSet` of the block |
| Base business strategy | `{form}.strategy` | Product/legacy; never put a block's code there |

One functional block = one strategy form + its isolated source, same key, in the
**module selected in the plugin** (unless the user names another resource's
module). Form name: `{Função Pai} | Strategy | {Nome da Função}`
(`Pessoa Edição`, `Ocorrência Edição`).

Full reference: `docs/form-strategy.md` in the shared knowledge base
(mechanism, Person and Case sections/ids/JS, recipe, save details).

## Tool

`scripts/strategy.js` (Node 18+; uses `inpaas-form-design/scripts/form.js` and
`shared/active-module.js`). Run from the project root.

| Command | Use |
| --- | --- |
| `analyze <FORM>` | Pattern, `addForm`, forwarded hooks, existing strategy/component forms and sources, alerts. Always first. |
| `create <FORM> --name <nomefuncional> --function "<Nome>" [--entity E --columns C1,C2\|all] [--master M] [--title label.key] [--with-beforeset] [--record <id>] [--dry-run]` | Creates (or reuses) the strategy form and isolated source in the active module, generates/validates/publishes the section (`DIV.row` → `col-xs-12` → `WIDGET.widget-box.widget-well` with id/title, hidden detail PK, no master FK field), writes the `beforeRender` that loads the 1:1 detail, waits for publication and checks. `--record` renders an existing record to confirm the section. `--parent "<Função Pai>"` for forms other than Person/Case. |

Sources/forms publish without confirmation; the entity (database) does not —
create and publish the child table first with inpaas-entity-management.

## Workflow: section with its own table (most common)

1. `analyze <FORM>` — pattern must use the lib, call `addForm` and forward
   `beforeRender` (and `beforeSet`/`afterSet` if the block needs them).
2. Child table via inpaas-entity-management: `CST_{PAI_SEM_PREFIXO}_{DESCRICAO}`,
   PK `ID_{TABELA}`, FK to the master (`ID_PERSON`/`ID_CASE`) + **non-unique** index,
   labels with all translations; show the structure and wait for confirmation.
3. `create <FORM> --name … --function … --entity … --dry-run`, review, then run
   without `--dry-run` (add `--record <id>` to verify rendering).
4. Ask the user to save twice on a real record (or do it on a test record they
   name) and confirm one row per master in the table.

`beforeRender` loading the detail (with its PK) is the standard; the platform's
master-detail save does the rest. Saving twice without reloading (Person never
reloads an existing record; Case only reloads new ones) inserts a new detail and
deletes the old one — accepted platform flow, which is why the FK index must not
be unique. `--with-beforeset` (keeps the detail PK between saves) is only for
blocks that really need a stable PK.

## Rules

- Never edit the product form, its JS or its pattern; if no extension point
  fits, explain the limitation.
- `args`: `beforeRender {renderContext, data}`, `beforeSet {form, data, id}`,
  `afterSet {form, data}`. Export hooks as own properties
  (`return { beforeRender: beforeRender }`). `afterRender`, `afterGet` and
  delete hooks never reach the source. Start `beforeRender` with
  `if (args.renderContext.getFormField()) return;`.
- In `beforeSet`, the detail rows are in `data.get('children')`
  (`Map<entityId, List<TO>>`, column keys case-insensitive). Child with PK →
  update; without PK → insert; db rows not sent → deleted.
- A checkbox bound to a Y/N column always posts a value, so every master save
  creates the detail row; use a combo with empty option when the row must only
  exist after the user fills the section.
- Components: target stable inner names from the Person/Case tables in the doc,
  never root fields or generated names (`f12345-t…`); a missing target is
  silently ignored.
- **Grids: always `plusoftcrm.libs.main.forms.dt`.** Register libs at the top of
  the isolated source with `src.storage().addFormLib('plusoftcrm.libs.main.forms.<lib>')`
  (never `$.getScript`): Person already has `dynaform`, `omni`, `select2`; a
  `dt` grid also needs `blockui` and `datatable-data-render-datetime`. Data comes
  from a dedicated service source via `/api/eai-services/{key}/{method}`
  (DataTables server-side contract, mandatory filter by the form record, order
  whitelist, `row_id` for row actions); column titles are translated in
  `beforeRender` and handed to the JS by a `HIDDEN`. Default
  `window.omni.language` to `{ lang: 'pt-', value: 'Portuguese-Brasil' }` when
  absent (the `dt` reads it). See `docs/frontend-plugins.md`.
- After creating labels through the API, run the environment refresh before
  checking the rendered form (otherwise keys show untranslated).
- Strategy JS: `dynaform.onload(function (scope) {...})`, handlers delegated on
  the scope, `DynaAjaxRoute.before('{form}').use(fn)` to intercept the base save
  (needs `plusoftcrm.libs.main.forms.dynaformajax` registered with
  `src.storage().addFormLib(...)` at the top of the source). In modal opening the
  strategy CSS and `libs.forms` are not injected.
- Server data for the JS: a `HIDDEN` in the strategy XML whose `value` is set in
  `beforeRender`; unbound strategy fields are posted and readable in `beforeSet`
  via `scriptContext.getRequest().getParameter(name)`.
- Create resources with UTF-8 HTTP bodies (the script does); `curl` in Git Bash
  breaks accents.

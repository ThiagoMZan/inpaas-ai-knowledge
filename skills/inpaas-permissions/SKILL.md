---
name: inpaas-permissions
description: Create, edit and use inPaaS access permissions (CORE_PERMISSION keys with view/insert/update/delete/execute, granted to user groups in PERMISSIONRULE) — protect a form or menu with a permission (the form's permission option), check a permission in Nashorn sources (backend), in form/strategy JavaScript (frontend), grant or revoke operations for a user group, and explain why a user can or cannot access something. Use whenever a request mentions permissão/permission, acesso, perfil/grupo de usuário, restricting a call center rule, an admin form or a button by permission.
---

# inPaaS Permissions

A permission is a global key in `CORE_PERMISSION` (module, group, label and the
operations it **offers**: view, insert, update, delete, execute). Users get it
through their groups (`PERMISSIONRULE`: `G` grant). Forms
(`FORMULARIO.ID_PERMISSION`), menus and forms v2 point to it.

> **Product bug:** the platform check (`inpaas.core.util.permission`, form/menu
> protection, `/api/iam/my-profile/permissions/{key}`) returns **true for every
> operation when the key does not exist**. Never reference a key before
> confirming it exists (`show`), and prefer the lib
> `plusoftcrm.libs.main.permission` in code (missing key → false).

Full reference: `docs/permissions.md` in the shared knowledge base.

## Tool

`scripts/permission.js` (Node 18+, `shared/active-module.js`), from the project
root. Reads are SELECT; writes go through the Studio/IAM API. Use `--dry-run`
first and show its output; create/edit/link/grant only when the user asks and
always report before/after.

| Command | Use |
| --- | --- |
| `list [--module id\|key]` | Module permissions (default: active module): offered ops, group, label, #forms, #grants. |
| `show <KEY>` | Definition, labels with translations, protected forms, menus, grants per group, sources and form JS that use the key; says when the key does not exist. |
| `groups` | User groups (`id key name`). |
| `check <KEY>` | Current user's map (platform semantics) + existence warning. |
| `create <KEY> --types … --label <label.key> --group <group label key> [--text … --en … --es … --fr …] [--forms k1,k2]` | New permission in the **active module**. |
| `edit <KEY> [--label … --text …] [--group …] [--types …] [--comment …] [--inactive true\|false]` | Changes the definition **keeping the linked forms**; warns when operations stop being offered. |
| `link-forms <KEY> --forms k1,k2` | Protects forms (adds to the current list). |
| `grant <KEY> --group <key\|id> --types … [--revoke]` | Grants/revokes only those ops for one group, keeping the rest. |
| `snippet <KEY>` | Ready code for backend, form JS and strategy frontend with this key. |

## Create

1. `list` to reuse the module's group and naming; propose the key, label (all
   translations), group and the minimal operations; `create … --dry-run`; create.
2. Key `{module.key}.permission.{recurso}` — table name for CRUD screens
   (`…permission.cst_person_nfl`), action name for one-off actions
   (`…permission.lot.caseconclusion`). `--allow-prefix` only for an approved
   exception.
3. Label `label.{tabela}` / `label.{tabela}.list` (created with translations if
   missing); group a label key of the module (`{module}.permission.adm`
   cadastros, `.operational` operação, `.manager` gestão).
4. Operations: CRUD screens view/insert/update/delete; actions execute only.
5. Everything in the plugin's active module unless the user names another
   resource's module.

## Edit

- Use `edit` (never the VS Code permission editor
  `inpaas.devstudio.permission-vs-code.main`, which sends `forms: []` on PUT and
  unlinks every form — known plugin issue).
- Removing an offered operation denies it everywhere (forms, grants, code).
- Inactivating keeps the key; code that checks it keeps working per the
  semantics below.

## Use

**Form (screen protection — the form's permission option):**
`link-forms <KEY> --forms <formKey>`. The platform then requires VIEW to open,
INSERT to save a new record, UPDATE to save an existing one, DELETE to delete;
menus follow the item's permission. A form is linked to one permission
(linking moves it).

**Form JavaScript:** the rendered `<form>` (the `scope` of `dynaform.onload`)
has `data-permission-{op}="true"` only for the operations the user has on the
form's permission (all of them when the form has none):

```javascript
var canDelete = localScope.is('[data-permission-delete]');
```

**Backend (Nashorn) — default:**

```javascript
var permissions = require('plusoftcrm.libs.main.permission').mapPermissions('{KEY}');
if (!permissions['execute']) { /* deny: throw UserException or skip the action */ }
```

`mapPermissions(key, idUser)` checks another user; members of
`usergroup.admin` get everything (pass `doRestrict='Y'` to ignore that).
`require('inpaas.core.util.permission').canExecute(key)` (or
`plusoftcrm.utils.pattern.businessdelegate.permission.hasExecute`) follows the
form/ROOT rules — only with a key confirmed by `show`.

**Frontend with another key (strategy/button):** compute on the server and
hand it to the JS — strategy `HIDDEN` filled in the isolated source's
`beforeRender` from the lib (`snippet` prints both sides; convert the
`java.util.Map` to a JS object before `JSON.stringify`). `GET
/api/iam/my-profile/permissions/{key}` also works but has the product bug.
Frontend checks only show/hide; enforce the rule in the backend too.

## Rules

- Never write `CORE_PERMISSION`, `PERMISSIONRULE` or `FORMULARIO.ID_PERMISSION`
  by SQL.
- `forms` in `PUT /api/iam/permissions/{id}` is authoritative (`[]` unlinks all);
  the script always sends the full list.
- `POST /api/iam/permission-rules` rewrites the five ops of each rule sent; a
  rule without any `G` is deleted. Do not use `D` (the lib treats any value as
  allow; the platform ignores it when another group grants).
- ROOT and `usergroup.admin` always pass: validate access with a regular user.

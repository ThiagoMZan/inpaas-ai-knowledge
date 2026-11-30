# Permissões

Controle de acesso por chave usado em forms, menus e regras de negócio (call
center e telas administrativas). Levantado no código da plataforma 2.7.67 e no
produto plusoftcrm; a skill `inpaas-permissions` automatiza consulta, criação,
vínculo e concessão.

## Modelo

| Tabela | Papel |
| --- | --- |
| `CORE_PERMISSION` | Definição: `ID_PERMISSION`, `ID_MODULE`, `DS_KEY` (única e global), `DS_GROUP`, `DS_LABELKEY`, `DS_COMMENT`, `DO_INACTIVE` e as flags `DO_VIEW`, `DO_INSERT`, `DO_UPDATE`, `DO_DELETE`, `DO_EXECUTE` — quais operações a permissão **oferece** (`Y`/`N`). |
| `PERMISSIONRULE` | Concessão a um grupo de usuários: `ID_PERMISSION`, `ID_USERGROUP` e `DO_VIEW`… `DO_EXECUTE` com `G` (concede), `D` (nega) ou vazio (herda). |
| `CORE_USERGROUP` / `CORE_USERGROUP_USERS` | Grupos e seus usuários. |
| `FORMULARIO.ID_PERMISSION`, `MENU.ID_PERMISSION`, `CORE_FORMV2.ID_PERMISSION` | Recursos protegidos pela permissão. |

Padrões observados no produto:

- chave `{chave do módulo}.permission.{recurso}` (240 de 303 permissões do
  ambiente de referência; algumas usam a chave do app). O recurso costuma ser a
  tabela (`crm_casefollowup`) ou a ação (`lot.caseconclusion`);
- `DS_GROUP` é uma chave de label que agrupa a tela de concessão:
  `{módulo}.permission.adm` (cadastros), `.operational` (operação),
  `.manager` (gestão). Texto literal ("Administrativo") também ocorre, sem
  tradução;
- `DS_LABELKEY` = `label.{tabela}` ou `label.{tabela}.list`;
- cadastros marcam `VIEW/INSERT/UPDATE/DELETE`; ações pontuais usam só
  `EXECUTE`; marcar apenas o que faz sentido.

## Como é verificada

### Plataforma

`PermissionRuleBusinessDelegate` (Nashorn: `require('inpaas.core.util.permission')`;
atalho do produto: `plusoftcrm.utils.pattern.businessdelegate.permission` com
`hasView/hasInsert/hasUpdate/hasDelete/hasExecute/userHasPermission`):

- `canView(key)`, `canInsert`, `canUpdate`, `canDelete`, `canExecute`,
  `hasPermission(type, key)`, `mapPermissions(key)`;
- sem usuário: nega; grupo ROOT: libera tudo;
- demais: libera se **qualquer** grupo do usuário tiver `G`; `D` não bloqueia o
  `G` de outro grupo (na prática equivale a vazio);
- ⚠ **bug do produto: chave inexistente libera tudo** (`permissionId` nulo →
  padrão `true`, também na rota `my-profile`). Sempre confirmar que a chave
  existe antes de referenciá-la e preferir a lib em código;
- é o que protege forms: `FormController` exige `VIEW` para abrir, `INSERT`
  para salvar registro novo, `UPDATE` com record id e `DELETE` para excluir;
  menus seguem a permissão do item.

REST para o frontend (usuário logado): `GET /api/iam/my-profile/permissions/{key}`
→ `{ view, insert, update, delete, execute }`, com a mesma semântica (chave
inexistente → tudo `true`).

### Lib do produto `plusoftcrm.libs.main.permission`

`mapPermissions(key, idUser, doRestrict)` → `java.util.LinkedHashMap` com
`view`, `insert`, `update`, `delete`, `execute`:

- chave inexistente: **nega tudo** (oposto da plataforma);
- `idUser` opcional (padrão: usuário logado) — permite verificar outro usuário;
- membro ativo do grupo `usergroup.admin` recebe tudo, exceto com
  `doRestrict = 'Y'`;
- demais: `MAX(DO_*)` das regras dos grupos do usuário; **qualquer valor
  preenchido libera, inclusive `D`**; não considera `DO_INACTIVE` nem as
  operações oferecidas pela permissão.

Uso típico em sources (`src.require` com alias):

```javascript
var permissions = require('plusoftcrm.libs.main.permission')
  .mapPermissions('plusoftcrm.whatsapp.permission.partneraccounts');
if (!permissions['insert']) { /* esconder ou bloquear */ }
```

### No JavaScript do form

Os templates `page.html` e `ajax.html` renderizam o `<form>` com
`data-permission-{operação}="true"` somente para as operações que o usuário
tem na permissão vinculada ao form (todas, quando o form não tem permissão). O
`scope` de `dynaform.onload` é esse `<form>`; templates de lista do produto
(`plusoftcrm.libs.main.forms.crud.list.template`, `.dt`, `.omni`) usam:

```javascript
var canUpdate = localScope.is('[data-permission-update]');
```

Para outra chave (botão de strategy, ação), calcular no servidor com a lib e
entregar ao JS por um `HIDDEN` da strategy preenchido no `beforeRender`
(converter o `java.util.Map` em objeto JS antes de `JSON.stringify`). A rota
`/api/iam/my-profile/permissions/{key}` também serve, com o bug acima.

Escolha: para proteger telas, usar o vínculo do form (plataforma). Em regras de
negócio, preferir a lib quando o comportamento seguro para chave inexistente
(negar) importar, ou quando for preciso verificar outro usuário; usar a
plataforma quando a regra deve seguir exatamente a proteção do form/ROOT.
Verificar no servidor; no frontend, a checagem serve só para esconder/mostrar.

## API (Studio/IAM, via servidor local)

| Operação | Rota |
| --- | --- |
| Listar por módulo | `GET /api/iam/permissions?module={id}` |
| Detalhe (com forms) | `GET /api/iam/permissions/{id}` → `{ id, moduleId, key, inactive, group, label, comment, types{view…}, forms[{id,key,title,module}] }` |
| Criar | `POST /api/iam/permissions` (recusa chave duplicada) |
| Atualizar | `PUT /api/iam/permissions/{id}` |
| Remover | `DELETE /api/iam/permissions/{id}` |
| Mapa do usuário logado | `GET /api/iam/my-profile/permissions/{key ou id}` |
| Grupos | `GET /api/iam/permissions/usergroups` |
| Concessões de um grupo | `GET /api/iam/permission-rules?usergroup={id}` → `modules[].groups{nome: [{id, rule, key, name, view…}]}` |
| Gravar concessões | `POST /api/iam/permission-rules` com `{ id: {usergroup}, modules: [{ groups: { qualquer: [{ id: {permission}, rule: {id ou null}, view, insert, update, delete, execute }] } }] }` |

Cuidados:

- ⚠ **`forms` no `PUT` é autoritativo**: a lista substitui os vínculos; `[]`
  desvincula todos os forms da permissão. Omitir `forms` preserva; para incluir
  um form, enviar a lista atual mais o novo. O editor
  `inpaas.devstudio.permission-vs-code.main` envia `forms: []` também no `PUT`
  (pendência do plugin);
- vincular um form a outra permissão o move (um form tem uma permissão);
- no `POST permission-rules`, cada item regrava as cinco operações daquela
  regra (`true` → `G`, ausente/`false` → vazio); uma regra sem nenhum `G` é
  excluída. Partir do estado atual e alterar só o pedido;
- labels da permissão (`label`) e do grupo (chave) devem existir em
  `CORE_LABEL` com traduções, no módulo ativo (ver `labels.md`).

## Criação pelo agente

Sob pedido do usuário e no módulo ativo do plugin (salvo indicação explícita de
outro módulo): chave `{módulo}.permission.{recurso}`, label e grupo com
traduções, operações estritamente necessárias, forms vinculados sem desvincular
os atuais. Conceder a grupos apenas quando pedido, informando o antes/depois.
Depois, conferir com `permission.js show` e, se possível, com um usuário comum
(ROOT e `usergroup.admin` sempre recebem tudo).

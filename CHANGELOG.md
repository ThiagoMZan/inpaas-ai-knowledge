# Changelog

## Unreleased

- Skill `inpaas-project-tracking` e doc `project-tracking.md`: cada projeto
  vira um repositório git (`.gitignore` de credenciais e sessão,
  `.gitattributes` `* -text` para o git não reescrever bytes e disparar
  publicação), Playwright MCP por projeto (`.mcp.json` com a sessão de
  `tests/.auth/user.json`), `@playwright/test` com login pelas credenciais do
  `start-local`, fluxo de verificação e teste por alteração, e commit somente
  quando o usuário pedir, com a alteração e os testes juntos. CLI
  `scripts/project.js` (init, check, status, summary, auth).
- Skill `inpaas-report-catalogs` e doc `report-catalogs.md`: modelo dos
  catálogos do Report Builder, funcionamento do upload (exclui e reinsere
  aliases/campos) e da execução (campos resolvidos só pela key), convenções,
  catálogos espec com packer deployer, e CLI `scripts/catalog.js` (pull, tree,
  entity, add-table, add-fields, edit-field, remove, copy, validate, diff,
  labels, views, publish com backup e conferência).
- Base de conhecimento separada do `inpaas-dev-kit` para manutenção
  colaborativa.
- Documentado o padrão de modal declarativo em Form Design e o binding de
  detalhe 1:1 com carregamento em `beforeRender` e save padrão do form.
- Reforçada a separação entre estrutura declarada no XML, DataTables dinâmicos
  e modais em forms independentes abertos por `dynaform.modal`.
- Documentado que cada bloco funcional de uma form strategy deve usar form
  próprio, com chave `.strategy.{nomefuncional}` e nome
  `{Função Pai} | Strategy | {Nome da Função}`.
- Entities: publicação exige apresentar a estrutura completa (entity nova) ou
  o diff (entity existente) e obter confirmação explícita do usuário.
- Entities: labels com traduções passam a ficar no objeto `labels` do JSON
  local. O download as lê de `CORE_LABEL` (com `TX_TRANSLATIONS`); a
  publicação as grava pelo backend, vinculadas ao módulo ativo, e recusa
  entity/atributo novo ou label pendente sem tradução em todos os idiomas.
  Após publicar, executar `POST /api/instance/refresh` antes do download de
  conferência.
- Entities: documentada a cadeia real de publicação (JSON local →
  `inpaas.studio.vscode.utils` → `inpaas.devstudio.service.entitymanagement` →
  `inpaas.core.entity.admin`). A conversão do JSON para o contrato da
  plataforma pertence ao backend Nashorn.
- `platform.md` e `form-data-binding.md`: removidas referências ao "XML de
  entity" e à inexistência de publicação; nomes de comandos padronizados em
  inglês com prefixo `inPaaS:`.
- Skill `inpaas-entity-management` ampliada: fluxo com módulo ativo,
  confirmação por estrutura/diff, labels obrigatórias com traduções, refresh e
  conferência. Inclui o CLI `scripts/entity.js` (download, validação, diff,
  publicação com refresh e verificação). Instalação por
  `inpaas-dev-kit/scripts/install-ai-skills.ps1`.
- Skill `inpaas-form-design`: fluxo de design com validação antes de salvar
  (salvar publica), CLI `scripts/form.js` (tree, validate, diff, generate de
  campos no padrão do wizard e de seções strategy 1:1) e catálogo de tipos e
  propriedades extraído de `FormFieldType` e `CoreProperties`.
- `form-design.md`: corrigida a referência a `ORIGIN.md`, que fica no
  `inpaas-dev-kit`.
- Form strategy verificado no código de `plusoftcrm.libs.pattern.strategy` e dos
  patterns: hooks encaminhados variam por pattern (o de ticket edit encaminha
  também `beforeSet`), `LIKE` sem ponto após `.strategy`/`.component`,
  raízes de strategy acrescentadas ao fim, component sem pai falha, `args`
  por hook, regras do source de negócio, `DynaAjaxRoute` no frontend e risco
  com cache de forms. Novo comando `form.js strategy {formKey}`.
- Padrão visual: todo `WIDGET` usa `class="widget-box widget-well"`
  (`form-design.md`, skill `inpaas-form-design`: gerado por `generate
  section` e verificado por `validate`).
- Novo `docs/form-strategy.md`: conteúdo de strategy movido de
  `form-design.md`, com os forms de Pessoa e Ocorrência (pattern, hooks, seções,
  ids, comportamento após salvar), source isolado por bloco, receita da seção
  1:1 e o caso de save sem recarregar (PK do detalhe no `beforeSet`).
- Nova skill `inpaas-form-strategy` com `scripts/strategy.js` (`analyze`,
  `create`), validada com a seção NFL de Pessoa.
- Helper `skills/shared/active-module.js`: lê o módulo selecionado no plugin a
  partir do estado do VS Code; `entity.js` e `strategy.js` o usam por padrão.
- Tabelas 1:1 gravadas pelo save mestre-detalhe usam índice **não único** na FK:
  a plataforma insere o novo detalhe antes de excluir o anterior. Remover um
  índice do JSON não o exclui do banco; alterar a propriedade. `entity.js diff`
  passa a mostrar alterações em índices, referências e queries.
- Skill `inpaas-entity-management`: tabela completa de nomes (tabela, PK, FK,
  índice, prefixos `ID_`/`DS_`/`TX_`/`DO_`/`DT_`/`NR_`/`VL_`, alias, labels e
  labels de domínio) e avisos de convenção no `validate`/`diff`; labels de
  opções de domínio inexistentes bloqueiam a publicação.
- `inpaas-dev-kit/AGENTS.md`: limites de atuação alinhados ao `platform.md`
  (criação sob pedido pelas APIs do Studio, módulo ativo do plugin,
  confirmação apenas para entities).
- Novo `docs/permissions.md` e skill `inpaas-permissions` (`scripts/permission.js`:
  list, show, groups, check, create, link-forms, grant): modelo `CORE_PERMISSION`/
  `PERMISSIONRULE`, semânticas da plataforma (chave inexistente libera) e da lib
  `plusoftcrm.libs.main.permission` (chave inexistente nega; `D` libera), API IAM e o
  risco de `forms: []` no `PUT` desvincular os forms.
- `inpaas-permissions`: comandos `edit` (preserva forms vinculados) e `snippet`
  (uso no backend, no JS do form via `data-permission-*` e em strategies);
  chave inexistente na verificação da plataforma registrada como bug do produto.
- Nova skill `inpaas-import-layouts` (`scripts/layout.js`: profile, map, simulate,
  get, publish, strategy). `import-layouts.md` atualizado para a versão atual do
  importador: semântica de `I`/`U` (`toUpdate`), parser `getCollumns` (trim, última
  coluna vazia descartada, sem limite de 200), máscara de data sem hora (`HH`→`hh`),
  milhar não tratado, hooks `onbeforevalidation`/`afterset` e nova assinatura de
  `onrecord`; criação da strategy pelo agente no módulo ativo.
- Novo `docs/eai-services.md`: rota `/api/eai-services/{source}/{método}`
  (REST `plusoftcrm.libs.api.eai-services`), resolução por chave (com ponto) ou
  nome (`DS_PATTERNNAME`, não único), argumento único `data` (Map Java), erros
  HTTP 500 e ausência de checagem de permissão; modelos de backend e frontend.
- Grids usam sempre `plusoftcrm.libs.main.forms.dt`; catálogo das libs
  `plusoftcrm.libs.main.forms.*`, injeção por `addFormLib`, dependências da `dt`
  (`blockui`, `window.omni.language`) e contrato server-side via `/api/eai-services`
  (`frontend-plugins.md`, `form-strategy.md`, skills de form). Labels criadas pela
  API exigem refresh do ambiente antes de aparecerem traduzidas.
- Fichas somente leitura: referência `plusoftcrm.ticket.forms.details` (imagens,
  HTML completo), abertura em popup como a lista de casos, form ligado à entity
  para receber a PK, listas como `ArrayList` de `TO`, procedimento de criação e
  publicação (fragmento novo não publica automaticamente) e modelos modernizados em
  `skills/inpaas-form-design/references/ficha-template.html` e `ficha-pattern.js`.

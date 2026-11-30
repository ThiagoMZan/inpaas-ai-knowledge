# Form strategy

Extensão de forms do produto sem alterar o form e o pattern base. Para o XML
de design usado pelos forms de strategy, leia [`form-design.md`](form-design.md);
para binding, save e mestre-detalhe, [`form-data-binding.md`](form-data-binding.md).
A skill `inpaas-form-strategy` automatiza análise e criação.

Neste ecossistema, **form strategy** identifica a extensão de forms implementada
pelo source `plusoftcrm.libs.pattern.strategy`. Ela permite manter alterações
e specs fora do form e do pattern base do produto, reduzindo conflito quando o
produto é atualizado. Não confundir esse mecanismo com o pattern Nashorn
nativo: a strategy é uma convenção adicional chamada explicitamente por alguns
patterns.

## Regra de imutabilidade do produto

Quando um form possui suporte a strategy, o form principal é **somente
leitura**. Não modificar nenhum de seus fragmentos (`html`, `css`, `js` ou
`xml`) para implementar a customização e, especialmente, não alterar seu
JavaScript. O mesmo princípio se aplica ao pattern principal do produto: ele é
referência para compreender o fluxo, não o local da spec.

Toda alteração deve ficar nos recursos de extensão apropriados:

- form `.strategy%` para fields adicionais e assets;
- form `.component%` para inserir, estender ou substituir fields;
- pattern/source `.strategy.%` para hooks de business encaminhados;
- libs independentes registradas pela strategy, quando compartilhadas.

Essa separação existe para que a atualização do produto possa substituir o form
e o pattern principais sem apagar a spec. Se o ponto de extensão disponível não
for suficiente, explicar a limitação; não contorná-la editando silenciosamente
o recurso base.

Um pattern compatível, como
`plusoftcrm.ticket.pattern.forms.ticket.edit`, normalmente:

1. verifica a presença do módulo `plusoftcrm.libs.main`;
2. chama `plusoftcrm.libs.pattern.strategy.addForm(form)` enquanto o source do
   pattern está sendo avaliado;
3. cria seu `DynaFormBusinessDelegate` normal;
4. encaminha hooks escolhidos para
   `plusoftcrm.libs.pattern.strategy.executeAction(event, args)`.

Esse encaminhamento não é automático. Cada hook precisa possuir uma chamada no
pattern, e isso varia por pattern: `plusoftcrm.person.pattern.forms.person.edit`
e `plusoftcrm.mail.pattern.forms.case.edit` encaminham os quatro hooks;
`plusoftcrm.ticket.pattern.forms.ticket.edit` encaminha `beforeRender`,
`afterRender` e `beforeSet` (não `afterSet`); vários patterns de listagem e
configuração encaminham só `beforeRender` e `afterRender`. Há também patterns
que encaminham hooks sem chamar `addForm`: neles, forms `.strategy%`
contribuem apenas JS/CSS e seus fields não são renderizados. Conferir sempre
no pattern real; a skill `inpaas-form-design` faz isso com
`form.js strategy {formKey}`.

`addForm(form)` roda quando o source do pattern é avaliado, sobre o objeto
`form` resolvido pelo controller. Com o cache de forms da instância ativo
(`do_formcache`) e a implementação em memória, esse objeto é armazenado por
referência; a composição em memória pode, portanto, ser reaplicada sobre a
árvore já composta. Comportamento não confirmado em ambiente com cache ativo;
investigar duplicidade de fields de strategy nesse cenário.

## Convenções de chave

A chave usada pela strategy é `form.getKey()`, não a chave do pattern que
instancia o delegate. Para um form `{formKey}`, existem dois grupos distintos:

- forms `{formKey}.strategy%`: campos adicionais e assets CSS/JavaScript;
- forms `{formKey}.component%`: inserção, extensão ou substituição de campos;
- source opcional `{formKey}.strategy`: business strategy base;
- registros de `CORE_PATTERN` com `DS_KEY LIKE
  '{formKey}.strategy.%'`: business strategies adicionais, tratadas como specs.

Forms filhos são descobertos em `FORMULARIO`, ordenados por `DS_KEY`, e
carregados por `HTMLRenderContext.Builder.withForm(key).build().getForm()`.
Business strategies adicionais também são ordenadas por `DS_KEY`. A ordem das
chaves pode, portanto, afetar composição e execução.

A busca usa `LIKE '{formKey}.strategy%'` e `LIKE '{formKey}.component%'`, sem
ponto após o sufixo: `.strategy`, `.strategy.x` e até `.strategyx` entram, e
`_` na chave é curinga do SQL. Usar sempre o ponto (`.strategy.{nome}`,
`.component.{nome}`).

Forms (`FORMULARIO`) e sources (`CORE_PATTERN`) são tabelas distintas, então o
mesmo bloco funcional pode — e deve — usar a mesma chave nos dois: o form
`{formKey}.strategy.audittrail` traz fields e assets e o source
`{formKey}.strategy.audittrail` traz os hooks de negócio desse bloco.

## Composição da árvore

`addForm(form)` altera a árvore de `FormField` em memória antes da renderização:

- cada campo raiz de um form `.strategy%` é acrescentado ao form original;
- um campo raiz de `.component%` com `role=before.{targetName}` é inserido antes
  do field alvo entre os filhos de seu pai;
- com `role=after.{targetName}`, é inserido depois do alvo;
- sem esses roles, o nome do component field identifica o field original;
- com `role=children`, seus filhos são anexados ao field original;
- nos demais casos, o component field substitui o original na mesma posição;
- nomes retornados por `componentField.getDepends()` são buscados no próprio
  component form e inseridos no início do mesmo container antes da composição.

Se o alvo, seu pai ou a posição entre os filhos não for encontrado, os fluxos
`before`/`after` ignoram o componente. Na composição por nome, o component
também é ignorado quando não existe field original correspondente. Nomes de
fields e relações de pai são, portanto, parte do contrato entre o produto e a
spec.

Detalhes confirmados no código da lib:

- os campos raiz de cada form `.strategy%` são acrescentados ao **fim** da raiz
  do form, na ordem das chaves;
- substituição e `role=children` exigem que o alvo tenha pai: um field raiz do
  form base não pode ser alvo (o pai é nulo e a composição falha). Para inserir
  junto a um field raiz, usar `before.`/`after.` em um field interno ou
  estender o container que o contém;
- dependências do component (`depends-on`) são inseridas na posição 0 do
  container do alvo;
- `plusoftcrm.libs.main.strategy` e `plusoftcrm.libs.component.strategy` não
  participam deste fluxo (a segunda é um esboço sem implementação).

## Modelo usual: seção adicional em Pessoa

Em forms de edição de pessoa, o uso mais comum de um form `.strategy%` é
acrescentar uma seção visual completa ao form principal, e não somente
JavaScript. A exceção — uma strategy usada apenas para assets ou comportamento
frontend — continua válida, mas não deve ser tratada como o formato padrão.

No form
`plusoftcrm.person.forms.crm_ticket.crm_person.edit`, o JavaScript principal
executa `buildNavs()` e monta a navegação a partir dos widgets visíveis que
correspondem a `.row div[role=app-widget]`. Para que uma seção de strategy
participe dessa navegação, sua estrutura deve conter:

1. uma `DIV` raiz de linha Bootstrap 3 (`class="row"`), com `id` estável;
2. uma coluna interna, normalmente `col-xs-12`;
3. um `WIDGET` com `id` estável, `title` (chave de label) e
   `class="widget-box widget-well"` — classe padrão obrigatória de todo widget;
   o renderer acrescenta `role="app-widget"` automaticamente;
4. dentro do widget, as linhas e colunas Bootstrap com labels e campos nos
   mesmos padrões do form principal.

O `id` do widget é o identificador técnico da âncora criada por `buildNavs()`;
o texto de `.widget-title` é o rótulo exibido nela. O `id` da row preserva a
estrutura identificável e facilita a manutenção. Fields soltos ou widgets sem
`id`/título podem ser renderizados, mas não aparecerão corretamente na
navegação da Pessoa.

Quando a seção precisa persistir dados específicos da pessoa, o modelo usual é
uma entity relacionada 1:1 com `CRM_PERSON`, contendo `ID_PERSON` como FK.
Os inputs da strategy devem estar ligados a essa entity. O save padrão do form
persiste esses campos dentro do fluxo mestre-detalhe; para o contrato de
binding, relação e save, consultar [`form-data-binding.md`](form-data-binding.md).

## Criação de um form strategy

Strategy é um form v1. Ele, o source de negócio isolado e qualquer tabela ou
label do bloco são criados no módulo ativo selecionado no plugin para o
workspace e ambiente atuais — salvo quando o usuário pedir explicitamente o
módulo de outro recurso. A seleção fica no estado do VS Code e é lida por
`skills/shared/active-module.js`; não inferir o módulo pela chave do form base,
pelo assunto da demanda ou pelo módulo dono do form. Sem seleção válida,
interromper e pedir que o usuário selecione o módulo no plugin.

Cada bloco tem também seu **source de negócio isolado**, com a mesma chave do
form strategy (`{formKey}.strategy.{nomefuncional}`, tipo Business Delegate).
Os hooks do bloco (`beforeRender`, `beforeSet`, `afterSet`) ficam nele; não
acrescentar código de um bloco à business strategy base `{formKey}.strategy`
nem ao source de outro bloco.

Para uma strategy de um form `{formKey}`, a chave usa o sufixo
`.strategy.{finalidade}`. A finalidade deve ser estável, minúscula e adequada
para diferenciar a spec, por exemplo:

```text
form base: plusoftcrm.person.forms.crm_ticket.crm_person.edit
strategy:  plusoftcrm.person.forms.crm_ticket.crm_person.edit.strategy.corporatedata
nome:      Pessoa Edição | Strategy | Dados Corporativos
source:    plusoftcrm.person.forms.crm_ticket.crm_person.edit.strategy.corporatedata
```

## Isolamento por bloco funcional

Cada bloco funcional independente acrescentado por strategy deve possuir seu
próprio form v1. Não adicionar XML, JavaScript ou CSS de uma nova guia/seção em
um form strategy já dedicado a outra funcionalidade. Isso mantém publicação,
revisão, rollback e evolução de cada bloco independentes.

Para um form pai `{formKey}`, usar:

```text
chave: {formKey}.strategy.{nomefuncional}
nome:  {Função Pai} | Strategy | {Nome da Função}
```

`{nomefuncional}` é estável, minúsculo e sem espaços. Exemplos:

```text
plusoftcrm.case.forms.crm_ticket.crm_case.edit.strategy.guiaprodutos
Ocorrência Edição | Strategy | Guia Produto

plusoftcrm.case.forms.crm_ticket.crm_case.edit.strategy.guiafurto
Ocorrência Edição | Strategy | Guia Furto
```

Se um bloco tiver sido incluído por engano em outro form strategy, criar o form
próprio, mover integralmente seus fragmentos XML/JavaScript/CSS e remover os
fragmentos do form anterior na mesma publicação. Não duplicar IDs de fields ou
handlers entre os dois forms.

Após o cadastro, baixar o form recém-criado pela sua chave e publicar o design
inicial. Para uma seção navegável de Pessoa, esse design já deve conter a row,
a coluna e o widget com `id` e título, ainda que não possua fields com binding.
O cadastro de um form não cria entities, FKs, labels ou patterns; eles exigem
os respectivos recursos previamente cadastrados quando a strategy passar a
precisar deles.

## Hooks de business

`executeAction()` obtém o form de `args.form` ou de `args.renderContext`. Para
`beforeRender`, `beforeSet` e `afterSet`, executa nesta ordem:

1. o método homônimo exportado pelo source opcional
   `{formKey}.strategy`;
2. o método homônimo de cada pattern `{formKey}.strategy.%` encontrado em
   `CORE_PATTERN`, em ordem de chave.

Os sources adicionais são invocados por `plusoftcrm.libs.main.require`, que só
chama o método quando ele existe. Os argumentos são o objeto único `args`
montado pelo pattern adaptador; a spec deve respeitar o conteúdo fornecido por
cada hook. Alterações de `beforeSet` continuam sujeitas ao contrato de mutação
do `TO` descrito em `form-data-binding.md`.

No pattern de Pessoa, `args` contém:

| Hook | `args` |
| --- | --- |
| `beforeRender` | `renderContext`, `data` (TO do registro) |
| `beforeSet` | `form`, `data`, `id` |
| `afterSet` | `form`, `data` |
| `afterRender` | `renderContext`, `data`, `htmlString` — usado só pela lib para injetar assets |

Regras para o source de negócio:

- exportar os hooks como propriedades próprias do objeto retornado
  (`return { beforeRender: beforeRender }`); a lib testa `hasOwnProperty`;
- `afterRender` nunca é despachado para business strategies; `afterGet` e os
  hooks de exclusão não são encaminhados;
- `beforeRender` também é chamado na renderização de um field isolado: começar
  com `if (args.renderContext.getFormField()) return;`;
- o código no topo do módulo roda quando a lib faz `require` no primeiro hook
  despachado; é o ponto usado para `src.storage().addFormLib(...)`;
- para entregar dados do servidor ao JavaScript da strategy, declarar um
  `HIDDEN` no XML da strategy e definir seu `value` no `beforeRender`
  (ex.: `require('plusoftcrm.libs.main.formfieldv1').setProperty(form.getFormField('hdn-x'), 'value', ...)`);
- fields da strategy sem binding também são postados; o `beforeSet` pode lê-los
  com `scriptContext.getRequest().getParameter('{name}')`;
- valores compartilhados entre `beforeSet` e `afterSet`/triggers via
  `plusoftcrm.libs.main.global` devem ser limpos no `afterSet`, pois a thread
  é reutilizada.

Um form `.strategy%` com fields ligados a uma entity de detalhe precisa de um
`beforeRender` de negócio que consulte essa entity e preencha `data`; sem ele,
os campos abrem vazios (ver detalhe 1:1 em `form-data-binding.md`).

## Injeção de JavaScript e CSS

No início de `beforeRender`, a lib inicializa o storage compartilhado
`libs.forms`. Outros sources podem registrar uma lib com
`plusoftcrm.libs.main.source().storage().addFormLib(formKey)`.

Em `afterRender`, o comportamento depende do header `X-Requested-With`:

- página normal: injeta ao final do HTML um `<script defer>` para cada form de
  `libs.forms`; para cada form `.strategy%`, injeta seu CSS em `<style>` e um
  `<script defer>` por `/includes/{strategyFormKey}/js/inpaas-form.js`;
- modal (`XMLHttpRequest`): não injeta esses elementos no HTML; concatena o
  `sourceJs` de cada strategy form ao `sourceJs` do form original.

Os includes recebem `_v` com UUID aleatório para evitar cache. No código desta
versão, o nome do arquivo incluído é fixo como `inpaas-form.js`. CSS de strategy
não é acrescentado pelo ramo modal. Ao diagnosticar diferenças entre abertura
normal e modal, verificar primeiro essa bifurcação.

O `afterRender` retorna `args.htmlString`, permitindo que o pattern devolva o
HTML enriquecido. No exemplo de ticket edit, ele preserva o HTML original se a
strategy não retornar valor.

A lista inicial de `libs.forms` costuma ser definida pelo próprio pattern ao ser
avaliado (o de Pessoa registra `plusoftcrm.libs.main.forms.dynaform`, `.omni`
e `.select2`); sources de negócio acrescentam outras com `addFormLib`. O
storage fica em `require._storage` e não é limpo pela lib.

No frontend, o JavaScript da strategy segue o padrão dos exemplos do produto:

```javascript
(function ($) {
  var localScope;

  function onload(scope) {
    localScope = scope;
    localScope.on('click', '#btn-spec-action', specActionClick);
    localScope.on('aftersave', afterSave);
    // interceptar o save do form base (requer a lib dynaformajax em libs.forms)
    DynaAjaxRoute.before('{formKey}').use(beforeSave);
  }

  dynaform.onload(onload);
})(jQuery);
```

`DynaAjaxRoute.before(formKey).use(fn)` recebe `ctx` com `options` e `payload`;
pode devolver uma promise, reescrever `ctx.payload` (ex.:
`localScope.serialize()`) e interromper o save com `DynaAjaxRoute.block()`. É o
mecanismo usado, por exemplo, para pedir justificativa antes de salvar.

## Orientação para alterações

Quando o usuário mencionar **form strategy**, analisar em conjunto:

- o form base e sua árvore de fields;
- o pattern que instancia o `DynaFormBusinessDelegate` e quais hooks encaminha;
- `plusoftcrm.libs.pattern.strategy`;
- forms `{formKey}.strategy%` e `{formKey}.component%` existentes;
- source `{formKey}.strategy`, quando existir;
- patterns `{formKey}.strategy.%` cadastrados em `CORE_PATTERN`;
- libs registradas em `libs.forms` e os assets incluídos no frontend.

Preferir implementar uma spec/strategy quando o objetivo for customizar um form
de produto sem alterar seu recurso base. Confirmar primeiro quais pontos de
extensão o pattern daquele form realmente encaminha; a existência da lib por si
só não torna todos os hooks disponíveis.

No frontend, ler o JavaScript principal para descobrir seletores, eventos e
ciclo de vida, mas implementar o comportamento exclusivamente no JavaScript do
strategy form ou de uma lib carregada por ele. Aplicam-se as convenções de
eventos descritas em `frontend-plugins.md`.

## Grids e libs em strategies

Grids de strategy usam sempre `plusoftcrm.libs.main.forms.dt`
([`frontend-plugins.md`](frontend-plugins.md#plusoftcrmlibsmainformsdt)). O
source isolado registra as libs no topo do módulo (`addFormLib`) e entrega ao
JS os títulos traduzidos por um `HIDDEN` preenchido no `beforeRender`; os dados
vêm de um source de serviço próprio exposto por
[`/api/eai-services`](eai-services.md), com filtro obrigatório pelo registro do
form (ex.: sem `#txt-person-id`, não consultar). Exemplo completo: bloco
"Histórico Legado" de Pessoa
(`…crm_person.edit.strategy.historicolegado` + `omni.garden.main.services.historicolegado`).

## Forms de produto mais usados

Levantamento feito no ambiente de referência (plataforma 2.7.67, produto
plusoftcrm). Confirmar no ambiente alvo com `form.js strategy {formKey}`
antes de implementar; extensões existentes variam por cliente.

### Pessoa — edição em atendimento

| Item | Valor |
| --- | --- |
| Form | `plusoftcrm.person.forms.crm_ticket.crm_person.edit` ("Atendimento Pessoas - Edição") |
| Pattern | `plusoftcrm.person.pattern.forms.person.edit` (também atende `plusoftcrm.person.forms.crm_person.edit` e `plusoftcrm.person.forms.crm_person.contact.edit`, cada um com suas strategies) |
| Entity principal | `CRM_PERSON`, PK `ID_PERSON` (`data.get('id_person')`) |
| `addForm` | sim |
| Hooks encaminhados | `beforeRender {renderContext, data}`, `beforeSet {form, data, id}`, `afterSet {form, data}`, `afterRender {renderContext, data, htmlString}` |
| `libs.forms` inicial | `plusoftcrm.libs.main.forms.dynaform`, `.omni`, `.select2` |
| Business strategy base | `{form}.strategy` (existe no ambiente de referência; não alterar — criar o source isolado do bloco) |
| Prefixo de nome da strategy | `Pessoa Edição \| Strategy \| {Nome da Função}` |

Seções do form base (row → widget; `title` é a chave de label):

| Row | Widget (name / `id`) | Título |
| --- | --- | --- |
| `row-crm_person-person_data` | `wdg-crm_person-person_data` / `wgb-person-data` | `label.crm_person.section.person_info` |
| `row-crm_person-first_address` | `wdg-crm_person-first_address` / `wgb-person-address1` | `label.crm_person.section.person_addr1` |
| `row-crm_person-address2` | `wdg-crm_person-address2` / `wgb-person-address2` | `label.crm_person.section.person_addr2` |
| `row-crm_person-aditional_information` | `wdg-crm_person-aditional_information` / `wgb-person-additionals` | `label.crm_person.section.person_additionals` |
| `row-crm_person-qualification` | `wdg-crm_person-qualification` / `wgb-person-qualification` | `label.crm_person.section.person_qualification` |
| `row-crm_person-historic_case` | `wdg-crm_person-historic_case` / `wgb-person-history` | `label.crm_person.section.case_history` |
| `row-crm_person-contacts` | `wdg-crm_person-contacts` / `wgb-person-contacts` | `label.crm_person.section.contacts` |

Frontend do form base (somente leitura):

- id do registro: `#txt-person-id` (TEXT oculto ligado a `CRM_PERSON.ID_PERSON`)
  e `input[record-id]`;
- `buildNavs()` monta a navegação a partir de `.row div[role=app-widget]` e
  dispara `omni.after.buildnavs` no escopo; seções de strategy entram na
  navegação quando seguem a estrutura row → coluna → widget;
- não recarrega após salvar um registro existente: vale o "Save & Stay" padrão
  de `inpaas-default.js`, que só preenche `input[record-id]` de um registro
  novo (ver [Save sem recarregar](#save-sem-recarregar-pk-do-detalhe)).

### Ocorrência — edição em atendimento

| Item | Valor |
| --- | --- |
| Form | `plusoftcrm.case.forms.crm_ticket.crm_case.edit` ("Atendimento Ocorrências - Edição") |
| Pattern | `plusoftcrm.mail.pattern.forms.case.edit` |
| Entity principal | `CRM_CASE`, PK `ID_CASE` (`data.get('id_case')`) |
| `addForm` | sim |
| Hooks encaminhados | os quatro, com os mesmos `args` do pattern de Pessoa |
| Prefixo de nome da strategy | `Ocorrência Edição \| Strategy \| {Nome da Função}` |

Seções do form base:

| Row | Widget (name / `id`) | Título |
| --- | --- | --- |
| `row-crm_case-case_data` | `wdg-crm_case-case_data` / `wgb-case-data` | `label.title.crm_ticket.case.data` |
| `row-crm_case-orientation` | `wdg-crm_case-orientation` / `wgb-case-guidance` | `label.title.crm_ticket.case.procedure.and.guidance` |
| `row-crm_case-space_attachments` | `wdg-crm_case-space_attachments` / `wgb-case-attachments` | `label.attachments` |
| `row-crm_case-space_followup` | `wdg-crm_case-followup` / `wgb-case-followup` | `label.crm_casefollowup` |
| `row-crm_case-space_mail` | `wdg-crm_case-space_mail` / `wgb-case-mail` | `label.title.crm_ticket.correspondence` |
| (sem name estável) | `wgb-case-freezehistory` | `label.crm_casefreezehistory` |
| `row-crm_case-crm_comment` | `wdg-crm_case-crm_comment` | `label.title.crm_ticket.colaborative.space` |
| `row-crm_case-others_information` | `wgb-case-otherinfo` | `label.title.crm_ticket.others.information` |
| `row-crm_case-case_conclusion` | `wdg-crm_case-case_conclusion` / `wgb-case-conclusion` | `label.crm_case.tx_conclusion` |
| `row-crm_case-fidelization` | `wdg-crm_case-fidelization` | `label.title.fidelization` |

Frontend do form base (somente leitura):

- id do registro: `#txt-case-id` (ligado a `CRM_CASE.ID_CASE`) e
  `input[record-id]`;
- `buildNavs()` usa `div.row > div.nav-anchor` e `.row div[role=app-widget]`;
  o form dispara `omni.after.onload` e `afterSetupEvents` no escopo;
- `aftersave` (`reloadAftersaveEventHandler`): recarrega o form
  (`dynaform.load`) só quando o registro era novo; em registro existente, apenas
  atualiza as tabelas de follow-up e e-mails.

Componentes posicionados por `role=before.{name}`/`after.{name}` devem mirar
fields internos estáveis listados acima (rows e colunas nomeadas), nunca os
campos raiz nem names gerados (`f12345-t…`), que mudam entre ambientes.

## Receita: seção com tabela própria (1:1)

Caso mais comum de operação: dados adicionais de Pessoa ou Ocorrência gravados
em uma tabela Espec filha. Tudo é criado no **módulo ativo do plugin**, salvo
pedido explícito para usar o módulo de outro recurso.

1. **Tabela** (skill `inpaas-entity-management`, publicação confirmada pelo
   usuário): `CST_{PAI_SEM_PREFIXO}_{DESCRICAO}`, PK `ID_{TABELA}`, FK para o
   mestre (`ID_PERSON`/`ID_CASE`) com índice **não único**, labels com traduções.
2. **Form strategy v1** `{form}.strategy.{nomefuncional}`, nome
   `{Função Pai} | Strategy | {Nome da Função}`, criado por
   `POST /api/studio/modules/{moduleId}/forms` com `type: "v1"`.
3. **Design** (skill `inpaas-form-design`): `generate section --master
   {MESTRE}` — `DIV.row#row-…` → `col-xs-12` → `WIDGET` com `id`, `title` e
   `class="widget-box widget-well"`; PK do detalhe em `HIDDEN`; sem field para a
   FK do mestre. Validar com `--file` antes de gravar.
4. **Source isolado** de mesma chave (`{form}.strategy.{nomefuncional}`, tipo
   Business Delegate, id 2), criado por `POST /api/studio/sources`. Não alterar
   a business strategy base `{form}.strategy`. O source contém:
   - `beforeRender`: consulta o detalhe pela FK do mestre e coloca em `data` a
     PK e as colunas usadas pelos fields (chaves em minúsculas). Com a PK no
     hidden, o save mestre-detalhe da plataforma faz o update;
   - `beforeSet`/`afterSet` somente quando a regra pedir.
5. **Conferência:** `form.js strategy {form}` sem alertas do bloco; abrir um
   registro existente (`GET /forms/{form}/{id}`) e verificar a seção, o título
   traduzido e o include `/includes/{strategy}/js/inpaas-form.js`; salvar e
   conferir no banco uma linha por mestre.

Criar por chamadas HTTP com corpo UTF-8 (Node `fetch`); `curl` no Git Bash
corrompe acentos do nome do form. Se ocorrer, corrigir o nome por
`POST /api/vs-code/forms/{key}/metadata` reenviando os metadados atuais.

### Save sem recarregar: PK do detalhe

O save mestre-detalhe (`DynaFormBusinessDelegate.set`) recebe os filhos em
`data.children` (`Map<entityId, List<TO>>`, chaves de coluna sem distinção de
caixa). Depois do `beforeSet`:

- filho **com PK** que existe no banco → update;
- filho **sem PK** (hidden vazio) → insert com a FK do mestre;
- registros do banco que não vieram na lista → excluídos ao final.

O `beforeRender` carrega o detalhe (com a PK) na abertura e a plataforma faz o
restante. Quando o detalhe ainda não existia e o usuário salva duas vezes **sem
recarregar** (Pessoa nunca recarrega um registro existente; Ocorrência só
recarrega registro novo), o hidden da PK continua vazio no segundo save: a
plataforma insere um novo registro e exclui o anterior ao final. Esse é o fluxo
padrão e é aceito; por isso a FK do detalhe **não** pode ter índice único (o
insert acontece antes da exclusão e seria rejeitado).

Somente se for necessário preservar a PK do detalhe entre saves, completar a PK
no `beforeSet` do source isolado:

```javascript
function beforeSet(args) {
  var id = args.id;                     // PK do mestre; null em mestre novo
  var children = args.data.get('children');
  if (id == null || !children) return;

  var entityId = Java.type('br.com.inpaas.entity.context.InstanceContext')
    .getInstance().getCache().get('CST_PERSON_NFL').getId();
  var list = null;
  children.keySet().forEach(function (key) {
    if (Number(key) === Number(entityId)) list = children.get(key);
  });
  if (!list || list.isEmpty() || list.get(0).get('id_cst_person_nfl')) return;

  var current = src.knex('CST_PERSON_NFL').select('ID_CST_PERSON_NFL')
    .where('ID_PERSON', id).first();
  if (current) list.get(0).put('id_cst_person_nfl', current.id_cst_person_nfl);
}
```

Alternativa no frontend: no `aftersave`, reabrir o form
(`dynaform.load(formKey, recordId)`).

Checkbox ligado a coluna com domínio Y/N posta sempre `Y` ou `N` (hidden
`role=checkbox-hdn`); por isso todo save do mestre cria a linha do detalhe.
Quando a linha só deve existir após o usuário preencher a seção, usar
`COMBOBOX` com opção vazia ou campos sem valor padrão.

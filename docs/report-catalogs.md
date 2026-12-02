# Catálogos do Report Builder

Referência do modelo de catálogos do Report Builder (módulo
`inpaas.reportbuilder`), de como a publicação e a execução os usam e do fluxo
para mantê-los em projetos espec. A operação do dia a dia está na skill
`inpaas-report-catalogs` (CLI `scripts/catalog.js`).

Comportamento verificado no código de `inpaas.reportbuilder.rest.main`,
`inpaas.reportbuilder.dao.catalog`, `inpaas.reportbuilder.services.execute`,
`plusoftcrm.libs.main.packerdeployer` e nas queries das entidades `REPORT_*`.

## Modelo

| Tabela | Conteúdo |
| --- | --- |
| `REPORT_CATALOG` | Catálogo: `DS_KEY` (única), `DS_LABELKEY`, `ID_OBJETOBD` (entidade raiz), `DO_HIDECATALOG`, `DO_INACTIVE`. |
| `REPORT_CATALOGALIAS` | Árvore de tabelas: `DS_OBJETOBDALIAS` (alias SQL, ≤ 50), `DS_CATALOGALIAS` (nome), `ID_OBJETOBD`, `DS_DBJOIN` (≤ 4000), `ID_CATALOGALIASSOURCE` (pai; nulo na raiz). |
| `REPORT_CATALOGFIELD` | Campos de um alias: `DS_KEY` (≤ 100), `DS_LABELKEY`, `DS_PATH`, `ID_CAMPOBD` ou `DS_CAMPOBD`, `DO_TYPE`, flags select/filter/sort/group, extras. |
| `REPORT_CATALOGRESTRICTIONS` | Restrições entre grupos (`DS_PATH`, `TX_PATHRESTRICTIONS`, `DS_KEY`). |
| `REPORT_VIEW` | Visões salvas; `TX_STRUCTURE` guarda `catalogFieldKey` dos campos, filtros e ordenação. |

## Formato JSON (`GET /api/reportbuilder/catalogs/{id}/full`)

```json
{
  "key": "catalog.person",
  "label": "label.catalog.person",
  "entity": "CRM_PERSON",
  "hidecatalog": "N",
  "inactive": false,
  "alias": [{
    "name": "CRM_PERSON - PERSON",
    "join": null,
    "alias": "PERSON",
    "entity": "CRM_PERSON",
    "children": [{
      "name": "CRM_JOB",
      "join": "LEFT OUTER JOIN CRM_JOB JOB ON ( PERSON.ID_JOB = JOB.ID_JOB )",
      "alias": "JOB",
      "entity": "CRM_JOB",
      "fields": [ ... ]
    }],
    "fields": [{
      "key": "catalog.person.person.crm_person.dt_born",
      "label": "label.crm_person.dt_born",
      "path": "label.crm_person | label.crm_person.section.person_additionals",
      "field": "DT_BORN",
      "type": "T",
      "select": true, "filter": true, "sort": true, "group": true,
      "eval": null, "objetobdfk": null, "querykeyfk": null, "campobdds": null,
      "functionsql": null, "functionresult": null,
      "externaljoin": null, "externalcatalogkey": null
    }]
  }],
  "restrictions": []
}
```

Propriedades do campo:

| Propriedade | Uso |
| --- | --- |
| `key` | Identificador do campo nas visões. Única no **ambiente** (ver Execução). |
| `label` | Label key ou texto; traduzida na tela. |
| `path` | Grupos da árvore de seleção, segmentos separados por `|` (label keys ou texto), traduzidos e mesclados pelo texto. Obrigatório. |
| `field` | Atributo da entidade do alias (`CAMPOBD`, nome exato). |
| `type` | `G` texto/geral, `N` número, `T` data/hora (filtros e formatos). `null` só em marcadores sem select/filter. |
| `campobdds` | Coluna física que não é atributo da entidade (auditoria: `DT_CREATED`, `ID_USERCREATED`…). Sem ele, o upload descarta o campo. |
| `functionsql` | Expressão SQL usada no lugar de `alias.coluna` no SELECT e no filtro. |
| `functionresult` | Função JS `(data, fields) => valor` aplicada ao resultado (ex.: remover HTML). |
| `externalcatalogkey` + `externaljoin` | Marcador que inclui um catálogo oculto (`hidecatalog = Y`) como seção; `externaljoin` une a raiz dele ao catálogo atual. |
| `eval`, `objetobdfk`, `querykeyfk` | Legado; raramente usados. |

## Publicação (`POST /api/reportbuilder/catalogs` → `uploadCatalog`)

1. Procura o catálogo por `key` (`findByUniqueKey`). Existente: atualiza
   `REPORT_CATALOG` (label, entidade, `hidecatalog` recebido; `DO_INACTIVE`
   sempre `N`) e **apaga todos os aliases e campos**. Inexistente: insere.
2. Reinsere a árvore (`matchAliases`/`matchFields`) com IDs novos. Para cada
   alias, `bd.getEntity(entity)` — entidade inexistente gera exceção **depois**
   da exclusão. Campo cujo `field` não é atributo e sem `campobdds` é
   descartado sem erro.
3. Apaga e reinsere `restrictions` (lê `restrictions.length`; tem de ser lista).
4. Retorna a estrutura de grupos (`getCatalog`).

Consequências: publicar sempre o JSON completo; IDs de alias/campo não são
estáveis (nada deve depender deles); validar antes de publicar.

## Execução (`inpaas.reportbuilder.services.execute`)

- `FROM {entidade raiz} {alias raiz} (NOLOCK)`; os joins entram só para os
  aliases dos campos selecionados, filtrados ou ordenados, subindo pelos pais.
  O `DS_DBJOIN` é concatenado literalmente (o primeiro ` ON ` vira
  ` (NOLOCK) ON `), então o join deve declarar o próprio alias e referenciar
  apenas ancestrais. Joins compostos (várias tabelas em um alias) e aliases
  sem join (tabela já unida por outro alias) existem no produto.
- Campo no SELECT: `{alias}.{coluna}` (ou `functionsql`), como `field_{n}`.
- Metadados dos campos: query `inpaas.query.report.catalog.exec.fields`
  filtrada **somente por `DS_KEY`**. Uma key repetida em outro catálogo traz o
  outro catálogo para o mapa e ele é tratado como catálogo externo (joins
  extras). Por isso keys de campo são únicas no ambiente.
- Visões referenciam `catalogFieldKey`: renomear/remover uma key quebra as
  visões e itens de dashboard (`REPORT_DASHBOARDITEM.TX_DATASOURCE`) que a usam.

## Convenções

- Key do campo: `{catalogKey}.{alias}.{coluna}` (o produto também usa
  `{catalogKey}.{alias}.{tabela}.{coluna}`); minúsculas; ≤ 100.
- Label: `label.{tabela}.{coluna}`; path com o grupo do pai +
  `label.{tabela}`.
- Tipo pelo tipo da coluna: `date/datetime` → `T`; inteiros/decimais → `N`;
  demais → `G`.
- Descrição de FK: alias filho `LEFT JOIN {referência}` com a coluna
  `DS_{SUFIXO}`; a coluna de ligação com o pai não é repetida.

## Catálogos espec

Catálogos de produto são publicados pelos packer deployers do produto
(`plusoftcrm.catalogs.packer.deployer`, `plusoftcrm.*.catalogs.packer.deployer`)
e sobrescritos a cada atualização. O catálogo não pertence a módulo; a
instalação sim. No projeto espec:

1. Duplicar o catálogo de produto com nova key e **todas as keys de campo
   reprefixadas** (`copy`), mantido no ambiente de desenvolvimento.
2. Alterar a cópia.
3. O packer deployer do módulo espec (`ID_PATTERNTYPE = 10`, Custom
   Packer/Deployer) inclui a key em `args.catalogs` de
   `plusoftcrm.libs.main.packerdeployer`: `pack` exporta `fullCatalog` do banco
   de dev no empacotamento e `deploy` faz `uploadCatalog` na instalação
   (erros de upload só vão para o log). Deployers que geram o catálogo por
   código (ex.: `omni.prj.rbuilder.catalog.adm.main`) chamam `uploadCatalog`
   diretamente no `deploy`.

## Ferramentas de apoio

- Forms `plusoftcrm.libs.main.rbuilder.forms.list` / `.edit`: editor visual
  (aliases arrastáveis, colunas da entidade, atalhos de descrição de FK
  `FKD_`) que publica pelo mesmo POST. O `getJSON` do form não envia
  `hidecatalog`.
- `GET /api/LibsRBuilderService/entity/{TABELA}`: colunas (com `campobdds`
  Y/N) e FKs físicas, usado pelo form.

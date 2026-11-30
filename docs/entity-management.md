# Entities: criação e publicação

Este documento descreve o fluxo de criação e manutenção de entities pelo
editor do kit e pelo endpoint `POST /api/vs-code/entities/publish`.

## Princípios

- Uma entity somente pode ser criada ou publicada quando o usuário solicitar
  explicitamente essa alteração.
- Nunca publicar sem antes apresentar ao usuário o que será feito e obter sua
  confirmação explícita (ver [Confirmação antes de publicar](#confirmação-antes-de-publicar)).
- Usar exclusivamente o módulo ativo selecionado no kit para o workspace e
  ambiente atuais. Nunca inferir o módulo pela chave, pela entity relacionada
  ou pelo assunto da demanda.
- Toda entity ou atributo novo exige labels com traduções vinculadas ao módulo
  ativo. Sem elas, a publicação não deve acontecer (ver [Labels](#labels)).
- Antes de criar, consultar a existência da entity. Depois de publicar, fazer o
  refresh do ambiente, baixar o modelo retornado pelo Studio e validar os
  metadados persistidos.
- Não atualizar tabelas de metadados ou schema por SQL direto. A publicação usa
  o adaptador de domínio da plataforma.

## Convenção de nomes para desenvolvimento Espec

Antes de criar uma entity, confirmar se a demanda é um desenvolvimento Espec ou
de produto. Para um desenvolvimento Espec, propor o nome ao usuário e obter sua
confirmação antes de criar ou publicar a tabela; o usuário pode alterar a
sugestão.

- Tabela Espec independente: `CST_{DESCRICAO}`, por exemplo `CST_DADOSLOJA`.
- Tabela Espec filha: `CST_{TABELA_PAI_SEM_PREFIXO}_{DESCRICAO}`. Para
  `CRM_PERSON`, usar `CST_PERSON_LOJA`; para `CRM_CASE`, usar
  `CST_CASE_LOJAS`.

A tabela completa de nomes (tabela, PK, FK, índice, prefixos de coluna, alias e
labels, inclusive de opções de domínio) fica na seção "Naming" da skill
`skills/inpaas-entity-management/SKILL.md`, que é a referência normativa e é
verificada por `entity.js validate`.

Para desenvolvimento de produto, aplicar o prefixo do domínio correspondente,
como `CRM_`, `MKT_` ou `DATA_`, conforme o padrão do produto afetado. Não usar
esses prefixos em uma tabela Espec apenas por ela se relacionar a uma entidade
de produto.

## Modelo local e cadeia de publicação

A plataforma trabalha nativamente com o pacote de entity em XML
(`EntityPackage`). O kit usa um modelo JSON local, mais rico que o XML, que
também carrega informações como labels. A conversão do JSON para as classes de
publicação da plataforma é responsabilidade do backend Nashorn; a extensão não
converte o modelo.

```text
editor / comando inPaaS: Publish Entity
  └─ POST /api/vs-code/entities/publish            (proxy local → ambiente)
       └─ inpaas.studio.vs-code                    (REST)
            └─ inpaas.studio.vscode.utils.publishEntity()
                 normaliza o JSON: tipos, PK, audit, FKs (entity/field/fieldRef),
                 queries (query → sql) e valida IDs de atributos contra o cache
                 └─ inpaas.devstudio.service.entitymanagement.set()
                      ├─ inpaas.core.entity.admin.setEntity()
                      │    └─ patchEntity() → EntityPackage
                      │         → PackageInstallerBusinessDelegate.installEntityPackage()
                      └─ não grava labels: o adaptador envia `title` igual à chave
                 └─ inpaas.devstudio.dao.label.set()  (labels do JSON, com traduções)
```

Toda correção de contrato entre o JSON e a plataforma deve ser feita em
`inpaas.studio.vscode.utils`, nunca enviando ao endpoint um payload em formato
deduzido.

O arquivo local segue o nome:

```text
entities/{entity-em-minúsculas}.entity.json
```

O modelo precisa conter, no mínimo, `name`, `module` e `attributes`. A PK é um
atributo obrigatório. No modelo inicial criado pelo kit, o tipo lógico pode ser
`Long`; após o download, a plataforma pode expor o tipo físico equivalente,
como `BIGINT`.

### Ciclo de criação e atualização

- **Criação:** omitir `id`, informar `name`, `module`, a PK e todos os
  atributos iniciais.
- **Atualização:** baixar a entity primeiro, preservar seu `id` e reenviar a
  lista completa de atributos com a alteração desejada.
- **Verificação:** uma resposta de sucesso não substitui o refresh do ambiente
  e o download de conferência; validar o modelo efetivamente reconstruído no
  cache da plataforma.

O campo `attributes` é obrigatório e autoritativo: o `patchEntity()` limpa a
coleção atual e a recompõe a partir do payload. Portanto, nunca publicar uma
lista parcial para “adicionar apenas um campo”; isso pode remover atributos
existentes. O mesmo vale para `queries`, `references`, `indexes` e `triggers`
quando essas coleções forem enviadas: elas são substituídas. Omitir uma coleção
que não faz parte da alteração; enviar `[]` somente quando a intenção for
limpá-la.

Na atualização, atributos já existentes precisam manter o `id` baixado da
plataforma. Um atributo realmente novo ainda não possui `id` e deve ser
publicado sem ele; o instalador atribui o ID. A validação compara o nome de
cada atributo com o cache: só rejeita ID ausente se aquele nome já existia,
além de rejeitar IDs divergentes. Não exigir ID de todos os atributos de uma
entity existente.

O cache pode devolver um `DatabaseEntity` com `moduleId` (sem `module`),
`audit` booleano, flags `auditInsert`/`auditUpdate`/`auditDelete`, tipos físicos
e nome da PK apenas no atributo. O download do kit normaliza esses campos para
o modelo local (`module`, objeto `audit`, tipos lógicos, `primaryKey` técnico e
marcador booleano da PK). O publicador também aceita arquivos antigos ainda
não normalizados; não é necessário sobrescrever um JSON editado somente para
obter essa correção.

Uma falha em `setEntity` pode deixar o objeto de entity em memória parcialmente
alterado mesmo sem gravar os metadados no banco. Sinais observados: atributos
com `id: null` e FKs ausentes no download, enquanto `CAMPOBD` e
`OBJETOBD.TX_JSONREFS` permanecem íntegros. Uma cópia reconstruída do banco
só pode substituir a entity no cache ativo depois de conferir também o SQL de
todas as queries. Se ele estiver ausente, interromper o download sem trocar o
cache nem sobrescrever o JSON local. O publicador deve rejeitar um JSON antigo
com IDs de campos ausentes.

### Atributos

O `patchEntity()` aceita os nomes lógicos de tipo usados pelo editor:

| Tipo lógico | Tipo físico publicado | Requisito |
| --- | --- | --- |
| `String` | `VARCHAR` | `size` obrigatório |
| `Unicode` | `NVARCHAR` | `size` obrigatório |
| `Char` | `CHAR` | tamanho 1; domínio quando aplicável |
| `Long` | `BIGINT` | sem tamanho/escala |
| `Integer` | `INT` | sem tamanho/escala |
| `Datetime` | `DATETIME` | sem tamanho/escala |
| `Date` | `DATE` | sem tamanho/escala |
| `Numeric` | `NUMERIC` | `size` e `scale` obrigatórios |
| `Binary` | `VARBINARY` | conteúdo longo (`size=-1`) |

Cada atributo deve informar `name`, `alias`, `required`, `searchable`,
`audit`, `moduleId` e, quando necessário, `defaultValue`, `size`, `scale` e
`domains`. A PK é marcada em seu atributo com `primaryKey: true`; o modelo usa
`primaryKey: "XPK_{ENTITY}"` como nome técnico da constraint.

Para atributos textuais, usar `VARCHAR` (ou o alias visual `String` antes da
normalização) e informar `size`. Não ativar `searchable` sem pedido explícito:
esse flag cria infraestrutura de busca full-text, não apenas capacidade de
filtro SQL.

## Entity 1:1 relacionada a Pessoa

Para dados próprios de uma strategy de Pessoa, o modelo usual é uma entity
filha com:

1. PK técnica `ID_{ENTITY}`;
2. `ID_PERSON`, do tipo compatível com `CRM_PERSON.ID_PERSON` (`BIGINT`), como
   FK para `CRM_PERSON`;
3. os campos funcionais da strategy.

Exemplo mínimo:

```text
CST_PERSON_CORPORATEDATA
├── ID_CST_PERSON_CORPORATEDATA  PK
├── ID_PERSON                    FK → CRM_PERSON.ID_PERSON
└── DS_CORPORATEDATA             VARCHAR(500), opcional
```

A FK descreve o vínculo com a pessoa. Criar um índice **não único** em
`ID_PERSON` (`INDX_{ENTITY}__ID_PERSON`, `unique: false`). Não usar índice
único em tabelas 1:1 gravadas pelo save mestre-detalhe da plataforma: quando o
detalhe chega sem PK, a plataforma insere o novo registro **antes** de excluir o
anterior, e um índice único rejeita esse insert. A cardinalidade 1:1 é mantida
pelo próprio fluxo (o registro anterior é excluído ao final do save).

## Referências: contrato de publicação

O retorno de download do Studio representa uma FK na forma canônica abaixo,
que é a forma mantida no JSON local:

```json
{
  "name": "FK_CRM_PERSON__CST_PERSON_CORPORATEDATA_ID_PERSON",
  "alias": "person",
  "referenceEntity": "CRM_PERSON",
  "fields": ["ID_PERSON"],
  "referenceFields": ["ID_PERSON"]
}
```

O publicador nativo `inpaas.core.entity.admin.patchEntity()` não lê essa
representação. Ele espera o contrato de publicação abaixo:

```json
{
  "name": "FK_CRM_PERSON__CST_PERSON_CORPORATEDATA_ID_PERSON",
  "alias": "person",
  "entity": "CRM_PERSON",
  "field": "ID_PERSON",
  "fieldRef": "ID_PERSON"
}
```

A conversão da forma canônica para a de publicação é feita no backend Nashorn,
por `inpaas.studio.vscode.utils.publishEntity()`, antes de chamar o serviço de
entity management. Ela aceita as duas formas, exige exatamente um campo local e
um campo relacionado e rejeita valores conflitantes. O contrato atual de
`patchEntity` usa diretamente `reference.entity` para chamar
`EntityCache.get()` e `reference.field` para localizar o atributo local; sem a
conversão, ele falha com `EntityCache.get(null)`.

## Índices, queries e triggers

Índices usam `name`, `unique`, `moduleId`, `fields` e `includes`. Cada item de
`fields` informa `name`, `direction` e, quando necessário, `nullable`; cada
item de `includes` informa `name`. O índice da FK de uma tabela 1:1 gravada
pelo form é `unique: false` (ver acima).

Remover um índice do JSON não o exclui do banco: a publicação não remove
índices existentes. Para relaxar uma restrição, manter o índice e alterar a
propriedade (por exemplo, `unique: true` → `false`); conferir depois em
`sys.indexes`.

Queries usam `id` quando já existentes, `key`, `sql`, `type`, `finalVersion` e
`moduleId`. A primeira query com `type: "F"` é tratada como a query de FK pela
plataforma. Triggers são encaminhadas como objetos da coleção `triggers`.

O `DatabaseEntity` serializado no download expõe o texto SQL como `query`,
enquanto `inpaas.core.entity.admin.patchEntity()` lê `sql` no payload de
publicação. O adaptador Nashorn copia `query` para `sql` e rejeita uma query
com key e SQL vazio antes de chamar `setEntity()`. Um download com query sem
SQL também deve falhar sem sobrescrever o JSON local. Não reconstruir o cache
só com `EntityCacheLoader.createEntityCache(context, null)` para recuperar uma
entity: o `OBJETOBD.TX_JSONQUERIES` pode conter apenas keys, e uma reconstrução
dessas substitui o SQL em memória por `null`.

Essas coleções não devem ser incluídas em uma alteração simples de atributos
sem antes baixar e preservar seu conteúdo. A publicação substitui a coleção
enviada.

## Labels

As labels da entity ficam no JSON local, no objeto `labels`, indexado pela
chave em minúsculas:

- entity: `label.{entity}`;
- atributo: `label.{entity}.{atributo}`.

```json
"labels": {
  "label.cst_x.ds_name": {
    "key": "label.cst_x.ds_name",
    "text": "Nome",
    "translations": { "pt": "Nome", "en": "Name", "es": "Nombre", "fr": "Nom" },
    "pending": true
  }
}
```

- **Download:** `GET /api/vs-code/entities/{entityName}/labels` lê
  `CORE_LABEL` somente para `label.{entity}` e `label.{entity}.{atributo}` dos
  atributos existentes no cache (labels de forms com o mesmo prefixo ficam de
  fora), devolvendo
  `key`, `text` (`DS_DESCRIPTION`) e `translations` (`TX_TRANSLATIONS`). A
  extensão grava esse conteúdo no JSON com `pending: false`. Chaves sem
  registro recebem a própria chave como texto e `translations: {}`.
- **Edição:** o editor visual marca `pending: true` quando o texto muda. Ao
  editar o JSON diretamente, marcar `pending: true` em toda label alterada.
- **Publicação:** `inpaas.studio.vscode.utils.publishEntity()` grava as labels
  depois da entity, pelo DAO `inpaas.devstudio.dao.label`, com o `moduleId`
  recebido em `args.moduleId` (módulo ativo do plugin) ou, na ausência dele, o
  módulo da entity. São gravadas as labels da entity nova, dos atributos novos
  (sem `id`) e as marcadas como `pending`. Labels de outras entities nunca são
  gravadas.

Validação obrigatória, feita antes de chamar `set()`: cada label gravada
precisa de `text` diferente da chave e de tradução em **todos** os locales de
`CORE_LANGUAGE` (os mesmos de `GET /api/studio/languages`). Se faltar
qualquer uma, a publicação é recusada com a lista de chaves e locales
pendentes e nada é gravado. Não fixar a lista de locales.

O publicador define `title` igual à chave na entity e em todos os atributos
antes de chamar `inpaas.devstudio.service.entitymanagement.set()`. Assim o
serviço não regrava a label a partir do `title` com um único idioma — o que
apagaria as demais traduções — e as labels passam a vir exclusivamente do
objeto `labels`.

`CORE_LABEL` é global. Ao criar uma label para uma chave que já existe, mostrar
o texto atual ao usuário e confirmar que representa o mesmo conceito. Não
criar labels por SQL.

## Confirmação antes de publicar

Antes de qualquer publicação, apresentar ao usuário, na própria conversa:

- **entity nova:** a estrutura completa — nome, módulo (id, key e title),
  PK, cada atributo com tipo, tamanho/escala, obrigatoriedade, default,
  domínio e audit, FKs, índices e as labels com todas as traduções;
- **entity existente:** somente o diff em relação ao modelo baixado —
  atributos incluídos, alterados ou removidos, mudanças em coleções enviadas
  (`references`, `indexes`, `queries`, `triggers`) e labels novas ou
  alteradas. Destacar qualquer remoção, pois a coleção enviada substitui a
  atual.

Publicar somente depois de uma confirmação explícita do usuário para aquele
conteúdo. Uma confirmação anterior não vale para uma versão alterada do
modelo.

## Publicação, refresh e validação

O payload de publicação é:

```json
{ "model": { "name": "...", "module": 0, "attributes": [], "labels": {} }, "moduleId": 0 }
```

`moduleId` é o `id` do módulo ativo, usado nas labels. A resposta é
`{ id, message, created, labels, refreshRequired }`, em que `labels` lista as
chaves gravadas.

Sequência após a confirmação:

1. `POST /api/vs-code/entities/publish` com o modelo — publica a entity e
   grava as labels;
2. refresh do ambiente em uma requisição separada: `POST /api/instance/refresh`
   (`InstanceConfigAPI`, que chama `InstanceContext.refreshEnvironment()`).
   O `installEntityPackage` já chama esse método, mas dentro da transação da
   publicação; os metadados de entity ficam em cache e a plataforma precisa
   relê-los depois do commit;
3. baixar novamente a entity (`inPaaS: Download Entity`) e conferir:
   - PK e tipos físicos dos atributos;
   - FKs em `references` e nos atributos correspondentes;
   - tamanho e obrigatoriedade dos textos;
   - módulo da entity e dos atributos;
   - labels e traduções de cada chave, e sua associação ao módulo.

Em caso de falha, capturar o stack trace antes de tentar variações do modelo.
Identificar a camada que falhou — adaptador VS Code, service de entity ou
schema — e corrigir o contrato nessa camada. Não tentar publicar repetidamente
com formatos deduzidos.

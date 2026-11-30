# Sources de backend chamados pelo frontend (EAI services)

Todo source Nashorn de backend (Business Delegate, tipo 2, ou outro que exporte
funções) pode ser chamado do frontend por:

```text
/api/eai-services/{source}/{método}      GET | POST | DELETE   (não há PUT)
```

## Como a rota funciona

A rota é atendida pelo REST Service do produto
`plusoftcrm.libs.api.eai-services` (publicado como `/api/eai-services`):

```javascript
if (serviceName.indexOf('.') > 0) return require(serviceName)[methodName](data);
else return src.require(serviceName)[methodName](data);
```

- `{source}` com ponto é a **chave** do source (`DS_KEY`, única) — usar em
  código novo: `/api/eai-services/omni.garden.main.services.pessoas/find`.
- `{source}` sem ponto é o **nome** (`DS_PATTERNNAME`, ex.
  `CorporateIdentificationUtils`), resolvido por `plusoftcrm.libs.main.source`
  como o primeiro `CORE_PATTERN` com esse nome em ordem de `ID_PATTERN`. O nome
  **não é único**: só usar quando o padrão do projeto já o fizer.
- Exige usuário autenticado (`DO_ALLOWANON = N` no REST Service).
- **Não há checagem de permissão nem de método**: toda função exportada pelo
  source fica pública para qualquer usuário logado. Exportar apenas o que o
  frontend deve chamar e validar permissão dentro do método (ver
  [`permissions.md`](permissions.md)).

A plataforma também possui a rota nativa `/eai/services/{DS_PATTERNNAME}/{método}`
(`PatternWebService`), restrita a sources do tipo REST Service (1) e com acesso
anônimo conforme o source. Para Business Delegates, usar `/api/eai-services`.

## Contrato do método

```javascript
function find(data) { ... return resultado; }
```

- `data` é um único `java.util.Map` com os parâmetros da query string, do corpo
  e do caminho (`_serviceName`/`_methodName` já removidos). Ler com
  `data.get('campo')` (ou `data.campo`); listas e objetos do corpo JSON chegam
  como `java.util.List`/`Map` (`.size()`, `.get(i)`). Parâmetros de GET chegam
  como texto.
- O retorno (objeto, array, `TO`, resultado de `knex…find()`) é serializado em
  JSON. Converter `java.util.Map` para objeto JS quando montar estruturas novas.
- Erro lançado (`throw new Error('…')` ou `UserException`) volta como HTTP 500
  com `{ statusCode, message, error }`. Método inexistente também gera 500
  (`No such property '…' exposed in '…' module.`).

## Modelo

Backend (source tipo Business Delegate no módulo ativo, chave
`{módulo}.services.{assunto}` ou o padrão do projeto):

```javascript
module.exports = (function () {
  'use strict';

  var src = require('plusoftcrm.libs.main.source')();

  function find(data) {
    var permissions = require('plusoftcrm.libs.main.permission')
      .mapPermissions('omni.garden.main.permission.pessoas');
    if (!permissions.get('view')) throw new Error('Acesso negado.');

    var term = String(data.get('term') || '').trim();
    if (!term) return [];

    return src.knex('CRM_PERSON')
      .select('ID_PERSON')
      .select('DS_PERSON')
      .where('DS_PERSON', 'like', term + '%')
      .find();
  }

  return { find: find };   // só o que o frontend pode chamar
})();
```

Frontend (JS do form ou da strategy):

```javascript
$.ajax({
  url: '/api/eai-services/omni.garden.main.services.pessoas/find',
  type: 'POST',
  contentType: 'application/json',
  data: JSON.stringify({ term: localScope.find('#txt-term').val() })
}).done(function (rows) {
  // usar rows
}).fail(function (xhr) {
  var error = xhr.responseJSON || {};
  $.notify(error.message || 'Erro ao consultar.', { className: 'error' });
});
```

Para DataTable server-side, o método devolve o contrato do DataTables — ver
[`frontend-plugins.md`](frontend-plugins.md#datatable-com-serviço-eai-customizado).
O proxy local encaminha `/api` e `/eai` para o ambiente, então as mesmas URLs
funcionam no desenvolvimento local.

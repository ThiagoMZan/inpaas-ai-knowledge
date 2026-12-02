# Versionamento e testes de projetos (git + Playwright)

A plataforma grava sources, forms e entities no banco do ambiente e não guarda
histórico de quem alterou o quê. A pasta local do projeto é o único lugar onde
uma alteração pode ser registrada. Por isso, cada projeto vira um repositório
git próprio, e cada alteração entregue é registrada junto com os testes que a
cobrem.

A skill `inpaas-project-tracking` executa este procedimento com o CLI
`scripts/project.js`.

## Preparação do projeto

Feita sob pedido, uma vez por projeto, a partir da raiz:

```powershell
node ..\inpaas-ai-knowledge\skills\inpaas-project-tracking\scripts\project.js init
```

O comando é idempotente e não sobrescreve arquivos existentes. Ele:

| Item | Conteúdo |
| --- | --- |
| git | `git init -b main` na raiz do projeto (recusa se a pasta estiver dentro de outro repositório). |
| `.gitignore` | `start-local.js`, `start-local.ps1` (credenciais), `node_modules/`, `test-results/`, `playwright-report/`, `tests/.auth/` (sessão), `.playwright-mcp/` (capturas do MCP). |
| `.gitattributes` | `* -text`: o git não converte fim de linha. |
| `.mcp.json` | Servidor `playwright` (`@playwright/mcp`) com `--isolated --storage-state tests/.auth/user.json --output-dir .playwright-mcp`. |
| `package.json` | Scripts `test`, `test:auth`, `test:report` e a dependência `@playwright/test`. |
| Templates | `playwright.config.js`, `tests/support/platform.js`, `tests/auth.setup.js`, `tests/smoke.spec.js`. |

Em seguida, instala o Chromium do Playwright e valida o login. Depois do
`init`, a sessão do agente precisa ser recarregada para as ferramentas do MCP
aparecerem. No Codex, que não lê `.mcp.json`, o servidor equivalente é
configurado em `~/.codex/config.toml` com os mesmos argumentos.

Nada é commitado pelo `init`: o primeiro commit (estado inicial do projeto) é
feito quando o usuário pedir.

## Credenciais e sessão

- A configuração dos testes lê `PLATFORM_API_URL`, `PLATFORM_API_USER` e
  `PLATFORM_API_PASSWORD`. Na ausência dessas variáveis, usa as constantes do
  `start-local.js` do projeto (`platformApiUrl`, `platformApiUser`,
  `configuredApiPassword`) ou as atribuições do `start-local.ps1`. São as
  mesmas credenciais do servidor local.
- Os testes acessam o ambiente diretamente, e não o proxy local: o proxy
  descarta cookies e injeta Basic Auth, o que não estabelece a sessão de
  navegação da plataforma.
- `tests/auth.setup.js` faz login pela tela padrão do Omni (`#login__username`,
  `#login__password`, `button[aria-label="login"]`). O login termina quando o
  `<html>` deixa de ter a classe `login-page`. Uma mensagem em `.baseError` ou o
  campo `#login__mfa` encerra o setup com erro. Usuários com MFA não podem ser
  automatizados.
- A sessão é gravada em `tests/.auth/user.json`. Ela é reutilizada pelos specs
  (`storageState`) e pelo MCP (`--storage-state`), de modo que o navegador do
  agente abre a plataforma já autenticado, sem a senha passar pelas
  ferramentas do MCP. Quando uma página voltar ao login, executar
  `project.js auth` e fechar o navegador do MCP (`browser_close`) antes da
  próxima navegação.

## Fluxo de uma alteração

Todo este procedimento (preparação, verificação no navegador, specs, status e
commit) é executado somente quando o usuário pedir explicitamente; não é uma
etapa automática de cada alteração.

1. `project.js status` antes de começar. Alterações pendentes que não fazem
   parte do pedido devem ser apontadas ao usuário, para não se misturarem no
   mesmo registro.
2. A alteração é feita com a skill específica (entity, form, strategy, Vue…).
3. Verificação exploratória com o MCP: abrir a tela real (`/forms/{key}`,
   `/api/vue/render/form/{key}` ou o caminho do menu), exercitar a alteração,
   ler o console e as requisições (erros de JavaScript, HTTP ≥ 500) e relatar o
   que foi observado.
4. Teste de regressão, quando a alteração tem comportamento observável:
   `tests/{área}/{recurso-ou-funcionalidade}.spec.js`, executado com
   `npx playwright test <arquivo>`. Os helpers ficam em
   `tests/support/platform.js`: `openForm(page, key, query)`,
   `openVueForm(page, key, query)` e `trackErrors(page, { ignore })`.
5. Registro: `project.js status` e `project.js summary` produzem a lista de
   recursos e o rascunho da mensagem. **O commit é feito somente quando o
   usuário pedir**, e um commit contém a alteração e os seus testes.

Formato da mensagem:

```text
Adiciona seção de dados complementares na Pessoa

Pedido: chamado 1234 — cadastro de NFL por pessoa.

Recursos:
- entity crm_person_nfl (novo)
- form plusoftcrm.custom.forms.person.strategy.nfl (novo)

Testes:
- person/nfl.spec.js (novo)
```

## Regras

- **Restaurar é publicar.** Com o servidor local ativo, `git checkout`,
  `restore`, `reset`, `stash` ou `pull` sobre `source/` e `forms/` reescrevem
  arquivos, e o servidor publica o conteúdo restaurado no ambiente. Usar
  somente quando o usuário pedir uma reversão, avisando antes. Entities não são
  publicadas automaticamente.
- `* -text` é obrigatório: uma conversão LF/CRLF numa operação do git mudaria os
  bytes e provocaria uma publicação.
- Um `.entity.json` alterado só é registrado depois de publicado; salvar o
  arquivo não publica.
- Alterações feitas direto no Studio não aparecem no repositório até o recurso
  ser baixado de novo.
- O ambiente é compartilhado e grava em banco: os testes rodam com um worker,
  sem paralelismo. Specs que criam ou alteram dados exigem acordo do usuário,
  usam dados identificáveis (`PWTEST {data}`), limpam o que criaram e nunca
  rodam contra produção.
- Seletores usam ids e nomes do XML do form ou rótulos visíveis (`getByRole`,
  `getByLabel`), sem esperas fixas nos specs.
- Credenciais, URLs de ambientes e dados de clientes não entram neste
  repositório nem nos commits do projeto.

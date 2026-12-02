# Base de conhecimento operacional inPaaS

Este repositório é a fonte compartilhada de conhecimento e instruções
operacionais para agentes que atuam em projetos inPaaS. Ele não contém o
runtime, a extensão VS Code nem fontes de projetos.

## Antes de atuar

Leia integralmente os documentos aplicáveis em `docs/`:

- `platform.md` para contratos de sources, forms, Nashorn e execução local;
- `form-design.md` para leitura, criação ou alteração do XML de design de
  forms tradicionais;
- `form-data-binding.md` para fields ligados a entities, save e
  mestre-detalhe;
- `form-strategy.md` para extensões de forms do produto (strategy, component,
  business strategy), incluindo os forms de Pessoa e Ocorrência;
- `read-only-detail-forms.md` para fichas HTML somente leitura baseadas em
  pattern;
- `corporate-identification.md` para busca ou identificação corporativa de
  pessoas;
- `frontend-plugins.md` para HTML, CSS ou plugins JavaScript/jQuery;
- `labels.md` para criação, alteração, consulta ou remoção de labels e
  traduções;
- `import-layouts.md` para arquivos de entrada, layouts de importação ou
  mapeamento de colunas para entidades.
- `entity-management.md` para criação, alteração e publicação de entities,
  atributos, PKs, FKs, índices e labels.
- `task-scheduler.md` para consultar e cadastrar tarefas recorrentes do
  Scheduler vinculadas a sources.
- `eai-services.md` para expor métodos de sources de backend ao frontend
  (`/api/eai-services/{source}/{método}`);
- `permissions.md` para permissões (`CORE_PERMISSION`, concessões por grupo,
  proteção de forms e menus, verificação em sources e frontend);
- `report-catalogs.md` para catálogos do Report Builder (tabelas e campos de
  catálogo, publicação, catálogos espec e packer deployer).
- `project-tracking.md` para versionamento do projeto com git, registro de
  alterações (commits) e testes com Playwright (MCP e specs).

Leia também o `AGENTS.md` do projeto em que o trabalho será realizado. As
regras do projeto complementam esta base, sem repetir regras reutilizáveis.

## Skills

`skills/` contém skills no formato `SKILL.md`, usadas por Claude Code e Codex.
Elas são instaladas por junction com
`inpaas-dev-kit/scripts/install-ai-skills.ps1`, de modo que atualizar esta base
atualiza as skills.

- `inpaas-entity-management`: criação, alteração, validação e publicação de
  entities e suas labels, com o CLI `scripts/entity.js`. Ao usar a skill, ela
  substitui a leitura integral de `entity-management.md`, que permanece como
  referência detalhada.
- `inpaas-form-design`: design (XML) de forms tradicionais, modais e seções,
  com o CLI `scripts/form.js` (tree, validate, diff, generate, strategy) e o
  catálogo `references/catalog.md` extraído da plataforma.
- `inpaas-form-strategy`: análise e criação de form strategies de forms do
  produto (seção com tabela 1:1, source isolado, hooks), com o CLI
  `scripts/strategy.js`.
- `inpaas-permissions`: consulta, criação, vínculo a forms e concessão de
  permissões, com o CLI `scripts/permission.js`.
- `inpaas-import-layouts`: análise de arquivos, mapeamento, simulação do
  importador, publicação de layouts e strategy de importação, com o CLI
  `scripts/layout.js`.
- `inpaas-report-catalogs`: catálogos do Report Builder (adicionar tabelas e
  campos, cópia espec, validação, diff e publicação), com o CLI
  `scripts/catalog.js`.
- `inpaas-project-tracking`: versionamento do projeto com git e testes com
  Playwright (setup, MCP com sessão salva, specs, status por recurso e
  rascunho de commit), com o CLI `scripts/project.js`.
- `shared/`: utilitários comuns às skills (ex.: `active-module.js`, que lê o
  módulo selecionado no plugin).

Uma regra alterada em `docs/` deve ser refletida na skill correspondente, e
vice-versa.

## Manutenção desta base

- Atualize aqui um comportamento reutilizável confirmado da plataforma.
- Mantenha decisões de negócio, credenciais, URLs de ambientes e dados de
  clientes fora deste repositório.
- Preserve a estrutura e os contratos existentes; mudanças incompatíveis
  devem explicar a migração no documento afetado e no `CHANGELOG.md`.
- Não transforme documentação em uma ordem para executar ações destrutivas ou
  publicar recursos sem solicitação explícita do usuário.
- Proponha um novo documento somente quando o tema não pertencer claramente a
  um documento existente.

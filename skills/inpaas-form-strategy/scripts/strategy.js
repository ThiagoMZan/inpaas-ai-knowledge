#!/usr/bin/env node
'use strict';

/*
 * inPaaS form strategy CLI — skill inpaas-form-strategy.
 *
 *   node strategy.js analyze <FORM_KEY>
 *   node strategy.js create <FORM_KEY> --name <nomefuncional> --function "<Nome da Função>"
 *        [--parent "<Função Pai>"] [--module <id>]
 *        [--entity <ENTITY> --columns <C1,C2|all> [--master <ENTITY_MESTRE>] [--title <label.key>]]
 *        [--with-beforeset] [--record <id>] [--dry-run]
 *
 * `create` cria (ou reaproveita) o form strategy `{FORM_KEY}.strategy.{name}` e o
 * source isolado de mesma chave no módulo ativo do plugin, publica a seção gerada
 * a partir da entity, escreve o beforeRender que carrega o detalhe 1:1 e confere.
 * Não cria nem publica entities (use inpaas-entity-management antes).
 *
 * Globais: --root <projeto> (padrão: diretório atual), --server <url>.
 */

const fs = require('fs');
const path = require('path');
const { spawnSync } = require('child_process');

const FORM_JS = path.join(__dirname, '..', '..', 'inpaas-form-design', 'scripts', 'form.js');
const ACTIVE_MODULE = path.join(__dirname, '..', '..', 'shared', 'active-module.js');

// Nome da função pai dos forms mais usados (convenção `{Função Pai} | Strategy | {Nome}`).
const KNOWN_PARENTS = {
  'plusoftcrm.person.forms.crm_ticket.crm_person.edit': { parent: 'Pessoa Edição', master: 'CRM_PERSON' },
  'plusoftcrm.case.forms.crm_ticket.crm_case.edit': { parent: 'Ocorrência Edição', master: 'CRM_CASE' }
};

function parseArgs(argv) {
  const args = { _: [] };
  for (let i = 0; i < argv.length; i++) {
    const value = argv[i];
    if (value.startsWith('--')) {
      const name = value.slice(2);
      const next = argv[i + 1];
      if (next !== undefined && !next.startsWith('--')) { args[name] = next; i++; }
      else args[name] = true;
    } else args._.push(value);
  }
  return args;
}

const args = parseArgs(process.argv.slice(2));
const root = path.resolve(args.root || process.cwd());
const serverUrl = (function () {
  if (args.server) return String(args.server);
  if (process.env.INPAAS_SERVER_URL) return process.env.INPAAS_SERVER_URL;
  try {
    const settings = JSON.parse(fs.readFileSync(path.join(root, '.vscode', 'settings.json'), 'utf8'));
    if (settings['inpaas.serverUrl']) return settings['inpaas.serverUrl'];
  } catch (ignore) { /* sem settings */ }
  return 'http://127.0.0.1:8080';
})();

const log = message => console.log(message);
const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));

async function http(method, route, body) {
  let response;
  try {
    response = await fetch(new URL(route, serverUrl), {
      method,
      headers: Object.assign({ Accept: 'application/json' }, body ? { 'Content-Type': 'application/json; charset=utf-8' } : {}),
      body: body ? JSON.stringify(body) : undefined,
      signal: AbortSignal.timeout(180000)
    });
  } catch (error) {
    throw new Error('Servidor local indisponível em ' + serverUrl + '. Inicie o start-local do projeto.');
  }
  const text = await response.text();
  let data = null;
  try { data = text ? JSON.parse(text) : null; } catch (ignore) { data = text; }
  if (!response.ok || (data && data.error && data.statusCode)) {
    throw new Error(method + ' ' + route + ': ' + String(data && (data.detail || data.message || data.error) || 'HTTP ' + response.status));
  }
  return data;
}

async function sqlRows(sql) {
  if (!/^\s*select\b/i.test(sql)) throw new Error('Somente SELECT.');
  const data = await http('POST', '/api/studio/dbexplorer/v2/run', { offset: 1, limit: 200, cmd: Buffer.from(sql, 'utf8').toString('base64'), txt: sql });
  return (data.list || []).map(row => {
    const item = {};
    data.fields.forEach((field, index) => { item[field.toLowerCase()] = row[index]; });
    return item;
  });
}

function runForm(params, input) {
  const result = spawnSync(process.execPath, [FORM_JS].concat(params, ['--root', root, '--server', serverUrl]), { encoding: 'utf8', input });
  return { code: result.status, out: result.stdout || '', err: result.stderr || '' };
}

function quote(value) {
  if (!/^[\w.-]+$/.test(value)) throw new Error('Valor inválido para SQL: ' + value);
  return '\'' + value + '\'';
}

function pascal(text) {
  return String(text).split(/[._-]+/).filter(Boolean).map(part => part[0].toUpperCase() + part.slice(1)).join('');
}

function resolveModule() {
  if (args.module) return { id: Number(args.module), key: '(informado)', title: '' };
  const active = require(ACTIVE_MODULE).readActiveModule(root, serverUrl);
  if (!active.module) throw new Error(active.error);
  return active.module;
}

async function loadEntity(name) {
  const local = path.join(root, 'entities', String(name).toLowerCase() + '.entity.json');
  if (fs.existsSync(local)) return JSON.parse(fs.readFileSync(local, 'utf8'));
  return http('GET', '/api/vs-code/entities/' + encodeURIComponent(name));
}

function masterFkOf(model, master) {
  const reference = (model.references || []).find(item => String(item.referenceEntity || item.entity).toUpperCase() === String(master).toUpperCase());
  if (!reference) return null;
  return reference.field || (reference.fields && reference.fields[0]);
}

// ---------------------------------------------------------------- templates

function sourceTemplate(info) {
  const lines = [
    '/*',
    ' * ' + info.sourceName,
    ' * ' + info.key,
    ' *',
    ' * Business strategy isolada do bloco "' + info.functionName + '" de',
    ' * ' + info.formKey + ' (form strategy de mesma chave).',
    ' * Hooks despachados por plusoftcrm.libs.pattern.strategy.',
    ' */',
    'module.exports = (function() {',
    '\t\'use strict\';',
    '',
    '\tvar src = require(\'plusoftcrm.libs.main.source\')();',
    ''
  ];
  const exportsList = [];
  if (info.detail) {
    const d = info.detail;
    lines.push(
      '\t/*',
      '\t * Carrega o registro 1:1 de ' + d.entity + ' em `data` para preencher os fields',
      '\t * da seção. A PK alimenta o hidden do detalhe; com ela o save mestre-detalhe',
      '\t * da plataforma faz update do registro existente.',
      '\t */',
      '\tfunction beforeRender(args) {',
      '\t\tif (args.renderContext.getFormField()) return;',
      '',
      '\t\tvar data = args.data;',
      '\t\tvar masterId = data ? data.get(\'' + d.masterPk.toLowerCase() + '\') : null;',
      '\t\tif (!masterId) return;',
      '',
      '\t\tvar detail = src.knex(\'' + d.entity + '\')',
      d.columns.map(column => '\t\t\t.select(\'' + column + '\')').join('\n'),
      '\t\t\t.where(\'' + d.fk + '\', masterId)',
      '\t\t\t.first();',
      '',
      '\t\tif (!detail) return;',
      '',
      d.columns.map(column => '\t\tdata.put(\'' + column.toLowerCase() + '\', detail.' + column.toLowerCase() + ');').join('\n'),
      '\t}',
      ''
    );
    exportsList.push('beforeRender');
    if (args['with-beforeset']) {
      lines.push(
        '\t/*',
        '\t * Completa a PK do detalhe quando o form foi salvo sem recarregar',
        '\t * (hidden vazio): mantém a PK do detalhe em vez de inserir e excluir.',
        '\t */',
        '\tfunction beforeSet(args) {',
        '\t\tvar id = args.id;',
        '\t\tvar children = args.data.get(\'children\');',
        '\t\tif (id == null || !children) return;',
        '',
        '\t\tvar entityId = Java.type(\'br.com.inpaas.entity.context.InstanceContext\')',
        '\t\t\t.getInstance().getCache().get(\'' + d.entity + '\').getId();',
        '\t\tvar list = null;',
        '\t\tchildren.keySet().forEach(function (key) {',
        '\t\t\tif (Number(key) === Number(entityId)) list = children.get(key);',
        '\t\t});',
        '\t\tif (!list || list.isEmpty() || list.get(0).get(\'' + d.pk.toLowerCase() + '\')) return;',
        '',
        '\t\tvar current = src.knex(\'' + d.entity + '\').select(\'' + d.pk + '\')',
        '\t\t\t.where(\'' + d.fk + '\', id).first();',
        '\t\tif (current) list.get(0).put(\'' + d.pk.toLowerCase() + '\', current.' + d.pk.toLowerCase() + ');',
        '\t}',
        ''
      );
      exportsList.push('beforeSet');
    }
  } else {
    lines.push('\t// Hooks do bloco: beforeRender(args), beforeSet(args), afterSet(args).', '');
  }
  lines.push('\treturn {');
  lines.push(exportsList.map(name => '\t\t\'' + name + '\': ' + name).join(',\n'));
  lines.push('\t};', '', '})();', '');
  return lines.join('\n');
}

function jsTemplate(info) {
  return [
    '/*',
    ' * ' + info.key,
    ' * Comportamento do bloco "' + info.functionName + '". Delegar eventos a partir do',
    ' * escopo do form; não alterar o JavaScript do form base.',
    ' */',
    '(function ($) {',
    '\t\'use strict\';',
    '',
    '\tvar localScope;',
    '',
    '\tfunction onload(scope) {',
    '\t\tlocalScope = scope;',
    '\t}',
    '',
    '\tdynaform.onload(onload);',
    '',
    '})(jQuery);',
    ''
  ].join('\n');
}

// ---------------------------------------------------------------- comandos

function cmdAnalyze(formKey) {
  const result = runForm(['strategy', formKey]);
  process.stdout.write(result.out);
  if (result.code) { process.stderr.write(result.err); process.exitCode = 1; }
}

async function waitFor(check, label) {
  for (let attempt = 1; attempt <= 10; attempt++) {
    if (await check()) return true;
    await sleep(3000);
  }
  throw new Error('Tempo esgotado aguardando ' + label + '. Verifique se a publicação automática do start-local está ativa.');
}

async function cmdCreate(formKey) {
  if (!formKey || !/^[\w.-]+$/.test(formKey)) throw new Error('Informe a chave do form base.');
  const name = String(args.name || '').trim().toLowerCase();
  if (!/^[a-z0-9]+$/.test(name)) throw new Error('--name deve ser o nome funcional: minúsculo, sem espaços nem pontos (ex.: nfl).');
  if (!args.function) throw new Error('Informe --function "<Nome da Função>" para o nome do form.');
  const known = KNOWN_PARENTS[formKey] || {};
  const parent = args.parent || known.parent;
  if (!parent) throw new Error('Informe --parent "<Função Pai>" (ex.: "Pessoa Edição").');
  const key = formKey + '.strategy.' + name;
  const formName = parent + ' | Strategy | ' + String(args.function).trim();
  const sourceName = pascal(formKey.replace(/^.*?\.forms\./, '') + '.strategy.' + name);
  const module = resolveModule();
  log('Módulo: ' + module.id + ' ' + module.key + (module.title ? ' (' + module.title + ')' : ''));

  // 1. form base, pattern e pontos de extensão
  const [base] = await sqlRows('SELECT F.DS_KEY AS FORM_KEY, P.DS_KEY AS PATTERN_KEY, O.DS_OBJETOBD AS ENTITY_NAME FROM FORMULARIO F ' +
    'LEFT JOIN CORE_PATTERN P ON P.ID_PATTERN = F.ID_PATTERN LEFT JOIN OBJETOBD O ON O.ID_OBJETOBD = F.ID_OBJETOBD WHERE F.DS_KEY = ' + quote(formKey));
  if (!base) throw new Error('Form base não encontrado: ' + formKey);
  const analysis = runForm(['strategy', formKey]);
  if (analysis.code) throw new Error('Falha na análise: ' + analysis.err);
  const composes = /`addForm`[^\n]*: sim/.test(analysis.out);
  const hooksLine = (/Hooks encaminhados: (.*)/.exec(analysis.out) || [])[1] || '';
  log('Pattern: ' + base.pattern_key + ' | addForm: ' + (composes ? 'sim' : 'não') + ' | hooks: ' + hooksLine);
  if (!/plusoftcrm\.libs\.pattern\.strategy`?: sim/.test(analysis.out)) throw new Error('O pattern do form não usa plusoftcrm.libs.pattern.strategy; não há ponto de extensão.');
  if (args.entity && !composes) throw new Error('O pattern não chama addForm: fields de strategy não seriam renderizados.');
  if (args.entity && !/beforeRender/.test(hooksLine)) throw new Error('O pattern não encaminha beforeRender: o detalhe não seria carregado.');
  if (args['with-beforeset'] && !/beforeSet/.test(hooksLine)) throw new Error('O pattern não encaminha beforeSet.');

  // 2. detalhe 1:1
  let detail = null;
  if (args.entity) {
    const model = await loadEntity(args.entity);
    const master = String(args.master || known.master || base.entity_name || '').toUpperCase();
    const fk = masterFkOf(model, master);
    if (!fk) throw new Error(model.name + ' não tem FK para ' + master + '; modele a referência antes (inpaas-entity-management).');
    const pk = (model.attributes.find(attribute => attribute.primaryKey) || {}).name;
    const wanted = args.columns === 'all' || args.columns === true || !args.columns
      ? model.attributes.filter(attribute => !attribute.primaryKey && attribute.name !== fk).map(attribute => attribute.name)
      : String(args.columns).split(',').map(column => column.trim().toUpperCase());
    const masterModel = await http('GET', '/api/vs-code/entities/' + encodeURIComponent(master));
    const masterPk = ((masterModel.attributes || []).find(attribute => attribute.primaryKey) || {}).name || fk;
    detail = { entity: model.name, pk, fk, masterPk, columns: [pk].concat(wanted.filter(column => column !== pk && column !== fk)), master };
    log('Detalhe: ' + model.name + ' (PK ' + pk + ', FK ' + fk + ' → ' + master + ') colunas ' + detail.columns.slice(1).join(', '));
  }

  if (args['dry-run']) {
    log('\n[dry-run] criaria: form ' + key + ' "' + formName + '" e source ' + key + ' (' + sourceName + ') no módulo ' + module.id + '.');
    if (detail) log(sourceTemplate({ key, sourceName, formKey, functionName: args.function, detail }));
    return;
  }

  // 3. form strategy
  const [existingForm] = await sqlRows('SELECT DS_KEY, ID_MODULE FROM FORMULARIO WHERE DS_KEY = ' + quote(key));
  if (existingForm) {
    log('Form já existe (módulo ' + existingForm.id_module + '): reaproveitando.');
  } else {
    const created = await http('POST', '/api/studio/modules/' + module.id + '/forms', { key, name: formName, module: module.id, type: 'v1' });
    log('Form criado: id ' + created.id + ' "' + created.name + '"');
  }
  await http('GET', '/__platform/form?key=' + encodeURIComponent(key));
  const base2 = key.split('.').pop();
  const folder = path.join(root, 'forms', key);
  const jsFile = path.join(folder, base2 + '.js');
  if (!existingForm) fs.writeFileSync(jsFile, jsTemplate({ key, functionName: args.function }), 'utf8');

  // 4. design
  if (detail) {
    const widgetId = 'wdg-' + name;
    const generated = runForm(['generate', 'section', '--entity', detail.entity, '--columns', detail.columns.slice(1).join(','),
      '--master', detail.master, '--widget-id', widgetId, '--title', args.title || ('label.' + detail.entity.toLowerCase())]);
    if (generated.code) throw new Error('Falha ao gerar a seção: ' + generated.err);
    const xml = /<design>[\s\S]*<\/design>/.exec(generated.out)[0] + '\n';
    const candidate = path.join(require('os').tmpdir(), 'inpaas-strategy-' + name + '.xml');
    fs.writeFileSync(candidate, xml, 'utf8');
    const validation = runForm(['validate', key, '--file', candidate]);
    process.stdout.write(validation.out);
    if (validation.code) throw new Error('Validação do design falhou; nada foi gravado.');
    fs.writeFileSync(path.join(folder, base2 + '.xml'), xml, 'utf8');
    await waitFor(async () => /Sem diferenças\./.test(runForm(['diff', key]).out), 'a publicação do design');
    log('Design publicado.');
  }

  // 5. source isolado
  const [existingSource] = await sqlRows('SELECT DS_KEY, ID_MODULE FROM CORE_PATTERN WHERE DS_KEY = ' + quote(key));
  if (existingSource) {
    log('Source já existe (módulo ' + existingSource.id_module + '): não sobrescrito; revise os hooks manualmente.');
  } else {
    const source = await http('POST', '/api/studio/sources', { type: 2, key, name: sourceName, module: module.id });
    log('Source criado: id ' + source.id + ' ' + source.name);
    const downloaded = await http('GET', '/__platform/source?key=' + encodeURIComponent(key));
    const file = path.join(root, downloaded.relativePath);
    const content = sourceTemplate({ key, sourceName, formKey, functionName: args.function, detail });
    fs.writeFileSync(file, content, 'utf8');
    await waitFor(async () => {
      const remote = await http('GET', '/api/vs-code/sources/' + encodeURIComponent(key));
      // A plataforma remove a quebra de linha final: comparar sem espaços nas pontas.
      return String(remote.content || '').replace(/\r/g, '').trim() === content.replace(/\r/g, '').trim();
    }, 'a publicação do source');
    log('Source publicado.');
  }

  // 6. conferência
  const after = runForm(['strategy', formKey]);
  log('\n' + after.out.split('\n').filter(line => line.includes(key)).join('\n'));
  const alerts = after.out.split('## Alertas')[1] || '';
  const mine = alerts.split('\n').filter(line => line.includes(key) || (detail && line.includes(detail.entity)));
  log(mine.length ? 'Alertas do bloco:\n' + mine.join('\n') : 'Sem alertas para o bloco.');

  if (args.record && detail) {
    const html = await (await fetch(new URL('/forms/' + formKey + '/' + args.record, serverUrl))).text();
    const ok = html.includes('id="wdg-' + name + '"') && html.includes('/includes/' + key + '/js/');
    log('Renderização do registro ' + args.record + ': ' + (ok ? 'seção e JS presentes' : 'seção NÃO encontrada'));
  }
}

async function main() {
  const [command, target] = args._;
  if (command === 'analyze') return cmdAnalyze(target);
  if (command === 'create') return cmdCreate(target);
  log('Uso: node strategy.js <analyze|create> <FORM_KEY> ... (veja o cabeçalho do script)');
  process.exitCode = command ? 1 : 0;
}

main().catch(error => {
  console.error('ERRO: ' + error.message);
  process.exitCode = 1;
});

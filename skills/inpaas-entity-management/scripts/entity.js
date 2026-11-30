#!/usr/bin/env node
'use strict';

/*
 * inPaaS entity CLI — skill inpaas-entity-management.
 *
 * Usa o servidor local do kit (proxy autenticado) e grava os modelos em
 * {root}/entities/{entity}.entity.json. Sem dependências; Node 18+.
 *
 *   node entity.js modules [filtro]
 *   node entity.js languages
 *   node entity.js exists <ENTITY>
 *   node entity.js get <ENTITY> [--force]
 *   node entity.js active-module            (módulo selecionado no plugin)
 *   node entity.js validate <ENTITY|arquivo> [--module <id>]
 *   node entity.js diff <ENTITY|arquivo> [--module <id>]
 *   node entity.js publish <ENTITY|arquivo> [--module <id>] --confirmed [--allow-destructive]  (padrão: módulo ativo do plugin)
 *   node entity.js refresh
 *
 * Opções globais: --root <pasta do projeto> (padrão: diretório atual),
 * --server <url> (padrão: INPAAS_SERVER_URL, inpaas.serverUrl de
 * .vscode/settings.json ou http://127.0.0.1:8080).
 */

const fs = require('fs');
const path = require('path');

const LOGICAL_TYPES = {
  VARCHAR: 'String', NVARCHAR: 'Unicode', CHAR: 'Char', BIGINT: 'Long', INT: 'Integer',
  DATETIME: 'Datetime', DATE: 'Date', NUMERIC: 'Numeric', VARBINARY: 'Binary'
};
const VALID_TYPES = new Set(Object.values(LOGICAL_TYPES));
const ATTRIBUTE_FIELDS = ['type', 'size', 'scale', 'required', 'defaultValue', 'alias', 'searchable', 'audit', 'primaryKey', 'domains'];
const COLLECTIONS = { references: 'name', indexes: 'name', queries: 'key', triggers: 'name' };

// ---------------------------------------------------------------- argumentos

function parseArgs(argv) {
  const args = { _: [] };
  for (let i = 0; i < argv.length; i++) {
    const value = argv[i];
    if (value.startsWith('--')) {
      const name = value.slice(2);
      const next = argv[i + 1];
      if (next !== undefined && !next.startsWith('--')) { args[name] = next; i++; }
      else args[name] = true;
    } else {
      args._.push(value);
    }
  }
  return args;
}

const args = parseArgs(process.argv.slice(2));
const root = path.resolve(args.root || process.cwd());
const serverUrl = resolveServerUrl();

function resolveServerUrl() {
  if (args.server) return String(args.server);
  if (process.env.INPAAS_SERVER_URL) return process.env.INPAAS_SERVER_URL;
  try {
    const settings = JSON.parse(fs.readFileSync(path.join(root, '.vscode', 'settings.json'), 'utf8'));
    if (settings['inpaas.serverUrl']) return settings['inpaas.serverUrl'];
  } catch (ignore) { /* sem settings */ }
  return 'http://127.0.0.1:8080';
}

// ---------------------------------------------------------------- HTTP

async function request(method, route, body) {
  let response;
  try {
    response = await fetch(new URL(route, serverUrl), {
      method,
      headers: Object.assign({ Accept: 'application/json' }, body ? { 'Content-Type': 'application/json; charset=utf-8' } : {}),
      body: body ? JSON.stringify(body) : undefined,
      signal: AbortSignal.timeout(120000)
    });
  } catch (error) {
    throw new Error('Servidor local indisponível em ' + serverUrl + ' (' + (error.cause && error.cause.code || error.message) + '). Inicie o start-local do projeto.');
  }
  const text = await response.text();
  let data = null;
  if (text) {
    try { data = JSON.parse(text); } catch (ignore) { data = text; }
  }
  if (!response.ok) {
    const message = data && (data.detail || data.message || data.error) || ('HTTP ' + response.status);
    const error = new Error(String(message));
    error.status = response.status;
    error.data = data;
    throw error;
  }
  return data;
}

function isNotFound(error) {
  return error && (error.status === 404 || /notfound|não está disponível|não encontrada/i.test(String(error.message) + ' ' + JSON.stringify(error.data || '')));
}

// ---------------------------------------------------------------- modelo

function entityFile(name) {
  return path.join(root, 'entities', String(name).toLowerCase() + '.entity.json');
}

function resolveTarget(target) {
  if (!target) throw new Error('Informe o nome da entity ou o arquivo .entity.json.');
  if (/\.json$/i.test(target)) return path.resolve(root, target);
  return entityFile(target);
}

function readModel(target) {
  const file = resolveTarget(target);
  if (!fs.existsSync(file)) throw new Error('Arquivo não encontrado: ' + path.relative(root, file));
  return { file, model: JSON.parse(fs.readFileSync(file, 'utf8')) };
}

function writeModel(file, model) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, JSON.stringify(model, null, 2) + '\n', 'utf8');
}

function logicalType(type) {
  return LOGICAL_TYPES[String(type || '').toUpperCase()] || type;
}

function labelPrefix(model) {
  return 'label.' + String(model.name).toLowerCase();
}

function attributeLabelKey(model, attribute) {
  return labelPrefix(model) + '.' + String(attribute.name || '').toLowerCase();
}

// Mesmo contrato de normalização da extensão (vscode-extension/entity-model.js).
function normalizeDownloaded(model) {
  if (!model || !model.name || !Array.isArray(model.attributes)) throw new Error('A API retornou um modelo de entity inválido.');
  const normalized = Object.assign({}, model);
  normalized.module = model.module ?? model.moduleId;
  if (!normalized.module) throw new Error('A API retornou uma entity sem módulo.');
  const primary = model.attributes.find(attribute => Boolean(attribute.primaryKey));
  normalized.primaryKey = model.primaryKey ||
    (primary && typeof primary.primaryKey === 'string' && primary.primaryKey) ||
    (primary ? 'XPK_' + String(model.name).toUpperCase() : null);
  if (!normalized.primaryKey) throw new Error('A API retornou uma entity sem chave primária.');
  if (model.id != null && model.attributes.some(attribute => attribute.id == null)) {
    throw new Error('O servidor retornou uma entity existente com IDs de campos ausentes (cache inconsistente). Arquivo local preservado.');
  }
  normalized.attributes = model.attributes.map(attribute => Object.assign({}, attribute, {
    primaryKey: Boolean(attribute.primaryKey),
    moduleId: attribute.moduleId ?? normalized.module,
    type: logicalType(attribute.type)
  }));
  if (Array.isArray(model.queries)) {
    normalized.queries = model.queries.map(query => {
      const sql = query.sql ?? query.query;
      if (query.key && (typeof sql !== 'string' || !sql.trim())) {
        throw new Error('A query ' + query.key + ' veio sem SQL. Arquivo local preservado.');
      }
      return Object.assign({}, query, sql == null ? {} : { sql });
    });
  }
  if (!model.audit || typeof model.audit !== 'object') {
    normalized.audit = { onInsert: Boolean(model.auditInsert), onUpdate: Boolean(model.auditUpdate), onDelete: Boolean(model.auditDelete) };
  }
  return normalized;
}

async function downloadModel(name) {
  const model = normalizeDownloaded(await request('GET', '/api/vs-code/entities/' + encodeURIComponent(name)));
  const rows = await request('GET', '/api/vs-code/entities/' + encodeURIComponent(model.name) + '/labels') || [];
  const prefix = labelPrefix(model);
  model.labels = {};
  rows.forEach(row => {
    const key = String(row.key || '').toLowerCase();
    if (!key) return;
    model.labels[key] = {
      key,
      text: row.text || key,
      translations: row.translations && typeof row.translations === 'object' ? row.translations : {},
      pending: false
    };
  });
  [prefix].concat(model.attributes.map(attribute => attributeLabelKey(model, attribute))).forEach(key => {
    if (!model.labels[key]) model.labels[key] = { key, text: key, translations: {}, pending: false };
  });
  if (!model.title) model.title = model.labels[prefix].text;
  model.attributes.forEach(attribute => {
    if (!attribute.title || attribute.title === attributeLabelKey(model, attribute)) {
      attribute.title = model.labels[attributeLabelKey(model, attribute)].text;
    }
  });
  return model;
}

async function findRemote(name) {
  try {
    return await downloadModel(name);
  } catch (error) {
    if (isNotFound(error)) return null;
    throw error;
  }
}

async function getLocales() {
  const languages = await request('GET', '/api/studio/languages');
  return (languages || []).map(language => String(language.locale));
}

// ---------------------------------------------------------------- validação

function labelsToWrite(model) {
  const labels = model.labels || {};
  const created = model.id == null;
  const candidates = [{ key: labelPrefix(model), required: created }]
    .concat((model.attributes || []).map(attribute => ({ key: attributeLabelKey(model, attribute), required: attribute.id == null })));
  return candidates
    .filter(candidate => candidate.required || (labels[candidate.key] && labels[candidate.key].pending === true))
    .map(candidate => Object.assign({ key: candidate.key, required: candidate.required }, { label: labels[candidate.key] || null }));
}

function validate(model, remote, locales, moduleId) {
  const errors = [];
  const warnings = [];
  const destructive = [];

  if (!model.name || !/^[A-Z][A-Z0-9_]*$/.test(String(model.name))) errors.push('`name` deve estar em maiúsculas, com letras, números e underscore.');
  if (!model.module) errors.push('`module` é obrigatório.');
  if (!moduleId) warnings.push('Módulo ativo não informado (`--module`); as labels usarão o módulo da entity.');
  if (model.id == null && remote) errors.push('A entity ' + model.name + ' já existe no ambiente; baixe-a com `get` em vez de criar.');
  if (model.id != null && !remote) errors.push('O JSON possui `id`, mas a entity não existe no ambiente.');

  const attributes = Array.isArray(model.attributes) ? model.attributes : [];
  if (!attributes.length) errors.push('`attributes` deve conter ao menos o campo de PK.');
  const pks = attributes.filter(attribute => attribute.primaryKey);
  if (pks.length !== 1) errors.push('A entity deve ter exatamente um atributo com `primaryKey: true` (encontrados: ' + pks.length + ').');

  const seen = new Set();
  attributes.forEach(attribute => {
    const name = String(attribute.name || '');
    const label = '`' + (name || '?') + '`';
    if (!name) { errors.push('Atributo sem `name`.'); return; }
    if (seen.has(name.toUpperCase())) errors.push('Atributo duplicado: ' + label + '.');
    seen.add(name.toUpperCase());
    const type = logicalType(attribute.type);
    if (!VALID_TYPES.has(type)) errors.push(label + ': tipo inválido `' + attribute.type + '`.');
    if ((type === 'String' || type === 'Unicode') && !(Number(attribute.size) > 0 || Number(attribute.size) === -1)) errors.push(label + ': `size` obrigatório para ' + type + '.');
    if (type === 'Numeric' && (attribute.size == null || attribute.scale == null)) errors.push(label + ': `size` e `scale` obrigatórios para Numeric.');
    if (!attribute.alias) warnings.push(label + ': sem `alias`.');
    if (attribute.searchable === true) warnings.push(label + ': `searchable: true` cria infraestrutura full-text; manter só se pedido explicitamente.');
  });

  if (remote) {
    const local = new Map(attributes.map(attribute => [String(attribute.name).toUpperCase(), attribute]));
    remote.attributes.forEach(remoteAttribute => {
      const localAttribute = local.get(String(remoteAttribute.name).toUpperCase());
      if (!localAttribute) {
        destructive.push('Remoção do atributo `' + remoteAttribute.name + '` (a lista enviada substitui a atual).');
        return;
      }
      if (localAttribute.id == null) errors.push('`' + remoteAttribute.name + '` existe no ambiente, mas está sem `id` no JSON. Baixe novamente.');
      else if (Number(localAttribute.id) !== Number(remoteAttribute.id)) errors.push('`' + remoteAttribute.name + '`: `id` local diverge do ambiente.');
      const before = logicalType(remoteAttribute.type);
      const after = logicalType(localAttribute.type);
      if (before !== after) destructive.push('Mudança de tipo em `' + remoteAttribute.name + '`: ' + before + ' → ' + after + '.');
      if (Number(localAttribute.size) < Number(remoteAttribute.size) && Number(localAttribute.size) !== -1) destructive.push('Redução de tamanho em `' + remoteAttribute.name + '`: ' + remoteAttribute.size + ' → ' + localAttribute.size + '.');
      if (localAttribute.required && !remoteAttribute.required) destructive.push('`' + remoteAttribute.name + '` passa a ser obrigatório.');
      if (Boolean(localAttribute.primaryKey) !== Boolean(remoteAttribute.primaryKey)) destructive.push('Mudança de PK em `' + remoteAttribute.name + '`.');
    });
    attributes.forEach(attribute => {
      if (attribute.id != null && !remote.attributes.some(item => Number(item.id) === Number(attribute.id))) {
        errors.push('`' + attribute.name + '` possui `id` que não existe no ambiente.');
      }
    });
    Object.keys(COLLECTIONS).forEach(collection => {
      if (!Array.isArray(model[collection])) return;
      const keyName = COLLECTIONS[collection];
      const localKeys = new Set(model[collection].map(item => item[keyName]));
      (remote[collection] || []).forEach(item => {
        if (!localKeys.has(item[keyName])) destructive.push('Remoção em `' + collection + '`: `' + item[keyName] + '`.');
      });
    });
  }

  (model.references || []).forEach((reference, index) => {
    const id = '`' + (reference.name || 'references[' + index + ']') + '`';
    const field = reference.field || (reference.fields && reference.fields[0]);
    const target = reference.entity || reference.referenceEntity;
    const fieldRef = reference.fieldRef || (reference.referenceFields && reference.referenceFields[0]);
    if (!field || !target || !fieldRef) errors.push('Referência ' + id + ' sem campo local, entity ou campo relacionado.');
    if ((reference.fields && reference.fields.length > 1) || (reference.referenceFields && reference.referenceFields.length > 1)) errors.push('Referência ' + id + ' com mais de um campo; o publicador aceita um.');
    if (field && !seen.has(String(field).toUpperCase())) errors.push('Referência ' + id + ' aponta para atributo inexistente `' + field + '`.');
  });

  (model.queries || []).forEach(query => {
    const sql = query.sql ?? query.query;
    if (query.key && (sql == null || !String(sql).trim())) errors.push('Query `' + query.key + '` sem SQL.');
  });

  labelsToWrite(model).forEach(item => {
    const label = item.label;
    const text = label && label.text ? String(label.text).trim() : '';
    if (!text || text.toLowerCase() === item.key) { errors.push('Label `' + item.key + '`: texto ausente.'); return; }
    const translations = label.translations || {};
    const missing = locales.filter(locale => !translations[locale] || !String(translations[locale]).trim());
    if (missing.length) errors.push('Label `' + item.key + '`: tradução ausente em ' + missing.join(', ') + '.');
  });

  return { errors, warnings, destructive };
}

// ---------------------------------------------------------------- convenções de nome

// Prefixo de coluna → tipos lógicos aceitos (padrão das tabelas do produto).
const COLUMN_PREFIXES = {
  ID_: ['Long', 'Integer'],
  DS_: ['String', 'Unicode'],
  TX_: ['String', 'Unicode'],
  DO_: ['Char', 'String'],
  DT_: ['Date', 'Datetime'],
  NR_: ['Integer', 'Long', 'Numeric'],
  VL_: ['Numeric', 'Integer', 'Long']
};
const TABLE_PREFIXES = /^(CST|CRM|MKT|DATA)_/;

// Avisos de convenção apenas para o que é novo (entity nova ou itens sem
// correspondente no ambiente): o legado não é renomeado.
function conventionWarnings(model, remote) {
  const warnings = [];
  const isNew = !remote;
  const name = String(model.name || '');
  const remoteAttributes = new Set(((remote && remote.attributes) || []).map(attribute => String(attribute.name).toUpperCase()));
  const remoteNames = collection => new Set(((remote && remote[collection]) || []).map(item => item.name));

  if (isNew && !TABLE_PREFIXES.test(name)) warnings.push('Nome `' + name + '` fora do padrão: Espec usa `CST_{DESCRICAO}` ou `CST_{PAI_SEM_PREFIXO}_{DESCRICAO}`; produto usa o prefixo do domínio (`CRM_`, `MKT_`, `DATA_`).');
  const pk = (model.attributes || []).find(attribute => attribute.primaryKey);
  if (isNew && pk && pk.name !== 'ID_' + name) warnings.push('PK `' + pk.name + '` fora do padrão `ID_' + name + '`.');
  if (isNew && pk && pk.alias && pk.alias !== 'id') warnings.push('Alias da PK deveria ser `id`.');

  (model.attributes || []).forEach(attribute => {
    const column = String(attribute.name || '');
    if (remoteAttributes.has(column.toUpperCase()) || attribute.primaryKey) return;
    const label = '`' + column + '`';
    const prefix = Object.keys(COLUMN_PREFIXES).find(item => column.startsWith(item));
    const type = logicalType(attribute.type);
    if (!prefix) warnings.push(label + ': prefixo fora do padrão (' + Object.keys(COLUMN_PREFIXES).join(', ') + ').');
    else if (!COLUMN_PREFIXES[prefix].includes(type)) warnings.push(label + ': prefixo `' + prefix + '` com tipo ' + type + ' (esperado ' + COLUMN_PREFIXES[prefix].join('/') + ').');
    if (prefix === 'DO_' && !(attribute.domains || []).length) warnings.push(label + ': `DO_` sem domínio de valores.');
    if (attribute.alias && attribute.alias !== String(attribute.alias).toLowerCase()) warnings.push(label + ': alias deve ser minúsculo.');
    if (prefix && attribute.alias && prefix !== 'ID_' && attribute.alias !== column.slice(prefix.length).toLowerCase() && column !== 'DS_INTEGRATIONCODE') {
      warnings.push(label + ': alias `' + attribute.alias + '` difere do padrão `' + column.slice(prefix.length).toLowerCase() + '` (nome sem prefixo).');
    }
  });

  const knownRefs = remoteNames('references');
  (model.references || []).forEach(reference => {
    if (knownRefs.has(reference.name)) return;
    const target = String(reference.entity || reference.referenceEntity || '').toUpperCase();
    const field = String(reference.field || (reference.fields && reference.fields[0]) || '').toUpperCase();
    const expected = 'FK_' + target + '__' + name + '_' + field;
    if (reference.name !== expected) warnings.push('FK `' + reference.name + '` fora do padrão `' + expected + '`.');
  });

  const knownIndexes = remoteNames('indexes');
  (model.indexes || []).forEach(index => {
    if (knownIndexes.has(index.name)) return;
    const expected = 'INDX_' + name + '__' + (index.fields || []).map(field => String(field.name).toUpperCase()).join('_');
    if (index.name !== expected) warnings.push('Índice `' + index.name + '` fora do padrão `' + expected + '`.');
    const fkColumns = (model.references || []).map(reference => String(reference.field || (reference.fields && reference.fields[0]) || '').toUpperCase());
    if (index.unique && (index.fields || []).length === 1 && fkColumns.includes(String(index.fields[0].name).toUpperCase())) {
      warnings.push('Índice `' + index.name + '` é único sobre a FK: se a tabela é gravada pelo save mestre-detalhe de um form, use `unique: false` (o save insere antes de excluir).');
    }
  });
  return warnings;
}

// Labels das opções de domínio (`label.boolean.yes`, `label.{entity}.{coluna}.{valor}`) precisam existir.
async function domainLabelErrors(model) {
  const keys = new Set();
  (model.attributes || []).forEach(attribute => (attribute.domains || []).forEach(domain => {
    if (domain.label && /^[a-z0-9_-]+(\.[a-z0-9_-]+)+$/i.test(domain.label)) keys.add(String(domain.label).toLowerCase());
  }));
  const errors = [];
  for (const key of keys) {
    try {
      const label = await request('GET', '/api/studio/modules/0/labels/' + encodeURIComponent(key));
      if (!label || label.id == null) errors.push('Label de domínio `' + key + '` não existe em CORE_LABEL; crie-a com traduções (API de labels) antes de publicar.');
    } catch (ignore) { /* consulta indisponível: não bloqueia */ }
  }
  return errors;
}

// ---------------------------------------------------------------- relatório

function cell(value) {
  if (value === undefined || value === null || value === '') return '—';
  if (typeof value === 'object') return '`' + JSON.stringify(value) + '`';
  return String(value).replace(/\|/g, '\\|');
}

function describeAttribute(attribute) {
  const type = logicalType(attribute.type);
  const size = attribute.size != null ? '(' + attribute.size + (attribute.scale != null ? ',' + attribute.scale : '') + ')' : '';
  return type + size;
}

function attributeChanges(before, after) {
  return ATTRIBUTE_FIELDS.filter(field => {
    const a = field === 'type' ? logicalType(before[field]) : before[field];
    const b = field === 'type' ? logicalType(after[field]) : after[field];
    const empty = value => value === undefined || value === null || value === '' || (Array.isArray(value) && !value.length);
    if (empty(a) && empty(b)) return false;
    if (field === 'required' || field === 'searchable' || field === 'audit' || field === 'primaryKey') return Boolean(a) !== Boolean(b);
    return JSON.stringify(a) !== JSON.stringify(b);
  }).map(field => field + ': ' + cell(field === 'type' ? logicalType(before[field]) : before[field]) + ' → ' + cell(field === 'type' ? logicalType(after[field]) : after[field]));
}

// Propriedades relevantes de cada item de coleção (IDs, títulos e chaves técnicas ignorados).
function collectionItemView(collection, item) {
  if (collection === 'indexes') {
    return {
      unique: Boolean(item.unique),
      fields: (item.fields || []).map(field => String(field.name).toUpperCase() + ' ' + (field.direction || 'ASC')).join(', '),
      includes: (item.includes || []).map(field => String(field.name || field).toUpperCase()).join(', ')
    };
  }
  if (collection === 'references') {
    return {
      entity: String(item.entity || item.referenceEntity || '').toUpperCase(),
      field: String(item.field || (item.fields && item.fields[0]) || '').toUpperCase(),
      fieldRef: String(item.fieldRef || (item.referenceFields && item.referenceFields[0]) || '').toUpperCase(),
      alias: item.alias || ''
    };
  }
  if (collection === 'queries') {
    return { type: item.type || '', sql: String(item.sql ?? item.query ?? '').replace(/\s+/g, ' ').trim(), finalVersion: Boolean(item.finalVersion) };
  }
  const copy = Object.assign({}, item);
  ['id', 'key', 'title', 'moduleId'].forEach(name => delete copy[name]);
  return copy;
}

function collectionItemChanges(collection, before, after) {
  const a = collectionItemView(collection, before);
  const b = collectionItemView(collection, after);
  return Array.from(new Set(Object.keys(a).concat(Object.keys(b))))
    .filter(name => JSON.stringify(a[name]) !== JSON.stringify(b[name]))
    .map(name => name + ': ' + cell(a[name]) + ' → ' + cell(b[name]));
}

function labelLines(model, locales) {
  const items = labelsToWrite(model);
  if (!items.length) return ['Nenhuma label será gravada.'];
  const header = '| Chave | Texto | ' + locales.join(' | ') + ' |';
  const separator = '|' + ' --- |'.repeat(locales.length + 2);
  return [header, separator].concat(items.map(item => {
    const label = item.label || {};
    const translations = label.translations || {};
    return '| `' + item.key + '` | ' + cell(label.text) + ' | ' + locales.map(locale => cell(translations[locale])).join(' | ') + ' |';
  }));
}

function report(model, remote, locales, moduleId, result) {
  const lines = [];
  lines.push('# ' + (remote ? 'Alteração da entity ' : 'Nova entity ') + model.name);
  lines.push('');
  lines.push('- Módulo da entity: `' + model.module + '`; módulo das labels: `' + (moduleId || model.module) + '`.');
  lines.push('- Servidor: ' + serverUrl);
  lines.push('');

  if (!remote) {
    lines.push('## Estrutura');
    lines.push('');
    lines.push('| Campo | Tipo | Obrig. | PK | Alias | Default | Audit | Label |');
    lines.push('| --- | --- | --- | --- | --- | --- | --- | --- |');
    (model.attributes || []).forEach(attribute => {
      lines.push('| `' + attribute.name + '` | ' + describeAttribute(attribute) + ' | ' + (attribute.required ? 'sim' : 'não') + ' | ' +
        (attribute.primaryKey ? 'sim' : '') + ' | ' + cell(attribute.alias) + ' | ' + cell(attribute.defaultValue) + ' | ' +
        (attribute.audit ? 'sim' : 'não') + ' | ' + cell(((model.labels || {})[attributeLabelKey(model, attribute)] || {}).text) + ' |');
    });
    Object.keys(COLLECTIONS).forEach(collection => {
      const items = model[collection] || [];
      if (!items.length) return;
      lines.push('');
      lines.push('**' + collection + ':**');
      items.forEach(item => lines.push('- `' + JSON.stringify(item) + '`'));
    });
  } else {
    lines.push('## Diferenças em relação ao ambiente');
    lines.push('');
    const remoteMap = new Map(remote.attributes.map(attribute => [String(attribute.name).toUpperCase(), attribute]));
    const localMap = new Map((model.attributes || []).map(attribute => [String(attribute.name).toUpperCase(), attribute]));
    let changes = 0;
    (model.attributes || []).forEach(attribute => {
      const before = remoteMap.get(String(attribute.name).toUpperCase());
      if (!before) {
        changes++;
        lines.push('- **+ `' + attribute.name + '`** ' + describeAttribute(attribute) + (attribute.required ? ', obrigatório' : ', opcional') +
          (attribute.alias ? ', alias `' + attribute.alias + '`' : '') + (attribute.defaultValue ? ', default `' + attribute.defaultValue + '`' : ''));
        return;
      }
      const diff = attributeChanges(before, attribute);
      if (diff.length) { changes++; lines.push('- **~ `' + attribute.name + '`** ' + diff.join('; ')); }
    });
    remote.attributes.forEach(attribute => {
      if (!localMap.has(String(attribute.name).toUpperCase())) { changes++; lines.push('- **− `' + attribute.name + '`** (remoção)'); }
    });
    Object.keys(COLLECTIONS).forEach(collection => {
      if (!Array.isArray(model[collection])) return;
      const keyName = COLLECTIONS[collection];
      const remoteItems = new Map((remote[collection] || []).map(item => [item[keyName], item]));
      const localItems = new Map(model[collection].map(item => [item[keyName], item]));
      localItems.forEach((item, key) => {
        if (!remoteItems.has(key)) { changes++; lines.push('- **+ ' + collection + ' `' + key + '`** `' + JSON.stringify(item) + '`'); return; }
        const diff = collectionItemChanges(collection, remoteItems.get(key), item);
        if (diff.length) { changes++; lines.push('- **~ ' + collection + ' `' + key + '`** ' + diff.join('; ')); }
      });
      remoteItems.forEach((item, key) => {
        if (!localItems.has(key)) { changes++; lines.push('- **− ' + collection + ' `' + key + '`**'); }
      });
    });
    if (!changes) lines.push('Nenhuma diferença estrutural.');
  }

  lines.push('');
  lines.push('## Labels a gravar');
  lines.push('');
  labelLines(model, locales).forEach(line => lines.push(line));

  if (result.destructive.length) {
    lines.push('');
    lines.push('## ⚠ Alterações destrutivas (exigem aprovação explícita)');
    result.destructive.forEach(item => lines.push('- ' + item));
  }
  if (result.errors.length) {
    lines.push('');
    lines.push('## Erros (impedem a publicação)');
    result.errors.forEach(item => lines.push('- ' + item));
  }
  if (result.warnings.length) {
    lines.push('');
    lines.push('## Avisos');
    result.warnings.forEach(item => lines.push('- ' + item));
  }
  return lines.join('\n');
}

// ---------------------------------------------------------------- comandos

async function cmdModules(filter) {
  const apps = await request('GET', '/api/studio/apps') || [];
  const text = String(filter || '').toLowerCase();
  apps.forEach(app => (app.modules || []).forEach(module => {
    const line = module.id + '\t' + module.key + '\t' + module.title + '\t(app: ' + app.title + ')';
    if (!text || line.toLowerCase().includes(text)) console.log(line);
  }));
}

async function cmdGet(name) {
  const model = await downloadModel(name);
  const file = entityFile(model.name);
  if (fs.existsSync(file) && !args.force) {
    const current = fs.readFileSync(file, 'utf8');
    const incoming = JSON.stringify(model, null, 2) + '\n';
    if (current !== incoming) {
      throw new Error(path.relative(root, file) + ' já existe e difere do ambiente; pode conter trabalho não publicado. Use --force para substituir.');
    }
  }
  writeModel(file, model);
  console.log('Salvo ' + path.relative(root, file) + ' (' + model.attributes.length + ' atributos, ' + Object.keys(model.labels).length + ' labels).');
}

// --module explícito ou o módulo ativo selecionado no plugin para este projeto.
function resolveModule() {
  if (args.module) return Number(args.module);
  let active;
  try {
    active = require(path.join(__dirname, '..', '..', 'shared', 'active-module.js')).readActiveModule(root, serverUrl);
  } catch (error) {
    return null;
  }
  if (!active.module) { console.error('Aviso: ' + active.error); return null; }
  console.error('Módulo ativo do plugin: ' + active.module.id + ' ' + active.module.key + ' (' + active.module.title + ')');
  return Number(active.module.id);
}

async function analyze(target) {
  const { file, model } = readModel(target);
  const [remote, locales] = await Promise.all([findRemote(model.name), getLocales()]);
  const moduleId = resolveModule();
  if (moduleId && model.id == null && Number(model.module) !== moduleId) {
    console.error('Aviso: a entity nova está no módulo ' + model.module + ', diferente do módulo ativo ' + moduleId + '.');
  }
  const result = validate(model, remote, locales, moduleId);
  result.warnings = result.warnings.concat(conventionWarnings(model, remote));
  result.errors = result.errors.concat(await domainLabelErrors(model));
  return { file, model, remote, locales, moduleId, result };
}

async function cmdValidateOrDiff(target) {
  const analysis = await analyze(target);
  console.log(report(analysis.model, analysis.remote, analysis.locales, analysis.moduleId, analysis.result));
  if (analysis.result.errors.length) process.exitCode = 1;
}

async function cmdPublish(target) {
  if (!args.confirmed) throw new Error('Publicação bloqueada: apresente o diff ao usuário e repita com --confirmed somente após a confirmação explícita.');
  const analysis = await analyze(target);
  const { file, model, locales, moduleId, result } = analysis;
  if (!moduleId) throw new Error('Módulo ativo não encontrado no plugin; selecione-o na view inPaaS ou informe --module <id>.');
  if (result.errors.length) {
    console.log(report(model, analysis.remote, locales, moduleId, result));
    throw new Error('Validação falhou; nada foi publicado.');
  }
  if (result.destructive.length && !args['allow-destructive']) {
    console.log(report(model, analysis.remote, locales, moduleId, result));
    throw new Error('Há alterações destrutivas; repita com --allow-destructive somente se o usuário as aprovou explicitamente.');
  }

  const intended = JSON.parse(JSON.stringify(model));
  const response = await request('POST', '/api/vs-code/entities/publish', { model, moduleId });
  console.log('Publicado: ' + JSON.stringify(response));

  await request('POST', '/api/instance/refresh', {});
  console.log('Refresh do ambiente concluído.');

  const downloaded = await downloadModel(intended.name);
  writeModel(file, downloaded);
  console.log('Modelo baixado novamente em ' + path.relative(root, file) + '.');

  const problems = verify(intended, downloaded, response && response.labels);
  if (problems.length) {
    console.log('\n## Divergências após publicar');
    problems.forEach(problem => console.log('- ' + problem));
    process.exitCode = 1;
  } else {
    console.log('Conferência OK: atributos, referências e labels conferem com o publicado.');
  }
}

function verify(intended, downloaded, writtenLabels) {
  const problems = [];
  const after = new Map(downloaded.attributes.map(attribute => [String(attribute.name).toUpperCase(), attribute]));
  intended.attributes.forEach(attribute => {
    const current = after.get(String(attribute.name).toUpperCase());
    if (!current) { problems.push('Atributo `' + attribute.name + '` ausente após publicar.'); return; }
    // Domínios recebem IDs e metadados do servidor; conferidos visualmente, não aqui.
    const diff = attributeChanges(current, attribute).filter(item => !/^domains: /.test(item));
    if (diff.length) problems.push('`' + attribute.name + '`: ' + diff.join('; '));
  });
  downloaded.attributes.forEach(attribute => {
    if (!intended.attributes.some(item => String(item.name).toUpperCase() === String(attribute.name).toUpperCase())) {
      problems.push('Atributo inesperado `' + attribute.name + '` após publicar.');
    }
  });
  if (Array.isArray(intended.references)) {
    const names = new Set((downloaded.references || []).map(reference => reference.name));
    intended.references.forEach(reference => { if (!names.has(reference.name)) problems.push('Referência `' + reference.name + '` ausente após publicar.'); });
  }
  if (Array.isArray(intended.indexes)) {
    const current = new Map((downloaded.indexes || []).map(index => [index.name, index]));
    intended.indexes.forEach(index => {
      const now = current.get(index.name);
      if (!now) { problems.push('Índice `' + index.name + '` ausente após publicar.'); return; }
      const diff = collectionItemChanges('indexes', now, index);
      if (diff.length) problems.push('Índice `' + index.name + '`: ' + diff.join('; '));
    });
  }
  (writtenLabels || []).forEach(key => {
    const before = intended.labels && intended.labels[key];
    const now = downloaded.labels && downloaded.labels[key];
    if (!now || !before) { problems.push('Label `' + key + '` não encontrada após publicar.'); return; }
    if (now.text !== before.text) problems.push('Label `' + key + '`: texto `' + now.text + '` ≠ `' + before.text + '`.');
    Object.keys(before.translations || {}).forEach(locale => {
      if ((now.translations || {})[locale] !== before.translations[locale]) problems.push('Label `' + key + '` (' + locale + ') não confere.');
    });
  });
  return problems;
}

async function main() {
  const [command, target] = args._;
  switch (command) {
    case 'modules': return cmdModules(target);
    case 'active-module': {
      const id = resolveModule();
      if (!id) process.exitCode = 1;
      return;
    }
    case 'languages': return console.log((await getLocales()).join(', '));
    case 'exists': {
      const remote = await findRemote(target);
      console.log(remote ? 'EXISTS ' + remote.name + ' (id ' + remote.id + ', module ' + remote.module + ')' : 'NOT FOUND ' + target);
      return;
    }
    case 'get': return cmdGet(target);
    case 'validate':
    case 'diff': return cmdValidateOrDiff(target);
    case 'publish': return cmdPublish(target);
    case 'refresh': await request('POST', '/api/instance/refresh', {}); return console.log('Refresh do ambiente concluído.');
    default:
      console.log('Uso: node entity.js <modules|languages|exists|get|validate|diff|publish|refresh> [alvo] [--module id] [--confirmed] [--allow-destructive] [--force] [--root dir] [--server url]');
      process.exitCode = command ? 1 : 0;
  }
}

main().catch(error => {
  console.error('ERRO: ' + error.message);
  process.exitCode = 1;
});

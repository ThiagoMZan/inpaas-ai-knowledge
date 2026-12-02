#!/usr/bin/env node
'use strict';

/*
 * inPaaS Report Builder catalogs CLI — skill inpaas-report-catalogs.
 *
 *   node catalog.js list [--all]                              catálogos do ambiente (--all inclui os ocultos/externos)
 *   node catalog.js show <catalog>                            resumo, deployers que o empacotam, visões, estado do arquivo local
 *   node catalog.js pull <catalog> [--force]                  baixa o JSON completo para report-catalogs/{key}.json
 *   node catalog.js tree <catalog> [--fields] [--alias A] [--remote]
 *   node catalog.js entity <TABELA>                           atributos, tipo no catálogo, FKs, labels e auditoria
 *   node catalog.js add-table <catalog> --table T --parent ALIAS [--alias A] [--join SQL] [--join-column COL]
 *        [--path P] [--fields c1,c2] [--exclude c1,c2] [--fk-desc COL=DESC,..] [--no-fk-desc] [--audit] [--dry-run]
 *   node catalog.js add-fields <catalog> --alias A (--fields c1,c2 | --all-new) [--path P]
 *        [--fk-desc COL=DESC,..] [--no-fk-desc] [--dry-run]
 *   node catalog.js edit-field <catalog> --key K [--label ..] [--path ..] [--type G|N|T]
 *        [--select|--filter|--sort|--group true|false] [--dry-run]
 *   node catalog.js remove <catalog> (--keys k1,k2 | --alias A) [--dry-run]
 *   node catalog.js copy <catalog origem> --key <nova key> [--label <label>] [--force]
 *   node catalog.js validate <catalog> [--remote]
 *   node catalog.js diff <catalog>                            JSON local × ambiente (aliases, campos, impacto em visões)
 *   node catalog.js labels <catalog>                          labels referenciadas que não existem em CORE_LABEL
 *   node catalog.js views <catalog> [--key fieldKey]          visões/dashboards que usam o catálogo ou o campo
 *   node catalog.js publish <catalog> [--dry-run] [--allow-product] [--allow-removals]
 *
 * <catalog> = key (`catalog.x`), id, ou caminho de um .json. Comandos de edição trabalham
 * no arquivo local report-catalogs/{key}.json (baixado por pull, automaticamente se ausente).
 * Leitura por SELECT (dbexplorer) e APIs; gravação só por POST /api/reportbuilder/catalogs.
 * Globais: --root <projeto>, --server <url>, --module <id|key>.
 */

const fs = require('fs');
const path = require('path');

const ACTIVE_MODULE = path.join(__dirname, '..', '..', 'shared', 'active-module.js');
const FIELD_PROPS = ['key', 'label', 'path', 'field', 'type', 'select', 'filter', 'sort', 'group', 'eval',
  'objetobdfk', 'querykeyfk', 'campobdds', 'functionsql', 'functionresult', 'externaljoin', 'externalcatalogkey'];
const BOOL_PROPS = ['select', 'filter', 'sort', 'group'];
const LIMITS = {
  catalogKey: 255, catalogLabel: 255, aliasName: 100, alias: 50, join: 4000, fieldKey: 100, fieldLabel: 1000,
  path: 1000, campobdds: 100, functionsql: 4000, functionresult: 4000, externaljoin: 255, externalcatalogkey: 255,
  objetobdfk: 255, querykeyfk: 1000
};
const PRODUCT_MODULE = /^(plusoftcrm\.|inpaas\.|omni\.lgpd\.)/;

// ---------------------------------------------------------------- infraestrutura

function parseArgs(argv) {
  const args = { _: [] };
  for (let i = 0; i < argv.length; i++) {
    const value = argv[i];
    if (value.startsWith('--')) {
      const name = value.slice(2);
      const next = argv[i + 1];
      if (next !== undefined && !next.startsWith('--')) { args[name] = next; i++; } else args[name] = true;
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
const catalogDir = path.join(root, 'report-catalogs');

async function http(method, route, body) {
  let response;
  try {
    response = await fetch(new URL(route, serverUrl), {
      method,
      redirect: 'manual',
      headers: Object.assign({ Accept: 'application/json' }, body ? { 'Content-Type': 'application/json; charset=utf-8' } : {}),
      body: body ? JSON.stringify(body) : undefined,
      signal: AbortSignal.timeout(300000)
    });
  } catch (error) {
    throw new Error('Servidor local indisponível em ' + serverUrl + '. Inicie o start-local do projeto (ou informe --server).');
  }
  if (response.status >= 300 && response.status < 400) {
    throw new Error(method + ' ' + route + ': redirecionado para login (' + response.headers.get('location') + '). O servidor em ' + serverUrl + ' não está autenticado ou é de outro projeto.');
  }
  const text = await response.text();
  let data = null;
  try { data = text ? JSON.parse(text) : null; } catch (ignore) { data = text; }
  if (!response.ok || (data && data.error && (data.statusCode || data.status >= 400))) {
    throw new Error(method + ' ' + route + ': ' + String(data && (data.detail || data.message || data.error) || 'HTTP ' + response.status));
  }
  return data;
}

async function sqlRows(sql) {
  if (!/^\s*select\b/i.test(sql)) throw new Error('Somente SELECT.');
  const rows = [];
  const limit = 500;
  for (let offset = 1; ; offset += limit) {
    const data = await http('POST', '/api/studio/dbexplorer/v2/run', { offset, limit, cmd: Buffer.from(sql, 'utf8').toString('base64'), txt: sql });
    if (data && data.error) throw new Error('SQL: ' + (data.message || data.error));
    const fields = data.fields || [];
    (data.list || []).forEach(row => {
      const item = {};
      fields.forEach((field, index) => { item[field.toLowerCase()] = row[index]; });
      rows.push(item);
    });
    if (!data.list || data.list.length < limit || rows.length >= (data.total || 0)) break;
  }
  return rows;
}

const str = value => '\'' + String(value).replace(/'/g, '\'\'') + '\'';
const inList = values => values.map(str).join(', ');
function chunk(list, size) { const out = []; for (let i = 0; i < list.length; i += size) out.push(list.slice(i, i + size)); return out; }
const csv = value => (value === undefined || value === true ? [] : String(value).split(',').map(item => item.trim()).filter(Boolean));
const empty = value => value === undefined || value === null || value === '';
const upper = value => String(value || '').toUpperCase();

// ---------------------------------------------------------------- catálogo: acesso

async function catalogRow(ref) {
  const where = /^\d+$/.test(String(ref)) ? 'C.ID_CATALOG = ' + Number(ref) : 'C.DS_KEY = ' + str(ref);
  const rows = await sqlRows('SELECT C.ID_CATALOG, C.DS_KEY, C.DS_LABELKEY, C.DO_HIDECATALOG, C.DO_INACTIVE, O.DS_OBJETOBD, C.DT_UPDATED '
    + 'FROM REPORT_CATALOG C LEFT JOIN OBJETOBD O ON O.ID_OBJETOBD = C.ID_OBJETOBD WHERE ' + where);
  return rows[0] || null;
}

async function fetchRemote(ref) {
  const row = await catalogRow(ref);
  if (!row) return null;
  const catalog = await http('GET', '/api/reportbuilder/catalogs/' + row.id_catalog + '/full');
  return { row, catalog };
}

function fileFor(key) { return path.join(catalogDir, key + '.json'); }

function refKey(ref) {
  if (/\.json$/i.test(ref)) return null;
  return String(ref);
}

async function localPath(ref) {
  if (/\.json$/i.test(ref)) return path.resolve(ref);
  let key = ref;
  if (/^\d+$/.test(String(ref))) {
    const row = await catalogRow(ref);
    if (!row) throw new Error('Catálogo não encontrado: ' + ref);
    key = row.ds_key;
  }
  return fileFor(key);
}

function readJson(file) { return JSON.parse(fs.readFileSync(file, 'utf8')); }
function writeJson(file, data) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, JSON.stringify(data, null, 2) + '\n', 'utf8');
}

async function loadLocal(ref, autoPull) {
  const file = await localPath(ref);
  if (!fs.existsSync(file)) {
    if (!autoPull || !refKey(ref)) throw new Error('Arquivo local inexistente: ' + path.relative(root, file) + '. Use `pull` primeiro.');
    const remote = await fetchRemote(ref);
    if (!remote) throw new Error('Catálogo não encontrado no ambiente: ' + ref);
    writeJson(fileFor(remote.row.ds_key), remote.catalog);
    log('Baixado ' + path.relative(root, fileFor(remote.row.ds_key)) + ' (pull automático).');
    return { file: fileFor(remote.row.ds_key), catalog: remote.catalog };
  }
  return { file, catalog: readJson(file) };
}

async function loadForRead(ref) {
  if (!args.remote) {
    const file = await localPath(ref).catch(() => null);
    if (file && fs.existsSync(file)) return { source: 'local ' + path.relative(root, file), catalog: readJson(file) };
  }
  const remote = await fetchRemote(ref);
  if (!remote) throw new Error('Catálogo não encontrado: ' + ref);
  return { source: 'ambiente (id ' + remote.row.id_catalog + ')', catalog: remote.catalog };
}

function walk(catalog, fn) {
  (function visit(list, parent, depth) {
    (list || []).forEach(alias => { fn(alias, parent, depth); visit(alias.children, alias, depth + 1); });
  })(catalog.alias, null, 0);
}

function findAlias(catalog, name) {
  let found = null;
  walk(catalog, (alias, parent) => { if (!found && upper(alias.alias) === upper(name)) found = { alias, parent }; });
  return found;
}

function ancestors(catalog, aliasName) {
  const chain = [];
  (function search(list, trail) {
    for (const alias of list || []) {
      const next = trail.concat([alias]);
      if (upper(alias.alias) === upper(aliasName)) { chain.push.apply(chain, next); return true; }
      if (search(alias.children, next)) return true;
    }
    return false;
  })(catalog.alias, []);
  return chain;
}

function allFields(catalog) {
  const list = [];
  walk(catalog, alias => (alias.fields || []).forEach(field => list.push({ alias, field })));
  return list;
}

function aliasNames(catalog) {
  const names = new Set();
  walk(catalog, alias => names.add(upper(alias.alias)));
  return names;
}

// ---------------------------------------------------------------- entidades

const entityCache = {};
async function getEntity(name) {
  const key = upper(name);
  if (!entityCache[key]) {
    entityCache[key] = http('GET', '/api/vs-code/entities/' + encodeURIComponent(key)).catch(() => null);
  }
  const entity = await entityCache[key];
  if (!entity || !entity.attributes) throw new Error('Entidade não encontrada: ' + key);
  return entity;
}

function catalogType(attrType) {
  const type = upper(attrType);
  if (/^(DATE|DATETIME|DATETIME2|SMALLDATETIME|TIMESTAMP)$/.test(type)) return 'T';
  if (/^(INT|BIGINT|SMALLINT|TINYINT|NUMERIC|DECIMAL|FLOAT|REAL|MONEY|NUMBER)$/.test(type)) return 'N';
  return 'G';
}

function tableSuffix(table) { return upper(table).replace(/^[A-Z0-9]+_/, ''); }

function guessDescription(entity, override) {
  const attrs = entity.attributes;
  if (override) {
    const attr = attrs.find(item => upper(item.name) === upper(override));
    if (!attr) throw new Error('Coluna de descrição inexistente em ' + entity.name + ': ' + override);
    return attr;
  }
  const suffix = tableSuffix(entity.name);
  const isText = attr => /CHAR|TEXT/.test(upper(attr.type));
  const exact = attrs.find(attr => upper(attr.name) === 'DS_' + suffix) || attrs.find(attr => upper(attr.name) === 'DS_' + suffix + 'S');
  if (exact) return exact;
  const technical = /^DS_(KEY|RECORDTHUMBPRINT|INTEGRATIONCODE|INTEGRATIONTOKEN|INTEGRATIONTYPE|HASH|TOKEN.*|PWD.*|ICON|COLOR|URL.*)$/;
  const candidates = attrs.filter(attr => upper(attr.name).startsWith('DS_') && isText(attr) && !technical.test(upper(attr.name)));
  if (candidates.length === 1) return candidates[0];
  return { ambiguous: candidates.map(attr => attr.name) };
}

function uniqueAlias(catalog, wanted, reserved) {
  const names = aliasNames(catalog);
  (reserved || []).forEach(name => names.add(upper(name)));
  let base = upper(wanted).replace(/[^A-Z0-9_]/g, '_').slice(0, LIMITS.alias);
  let candidate = base;
  for (let i = 2; names.has(candidate); i++) {
    const suffix = '_' + i;
    candidate = base.slice(0, LIMITS.alias - suffix.length) + suffix;
  }
  return candidate;
}

function shortHash(text) {
  let hash = 2166136261;
  for (let i = 0; i < text.length; i++) { hash ^= text.charCodeAt(i); hash = Math.imul(hash, 16777619); }
  return (hash >>> 0).toString(36);
}

// Key de campo cabe em REPORT_CATALOGFIELD.DS_KEY (100). Se não couber, troca os segmentos do meio
// por um hash da key completa: {prefixo}.{hash}.{último segmento} — determinístico e único.
function fitKey(prefix, rest) {
  const full = prefix + '.' + rest;
  if (full.length <= LIMITS.fieldKey) return full;
  const last = String(rest).split('.').pop();
  return (prefix + '.' + shortHash(full) + '.' + last).slice(0, LIMITS.fieldKey);
}

function newField(catalogKey, alias, table, column, extra) {
  return Object.assign({
    key: fitKey(catalogKey, (alias + '.' + column).toLowerCase()),
    label: ('label.' + table + '.' + column).toLowerCase(),
    path: null,
    field: upper(column),
    type: 'G',
    select: true, filter: true, sort: true, group: true,
    eval: null, objetobdfk: null, querykeyfk: null, campobdds: null,
    functionsql: null, functionresult: null, externaljoin: null, externalcatalogkey: null
  }, extra || {});
}

function mostCommonPath(catalog, aliasName) {
  const chain = ancestors(catalog, aliasName).reverse();
  for (const alias of chain) {
    const counts = {};
    (alias.fields || []).forEach(field => { if (field.path) counts[field.path] = (counts[field.path] || 0) + 1; });
    const best = Object.keys(counts).sort((a, b) => counts[b] - counts[a])[0];
    if (best) return best;
  }
  return null;
}

function parseFkDesc(text) {
  const map = {};
  csv(text).forEach(pair => {
    const parts = pair.split('=');
    if (parts.length !== 2) throw new Error('--fk-desc espera COLUNA=COLUNA_DESCRICAO: ' + pair);
    map[upper(parts[0])] = upper(parts[1]);
  });
  return map;
}

// Gera a descrição de cada FK como alias filho (LEFT JOIN na tabela referenciada).
async function fkDescriptions(catalog, node, entity, attrs, fieldPath, skipColumns) {
  const created = [];
  if (args['no-fk-desc']) return created;
  const overrides = parseFkDesc(args['fk-desc']);
  const reserved = [];
  for (const attr of attrs) {
    const ref = attr.reference;
    if (!ref || !ref.fields || ref.fields.length !== 1 || skipColumns.has(upper(attr.name))) continue;
    let refEntity;
    try { refEntity = await getEntity(ref.referenceEntity); } catch (error) { log('  aviso: ' + error.message); continue; }
    const desc = guessDescription(refEntity, overrides[upper(attr.name)]);
    if (desc.ambiguous) {
      log('  aviso: descrição de ' + attr.name + ' → ' + ref.referenceEntity + ' não adicionada; candidatas: ' + (desc.ambiguous.join(', ') || 'nenhuma') + ' (use --fk-desc ' + attr.name + '=COLUNA).');
      continue;
    }
    const childAlias = uniqueAlias(catalog, node.alias + '_' + upper(attr.name).replace(/^ID_/, ''), reserved);
    reserved.push(childAlias);
    const child = {
      name: childAlias,
      join: 'LEFT JOIN ' + upper(ref.referenceEntity) + ' ' + childAlias + ' ON (' + childAlias + '.' + upper(ref.referenceFields[0]) + ' = ' + node.alias + '.' + upper(attr.name) + ')',
      alias: childAlias,
      entity: upper(ref.referenceEntity),
      fields: [newField(catalog.key, childAlias, ref.referenceEntity, desc.name, { path: fieldPath, type: catalogType(desc.type) })]
    };
    node.children = node.children || [];
    node.children.push(child);
    created.push(child);
  }
  return created;
}

function auditFields(catalog, node, entity, fieldPath) {
  const added = [];
  const columns = [];
  if (entity.auditInsert) columns.push(['DT_CREATED', 'ID_USERCREATED', 'label.dt_created', 'label.id_usercreated']);
  if (entity.auditUpdate) columns.push(['DT_UPDATED', 'ID_USERUPDATED', 'label.dt_updated', 'label.id_userupdated']);
  if (!columns.length) { log('  aviso: ' + entity.name + ' não tem auditoria de inserção/alteração; --audit ignorado.'); return added; }
  columns.forEach(([dateColumn, userColumn, dateLabel, userLabel]) => {
    const date = newField(catalog.key, node.alias, entity.name, dateColumn, { label: dateLabel, path: fieldPath, type: 'T', campobdds: dateColumn });
    node.fields.push(date);
    added.push(date);
    const childAlias = uniqueAlias(catalog, node.alias + '_' + userColumn.replace(/^ID_/, ''));
    node.children = node.children || [];
    node.children.push({
      name: childAlias,
      join: 'LEFT JOIN CRM_USER ' + childAlias + ' ON (' + childAlias + '.ID_USERS = ' + node.alias + '.' + userColumn + ')',
      alias: childAlias,
      entity: 'CRM_USER',
      fields: [newField(catalog.key, childAlias, 'CRM_USER', 'DS_USERS', { label: userLabel, path: fieldPath })]
    });
    added.push(node.children[node.children.length - 1].fields[0]);
  });
  return added;
}

// ---------------------------------------------------------------- validação

// Prefixos usados como `X.COLUNA` no join.
function aliasTokens(join) {
  const tokens = new Set();
  const regex = /([A-Za-z_][A-Za-z0-9_]*)\s*\.\s*[A-Za-z_][A-Za-z0-9_]*/g;
  let match;
  while ((match = regex.exec(join || ''))) tokens.add(upper(match[1]));
  return tokens;
}

// Tabelas e aliases declarados pelo próprio join (`JOIN TABELA [AS] ALIAS`), inclusive joins compostos.
function declaredTokens(join) {
  const tokens = new Set();
  const reserved = /^(ON|WITH|LEFT|RIGHT|INNER|OUTER|CROSS|FULL|JOIN|WHERE|AND|OR)$/;
  const regex = /JOIN\s+([A-Za-z_][A-Za-z0-9_]*)(?=(?:\s+(?:AS\s+)?([A-Za-z_][A-Za-z0-9_]*))?)/gi;
  let match;
  while ((match = regex.exec(join || ''))) {
    tokens.add(upper(match[1]));
    if (match[2] && !reserved.test(upper(match[2]))) tokens.add(upper(match[2]));
  }
  return tokens;
}

async function validateCatalog(catalog, options) {
  const errors = [];
  const warnings = [];
  const len = (value, max, what) => { if (!empty(value) && String(value).length > max) errors.push(what + ' excede ' + max + ' caracteres (' + String(value).length + ').'); };

  if (empty(catalog.key)) errors.push('Catálogo sem `key`.');
  len(catalog.key, LIMITS.catalogKey, 'key do catálogo');
  if (empty(catalog.label)) errors.push('Catálogo sem `label`.');
  len(catalog.label, LIMITS.catalogLabel, 'label do catálogo');
  if (empty(catalog.entity)) errors.push('Catálogo sem `entity`.');
  if (catalog.hidecatalog !== 'N' && catalog.hidecatalog !== 'Y') {
    errors.push('`hidecatalog` deve ser "N" ou "Y" (o upload grava o valor recebido; ausente vira NULL e o catálogo some da lista).');
  }
  if (catalog.inactive === true) warnings.push('`inactive: true` é ignorado: o upload sempre grava DO_INACTIVE = N.');
  if (!Array.isArray(catalog.alias) || catalog.alias.length !== 1) errors.push('`alias` deve ter exatamente um alias raiz (tem ' + (catalog.alias || []).length + ').');
  else {
    if (upper(catalog.alias[0].entity) !== upper(catalog.entity)) warnings.push('Alias raiz usa ' + catalog.alias[0].entity + ', mas o catálogo declara entity ' + catalog.entity + '.');
    if (!empty(catalog.alias[0].join)) warnings.push('Alias raiz tem join; ele é ignorado (o FROM usa entity + alias).');
  }
  if (!Array.isArray(catalog.restrictions)) errors.push('`restrictions` deve ser uma lista (use [] se não houver): o upload lê restrictions.length depois de gravar aliases e campos.');

  const seenAlias = {};
  const seenKey = {};
  const entities = new Set();
  const fieldRefs = [];
  const labels = new Set();
  const addLabel = value => { if (!empty(value) && /^label\.[^\s]+$/i.test(String(value).trim())) labels.add(String(value).trim().toLowerCase()); };
  addLabel(catalog.label);
  const externalKeys = new Set();

  walk(catalog, (alias, parent) => {
    const where = 'alias ' + (alias.alias || '(sem alias)');
    if (empty(alias.alias)) errors.push(where + ': `alias` vazio.');
    if (empty(alias.entity)) errors.push(where + ': `entity` vazia.');
    else entities.add(upper(alias.entity));
    if (empty(alias.name)) warnings.push(where + ': `name` vazio.');
    len(alias.name, LIMITS.aliasName, where + ' name');
    len(alias.alias, LIMITS.alias, where + ' alias');
    len(alias.join, LIMITS.join, where + ' join');
    if (!empty(alias.alias) && !/^[A-Za-z_][A-Za-z0-9_]*$/.test(alias.alias)) warnings.push(where + ': alias com caracteres fora de [A-Za-z0-9_].');
    const aliasUp = upper(alias.alias);
    if (seenAlias[aliasUp]) errors.push(where + ': alias duplicado no catálogo (o upload casa alias por catálogo + alias e mistura os dois).');
    seenAlias[aliasUp] = true;
    if (parent) {
      if (empty(alias.join)) warnings.push(where + ': alias filho sem `join` (válido só se outro alias já faz o join desta tabela; senão o SQL fica sem ela).');
      else {
        const declared = declaredTokens(alias.join);
        const known = new Set(ancestors(catalog, alias.alias).map(item => upper(item.alias)));
        declared.forEach(token => known.add(token));
        if (!new RegExp('\\b' + aliasUp + '\\b', 'i').test(alias.join)) warnings.push(where + ': o join não menciona o alias ' + alias.alias + ' (os campos são lidos como ' + alias.alias + '.COLUNA).');
        aliasTokens(alias.join).forEach(token => { if (!known.has(token)) warnings.push(where + ': o join referencia `' + token + '`, que não é ancestral nem declarado no próprio join.'); });
      }
    }
    (alias.fields || []).forEach(field => {
      const fwhere = where + ' campo ' + (field.key || field.field);
      if (empty(field.key)) errors.push(fwhere + ': sem `key`.');
      len(field.key, LIMITS.fieldKey, fwhere + ' key');
      if (field.key && seenKey[field.key]) errors.push(fwhere + ': key duplicada no catálogo.');
      seenKey[field.key] = true;
      if (empty(field.path)) errors.push(fwhere + ': `path` vazio (o carregamento do catálogo faz split no path e falha).');
      len(field.path, LIMITS.path, fwhere + ' path');
      if (empty(field.label)) warnings.push(fwhere + ': `label` vazio.');
      len(field.label, LIMITS.fieldLabel, fwhere + ' label');
      ['campobdds', 'functionsql', 'functionresult', 'externaljoin', 'externalcatalogkey', 'objetobdfk', 'querykeyfk'].forEach(prop => len(field[prop], LIMITS[prop], fwhere + ' ' + prop));
      const flags = BOOL_PROPS.map(prop => field[prop]);
      flags.forEach((value, index) => { if (typeof value !== 'boolean') warnings.push(fwhere + ': `' + BOOL_PROPS[index] + '` deveria ser booleano.'); });
      if (['G', 'N', 'T'].indexOf(field.type) < 0 && !(field.type === null && flags.every(value => !value))) {
        warnings.push(fwhere + ': `type` "' + field.type + '" (use G texto, N número, T data).');
      }
      if (!empty(field.externalcatalogkey)) { externalKeys.add(field.externalcatalogkey); return; }
      if (empty(field.field) && empty(field.campobdds)) errors.push(fwhere + ': sem `field` nem `campobdds`.');
      addLabel(field.label);
      String(field.path || '').split('|').forEach(part => addLabel(part));
      fieldRefs.push({ where: fwhere, entity: upper(alias.entity), field: field.field, campobdds: field.campobdds, key: field.key });
    });
  });

  if (options && options.remote && entities.size) {
    const list = Array.from(entities);
    const known = new Set((await sqlRows('SELECT DS_OBJETOBD FROM OBJETOBD WHERE DS_OBJETOBD IN (' + inList(list) + ')')).map(row => upper(row.ds_objetobd)));
    list.forEach(name => { if (!known.has(name)) errors.push('Entidade inexistente: ' + name + ' (o upload falha no meio, depois de apagar os aliases).'); });

    const attrs = {};
    (await sqlRows('SELECT O.DS_OBJETOBD, C.DS_CAMPOBD FROM CAMPOBD C JOIN OBJETOBD O ON O.ID_OBJETOBD = C.ID_OBJETOBD WHERE O.DS_OBJETOBD IN (' + inList(list) + ')'))
      .forEach(row => { (attrs[upper(row.ds_objetobd)] = attrs[upper(row.ds_objetobd)] || new Set()).add(String(row.ds_campobd)); });
    const physical = {};
    (await sqlRows('SELECT TABLE_NAME, COLUMN_NAME FROM INFORMATION_SCHEMA.COLUMNS WHERE TABLE_NAME IN (' + inList(list) + ')'))
      .forEach(row => { (physical[upper(row.table_name)] = physical[upper(row.table_name)] || new Set()).add(upper(row.column_name)); });

    fieldRefs.forEach(ref => {
      const set = attrs[ref.entity] || new Set();
      const isAttr = !empty(ref.field) && set.has(String(ref.field));
      const caseOnly = !isAttr && !empty(ref.field) && Array.from(set).some(name => upper(name) === upper(ref.field));
      if (caseOnly) errors.push(ref.where + ': `field` ' + ref.field + ' difere só na caixa do atributo da entidade; use o nome exato.');
      if (!empty(ref.campobdds)) {
        if (!(physical[ref.entity] || new Set()).has(upper(ref.campobdds))) warnings.push(ref.where + ': campobdds ' + ref.campobdds + ' não existe em ' + ref.entity + ' (válido só se o join do alias trouxer outra tabela com essa coluna).');
      } else if (!isAttr && !caseOnly) {
        const exists = (physical[ref.entity] || new Set()).has(upper(ref.field));
        errors.push(ref.where + ': ' + ref.field + ' não é atributo de ' + ref.entity + (exists ? ' (coluna de sistema: informe campobdds = "' + upper(ref.field) + '")' : '') + '; o upload descartaria o campo sem erro.');
      }
    });

    const keys = fieldRefs.map(ref => ref.key).filter(Boolean);
    for (const part of chunk(keys, 200)) {
      const rows = await sqlRows('SELECT F.DS_KEY, C.DS_KEY CATALOG FROM REPORT_CATALOGFIELD F JOIN REPORT_CATALOGALIAS A ON A.ID_CATALOGALIAS = F.ID_CATALOGALIAS '
        + 'JOIN REPORT_CATALOG C ON C.ID_CATALOG = A.ID_CATALOG WHERE C.DS_KEY <> ' + str(catalog.key) + ' AND F.DS_KEY IN (' + inList(part) + ')');
      rows.forEach(row => errors.push('Key de campo já usada no catálogo ' + row.catalog + ': ' + row.ds_key + ' (a execução busca campos só pela key; o outro catálogo seria tratado como externo).'));
    }

    if (externalKeys.size) {
      const found = new Set((await sqlRows('SELECT DS_KEY FROM REPORT_CATALOG WHERE DS_KEY IN (' + inList(Array.from(externalKeys)) + ')')).map(row => row.ds_key));
      externalKeys.forEach(key => { if (!found.has(key)) warnings.push('externalcatalogkey inexistente neste ambiente: ' + key + ' (a seção desse catálogo externo não aparece).'); });
    }

    const missing = await missingLabels(Array.from(labels));
    if (missing.length) warnings.push(missing.length + ' label(s) inexistente(s) em CORE_LABEL (aparecem como a própria key): ' + missing.slice(0, 15).join(', ') + (missing.length > 15 ? ', …' : '') + '. Veja `labels`.');
  }
  return { errors, warnings };
}

async function missingLabels(keys) {
  const existing = new Set();
  for (const part of chunk(keys, 200)) {
    (await sqlRows('SELECT LOWER(DS_KEY) DS_KEY FROM CORE_LABEL WHERE LOWER(DS_KEY) IN (' + inList(part) + ')')).forEach(row => existing.add(row.ds_key));
  }
  return keys.filter(key => !existing.has(key)).sort();
}

function report(result) {
  result.errors.forEach(message => log('ERRO   ' + message));
  result.warnings.forEach(message => log('AVISO  ' + message));
  log(result.errors.length ? result.errors.length + ' erro(s).' : 'Sem erros' + (result.warnings.length ? ' (' + result.warnings.length + ' aviso(s)).' : '.'));
}

// ---------------------------------------------------------------- diff / impacto

function norm(value) { return value === undefined || value === '' ? null : value; }

function snapshot(catalog) {
  const aliases = {};
  const fields = {};
  walk(catalog, (alias, parent) => {
    aliases[upper(alias.alias)] = { entity: upper(alias.entity), join: norm(alias.join) && String(alias.join).trim(), parent: parent ? upper(parent.alias) : null, name: norm(alias.name) };
    (alias.fields || []).forEach(field => {
      const item = { alias: upper(alias.alias) };
      FIELD_PROPS.forEach(prop => { item[prop] = BOOL_PROPS.indexOf(prop) >= 0 ? !!field[prop] : norm(field[prop]); });
      fields[field.key] = item;
    });
  });
  return { aliases, fields, head: { label: catalog.label, entity: upper(catalog.entity), hidecatalog: catalog.hidecatalog }, restrictions: JSON.stringify(catalog.restrictions || []) };
}

function compare(local, remote) {
  const a = snapshot(local);
  const b = snapshot(remote);
  const out = { aliasesAdded: [], aliasesRemoved: [], aliasesChanged: [], fieldsAdded: [], fieldsRemoved: [], fieldsChanged: [], head: [], restrictions: a.restrictions !== b.restrictions };
  Object.keys(a.aliases).forEach(name => {
    if (!b.aliases[name]) out.aliasesAdded.push(name);
    else {
      const diffs = Object.keys(a.aliases[name]).filter(prop => a.aliases[name][prop] !== b.aliases[name][prop]);
      if (diffs.length) out.aliasesChanged.push({ name, diffs: diffs.map(prop => prop + ': ' + JSON.stringify(b.aliases[name][prop]) + ' → ' + JSON.stringify(a.aliases[name][prop])) });
    }
  });
  Object.keys(b.aliases).forEach(name => { if (!a.aliases[name]) out.aliasesRemoved.push(name); });
  Object.keys(a.fields).forEach(key => {
    if (!b.fields[key]) out.fieldsAdded.push(key);
    else {
      const diffs = Object.keys(a.fields[key]).filter(prop => a.fields[key][prop] !== b.fields[key][prop]);
      if (diffs.length) out.fieldsChanged.push({ key, diffs: diffs.map(prop => prop + ': ' + JSON.stringify(b.fields[key][prop]) + ' → ' + JSON.stringify(a.fields[key][prop])) });
    }
  });
  Object.keys(b.fields).forEach(key => { if (!a.fields[key]) out.fieldsRemoved.push(key); });
  Object.keys(a.head).forEach(prop => { if (a.head[prop] !== b.head[prop]) out.head.push(prop + ': ' + JSON.stringify(b.head[prop]) + ' → ' + JSON.stringify(a.head[prop])); });
  out.empty = !out.aliasesAdded.length && !out.aliasesRemoved.length && !out.aliasesChanged.length && !out.fieldsAdded.length
    && !out.fieldsRemoved.length && !out.fieldsChanged.length && !out.head.length && !out.restrictions;
  return out;
}

function printDiff(diff) {
  if (diff.empty) { log('Sem diferenças.'); return; }
  diff.head.forEach(line => log('~ catálogo ' + line));
  diff.aliasesAdded.forEach(name => log('+ alias ' + name));
  diff.aliasesRemoved.forEach(name => log('- alias ' + name));
  diff.aliasesChanged.forEach(item => log('~ alias ' + item.name + '  ' + item.diffs.join('; ')));
  diff.fieldsAdded.forEach(key => log('+ campo ' + key));
  diff.fieldsRemoved.forEach(key => log('- campo ' + key));
  diff.fieldsChanged.forEach(item => log('~ campo ' + item.key + '  ' + item.diffs.join('; ')));
  if (diff.restrictions) log('~ restrictions alteradas');
  log('Resumo: aliases +' + diff.aliasesAdded.length + ' -' + diff.aliasesRemoved.length + ' ~' + diff.aliasesChanged.length
    + ' | campos +' + diff.fieldsAdded.length + ' -' + diff.fieldsRemoved.length + ' ~' + diff.fieldsChanged.length);
}

async function fieldUsage(keys) {
  const usage = {};
  for (const key of keys) {
    const needle = str('"' + key + '"');
    const views = await sqlRows('SELECT ID_VIEW, DS_VIEW FROM REPORT_VIEW WHERE CHARINDEX(' + needle + ', TX_STRUCTURE) > 0');
    const dash = await sqlRows('SELECT ID_DASHBOARDITEM, DS_TITLE FROM REPORT_DASHBOARDITEM WHERE CHARINDEX(' + needle + ', TX_DATASOURCE) > 0 OR CHARINDEX(' + needle + ', TX_CLIENTSTRUCTURE) > 0');
    if (views.length || dash.length) usage[key] = { views, dash };
  }
  return usage;
}

function printUsage(usage) {
  Object.keys(usage).forEach(key => {
    const item = usage[key];
    log('  ' + key + ': ' + item.views.length + ' visão(ões)' + (item.views.length ? ' [' + item.views.slice(0, 5).map(v => v.id_view + ' ' + v.ds_view).join('; ') + ']' : '')
      + (item.dash.length ? ', ' + item.dash.length + ' item(ns) de dashboard' : ''));
  });
}

async function deployersFor(key) {
  const needles = ['"' + key + '"', '\'' + key + '\''];
  return sqlRows('SELECT P.DS_KEY, M.DS_KEY MODULE FROM CORE_PATTERN P LEFT JOIN CORE_MODULE M ON M.ID_MODULE = P.ID_MODULE '
    + 'WHERE P.ID_PATTERNTYPE = 10 AND (' + needles.map(needle => 'CHARINDEX(' + str(needle) + ', P.TX_PATTERNSOURCE) > 0').join(' OR ') + ') ORDER BY 1');
}

function activeModule() {
  if (args.module) return { key: String(args.module), id: args.module };
  try {
    const active = require(ACTIVE_MODULE).readActiveModule(root, serverUrl);
    return active.module || null;
  } catch (ignore) { return null; }
}

// ---------------------------------------------------------------- comandos

async function cmdList() {
  const rows = await sqlRows('SELECT C.ID_CATALOG, C.DS_KEY, C.DS_LABELKEY, O.DS_OBJETOBD, C.DO_HIDECATALOG, C.DO_INACTIVE, '
    + '(SELECT COUNT(*) FROM REPORT_CATALOGALIAS A WHERE A.ID_CATALOG = C.ID_CATALOG) NALIAS, '
    + '(SELECT COUNT(*) FROM REPORT_CATALOGFIELD F JOIN REPORT_CATALOGALIAS A ON A.ID_CATALOGALIAS = F.ID_CATALOGALIAS WHERE A.ID_CATALOG = C.ID_CATALOG) NFIELD, '
    + '(SELECT COUNT(*) FROM REPORT_VIEW V WHERE V.ID_CATALOG = C.ID_CATALOG) NVIEW '
    + 'FROM REPORT_CATALOG C LEFT JOIN OBJETOBD O ON O.ID_OBJETOBD = C.ID_OBJETOBD ORDER BY C.DS_KEY');
  const shown = rows.filter(row => args.all || row.do_hidecatalog !== 'Y');
  log('id | key | entidade | aliases | campos | visões | flags | label');
  shown.forEach(row => log([row.id_catalog, row.ds_key, row.ds_objetobd, row.nalias, row.nfield, row.nview,
    (row.do_hidecatalog === 'Y' ? 'oculto ' : '') + (row.do_inactive === 'Y' ? 'inativo' : ''), row.ds_labelkey].join(' | ')));
  if (shown.length < rows.length) log((rows.length - shown.length) + ' catálogo(s) oculto(s) (catálogos externos); use --all.');
}

async function cmdShow(ref) {
  const remote = await fetchRemote(ref);
  if (!remote) throw new Error('Catálogo não encontrado: ' + ref);
  const { row, catalog } = remote;
  let aliases = 0, fields = 0;
  walk(catalog, alias => { aliases++; fields += (alias.fields || []).length; });
  log(row.ds_key + ' (id ' + row.id_catalog + ') — ' + catalog.label);
  log('Entidade raiz: ' + catalog.entity + ' | aliases: ' + aliases + ' | campos: ' + fields + ' | restrictions: ' + (catalog.restrictions || []).length
    + ' | oculto: ' + row.do_hidecatalog + ' | inativo: ' + row.do_inactive + ' | atualizado: ' + (row.dt_updated || '-'));
  const views = await sqlRows('SELECT COUNT(*) N FROM REPORT_VIEW WHERE ID_CATALOG = ' + row.id_catalog);
  log('Visões no catálogo: ' + views[0].n);
  const deployers = await deployersFor(row.ds_key);
  if (!deployers.length) log('Packer deployers: nenhum referencia este catálogo (alterações ficam só neste ambiente).');
  deployers.forEach(item => log('Packer deployer: ' + item.ds_key + ' (módulo ' + item.module + ')' + (PRODUCT_MODULE.test(item.module || '') ? ' — PRODUTO' : '')));
  const file = fileFor(row.ds_key);
  if (fs.existsSync(file)) {
    const diff = compare(readJson(file), catalog);
    log('Arquivo local: ' + path.relative(root, file) + (diff.empty ? ' (igual ao ambiente)' : ' (DIFERE do ambiente; veja `diff`)'));
  } else log('Arquivo local: não baixado.');
}

async function cmdPull(ref) {
  const remote = await fetchRemote(ref);
  if (!remote) throw new Error('Catálogo não encontrado: ' + ref);
  const file = fileFor(remote.row.ds_key);
  if (fs.existsSync(file) && !args.force) {
    const diff = compare(readJson(file), remote.catalog);
    if (diff.empty) { log('Arquivo local já igual ao ambiente: ' + path.relative(root, file)); return; }
    throw new Error('O arquivo local difere do ambiente (pode haver trabalho não publicado). Veja `diff`; use --force para sobrescrever.');
  }
  writeJson(file, remote.catalog);
  log('Baixado ' + path.relative(root, file));
}

async function cmdTree(ref) {
  const { source, catalog } = await loadForRead(ref);
  log(catalog.key + ' — ' + catalog.label + ' [' + source + ']');
  let start = catalog.alias;
  if (args.alias) {
    const found = findAlias(catalog, args.alias);
    if (!found) throw new Error('Alias não encontrado: ' + args.alias);
    start = [found.alias];
  }
  (function print(list, depth) {
    (list || []).forEach(alias => {
      log('  '.repeat(depth) + '[' + alias.alias + '] ' + alias.entity + ' (' + (alias.fields || []).length + ' campos)' + (alias.join ? '  ' + String(alias.join).replace(/\s+/g, ' ').trim() : ''));
      if (args.fields) (alias.fields || []).forEach(field => log('  '.repeat(depth + 1) + '· ' + field.field + ' ' + (field.type || '-') + (field.campobdds ? ' (campobdds)' : '')
        + (field.externalcatalogkey ? ' → catálogo ' + field.externalcatalogkey : '') + ' | ' + field.key + ' | ' + field.label + ' | ' + field.path));
      print(alias.children, depth + 1);
    });
  })(start, 0);
}

async function cmdEntity(table) {
  const entity = await getEntity(table);
  const keys = entity.attributes.map(attr => ('label.' + entity.name + '.' + attr.name).toLowerCase());
  const missing = new Set(await missingLabels(keys));
  log(entity.name + ' — auditoria: inserção ' + (entity.auditInsert ? 'sim' : 'não') + ', alteração ' + (entity.auditUpdate ? 'sim' : 'não'));
  log('coluna | tipo | catálogo | PK | FK → | domínios | label');
  entity.attributes.forEach(attr => {
    const ref = attr.reference && attr.reference.fields && attr.reference.fields.length === 1 ? attr.reference.referenceEntity + '.' + attr.reference.referenceFields[0] : '';
    const labelKey = ('label.' + entity.name + '.' + attr.name).toLowerCase();
    log([attr.name, attr.type, catalogType(attr.type), attr.primaryKey ? 'PK' : '', ref, (attr.domains || []).length || '', labelKey + (missing.has(labelKey) ? ' (inexistente)' : '')].join(' | '));
  });
}

async function cmdAddTable(ref) {
  if (!args.table || !args.parent) throw new Error('Informe --table e --parent.');
  const { file, catalog } = await loadLocal(ref, true);
  const parentFound = findAlias(catalog, args.parent);
  if (!parentFound) throw new Error('Alias pai não encontrado: ' + args.parent + ' (veja `tree`).');
  const parent = parentFound.alias;
  const entity = await getEntity(args.table);
  const table = upper(entity.name);
  const aliasName = args.alias ? upper(args.alias) : uniqueAlias(catalog, aliasNames(catalog).has(table) ? parent.alias + '_' + table : table);
  if (aliasNames(catalog).has(aliasName)) throw new Error('Alias já existe no catálogo: ' + aliasName);
  if (aliasName.length > LIMITS.alias) throw new Error('Alias excede ' + LIMITS.alias + ' caracteres: ' + aliasName);

  let join = args.join;
  let joinColumn = null;
  if (!join) {
    const single = attr => attr.reference && attr.reference.fields && attr.reference.fields.length === 1;
    let toParent = entity.attributes.filter(attr => single(attr) && upper(attr.reference.referenceEntity) === upper(parent.entity));
    if (args['join-column']) toParent = toParent.filter(attr => upper(attr.name) === upper(args['join-column']));
    const parentEntity = await getEntity(parent.entity);
    let fromParent = parentEntity.attributes.filter(attr => single(attr) && upper(attr.reference.referenceEntity) === table);
    if (args['join-column']) fromParent = fromParent.filter(attr => upper(attr.name) === upper(args['join-column']));
    if (toParent.length === 1) {
      joinColumn = upper(toParent[0].name);
      join = 'LEFT JOIN ' + table + ' ' + aliasName + ' ON (' + aliasName + '.' + joinColumn + ' = ' + parent.alias + '.' + upper(toParent[0].reference.referenceFields[0]) + ')';
    } else if (!toParent.length && fromParent.length === 1) {
      join = 'LEFT JOIN ' + table + ' ' + aliasName + ' ON (' + parent.alias + '.' + upper(fromParent[0].name) + ' = ' + aliasName + '.' + upper(fromParent[0].reference.referenceFields[0]) + ')';
    } else {
      const candidates = toParent.map(attr => table + '.' + attr.name + ' → ' + parent.entity).concat(fromParent.map(attr => parent.entity + '.' + attr.name + ' → ' + table));
      throw new Error('Não foi possível deduzir o join entre ' + table + ' e ' + parent.alias + ' (' + parent.entity + '). '
        + (candidates.length ? 'Referências: ' + candidates.join(', ') + '; escolha com --join-column.' : 'Nenhuma FK entre as entidades; informe --join.'));
    }
  }

  const only = new Set(csv(args.fields).map(upper));
  const exclude = new Set(csv(args.exclude).map(upper));
  if (joinColumn && !only.has(joinColumn)) exclude.add(joinColumn);
  const attrs = entity.attributes.filter(attr => (!only.size || only.has(upper(attr.name))) && !exclude.has(upper(attr.name)));
  const unknown = Array.from(only).filter(name => !entity.attributes.some(attr => upper(attr.name) === name));
  if (unknown.length) throw new Error('Colunas inexistentes em ' + table + ': ' + unknown.join(', '));

  const fieldPath = args.path || ((mostCommonPath(catalog, parent.alias) ? mostCommonPath(catalog, parent.alias) + ' | ' : '') + 'label.' + table.toLowerCase());
  const node = { name: aliasName, join, alias: aliasName, entity: table, fields: [] };
  attrs.forEach(attr => node.fields.push(newField(catalog.key, aliasName, table, attr.name, { path: fieldPath, type: catalogType(attr.type) })));
  parent.children = parent.children || [];
  parent.children.push(node);
  const fks = await fkDescriptions(catalog, node, entity, attrs, fieldPath, new Set(joinColumn ? [joinColumn] : []));
  const audit = args.audit ? auditFields(catalog, node, entity, fieldPath) : [];

  log('Alias ' + aliasName + ' (' + table + ') sob ' + parent.alias + ':');
  log('  join: ' + join);
  log('  path: ' + fieldPath);
  if (exclude.size) log('  colunas excluídas: ' + Array.from(exclude).join(', ') + (joinColumn ? ' (coluna do join, já exposta pelo pai)' : ''));
  node.fields.forEach(field => log('  + ' + field.field + ' ' + field.type + ' | ' + field.key + ' | ' + field.label));
  fks.forEach(child => log('  + FK ' + child.alias + ': ' + child.fields[0].field + ' de ' + child.entity + ' | ' + child.fields[0].key + ' | ' + child.fields[0].label));
  if (audit.length) log('  + auditoria: ' + audit.map(field => field.field).join(', '));
  await finishEdit(file, catalog);
}

async function cmdAddFields(ref) {
  if (!args.alias || (!args.fields && !args['all-new'])) throw new Error('Informe --alias e --fields (ou --all-new).');
  const { file, catalog } = await loadLocal(ref, true);
  const found = findAlias(catalog, args.alias);
  if (!found) throw new Error('Alias não encontrado: ' + args.alias);
  const node = found.alias;
  node.fields = node.fields || [];
  const entity = await getEntity(node.entity);
  const present = new Set(node.fields.map(field => upper(field.field)));
  // colunas que apontam para a entidade do alias pai são a ligação do join (o pai já as expõe)
  const parentEntity = found.parent ? upper(found.parent.entity) : null;
  const joinColumns = new Set(entity.attributes.filter(attr => attr.reference && parentEntity && upper(attr.reference.referenceEntity) === parentEntity).map(attr => upper(attr.name)));
  const wanted = args['all-new']
    ? entity.attributes.map(attr => upper(attr.name)).filter(name => !present.has(name) && !joinColumns.has(name))
    : csv(args.fields).map(upper);
  if (args['all-new'] && joinColumns.size) log('  ignoradas (ligação com o pai ' + parentEntity + '): ' + Array.from(joinColumns).join(', '));
  const attrs = [];
  wanted.forEach(name => {
    const attr = entity.attributes.find(item => upper(item.name) === name);
    if (!attr) throw new Error('Coluna inexistente em ' + entity.name + ': ' + name + ' (coluna de sistema? use edit-field/campobdds).');
    if (present.has(name)) { log('  já existe: ' + name); return; }
    attrs.push(attr);
  });
  if (!attrs.length) { log('Nada a adicionar.'); return; }
  const fieldPath = args.path || mostCommonPath(catalog, node.alias) || ('label.' + upper(node.entity).toLowerCase());
  attrs.forEach(attr => node.fields.push(newField(catalog.key, node.alias, node.entity, attr.name, { path: fieldPath, type: catalogType(attr.type) })));
  const fks = await fkDescriptions(catalog, node, entity, attrs, fieldPath, joinColumns);
  log('Campos adicionados em ' + node.alias + ' (path ' + fieldPath + '):');
  node.fields.slice(-attrs.length).forEach(field => log('  + ' + field.field + ' ' + field.type + ' | ' + field.key + ' | ' + field.label));
  fks.forEach(child => log('  + FK ' + child.alias + ': ' + child.fields[0].field + ' de ' + child.entity + ' | ' + child.fields[0].key));
  await finishEdit(file, catalog);
}

async function cmdEditField(ref) {
  if (!args.key) throw new Error('Informe --key.');
  const { file, catalog } = await loadLocal(ref, true);
  const item = allFields(catalog).find(entry => entry.field.key === args.key);
  if (!item) throw new Error('Campo não encontrado: ' + args.key);
  const changes = [];
  ['label', 'path', 'type', 'campobdds', 'functionsql', 'functionresult'].forEach(prop => {
    if (args[prop] !== undefined) { changes.push(prop + ': ' + JSON.stringify(item.field[prop]) + ' → ' + JSON.stringify(args[prop])); item.field[prop] = args[prop] === 'null' ? null : String(args[prop]); }
  });
  BOOL_PROPS.forEach(prop => {
    if (args[prop] !== undefined) { const value = String(args[prop]) !== 'false'; changes.push(prop + ': ' + item.field[prop] + ' → ' + value); item.field[prop] = value; }
  });
  if (!changes.length) throw new Error('Nada a alterar.');
  changes.forEach(line => log('  ~ ' + line));
  await finishEdit(file, catalog);
}

async function cmdRemove(ref) {
  const { file, catalog } = await loadLocal(ref, true);
  let removedKeys = [];
  if (args.alias) {
    const found = findAlias(catalog, args.alias);
    if (!found) throw new Error('Alias não encontrado: ' + args.alias);
    if (!found.parent) throw new Error('Não é possível remover o alias raiz.');
    walk({ alias: [found.alias] }, alias => (alias.fields || []).forEach(field => removedKeys.push(field.key)));
    found.parent.children = found.parent.children.filter(alias => alias !== found.alias);
    if (!found.parent.children.length) delete found.parent.children;
    log('Removido alias ' + found.alias.alias + ' com ' + removedKeys.length + ' campo(s) (inclui filhos).');
  } else {
    const keys = new Set(csv(args.keys));
    if (!keys.size) throw new Error('Informe --keys ou --alias.');
    walk(catalog, alias => {
      alias.fields = (alias.fields || []).filter(field => { if (keys.has(field.key)) { removedKeys.push(field.key); return false; } return true; });
    });
    keys.forEach(key => { if (removedKeys.indexOf(key) < 0) log('  não encontrado: ' + key); });
    log('Removido(s) ' + removedKeys.length + ' campo(s).');
  }
  const usage = await fieldUsage(removedKeys);
  if (Object.keys(usage).length) { log('ATENÇÃO: campos removidos em uso (as visões passam a falhar):'); printUsage(usage); }
  await finishEdit(file, catalog);
}

async function finishEdit(file, catalog) {
  const result = await validateCatalog(catalog, { remote: true });
  report(result);
  if (args['dry-run']) { log('--dry-run: arquivo não alterado.'); return; }
  writeJson(file, catalog);
  log('Gravado ' + path.relative(root, file) + ' (local; publique com `publish`).');
}

async function cmdCopy(ref) {
  if (!args.key) throw new Error('Informe --key da cópia.');
  const newKey = String(args.key);
  const remote = await fetchRemote(ref);
  if (!remote) throw new Error('Catálogo de origem não encontrado: ' + ref);
  if (await catalogRow(newKey)) throw new Error('Já existe catálogo com a key ' + newKey + '. Use `pull` para editá-lo.');
  const file = fileFor(newKey);
  if (fs.existsSync(file) && !args.force) throw new Error('Arquivo local já existe: ' + path.relative(root, file) + ' (use --force).');
  const source = remote.catalog;
  const prefix = source.key + '.';
  const shortened = [];
  const rename = key => {
    const rest = String(key).startsWith(prefix) ? String(key).slice(prefix.length) : String(key).replace(/^catalog\./, '');
    const result = fitKey(newKey, rest);
    if (result !== newKey + '.' + rest) shortened.push(key + ' → ' + result);
    return result;
  };
  const copy = JSON.parse(JSON.stringify(source));
  copy.key = newKey;
  if (args.label) copy.label = String(args.label);
  copy.hidecatalog = copy.hidecatalog || 'N';
  copy.inactive = false;
  let count = 0;
  walk(copy, alias => (alias.fields || []).forEach(field => { field.key = rename(field.key); count++; }));
  (copy.restrictions || []).forEach(item => { if (item.ds_key) item.ds_key = newKey + '.' + String(item.ds_key).replace(prefix, '').replace(/^catalog\./, ''); });
  log('Cópia de ' + source.key + ' → ' + newKey + ': ' + count + ' keys de campo renomeadas.');
  if (shortened.length) { log(shortened.length + ' key(s) encurtada(s) com hash para caber em 100 caracteres:'); shortened.forEach(line => log('  ' + line)); }
  if (!args.label) log('Aviso: label mantida (' + copy.label + '); informe --label para diferenciar da original na tela.');
  await finishEdit(file, copy);
}

async function cmdValidate(ref) {
  const { source, catalog } = await loadForRead(ref);
  log('Validando ' + catalog.key + ' [' + source + ']');
  const result = await validateCatalog(catalog, { remote: true });
  report(result);
  if (result.errors.length) process.exitCode = 1;
}

async function cmdDiff(ref) {
  const { file, catalog } = await loadLocal(ref, false);
  const remote = await fetchRemote(catalog.key);
  if (!remote) { log('Catálogo novo (não existe no ambiente): ' + catalog.key + ' — ' + allFields(catalog).length + ' campos.'); return; }
  log(path.relative(root, file) + ' × ambiente (id ' + remote.row.id_catalog + ')');
  const diff = compare(catalog, remote.catalog);
  printDiff(diff);
  if (diff.fieldsRemoved.length) {
    const usage = await fieldUsage(diff.fieldsRemoved);
    if (Object.keys(usage).length) { log('Campos removidos em uso:'); printUsage(usage); }
  }
}

async function cmdLabels(ref) {
  const { catalog } = await loadForRead(ref);
  const keys = new Set();
  const add = value => { if (!empty(value) && /^label\.[^\s]+$/i.test(String(value).trim())) keys.add(String(value).trim().toLowerCase()); };
  add(catalog.label);
  allFields(catalog).forEach(({ field }) => { add(field.label); String(field.path || '').split('|').forEach(add); });
  const missing = await missingLabels(Array.from(keys));
  log(keys.size + ' label(s) referenciada(s); ' + missing.length + ' inexistente(s).');
  missing.forEach(key => {
    const users = allFields(catalog).filter(({ field }) => String(field.label).toLowerCase() === key || String(field.path || '').toLowerCase().split('|').map(s => s.trim()).indexOf(key) >= 0);
    log('  ' + key + (users.length ? '  (' + users.length + ' campo(s), ex.: ' + users[0].field.key + ')' : ''));
  });
}

async function cmdViews(ref) {
  if (args.key) {
    const usage = await fieldUsage([String(args.key)]);
    if (!Object.keys(usage).length) log('Nenhuma visão ou dashboard usa ' + args.key + '.');
    else printUsage(usage);
    return;
  }
  const row = await catalogRow(ref);
  if (!row) throw new Error('Catálogo não encontrado: ' + ref);
  const views = await sqlRows('SELECT ID_VIEW, DS_VIEW, DO_TYPE, DO_PRIVACY, DS_KEY FROM REPORT_VIEW WHERE ID_CATALOG = ' + row.id_catalog + ' ORDER BY DS_VIEW');
  log(views.length + ' visão(ões) em ' + row.ds_key + ':');
  views.forEach(view => log('  ' + view.id_view + ' | ' + view.ds_view + ' | tipo ' + view.do_type + ' | ' + (view.ds_key || '')));
}

async function cmdPublish(ref) {
  const { file, catalog } = await loadLocal(ref, false);
  log('Publicando ' + catalog.key + ' a partir de ' + path.relative(root, file) + ' em ' + serverUrl);
  const result = await validateCatalog(catalog, { remote: true });
  report(result);
  if (result.errors.length) throw new Error('Corrija os erros antes de publicar.');

  const deployers = await deployersFor(catalog.key);
  const module = activeModule();
  const product = deployers.filter(item => PRODUCT_MODULE.test(item.module || ''));
  if (product.length && !args['allow-product']) {
    throw new Error('Catálogo de produto (empacotado por ' + product.map(item => item.ds_key).join(', ') + '): a próxima atualização do produto sobrescreve a alteração. '
      + 'Altere a cópia espec (`copy`) ou use --allow-product se o usuário pediu explicitamente.');
  }
  if (!deployers.length) log('AVISO  Nenhum packer deployer empacota ' + catalog.key + ': a alteração fica só neste ambiente. Inclua a key em `catalogs` do deployer do módulo espec.');
  else if (module && module.key && !deployers.some(item => item.module === module.key)) log('AVISO  O módulo ativo (' + module.key + ') não empacota este catálogo; deployers: ' + deployers.map(item => item.ds_key + ' (' + item.module + ')').join(', ') + '.');

  const remote = await fetchRemote(catalog.key);
  if (remote) {
    const diff = compare(catalog, remote.catalog);
    printDiff(diff);
    if (diff.empty) { log('Nada a publicar.'); return; }
    if (diff.fieldsRemoved.length) {
      const usage = await fieldUsage(diff.fieldsRemoved);
      if (Object.keys(usage).length) {
        log('Campos removidos em uso:');
        printUsage(usage);
        if (!args['allow-removals']) throw new Error('Remoção de campos usados por visões/dashboards; confirme com o usuário e use --allow-removals.');
      }
    }
  } else log('Catálogo novo: ' + allFields(catalog).length + ' campos.');

  if (args['dry-run']) { log('--dry-run: nada publicado.'); return; }
  if (remote) {
    const backup = path.join(catalogDir, '.backup', catalog.key + '.' + new Date().toISOString().replace(/[:.]/g, '-') + '.json');
    writeJson(backup, remote.catalog);
    log('Backup do ambiente: ' + path.relative(root, backup));
  }
  await http('POST', '/api/reportbuilder/catalogs', catalog);
  const after = await fetchRemote(catalog.key);
  if (!after) throw new Error('Publicado, mas o catálogo não foi encontrado na conferência.');
  const check = compare(catalog, after.catalog);
  if (check.empty) {
    log('Publicado e conferido (id ' + after.row.id_catalog + '): ambiente igual ao arquivo local.');
  } else {
    log('Publicado (id ' + after.row.id_catalog + '), mas o ambiente difere do arquivo local:');
    printDiff(check);
    process.exitCode = 1;
  }
  writeJson(file, after.catalog);
}

// ---------------------------------------------------------------- main

const commands = {
  list: cmdList, show: cmdShow, pull: cmdPull, tree: cmdTree, entity: cmdEntity,
  'add-table': cmdAddTable, 'add-fields': cmdAddFields, 'edit-field': cmdEditField, remove: cmdRemove,
  copy: cmdCopy, validate: cmdValidate, diff: cmdDiff, labels: cmdLabels, views: cmdViews, publish: cmdPublish
};

(async function main() {
  const [command, ref] = args._;
  if (!command || !commands[command]) {
    log('Uso: node catalog.js <' + Object.keys(commands).join('|') + '> ... (veja o cabeçalho do script)');
    process.exitCode = 1;
    return;
  }
  if (command !== 'list' && command !== 'entity' && !ref) throw new Error('Informe o catálogo (key, id ou .json).');
  await commands[command](command === 'entity' ? (ref || args.table) : ref);
})().catch(error => { console.error('Erro: ' + error.message); process.exitCode = 1; });

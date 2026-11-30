#!/usr/bin/env node
'use strict';

/*
 * inPaaS permissions CLI — skill inpaas-permissions.
 *
 *   node permission.js list [--module <id|key>]          permissões do módulo (padrão: módulo ativo)
 *   node permission.js show <KEY>                         definição, forms/menus vinculados, concessões, uso no código
 *   node permission.js groups                             grupos de usuários
 *   node permission.js check <KEY>                        verificação para o usuário logado (plataforma × lib)
 *   node permission.js create <KEY> --types view,insert,update,delete,execute
 *        --label <label.key> [--text "<pt>" --en .. --es .. --fr ..]
 *        --group <group.label.key> [--forms <formKey,...>] [--comment <label.key>] [--dry-run]
 *   node permission.js link-forms <KEY> --forms <formKey,...> [--dry-run]    acrescenta forms sem desvincular os atuais
 *   node permission.js grant <KEY> --group <usergroup key|id> --types view,insert,... [--revoke] [--dry-run]
 *   node permission.js edit <KEY> [--label k --text .. --en .. --es .. --fr ..] [--group k] [--types ..]
 *        [--comment k] [--inactive true|false] [--dry-run]           preserva os forms vinculados
 *   node permission.js snippet <KEY>                       código pronto: backend, form, frontend/strategy
 *
 * Tudo pelas APIs do Studio/IAM via servidor local; nada por SQL (consultas só SELECT).
 * Globais: --root <projeto>, --server <url>, --module <id>.
 */

const fs = require('fs');
const path = require('path');

const ACTIVE_MODULE = path.join(__dirname, '..', '..', 'shared', 'active-module.js');
const TYPES = ['view', 'insert', 'update', 'delete', 'execute'];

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

async function http(method, route, body) {
  let response;
  try {
    response = await fetch(new URL(route, serverUrl), {
      method,
      headers: Object.assign({ Accept: 'application/json' }, body ? { 'Content-Type': 'application/json; charset=utf-8' } : {}),
      body: body ? JSON.stringify(body) : undefined,
      signal: AbortSignal.timeout(120000)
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
  const data = await http('POST', '/api/studio/dbexplorer/v2/run', { offset: 1, limit: 500, cmd: Buffer.from(sql, 'utf8').toString('base64'), txt: sql });
  return (data.list || []).map(row => {
    const item = {};
    data.fields.forEach((field, index) => { item[field.toLowerCase()] = row[index]; });
    return item;
  });
}

function quote(value) {
  if (!/^[\w.-]+$/.test(String(value))) throw new Error('Valor inválido para consulta: ' + value);
  return '\'' + value + '\'';
}

function parseTypes(text) {
  const list = String(text || '').toLowerCase().split(',').map(item => item.trim()).filter(Boolean);
  list.forEach(item => { if (!TYPES.includes(item)) throw new Error('Tipo inválido `' + item + '`; use ' + TYPES.join(', ') + '.'); });
  if (!list.length) throw new Error('Informe --types (' + TYPES.join(',') + ').');
  return list;
}

function flags(row) {
  return TYPES.map(type => (String(row['do_' + type] || '').toUpperCase() === 'Y' || row[type] === true ? type[0].toUpperCase() : '-')).join('');
}

async function resolveModule() {
  let id = args.module;
  if (!id) {
    const active = require(ACTIVE_MODULE).readActiveModule(root, serverUrl);
    if (!active.module) throw new Error(active.error);
    return { id: Number(active.module.id), key: active.module.key, title: active.module.title };
  }
  const rows = /^\d+$/.test(String(id))
    ? await sqlRows('SELECT ID_MODULE, DS_KEY, DS_MODULE FROM CORE_MODULE WHERE ID_MODULE = ' + Number(id))
    : await sqlRows('SELECT ID_MODULE, DS_KEY, DS_MODULE FROM CORE_MODULE WHERE DS_KEY = ' + quote(id));
  if (!rows.length) throw new Error('Módulo não encontrado: ' + id);
  return { id: rows[0].id_module, key: rows[0].ds_key, title: rows[0].ds_module };
}

async function getPermissionByKey(key) {
  const rows = await sqlRows('SELECT ID_PERMISSION FROM CORE_PERMISSION WHERE DS_KEY = ' + quote(key));
  if (!rows.length) return null;
  return http('GET', '/api/iam/permissions/' + rows[0].id_permission);
}

async function getLabel(key) {
  return http('GET', '/api/studio/modules/0/labels/' + encodeURIComponent(String(key).toLowerCase()));
}

async function locales() {
  return ((await http('GET', '/api/studio/languages')) || []).map(language => String(language.locale));
}

async function userGroupByKeyOrId(value) {
  const groups = await http('GET', '/api/iam/permissions/usergroups');
  const group = groups.find(item => String(item.id) === String(value) || item.key === value);
  if (!group) throw new Error('Grupo não encontrado: ' + value + '. Use `groups` para listar.');
  return group;
}

// ---------------------------------------------------------------- comandos

async function cmdList() {
  const module = await resolveModule();
  const rows = await sqlRows('SELECT P.ID_PERMISSION, P.DS_KEY, P.DS_GROUP, P.DS_LABELKEY, P.DO_INACTIVE, P.DO_VIEW, P.DO_INSERT, P.DO_UPDATE, P.DO_DELETE, P.DO_EXECUTE, ' +
    '(SELECT COUNT(*) FROM FORMULARIO F WHERE F.ID_PERMISSION = P.ID_PERMISSION) AS FORMS, ' +
    '(SELECT COUNT(*) FROM PERMISSIONRULE R WHERE R.ID_PERMISSION = P.ID_PERMISSION) AS RULES ' +
    'FROM CORE_PERMISSION P WHERE P.ID_MODULE = ' + Number(module.id) + ' ORDER BY P.DS_GROUP, P.DS_KEY');
  log('# Permissões do módulo ' + module.id + ' ' + module.key + ' (' + rows.length + ')\n');
  log('tipos: V=view I=insert U=update D=delete E=execute\n');
  rows.forEach(row => log([flags(row), row.ds_key, 'grupo ' + (row.ds_group || '—'), 'label ' + (row.ds_labelkey || '—'),
    row.forms + ' form(s)', row.rules + ' concessão(ões)', row.do_inactive === 'Y' ? 'INATIVA' : ''].filter(Boolean).join(' | ')));
}

async function cmdShow(key) {
  const permission = await getPermissionByKey(key);
  if (!permission) {
    log('`' + key + '` NÃO existe em CORE_PERMISSION.');
    log('- Plataforma (`inpaas.core.util.permission` e checagem de form): chave inexistente LIBERA todas as operações.');
    log('- Lib `plusoftcrm.libs.main.permission`: chave inexistente NEGA todas as operações.');
    process.exitCode = 1;
    return;
  }
  const [module] = await sqlRows('SELECT DS_KEY, DS_MODULE FROM CORE_MODULE WHERE ID_MODULE = ' + Number(permission.moduleId));
  log('# ' + permission.key + ' (id ' + permission.id + ')\n');
  log('- Módulo: ' + permission.moduleId + ' ' + (module ? module.ds_key : '?') + (permission.inactive ? ' — **INATIVA**' : ''));
  log('- Grupo: ' + (permission.group || '—') + ' | label: ' + (permission.label || '—') + (permission.comment ? ' | comentário: ' + permission.comment : ''));
  log('- Operações oferecidas: ' + TYPES.filter(type => permission.types && permission.types[type]).join(', '));
  if (module && !permission.key.startsWith(module.ds_key + '.')) log('- ⚠ chave fora do padrão `{módulo}.permission.{recurso}`');

  const labels = [permission.label, permission.group].filter(value => value && /^[a-z0-9_.-]+$/i.test(value));
  for (const labelKey of labels) {
    const label = await getLabel(labelKey);
    log('- Label `' + labelKey + '`: ' + (label && label.id != null ? '"' + label.text + '" ' + JSON.stringify(label.translations || {}) : '**não existe**'));
  }

  log('\n## Forms protegidos (' + (permission.forms || []).length + ')');
  (permission.forms || []).forEach(form => log('- ' + form.key + ' — ' + form.title + ' (' + form.module + ')'));
  const menus = await sqlRows('SELECT DS_KEY, DS_FORMKEY FROM MENU WHERE ID_PERMISSION = ' + Number(permission.id) + ' ORDER BY DS_KEY');
  log('\n## Menus (' + menus.length + ')');
  menus.forEach(menu => log('- ' + menu.ds_key + (menu.ds_formkey ? ' → ' + menu.ds_formkey : '')));
  const formsV2 = await sqlRows('SELECT DS_KEY FROM CORE_FORMV2 WHERE ID_PERMISSION = ' + Number(permission.id));
  if (formsV2.length) { log('\n## Forms v2 (' + formsV2.length + ')'); formsV2.forEach(form => log('- ' + form.ds_key)); }

  const rules = await sqlRows('SELECT G.ID_USERGROUP, G.DS_KEY, R.DO_VIEW, R.DO_INSERT, R.DO_UPDATE, R.DO_DELETE, R.DO_EXECUTE FROM PERMISSIONRULE R ' +
    'JOIN CORE_USERGROUP G ON G.ID_USERGROUP = R.ID_USERGROUP WHERE R.ID_PERMISSION = ' + Number(permission.id) + ' ORDER BY G.DS_KEY');
  log('\n## Concessões por grupo (' + rules.length + ') — G=concede, D=nega, vazio=herda');
  rules.forEach(rule => log('- ' + rule.ds_key + ' (' + rule.id_usergroup + '): ' + TYPES.map(type => type + '=' + (rule['do_' + type] || '·')).join(' ')));

  const sources = await sqlRows('SELECT DS_KEY FROM CORE_PATTERN WHERE TX_PATTERNSOURCE LIKE \'%' + permission.key.replace(/_/g, '[_]') + '%\' ORDER BY DS_KEY');
  const scripts = await sqlRows('SELECT DS_KEY FROM FORMULARIO WHERE TX_JAVASCRIPT LIKE \'%' + permission.key.replace(/_/g, '[_]') + '%\' ORDER BY DS_KEY');
  log('\n## Uso no código');
  log('- sources: ' + (sources.map(item => item.ds_key).join(', ') || 'nenhum'));
  log('- JS de forms: ' + (scripts.map(item => item.ds_key).join(', ') || 'nenhum'));
}

async function cmdGroups() {
  const groups = await http('GET', '/api/iam/permissions/usergroups');
  groups.forEach(group => log(group.id + '\t' + group.key + '\t' + group.name + (group.inactive ? '\t(inativo)' : '')));
}

async function cmdCheck(key) {
  const exists = await getPermissionByKey(key);
  const platform = await http('GET', '/api/iam/my-profile/permissions/' + encodeURIComponent(key));
  log('# Verificação de `' + key + '` para o usuário logado\n');
  log('- Existe em CORE_PERMISSION: ' + (exists ? 'sim (id ' + exists.id + ')' : '**não**'));
  log('- Plataforma (inpaas.core.util.permission / form): ' + TYPES.map(type => type + '=' + platform[type]).join(' '));
  if (!exists) log('  ⚠ chave inexistente: a plataforma libera tudo e a lib plusoftcrm.libs.main.permission nega tudo.');
  log('- Observação: usuários ROOT (plataforma) e `usergroup.admin` (lib) recebem tudo; teste com um usuário comum para validar concessões.');
}

async function ensureLabel(key, module, texts, required) {
  const current = await getLabel(key);
  if (current && current.id != null) { log('Label `' + key + '` já existe: "' + current.text + '".'); return null; }
  const allLocales = await locales();
  if (!texts.text) {
    if (required) throw new Error('A label `' + key + '` não existe: informe --text e as traduções (--' + allLocales.filter(l => l !== 'pt').join(' --') + ').');
    return null;
  }
  const translations = { pt: texts.text };
  allLocales.filter(locale => locale !== 'pt').forEach(locale => { if (texts[locale]) translations[locale] = texts[locale]; });
  const missing = allLocales.filter(locale => !translations[locale]);
  if (missing.length) throw new Error('Label `' + key + '`: tradução ausente em ' + missing.join(', ') + ' (use --' + missing.join(' --') + ').');
  return { moduleId: module.id, key: key.toLowerCase(), text: texts.text, translations };
}

async function formIds(list) {
  const keys = String(list || '').split(',').map(item => item.trim()).filter(Boolean);
  if (!keys.length) return [];
  const rows = await sqlRows('SELECT ID_FORMULARIO, DS_KEY, ID_PERMISSION FROM FORMULARIO WHERE DS_KEY IN (' + keys.map(quote).join(',') + ')');
  keys.forEach(key => { if (!rows.some(row => row.ds_key === key)) throw new Error('Form não encontrado: ' + key); });
  rows.filter(row => row.id_permission).forEach(row => log('⚠ ' + row.ds_key + ' já está ligado à permissão id ' + row.id_permission + '; será movido.'));
  return rows.map(row => ({ id: row.id_formulario, key: row.ds_key }));
}

async function cmdCreate(key) {
  const module = await resolveModule();
  if (!key || !/^[a-z0-9_.-]+$/.test(key)) throw new Error('Chave inválida: use minúsculas, números, ponto, hífen e underscore.');
  if (!key.startsWith(module.key + '.permission.') && !args['allow-prefix']) throw new Error('A chave deve seguir `' + module.key + '.permission.{recurso}` (módulo ativo ' + module.key + '). Exceção aprovada pelo usuário: --allow-prefix.');
  if (await getPermissionByKey(key)) throw new Error('A permissão `' + key + '` já existe; use `show`, `link-forms` ou `grant`.');
  const types = parseTypes(args.types);
  if (!args.label) throw new Error('Informe --label <label.key> (ex.: label.{tabela} ou label.{tabela}.list).');
  if (!args.group) throw new Error('Informe --group <chave de label do grupo> (ex.: ' + module.key + '.permission.adm).');

  const labelPlan = await ensureLabel(String(args.label), module, { text: args.text, en: args.en, es: args.es, fr: args.fr }, true);
  const isLabelKey = /^[a-z0-9_-]+(\.[a-z0-9_-]+)+$/i.test(String(args.group));
  if (!isLabelKey) log('⚠ Grupo `' + args.group + '` é texto literal (não traduzido); o padrão é uma chave de label como `' + module.key + '.permission.adm`.');
  const groupLabel = isLabelKey ? await getLabel(String(args.group)) : { id: 0 };
  if (!groupLabel || groupLabel.id == null) {
    const used = await sqlRows('SELECT DISTINCT DS_GROUP FROM CORE_PERMISSION WHERE ID_MODULE = ' + Number(module.id) + ' AND DS_GROUP IS NOT NULL');
    throw new Error('O grupo `' + args.group + '` não é uma label existente. Grupos do módulo: ' + (used.map(row => row.ds_group).join(', ') || 'nenhum') +
      '. Crie a label do grupo com traduções antes (API de labels).');
  }
  const forms = await formIds(args.forms);
  const model = {
    moduleId: module.id, key, label: String(args.label).toLowerCase(), group: String(args.group),
    comment: args.comment || null, inactive: false,
    types: TYPES.reduce((map, type) => { map[type] = types.includes(type); return map; }, {}),
    forms: forms.map(form => ({ id: form.id }))
  };
  log('# Nova permissão (módulo ' + module.id + ' ' + module.key + ')\n');
  log(JSON.stringify(model, null, 2));
  if (labelPlan) log('\nLabel a criar: ' + JSON.stringify(labelPlan));
  if (args['dry-run']) { log('\n[dry-run] nada foi gravado.'); return; }
  if (labelPlan) await http('POST', '/api/studio/modules/' + module.id + '/labels', labelPlan);
  const result = await http('POST', '/api/iam/permissions', model);
  log('\nCriada: id ' + result.id + '. Conferência:');
  await cmdShow(key);
}

async function cmdLinkForms(key) {
  const permission = await getPermissionByKey(key);
  if (!permission) throw new Error('Permissão não encontrada: ' + key);
  const add = await formIds(args.forms);
  if (!add.length) throw new Error('Informe --forms <formKey,...>.');
  // PUT com `forms` substitui os vínculos: enviar a lista completa (atuais + novos).
  const current = (permission.forms || []).map(form => ({ id: form.id }));
  const merged = current.concat(add.filter(form => !current.some(item => item.id === form.id)).map(form => ({ id: form.id })));
  log('Forms atuais: ' + ((permission.forms || []).map(form => form.key).join(', ') || 'nenhum'));
  log('Acrescentando: ' + add.map(form => form.key).join(', '));
  if (args['dry-run']) { log('[dry-run] nada foi gravado.'); return; }
  const model = Object.assign({}, permission, { forms: merged });
  await http('PUT', '/api/iam/permissions/' + permission.id, model);
  const after = await http('GET', '/api/iam/permissions/' + permission.id);
  log('Forms vinculados agora: ' + (after.forms || []).map(form => form.key).join(', '));
}

async function cmdGrant(key) {
  const permission = await getPermissionByKey(key);
  if (!permission) throw new Error('Permissão não encontrada: ' + key);
  if (!args.group) throw new Error('Informe --group <chave ou id do grupo de usuários>.');
  const group = await userGroupByKeyOrId(String(args.group));
  const types = parseTypes(args.types);
  const offered = TYPES.filter(type => permission.types && permission.types[type]);
  types.forEach(type => { if (!offered.includes(type)) throw new Error('A permissão não oferece `' + type + '` (oferece ' + offered.join(', ') + ').'); });

  const [rule] = await sqlRows('SELECT ID_PERMISSIONRULE, DO_VIEW, DO_INSERT, DO_UPDATE, DO_DELETE, DO_EXECUTE FROM PERMISSIONRULE WHERE ID_PERMISSION = ' +
    Number(permission.id) + ' AND ID_USERGROUP = ' + Number(group.id));
  // O POST regrava as cinco operações da regra: partir do estado atual e alterar só as pedidas.
  const next = {};
  TYPES.forEach(type => { next[type] = Boolean(rule && String(rule['do_' + type] || '').toUpperCase() === 'G'); });
  types.forEach(type => { next[type] = !args.revoke; });
  const item = Object.assign({ id: permission.id, rule: rule ? rule.id_permissionrule : null }, next);
  const payload = { id: group.id, modules: [{ groups: { spec: [item] } }] };
  log('Grupo ' + group.key + ' (' + group.id + ') em ' + key + ':');
  log('  antes:  ' + TYPES.map(type => type + '=' + (rule ? (rule['do_' + type] || '·') : '·')).join(' '));
  log('  depois: ' + TYPES.map(type => type + '=' + (next[type] ? 'G' : '·')).join(' ') + (Object.values(next).some(Boolean) ? '' : '  (regra será removida)'));
  if (args['dry-run']) { log('[dry-run] nada foi gravado.'); return; }
  await http('POST', '/api/iam/permission-rules', payload);
  const [after] = await sqlRows('SELECT DO_VIEW, DO_INSERT, DO_UPDATE, DO_DELETE, DO_EXECUTE FROM PERMISSIONRULE WHERE ID_PERMISSION = ' +
    Number(permission.id) + ' AND ID_USERGROUP = ' + Number(group.id));
  log('  gravado: ' + (after ? TYPES.map(type => type + '=' + (after['do_' + type] || '·')).join(' ') : 'sem regra'));
}

// Edita a definição preservando os forms vinculados (o PUT com `forms` é autoritativo).
async function cmdEdit(key) {
  const permission = await getPermissionByKey(key);
  if (!permission) throw new Error('Permissão não encontrada: ' + key);
  const next = JSON.parse(JSON.stringify(permission));
  const changes = [];
  if (args.label) {
    const plan = await ensureLabel(String(args.label), { id: permission.moduleId }, { text: args.text, en: args.en, es: args.es, fr: args.fr }, true);
    if (plan && !args['dry-run']) await http('POST', '/api/studio/modules/' + permission.moduleId + '/labels', plan);
    next.label = String(args.label).toLowerCase();
  }
  if (args.group) next.group = String(args.group);
  if (args.comment !== undefined) next.comment = args.comment === true ? null : String(args.comment);
  if (args.inactive !== undefined) next.inactive = String(args.inactive) === 'true';
  if (args.types) {
    const types = parseTypes(args.types);
    next.types = TYPES.reduce((map, type) => { map[type] = types.includes(type); return map; }, {});
    const removed = TYPES.filter(type => permission.types[type] && !next.types[type]);
    if (removed.length) changes.push('⚠ deixa de oferecer: ' + removed.join(', ') + ' (forms e regras que dependem disso passam a negar)');
  }
  ['label', 'group', 'comment', 'inactive'].forEach(field => {
    if (JSON.stringify(permission[field]) !== JSON.stringify(next[field])) changes.push(field + ': ' + JSON.stringify(permission[field]) + ' → ' + JSON.stringify(next[field]));
  });
  if (JSON.stringify(permission.types) !== JSON.stringify(next.types)) changes.push('types: ' + TYPES.filter(t => permission.types[t]).join(',') + ' → ' + TYPES.filter(t => next.types[t]).join(','));
  next.forms = (permission.forms || []).map(form => ({ id: form.id }));
  log('# Edição de ' + key + ' (forms preservados: ' + next.forms.length + ')');
  log(changes.length ? changes.map(item => '- ' + item).join('\n') : 'Nenhuma alteração.');
  if (!changes.length || args['dry-run']) { if (args['dry-run']) log('[dry-run] nada foi gravado.'); return; }
  await http('PUT', '/api/iam/permissions/' + permission.id, next);
  const after = await http('GET', '/api/iam/permissions/' + permission.id);
  if ((after.forms || []).length !== next.forms.length) throw new Error('Os forms vinculados mudaram após o PUT; confira com `show`.');
  log('Gravado. Forms vinculados: ' + (after.forms || []).length + '.');
}

// Snippets prontos para usar a permissão no back, no front e em strategies.
async function cmdSnippet(key) {
  const permission = await getPermissionByKey(key);
  if (!permission) throw new Error('Permissão não encontrada: ' + key + ' — crie-a antes de referenciá-la (chave inexistente: a plataforma libera tudo).');
  const offered = TYPES.filter(type => permission.types[type]);
  const op = offered.includes('execute') ? 'execute' : offered[0];
  const cap = op[0].toUpperCase() + op.slice(1);
  const hidden = 'hdn-permission-' + key.split('.').pop().replace(/[^a-z0-9]+/gi, '-');
  log('# Uso de `' + key + '` (oferece ' + offered.join(', ') + ')\n');
  log('## Backend (Nashorn) — lib do produto: chave inexistente → nega');
  log("```javascript\nvar permissions = require('plusoftcrm.libs.main.permission').mapPermissions('" + key + "');\nif (!permissions['" + op + "']) {\n  throw new (Java.type('br.com.inpaas.exception.UserException'))('error.permission.denied');\n}\n```");
  log('Mesma regra do form (ROOT libera; chave inexistente libera — só após `show` confirmar a chave):');
  log("```javascript\nif (!require('inpaas.core.util.permission').can" + cap + "('" + key + "')) { /* negar */ }\n```\n");
  log('## Form — proteção da tela');
  log('`node permission.js link-forms ' + key + ' --forms <formKey>`: VIEW abre, INSERT salva novo, UPDATE salva existente, DELETE exclui.');
  log('No JS do próprio form, o `<form>` traz `data-permission-{op}="true"` só para as operações liberadas:');
  log("```javascript\nvar canUpdate = localScope.is('[data-permission-update]'); // o scope do dynaform.onload é o <form>\n```\n");
  log('## Frontend com outra chave (strategy/JS) — preferir valor calculado no servidor');
  log('XML da strategy: `HIDDEN` `' + hidden + '`. Source isolado:');
  log("```javascript\nfunction beforeRender(args) {\n  if (args.renderContext.getFormField()) return;\n  var form = args.renderContext.getForm();\n  var map = require('plusoftcrm.libs.main.permission').mapPermissions('" + key + "');\n  var permissions = {}; // java.util.Map -> objeto JS (JSON.stringify não serializa Map Java)\n  ['view', 'insert', 'update', 'delete', 'execute'].forEach(function (type) { permissions[type] = map.get(type) === true; });\n  require('plusoftcrm.libs.main.formfieldv1').setProperty(form.getFormField('" + hidden + "'), 'value', JSON.stringify(permissions));\n}\n```");
  log('JS da strategy:');
  log("```javascript\nvar permissions = JSON.parse(localScope.find('#" + hidden + "').val() || '{}');\nlocalScope.find('#btn-x').toggle(!!permissions." + op + ");\n```");
  log('Alternativa sem servidor (mesma regra do form; chave inexistente → tudo true):');
  log("```javascript\n$.getJSON('/api/iam/my-profile/permissions/" + key + "').done(function (p) { if (p." + op + ") { /* mostrar */ } });\n```");
  log('O frontend só mostra/esconde; a regra deve ser verificada também no backend.');
}

async function main() {
  const [command, target] = args._;
  const commands = { list: cmdList, show: cmdShow, groups: cmdGroups, check: cmdCheck, create: cmdCreate, edit: cmdEdit, 'link-forms': cmdLinkForms, grant: cmdGrant, snippet: cmdSnippet };
  if (!commands[command]) {
    log('Uso: node permission.js <list|show|groups|check|create|edit|link-forms|grant|snippet> ... (veja o cabeçalho do script)');
    process.exitCode = command ? 1 : 0;
    return;
  }
  if (['show', 'check', 'create', 'edit', 'link-forms', 'grant', 'snippet'].includes(command) && !target) throw new Error('Informe a chave da permissão.');
  return commands[command](target);
}

main().catch(error => {
  console.error('ERRO: ' + error.message);
  process.exitCode = 1;
});

#!/usr/bin/env node
'use strict';

/*
 * inPaaS Form Design CLI — skill inpaas-form-design.
 *
 *   node form.js tree <FORM_KEY|arquivo.xml>
 *   node form.js validate <FORM_KEY|arquivo.xml> [--file <candidato.xml>] [--offline]
 *   node form.js diff <FORM_KEY|arquivo.xml> [--file <candidato.xml>] [--against <arquivo.xml>]
 *   node form.js generate fields  --entity <ENTITY> --columns <C1,C2|all> [opções]
 *   node form.js generate section --entity <ENTITY> --columns <...> --widget-id <id> --title <label.key> [opções]
 *
 * Opções de generate: --labels entity|wizard (padrão entity), --prefix <texto>
 * (prefixo dos nomes, padrão input-{entity}-{coluna}), --datetime date|datetime,
 * --no-pk (omitir a PK em `fields`), --textarea C1,C2 (força TEXTAREA em textos
 * com tamanho), --master <ENTITY> (section: omite a FK do mestre),
 * --hook (section: imprime o beforeRender do detalhe 1:1).
 *
 * Globais: --root <projeto> (padrão: diretório atual), --server <url>
 * (INPAAS_SERVER_URL, inpaas.serverUrl de .vscode/settings.json ou http://127.0.0.1:8080).
 */

const fs = require('fs');
const path = require('path');
const catalog = require('./catalog');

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

async function request(route) {
  let response;
  try {
    response = await fetch(new URL(route, serverUrl), { headers: { Accept: 'application/json' }, signal: AbortSignal.timeout(120000) });
  } catch (error) {
    throw new Error('Servidor local indisponível em ' + serverUrl + '. Inicie o start-local do projeto ou use --offline.');
  }
  const text = await response.text();
  let data = null;
  try { data = text ? JSON.parse(text) : null; } catch (ignore) { data = text; }
  if (!response.ok) {
    const error = new Error(String(data && (data.detail || data.message || data.error) || 'HTTP ' + response.status));
    error.status = response.status;
    error.data = data;
    throw error;
  }
  return data;
}

// ---------------------------------------------------------------- XML

function decode(text) {
  return text.replace(/&(#x[0-9a-f]+|#\d+|lt|gt|amp|quot|apos);/gi, (match, entity) => {
    const lower = entity.toLowerCase();
    if (lower === 'lt') return '<';
    if (lower === 'gt') return '>';
    if (lower === 'amp') return '&';
    if (lower === 'quot') return '"';
    if (lower === 'apos') return '\'';
    if (lower.startsWith('#x')) return String.fromCodePoint(parseInt(lower.slice(2), 16));
    return String.fromCodePoint(parseInt(lower.slice(1), 10));
  });
}

function escapeXml(text) {
  return String(text).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

// Parser mínimo e estrito o suficiente para o XML de design.
function parseXml(source) {
  let index = 0;
  let line = 1;
  const rootNode = { name: '#document', children: [], attrs: {}, line: 1 };
  const stack = [rootNode];

  function fail(message) { throw new Error('XML inválido (linha ' + line + '): ' + message); }
  function advance(to) {
    for (let i = index; i < to; i++) if (source.charCodeAt(i) === 10) line++;
    index = to;
  }

  while (index < source.length) {
    const lt = source.indexOf('<', index);
    if (lt === -1) { addText(source.slice(index)); advance(source.length); break; }
    if (lt > index) { addText(source.slice(index, lt)); advance(lt); }

    if (source.startsWith('<!--', index)) {
      const end = source.indexOf('-->', index);
      if (end === -1) fail('comentário não fechado');
      advance(end + 3);
    } else if (source.startsWith('<![CDATA[', index)) {
      const end = source.indexOf(']]>', index);
      if (end === -1) fail('CDATA não fechado');
      current().text += source.slice(index + 9, end);
      advance(end + 3);
    } else if (source.startsWith('<?', index)) {
      const end = source.indexOf('?>', index);
      if (end === -1) fail('instrução não fechada');
      advance(end + 2);
    } else if (source.startsWith('<!', index)) {
      fail('DTD/entidades não são aceitos no XML de design');
    } else if (source.startsWith('</', index)) {
      const end = source.indexOf('>', index);
      const name = source.slice(index + 2, end).trim();
      const node = stack.pop();
      if (!node || node.name !== name) fail('fechamento </' + name + '> não corresponde a <' + (node && node.name) + '>');
      advance(end + 1);
    } else {
      const startLine = line;
      const match = /^<([A-Za-z_][\w.:-]*)/.exec(source.slice(index, index + 200));
      if (!match) fail('tag inválida');
      let cursor = index + match[0].length;
      const attrs = {};
      const attrPattern = /\s*([A-Za-z_][\w.:-]*)\s*=\s*("([^"]*)"|'([^']*)')/y;
      for (;;) {
        attrPattern.lastIndex = cursor;
        const attr = attrPattern.exec(source);
        if (!attr) break;
        if (Object.prototype.hasOwnProperty.call(attrs, attr[1])) fail('atributo duplicado ' + attr[1]);
        attrs[attr[1]] = decode(attr[3] !== undefined ? attr[3] : attr[4]);
        cursor = attrPattern.lastIndex;
      }
      const rest = /^\s*(\/?)>/.exec(source.slice(cursor, cursor + 50));
      if (!rest) fail('tag <' + match[1] + '> malformada');
      const node = { name: match[1], attrs, children: [], text: '', line: startLine };
      current().children.push(node);
      advance(cursor + rest[0].length);
      if (!rest[1]) stack.push(node);
    }
  }
  if (stack.length !== 1) fail('tag <' + current().name + '> não fechada');
  return rootNode;

  function current() { return stack[stack.length - 1]; }
  function addText(text) {
    const node = current();
    node.text = (node.text || '') + decode(text);
    if (node === rootNode && text.trim()) fail('texto fora do elemento raiz');
  }
}

const child = (node, name) => node.children.find(item => item.name === name);
const childrenNamed = (node, name) => node.children.filter(item => item.name === name);

// ---------------------------------------------------------------- modelo

function toField(node, parent) {
  const field = {
    name: node.attrs.name,
    type: node.attrs.type,
    attrs: node.attrs,
    line: node.line,
    parent: parent ? parent.name : null,
    props: [],
    children: [],
    depends: [],
    options: [],
    query: null,
    unknownChildren: node.children.filter(item => item.name !== 'field' && !catalog.FIELD_CHILDREN.includes(item.name)).map(item => item.name)
  };
  const properties = child(node, 'properties');
  if (properties) properties.children.forEach(item => field.props.push({ name: item.attrs.name, value: (item.text || '').trim(), line: item.line, tag: item.name }));
  const dependency = child(node, 'dependency');
  if (dependency) dependency.children.forEach(item => field.depends.push(item.attrs['field-name']));
  const hardcode = child(node, 'hardcode');
  if (hardcode) hardcode.children.forEach(item => field.options.push({ value: item.attrs.value, label: item.attrs.label }));
  const query = child(node, 'query');
  if (query) field.query = (query.text || '').trim() || JSON.stringify(query.attrs);
  const childrenNode = child(node, 'children');
  if (childrenNode) childrenNamed(childrenNode, 'field').forEach(item => field.children.push(toField(item, field)));
  // Campos diretamente sob <field> (sem <children>) também são aceitos por alguns exports.
  childrenNamed(node, 'field').forEach(item => field.children.push(toField(item, field)));
  return field;
}

function loadDesign(xmlText) {
  const doc = parseXml(xmlText);
  const design = doc.children[0];
  if (!design) throw new Error('XML vazio.');
  const result = { root: design.name, rootChildren: design.children.map(item => item.name), fields: [], filters: null, hasFields: false };
  const fields = child(design, 'fields');
  if (fields) {
    result.hasFields = true;
    childrenNamed(fields, 'field').forEach(item => result.fields.push(toField(item, null)));
  }
  const filters = child(design, 'filters');
  if (filters) {
    result.filters = childrenNamed(filters, 'filter').map(item => ({
      attrs: item.attrs,
      line: item.line,
      criterias: (child(item, 'criterias') ? childrenNamed(child(item, 'criterias'), 'criteria') : []).map(c => Object.assign({ line: c.line }, c.attrs)),
      orders: (child(item, 'ordination') ? childrenNamed(child(item, 'ordination'), 'order') : []).map(o => Object.assign({ line: o.line }, o.attrs))
    }));
  }
  return result;
}

function walk(fields, visit, depth = 0) {
  fields.forEach(field => { visit(field, depth); walk(field.children, visit, depth + 1); });
}

function prop(field, name) {
  const found = field.props.find(item => item.name === name);
  return found ? found.value : undefined;
}

// ---------------------------------------------------------------- alvo

function resolveTarget(target) {
  if (!target) throw new Error('Informe a chave do form ou o arquivo .xml.');
  if (/\.xml$/i.test(target)) {
    const file = path.resolve(root, target);
    return { file, key: path.basename(path.dirname(file)), folder: path.dirname(file) };
  }
  const folder = path.join(root, 'forms', target);
  const base = target.split('.').pop();
  return { file: path.join(folder, base + '.xml'), key: target, folder };
}

function readTarget(target) {
  const info = resolveTarget(target);
  // --file: XML candidato fora de forms/ (salvar em forms/ já publica). A chave e a
  // pasta do form continuam servindo para JS, HTML e comparação com o ambiente.
  const file = args.file ? path.resolve(root, String(args.file)) : info.file;
  if (!fs.existsSync(file)) throw new Error('XML não encontrado: ' + path.relative(root, file) + '. Baixe o form ou informe o arquivo.');
  info.xml = fs.readFileSync(file, 'utf8');
  return info;
}

// ---------------------------------------------------------------- tree

function describe(field) {
  const id = prop(field, 'id');
  const cls = prop(field, 'class');
  const parts = [field.type || '?', field.name || '(sem name)'];
  if (id && id !== field.name) parts.push('#' + id);
  if (cls) parts.push('.' + cls.trim().split(/\s+/).join('.'));
  if (field.attrs.entity || field.attrs['entity-field']) parts.push('→ ' + (field.attrs.entity || '?') + '.' + (field.attrs['entity-field'] || '?'));
  if (field.attrs.format) parts.push('fmt=' + field.attrs.format);
  if (field.attrs.visible === 'false') parts.push('(oculto)');
  const text = prop(field, 'text') || prop(field, 'title');
  if (text) parts.push('"' + text + '"');
  const flags = ['required', 'readonly', 'disabled'].filter(name => catalog.BOOLEAN_TRUE.some(value => value.toLowerCase() === String(prop(field, name) || '').toLowerCase()));
  if (flags.length) parts.push('[' + flags.join(',') + ']');
  if (prop(field, 'role')) parts.push('role=' + prop(field, 'role'));
  if (field.depends.length) parts.push('depends:' + field.depends.join(','));
  if (field.options.length) parts.push('options:' + field.options.length);
  return parts.join(' ');
}

function cmdTree(target) {
  const info = readTarget(target);
  const design = loadDesign(info.xml);
  console.log(info.key + (design.hasFields ? '' : ' (sem <fields>)'));
  walk(design.fields, (field, depth) => console.log('  '.repeat(depth + 1) + describe(field)));
  if (design.filters) {
    console.log('filters:');
    design.filters.forEach(filter => console.log('  ' + (filter.attrs.name || '?') + (filter.attrs.default === 'true' ? ' (default)' : '') +
      ' criterias:' + filter.criterias.length + ' orders:' + filter.orders.length));
  }
}

// ---------------------------------------------------------------- validate

function isBooleanValue(value) {
  return ['y', 's', 'true', 'n', 'false', ''].includes(String(value).toLowerCase());
}

function localIds(info, design) {
  const ids = new Set();
  walk(design.fields, field => { const id = prop(field, 'id'); if (id) ids.add(id); });
  // IDs declarados no fragmento HTML do mesmo form também são válidos.
  fs.readdirSync(info.folder).filter(name => /\.html$/i.test(name)).forEach(name => {
    const html = fs.readFileSync(path.join(info.folder, name), 'utf8');
    for (const match of html.matchAll(/\bid\s*=\s*["']([^"'{}]+)["']/g)) ids.add(match[1]);
  });
  return ids;
}

function jsIdReferences(info) {
  const refs = new Map();
  fs.readdirSync(info.folder).filter(name => /\.js$/i.test(name)).forEach(name => {
    const lines = fs.readFileSync(path.join(info.folder, name), 'utf8').split(/\r?\n/);
    lines.forEach((text, index) => {
      // Somente seletores dentro de strings: '#id', "#id .x", `#id`.
      for (const literal of text.matchAll(/(["'`])((?:\\.|(?!\1).)*)\1/g)) {
        for (const match of literal[2].matchAll(/(?:^|[\s,>+~(])#([A-Za-z][\w-]*)/g)) {
          if (!refs.has(match[1])) refs.set(match[1], name + ':' + (index + 1));
        }
      }
    });
  });
  return refs;
}

async function validate(info, design, offline) {
  const errors = [];
  const warnings = [];
  const at = field => ' (linha ' + field.line + ', `' + (field.name || field.type || '?') + '`)';

  if (design.root !== 'design') errors.push('A raiz deve ser <design>, encontrada <' + design.root + '>.');
  design.rootChildren.filter(name => name !== 'fields' && name !== 'filters').forEach(name => errors.push('Elemento não permitido na raiz: <' + name + '>. Use só <fields> e <filters>.'));
  if (!design.hasFields) warnings.push('Sem <fields>: os campos atuais serão preservados na publicação.');

  const names = new Map();
  const ids = new Map();
  const typeByDescription = {};
  Object.keys(catalog.TYPES).forEach(type => { typeByDescription[catalog.TYPES[type][1]] = type; });

  walk(design.fields, field => {
    if (!field.name) errors.push('Field sem `name`' + at(field) + '.');
    else if (names.has(field.name)) errors.push('`name` duplicado: `' + field.name + '` (linhas ' + names.get(field.name) + ' e ' + field.line + ').');
    else names.set(field.name, field.line);

    if (!field.type) errors.push('Field sem `type`' + at(field) + '.');
    else if (!catalog.TYPES[field.type]) {
      const suggestion = typeByDescription[field.type];
      errors.push('`type` inválido `' + field.type + '`' + at(field) + (suggestion ? '; use a constante `' + suggestion + '`.' : '.'));
    }
    Object.keys(field.attrs).forEach(attr => { if (!catalog.FIELD_ATTRIBUTES.includes(attr)) errors.push('Atributo desconhecido `' + attr + '`' + at(field) + '.'); });
    ['visible', 'fixed'].forEach(attr => {
      if (field.attrs[attr] !== undefined && !['true', 'false'].includes(field.attrs[attr])) errors.push('`' + attr + '` deve ser true/false' + at(field) + '.');
    });
    if (field.unknownChildren.length) errors.push('Filho desconhecido <' + field.unknownChildren.join('>, <') + '>' + at(field) + '.');
    const entityOnlyTypes = ['DATATABLE', 'FORMFILTER', 'CHART_PIE', 'CHART_COLUMN', 'CHART_GAUGE', 'CHART_FUNNEL'];
    if (field.attrs['entity-field'] && !field.attrs.entity) errors.push('`entity-field` sem `entity`' + at(field) + '.');
    if (field.attrs.entity && !field.attrs['entity-field'] && !entityOnlyTypes.includes(field.type)) warnings.push('`entity` sem `entity-field`' + at(field) + '.');
    if (field.attrs.format && !catalog.FIELD_FORMATS.includes(field.attrs.format)) warnings.push('`format` `' + field.attrs.format + '` não é um formato core' + at(field) + '; confirme que existe no ambiente.');
    const bindable = ['INPUT', 'CHART'];
    if (field.attrs.entity && catalog.TYPES[field.type] && !bindable.includes(catalog.TYPES[field.type][2]) &&
        !['LABEL', 'DATATABLE', 'DATATABLE_COLUMN', 'FORMFILTER', 'SPAN', 'P'].includes(field.type)) {
      warnings.push('Binding em tipo sem valor `' + field.type + '`' + at(field) + '.');
    }

    const seenProps = new Set();
    field.props.forEach(property => {
      if (property.tag !== 'property') { errors.push('Elemento <' + property.tag + '> dentro de <properties>' + at(field) + '.'); return; }
      if (!property.name) { errors.push('<property> sem `name`' + at(field) + '.'); return; }
      if (seenProps.has(property.name)) errors.push('Propriedade `' + property.name + '` repetida' + at(field) + '.');
      seenProps.add(property.name);
      const known = catalog.PROPERTIES[property.name];
      if (!known) {
        if (!/^(data-|aria-|on)/.test(property.name)) warnings.push('Propriedade fora do catálogo `' + property.name + '`' + at(field) + ' (vira atributo HTML literal).');
        return;
      }
      if (field.type && catalog.TYPES[field.type] && !known[3].includes(field.type)) warnings.push('Propriedade `' + property.name + '` não é prevista para `' + field.type + '`' + at(field) + '.');
      if (known[2] && !isBooleanValue(property.value)) warnings.push('Propriedade booleana `' + property.name + '` com valor `' + property.value + '`' + at(field) + '; use Y ou N.');
    });

    const id = prop(field, 'id');
    if (id) {
      if (ids.has(id)) errors.push('`id` HTML duplicado `' + id + '` (linhas ' + ids.get(id) + ' e ' + field.line + ').');
      else ids.set(id, field.line);
    }
    if (field.type === 'LABEL' && !prop(field, 'text') && !prop(field, 'data-ng-bind') && !field.children.length) warnings.push('LABEL sem `text`' + at(field) + '.');
  });

  walk(design.fields, field => {
    field.depends.forEach(name => { if (!names.has(name)) errors.push('`depends-on` aponta para field inexistente `' + name + '`' + at(field) + '.'); });
    const target = prop(field, 'for');
    if (target && !ids.has(target)) warnings.push('LABEL `for="' + target + '"` sem input com esse `id`' + at(field) + '.');
    field.options.forEach(option => { if (option.value === undefined) errors.push('<option> sem `value`' + at(field) + '.'); });
  });

  // Modal: moldura completa.
  walk(design.fields, field => {
    const cls = ' ' + (prop(field, 'class') || '') + ' ';
    if (!/ modal-dialog /.test(cls)) return;
    const content = field.children.find(item => / modal-content /.test(' ' + (prop(item, 'class') || '') + ' '));
    if (!content) { errors.push('`.modal-dialog` sem filho `.modal-content`' + at(field) + '.'); return; }
    ['modal-header', 'modal-body', 'modal-footer'].forEach(part => {
      if (!content.children.some(item => new RegExp(' ' + part + ' ').test(' ' + (prop(item, 'class') || '') + ' '))) {
        errors.push('`.modal-content` sem `.' + part + '`' + at(content) + '.');
      }
    });
  });

  // Padrão visual: todo WIDGET usa `widget-box widget-well`.
  walk(design.fields, field => {
    if (field.type !== 'WIDGET') return;
    const cls = ' ' + (prop(field, 'class') || '') + ' ';
    if (!/ widget-box /.test(cls) || !/ widget-well /.test(cls)) warnings.push('WIDGET sem as classes padrão `widget-box widget-well`' + at(field) + '.');
  });
  const isModalKey = /(^|\.)modal(\.|$)/.test(info.key);
  if (isModalKey && names.size) {
    let hasDialog = false;
    walk(design.fields, field => { if (/ modal-dialog /.test(' ' + (prop(field, 'class') || '') + ' ')) hasDialog = true; });
    if (!hasDialog) warnings.push('A chave indica modal, mas não há `DIV.modal-dialog > .modal-content > header/body/footer`.');
  }

  // Strategy: seções navegáveis.
  if (/\.strategy\./.test(info.key)) {
    design.fields.forEach(field => {
      if (['HIDDEN', 'SCRIPT'].includes(field.type)) return;
      if (field.type !== 'DIV' || !/ row /.test(' ' + (prop(field, 'class') || '') + ' ') || !prop(field, 'id')) {
        warnings.push('Strategy: o field raiz `' + field.name + '` deveria ser `DIV.row` com `id` estável (seção navegável).');
      }
    });
    walk(design.fields, field => {
      if (field.type === 'WIDGET' && (!prop(field, 'id') || !prop(field, 'title'))) warnings.push('Strategy: WIDGET sem `id` ou `title` não aparece na navegação' + at(field) + '.');
    });
  }


  // Filtros.
  (design.filters || []).forEach(filter => {
    const where = ' (linha ' + filter.line + ')';
    if (!filter.attrs.name) errors.push('Filtro sem `name`' + where + '.');
    if (filter.attrs.default !== undefined && !['true', 'false'].includes(filter.attrs.default)) errors.push('Filtro com `default` inválido' + where + '.');
    filter.criterias.forEach(criteria => {
      if (!criteria.entity || !criteria['entity-field']) errors.push('Critério sem `entity`/`entity-field` (linha ' + criteria.line + ').');
      if (criteria.logic && !catalog.FILTER_LOGIC.includes(criteria.logic)) errors.push('`logic` inválido `' + criteria.logic + '` (linha ' + criteria.line + '): ' + catalog.FILTER_LOGIC.join('|') + '.');
      if (criteria.condition && !catalog.FILTER_CONDITIONS.includes(criteria.condition)) errors.push('`condition` inválida `' + criteria.condition + '` (linha ' + criteria.line + '): ' + catalog.FILTER_CONDITIONS.join('|') + '.');
    });
    filter.orders.forEach(order => {
      if (!order.entity || !order['entity-field']) errors.push('Ordenação sem `entity`/`entity-field` (linha ' + order.line + ').');
      if (order.orderBy && !catalog.ORDER_BY.includes(order.orderBy)) errors.push('`orderBy` inválido `' + order.orderBy + '` (linha ' + order.line + ').');
    });
  });

  if (!offline) await validateRemote(info, design, errors, warnings);
  return { errors, warnings };
}

async function validateRemote(info, design, errors, warnings) {
  // IDs que existiam no design do ambiente, sumiram no local e ainda são usados pelo JS do form.
  if (fs.existsSync(info.folder)) {
    let remoteXml = null;
    try { remoteXml = (await request('/api/vs-code/forms/' + encodeURIComponent(info.key)) || {}).xml; } catch (ignore) { /* form inexistente */ }
    if (remoteXml) {
      const remoteIds = new Set();
      walk(loadDesign(remoteXml).fields, field => { const id = prop(field, 'id'); if (id) remoteIds.add(id); });
      const available = localIds(info, design);
      jsIdReferences(info).forEach((where, id) => {
        if (remoteIds.has(id) && !available.has(id)) errors.push('O `id` `' + id + '` foi removido do design, mas o JavaScript o usa (' + where + ').');
      });
    }
  }

  const bindings = [];
  walk(design.fields, field => { if (field.attrs.entity) bindings.push({ entity: field.attrs.entity, column: field.attrs['entity-field'], where: 'field `' + field.name + '`' }); });
  (design.filters || []).forEach(filter => filter.criterias.concat(filter.orders).forEach(item => {
    if (item.entity) bindings.push({ entity: item.entity, column: item['entity-field'], where: 'filtro `' + filter.attrs.name + '`' });
  }));

  const entities = new Map();
  for (const name of new Set(bindings.map(item => item.entity.toUpperCase()))) {
    try {
      const model = await request('/api/vs-code/entities/' + encodeURIComponent(name));
      entities.set(name, new Set((model.attributes || []).map(attribute => String(attribute.name).toUpperCase())));
    } catch (error) {
      if (error.status === 404 || /notfound|não está disponível/i.test(error.message)) entities.set(name, null);
      else throw error;
    }
  }
  bindings.forEach(binding => {
    const columns = entities.get(binding.entity.toUpperCase());
    if (columns === null) errors.push('Entity `' + binding.entity + '` não existe no ambiente (' + binding.where + ').');
    else if (binding.column && !columns.has(binding.column.toUpperCase())) errors.push('Coluna `' + binding.entity + '.' + binding.column + '` não existe (' + binding.where + ').');
  });

  const labelKeys = new Map();
  walk(design.fields, field => field.props.forEach(property => {
    const known = catalog.PROPERTIES[property.name];
    if (known && known[0] && /^[a-z0-9_-]+(\.[a-z0-9_-]+)+$/i.test(property.value) && !labelKeys.has(property.value.toLowerCase())) {
      labelKeys.set(property.value.toLowerCase(), 'field `' + field.name + '`');
    }
  }));
  (design.filters || []).forEach(filter => {
    if (filter.attrs.label && !labelKeys.has(filter.attrs.label.toLowerCase())) labelKeys.set(filter.attrs.label.toLowerCase(), 'filtro `' + filter.attrs.name + '`');
  });
  const keys = Array.from(labelKeys.keys());
  for (let i = 0; i < keys.length; i += 8) {
    const batch = keys.slice(i, i + 8);
    const results = await Promise.all(batch.map(key => request('/api/studio/modules/0/labels/' + encodeURIComponent(key)).catch(() => null)));
    results.forEach((label, index) => {
      if (label && label.id == null) warnings.push('Label `' + batch[index] + '` não existe em CORE_LABEL (' + labelKeys.get(batch[index]) + ').');
    });
  }
}

async function cmdValidate(target) {
  const info = readTarget(target);
  const design = loadDesign(info.xml);
  const result = await validate(info, design, Boolean(args.offline));
  let count = 0;
  walk(design.fields, () => count++);
  console.log('# Validação de ' + info.key);
  console.log('');
  console.log('- ' + count + ' fields, ' + (design.filters ? design.filters.length : 0) + ' filtros' + (args.offline ? ' (offline: sem checar entities e labels)' : ''));
  if (result.errors.length) { console.log('\n## Erros (não publicar)'); result.errors.forEach(item => console.log('- ' + item)); }
  if (result.warnings.length) { console.log('\n## Avisos'); result.warnings.forEach(item => console.log('- ' + item)); }
  if (!result.errors.length && !result.warnings.length) console.log('\nNenhum problema encontrado.');
  if (result.errors.length) process.exitCode = 1;
}

// ---------------------------------------------------------------- diff

function flatten(design) {
  const map = new Map();
  walk(design.fields, field => {
    const siblings = field.parent ? null : design.fields;
    map.set(field.name, {
      field,
      signature: JSON.stringify({
        type: field.type,
        attrs: Object.keys(field.attrs).filter(name => name !== 'name').sort().map(name => [name, field.attrs[name]]),
        props: field.props.map(item => [item.name, item.value]).sort((a, b) => String(a[0]).localeCompare(String(b[0]))),
        depends: field.depends.slice().sort(),
        options: field.options,
        query: field.query
      }),
      parent: field.parent,
      order: (siblings || []).indexOf(field)
    });
  });
  // Ordem entre irmãos.
  walk(design.fields, field => field.children.forEach((item, position) => { map.get(item.name).order = position; }));
  design.fields.forEach((item, position) => { map.get(item.name).order = position; });
  return map;
}

function changes(before, after) {
  const result = [];
  if (before.type !== after.type) result.push('type ' + before.type + ' → ' + after.type);
  const keys = new Set(Object.keys(before.attrs).concat(Object.keys(after.attrs)));
  keys.forEach(key => { if (key !== 'name' && before.attrs[key] !== after.attrs[key]) result.push(key + ': ' + (before.attrs[key] ?? '—') + ' → ' + (after.attrs[key] ?? '—')); });
  const propsBefore = new Map(before.props.map(item => [item.name, item.value]));
  const propsAfter = new Map(after.props.map(item => [item.name, item.value]));
  new Set([...propsBefore.keys(), ...propsAfter.keys()]).forEach(key => {
    if (propsBefore.get(key) !== propsAfter.get(key)) result.push('@' + key + ': ' + (propsBefore.get(key) ?? '—') + ' → ' + (propsAfter.get(key) ?? '—'));
  });
  if (JSON.stringify(before.depends.slice().sort()) !== JSON.stringify(after.depends.slice().sort())) result.push('depends: ' + before.depends.join(',') + ' → ' + after.depends.join(','));
  if (JSON.stringify(before.options) !== JSON.stringify(after.options)) result.push('hardcode: ' + before.options.length + ' → ' + after.options.length + ' opções');
  if (before.query !== after.query) result.push('query alterada');
  return result;
}

async function cmdDiff(target) {
  const info = readTarget(target);
  let baseXml;
  let baseLabel;
  if (args.against) {
    baseXml = fs.readFileSync(path.resolve(root, args.against), 'utf8');
    baseLabel = args.against;
  } else {
    const remote = await request('/api/vs-code/forms/' + encodeURIComponent(info.key));
    baseXml = remote && remote.xml;
    baseLabel = 'ambiente';
    if (!baseXml) { console.log('O form não possui design no ambiente; tudo será criado.'); baseXml = '<design><fields/></design>'; }
  }
  const before = loadDesign(baseXml);
  const after = loadDesign(info.xml);
  const a = flatten(before);
  const b = flatten(after);
  const lines = [];
  b.forEach((item, name) => {
    const old = a.get(name);
    if (!old) { lines.push('+ ' + describe(item.field) + (item.parent ? '  (em ' + item.parent + ')' : '  (raiz)')); return; }
    const diff = changes(old.field, item.field);
    if (old.parent !== item.parent) diff.unshift('movido: ' + (old.parent || 'raiz') + ' → ' + (item.parent || 'raiz'));
    else if (old.order !== item.order) diff.unshift('posição ' + old.order + ' → ' + item.order);
    if (diff.length) lines.push('~ ' + name + ': ' + diff.join('; '));
  });
  a.forEach((item, name) => { if (!b.has(name)) lines.push('- ' + describe(item.field)); });
  const stripLines = (key, value) => (key === 'line' ? undefined : value);
  const filtersBefore = JSON.stringify(before.filters, stripLines);
  const filtersAfter = JSON.stringify(after.filters, stripLines);
  if (after.filters && filtersBefore !== filtersAfter) lines.push('~ <filters> substituídos (' + (before.filters ? before.filters.length : 0) + ' → ' + after.filters.length + ')');
  if (before.hasFields && !after.hasFields) lines.push('! <fields> ausente no local: os campos do ambiente serão preservados');
  console.log('# Diff de ' + info.key + ' (local × ' + baseLabel + ')\n');
  console.log(lines.length ? lines.join('\n') : 'Sem diferenças.');
}

// ---------------------------------------------------------------- generate

function xmlField(field, depth) {
  const pad = '  '.repeat(depth);
  const attrs = ['name="' + escapeXml(field.name) + '"', 'type="' + field.type + '"', 'fixed="false"', 'visible="' + (field.visible === false ? 'false' : 'true') + '"'];
  if (field.entity) attrs.push('entity="' + escapeXml(field.entity) + '"', 'entity-field="' + escapeXml(field.entityField) + '"');
  if (field.format) attrs.push('format="' + escapeXml(field.format) + '"');
  const lines = [pad + '<field ' + attrs.join(' ') + '>'];
  if (field.children && field.children.length) {
    lines.push(pad + '  <children>');
    field.children.forEach(item => lines.push(xmlField(item, depth + 2)));
    lines.push(pad + '  </children>');
  }
  lines.push(pad + '  <dependency/>');
  lines.push(pad + '  <hardcode/>');
  lines.push(pad + '  <properties>');
  Object.keys(field.props).forEach(name => lines.push(pad + '    <property name="' + escapeXml(name) + '">' + escapeXml(field.props[name]) + '</property>'));
  lines.push(pad + '  </properties>');
  lines.push(pad + '</field>');
  return lines.join('\n');
}

function physicalType(type) {
  const map = { STRING: 'VARCHAR', UNICODE: 'NVARCHAR', LONG: 'BIGINT', INTEGER: 'INT' };
  const upper = String(type || '').toUpperCase();
  return map[upper] || upper;
}

function referenceFor(model, attribute) {
  return (model.references || []).find(reference => {
    const fields = reference.fields || (reference.field ? [reference.field] : []);
    return fields.some(field => String(field).toUpperCase() === String(attribute.name).toUpperCase());
  });
}

// Mesmas regras de EditFormGenerator.generateEditField (plataforma 2.7.67).
function wizardInput(model, attribute, notes) {
  const entity = model.name.toLowerCase();
  const column = attribute.name.toLowerCase();
  const inputId = (args.prefix ? args.prefix + column : 'input-' + entity + '-' + column);
  const field = { name: inputId, entity: model.name, entityField: attribute.name, props: {} };
  const reference = referenceFor(model, attribute);
  const type = physicalType(attribute.type);
  const domains = attribute.domains || [];

  if (reference) {
    const target = reference.referenceEntity || reference.entity;
    if (String(target).toUpperCase() === 'CORE_FILE') Object.assign(field, { type: 'FILE' }, { props: { 'class': 'input-file', text: 'label.input.fileupload' } });
    else Object.assign(field, { type: 'COMBOBOX_FK' }, { props: { 'class': 'form-control input-sm' } });
  } else {
    const isCheckbox = domains.length > 0 && domains.length <= 2 && catalog.BOOLEAN_TRUE.some(value => value.toLowerCase() === String(domains[0].value).toLowerCase());
    const isCombo = domains.length > 0 && !isCheckbox;
    const isLabel = typeof attribute.defaultValue === 'string' && attribute.defaultValue.startsWith('$');
    const forced = String(args.textarea || '').toUpperCase().split(',').map(name => name.trim()).includes(String(attribute.name).toUpperCase());
    const isTextArea = (type === 'VARCHAR' || type === 'NVARCHAR') && (Number(attribute.size) === -1 || forced);
    if (isCheckbox) Object.assign(field, { type: 'CHECKBOX', props: { 'class': 'checkbox checkbox-default' } });
    else if (isLabel) Object.assign(field, { type: 'LABEL', props: {} });
    else if (isCombo) Object.assign(field, { type: 'COMBOBOX', props: { 'class': 'form-control input-sm' } });
    else if (isTextArea) {
      Object.assign(field, { type: 'TEXTAREA', props: { 'class': 'form-control input-sm', style: 'min-height: 130px; ' } });
      if (Number(attribute.size) > 0) field.props.maxlength = String(attribute.size);
    }
    else {
      field.type = 'TEXT';
      field.props = { 'class': 'form-control input-sm' };
      const size = Number(attribute.size);
      if (attribute.size != null && size >= 0 && size !== 2147483647 && !['DATE', 'DATETIME', 'BIGINT', 'INT', 'NUMERIC'].includes(type)) field.props.maxlength = String(size);
      if (type === 'DATE') field.format = 'fieldformat.date';
      if (type === 'DATETIME') {
        if (args.datetime === 'date') field.format = 'fieldformat.date';
        else if (args.datetime === 'datetime') field.format = 'fieldformat.datetime';
        else notes.push('`' + attribute.name + '` é DATETIME: sem `format`. Decida data ou data/hora pelo uso e gere com --datetime date|datetime.');
      }
    }
  }
  field.props = Object.assign({ id: inputId }, field.props);
  if (attribute.primaryKey) field.props.readonly = 'Y';
  else if (attribute.required) field.props.required = 'Y';
  return { field, inputId, reference };
}

function labelKey(model, attribute, reference) {
  const entity = model.name.toLowerCase();
  if (args.labels === 'wizard') {
    if (attribute.primaryKey) return 'label.id';
    if (attribute.name.toLowerCase() === 'do_inactive') return 'label.inactive';
    if (reference) return 'label.' + String(reference.referenceEntity || reference.entity).toLowerCase();
  }
  return 'label.' + entity + '.' + attribute.name.toLowerCase();
}

function wizardRow(model, attribute, notes) {
  const { field, inputId, reference } = wizardInput(model, attribute, notes);
  const base = inputId.replace(/^input-/, '');
  return {
    name: 'row-' + base, type: 'DIV', props: { 'class': 'row' },
    children: [
      { name: 'col-label-' + base, type: 'DIV', props: { 'class': 'col-xs-12 col-sm-6 col-md-3' },
        children: [{ name: 'lbl-' + base, type: 'LABEL', props: { text: labelKey(model, attribute, reference), 'for': inputId } }] },
      { name: 'col-input-' + base, type: 'DIV', props: { 'class': attribute.primaryKey ? 'col-xs-12 col-sm-3 col-md-2 col-lg-2' : 'col-xs-12 col-sm-6 col-md-5' },
        children: [field] }
    ]
  };
}

async function loadEntity(name) {
  const local = path.join(root, 'entities', String(name).toLowerCase() + '.entity.json');
  if (fs.existsSync(local)) return JSON.parse(fs.readFileSync(local, 'utf8'));
  return request('/api/vs-code/entities/' + encodeURIComponent(name));
}

function selectColumns(model, list) {
  if (!list) throw new Error('Informe --columns C1,C2 ou --columns all.');
  if (list === 'all' || list === true) return model.attributes.slice();
  return String(list).split(',').map(name => name.trim()).filter(Boolean).map(name => {
    const attribute = model.attributes.find(item => String(item.name).toUpperCase() === name.toUpperCase());
    if (!attribute) throw new Error('Coluna `' + name + '` não existe em ' + model.name + '.');
    return attribute;
  });
}

async function cmdGenerate(kind) {
  if (!args.entity) throw new Error('Informe --entity <ENTITY>.');
  const model = await loadEntity(args.entity);
  const notes = [];
  const columns = selectColumns(model, args.columns);
  const entity = model.name.toLowerCase();

  if (kind === 'fields') {
    const rows = columns.filter(attribute => !(args['no-pk'] && attribute.primaryKey)).map(attribute => wizardRow(model, attribute, notes));
    console.log(rows.map(row => xmlField(row, 0)).join('\n'));
  } else if (kind === 'section') {
    if (!args['widget-id'] || !args.title) throw new Error('Informe --widget-id <id> e --title <label.key> para a seção.');
    const pk = model.attributes.find(attribute => attribute.primaryKey);
    const content = [];
    if (pk) {
      content.push({ name: 'hdn-' + entity + '-id', type: 'HIDDEN', visible: false, entity: model.name, entityField: pk.name, props: { id: 'hdn-' + entity + '-id' } });
    }
    const masterFks = [];
    columns.filter(attribute => !attribute.primaryKey).forEach(attribute => {
      const reference = referenceFor(model, attribute);
      if (reference && args.master && String(reference.referenceEntity || reference.entity).toUpperCase() === String(args.master).toUpperCase()) {
        masterFks.push(attribute.name);
        return; // a FK do mestre é injetada pelo delegate
      }
      content.push(wizardRow(model, attribute, notes));
    });
    const widget = { name: args['widget-id'], type: 'WIDGET', props: { id: args['widget-id'], 'class': 'widget-box widget-well', title: args.title }, children: content };
    const column = { name: 'col-' + args['widget-id'], type: 'DIV', props: { 'class': 'col-xs-12' }, children: [widget] };
    const row = { name: 'row-' + args['widget-id'], type: 'DIV', props: { id: 'row-' + args['widget-id'], 'class': 'row' }, children: [column] };
    console.log('<design>\n  <fields>\n' + xmlField(row, 2) + '\n  </fields>\n</design>');
    if (masterFks.length) notes.push('FK do mestre omitida (' + masterFks.join(', ') + '): o save mestre-detalhe a injeta.');
    if (args.hook) {
      const fk = masterFks[0] || 'ID_' + String(args.master || 'MASTER').replace(/^[A-Z]+_/, '');
      const used = [pk ? pk.name : null].concat(columns.filter(attribute => !attribute.primaryKey && !masterFks.includes(attribute.name)).map(attribute => attribute.name)).filter(Boolean);
      console.log('\n// beforeRender da business strategy ({formKey}.strategy.*) — carrega o detalhe 1:1');
      console.log([
        'function beforeRender(args) {',
        '  var data = args.data;',
        '  if (args.renderContext.getFormField() || !data) return;',
        '  var detail = require(\'inpaas.core.entity.dao\').getDao(\'' + model.name + '\')',
        '    .filter(\'' + fk.toLowerCase() + '\').equalsTo(data.get(\'' + fk.toLowerCase() + '\'))',
        '    .findFirst();',
        '  if (!detail) return;',
        used.map(name => '  data.put(\'' + name.toLowerCase() + '\', detail.' + name.toLowerCase() + ');').join('\n'),
        '}'
      ].join('\n'));
    }
  } else {
    throw new Error('Use `generate fields` ou `generate section`.');
  }
  if (notes.length) console.error('\nNotas:\n' + notes.map(note => '- ' + note).join('\n'));
}

// ---------------------------------------------------------------- strategy

// Consulta somente leitura pelo endpoint do editor SQL da extensão.
async function sqlRows(sql) {
  if (!/^\s*select\b/i.test(sql)) throw new Error('Somente SELECT.');
  let response;
  try {
    response = await fetch(new URL('/api/studio/dbexplorer/v2/run', serverUrl), {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
      body: JSON.stringify({ offset: 1, limit: 200, cmd: Buffer.from(sql, 'utf8').toString('base64'), txt: sql }),
      signal: AbortSignal.timeout(120000)
    });
  } catch (error) {
    throw new Error('Servidor local indisponível em ' + serverUrl + '.');
  }
  const data = await response.json();
  if (!response.ok || !Array.isArray(data.list)) throw new Error('Consulta falhou: ' + (data.message || data.error || response.status));
  return data.list.map(row => {
    const item = {};
    data.fields.forEach((field, index) => { item[field.toLowerCase()] = row[index]; });
    return item;
  });
}

function stripComments(code) {
  return String(code || '').replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[^:\\'"])\/\/.*$/gm, '$1');
}

const HOOKS = ['beforeRender', 'afterRender', 'beforeSet', 'afterSet'];

function exportedHooks(code) {
  const clean = stripComments(code);
  return HOOKS.filter(hook => new RegExp('[\'"]?' + hook + '[\'"]?\\s*[:=]|scope\\[[\'"]' + hook + '[\'"]\\]|exports\\.' + hook + '\\b').test(clean));
}

async function cmdStrategy(formKey) {
  if (!formKey || !/^[\w.-]+$/.test(formKey)) throw new Error('Informe a chave do form (letras, números, ponto, hífen e underscore).');
  const quoted = '\'' + formKey + '\'';
  const like = prefix => '\'' + (formKey + prefix).replace(/_/g, '[_]') + '%\'';
  const [form] = await sqlRows('SELECT F.DS_KEY AS FORM_KEY, F.DS_FORMULARIO AS FORM_NAME, F.ID_MODULE AS MODULE_ID, P.DS_KEY AS PATTERN_KEY, O.DS_OBJETOBD AS ENTITY_NAME ' +
    'FROM FORMULARIO F LEFT JOIN CORE_PATTERN P ON P.ID_PATTERN = F.ID_PATTERN LEFT JOIN OBJETOBD O ON O.ID_OBJETOBD = F.ID_OBJETOBD WHERE F.DS_KEY = ' + quoted);
  if (!form) throw new Error('Form não encontrado: ' + formKey);
  const mainEntity = String(form.entity_name || '').toUpperCase();
  const detailEntities = new Set();

  const lines = ['# Strategy de ' + formKey, '', '- Form: ' + form.form_name + ' (módulo ' + form.module_id + ', entity principal ' + (mainEntity || 'nenhuma') + ')'];
  const problems = [];
  let forwarded = [];
  let composes = false;

  if (!form.pattern_key) {
    lines.push('- Pattern: nenhum. Sem pattern não há `addForm` nem hooks; strategy não se aplica.');
  } else {
    const pattern = await request('/api/vs-code/sources/' + encodeURIComponent(form.pattern_key));
    const code = stripComments(pattern.content);
    const usesLib = /plusoftcrm\.libs\.pattern\.strategy/.test(code);
    composes = /\.addForm\(/.test(code);
    forwarded = [...new Set([...code.matchAll(/(?:executeStrategy|executeAction)\(\s*['"](\w+)['"]/g)].map(match => match[1]))];
    lines.push('- Pattern: `' + form.pattern_key + '`');
    lines.push('- Usa `plusoftcrm.libs.pattern.strategy`: ' + (usesLib ? 'sim' : '**não**'));
    lines.push('- `addForm` (compõe fields de `.strategy*` e `.component*`): ' + (composes ? 'sim' : '**não** — forms strategy só contribuem JS/CSS'));
    lines.push('- Hooks encaminhados: ' + (forwarded.length ? forwarded.join(', ') : 'nenhum'));
    if (!usesLib) problems.push('O pattern não usa a lib de strategy: nenhum ponto de extensão disponível; não contornar editando o produto.');
  }

  const childForms = await sqlRows('SELECT DS_KEY AS FORM_KEY, DS_FORMULARIO AS FORM_NAME, ID_MODULE AS MODULE_ID FROM FORMULARIO ' +
    'WHERE DS_KEY LIKE ' + like('.strategy') + ' OR DS_KEY LIKE ' + like('.component') + ' ORDER BY DS_KEY');
  let baseDesign = null;
  const baseNames = new Set();
  if (childForms.some(item => item.form_key.startsWith(formKey + '.component'))) {
    const base = await request('/api/vs-code/forms/' + encodeURIComponent(formKey));
    if (base && base.xml) { baseDesign = loadDesign(base.xml); walk(baseDesign.fields, field => baseNames.add(field.name)); }
  }

  lines.push('', '## Forms de extensão (ordem de composição = ordem de chave)', '');
  if (!childForms.length) lines.push('Nenhum.');
  for (const child of childForms) {
    const kind = child.form_key.startsWith(formKey + '.strategy') ? 'strategy' : 'component';
    const data = await request('/api/vs-code/forms/' + encodeURIComponent(child.form_key));
    const parts = ['xml', 'html', 'js', 'css'].filter(type => data && data[type] && String(data[type]).trim());
    lines.push('- `' + child.form_key + '` — ' + kind + ', "' + child.form_name + '", módulo ' + child.module_id + ', fragmentos: ' + (parts.join(', ') || 'nenhum'));
    if (!data || !data.xml) continue;
    const design = loadDesign(data.xml);
    walk(design.fields, field => {
      const entity = String(field.attrs.entity || '').toUpperCase();
      if (entity && entity !== mainEntity) detailEntities.add(entity + ' (' + child.form_key + ')');
    });
    if (kind === 'strategy') {
      design.fields.forEach(field => lines.push('  - raiz `' + field.name + '` (' + field.type + ') → acrescentado ao fim do form'));
      if (design.fields.length && !composes) problems.push('`' + child.form_key + '` tem fields, mas o pattern não chama `addForm`: eles não serão renderizados.');
    } else {
      design.fields.forEach(field => {
        const role = prop(field, 'role') || '';
        const match = /^(before|after)\.(.+)$/.exec(role);
        let action;
        let target;
        if (match) { action = match[1] + ' de `' + match[2] + '`'; target = match[2]; }
        else if (role === 'children') { action = 'acrescenta filhos em `' + field.name + '`'; target = field.name; }
        else { action = 'substitui `' + field.name + '`'; target = field.name; }
        lines.push('  - raiz `' + field.name + '`: ' + action);
        if (baseDesign && !baseNames.has(target)) problems.push('Component `' + child.form_key + '`: alvo `' + target + '` não existe no form base — será ignorado.');
        if (baseDesign && !match && baseDesign.fields.some(item => item.name === target)) problems.push('Component `' + child.form_key + '`: `' + target + '` é campo raiz do form base; substituição/children de raiz falha (o pai é nulo).');
      });
      if (!composes) problems.push('`' + child.form_key + '` é component, mas o pattern não chama `addForm`.');
    }
  }

  const sources = await sqlRows('SELECT DS_KEY AS SOURCE_KEY, ID_MODULE AS MODULE_ID FROM CORE_PATTERN WHERE DS_KEY = ' +
    '\'' + formKey + '.strategy\' OR DS_KEY LIKE ' + like('.strategy.') + ' ORDER BY DS_KEY');
  lines.push('', '## Business strategies (execução: base `.strategy`, depois `.strategy.*` por chave)', '');
  if (!sources.length) lines.push('Nenhuma.');
  let loadsOnRender = false;
  let renderCode = '';
  for (const source of sources) {
    const data = await request('/api/vs-code/sources/' + encodeURIComponent(source.source_key));
    if (exportedHooks(data && data.content).includes('beforeRender')) renderCode += stripComments(data.content).toUpperCase();
    const hooks = exportedHooks(data && data.content);
    const libs = [...stripComments(data && data.content).matchAll(/addFormLib\(\s*['"]([^'"]+)['"]/g)].map(match => match[1]);
    lines.push('- `' + source.source_key + '` (módulo ' + source.module_id + '): ' + (hooks.join(', ') || 'nenhum hook exportado') +
      (libs.length ? '; registra libs ' + libs.join(', ') : ''));
    hooks.filter(hook => hook !== 'afterRender' && !forwarded.includes(hook)).forEach(hook => problems.push('`' + source.source_key + '` exporta `' + hook + '`, mas o pattern não encaminha esse hook.'));
    if (hooks.includes('afterRender')) problems.push('`' + source.source_key + '` exporta `afterRender`, que a lib nunca chama nas business strategies.');
    if (hooks.includes('beforeRender')) loadsOnRender = true;
  }
  detailEntities.forEach(item => {
    const entity = item.split(' ')[0];
    if (!(loadsOnRender && forwarded.includes('beforeRender')) || !renderCode.includes(entity)) {
      problems.push('Fields ligados a `' + item + '`, mas nenhum `beforeRender` de negócio encaminhado consulta `' + entity + '`: o binding não carrega o detalhe na abertura (ver detalhe 1:1).');
    }
  });

  if (problems.length) { lines.push('', '## Alertas'); problems.forEach(problem => lines.push('- ' + problem)); }
  console.log(lines.join('\n'));
}

// ---------------------------------------------------------------- main

async function main() {
  const [command, target] = args._;
  switch (command) {
    case 'tree': return cmdTree(target);
    case 'validate': return cmdValidate(target);
    case 'diff': return cmdDiff(target);
    case 'generate': return cmdGenerate(target);
    case 'strategy': return cmdStrategy(target);
    default:
      console.log('Uso: node form.js <tree|validate|diff|generate> ... (veja o cabeçalho do script)');
      process.exitCode = command ? 1 : 0;
  }
}

main().catch(error => {
  console.error('ERRO: ' + error.message);
  process.exitCode = 1;
});

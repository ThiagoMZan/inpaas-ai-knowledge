#!/usr/bin/env node
'use strict';

/*
 * inPaaS import layout CLI — skill inpaas-import-layouts.
 *
 *   node layout.js profile <arquivo.csv> [--delimiter x] [--qualifier D|S|none] [--header yes|no]
 *   node layout.js map <arquivo.csv> --entity <ENTITY> --name "<Nome do layout>"
 *        [--analysis <col1,col2>] [--out layout.json] [--delimiter x] [--qualifier D|S|none] [--header yes|no]
 *   node layout.js simulate <layout.json|"Nome do layout"> --csv <arquivo.csv> [--show 3]
 *   node layout.js get "<Nome do layout>" [--out layout.json]
 *   node layout.js publish <layout.json> [--dry-run]
 *   node layout.js strategy <layout.json> --key <source.key> [--mode transform|manual] [--create] [--dry-run]
 *
 * Reproduz as regras de plusoftcrm.utils.businessdelegate.dataimportutils (importData)
 * para encontrar erros antes de importar. Não cria importação, log ou fila.
 * Globais: --root <projeto>, --server <url>, --module <id>.
 */

const fs = require('fs');
const path = require('path');

const ACTIVE_MODULE = path.join(__dirname, '..', '..', 'shared', 'active-module.js');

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

// ---------------------------------------------------------------- leitura do arquivo (como o importador)

function readCsv(file) {
  const buffer = fs.readFileSync(path.resolve(file));
  const notes = [];
  let text;
  try {
    text = new TextDecoder('utf-8', { fatal: true }).decode(buffer);
  } catch (error) {
    text = new TextDecoder('latin1').decode(buffer);
    notes.push('Arquivo NÃO está em UTF-8 (parece ISO-8859-1/Windows-1252). O importador relê cada linha como ISO-8859-1→UTF-8 e espera UTF-8: acentos serão corrompidos. Converta para UTF-8 antes de importar.');
  }
  if (text.charCodeAt(0) === 0xFEFF) {
    text = text.slice(1);
    notes.push('Arquivo com BOM UTF-8: sem cabeçalho, o primeiro valor da primeira linha leva o caractere invisível \\uFEFF. Prefira UTF-8 sem BOM.');
  }
  const lines = text.split(/\r?\n/);
  if (lines.length && lines[lines.length - 1] === '') lines.pop();
  return { lines, notes };
}

// Mesmo algoritmo de getCollumns() do importador: alterna dentro/fora do qualificador a
// cada aspa, aplica trim e descarta a última coluna quando ela é vazia.
function getColumns(qualifierChar, delimiter, line) {
  const columns = [];
  let current = '';
  let inside = false;
  for (const char of line) {
    if (char === qualifierChar) inside = !inside;
    else if (char === delimiter && !inside) { columns.push(current.trim()); current = ''; }
    else current += char;
  }
  if (current) columns.push(current.trim());
  return columns;
}

function qualifierChar(code) {
  const value = String(code || '').toUpperCase();
  return value === 'D' ? '"' : value === 'S' ? '\'' : null;
}

function detectDelimiter(lines) {
  const sample = lines.slice(0, 50).filter(Boolean);
  let best = { delimiter: ';', score: -1 };
  [';', ',', '\t', '|'].forEach(delimiter => {
    const counts = sample.map(line => line.split(delimiter).length);
    const mode = counts.sort((a, b) => counts.filter(x => x === b).length - counts.filter(x => x === a).length)[0] || 1;
    const consistent = counts.filter(count => count === mode).length;
    const score = mode > 1 ? consistent * 1000 + mode : 0;
    if (score > best.score) best = { delimiter, score };
  });
  return best.delimiter;
}

function detectQualifier(lines, delimiter) {
  const sample = lines.slice(0, 200).join('\n');
  if (new RegExp('(^|' + escapeRegex(delimiter) + ')"').test(sample)) return 'D';
  if (new RegExp('(^|' + escapeRegex(delimiter) + ')\'').test(sample)) return 'S';
  return null;
}

function escapeRegex(text) { return String(text).replace(/[.*+?^${}()|[\]\\]/g, '\\$&'); }

const DATE_PATTERNS = [
  { regex: /^\d{2}\/\d{2}\/\d{4}$/, mask: 'dd/MM/yyyy', time: false },
  { regex: /^\d{4}-\d{2}-\d{2}$/, mask: 'yyyy-MM-dd', time: false },
  { regex: /^\d{2}-\d{2}-\d{4}$/, mask: 'dd-MM-yyyy', time: false },
  { regex: /^\d{2}\/\d{2}\/\d{4} \d{2}:\d{2}(:\d{2})?$/, mask: 'dd/MM/yyyy HH:mm[:ss]', time: true },
  { regex: /^\d{4}-\d{2}-\d{2}[ T]\d{2}:\d{2}(:\d{2}(\.\d+)?)?$/, mask: 'yyyy-MM-dd HH:mm[:ss[.SSS]]', time: true }
];

function classify(value) {
  if (/^-?\d+$/.test(value)) return value.length > 1 && value.startsWith('0') ? 'código numérico (zero à esquerda)' : 'inteiro';
  if (/^-?\d{1,3}(\.\d{3})+,\d+$/.test(value)) return 'decimal com milhar "." e vírgula';
  if (/^-?\d+,\d+$/.test(value)) return 'decimal com vírgula';
  if (/^-?\d+\.\d+$/.test(value)) return 'decimal com ponto';
  const date = DATE_PATTERNS.find(pattern => pattern.regex.test(value));
  if (date) return 'data ' + date.mask;
  return 'texto';
}

function resolveFormat(lines, opts) {
  const delimiter = opts.delimiter ? (opts.delimiter === '\\t' || opts.delimiter === 'tab' ? '\t' : String(opts.delimiter)) : detectDelimiter(lines);
  const qualifier = opts.qualifier ? (String(opts.qualifier).toLowerCase() === 'none' ? null : String(opts.qualifier).toUpperCase()) : detectQualifier(lines, delimiter);
  const first = getColumns(qualifierChar(qualifier), delimiter, lines[0] || '');
  const second = getColumns(qualifierChar(qualifier), delimiter, lines[1] || '');
  const looksHeader = first.length && first.every(value => classify(value) === 'texto') && second.some(value => classify(value) !== 'texto');
  const header = opts.header ? /^(y|yes|s|sim|true)$/i.test(String(opts.header)) : looksHeader;
  return { delimiter, qualifier, header };
}

// ---------------------------------------------------------------- profile

function profileData(file, opts) {
  const { lines, notes } = readCsv(file);
  const format = resolveFormat(lines, opts);
  const q = qualifierChar(format.qualifier);
  const headers = format.header ? getColumns(q, format.delimiter, lines[0] || '') : null;
  const rows = [];
  const issues = [];
  const counts = {};
  lines.forEach((line, index) => {
    if (format.header && index === 0) return;
    if (!line.trim()) { issues.push('Linha ' + (index + 1) + ' vazia: o importador processa e tenta gravar um registro vazio.'); return; }
    if (q && (line.split(q).length - 1) % 2 === 1) issues.push('Linha ' + (index + 1) + ': aspas sem par (quebra de linha dentro de campo qualificado não é suportada).');
    const columns = getColumns(q, format.delimiter, line);
    counts[columns.length] = (counts[columns.length] || 0) + 1;
    rows.push({ line: index + 1, columns });
  });
  const width = Math.max(headers ? headers.length : 0, ...rows.map(row => row.columns.length));
  const stats = [];
  for (let c = 0; c < width; c++) {
    const values = rows.map(row => row.columns[c]).filter(value => value !== undefined);
    const filled = values.filter(value => value !== '');
    const kinds = {};
    filled.forEach(value => { const kind = classify(value); kinds[kind] = (kinds[kind] || 0) + 1; });
    const kind = Object.keys(kinds).sort((a, b) => kinds[b] - kinds[a])[0] || 'vazio';
    stats.push({
      index: c,
      header: headers ? headers[c] : null,
      kind,
      mixed: Object.keys(kinds).length > 1 ? kinds : null,
      maxLength: filled.reduce((max, value) => Math.max(max, value.length), 0),
      empty: values.length ? Math.round(100 * (values.length - filled.length) / values.length) : 100,
      unique: filled.length > 0 && new Set(filled).size === filled.length,
      sample: filled.slice(0, 3)
    });
  }
  return { file, lines, notes, format, headers, rows, stats, counts, issues };
}

function cmdProfile(file) {
  const p = profileData(file, args);
  log('# Perfil de ' + file + '\n');
  log('- Linhas: ' + p.lines.length + (p.format.header ? ' (1 cabeçalho)' : '') + ' | registros: ' + p.rows.length);
  log('- Delimitador: ' + JSON.stringify(p.format.delimiter) + ' | qualificador: ' + (p.format.qualifier || 'nenhum') + ' | cabeçalho: ' + (p.format.header ? 'sim' : 'não'));
  log('- Colunas por linha: ' + Object.keys(p.counts).map(count => count + ' col × ' + p.counts[count]).join(', '));
  p.notes.forEach(note => log('- ⚠ ' + note));
  log('\n| # | Cabeçalho | Tipo provável | Máx. | Vazio % | Único | Exemplos |\n| --- | --- | --- | --- | --- | --- | --- |');
  p.stats.forEach(stat => log('| ' + stat.index + ' | ' + (stat.header || '—') + ' | ' + stat.kind + (stat.mixed ? ' ⚠ misto' : '') + ' | ' + stat.maxLength + ' | ' + stat.empty +
    ' | ' + (stat.unique ? 'sim' : '') + ' | ' + stat.sample.map(value => '`' + value.slice(0, 25) + '`').join(' ') + ' |'));
  const varying = Object.keys(p.counts).length > 1;
  if (varying) log('\n⚠ Quantidade de colunas varia entre linhas. A última coluna vazia é descartada pelo importador (isso é normal); colunas a MAIS que o layout fazem a linha falhar.');
  p.stats.filter(stat => /hora|HH/.test(stat.kind) || /HH:mm/.test(stat.kind)).forEach(stat => log('⚠ Coluna ' + stat.index + ' tem hora: a máscara do layout é convertida para minúsculas e todo `m` vira `M` (HH→hh, mm→MM). Use strategy para converter.'));
  p.stats.filter(stat => stat.kind.includes('milhar')).forEach(stat => log('⚠ Coluna ' + stat.index + ' usa separador de milhar: o importador só troca o separador decimal; remova o milhar (strategy ou arquivo).'));
  if (p.issues.length) { log('\n## Problemas'); p.issues.slice(0, 30).forEach(issue => log('- ' + issue)); if (p.issues.length > 30) log('- … +' + (p.issues.length - 30)); }
}

// ---------------------------------------------------------------- entity

async function loadEntity(name) {
  const local = path.join(root, 'entities', String(name).toLowerCase() + '.entity.json');
  let model;
  if (fs.existsSync(local)) model = JSON.parse(fs.readFileSync(local, 'utf8'));
  else model = await http('GET', '/api/vs-code/entities/' + encodeURIComponent(name));
  const logical = { VARCHAR: 'String', NVARCHAR: 'Unicode', CHAR: 'Char', BIGINT: 'Long', INT: 'Integer', DATETIME: 'Datetime', DATE: 'Date', NUMERIC: 'Numeric', VARBINARY: 'Binary' };
  model.attributes.forEach(attribute => { attribute.type = logical[String(attribute.type).toUpperCase()] || attribute.type; });
  if (!model.labels) {
    try {
      const rows = await http('GET', '/api/vs-code/entities/' + encodeURIComponent(model.name) + '/labels');
      model.labels = {};
      (rows || []).forEach(row => { model.labels[row.key] = row; });
    } catch (ignore) { model.labels = {}; }
  }
  return model;
}

function normalize(text) {
  return String(text || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z0-9]/g, '');
}

function matchAttribute(model, header) {
  const wanted = normalize(header);
  if (!wanted) return null;
  const prefix = name => name.replace(/^(ID|DS|TX|DO|DT|NR|VL)_/, '');
  let best = null;
  model.attributes.forEach(attribute => {
    const label = (model.labels || {})['label.' + model.name.toLowerCase() + '.' + attribute.name.toLowerCase()];
    const candidates = [attribute.name, prefix(attribute.name), attribute.alias, label && label.text]
      .concat(label && label.translations ? Object.values(label.translations) : []).filter(Boolean).map(normalize);
    const score = candidates.includes(wanted) ? 3 : candidates.some(candidate => candidate && (candidate.includes(wanted) || wanted.includes(candidate)) && Math.min(candidate.length, wanted.length) >= 4) ? 1 : 0;
    if (score && (!best || score > best.score)) best = { attribute, score };
  });
  return best;
}

// ---------------------------------------------------------------- map

async function cmdMap(file) {
  if (!args.entity) throw new Error('Informe --entity <ENTITY>.');
  if (!args.name) throw new Error('Informe --name "<Nome do layout>".');
  const p = profileData(file, args);
  const model = await loadEntity(args.entity);
  const analysis = String(args.analysis || '').split(',').map(item => item.trim()).filter(Boolean);
  const used = new Set();
  const findings = [];
  // Com cabeçalho, o layout segue as colunas do cabeçalho; colunas extras de linhas
  // defeituosas aparecem como erro no `simulate`, não como campo novo.
  const layoutStats = p.headers ? p.stats.slice(0, p.headers.length) : p.stats;
  const fields = layoutStats.map(stat => {
    const header = stat.header || ('coluna ' + stat.index);
    const match = matchAttribute(model, stat.header || '');
    const attribute = match && !used.has(match.attribute.name) && !match.attribute.primaryKey ? match.attribute : null;
    if (attribute) used.add(attribute.name);
    const isAnalysis = analysis.some(item => normalize(item) === normalize(header) || (attribute && item.toUpperCase() === attribute.name));
    const field = { description: header, targetColumn: attribute ? attribute.name : null, action: attribute ? (analysis.length ? 'U' : 'I') : 'G', analysis: isAnalysis, onlyNumbers: false, format: null };
    if (attribute) {
      const size = attribute.size != null && attribute.size !== "" ? Number(attribute.size) : -1;
      if (size > 0 && stat.maxLength > size) findings.push('`' + header + '` → ' + attribute.name + ': valor de até ' + stat.maxLength + ' caracteres, coluna aceita ' + size + ' (linhas falharão por truncamento).');
      if (['Integer', 'Long', 'Numeric'].includes(attribute.type) && /texto|data/.test(stat.kind)) findings.push('`' + header + '` → ' + attribute.name + ' (' + attribute.type + '): valores parecem ' + stat.kind + '.');
      if (['Date', 'Datetime'].includes(attribute.type) && !/^data/.test(stat.kind) && stat.kind !== 'vazio') findings.push('`' + header + '` → ' + attribute.name + ' (' + attribute.type + '): valores não parecem data (' + stat.kind + ').');
      if (/^data .*HH/.test(stat.kind)) findings.push('`' + header + '`: data com hora — a máscara nativa não representa hora (HH→hh, mm→MM); converta na strategy (`onrecord`) e deixe `format` vazio.');
      if (stat.kind === 'código numérico (zero à esquerda)' && ['Integer', 'Long', 'Numeric'].includes(attribute.type)) findings.push('`' + header + '`: código com zero à esquerda indo para coluna numérica (zeros serão perdidos).');
      if (match.score < 3) findings.push('`' + header + '` → ' + attribute.name + ': correspondência aproximada, confirme.');
    }
    if (isAnalysis && !stat.unique) findings.push('`' + header + '` é campo de análise, mas há valores repetidos no arquivo: linhas repetidas atualizam o mesmo registro.');
    return field;
  });
  model.attributes.filter(attribute => attribute.required && !attribute.primaryKey && !used.has(attribute.name) && attribute.defaultValue == null)
    .forEach(attribute => findings.push('Coluna obrigatória ' + attribute.name + ' sem origem no arquivo (o insert falhará sem strategy).'));
  const dateKinds = p.stats.filter(stat => /^data /.test(stat.kind) && !/HH/.test(stat.kind)).map(stat => stat.kind.slice(5));
  const decimal = p.stats.some(stat => /vírgula/.test(stat.kind)) ? ',' : null;
  const layout = {
    name: String(args.name), mainEntity: model.name, delimiter: p.format.delimiter, hasHeader: p.format.header,
    fieldQualification: p.format.qualifier, defaultDateFormat: dateKinds.length && new Set(dateKinds).size === 1 ? dateKinds[0].toLowerCase() : null,
    decimalSeparator: decimal, strategyKey: null, inactive: false, fields
  };
  const out = args.out ? path.resolve(String(args.out)) : null;
  if (out) fs.writeFileSync(out, JSON.stringify(layout, null, 2) + '\n', 'utf8');
  log('# Mapeamento ' + file + ' → ' + model.name + '\n');
  log('| # | Coluna do arquivo | Destino | Ação | Análise |\n| --- | --- | --- | --- | --- |');
  fields.forEach((field, index) => log('| ' + index + ' | ' + field.description + ' | ' + (field.targetColumn || '—') + ' | ' + field.action + ' | ' + (field.analysis ? 'sim' : '') + ' |'));
  log('\nConfiguração: delimitador ' + JSON.stringify(layout.delimiter) + ', qualificador ' + (layout.fieldQualification || 'nenhum') + ', cabeçalho ' + (layout.hasHeader ? 'sim' : 'não') +
    ', data ' + (layout.defaultDateFormat || '—') + ', decimal ' + (layout.decimalSeparator || '—'));
  const candidates = p.stats.filter(stat => stat.unique && stat.empty === 0).map(stat => stat.header || ('coluna ' + stat.index));
  if (!analysis.length) log('Sem campos de análise: toda linha vira INSERT. Candidatos (únicos e sempre preenchidos): ' + (candidates.join(', ') || 'nenhum') + '.');
  if (findings.length) { log('\n## Atenção'); findings.forEach(item => log('- ' + item)); }
  log(out ? '\nLayout salvo em ' + path.relative(root, out) + ' — revise e rode `simulate`.' : '\nUse --out layout.json para gravar o rascunho.');
}

// ---------------------------------------------------------------- layout (arquivo ou ambiente)

function fromServer(data) {
  return {
    id: data.id_layout, name: data.ds_layout, mainEntity: data.ds_mainobjetobd, delimiter: data.do_delimiter,
    hasHeader: data.do_hasheader === 'Y', fieldQualification: data.do_fieldqualification || null,
    defaultDateFormat: data.ds_defaultdateformat || null, decimalSeparator: data.do_defaultdecimalseparator || null,
    strategyKey: data.ds_strategykey || null, inactive: data.do_inactive === 'Y',
    fields: (data.fields || []).map(field => ({
      description: field.tx_description || null, targetColumn: field.ds_campobd || null, action: field.do_action || 'G',
      analysis: field.do_analysis === 'Y', onlyNumbers: field.do_onlynumbers === 'Y',
      format: field.ds_format && field.ds_format !== 'null' ? field.ds_format : null
    }))
  };
}

async function loadLayout(target) {
  if (target && fs.existsSync(path.resolve(target))) return JSON.parse(fs.readFileSync(path.resolve(target), 'utf8'));
  const data = await http('GET', '/api/vs-code/import-layouts/' + encodeURIComponent(target));
  if (!data) throw new Error('Layout não encontrado: ' + target);
  return fromServer(data);
}

async function cmdGet(name) {
  const layout = await loadLayout(name);
  log(JSON.stringify(layout, null, 2));
  if (args.out) { fs.writeFileSync(path.resolve(String(args.out)), JSON.stringify(layout, null, 2) + '\n', 'utf8'); log('\nSalvo em ' + args.out); }
}

// ---------------------------------------------------------------- simulate

// Máscara como o importador a usa: minúsculas e todo `m` → `M`.
function importerMask(mask) {
  return String(mask).toLowerCase().replace(/m/g, 'M');
}

// Parser estrito para os tokens comuns de SimpleDateFormat (dd, MM, yyyy, yy, hh, HH, ss, SSS).
function parseWithMask(value, mask) {
  const tokens = mask.match(/yyyy|yy|MM|dd|hh|HH|ss|SSS|[^a-zA-Z]+|[a-zA-Z]+/g) || [];
  let rest = value;
  const parts = {};
  for (const token of tokens) {
    if (/^[^a-zA-Z]+$/.test(token)) { if (!rest.startsWith(token)) return null; rest = rest.slice(token.length); continue; }
    const size = token === 'yyyy' ? 4 : token === 'SSS' ? 3 : token.length === 2 ? 2 : null;
    if (!size) return null;
    const piece = rest.slice(0, size);
    if (!/^\d+$/.test(piece) || piece.length !== size) return null;
    parts[token] = Number(piece);
    rest = rest.slice(size);
  }
  if (rest.length) return { partial: true, parts };
  return { parts };
}

async function cmdSimulate(target) {
  if (!args.csv) throw new Error('Informe --csv <arquivo>.');
  const layout = await loadLayout(target);
  const model = await loadEntity(layout.mainEntity);
  const attributes = new Map(model.attributes.map(attribute => [attribute.name.toUpperCase(), attribute]));
  const { lines, notes } = readCsv(String(args.csv));
  const q = qualifierChar(layout.fieldQualification);
  const delimiter = layout.delimiter === 'O' ? null : layout.delimiter;
  if (!delimiter) throw new Error('Delimitador "O" (outro) sem valor: informe o delimitador real no layout.');
  const errors = [];
  const warnings = notes.slice();
  const samples = [];
  const keys = new Map();
  let ok = 0;
  const show = Number(args.show || 3);

  if (layout.defaultDateFormat && /[hHmM]/.test(layout.defaultDateFormat.replace(/MM|mm/, '')) ) warnings.push('defaultDateFormat `' + layout.defaultDateFormat + '` vira `' + importerMask(layout.defaultDateFormat) + '` no importador.');
  layout.fields.forEach((field, index) => {
    if (field.targetColumn && !attributes.has(String(field.targetColumn).toUpperCase())) errors.push({ line: '-', message: 'Campo ' + index + ': coluna ' + field.targetColumn + ' não existe em ' + layout.mainEntity + '.' });
    if (field.format) {
      const effective = importerMask(field.format);
      if (/h/i.test(field.format) || /m.*m/i.test(field.format.replace(/MM|mm/, ''))) warnings.push('Campo ' + index + ' (`' + field.description + '`): máscara `' + field.format + '` vira `' + effective + '` (HH→hh, mm→MM); hora não é representável — converta na strategy.');
    }
  });
  const required = model.attributes.filter(attribute => attribute.required && !attribute.primaryKey && attribute.defaultValue == null)
    .filter(attribute => !layout.fields.some(field => field.action !== 'G' && String(field.targetColumn).toUpperCase() === attribute.name.toUpperCase()));
  if (required.length && !layout.strategyKey) warnings.push('Colunas obrigatórias sem origem no layout: ' + required.map(attribute => attribute.name).join(', ') + ' — o insert falhará (preencha na strategy).');
  const analysisFields = layout.fields.map((field, index) => ({ field, index })).filter(item => item.field.analysis);
  analysisFields.filter(item => !item.field.targetColumn || item.field.action === 'G')
    .forEach(item => errors.push({ line: '-', message: 'Campo ' + item.index + ' (`' + item.field.description + '`) é de análise sem coluna de destino: o importador só busca por campos com coluna.' }));
  const mappedRequired = model.attributes.filter(attribute => attribute.required && !attribute.primaryKey &&
    layout.fields.some(field => field.action !== 'G' && String(field.targetColumn).toUpperCase() === attribute.name.toUpperCase()));
  if (!analysisFields.length) warnings.push('Sem campos de análise: toda linha vira INSERT (sem atualização de existentes).');

  lines.forEach((rawLine, index) => {
    if (index === 0 && layout.hasHeader) return;
    const lineNumber = index + 1;
    try {
      const columns = getColumns(q, delimiter, rawLine);
      if (columns.length > layout.fields.length) throw new Error('linha com ' + columns.length + ' colunas e layout com ' + layout.fields.length + ' (o importador falha em colunas sem campo)');
      if (!columns.length) throw new Error('linha vazia: o importador tentaria gravar um registro vazio');
      const insert = {};
      const update = {};
      for (let i = 0; i < columns.length; i++) {
        const field = layout.fields[i];
        let value = columns[i];
        if (field.action === 'G') continue;
        const attribute = attributes.get(String(field.targetColumn || '').toUpperCase());
        if (attribute && ['Date', 'Datetime'].includes(attribute.type) && value !== '') {
          const mask = field.format || layout.defaultDateFormat;
          if (mask) {
            const parsed = parseWithMask(value, importerMask(mask));
            if (!parsed) throw new Error('coluna ' + i + ' (`' + field.description + '`): "' + value + '" não corresponde à máscara efetiva `' + importerMask(mask) + '`');
            if (parsed.partial) warnings.push('Linha ' + lineNumber + ', coluna ' + i + ': "' + value + '" tem conteúdo além da máscara `' + importerMask(mask) + '` (o SimpleDateFormat ignora o restante; hora seria perdida).');
            value = '[data ' + value + ']';
          } else value = value + ' (string, sem máscara: DAO precisa aceitar)';
        } else if (attribute && attribute.type === 'Numeric' && layout.decimalSeparator) {
          value = value.replace(layout.decimalSeparator, '.');
          if (/\..*\./.test(value)) throw new Error('coluna ' + i + ' (`' + field.description + '`): "' + columns[i] + '" vira "' + value + '" (separador de milhar não é tratado)');
        }
        if (field.onlyNumbers) value = String(value).replace(/[^0-9]/g, '');
        // Como o importador: só verifica quando CAMPOBD.NR_TAMANHO existe e é > -1.
        const size = attribute && attribute.size != null && attribute.size !== '' ? Number(attribute.size) : -1;
        if (size > -1 && !/^\[data/.test(value) && String(value).length > size) throw new Error('truncamento na coluna ' + i + ' → ' + field.targetColumn + ': ' + String(value).length + ' > ' + size);
        if (value !== '') {
          insert[String(field.targetColumn).toLowerCase()] = value;
          if (field.action === 'U') update[String(field.targetColumn).toLowerCase()] = value;
        }
      }
      if (analysisFields.length) {
        const key = analysisFields.map(item => { let v = columns[item.index] || ''; if (item.field.onlyNumbers) v = v.replace(/[^0-9]/g, ''); return v; }).join(' | ');
        if (keys.has(key)) warnings.push('Linha ' + lineNumber + ': chave de análise "' + key + '" repetida (linha ' + keys.get(key) + ') — atualiza o mesmo registro.');
        else keys.set(key, lineNumber);
      }
      required.forEach(attribute => { if (!layout.strategyKey && insert[attribute.name.toLowerCase()] === undefined) throw new Error('obrigatório ' + attribute.name + ' sem valor no insert'); });
      // Coluna obrigatória mapeada mas vazia na linha: o insert falha no banco; num update o valor
      // simplesmente não é enviado (o registro segue gravado). Sem strategy, a linha falha só no insert.
      mappedRequired.forEach(attribute => {
        if (insert[attribute.name.toLowerCase()] !== undefined) return;
        const message = 'obrigatório ' + attribute.name + ' vazio na linha';
        if (layout.strategyKey) warnings.push('Linha ' + lineNumber + ': ' + message + ' — a strategy precisa rejeitar ou preencher.');
        else throw new Error(message + ' (insert falha; em update o campo é ignorado)');
      });
      ok++;
      if (samples.length < show) samples.push({ line: lineNumber, insert, update });
    } catch (error) {
      errors.push({ line: lineNumber, message: error.message });
    }
  });

  const total = lines.length - (layout.hasHeader ? 1 : 0);
  log('# Simulação de "' + layout.name + '" (' + layout.mainEntity + ') com ' + args.csv + '\n');
  log('- Registros: ' + total + ' | aceitos: ' + ok + ' | com erro: ' + errors.filter(error => error.line !== '-').length);
  log('- Ações: I = só no insert; U = insert e update (o update grava apenas campos U); G = ignorado.');
  if (layout.strategyKey) log('- Strategy `' + layout.strategyKey + '`: transformações dela NÃO são simuladas.');
  if (samples.length) {
    log('\n## Exemplos (como seriam gravados)');
    samples.forEach(sample => log('- linha ' + sample.line + ': insert ' + JSON.stringify(sample.insert) + (Object.keys(sample.update).length ? ' | update ' + JSON.stringify(sample.update) : '')));
  }
  if (errors.length) {
    log('\n## Erros');
    const grouped = {};
    errors.forEach(error => { const kind = error.message.replace(/"[^"]*"/g, '"…"').replace(/\d+/g, 'n'); (grouped[kind] = grouped[kind] || []).push(error); });
    Object.values(grouped).forEach(list => log('- ' + list[0].message + (list.length > 1 ? '  (+' + (list.length - 1) + ' linhas: ' + list.slice(1, 8).map(error => error.line).join(', ') + (list.length > 8 ? '…' : '') + ')' : '') + (list[0].line !== '-' ? ' — linha ' + list[0].line : '')));
  }
  const uniqueWarnings = Array.from(new Set(warnings));
  if (uniqueWarnings.length) { log('\n## Avisos'); uniqueWarnings.slice(0, 40).forEach(item => log('- ' + item)); if (uniqueWarnings.length > 40) log('- … +' + (uniqueWarnings.length - 40)); }
  if (errors.length) process.exitCode = 1;
}

// ---------------------------------------------------------------- publish

async function cmdPublish(target) {
  const layout = await loadLayout(target);
  const model = await loadEntity(layout.mainEntity);
  const names = new Set(model.attributes.map(attribute => attribute.name.toUpperCase()));
  const problems = [];
  if (!layout.name) problems.push('`name` obrigatório.');
  layout.fields.forEach((field, index) => {
    if (!['I', 'U', 'G'].includes(String(field.action || 'I').toUpperCase())) problems.push('Campo ' + index + ': ação inválida.');
    if (field.action !== 'G' && !field.targetColumn) problems.push('Campo ' + index + ': destino obrigatório para ação ' + field.action + '.');
    if (field.targetColumn && !names.has(String(field.targetColumn).toUpperCase())) problems.push('Campo ' + index + ': ' + field.targetColumn + ' não existe em ' + layout.mainEntity + '.');
  });
  if (layout.fieldQualification && !['D', 'S'].includes(String(layout.fieldQualification).toUpperCase())) problems.push('fieldQualification deve ser D (aspas duplas) ou S (simples).');
  if (layout.strategyKey) {
    try {
      const source = await http('GET', '/api/vs-code/sources/' + encodeURIComponent(layout.strategyKey));
      if (!/onrecord/.test(String(source.content || ''))) problems.push('Strategy `' + layout.strategyKey + '` não exporta `onrecord`.');
    } catch (error) { problems.push('Strategy `' + layout.strategyKey + '` não encontrada.'); }
  }
  if (problems.length) { problems.forEach(item => log('- ' + item)); throw new Error('Layout inválido; nada publicado.'); }
  let before = null;
  try { before = await http('GET', '/api/vs-code/import-layouts/' + encodeURIComponent(layout.name)); } catch (ignore) { /* novo */ }
  const payload = Object.assign({}, layout);
  delete payload.id;
  log((before ? 'Atualizar layout existente id ' + before.id_layout + ' (' + (before.fields || []).length + ' campos → ' + layout.fields.length + '; os campos são substituídos)' : 'Criar layout novo') + ': "' + layout.name + '" → ' + layout.mainEntity);
  if (args['dry-run']) { log('[dry-run] nada foi gravado.'); return; }
  const result = await http('POST', '/api/vs-code/import-layouts/publish', payload);
  const after = fromServer(await http('GET', '/api/vs-code/import-layouts/' + encodeURIComponent(layout.name)));
  const sameOrder = after.fields.length === layout.fields.length && after.fields.every((field, index) => String(field.targetColumn || '') === String(layout.fields[index].targetColumn || '').toUpperCase() && field.action === String(layout.fields[index].action).toUpperCase());
  log('Publicado: id ' + result.id + (before && Number(before.id_layout) !== Number(result.id) ? ' ⚠ id mudou' : '') + ' | campos ' + after.fields.length + ' | ordem e ações ' + (sameOrder ? 'conferem' : '⚠ divergem'));
}

// ---------------------------------------------------------------- strategy

function strategyTemplate(layout, key, mode) {
  const dateFields = layout.fields.filter(field => field.action !== 'G' && field.targetColumn && /^DT_/.test(field.targetColumn)).map(field => field.targetColumn.toLowerCase());
  const lines = [
    '/*',
    ' * ' + key,
    ' * Strategy do layout de importação "' + layout.name + '" (' + layout.mainEntity + ').',
    ' * Hooks chamados por plusoftcrm.utils.businessdelegate.dataimportutils.importData.',
    ' */',
    'module.exports = (function () {',
    "  'use strict';",
    '',
    "  var src = require('plusoftcrm.libs.main.source')();",
    "  var SimpleDateFormat = Java.type('java.text.SimpleDateFormat');",
    '',
    '  // Converte texto em java.util.Date com máscara Java exata (não use a máscara do layout para hora).',
    '  function toDate(value, mask) {',
    "    if (value === null || value === undefined || value === '') return null;",
    "    if (value instanceof Java.type('java.util.Date')) return value;",
    '    var parser = new SimpleDateFormat(mask);',
    '    parser.setLenient(false);',
    '    return parser.parse(String(value));',
    '  }',
    '',
    '  // Resolve uma FK por código de negócio (ex.: DS_INTEGRATIONCODE) e devolve a PK ou lança erro.',
    '  function lookup(entity, codeColumn, code, pkColumn) {',
    "    if (code === null || code === undefined || code === '') return null;",
    '    var row = src.knex(entity).select(pkColumn).where(codeColumn, code).first();',
    "    if (!row) throw new Error(entity + ': código não encontrado ' + code);",
    '    return row[pkColumn.toLowerCase()];',
    '  }',
    '',
    '  function onstart(importto) {}',
    '',
    '  // Antes da montagem: pode devolver um novo array de colunas (mesma ordem do layout).',
    '  function onbeforevalidation(columns, layoutfields, entityname) {',
    '    return columns;',
    '  }',
    '',
    '  // to: registro do insert (inclui to.columns, colunas originais); toUpdate: campos U; haveRecord: achou pela análise.',
    '  function onrecord(to, importto, lineNumber, toUpdate, haveRecord) {'
  ];
  if (mode === 'manual') {
    lines.push(
      '    var c = to.columns;',
      '    var record = {',
      '      // coluna_fisica: c[0],',
      '    };',
      '    // localizar pelo critério de negócio e gravar manualmente:',
      "    // var current = src.knex('" + layout.mainEntity + "').select('PK').where('DS_INTEGRATIONCODE', c[0]).first();",
      "    // if (current) src.knex('" + layout.mainEntity + "').where('PK', current.pk).update(record); else src.knex('" + layout.mainEntity + "').insert(record);",
      '    to.ignore = true;            // impede a gravação padrão',
      "    // to['pk_fisica'] = id;      // PK usada no DATAIMP_IMPORTLOGRECORDKEY"
    );
  } else {
    dateFields.forEach(column => lines.push("    // to['" + column + "'] = toDate(to['" + column + "'], 'yyyy-MM-dd HH:mm:ss'); if (haveRecord && toUpdate['" + column + "'] !== undefined) toUpdate['" + column + "'] = to['" + column + "'];"));
    lines.push('    // to.id_xxx = lookup(...); toUpdate.id_xxx = to.id_xxx;  // de-para / FK');
  }
  lines.push(
    '  }',
    '',
    '  function afterset(to) {}',
    '',
    '  function onerror(importlogerror, importto) {}',
    '',
    '  function onfinish(importlog) {}',
    '',
    '  return {',
    '    onstart: onstart,',
    '    onbeforevalidation: onbeforevalidation,',
    '    onrecord: onrecord,',
    '    afterset: afterset,',
    '    onerror: onerror,',
    '    onfinish: onfinish',
    '  };',
    '',
    '})();',
    ''
  );
  return lines.join('\n');
}

async function cmdStrategy(target) {
  if (!args.key || !/^[\w.-]+$/.test(String(args.key))) throw new Error('Informe --key <chave.do.source>.');
  const layout = await loadLayout(target);
  const key = String(args.key);
  const mode = args.mode === 'manual' ? 'manual' : 'transform';
  const content = strategyTemplate(layout, key, mode);
  if (!args.create) { log(content); log('// Use --create para criar o source no módulo ativo e vincular ao layout.'); return; }
  let module;
  if (args.module) module = { id: Number(args.module), key: '(informado)' };
  else {
    const active = require(ACTIVE_MODULE).readActiveModule(root, serverUrl);
    if (!active.module) throw new Error(active.error);
    module = active.module;
  }
  const exists = await http('GET', '/api/vs-code/sources/' + encodeURIComponent(key)).then(() => true).catch(() => false);
  log('Strategy `' + key + '` (' + mode + ') no módulo ' + module.id + ' ' + module.key + (exists ? ' — source já existe: não será sobrescrito' : ''));
  if (args['dry-run']) { log('[dry-run] nada foi gravado.'); return; }
  if (!exists) {
    const name = key.split('.').slice(-2).map(part => part[0].toUpperCase() + part.slice(1)).join('') + 'ImportStrategy';
    await http('POST', '/api/studio/sources', { type: 2, key, name, module: module.id });
    const downloaded = await http('GET', '/__platform/source?key=' + encodeURIComponent(key));
    fs.writeFileSync(path.join(root, downloaded.relativePath), content, 'utf8');
    log('Source criado e escrito em ' + downloaded.relativePath + ' (publicação automática do start-local).');
  }
  if (layout.strategyKey !== key && fs.existsSync(path.resolve(target))) {
    layout.strategyKey = key;
    fs.writeFileSync(path.resolve(target), JSON.stringify(layout, null, 2) + '\n', 'utf8');
    log('`strategyKey` gravado em ' + target + '; publique o layout para vincular.');
  }
}

async function main() {
  const [command, target] = args._;
  const commands = { profile: cmdProfile, map: cmdMap, simulate: cmdSimulate, get: cmdGet, publish: cmdPublish, strategy: cmdStrategy };
  if (!commands[command] || !target) {
    log('Uso: node layout.js <profile|map|simulate|get|publish|strategy> <alvo> ... (veja o cabeçalho do script)');
    process.exitCode = command ? 1 : 0;
    return;
  }
  return commands[command](target);
}

main().catch(error => {
  console.error('ERRO: ' + error.message);
  process.exitCode = 1;
});

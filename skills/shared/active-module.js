'use strict';

/*
 * Lê o módulo ativo selecionado no plugin inPaaS Studio Tools.
 *
 * A extensão guarda a seleção no workspaceState do VS Code, chave
 * `inpaas.selectedModules`, indexada por `{uri da pasta}|{serverUrl}`. O estado
 * fica em %APPDATA%/Code/User/workspaceStorage/{hash}/state.vscdb (SQLite).
 * Um mesmo projeto pode ter vários registros (pasta aberta direto, arquivo
 * .code-workspace, estados antigos): vale o state.vscdb modificado por último.
 *
 * Somente leitura. Requer Node 22.5+ (node:sqlite).
 */

const fs = require('fs');
const os = require('os');
const path = require('path');

function storageRoots() {
  const roots = [];
  const appData = process.env.APPDATA || (process.platform === 'darwin'
    ? path.join(os.homedir(), 'Library', 'Application Support')
    : path.join(os.homedir(), '.config'));
  ['Code', 'Code - Insiders', 'Cursor', 'VSCodium'].forEach(product => {
    const dir = path.join(appData, product, 'User', 'workspaceStorage');
    if (fs.existsSync(dir)) roots.push(dir);
  });
  return roots;
}

function folderUri(projectRoot) {
  // Mesmo formato de vscode.Uri.file(...).toString() no Windows: file:///c%3A/Users/...
  let p = path.resolve(projectRoot).replace(/\\/g, '/');
  if (/^[A-Za-z]:/.test(p)) p = '/' + p[0].toLowerCase() + '%3A' + p.slice(2);
  return 'file://' + p.split('/').map((part, index) => (index === 0 ? part : encodeURIComponent(decodeURIComponent(part)).replace(/%253A/g, '%3A'))).join('/');
}

function readActiveModule(projectRoot, serverUrl) {
  let sqlite;
  try {
    const original = process.emitWarning;
    process.emitWarning = () => {};
    sqlite = require('node:sqlite');
    process.emitWarning = original;
  } catch (error) {
    return { error: 'Node sem suporte a node:sqlite (requer 22.5+); informe --module.' };
  }
  const wanted = (folderUri(projectRoot) + '|' + String(serverUrl).replace(/\/+$/, '')).toLowerCase();
  const candidates = [];
  storageRoots().forEach(root => {
    fs.readdirSync(root).forEach(dir => {
      const db = path.join(root, dir, 'state.vscdb');
      if (!fs.existsSync(db)) return;
      let connection;
      try {
        connection = new sqlite.DatabaseSync(db, { readOnly: true });
        const rows = connection.prepare("SELECT value FROM ItemTable WHERE value LIKE '%inpaas.selectedModules%'").all();
        rows.forEach(row => {
          let state;
          try { state = JSON.parse(String(row.value)); } catch (ignore) { return; }
          const selections = state['inpaas.selectedModules'] || {};
          Object.keys(selections).forEach(key => {
            if (key.toLowerCase() === wanted && selections[key] && selections[key].id) {
              candidates.push({ module: selections[key], mtime: fs.statSync(db).mtimeMs, source: db });
            }
          });
        });
      } catch (ignore) {
        // banco bloqueado ou formato diferente: ignora este workspace
      } finally {
        if (connection) try { connection.close(); } catch (ignore) { /* já fechado */ }
      }
    });
  });
  if (!candidates.length) return { error: 'Nenhum módulo selecionado no plugin para ' + projectRoot + ' (' + serverUrl + '). Selecione o módulo na view inPaaS ou informe --module.' };
  candidates.sort((a, b) => b.mtime - a.mtime);
  const distinct = new Set(candidates.map(item => item.module.id));
  return { module: candidates[0].module, ambiguous: distinct.size > 1, others: candidates.slice(1).map(item => item.module) };
}

module.exports = { readActiveModule };

if (require.main === module) {
  const root = process.argv[2] || process.cwd();
  const server = process.argv[3] || 'http://127.0.0.1:8080';
  console.log(JSON.stringify(readActiveModule(root, server), null, 2));
}

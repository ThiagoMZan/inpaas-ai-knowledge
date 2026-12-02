#!/usr/bin/env node
'use strict';

/*
 * inPaaS Project Tracking CLI — skill inpaas-project-tracking.
 *
 *   node project.js init [--no-install]   git + .gitignore + Playwright MCP + testes (idempotente)
 *   node project.js check                 confere o setup do projeto
 *   node project.js status                alterações não commitadas agrupadas por recurso
 *   node project.js summary [--staged]    rascunho de mensagem de commit a partir das alterações
 *   node project.js auth                  refaz o login e grava tests/.auth/user.json
 *
 * Global: --root <projeto> (padrão: diretório atual).
 * Nunca commita, nunca sobrescreve arquivos existentes e nunca imprime a senha.
 */

const fs = require('fs');
const path = require('path');
const { spawnSync } = require('child_process');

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
const templatesDir = path.resolve(__dirname, '..', 'templates');

const GITIGNORE_ENTRIES = [
  'start-local.js',
  'start-local.ps1',
  'node_modules/',
  'test-results/',
  'playwright-report/',
  'tests/.auth/',
  '.playwright-mcp/'
];

const TEMPLATE_FILES = [
  'playwright.config.js',
  'tests/support/platform.js',
  'tests/auth.setup.js',
  'tests/smoke.spec.js'
];

const PACKAGE_SCRIPTS = {
  test: 'playwright test',
  'test:auth': 'playwright test --project=setup',
  'test:report': 'playwright show-report'
};

const MCP_ARGS = [
  '@playwright/mcp@latest',
  '--isolated',
  '--storage-state', 'tests/.auth/user.json',
  '--output-dir', '.playwright-mcp',
  '--viewport-size', '1440,900'
];

// ------------------------------------------------------------------ utilitários

function file(relative) { return path.join(root, relative); }
function exists(relative) { return fs.existsSync(file(relative)); }
function read(relative) { try { return fs.readFileSync(file(relative), 'utf8'); } catch (ignore) { return null; } }
function readJson(relative) {
  const text = read(relative);
  if (text === null) return null;
  try { return JSON.parse(text); } catch (error) { throw new Error(relative + ' não é um JSON válido: ' + error.message); }
}
function writeJson(relative, data) { fs.writeFileSync(file(relative), JSON.stringify(data, null, 2) + '\n'); }

function run(command, commandArgs, options) {
  options = options || {};
  // Argumentos são constantes deste script; no Windows npm/npx são .cmd e exigem shell.
  const result = process.platform === 'win32'
    ? spawnSync([command].concat(commandArgs).join(' '), { cwd: root, encoding: 'utf8', shell: true, stdio: options.inherit ? 'inherit' : 'pipe' })
    : spawnSync(command, commandArgs, { cwd: root, encoding: 'utf8', stdio: options.inherit ? 'inherit' : 'pipe' });
  if (result.error) throw result.error;
  return result;
}

function git(gitArgs) {
  const result = spawnSync('git', gitArgs, { cwd: root, encoding: 'utf8' });
  if (result.error) throw new Error('git não encontrado no PATH.');
  return result;
}

function isGitRepo() {
  const result = git(['rev-parse', '--show-toplevel']);
  return result.status === 0 && path.resolve(result.stdout.trim()) === root;
}

function credentialsState() {
  const js = read('start-local.js') || '';
  const ps1 = read('start-local.ps1') || '';
  const pick = (env, patterns) => process.env[env] ||
    patterns.map(([text, re]) => { const m = text.match(re); return m ? m[1] : ''; }).find(Boolean) || '';
  return {
    url: pick('PLATFORM_API_URL', [[js, /const\s+platformApiUrl\s*=\s*'([^']*)'/], [ps1, /\$env:PLATFORM_API_URL\s*=\s*'([^']*)'/]]),
    user: pick('PLATFORM_API_USER', [[js, /const\s+platformApiUser\s*=\s*'([^']*)'/], [ps1, /\$env:PLATFORM_API_USER\s*=\s*'([^']*)'/]]),
    hasPassword: !!pick('PLATFORM_API_PASSWORD', [[js, /const\s+configuredApiPassword\s*=\s*'([^']*)'/], [ps1, /\$platformApiPassword\s*=\s*'([^']*)'/]])
  };
}

// ------------------------------------------------------------ mapa de recursos

function classify(relativePath) {
  const parts = relativePath.replace(/\\/g, '/').split('/');
  const [top, second] = parts;
  if (top === 'source' && second) return { type: 'source', key: second.replace(/\.(js|css|html)$/i, '') };
  if (top === 'forms' && second) return { type: 'form', key: second };
  if (top === 'forms-vue' && second) return { type: 'form vue', key: second };
  if (top === 'entities' && second) return { type: 'entity', key: second.replace(/\.entity\.json$/i, '') };
  if (top === 'modules' && second) return { type: 'módulo', key: second.replace(/\.json$/i, '') };
  if (top === 'tests') return { type: 'teste', key: parts.slice(1).join('/') };
  return { type: 'projeto', key: relativePath };
}

const STATUS_LABEL = { M: 'alterado', A: 'novo', D: 'removido', R: 'renomeado', C: 'copiado', '?': 'novo', U: 'conflito', T: 'alterado' };

function changes(stagedOnly) {
  const entries = [];
  if (stagedOnly) {
    const out = git(['diff', '--cached', '--name-status', '-z']).stdout.split('\0').filter(Boolean);
    for (let i = 0; i < out.length; i++) {
      const code = out[i][0];
      const target = (code === 'R' || code === 'C') ? out[(i += 2)] : out[++i];
      entries.push({ code, path: target });
    }
    return entries;
  }
  const out = git(['status', '--porcelain=v1', '-z', '--untracked-files=all']).stdout.split('\0').filter(Boolean);
  for (let i = 0; i < out.length; i++) {
    const xy = out[i].slice(0, 2);
    const target = out[i].slice(3);
    const code = xy === '??' ? '?' : (xy[0] !== ' ' ? xy[0] : xy[1]);
    if (code === 'R' || code === 'C') i++; // caminho de origem vem no próximo item
    entries.push({ code, path: target, staged: xy !== '??' && xy[0] !== ' ' });
  }
  return entries;
}

function grouped(entries) {
  const groups = new Map();
  entries.forEach(entry => {
    const { type, key } = classify(entry.path);
    const id = type + '\u0000' + key;
    if (!groups.has(id)) groups.set(id, { type, key, codes: new Set(), files: [] });
    const group = groups.get(id);
    group.codes.add(STATUS_LABEL[entry.code] || entry.code);
    group.files.push(entry.path);
  });
  const order = ['entity', 'source', 'form', 'form vue', 'módulo', 'teste', 'projeto'];
  return [...groups.values()].sort((a, b) => order.indexOf(a.type) - order.indexOf(b.type) || a.key.localeCompare(b.key));
}

// -------------------------------------------------------------------- comandos

function cmdInit() {
  const done = [];
  const warnings = [];

  if (!isGitRepo()) {
    if (git(['rev-parse', '--git-dir']).status === 0) {
      throw new Error('A pasta está dentro de outro repositório git; o projeto precisa ser a raiz do próprio repositório.');
    }
    const result = git(['init', '-b', 'main']);
    if (result.status !== 0) throw new Error('git init falhou: ' + result.stderr.trim());
    done.push('repositório git criado (branch main)');
  }

  const currentIgnore = read('.gitignore') || '';
  const lines = new Set(currentIgnore.split(/\r?\n/).map(line => line.trim()));
  const missing = GITIGNORE_ENTRIES.filter(entry => !lines.has(entry));
  if (missing.length) {
    const prefix = currentIgnore && !currentIgnore.endsWith('\n') ? '\n' : '';
    const header = currentIgnore.includes('# inpaas-project-tracking') ? '' : '\n# inpaas-project-tracking\n';
    fs.writeFileSync(file('.gitignore'), currentIgnore + prefix + header + missing.join('\n') + '\n');
    done.push('.gitignore: ' + missing.join(', '));
  }

  // Sem conversão de fim de linha: um checkout que reescreva bytes faria o
  // servidor local republicar sources e forms no ambiente.
  const attributes = read('.gitattributes') || '';
  if (!/^\*\s+-text\s*$/m.test(attributes)) {
    const prefix = attributes && !attributes.endsWith('\n') ? '\n' : '';
    fs.writeFileSync(file('.gitattributes'), attributes + prefix +
      '# inpaas-project-tracking: preservar bytes exatos (o servidor local publica ao detectar mudança)\n* -text\n');
    done.push('.gitattributes: * -text');
  }

  const mcp = readJson('.mcp.json') || {};
  mcp.mcpServers = mcp.mcpServers || {};
  if (!mcp.mcpServers.playwright) {
    mcp.mcpServers.playwright = process.platform === 'win32'
      ? { command: 'cmd', args: ['/c', 'npx', ...MCP_ARGS] }
      : { command: 'npx', args: MCP_ARGS };
    writeJson('.mcp.json', mcp);
    done.push('.mcp.json: servidor playwright');
  }

  const pkg = readJson('package.json') || { name: path.basename(root).toLowerCase().replace(/[^a-z0-9._-]/g, '-'), private: true };
  pkg.scripts = pkg.scripts || {};
  let pkgChanged = !exists('package.json');
  Object.entries(PACKAGE_SCRIPTS).forEach(([name, command]) => {
    if (!pkg.scripts[name]) { pkg.scripts[name] = command; pkgChanged = true; }
    else if (pkg.scripts[name] !== command) warnings.push('package.json: script "' + name + '" já existe e foi mantido');
  });
  if (pkgChanged) { writeJson('package.json', pkg); done.push('package.json: scripts de teste'); }

  TEMPLATE_FILES.forEach(relative => {
    if (exists(relative)) return;
    fs.mkdirSync(path.dirname(file(relative)), { recursive: true });
    fs.copyFileSync(path.join(templatesDir, relative), file(relative));
    done.push(relative);
  });

  const credentials = credentialsState();
  if (!credentials.url || !credentials.user) warnings.push('URL ou usuário do ambiente não encontrados no start-local.*');
  if (!credentials.hasPassword) warnings.push('senha não configurada: preencha configuredApiPassword no start-local.js ou defina PLATFORM_API_PASSWORD');

  if (!args['no-install']) {
    const hasDep = pkg.devDependencies && pkg.devDependencies['@playwright/test'];
    if (!hasDep || !exists('node_modules/@playwright/test')) {
      console.log('> npm install -D @playwright/test');
      if (run('npm', ['install', '-D', '@playwright/test'], { inherit: true }).status !== 0) throw new Error('npm install falhou.');
      done.push('@playwright/test instalado');
    }
    console.log('> npx playwright install chromium');
    if (run('npx', ['playwright', 'install', 'chromium'], { inherit: true }).status !== 0) throw new Error('Instalação do Chromium falhou.');
    if (credentials.hasPassword) {
      console.log('> npx playwright test --project=setup');
      const auth = run('npx', ['playwright', 'test', '--project=setup'], { inherit: true });
      if (auth.status === 0) done.push('login validado (tests/.auth/user.json)');
      else warnings.push('login falhou; veja a saída acima e rode "node project.js auth" após corrigir');
    }
  }

  console.log('\nFeito:' + (done.length ? '\n- ' + done.join('\n- ') : ' nada a alterar.'));
  if (warnings.length) console.log('\nAtenção:\n- ' + warnings.join('\n- '));
  console.log('\nRecarregue a sessão do agente para carregar o servidor MCP "playwright". Nada foi commitado.');
}

function cmdCheck() {
  const results = [];
  const add = (ok, text) => results.push((ok === true ? '[ok]   ' : ok === false ? '[erro] ' : '[aviso]') + ' ' + text);

  const repo = isGitRepo();
  add(repo, repo ? 'repositório git na raiz do projeto' : 'projeto sem repositório git próprio (rode init)');
  const ignore = new Set((read('.gitignore') || '').split(/\r?\n/).map(line => line.trim()));
  const missing = GITIGNORE_ENTRIES.filter(entry => !ignore.has(entry));
  add(!missing.length, missing.length ? '.gitignore sem: ' + missing.join(', ') : '.gitignore completo');
  add(/^\*\s+-text\s*$/m.test(read('.gitattributes') || ''), '.gitattributes com "* -text" (sem conversão de fim de linha)');
  if (repo) {
    const tracked = git(['ls-files', '--', 'start-local.js', 'start-local.ps1', 'tests/.auth']).stdout.trim();
    add(!tracked, tracked ? 'arquivos com credencial versionados: ' + tracked.split(/\n/).join(', ') + ' (git rm --cached)' : 'nenhuma credencial versionada');
  }
  const mcp = readJson('.mcp.json');
  add(!!(mcp && mcp.mcpServers && mcp.mcpServers.playwright), '.mcp.json com servidor playwright');
  const pkg = readJson('package.json');
  add(!!(pkg && pkg.devDependencies && pkg.devDependencies['@playwright/test']) && exists('node_modules/@playwright/test'), '@playwright/test instalado');
  TEMPLATE_FILES.forEach(relative => add(exists(relative), relative));
  const credentials = credentialsState();
  add(!!(credentials.url && credentials.user && credentials.hasPassword),
    'credenciais: url=' + (credentials.url || '-') + ' usuário=' + (credentials.user || '-') + ' senha=' + (credentials.hasPassword ? 'configurada' : 'ausente'));
  if (exists('tests/.auth/user.json')) {
    const hours = (Date.now() - fs.statSync(file('tests/.auth/user.json')).mtimeMs) / 36e5;
    add(hours < 8 ? true : null, 'sessão salva há ' + hours.toFixed(1) + ' h' + (hours < 8 ? '' : ' (pode ter expirado: rode auth)'));
  } else add(false, 'sessão não gravada (rode auth)');

  console.log(results.join('\n'));
  if (results.some(line => line.startsWith('[erro]'))) process.exitCode = 1;
}

function cmdStatus() {
  if (!isGitRepo()) throw new Error('Projeto sem repositório git próprio. Rode init.');
  const entries = changes(false);
  if (!entries.length) { console.log('Nenhuma alteração pendente de registro.'); return; }
  grouped(entries).forEach(group => {
    console.log(group.type.padEnd(9) + ' ' + group.key + '  (' + [...group.codes].join(', ') + ')');
    group.files.forEach(f => console.log('            ' + f));
  });
  if (entries.some(entry => classify(entry.path).type === 'entity')) {
    console.log('\nAtenção: salvar um .entity.json não publica; confirme que a entity alterada foi publicada antes de registrar.');
  }
}

function cmdSummary() {
  if (!isGitRepo()) throw new Error('Projeto sem repositório git próprio. Rode init.');
  const entries = changes(!!args.staged);
  if (!entries.length) { console.log(args.staged ? 'Nada em stage.' : 'Nenhuma alteração pendente.'); return; }
  const groups = grouped(entries);
  const resources = groups.filter(group => group.type !== 'teste' && group.type !== 'projeto');
  const tests = groups.filter(group => group.type === 'teste');
  const other = groups.filter(group => group.type === 'projeto');
  const lines = ['<resumo da alteração, no imperativo, até 72 caracteres>', '', '<por que: pedido/chamado e regra de negócio atendida>', ''];
  if (resources.length) {
    lines.push('Recursos:');
    resources.forEach(group => lines.push('- ' + group.type + ' ' + group.key + ' (' + [...group.codes].join(', ') + ')'));
  }
  if (tests.length) {
    lines.push('', 'Testes:');
    tests.forEach(group => lines.push('- ' + group.key + ' (' + [...group.codes].join(', ') + ')'));
  }
  if (other.length) {
    lines.push('', 'Projeto:');
    other.forEach(group => lines.push('- ' + group.key));
  }
  console.log(lines.join('\n'));
}

function cmdAuth() {
  const result = run('npx', ['playwright', 'test', '--project=setup'], { inherit: true });
  if (result.status !== 0) process.exitCode = result.status || 1;
}

const commands = { init: cmdInit, check: cmdCheck, status: cmdStatus, summary: cmdSummary, auth: cmdAuth };
const command = commands[args._[0]];
if (!command) {
  console.log('Uso: node project.js <init [--no-install] | check | status | summary [--staged] | auth> [--root <projeto>]');
  process.exitCode = args._[0] ? 1 : 0;
} else {
  try { command(); } catch (error) { console.error('Erro: ' + error.message); process.exitCode = 1; }
}

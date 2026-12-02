'use strict';

/*
 * Configuração do ambiente para os testes Playwright de um projeto inPaaS.
 * Gerado pela skill inpaas-project-tracking; pode ser ajustado no projeto.
 *
 * Ordem de leitura (o primeiro valor não vazio vence):
 *   1. variáveis PLATFORM_API_URL, PLATFORM_API_USER, PLATFORM_API_PASSWORD;
 *   2. constantes do start-local.js do projeto (platformApiUrl,
 *      platformApiUser, configuredApiPassword);
 *   3. atribuições $env:PLATFORM_API_* e $platformApiPassword do
 *      start-local.ps1.
 *
 * A senha nunca é gravada em testes, relatórios ou no repositório; os
 * arquivos start-local.* ficam no .gitignore.
 */

const fs = require('fs');
const path = require('path');

const projectRoot = path.resolve(__dirname, '..', '..');
const authFile = path.join(projectRoot, 'tests', '.auth', 'user.json');

function readText(file) {
  try { return fs.readFileSync(path.join(projectRoot, file), 'utf8'); } catch (ignore) { return ''; }
}

function firstMatch(text, pattern) {
  const match = text.match(pattern);
  return match ? match[1] : '';
}

function readPlatformConfig() {
  const js = readText('start-local.js');
  const ps1 = readText('start-local.ps1');
  const url = process.env.PLATFORM_API_URL ||
    firstMatch(js, /const\s+platformApiUrl\s*=\s*'([^']*)'/) ||
    firstMatch(ps1, /\$env:PLATFORM_API_URL\s*=\s*'([^']*)'/);
  const user = process.env.PLATFORM_API_USER ||
    firstMatch(js, /const\s+platformApiUser\s*=\s*'([^']*)'/) ||
    firstMatch(ps1, /\$env:PLATFORM_API_USER\s*=\s*'([^']*)'/);
  const password = process.env.PLATFORM_API_PASSWORD ||
    firstMatch(js, /const\s+configuredApiPassword\s*=\s*'([^']*)'/) ||
    firstMatch(ps1, /\$platformApiPassword\s*=\s*'([^']*)'/);
  return { url: url.replace(/\/+$/, ''), user, password };
}

const platform = readPlatformConfig();

/** Faz login pela tela padrão do Omni e espera sair da página de login. */
async function login(page, options) {
  options = options || {};
  const user = options.user || platform.user;
  const password = options.password || platform.password;
  if (!platform.url) throw new Error('URL do ambiente não encontrada (start-local.js ou PLATFORM_API_URL).');
  if (!user || !password) {
    throw new Error('Usuário ou senha não encontrados (start-local.js ou PLATFORM_API_USER/PLATFORM_API_PASSWORD).');
  }

  await page.goto('/');
  await page.locator('#login__username').fill(user);
  await page.locator('#login__password').fill(password);
  await page.locator('button[aria-label="login"]').click();

  const deadline = Date.now() + (options.timeout || 45000);
  while (Date.now() < deadline) {
    let state = null;
    try {
      state = await page.evaluate(() => {
        const html = document.documentElement;
        const visible = el => !!el && !!(el.offsetWidth || el.offsetHeight || el.getClientRects().length);
        const error = document.querySelector('.baseError');
        return {
          loginPage: html.classList.contains('login-page'),
          error: visible(error) ? error.innerText.trim() : '',
          mfa: visible(document.querySelector('#login__mfa'))
        };
      });
    } catch (ignore) {
      // Navegação em andamento: o contexto da página foi trocado.
    }
    if (state && !state.loginPage) return;
    if (state && state.error) throw new Error('Login recusado: ' + state.error);
    if (state && state.mfa) throw new Error('O usuário exige token MFA; use um usuário de testes sem MFA.');
    await page.waitForTimeout(500);
  }
  throw new Error('Tempo esgotado aguardando o login em ' + platform.url);
}

/**
 * Registra erros de console, exceções da página e respostas HTTP >= 500.
 * Uso: const errors = trackErrors(page); ...; expect(errors.list()).toEqual([]);
 */
function trackErrors(page, options) {
  options = options || {};
  const ignore = options.ignore || [];
  const list = [];
  const ignored = text => ignore.some(pattern => (pattern instanceof RegExp ? pattern.test(text) : text.includes(pattern)));
  const push = text => { if (!ignored(text)) list.push(text); };
  page.on('console', message => { if (message.type() === 'error') push('console: ' + message.text()); });
  page.on('pageerror', error => push('pageerror: ' + error.message));
  page.on('response', response => {
    if (response.status() >= 500) push('http ' + response.status() + ': ' + response.request().method() + ' ' + response.url());
  });
  return { list: () => list.slice() };
}

/** Abre um form tradicional da plataforma pela chave. */
async function openForm(page, key, query) {
  const search = query ? '?' + new URLSearchParams(query).toString() : '';
  await page.goto('/forms/' + key + search);
}

/** Abre uma tela Vue (form SFC) pela chave. */
async function openVueForm(page, key, query) {
  const search = query ? '?' + new URLSearchParams(query).toString() : '';
  await page.goto('/api/vue/render/form/' + key + search);
}

module.exports = { platform, authFile, login, trackErrors, openForm, openVueForm };

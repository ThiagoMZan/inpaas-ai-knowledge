'use strict';

// Login único: grava a sessão em tests/.auth/user.json, usada pelos testes e
// pelo Playwright MCP (--storage-state). Gerado pela skill inpaas-project-tracking.

const fs = require('fs');
const path = require('path');
const { test: setup } = require('@playwright/test');
const { login, authFile } = require('./support/platform');

setup('login no ambiente', async ({ page }) => {
  await login(page);
  fs.mkdirSync(path.dirname(authFile), { recursive: true });
  await page.context().storageState({ path: authFile });
});

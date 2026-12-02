'use strict';

// Configuração Playwright do projeto inPaaS. Gerado pela skill inpaas-project-tracking.

const { defineConfig, devices } = require('@playwright/test');
const { platform, authFile } = require('./tests/support/platform');

const viewport = { width: 1440, height: 900 };

module.exports = defineConfig({
  testDir: './tests',
  outputDir: './test-results',
  timeout: 60000,
  expect: { timeout: 15000 },
  // O ambiente é compartilhado e grava em banco: um teste por vez.
  fullyParallel: false,
  workers: 1,
  retries: 0,
  reporter: [['list'], ['html', { open: 'never', outputFolder: 'playwright-report' }]],
  use: {
    baseURL: platform.url,
    locale: 'pt-BR',
    timezoneId: 'America/Sao_Paulo',
    trace: 'retain-on-failure',
    screenshot: 'only-on-failure',
    video: 'retain-on-failure'
  },
  projects: [
    { name: 'setup', testMatch: /auth\.setup\.js$/, use: { viewport } },
    {
      name: 'chromium',
      testMatch: /\.spec\.js$/,
      dependencies: ['setup'],
      use: { ...devices['Desktop Chrome'], viewport, storageState: authFile }
    }
  ]
});

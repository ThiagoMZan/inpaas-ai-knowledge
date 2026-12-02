'use strict';

// Verificação mínima do setup: a sessão salva abre a plataforma sem voltar ao login.
// Gerado pela skill inpaas-project-tracking.

const { test, expect } = require('@playwright/test');

test('sessão autenticada abre a plataforma', async ({ page }) => {
  await page.goto('/');
  await expect(page.locator('html.login-page')).toHaveCount(0);
});

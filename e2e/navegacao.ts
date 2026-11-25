import type { Page } from '@playwright/test'

export async function abrirTela(page: Page, nome: string) {
  const menu = page.getByRole('button', { name: 'Abrir navegação' })
  await page.locator('#navegacao-principal').waitFor({ state: 'attached' })
  if (await menu.isVisible() && await menu.getAttribute('aria-expanded') === 'false') {
    await menu.click()
  }
  await page.getByRole('complementary', { name: 'Navegação principal' })
    .getByRole('link', { name: nome, exact: true }).click()
}

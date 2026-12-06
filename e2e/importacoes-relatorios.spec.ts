import { abrirTela } from './navegacao'
import { expect, test } from '@playwright/test'

async function entrar(page: import('@playwright/test').Page) {
  await page.goto('/entrar')
  await page.getByLabel('E-mail', { exact: true }).fill('filipe.lopes@email.com')
  await page.getByLabel('Senha', { exact: true }).fill('Ji@12345')
  await page.getByRole('button', { name: 'Entrar' }).click()
  await expect(page.getByRole('heading', { name: 'Visão geral' })).toBeVisible()
}

test.describe('importações e relatórios', () => {
  test('revisa uma planilha e consulta o relatório', async ({ page }) => {
    await entrar(page)
    await abrirTela(page, 'Importar transações')
    await page.getByLabel(/Selecionar arquivo/).setInputFiles({
      name: 'extrato.xlsx',
      mimeType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      buffer: Buffer.from('arquivo demonstrativo'),
    })
    await page.getByRole('button', { name: 'Analisar arquivo' }).click()
    await expect(page.getByText('Mercado importado')).toBeVisible()
    await page.getByRole('button', { name: 'Confirmar importação' }).click()
    await expect(page.getByRole('status')).toContainText('2 transações importadas')

    await abrirTela(page, 'Relatórios')
    await expect(page.getByRole('heading', { name: 'Relatórios' })).toBeVisible()
    await expect(page.getByText('Movimentação por categoria')).toBeVisible()
    await expect(page.getByRole('button', { name: 'PDF' })).toBeEnabled()
    await expect(page.getByRole('button', { name: 'XLSX' })).toBeEnabled()
  })

  test('aceita um extrato CSV', async ({ page }) => {
    await entrar(page)
    await abrirTela(page, 'Importar transações')
    await page.getByLabel(/Selecionar arquivo/).setInputFiles({ name: 'extrato.csv', mimeType: 'text/csv', buffer: Buffer.from('data,descricao,valor,tipo') })
    await page.getByRole('button', { name: 'Analisar arquivo' }).click()
    await expect(page.getByText('Mercado importado')).toBeVisible()
  })

  test('preserva nomes e valores completos do gráfico sem corte ou rolagem horizontal', async ({ page }) => {
    await entrar(page)
    await abrirTela(page, 'Relatórios')
    const painel = page.getByRole('heading', { name: 'Movimentação por categoria' }).locator('..').locator('..')
    const linha = painel.locator('article').first()
    await linha.evaluate((elemento) => {
      const rotulo = elemento.querySelector('div span')
      const valor = elemento.querySelector('div strong')
      if (rotulo) rotulo.textContent = 'Categoria sintética com nome deliberadamente muito longo para testar quebra responsiva · 1 registro(s)'
      if (valor) valor.textContent = 'R$ 123.456.789,01'
    })
    const rotulo = linha.locator('div span')
    const valor = linha.locator('div strong')
    await expect(rotulo).toContainText('Categoria sintética com nome deliberadamente muito longo')
    await expect(valor).toHaveText('R$ 123.456.789,01')
    const medidas = await linha.evaluate((elemento) => {
      const r = elemento.getBoundingClientRect()
      const nome = elemento.querySelector('div span')?.getBoundingClientRect()
      const preco = elemento.querySelector('div strong')?.getBoundingClientRect()
      return { larguraLinha: r.width, nomeDireita: nome?.right ?? 0, precoEsquerda: preco?.left ?? 0, corpoLargura: document.body.scrollWidth }
    })
    expect(medidas.nomeDireita).toBeLessThanOrEqual(medidas.precoEsquerda + 1)
    expect(medidas.corpoLargura).toBeLessThanOrEqual(page.viewportSize()?.width ?? 390)
    expect(medidas.larguraLinha).toBeGreaterThan(0)
  })
})

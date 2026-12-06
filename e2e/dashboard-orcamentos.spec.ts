import { abrirTela } from './navegacao'
import { expect, test } from '@playwright/test'

const EMAIL_DEMONSTRACAO = 'filipe.lopes@email.com'
const SENHA_DEMONSTRACAO = 'Ji@12345'
const NOME_GRAFICO = /^Evolução do saldo acumulado em /

async function entrar(page: import('@playwright/test').Page) {
  await page.goto('/entrar')
  await page.getByLabel('E-mail', { exact: true }).fill(EMAIL_DEMONSTRACAO)
  await page.getByLabel('Senha', { exact: true }).fill(SENHA_DEMONSTRACAO)
  await page.getByRole('button', { name: 'Entrar' }).click()
  await expect(page.getByRole('heading', { name: 'Visão geral' })).toBeVisible()
}

test.describe('dashboard e orçamentos da Sprint 4', () => {
  test('apresenta o resumo e gerencia um limite mensal', async ({ page }, testInfo) => {
    await page.clock.setFixedTime(new Date('2026-11-15T12:00:00'))
    await entrar(page)
    const resumo = page.getByRole('region', { name: /Resumo de/ })
    await expect(resumo.getByText('R$ 3.315,50')).toBeVisible()
    const painel = page.locator('section')
      .filter({ has: page.getByRole('heading', { name: 'Fluxo de caixa' }) })
    const grafico = painel.getByRole('img', { name: NOME_GRAFICO })
    await expect(grafico.locator('polyline')).toHaveCount(1)
    await expect(page.getByText('Supermercado Pão & Cia')).toBeVisible()
    await expect(page.getByText('100% das saídas')).toBeVisible()
    await testInfo.attach('fluxo-do-mes', { body: await painel.screenshot(), contentType: 'image/png' })

    await abrirTela(page, 'Orçamentos')
    await expect(page.getByRole('heading', { name: 'Orçamentos', exact: true })).toBeVisible()
    await expect(page.getByText('Atenção: 80% atingido')).toBeVisible()
    await page.getByRole('button', { name: 'Novo orçamento' }).click()
    let modal = page.getByRole('dialog', { name: 'Novo orçamento' })
    await modal.getByLabel('Categoria').selectOption({ label: 'Alimentação' })
    await modal.getByLabel('Limite mensal').fill('450,00')
    await modal.getByRole('button', { name: 'Criar orçamento' }).click()
    await expect(page.getByRole('status')).toContainText('Orçamento criado.')
    await expect(page.getByText('Alimentação')).toBeVisible()

    await page.getByRole('button', { name: 'Editar orçamento de Alimentação' }).click()
    modal = page.getByRole('dialog', { name: 'Editar orçamento' })
    await modal.getByLabel('Limite mensal').fill('500,00')
    await modal.getByRole('button', { name: 'Salvar alterações' }).click()
    await expect(page.getByRole('status')).toContainText('Orçamento atualizado.')

    await page.getByRole('button', { name: 'Excluir orçamento de Alimentação' }).click()
    modal = page.getByRole('dialog', { name: 'Excluir orçamento?' })
    await modal.getByRole('button', { name: 'Excluir orçamento' }).click()
    await expect(page.getByRole('status')).toContainText('Orçamento excluído.')
  })

  test('descreve o saldo acumulado e anuncia um período sem movimentações', async ({ page }, testInfo) => {
    await page.clock.setFixedTime(new Date('2026-11-01T12:00:00'))
    await entrar(page)

    const painel = page.locator('section')
      .filter({ has: page.getByRole('heading', { name: 'Fluxo de caixa' }) })
    const grafico = painel.getByRole('img', { name: NOME_GRAFICO })
    await expect(grafico).toHaveAccessibleName(/novembro de 2026/)
    await expect(grafico).toHaveAccessibleDescription(/01 de nov, R\$\s3\.315,50/)
    await expect(painel.getByText('Saldo acumulado por dia')).toBeVisible()
    await expect(grafico.locator('polyline')).toHaveCount(1)

    const limites = (await painel.boundingBox())!
    const linha = (await grafico.locator('polyline').boundingBox())!
    expect(linha.width).toBeGreaterThan(0)
    expect(linha.x).toBeGreaterThanOrEqual(limites.x)
    expect(linha.x + linha.width).toBeLessThanOrEqual(limites.x + limites.width + 1)
    await testInfo.attach('fluxo-dia-unico', { body: await painel.screenshot(), contentType: 'image/png' })

    const seletorMes = page.locator('label').filter({ hasText: 'Mês' }).locator('select')
    await seletorMes.selectOption({ label: 'Setembro' })
    await expect(painel.getByRole('status')).toContainText('Sem movimentações neste período')
    await expect(page.getByText('Nenhuma saída registrada no período.')).toBeVisible()
    await expect(grafico).toHaveCount(0)
  })
})

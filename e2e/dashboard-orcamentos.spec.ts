import { abrirTela } from './navegacao'
import { expect, test } from '@playwright/test'

const SENHA_DEMONSTRACAO = 'Ji@12345'
const NOME_GRAFICO = 'Evolução acumulada de entradas e saídas no mês'

async function entrar(page: import('@playwright/test').Page) {
  await page.goto('/entrar')
  await page.getByLabel('Senha').fill(SENHA_DEMONSTRACAO)
  await page.getByRole('button', { name: 'Entrar' }).click()
  await expect(page.getByRole('heading', { name: 'Visão geral' })).toBeVisible()
}

test.describe('dashboard e orçamentos da Sprint 4', () => {
  test('apresenta o resumo e gerencia um limite mensal', async ({ page }, testInfo) => {
    await page.clock.setFixedTime(new Date('2026-11-15T12:00:00'))
    await entrar(page)
    await expect(page.getByText('R$ 3.315,50')).toBeVisible()
    const grafico = page.getByRole('img', { name: NOME_GRAFICO })
    await expect(grafico.locator('polyline')).toHaveCount(2)
    await expect(page.getByText('Supermercado Pão & Cia')).toBeVisible()
    const painel = page.locator('section').filter({ has: page.getByRole('heading', { name: 'Fluxo do mês' }) })
    await expect(page.getByText('100% das saídas')).toBeVisible()
    await testInfo.attach('graficos-varios-dias', { body: await painel.locator('..').screenshot(), contentType: 'image/png' })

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

  test('mantém os pontos isolados legíveis e anuncia a ausência de movimentações', async ({ page }, testInfo) => {
    await page.clock.setFixedTime(new Date('2026-11-01T12:00:00'))
    await entrar(page)

    const painel = page.locator('section').filter({ has: page.getByRole('heading', { name: 'Fluxo do mês' }) })
    const grafico = painel.getByRole('img', { name: NOME_GRAFICO })
    await expect(grafico).toHaveAccessibleDescription(/01 de nov.*entradas acumuladas R\$\s3\.500,00.*saídas acumuladas R\$\s184,50/)
    await expect(painel.getByText('1 dia com registros')).toBeVisible()
    await expect(painel.getByText('01 de nov', { exact: true })).toHaveCount(1)
    const series = grafico.locator('polyline')
    await expect(series).toHaveCount(2)
    for (const serie of await series.all()) {
      await expect(serie).toHaveAttribute('points', /^\S+$/)
    }
    const limites = (await painel.boundingBox())!
    const marcadores = [grafico.locator('circle'), grafico.locator('rect')]
    for (const marcador of marcadores) {
      await expect(marcador).toBeVisible()
      const dimensoes = (await marcador.boundingBox())!
      expect(dimensoes.width).toBeGreaterThanOrEqual(6)
      expect(dimensoes.height).toBeGreaterThanOrEqual(6)
      expect(dimensoes.x).toBeGreaterThanOrEqual(limites.x)
      expect(dimensoes.x + dimensoes.width).toBeLessThanOrEqual(limites.x + limites.width)
      expect(dimensoes.y).toBeGreaterThanOrEqual(limites.y)
      expect(dimensoes.y + dimensoes.height).toBeLessThanOrEqual(limites.y + limites.height)
    }
    await testInfo.attach('fluxo-dia-unico', { body: await painel.screenshot(), contentType: 'image/png' })

    await page.getByLabel('Mês de referência').fill('2026-09')
    await expect(painel.getByRole('status')).toContainText('Registre uma entrada ou saída neste mês.')
    await expect(page.getByText('Nenhuma saída registrada no período.')).toBeVisible()
    await expect(grafico).toHaveCount(0)
  })
})

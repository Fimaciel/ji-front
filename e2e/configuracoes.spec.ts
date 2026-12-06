import { abrirTela } from './navegacao'
import { expect, test } from '@playwright/test'

const EMAIL_DEMONSTRACAO = 'filipe.lopes@email.com'
const SENHA_DEMONSTRACAO = 'Ji@12345'

async function entrar(page: import('@playwright/test').Page) {
  await page.goto('/entrar')
  await page.getByLabel('E-mail', { exact: true }).fill(EMAIL_DEMONSTRACAO)
  await page.getByLabel('Senha', { exact: true }).fill(SENHA_DEMONSTRACAO)
  await page.getByRole('button', { name: 'Entrar' }).click()
  await abrirTela(page, 'Configurações')
  await expect(page.getByRole('heading', { name: 'Configurações', exact: true })).toBeVisible()
}

test.describe('configurações da Sprint 2', () => {
  test('edita perfil, configura salário, tema e restaura o padrão', async ({ page }) => {
    await entrar(page)

    await page.getByLabel('Nome', { exact: true }).fill('Filipe atualizado')
    await page.getByLabel('Senha atual').fill(SENHA_DEMONSTRACAO)
    await page.getByRole('button', { name: 'Salvar perfil' }).click()
    await expect(page.getByRole('status')).toContainText('Perfil atualizado.')

    await page.getByLabel('Salário mensal').fill('528045')
    await page.getByLabel('Ativar notificações por e-mail').uncheck()
    await page.getByRole('button', { name: 'Revisar e salvar' }).click()
    const modalSalvar = page.getByRole('dialog', { name: 'Salvar configurações?' })
    await expect(modalSalvar).toContainText('R$ 5.280,45')
    await modalSalvar.getByRole('button', { name: 'Salvar configurações' }).click()
    await expect(page.getByRole('status')).toContainText('Configurações financeiras salvas.')

    await page.getByRole('radio', { name: /Escuro/ }).click()
    await expect(page.locator('html')).toHaveAttribute('data-tema', 'escuro')
    await page.getByRole('button', { name: 'Restaurar padrão' }).click()
    const modalRestaurar = page.getByRole('dialog', { name: 'Restaurar configurações?' })
    await modalRestaurar.getByRole('button', { name: 'Restaurar padrão' }).click()
    await expect(page.getByLabel('Salário mensal')).toHaveValue('0,00')
  })

  test('mantém o encerramento bloqueado até digitar EXCLUIR', async ({ page }) => {
    await entrar(page)

    await page.getByRole('button', { name: 'Encerrar conta' }).click()
    const modal = page.getByRole('dialog', { name: 'Encerrar sua conta?' })
    await expect(modal).toContainText('dados serão preservados, não removidos')
    await expect(modal).toContainText('Convites pendentes enviados por você e recebidos por você também serão cancelados.')
    await expect(modal.getByRole('button', { name: 'Encerrar conta' })).toBeDisabled()
    await modal.getByLabel('Digite EXCLUIR para confirmar').fill('EXCLUIR')
    await modal.getByRole('button', { name: 'Encerrar conta' }).click()

    await expect(page).toHaveURL(/\/entrar$/)
    await expect(page.getByRole('status')).toContainText('Conta encerrada')
    const chavesJi = await page.evaluate(() => [
      ...Object.keys(localStorage),
      ...Object.keys(sessionStorage),
    ].filter((chave) => chave.startsWith('ji:')))
    expect(chavesJi).toEqual([])
  })

  test('orienta a transferir a administração quando é o único administrador', async ({ page }) => {
    await page.goto('/entrar')
    await page.getByLabel('E-mail', { exact: true }).fill(EMAIL_DEMONSTRACAO)
    await page.getByLabel('Senha', { exact: true }).fill(SENHA_DEMONSTRACAO)
    await page.getByRole('button', { name: 'Entrar' }).click()
    await abrirTela(page, 'Contextos')
    await page.getByRole('button', { name: 'Novo contexto' }).click()
    await page.getByLabel('Nome do contexto').fill('Contexto sem sucessor')
    await page.getByRole('button', { name: 'Criar contexto' }).click()
    await expect(page.getByRole('region', { name: 'Contextos cadastrados' }).getByText('Contexto sem sucessor')).toBeVisible()
    await abrirTela(page, 'Configurações')

    await page.getByRole('button', { name: 'Encerrar conta' }).click()
    const modal = page.getByRole('dialog', { name: 'Encerrar sua conta?' })
    await modal.getByLabel('Digite EXCLUIR para confirmar').fill('EXCLUIR')
    await modal.getByRole('button', { name: 'Encerrar conta' }).click()

    await expect(page.getByRole('alert')).toContainText('Você é o último administrador')
    await expect(page.getByRole('link', { name: 'Colaboração' })).toHaveAttribute('href', '/app/colaboracao')
    await expect(modal).toBeVisible()
  })

  test('exporta os dados do titular com arquivo JSON e mensagem de sucesso', async ({ page }) => {
    await entrar(page)
    await expect(page.getByRole('heading', { name: 'Privacidade e dados' })).toBeVisible()
    await expect(page.getByText(/Dados de outros titulares não são incluídos/)).toBeVisible()
    const download = page.waitForEvent('download')
    await page.getByRole('button', { name: 'Baixar meus dados' }).click()
    const arquivo = await download
    expect(arquivo.suggestedFilename()).toMatch(/^exportacao-dados-ji-\d{4}-\d{2}-\d{2}\.json$/)
    await expect(page.getByRole('status')).toContainText('Sua exportação de dados foi baixada.')
  })
})

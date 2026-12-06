import { abrirTela } from './navegacao'
import { expect, test } from '@playwright/test'

test.use({ trace: 'off', video: 'off', screenshot: 'off' })

const EMAIL_DEMONSTRACAO = 'filipe.lopes@email.com'
const SENHA_DEMONSTRACAO = 'Ji@12345'

async function entrar(page: import('@playwright/test').Page) {
  await page.goto('/entrar')
  await page.getByLabel('E-mail', { exact: true }).fill(EMAIL_DEMONSTRACAO)
  await page.getByLabel('Senha', { exact: true }).fill(SENHA_DEMONSTRACAO)
  await page.getByRole('button', { name: 'Entrar' }).click()
  await expect(page.getByRole('heading', { name: 'Visão geral' })).toBeVisible()
}

async function abrirConvite(page: import('@playwright/test').Page, identificador: string) {
  try {
    await page.goto(`/convite/${identificador}`)
  } catch {
    throw new Error('Não foi possível abrir o link sintético do convite.')
  }
  await page.evaluate(() => window.history.replaceState(window.history.state, '', '/convite/[TOKEN]'))
}

test.describe('contextos e convites da Sprint 5', () => {
  test('cria, seleciona e acessa convite por link', async ({ page }) => {
    await entrar(page)
    await abrirTela(page, 'Contextos')
    await page.getByRole('button', { name: 'Novo contexto' }).click()
    await page.getByLabel('Nome do contexto').fill('Casa compartilhada')
    await page.getByRole('button', { name: 'Criar contexto' }).click()
    await expect(page.getByText('Casa compartilhada').last()).toBeVisible()

    await page.getByLabel('Abrir menu do usuário').click()
    await page.getByRole('button', { name: 'Sair' }).click()
    await page.getByLabel('E-mail', { exact: true }).fill(EMAIL_DEMONSTRACAO)
    await page.getByLabel('Senha', { exact: true }).fill(SENHA_DEMONSTRACAO)
    await page.getByRole('button', { name: 'Entrar' }).click()
    await expect(page.getByRole('button', { name: 'Entrar' })).toBeEnabled({ timeout: 10_000 })
    await expect(page.getByRole('heading', { name: 'Onde você quer entrar?' })).toBeVisible()
    await page.getByText('Casa compartilhada').click()
    await page.getByRole('button', { name: 'Continuar' }).click()
    await expect(page.getByLabel('Contexto ativo')).toContainText('Casa compartilhada')

    await abrirConvite(page, 'convite-demonstracao')
    await expect(page.getByRole('heading', { name: 'Família Oliveira', exact: true })).toBeVisible()
    await expect(page.getByRole('button', { name: 'Aceitar convite' })).toBeVisible()
  })
})

test.describe('fluxo de convite por link', () => {
  test('conta existente entra pelo convite, aceita e lista o contexto', async ({ page }) => {
    await abrirConvite(page, 'convite-demonstracao')
    await page.getByRole('link', { name: 'Entrar para responder' }).click()
    await page.getByLabel('E-mail', { exact: true }).fill(EMAIL_DEMONSTRACAO)
    await page.getByLabel('Senha', { exact: true }).fill(SENHA_DEMONSTRACAO)
    await page.getByRole('button', { name: 'Entrar' }).click()
    await expect(page.getByRole('heading', { name: 'Família Oliveira', exact: true })).toBeVisible()
    const aceitar = page.getByRole('button', { name: 'Aceitar convite' })
    if (await aceitar.isVisible()) {
      await aceitar.click()
      await expect(page).toHaveURL(/\/app\/contextos$/)
    } else {
      await expect(page.getByText(/não está mais disponível/i)).toBeVisible()
    }
    await expect(page.getByRole('region', { name: 'Contextos cadastrados' }).getByText('Família Oliveira')).toBeVisible()
  })

  test('destinatária sintética cria conta, entra e aceita o convite', async ({ page }) => {
    await abrirConvite(page, 'convite-cadastro')
    await page.getByRole('link', { name: 'Entrar para responder' }).click()
    await page.getByRole('link', { name: 'Criar conta' }).click()
    await page.getByLabel('Nome', { exact: true }).fill('Convidada')
    await page.getByLabel('Sobrenome', { exact: true }).fill('Sintética')
    await page.getByLabel('E-mail', { exact: true }).fill('cadastro.convite@example.test')
    await page.getByLabel('Confirmar e-mail').fill('cadastro.convite@example.test')
    await page.getByLabel('Senha', { exact: true }).fill('SenhaConvite9')
    await page.getByLabel('Confirmar senha').fill('SenhaConvite9')
    await page.getByLabel(/Li e aceito/).check()
    await page.getByRole('button', { name: 'Criar conta' }).click()
    await expect(page.getByRole('status')).toContainText('Conta criada.')
    await page.getByLabel('E-mail', { exact: true }).fill('cadastro.convite@example.test')
    await page.getByLabel('Senha', { exact: true }).fill('SenhaConvite9')
    await page.getByRole('button', { name: 'Entrar' }).click()
    await expect(page.getByRole('heading', { name: 'Família Cadastro' })).toBeVisible()
    await page.getByRole('button', { name: 'Aceitar convite' }).click()
    await expect(page).toHaveURL(/\/app\/contextos$/)
    await expect(page.getByRole('region', { name: 'Contextos cadastrados' }).getByText('Família Cadastro')).toBeVisible()
  })

  test('recusa aceitar um convite quando a conta tem outro e-mail destinatário', async ({ page }) => {
    await abrirConvite(page, 'convite-divergente')
    await page.getByRole('link', { name: 'Entrar para responder' }).click()
    await page.getByRole('link', { name: 'Criar conta' }).click()
    await page.getByLabel('Nome', { exact: true }).fill('Conta')
    await page.getByLabel('Sobrenome', { exact: true }).fill('Divergente')
    await page.getByLabel('E-mail', { exact: true }).fill('divergente.e2e@example.test')
    await page.getByLabel('Confirmar e-mail').fill('divergente.e2e@example.test')
    await page.getByLabel('Senha', { exact: true }).fill('SenhaDivergente9')
    await page.getByLabel('Confirmar senha').fill('SenhaDivergente9')
    await page.getByLabel(/Li e aceito/).check()
    await page.getByRole('button', { name: 'Criar conta' }).click()
    await expect(page.getByRole('status')).toContainText('Conta criada.')
    await page.getByLabel('E-mail', { exact: true }).fill('divergente.e2e@example.test')
    await page.getByLabel('Senha', { exact: true }).fill('SenhaDivergente9')
    await page.getByRole('button', { name: 'Entrar' }).click()
    await expect(page.getByRole('heading', { name: 'Família Divergente', exact: true })).toBeVisible()
    await page.getByRole('button', { name: 'Aceitar convite' }).click()
    await expect(page.getByText(/Use a conta cujo e-mail recebeu o link/i)).toBeVisible()
    await expect(page.getByText('Convite aceito com sucesso.')).not.toBeVisible()
  })

})

test.describe('seletor de contexto no cabeçalho', () => {
  test('mantém o nome e o papel separados do chevron em desktop e mobile', async ({ page }, testInfo) => {
    await entrar(page)
    await abrirTela(page, 'Contextos')
    await page.getByRole('button', { name: 'Novo contexto' }).click()
    const nomeLongo = 'Casa compartilhada com nome longo para conferir o espaço do indicador visual'
    await page.getByLabel('Nome do contexto').fill(nomeLongo)
    await page.getByRole('button', { name: 'Criar contexto' }).click()
    await page.getByRole('button', { name: 'Selecionar' }).click()
    await expect(page.getByLabel('Contexto ativo')).toContainText(nomeLongo)

    await abrirTela(page, 'Visão geral')
    const seletor = page.locator('summary[aria-label="Contexto ativo"]')
    for (const viewport of [{ width: 1440, height: 900 }, { width: 390, height: 844 }]) {
      await page.setViewportSize(viewport)
      await expect(seletor).toBeVisible()
      const verificacao = await seletor.evaluate((summary) => {
        const seta = summary.querySelector('svg')!.getBoundingClientRect()
        const textos = [...summary.querySelectorAll('span, small')].map((elemento) => {
          const caixa = elemento.getBoundingClientRect()
          const faixa = document.createRange()
          const fragmentos: Array<{ esquerda: number; direita: number }> = []
          const walker = document.createTreeWalker(elemento, NodeFilter.SHOW_TEXT)
          let caracteresVisiveis = 0
          while (walker.nextNode()) {
            const texto = walker.currentNode
            for (let indice = 0; indice < texto.textContent!.length; indice += 1) {
              faixa.setStart(texto, indice)
              faixa.setEnd(texto, indice + 1)
              let visivel = false
              for (const retangulo of [...faixa.getClientRects()]) {
                if (retangulo.width === 0 || retangulo.height === 0
                  || retangulo.right <= caixa.left || retangulo.left >= caixa.right
                  || retangulo.bottom <= caixa.top || retangulo.top >= caixa.bottom) continue
                visivel = true
                fragmentos.push({
                  esquerda: Math.max(retangulo.left, caixa.left),
                  direita: Math.min(retangulo.right, caixa.right),
                })
              }
              if (visivel && !/\s/.test(texto.textContent![indice])) caracteresVisiveis += 1
            }
          }
          const caracteresNecessarios = [...elemento.textContent!].filter((caractere) => !/\s/.test(caractere)).length
          return { rotulo: elemento.tagName, fragmentos, caracteresVisiveis, caracteresNecessarios }
        })
        return { setaEsquerda: seta.left, textos }
      })

      expect(verificacao.textos.every(({ fragmentos }) => fragmentos.length > 0)).toBe(true)
      for (const texto of verificacao.textos) {
        if (texto.rotulo === 'SMALL') expect(texto.caracteresVisiveis).toBe(texto.caracteresNecessarios)
        const bordaDireitaTexto = Math.max(...texto.fragmentos.map(({ direita }) => direita))
        expect(bordaDireitaTexto).toBeLessThanOrEqual(verificacao.setaEsquerda - 4)
      }
      await expect(seletor).toHaveAccessibleDescription(`${nomeLongo}, compartilhado, papel administrador`)
      await testInfo.attach(`seletor-contexto-${viewport.width}px`, {
        body: await seletor.locator('xpath=ancestor::header[1]').screenshot(),
        contentType: 'image/png',
      })
    }
  })
})

test.describe('colaboração da Sprint 6', () => {
  test('gerencia convite e dependente no contexto compartilhado', async ({ page }) => {
    await entrar(page)
    await abrirTela(page, 'Contextos')
    await page.getByRole('button', { name: 'Novo contexto' }).click()
    await page.getByLabel('Nome do contexto').fill('Casa em conjunto')
    await page.getByRole('button', { name: 'Criar contexto' }).click()
    await page.getByRole('button', { name: 'Selecionar' }).click()
    await abrirTela(page, 'Equipe do contexto')

    await expect(page.getByText('Filipe Maciel Lopes (você)')).toBeVisible()
    await page.getByRole('tab', { name: 'Convites enviados' }).click()
    await page.getByLabel('E-mail', { exact: true }).fill('colaborador@email.com')
    await page.getByRole('button', { name: 'Enviar convite' }).click()
    await expect(page.getByText('Convite enviado com validade de sete dias.')).toBeVisible()

    await page.getByRole('tab', { name: 'Dependentes' }).click()
    await page.getByLabel('Nome').fill('Ana Maciel')
    await page.getByLabel('Data de nascimento').fill('2015-04-10')
    await page.getByRole('button', { name: 'Cadastrar dependente' }).click()
    await expect(page.getByText('Dependente cadastrado.')).toBeVisible()
    await expect(page.getByText('Ana Maciel')).toBeVisible()
  })
})

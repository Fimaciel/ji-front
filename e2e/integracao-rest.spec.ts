import { abrirTela } from './navegacao'
import { expect, test, type APIRequestContext } from '@playwright/test'

const executarIntegrado = process.env.E2E_REST === 'true'
const urlApi = process.env.VITE_API_URL ?? 'http://127.0.0.1:8080'
const urlFrontend = process.env.PLAYWRIGHT_FRONTEND_URL ?? 'http://localhost:5173'
const urlMailpit = process.env.MAILPIT_URL ?? 'http://127.0.0.1:8025'

test.use({ trace: 'off', video: 'off', screenshot: 'off' })

async function aguardarTokenEmail(request: APIRequestContext, email: string) {
  await expect.poll(async () => {
    const resposta = await request.get(`${urlMailpit}/api/v1/messages`)
    if (!resposta.ok()) return ''
    const dados = await resposta.json() as {
      messages?: Array<{ ID: string; To?: Array<{ Address?: string }> }>
    }
    return dados.messages?.find((mensagem) =>
      mensagem.To?.some((destinatario) => destinatario.Address === email),
    )?.ID ?? ''
  }, { timeout: 15_000 }).not.toBe('')

  const lista = await (await request.get(`${urlMailpit}/api/v1/messages`)).json() as {
    messages: Array<{ ID: string; To?: Array<{ Address?: string }> }>
  }
  const id = lista.messages.find((mensagem) =>
    mensagem.To?.some((destinatario) => destinatario.Address === email),
  )?.ID
  if (!id) throw new Error('Mensagem de recuperação não encontrada no Mailpit.')
  const mensagem = await (await request.get(`${urlMailpit}/api/v1/message/${id}`)).json() as {
    Text?: string
    HTML?: string
  }
  const conteudo = `${mensagem.Text ?? ''}\n${mensagem.HTML ?? ''}`
  const correspondencia = conteudo.match(/token=([^\s"'<>]+)/)
  if (!correspondencia) throw new Error('Token de recuperação não encontrado na mensagem.')
  return decodeURIComponent(correspondencia[1])
}

async function cadastrarContaApi(request: APIRequestContext, email: string, senha: string) {
  const resposta = await request.post(`${urlApi}/api/v1/auth/cadastro`, {
    data: { nome: 'Pessoa', sobrenome: 'Integrada', email, senha },
  })
  expect(resposta.status()).toBe(201)
}

async function entrarContaApi(request: APIRequestContext, email: string, senha: string) {
  const resposta = await request.post(`${urlApi}/api/v1/auth/login`, { data: { email, senha } })
  expect(resposta.status()).toBe(200)
  const dados = await resposta.json() as { tokenAcesso: string }
  return dados.tokenAcesso
}

async function aguardarLinkConvite(request: APIRequestContext, email: string) {
  await expect.poll(async () => {
    const resposta = await request.get(`${urlMailpit}/api/v1/messages`)
    if (!resposta.ok()) return false
    const dados = await resposta.json() as { messages?: Array<{ To?: Array<{ Address?: string }> }> }
    return Boolean(dados.messages?.some((mensagem) =>
      mensagem.To?.some((destinatario) => destinatario.Address?.toLowerCase() === email.toLowerCase()),
    ))
  }, { timeout: 15_000 }).toBe(true)

  const lista = await (await request.get(`${urlMailpit}/api/v1/messages`)).json() as {
    messages: Array<{ ID: string; To?: Array<{ Address?: string }> }>
  }
  const id = lista.messages.find((mensagem) =>
    mensagem.To?.some((destinatario) => destinatario.Address?.toLowerCase() === email.toLowerCase()),
  )?.ID
  if (!id) throw new Error('Mensagem de convite não encontrada no Mailpit.')
  const mensagem = await (await request.get(`${urlMailpit}/api/v1/message/${id}`)).json() as {
    Text?: string
    HTML?: string
  }
  const link = `${mensagem.Text ?? ''}\n${mensagem.HTML ?? ''}`
    .match(/https?:\/\/[^\s"'<>]*\/convite\/[^\s"'<>]+/)?.[0]
  if (!link) throw new Error('Link de convite não encontrado na mensagem.')
  const urlRecebida = new URL(link)
  const urlEsperada = new URL(urlFrontend)
  const token = urlRecebida.pathname.match(/^\/convite\/([^/]+)\/?$/)?.[1]
  if (urlRecebida.origin !== urlEsperada.origin || !token) {
    throw new Error('O link de convite não aponta para a origem local esperada.')
  }
  return new URL(`/convite/${encodeURIComponent(decodeURIComponent(token))}`, urlEsperada).toString()
}

test.describe('fluxo REST integrado com back-end e Mailpit', () => {
  test.skip(!executarIntegrado, 'Execute com E2E_REST=true e o ambiente Docker ativo.')

  test('cadastra, configura a conta e valida recuperação por e-mail', async ({ page, request }, testInfo) => {
    const sufixo = `${testInfo.project.name.replace(/\W/g, '-')}-${Date.now()}`
    const email = `e2e-${sufixo}@example.com`
    const senha = 'SenhaSegura123'

    await page.goto('/cadastro')
    await page.getByLabel('Nome', { exact: true }).fill('Pessoa')
    await page.getByLabel('Sobrenome', { exact: true }).fill('E2E')
    await page.getByLabel('E-mail', { exact: true }).fill(email)
    await page.getByLabel('Confirmar e-mail').fill(email)
    await page.getByLabel('Senha', { exact: true }).fill(senha)
    await page.getByLabel('Confirmar senha').fill(senha)
    await page.getByRole('checkbox', { name: /Li e aceito os/i }).check()
    await page.getByRole('button', { name: 'Criar conta' }).click()
    await expect(page.getByRole('heading', { name: 'Entrar na sua conta' })).toBeVisible()
    await page.getByLabel('E-mail', { exact: true }).fill(email)
    await page.getByLabel('Senha', { exact: true }).fill(senha)
    await page.getByRole('button', { name: 'Entrar' }).click()
    await abrirTela(page, 'Configurações')

    await page.getByLabel('Salário mensal').fill('725050')
    await page.getByRole('button', { name: 'Revisar e salvar' }).click()
    await page.getByRole('dialog').getByRole('button', { name: 'Salvar configurações' }).click()
    await expect(page.getByRole('status')).toContainText('Configurações financeiras salvas.')

    const respostaExportacao = page.waitForResponse((resposta) => resposta.url().includes('/api/v1/usuarios/me/exportacao'))
    const download = page.waitForEvent('download')
    await page.getByRole('button', { name: 'Baixar meus dados' }).click()
    const [resposta, arquivo] = await Promise.all([respostaExportacao, download])
    expect(resposta.status()).toBe(200)
    expect(resposta.headers()['content-type']).toContain('application/json')
    expect(resposta.headers()['content-disposition']).toMatch(/filename=.*\.json/i)
    expect(arquivo.suggestedFilename()).toMatch(/^exportacao-dados-ji-\d{4}-\d{2}-\d{2}\.json$/)
    await expect(page.getByRole('status')).toContainText('Sua exportação de dados foi baixada.')

    await page.getByRole('radio', { name: /Escuro/ }).click()
    await expect(page.locator('html')).toHaveAttribute('data-tema', 'escuro')

    const categoria = `Cursos ${Date.now()}`
    await abrirTela(page, 'Categorias')
    await page.getByRole('button', { name: 'Nova categoria' }).click()
    let modal = page.getByRole('dialog', { name: 'Nova categoria' })
    await modal.getByLabel('Nome').fill(categoria)
    await modal.getByRole('button', { name: 'Criar categoria' }).click()
    await expect(page.getByText(categoria, { exact: true })).toBeVisible()

    await abrirTela(page, 'Transações')
    await page.getByRole('button', { name: 'Nova transação' }).click()
    modal = page.getByRole('dialog', { name: 'Nova transação' })
    await modal.getByLabel('Valor').fill('120,50')
    await modal.getByLabel('Categoria').selectOption({ label: categoria })
    await modal.getByLabel('Descrição').fill('Curso integrado')
    await modal.getByRole('button', { name: 'Salvar transação' }).click()
    await expect(page.getByText('Curso integrado', { exact: true })).toBeVisible()

    await abrirTela(page, 'Orçamentos')
    await page.getByRole('button', { name: 'Novo orçamento' }).click()
    modal = page.getByRole('dialog', { name: 'Novo orçamento' })
    await modal.getByLabel('Categoria').selectOption({ label: categoria })
    await modal.getByLabel('Limite mensal').fill('100,00')
    await modal.getByRole('button', { name: 'Criar orçamento' }).click()
    await expect(page.getByText('Limite excedido')).toBeVisible()

    await abrirTela(page, 'Visão geral')
    await expect(page.getByText('Curso integrado', { exact: true })).toBeVisible()
    await expect(page.getByText('R$ 120,50').last()).toBeVisible()

    await page.getByLabel('Abrir menu do usuário').click()
    await page.getByRole('button', { name: 'Sair' }).click()
    await page.goto('/recuperar-senha')
    await page.getByLabel('E-mail', { exact: true }).fill(email)
    await page.getByRole('button', { name: 'Enviar link de recuperação' }).click()
    await expect(page.getByRole('heading', { name: 'Link enviado' })).toBeVisible()

    const token = await aguardarTokenEmail(request, email)
    try {
      await page.goto(`/redefinir-senha?token=${encodeURIComponent(token)}`)
    } catch {
      throw new Error('Não foi possível abrir o formulário de redefinição de senha.')
    }
    await page.evaluate(() => window.history.replaceState(window.history.state, '', '/redefinir-senha?token=[TOKEN]'))
    await expect(page.getByRole('heading', { name: 'Defina uma nova senha' })).toBeVisible()
  })

  test('retorna ao convite real após autenticação e seleção de contexto', async ({ page, request }, testInfo) => {
    const sufixo = `${testInfo.project.name.replace(/\W/g, '-')}-${Date.now()}`
    const senha = 'SenhaSegura123'
    const emailResponsavel = `responsavel-${sufixo}@example.com`
    const emailConvidada = `convidada-${sufixo}@example.com`
    const nomeContexto = `Contexto convidado ${sufixo}`

    await cadastrarContaApi(request, emailResponsavel, senha)
    await cadastrarContaApi(request, emailConvidada, senha)
    const tokenResponsavel = await entrarContaApi(request, emailResponsavel, senha)
    const tokenConvidada = await entrarContaApi(request, emailConvidada, senha)
    const cabecalhoResponsavel = { Authorization: `Bearer ${tokenResponsavel}` }
    const cabecalhoConvidada = { Authorization: `Bearer ${tokenConvidada}` }
    const contextoResponsavel = await (await request.post(`${urlApi}/api/v1/contextos`, {
      headers: cabecalhoResponsavel,
      data: { nome: nomeContexto },
    })).json() as { id: number }
    await request.put(`${urlApi}/api/v1/contextos/ativo`, {
      headers: cabecalhoResponsavel,
      data: { contextoId: contextoResponsavel.id },
    })
    await request.post(`${urlApi}/api/v1/contextos`, {
      headers: cabecalhoConvidada,
      data: { nome: `Contexto próprio ${sufixo}` },
    })
    const respostaConvite = await request.post(`${urlApi}/api/v1/contextos/ativo/convites`, {
      headers: cabecalhoResponsavel,
      data: { email: emailConvidada },
    })
    expect(respostaConvite.status()).toBe(201)
    const link = await aguardarLinkConvite(request, emailConvidada)

    try {
      await page.goto(link)
    } catch {
      throw new Error('Não foi possível abrir o convite recebido por e-mail.')
    }
    await page.evaluate(() => window.history.replaceState(window.history.state, '', '/convite/[TOKEN]'))
    await expect(page.getByRole('heading', { name: nomeContexto })).toBeVisible()
    await page.getByRole('link', { name: 'Entrar para responder' }).click()
    await page.getByLabel('E-mail', { exact: true }).fill(emailConvidada)
    await page.getByLabel('Senha', { exact: true }).fill(senha)
    await page.getByRole('button', { name: 'Entrar' }).click()
    await expect(page.getByRole('heading', { name: 'Onde você quer entrar?' })).toBeVisible()
    await page.getByRole('radio').first().check()
    await page.getByRole('button', { name: 'Continuar' }).click()
    await expect(page.getByRole('heading', { name: nomeContexto })).toBeVisible()
    const retornouAoConvite = await page.evaluate(() => window.location.pathname.startsWith('/convite/'))
    expect(retornouAoConvite).toBe(true)
    await page.evaluate(() => window.history.replaceState(window.history.state, '', '/convite/[TOKEN]'))
    const respostaAceite = page.waitForResponse((resposta) =>
      /\/api\/v1\/convites\/\d+\/aceite$/.test(resposta.url()) && resposta.request().method() === 'POST',
    )
    await page.getByRole('button', { name: 'Aceitar convite' }).click()
    expect((await respostaAceite).status()).toBe(200)
    await expect.poll(async () => page.evaluate(() => window.location.pathname === '/app/contextos')).toBe(true)
    await expect(page.getByRole('region', { name: 'Contextos cadastrados' }).getByText(nomeContexto)).toBeVisible()
  })

  test('apresenta o conflito real de encerramento para o único administrador', async ({ page, request }, testInfo) => {
    const sufixo = `${testInfo.project.name.replace(/\W/g, '-')}-${Date.now()}`
    const email = `ultimo-admin-${sufixo}@example.com`
    const senha = 'SenhaSegura123'
    await cadastrarContaApi(request, email, senha)
    const token = await entrarContaApi(request, email, senha)
    const contexto = await request.post(`${urlApi}/api/v1/contextos`, {
      headers: { Authorization: `Bearer ${token}` },
      data: { nome: `Contexto sem sucessor ${sufixo}` },
    })
    expect(contexto.status()).toBe(201)

    await page.goto('/entrar')
    await page.getByLabel('E-mail', { exact: true }).fill(email)
    await page.getByLabel('Senha', { exact: true }).fill(senha)
    await page.getByRole('button', { name: 'Entrar' }).click()
    await expect(page.getByRole('heading', { name: 'Onde você quer entrar?' })).toBeVisible()
    await page.getByRole('radio').first().check()
    await page.getByRole('button', { name: 'Continuar' }).click()
    await abrirTela(page, 'Configurações')
    await page.getByRole('button', { name: 'Encerrar conta' }).click()
    const modal = page.getByRole('dialog', { name: 'Encerrar sua conta?' })
    await modal.getByLabel('Digite EXCLUIR para confirmar').fill('EXCLUIR')
    const conflito = page.waitForResponse((resposta) =>
      resposta.url().endsWith('/api/v1/usuarios/me') && resposta.request().method() === 'DELETE',
    )
    await modal.getByRole('button', { name: 'Encerrar conta' }).click()
    const resposta = await conflito
    expect(resposta.status()).toBe(409)
    await expect(page.getByRole('alert')).toContainText('Você é o último administrador')
    await expect(page.getByRole('link', { name: 'Colaboração' })).toHaveAttribute('href', '/app/colaboracao')
    await expect(modal).toBeVisible()
  })
})

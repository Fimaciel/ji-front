import { chromium } from '@playwright/test'
import { mkdir, writeFile } from 'node:fs/promises'
import { createHash } from 'node:crypto'
import { execFileSync } from 'node:child_process'
import path from 'node:path'

const raiz = process.cwd()
const runDir = path.join(raiz, '.agentflow/runs/dashboard-figma')
const fase = process.env.DASHBOARD_FASE ?? 'base'
if (!/^[a-z0-9-]+$/.test(fase)) throw new Error('DASHBOARD_FASE deve conter apenas letras minúsculas, números e hífens.')
const evidenciasDir = path.join(runDir, fase)
const origem = process.env.DASHBOARD_URL ?? 'http://127.0.0.1:4183'
const repeticoes = Number(process.env.DASHBOARD_REPETICOES ?? 5)
const dataFixa = '2026-11-25T12:00:00.000Z'
const viewports = [
  { nome: 'desktop', width: 1440, height: 900, deviceScaleFactor: 1 },
  { nome: 'mobile', width: 390, height: 844, deviceScaleFactor: 1 },
]
const sessionStorageKey = 'ji:sessao:v1'
const sessaoSintetica = {
  versao: 1,
  sessao: {
    token: 'sessao-mock-usuario-demonstracao',
    expiraEm: '2026-12-02T12:00:00.000Z',
    usuario: {
      id: 'usuario-demonstracao',
      nome: 'Filipe',
      sobrenome: 'Maciel Lopes',
      nomeCompleto: 'Filipe Maciel Lopes',
      email: 'filipe.lopes@email.com',
    },
    contextoAtivo: {
      id: 'contexto-pessoal-usuario-demonstracao',
      nome: 'Pessoal',
      tipo: 'PESSOAL',
      papel: 'ADMINISTRADOR',
    },
    contextos: [{
      id: 'contexto-pessoal-usuario-demonstracao',
      nome: 'Pessoal',
      tipo: 'PESSOAL',
      papel: 'ADMINISTRADOR',
    }],
    selecaoContextoNecessaria: false,
  },
}

function mediana(valores) {
  const ordenados = [...valores].sort((a, b) => a - b)
  const meio = Math.floor(ordenados.length / 2)
  return ordenados.length % 2
    ? ordenados[meio]
    : (ordenados[meio - 1] + ordenados[meio]) / 2
}

function executar(comando, argumentos) {
  try {
    return execFileSync(comando, argumentos, { cwd: raiz, encoding: 'utf8' }).trim()
  } catch (erro) {
    return `indisponível: ${erro.message}`
  }
}

async function instalarFixture(page) {
  await page.addInitScript(({ agora, chave, sessao }) => {
    const DataOriginal = Date
    const instanteFixo = new DataOriginal(agora).getTime()
    class DataCongelada extends DataOriginal {
      constructor(...argumentos) {
        super(...(argumentos.length ? argumentos : [instanteFixo]))
      }
      static now() { return instanteFixo }
      setDate() { return super.setDate(this.getDate()) }
    }
    globalThis.Date = DataCongelada
    const valor = JSON.stringify(sessao)
    localStorage.setItem(chave, valor)
    sessionStorage.setItem(chave, valor)
  }, { agora: dataFixa, chave: sessionStorageKey, sessao: sessaoSintetica })
}

async function instalarInstrumentacaoMock(page) {
  await page.route('**/assets/*.js', async (route) => {
    const resposta = await route.fetch()
    const conteudo = await resposta.text()
    const padrao = /async obterDashboard\(([\w$]+(?:=[\w$]+\(\))?)\)\{await ([\w$]+)\(\),([\w$]+)\(/g
    const instrumentado = conteudo.replace(padrao, (trecho, parametros, esperar, validar) =>
      `async obterDashboard(${parametros}){globalThis.__jiMockDashboardQueries=(globalThis.__jiMockDashboardQueries||0)+1;await ${esperar}(),${validar}(`,
    )
    if (instrumentado === conteudo || (conteudo.match(padrao) ?? []).length !== 1) {
      throw new Error('Não foi possível instrumentar exatamente uma consulta mock de dashboard no bundle de produção.')
    }
    await route.fulfill({ response: resposta, body: instrumentado })
  })
}

async function aguardarDashboard(page) {
  await page.getByRole('heading', { name: 'Visão geral', exact: true }).waitFor()
  await page.getByRole('img', { name: 'Evolução acumulada de entradas e saídas no mês' }).waitFor()
  await page.getByText('Supermercado Pão & Cia').waitFor()
  await page.evaluate(() => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve))))
}

async function medirPintura(page, acao, validar) {
  const inicio = await page.evaluate(() => performance.now())
  await acao()
  await validar()
  await page.evaluate(() => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve))))
  return Number((await page.evaluate(() => performance.now()) - inicio).toFixed(2))
}

async function coletarMetricas(page) {
  return page.evaluate(() => {
    const recursos = performance.getEntriesByType('resource')
    const navegacao = performance.getEntriesByType('navigation')[0]
    return {
      lcpMs: globalThis.__jiLcpMs ?? null,
      cls: Number((globalThis.__jiCls ?? 0).toFixed(5)),
      totalTransferidoBytes: recursos.reduce((soma, item) => soma + (item.transferSize || 0), navegacao?.transferSize || 0),
      jsCssTransferidoBytes: recursos
        .filter((item) => /\.(?:js|css)$/.test(new URL(item.name).pathname))
        .reduce((soma, item) => soma + (item.transferSize || 0), 0),
      recursos: recursos.map((item) => ({
        nome: new URL(item.name).pathname,
        tipo: item.initiatorType,
        transferidoBytes: item.transferSize,
        codificadoBytes: item.encodedBodySize,
        decodificadoBytes: item.decodedBodySize,
        duracaoMs: Number(item.duration.toFixed(2)),
      })),
      consultasServicoMock: globalThis.__jiMockDashboardQueries ?? null,
      larguraDocumento: document.documentElement.scrollWidth,
      larguraViewport: window.innerWidth,
      pontosPorSerie: Array.from(document.querySelectorAll('svg[aria-label="Evolução acumulada de entradas e saídas no mês"] polyline'))
        .map((linha) => linha.getAttribute('points')?.trim().split(/\s+/).filter(Boolean).length ?? 0),
      errosConsole: globalThis.__jiErrosConsole ?? [],
    }
  })
}

async function configurarObservers(page) {
  await page.addInitScript(() => {
    globalThis.__jiLcpMs = null
    globalThis.__jiCls = 0
    globalThis.__jiErrosConsole = []
    const consoleErrorOriginal = console.error.bind(console)
    console.error = (...argumentos) => {
      globalThis.__jiErrosConsole.push(argumentos.map(String).join(' '))
      consoleErrorOriginal(...argumentos)
    }
    new PerformanceObserver((lista) => {
      const entrada = lista.getEntries().at(-1)
      if (entrada) globalThis.__jiLcpMs = Number(entrada.startTime.toFixed(2))
    }).observe({ type: 'largest-contentful-paint', buffered: true })
    let clsAtivo = false
    new PerformanceObserver((lista) => {
      for (const entrada of lista.getEntries()) {
        if (!entrada.hadRecentInput) globalThis.__jiCls += entrada.value
      }
    }).observe({ type: 'layout-shift', buffered: true })
    document.addEventListener('visibilitychange', () => { clsAtivo = document.visibilityState === 'visible' })
    void clsAtivo
  })
}

async function capturar(page, prefixo, viewport) {
  await fecharMenuContextos(page)
  await page.screenshot({ path: path.join(evidenciasDir, `${prefixo}-${viewport.nome}-dashboard.png`), fullPage: true })
  await page.screenshot({ path: path.join(evidenciasDir, `${prefixo}-${viewport.nome}-seletor-fechado.png`), fullPage: true })
  await abrirMenuContextos(page)
  await page.getByText('Trocar contexto').waitFor()
  const geometria = await page.evaluate(() => {
    const resumo = document.querySelector('details summary[aria-label="Contexto ativo"]')
    const retangulo = (elemento) => {
      if (!elemento) return null
      const { left, right, top, bottom } = elemento.getBoundingClientRect()
      return { left, right, top, bottom }
    }
    const nome = retangulo(resumo?.querySelector('span'))
    const papel = retangulo(resumo?.querySelector('small'))
    const chevron = retangulo(resumo?.querySelector('svg'))
    const encontra = (texto, icone) => Boolean(texto && icone
      && texto.left < icone.right && texto.right > icone.left
      && texto.top < icone.bottom && texto.bottom > icone.top)
    return {
      chevronSobreNome: encontra(nome, chevron),
      chevronSobrePapel: encontra(papel, chevron),
      distanciaNomeChevronPx: nome && chevron ? Number((chevron.left - nome.right).toFixed(2)) : null,
      documentoMaiorQueViewport: document.documentElement.scrollWidth > window.innerWidth,
    }
  })
  await page.screenshot({ path: path.join(evidenciasDir, `${prefixo}-${viewport.nome}-seletor-aberto.png`), fullPage: true })
  await fecharMenuContextos(page)
  return geometria
}

async function abrirMenuContextos(page) {
  const summary = page.getByLabel('Contexto ativo')
  const detalhes = summary.locator('..')
  if (!await detalhes.evaluate((elemento) => elemento.open)) await summary.click()
}

async function fecharMenuContextos(page) {
  const summary = page.getByLabel('Contexto ativo')
  const detalhes = summary.locator('..')
  if (await detalhes.evaluate((elemento) => elemento.open)) await summary.click()
}

async function abrirDashboardPelaNavegacao(page) {
  const menu = page.getByRole('button', { name: 'Abrir navegação' })
  await page.locator('#navegacao-principal').waitFor({ state: 'attached' })
  if (await menu.isVisible() && await menu.getAttribute('aria-expanded') === 'false') await menu.click()
  await page.getByRole('complementary', { name: 'Navegação principal' })
    .getByRole('link', { name: 'Visão geral', exact: true }).click()
}

async function executarAcoes(page, viewport, rodada) {
  const tempos = {}
  const inputMes = page.getByRole('textbox', { name: 'Mês de referência' })
  const mesAtual = await inputMes.inputValue()
  const mesAnterior = mesAtual === '2026-11' ? '2026-10' : '2026-11'
  const mesAnteriorFormatado = new Intl.DateTimeFormat('pt-BR', { month: 'long', year: 'numeric' })
    .format(new Date(`${mesAnterior}-01T00:00:00`))
  tempos.mes = await medirPintura(page,
    () => inputMes.fill(mesAnterior),
    async () => {
      await page.locator(`section[aria-label="Resumo de ${mesAnteriorFormatado}"]`).waitFor()
      await page.getByText('Nenhuma saída registrada no período.').waitFor()
    },
  )
  await inputMes.fill(mesAtual)
  await aguardarDashboard(page)

  const linkVerTodas = page.getByRole('link', { name: 'Ver todas', exact: true })
  tempos.verTodas = await medirPintura(page,
    () => linkVerTodas.click(),
    () => page.getByRole('heading', { name: 'Transações', exact: true }).waitFor(),
  )
  tempos.retornoDashboard = await medirPintura(page,
    () => abrirDashboardPelaNavegacao(page),
    () => aguardarDashboard(page),
  )
  await aguardarDashboard(page)

  // O contexto compartilhado é criado em memória após a medida fria para preservar uma fixture reprodutível.
  await page.goto(`${origem}/app/contextos`)
  await page.getByRole('heading', { name: 'Meus contextos', exact: true }).waitFor()
  await page.getByRole('button', { name: 'Novo contexto' }).click()
  await page.getByLabel('Nome do contexto').fill('Casa compartilhada')
  await page.getByRole('button', { name: 'Criar contexto' }).click()
  await page.locator('article').filter({ hasText: 'Casa compartilhada' }).waitFor()
  await abrirDashboardPelaNavegacao(page)
  await aguardarDashboard(page)
  await abrirMenuContextos(page)
  const botaoCasa = page.getByRole('button', { name: /Casa compartilhada/ })
  await botaoCasa.waitFor({ timeout: 5_000 }).catch(async () => {
    const menus = await page.locator('details').allInnerTexts()
    throw new Error(`Contexto compartilhado ausente do menu após navegação SPA: ${JSON.stringify(menus)}`)
  })
  tempos.contexto = await medirPintura(page,
    () => botaoCasa.click(),
    async () => {
      await page.getByRole('heading', { name: 'Visão geral', exact: true })
        .locator('..').getByText('Casa compartilhada', { exact: true }).waitFor()
      await aguardarDashboard(page)
    },
  )
  await abrirMenuContextos(page)
  const botaoPessoal = page.getByRole('button', { name: /Pessoal/ })
  await medirPintura(page, () => botaoPessoal.click(), async () => {
    await page.getByRole('heading', { name: 'Visão geral', exact: true })
      .locator('..').getByText('Pessoal', { exact: true }).waitFor()
    await aguardarDashboard(page)
  })
  await aguardarDashboard(page)
  const visual = await capturar(page, `rodada-${rodada}`, viewport)
  return { tempos, visual }
}

await mkdir(evidenciasDir, { recursive: true })
const browser = await chromium.launch({ headless: true })
const amostras = []
const ambiente = {
  origem,
  dataFixa,
  repeticoes,
  plano: 'dashboard-figma',
  planoHash: '723a347c52b8149c09e4c047809d129b23617bb8577594266616b363e7bf6c39',
  commit: executar('git', ['rev-parse', 'HEAD']),
  statusInicial: executar('git', ['status', '--short', '--branch']),
  chromium: browser.version(),
  node: process.version,
  parametros: {
    workers: 1,
    cpuThrottlingRate: 4,
    downloadThroughputBytesPerSecond: 1_250_000,
    uploadThroughputBytesPerSecond: 250_000,
    latencyMs: 40,
    cache: 'frio: contexto novo com cache habilitado; quente: reload no mesmo contexto e perfil',
    fixture: 'mock em BRL; data congelada em 2026-11-25 e dias coalescidos para reproduzir o fluxo de um ponto',
    deviceScaleFactor: 1,
  },
}

try {
  for (const viewport of viewports) {
    for (let rodada = 1; rodada <= repeticoes; rodada += 1) {
      const contexto = await browser.newContext({ viewport, deviceScaleFactor: viewport.deviceScaleFactor })
      const page = await contexto.newPage()
      const cdp = await contexto.newCDPSession(page)
      await cdp.send('Network.enable')
      await cdp.send('Network.emulateNetworkConditions', {
        offline: false,
        latency: ambiente.parametros.latencyMs,
        downloadThroughput: ambiente.parametros.downloadThroughputBytesPerSecond,
        uploadThroughput: ambiente.parametros.uploadThroughputBytesPerSecond,
        connectionType: 'cellular3g',
      })
      await cdp.send('Emulation.setCPUThrottlingRate', { rate: ambiente.parametros.cpuThrottlingRate })
      await instalarFixture(page)
      await configurarObservers(page)

      await page.goto(`${origem}/app`, { waitUntil: 'networkidle' })
      await aguardarDashboard(page)
      await page.waitForTimeout(10_000)
      const frio = await coletarMetricas(page)
      const acoes = await executarAcoes(page, viewport, rodada)
      amostras.push({ viewport: viewport.nome, rodada, cache: 'frio', ...frio, transicoes: acoes.tempos, visual: acoes.visual })

      await page.reload({ waitUntil: 'networkidle' })
      await aguardarDashboard(page)
      await page.waitForTimeout(10_000)
      const quente = await coletarMetricas(page)
      amostras.push({ viewport: viewport.nome, rodada, cache: 'quente', ...quente })
      await contexto.close()
    }
  }
} finally {
  await browser.close()
}

const grupos = Object.groupBy(amostras, (amostra) => `${amostra.viewport}/${amostra.cache}`)
const browserQueries = await chromium.launch({ headless: true })
const consultasOciosas = []
for (const viewport of viewports) {
  for (let rodada = 1; rodada <= repeticoes; rodada += 1) {
    const contexto = await browserQueries.newContext({ viewport, deviceScaleFactor: viewport.deviceScaleFactor })
    const page = await contexto.newPage()
    const cdp = await contexto.newCDPSession(page)
    await cdp.send('Network.enable')
    await cdp.send('Network.emulateNetworkConditions', {
      offline: false,
      latency: ambiente.parametros.latencyMs,
      downloadThroughput: ambiente.parametros.downloadThroughputBytesPerSecond,
      uploadThroughput: ambiente.parametros.uploadThroughputBytesPerSecond,
      connectionType: 'cellular3g',
    })
    await cdp.send('Emulation.setCPUThrottlingRate', { rate: ambiente.parametros.cpuThrottlingRate })
    await instalarFixture(page)
    await instalarInstrumentacaoMock(page)
    await page.goto(`${origem}/app`, { waitUntil: 'networkidle' })
    await aguardarDashboard(page)
    let consultasAntes = await page.evaluate(() => globalThis.__jiMockDashboardQueries ?? 0)
    await page.waitForTimeout(10_000)
    let consultasDepois = await page.evaluate(() => globalThis.__jiMockDashboardQueries ?? 0)
    consultasOciosas.push({ viewport: viewport.nome, rodada, cache: 'frio', janelaMs: 10_000, consultas: consultasDepois - consultasAntes })
    await page.reload({ waitUntil: 'networkidle' })
    await aguardarDashboard(page)
    consultasAntes = await page.evaluate(() => globalThis.__jiMockDashboardQueries ?? 0)
    await page.waitForTimeout(10_000)
    consultasDepois = await page.evaluate(() => globalThis.__jiMockDashboardQueries ?? 0)
    consultasOciosas.push({ viewport: viewport.nome, rodada, cache: 'quente', janelaMs: 10_000, consultas: consultasDepois - consultasAntes })
    await contexto.close()
  }
}
await browserQueries.close()
const resumo = Object.fromEntries(Object.entries(grupos).map(([chave, grupo]) => [chave, {
  quantidade: grupo.length,
  lcpMedianaMs: mediana(grupo.map((item) => item.lcpMs ?? Infinity)),
  clsMediana: mediana(grupo.map((item) => item.cls)),
  transferenciaMedianaBytes: mediana(grupo.map((item) => item.totalTransferidoBytes)),
  jsCssTransferidoMedianaBytes: mediana(grupo.map((item) => item.jsCssTransferidoBytes)),
  transicoesMedianasMs: grupo[0].transicoes ? Object.fromEntries(
    Object.keys(grupo[0].transicoes).map((nome) => [nome, mediana(grupo.map((item) => item.transicoes?.[nome] ?? 0))]),
  ) : undefined,
}]))

const resultado = { ambiente, amostras, consultasOciosas, resumo }
const resultadoPath = path.join(evidenciasDir, 'resultado-bruto.json')
await writeFile(resultadoPath, `${JSON.stringify(resultado, null, 2)}\n`)
const linhas = ['viewport\tcache\trodada\tLCP_ms\tCLS\ttransferencia_bytes\tjs_css_transferidos_bytes\tmes_ms\tcontexto_ms\tver_todas_ms\tretorno_dashboard_ms']
for (const item of amostras) {
  linhas.push([
    item.viewport, item.cache, item.rodada, item.lcpMs, item.cls, item.totalTransferidoBytes, item.jsCssTransferidoBytes,
    item.transicoes?.mes ?? '', item.transicoes?.contexto ?? '',
    item.transicoes?.verTodas ?? '', item.transicoes?.retornoDashboard ?? '',
  ].join('\t'))
}
await writeFile(path.join(evidenciasDir, 'amostras.tsv'), `${linhas.join('\n')}\n`)
await writeFile(path.join(evidenciasDir, 'resumo.json'), `${JSON.stringify({ desempenho: resumo, consultasOciosas }, null, 2)}\n`)
const manifesto = {
  ...ambiente,
  fase,
  sha256Script: createHash('sha256').update(await (await import('node:fs/promises')).readFile(path.join(raiz, 'scripts/medir-dashboard.mjs'))).digest('hex'),
  resultado: path.relative(raiz, resultadoPath),
  consultasOciosas: path.relative(raiz, path.join(evidenciasDir, 'resultado-bruto.json')),
  referencias: [
    '/home/filipe/Documentos/Codes/tcc-ecossistema/contextos/imgs/dashboard-figma.png',
    '/home/filipe/Documentos/Codes/tcc-ecossistema/contextos/imgs/dashboard.png',
  ],
}
await writeFile(path.join(evidenciasDir, 'manifesto.json'), `${JSON.stringify(manifesto, null, 2)}\n`)
console.log(JSON.stringify({ resultado: resultadoPath, resumo }, null, 2))

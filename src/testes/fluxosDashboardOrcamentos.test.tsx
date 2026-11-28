import { render, screen, waitFor, within } from '@testing-library/react'
import usuario from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { MemoryRouter } from 'react-router-dom'
import { App } from '../App'
import { ProvedorAutenticacao } from '../autenticacao/ProvedorAutenticacao'
import { reiniciarAutenticacaoMock } from '../mocks/ServicoAutenticacaoMock'
import { reiniciarFinanceiroMock } from '../mocks/ServicoFinanceiroMock'
import { servicoAutenticacao, servicoFinanceiro } from '../servicos/instanciaAutenticacao'
import { ProvedorTema } from '../tema/ProvedorTema'
import type { DashboardResumo } from '../tipos/financeiro'

const EMAIL_DEMONSTRACAO = 'filipe.lopes@email.com'
const SENHA_DEMONSTRACAO = 'Ji@12345'
const NOME_GRAFICO = 'Evolução acumulada de entradas e saídas no mês'

function renderizar(caminho: string) {
  return render(
    <MemoryRouter initialEntries={[caminho]}>
      <ProvedorAutenticacao>
        <ProvedorTema>
          <App />
        </ProvedorTema>
      </ProvedorAutenticacao>
    </MemoryRouter>,
  )
}

async function autenticar() {
  await servicoAutenticacao.entrar({
    email: EMAIL_DEMONSTRACAO,
    senha: SENHA_DEMONSTRACAO,
    lembrar: false,
  })
}

function simularResumo(dados: Partial<DashboardResumo> = {}) {
  vi.spyOn(servicoFinanceiro, 'obterDashboard').mockResolvedValue({
    mesReferencia: '2026-11',
    totalEntradas: 0,
    totalSaidas: 0,
    saldo: 0,
    fluxoDiario: [],
    principaisCategorias: [],
    transacoesRecentes: [],
    geradoEm: '2026-11-30T12:00:00Z',
    ...dados,
  })
}

describe('dashboard e orçamentos da Sprint 4', () => {
  beforeEach(async () => {
    reiniciarAutenticacaoMock()
    reiniciarFinanceiroMock()
    await autenticar()
  })

  afterEach(() => vi.restoreAllMocks())

  it('exibe saldo, fluxo, categorias e transações recentes no dashboard', async () => {
    renderizar('/app')

    expect(await screen.findByRole('heading', { name: 'Visão geral' })).toBeInTheDocument()
    expect(await screen.findByText('R$ 3.315,50')).toBeInTheDocument()
    expect(screen.getByRole('img', { name: NOME_GRAFICO })).toBeInTheDocument()
    expect(screen.getByText('Principais categorias')).toBeInTheDocument()
    expect(screen.getAllByText('Mercado').length).toBeGreaterThan(0)
    expect(screen.getByText('Supermercado Pão & Cia')).toBeInTheDocument()
  })

  it('anuncia um mês sem fluxo e sem saídas', async () => {
    simularResumo()
    renderizar('/app')

    expect(await screen.findByText('O fluxo aparece com as primeiras movimentações'))
      .toBeInTheDocument()
    expect(screen.getByText('Registre uma entrada ou saída neste mês.').closest('[role="status"]'))
      .toBeInTheDocument()
    expect(screen.getByText('Nenhuma saída registrada no período.')).toHaveAttribute('role', 'status')
    expect(screen.queryByRole('img', { name: NOME_GRAFICO })).not.toBeInTheDocument()
  })

  it('mantém os dois marcadores coincidentes no centro do eixo de um único dia com valores zero', async () => {
    simularResumo({
      fluxoDiario: [{ data: '2026-11-10', entradas: 0, saidas: 0, saldoAcumulado: 0 }],
    })
    renderizar('/app')

    const grafico = await screen.findByRole('img', { name: NOME_GRAFICO })
    expect(grafico).toHaveAccessibleDescription(/10 de nov.*entradas acumuladas R\$\s0,00.*saídas acumuladas R\$\s0,00/)
    expect(grafico.querySelector('circle')).toHaveAttribute('cx', '50%')
    expect(grafico.querySelector('circle')).toHaveAttribute('cy', '94%')
    expect(grafico.querySelector('rect')).toHaveAttribute('x', '50%')
    expect(grafico.querySelector('rect')).toHaveAttribute('y', '94%')
    expect(screen.getAllByText('10 de nov', { exact: true })).toHaveLength(1)
  })

  it('acumula os valores em ordem cronológica e posiciona os dias pelo intervalo real', async () => {
    simularResumo({
      totalEntradas: 70.3,
      totalSaidas: 50.3,
      saldo: 20,
      fluxoDiario: [
        { data: '2026-11-11', entradas: 70, saidas: 50, saldoAcumulado: 20 },
        { data: '2026-11-04', entradas: 0.2, saidas: 0, saldoAcumulado: 0 },
        { data: '2026-11-01', entradas: 0.1, saidas: 0.3, saldoAcumulado: -0.2 },
      ],
    })
    renderizar('/app')

    const grafico = await screen.findByRole('img', { name: NOME_GRAFICO })
    expect(grafico).toHaveAccessibleDescription(
      /01 de nov.*R\$\s0,10.*R\$\s0,30.*04 de nov.*R\$\s0,30.*R\$\s0,30.*11 de nov.*R\$\s70,30.*R\$\s50,30/,
    )
    const entradas = [...grafico.querySelectorAll('circle')]
    const saidas = [...grafico.querySelectorAll('rect')]
    expect(entradas.map((marcador) => marcador.getAttribute('cx'))).toEqual(['6%', '32.4%', '94%'])
    expect(entradas[1].getAttribute('cy')).toBe(saidas[1].getAttribute('y'))
    expect(entradas[2]).toHaveAttribute('cy', '6%')
    for (const marcador of [...entradas, ...saidas]) {
      const x = Number.parseFloat(marcador.getAttribute('cx') ?? marcador.getAttribute('x') ?? '')
      const y = Number.parseFloat(marcador.getAttribute('cy') ?? marcador.getAttribute('y') ?? '')
      expect(Number.isFinite(x) && x >= 6 && x <= 94).toBe(true)
      expect(Number.isFinite(y) && y >= 6 && y <= 94).toBe(true)
    }
    const resumo = screen.getByRole('region', { name: /Resumo de/ })
    expect(within(resumo).getByText('R$ 70,30')).toBeInTheDocument()
    expect(within(resumo).getByText('R$ 50,30')).toBeInTheDocument()
    expect(within(resumo).getByText('R$ 20,00')).toBeInTheDocument()
  })

  it('mostra magnitudes de categorias com valores legíveis e barras contidas na escala percentual', async () => {
    simularResumo({
      totalSaidas: 10000,
      saldo: -10000,
      principaisCategorias: [
        { categoriaId: '1', categoriaNome: 'Principal', total: 9999, percentual: 99.99 },
        { categoriaId: '2', categoriaNome: 'Pequena', total: 1, percentual: 0.01 },
        { categoriaId: '3', categoriaNome: 'Zerada', total: 0, percentual: 0 },
      ],
    })
    renderizar('/app')

    const principal = (await screen.findByText('Principal')).closest('li')!
    const pequena = screen.getByText('Pequena').closest('li')!
    const zerada = screen.getByText('Zerada').closest('li')!
    expect(within(principal).getByText('R$ 9.999,00')).toBeInTheDocument()
    expect(within(pequena).getByText('0,01% das saídas')).toBeInTheDocument()
    expect(within(zerada).getByText('0% das saídas')).toBeInTheDocument()
    expect(principal.querySelector('i')).toHaveStyle({ width: '99.99%' })
    expect(pequena.querySelector('i')).toHaveStyle({ width: '0.01%' })
    expect(zerada.querySelector('i')).toHaveStyle({ width: '0%' })
  })

  it('cria, edita e exclui um orçamento mensal', async () => {
    const pessoa = usuario.setup()
    renderizar('/app/orcamentos')
    expect(await screen.findByRole('heading', { name: 'Orçamentos' })).toBeInTheDocument()
    expect(await screen.findByText('Atenção: 80% atingido')).toBeInTheDocument()

    await pessoa.click(screen.getByRole('button', { name: 'Novo orçamento' }))
    let modal = await screen.findByRole('dialog', { name: 'Novo orçamento' })
    await pessoa.selectOptions(within(modal).getByLabelText('Categoria'), '1')
    await pessoa.type(within(modal).getByPlaceholderText('0,00'), '450,00')
    await pessoa.click(within(modal).getByRole('button', { name: 'Criar orçamento' }))
    expect(await screen.findByRole('status')).toHaveTextContent('Orçamento criado.')
    expect(await screen.findByText('Alimentação')).toBeInTheDocument()

    await pessoa.click(screen.getByRole('button', { name: 'Editar orçamento de Alimentação' }))
    modal = await screen.findByRole('dialog', { name: 'Editar orçamento' })
    const limite = within(modal).getByPlaceholderText('0,00')
    await pessoa.clear(limite)
    await pessoa.type(limite, '500,00')
    await pessoa.click(within(modal).getByRole('button', { name: 'Salvar alterações' }))
    expect(await screen.findByRole('status')).toHaveTextContent('Orçamento atualizado.')

    await pessoa.click(screen.getByRole('button', { name: 'Excluir orçamento de Alimentação' }))
    modal = await screen.findByRole('dialog', { name: 'Excluir orçamento?' })
    await pessoa.click(within(modal).getByRole('button', { name: 'Excluir orçamento' }))
    await waitFor(() => expect(screen.queryByText('Alimentação')).not.toBeInTheDocument())
  })
})

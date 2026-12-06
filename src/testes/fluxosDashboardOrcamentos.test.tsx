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
import type { FiltrosRelatorio, RelatorioResumo, TipoTransacao } from '../tipos/financeiro'

const EMAIL_DEMONSTRACAO = 'filipe.lopes@email.com'
const SENHA_DEMONSTRACAO = 'Ji@12345'
const NOME_GRAFICO = /^Evolução do saldo acumulado em /
const DIA_EM_MS = 86_400_000
const moeda = new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' })

interface LancamentoSimulado {
  descricao: string
  categoria: string
  tipo: TipoTransacao
  valor: number
  /** Deslocamento em dias a partir do primeiro dia do período consultado. */
  dia?: number
}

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

function emDias(data: string) {
  return Date.parse(`${data}T00:00:00Z`)
}

/** Dia do período consultado, sem ultrapassar a última data pedida pelo dashboard. */
function diaDoPeriodo(filtros: FiltrosRelatorio, deslocamento: number) {
  const escolhido = emDias(filtros.dataInicial) + deslocamento * DIA_EM_MS
  return new Date(Math.min(escolhido, emDias(filtros.dataFinal))).toISOString().slice(0, 10)
}

/** O gráfico cobre o mês inteiro, mesmo quando a consulta termina no dia de hoje. */
function diasDoMes(dataInicial: string) {
  const [ano, mes] = dataInicial.split('-').map(Number)
  return new Date(Date.UTC(ano, mes, 0)).getUTCDate()
}

let ultimaConsulta: FiltrosRelatorio | null = null

function simularRelatorio(lancamentos: LancamentoSimulado[]) {
  ultimaConsulta = null
  vi.spyOn(servicoFinanceiro, 'obterRelatorio').mockImplementation(async (filtros) => {
    ultimaConsulta = filtros
    const transacoes = lancamentos.map((lancamento, indice) => ({
      id: String(indice + 1),
      contexto: 'Pessoal',
      data: diaDoPeriodo(filtros, lancamento.dia ?? 0),
      descricao: lancamento.descricao,
      categoria: lancamento.categoria,
      tipo: lancamento.tipo,
      valor: lancamento.valor,
    }))
    const somar = (tipo: TipoTransacao) => transacoes
      .filter((transacao) => transacao.tipo === tipo)
      .reduce((total, transacao) => total + transacao.valor, 0)
    const totalEntradas = somar('ENTRADA')
    const totalSaidas = somar('SAIDA')
    const categorias = [...new Set(transacoes.filter((t) => t.tipo === 'SAIDA').map((t) => t.categoria))]
      .map((categoria) => {
        const doGrupo = transacoes.filter((t) => t.tipo === 'SAIDA' && t.categoria === categoria)
        const total = doGrupo.reduce((soma, t) => soma + t.valor, 0)
        return { categoria, quantidade: doGrupo.length, total, media: total / doGrupo.length }
      })

    return {
      dataInicial: filtros.dataInicial,
      dataFinal: filtros.dataFinal,
      contextos: ['Pessoal'],
      totalEntradas,
      totalSaidas,
      saldo: totalEntradas - totalSaidas,
      quantidadeTransacoes: transacoes.length,
      fluxoMensal: [{ mes: filtros.dataInicial.slice(0, 7), entradas: totalEntradas, saidas: totalSaidas }],
      categorias,
      transacoes,
    } satisfies RelatorioResumo
  })
}

function textoDoGrafico(grafico: HTMLElement) {
  return grafico.querySelector('desc')?.textContent ?? ''
}

function pontosDoGrafico(grafico: HTMLElement) {
  return (grafico.querySelector('polyline')?.getAttribute('points') ?? '')
    .split(' ')
    .filter(Boolean)
    .map((ponto) => {
      const [x, y] = ponto.split(',').map(Number)
      return { x, y }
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

  it('anuncia um período sem movimentações, sem saídas e sem lançamentos recentes', async () => {
    simularRelatorio([])
    renderizar('/app')

    expect(await screen.findByText('Sem movimentações neste período')).toBeInTheDocument()
    expect(screen.getByText('Nenhuma saída registrada no período.')).toHaveAttribute('role', 'status')
    expect(screen.getByText('Nenhuma transação neste período')).toBeInTheDocument()
    expect(screen.queryByRole('img', { name: NOME_GRAFICO })).not.toBeInTheDocument()
  })

  it('descreve o saldo acumulado de cada dia no texto alternativo do gráfico', async () => {
    simularRelatorio([
      { descricao: 'Mercado do mês', categoria: 'Mercado', tipo: 'SAIDA', valor: 50 },
    ])
    renderizar('/app')

    const grafico = await screen.findByRole('img', { name: NOME_GRAFICO })
    const descricao = textoDoGrafico(grafico)
    expect(descricao).toContain(moeda.format(-50))
    expect(descricao.trim().endsWith(`${moeda.format(-50)}.`)).toBe(true)

    expect(pontosDoGrafico(grafico)).toHaveLength(diasDoMes(ultimaConsulta!.dataInicial))
  })

  it('acumula os valores em ordem cronológica e mantém a linha dentro da escala', async () => {
    simularRelatorio([
      { descricao: 'Salário', categoria: 'Salário', tipo: 'ENTRADA', valor: 70, dia: 0 },
      { descricao: 'Mercado', categoria: 'Mercado', tipo: 'SAIDA', valor: 50, dia: 1 },
    ])
    renderizar('/app')

    const grafico = await screen.findByRole('img', { name: NOME_GRAFICO })
    const descricao = textoDoGrafico(grafico)
    expect(descricao.indexOf(moeda.format(70))).toBeLessThan(descricao.indexOf(moeda.format(20)))

    const pontos = pontosDoGrafico(grafico)
    expect(pontos.every(({ x, y }) => x >= 0 && x <= 100 && y >= 0 && y <= 100)).toBe(true)
    expect(pontos.map(({ x }) => x)).toEqual([...pontos.map(({ x }) => x)].sort((a, b) => a - b))

    const resumo = screen.getByRole('region', { name: /Resumo de/ })
    expect(within(resumo).getByText('R$ 70,00')).toBeInTheDocument()
    expect(within(resumo).getByText('R$ 50,00')).toBeInTheDocument()
    expect(within(resumo).getByText('R$ 20,00')).toBeInTheDocument()
  })

  it('mostra as categorias com o percentual das saídas e barras na escala', async () => {
    simularRelatorio([
      { descricao: 'Aluguel', categoria: 'Moradia', tipo: 'SAIDA', valor: 900 },
      { descricao: 'Ônibus', categoria: 'Transporte', tipo: 'SAIDA', valor: 100 },
    ])
    renderizar('/app')

    const painel = (await screen.findByText('Principais categorias')).closest('section')!
    const moradia = within(painel).getByText('Moradia').closest('li')!
    const transporte = within(painel).getByText('Transporte').closest('li')!
    expect(within(moradia).getByText('R$ 900,00')).toBeInTheDocument()
    expect(within(moradia).getByText('90% das saídas')).toBeInTheDocument()
    expect(within(transporte).getByText('10% das saídas')).toBeInTheDocument()
    expect(moradia.querySelector('i')).toHaveStyle({ width: '90%' })
    expect(transporte.querySelector('i')).toHaveStyle({ width: '10%' })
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

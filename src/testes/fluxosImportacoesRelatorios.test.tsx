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

function renderizar(caminho: string) {
  return render(
    <MemoryRouter initialEntries={[caminho]}>
      <ProvedorAutenticacao><ProvedorTema><App /></ProvedorTema></ProvedorAutenticacao>
    </MemoryRouter>,
  )
}

describe('importações e relatórios', () => {
  afterEach(() => {
    vi.restoreAllMocks()
    vi.unstubAllGlobals()
  })

  beforeEach(async () => {
    reiniciarAutenticacaoMock()
    reiniciarFinanceiroMock()
    await servicoAutenticacao.entrar({
      email: 'filipe.lopes@email.com', senha: 'Ji@12345', lembrar: false,
    })
  })

  it('revisa, confirma e desfaz uma importação', async () => {
    const pessoa = usuario.setup()
    renderizar('/app/importacoes')
    const entrada = await screen.findByLabelText(/Selecionar arquivo/i)
    await pessoa.upload(entrada, new File(['extrato'], 'extrato.xlsx', {
      type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    }))
    await pessoa.click(screen.getByRole('button', { name: 'Analisar arquivo' }))

    expect(await screen.findByText('Mercado importado')).toBeInTheDocument()
    await pessoa.click(screen.getByRole('button', { name: 'Confirmar importação' }))
    expect(await screen.findByRole('status')).toHaveTextContent('2 transações importadas')
    expect(screen.getByText('extrato.xlsx')).toBeInTheDocument()

    await pessoa.click(screen.getByRole('button', { name: 'Desfazer última' }))
    const modal = await screen.findByRole('dialog', { name: 'Desfazer a última importação?' })
    await pessoa.click(within(modal).getByRole('button', { name: 'Desfazer importação' }))
    expect(await screen.findByRole('status')).toHaveTextContent('última importação foi desfeita')
  })

  it('apresenta feedback acessível quando o modelo não está disponível no mock', async () => {
    const pessoa = usuario.setup()
    renderizar('/app/importacoes')

    await pessoa.click(await screen.findByRole('button', { name: 'Baixar modelo XLSX' }))

    expect(await screen.findByRole('alert')).toHaveTextContent('O modelo XLSX está disponível quando conectado à API.')
    expect(screen.getByRole('button', { name: 'Baixar modelo XLSX' })).toBeEnabled()
  })

  it('aceita CSV e orienta sobre limites e leiautes suportados', async () => {
    const pessoa = usuario.setup()
    renderizar('/app/importacoes')
    expect(await screen.findByText(/BB, Inter, PicPay e Nubank/)).toBeInTheDocument()
    await pessoa.upload(await screen.findByLabelText(/Selecionar arquivo/i), new File(['data,descricao,valor,tipo'], 'extrato.csv', { type: 'text/csv' }))
    await pessoa.click(screen.getByRole('button', { name: 'Analisar arquivo' }))
    expect(await screen.findByText('Mercado importado')).toBeInTheDocument()
  })

  it('inicia o download e expõe o estado pendente', async () => {
    const pessoa = usuario.setup()
    let concluirDownload: ((arquivo: { conteudo: Blob; nome: string }) => void) | undefined
    vi.spyOn(servicoFinanceiro, 'obterModeloImportacao').mockReturnValue(new Promise((resolve) => {
      concluirDownload = resolve
    }))
    const criarUrl = vi.fn(() => 'blob:modelo-xlsx')
    const revogarUrl = vi.fn()
    vi.stubGlobal('URL', Object.assign(class URLTeste extends URL {}, {
      createObjectURL: criarUrl,
      revokeObjectURL: revogarUrl,
    }))
    const downloads: Array<{ href: string; nome: string }> = []
    vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function (this: HTMLAnchorElement) {
      downloads.push({ href: this.href, nome: this.download })
    })
    renderizar('/app/importacoes')

    await pessoa.click(await screen.findByRole('button', { name: 'Baixar modelo XLSX' }))
    expect(screen.getByRole('button', { name: 'Baixando modelo XLSX…' })).toHaveAttribute('aria-busy', 'true')
    concluirDownload?.({ conteudo: new Blob(['xlsx']), nome: 'modelo-importacao.xlsx' })

    await waitFor(() => expect(downloads).toEqual([{
      href: 'blob:modelo-xlsx', nome: 'modelo-importacao.xlsx',
    }]))
    expect(criarUrl).toHaveBeenCalledOnce()
    expect(revogarUrl).toHaveBeenCalledWith('blob:modelo-xlsx')
    expect(screen.getByRole('button', { name: 'Baixar modelo XLSX' })).toHaveAttribute('aria-busy', 'false')
  })

  it('aplica filtros e mostra o relatório financeiro', async () => {
    const pessoa = usuario.setup()
    renderizar('/app/relatorios')

    expect(await screen.findByText('Mercado · 1 registro(s)')).toBeInTheDocument()
    expect(screen.getByText((_, elemento) => elemento?.tagName === 'STRONG'
      && (elemento.textContent?.includes('3.315,50') ?? false)))
      .toBeInTheDocument()
    await pessoa.selectOptions(screen.getByLabelText('Tipo'), 'SAIDA')
    await pessoa.click(screen.getByRole('button', { name: 'Aplicar filtros' }))
    await waitFor(() => expect(screen.getAllByText((_, elemento) => elemento?.tagName === 'STRONG'
      && (elemento.textContent?.includes('184,50') ?? false)).length).toBeGreaterThan(0))
    expect(screen.getByRole('button', { name: 'PDF' })).toBeEnabled()
    expect(screen.getByRole('button', { name: 'XLSX' })).toBeEnabled()
  })

  it('mantém nomes e valores longos separados na movimentação por categoria', async () => {
    const nome = 'Categoria sintética com nome deliberadamente muito longo para testar quebra responsiva'
    vi.spyOn(servicoFinanceiro, 'obterRelatorio').mockResolvedValue({
      dataInicial: '2026-12-01', dataFinal: '2026-12-04', contextos: ['Contexto sintético'],
      totalEntradas: 123456789.01, totalSaidas: 0, saldo: 123456789.01, quantidadeTransacoes: 1,
      fluxoMensal: [], categorias: [{ categoria: nome, quantidade: 1, total: 123456789.01, media: 123456789.01 }],
      transacoes: [],
    })
    renderizar('/app/relatorios')

    const artigo = await screen.findByText(`${nome} · 1 registro(s)`)
    expect(artigo).toBeInTheDocument()
    expect(artigo.parentElement).toContainElement(within(artigo.parentElement as HTMLElement).getByText('R$ 123.456.789,01'))
    expect(artigo.parentElement).toHaveClass(/rotuloBarra/)
    expect(artigo.parentElement?.nextElementSibling).toHaveClass(/trilhoBarra/)
  })
})

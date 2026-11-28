import { useEffect, useId, useState } from 'react'
import { Link } from 'react-router-dom'
import { useAutenticacao } from '../autenticacao/useAutenticacao'
import {
  IconeCarteira,
  IconeMais,
  IconeSetaBaixo,
  IconeSetaCima,
  IconeTransacoes,
} from '../componentes/Icones'
import { servicoFinanceiro } from '../servicos/instanciaAutenticacao'
import { dataLocalIso } from '../servicos/dataLocal'
import type { DashboardResumo, FluxoDiario } from '../tipos/financeiro'
import estilos from './TelaApp.module.css'

const moeda = new Intl.NumberFormat('pt-BR', {
  style: 'currency', currency: 'BRL', minimumFractionDigits: 2,
})

const dataCurta = new Intl.DateTimeFormat('pt-BR', {
  day: '2-digit', month: 'short', timeZone: 'UTC',
})

function mesAtual() {
  return dataLocalIso().slice(0, 7)
}

function formatarMes(mes: string) {
  const [ano, numeroMes] = mes.split('-').map(Number)
  return new Intl.DateTimeFormat('pt-BR', { month: 'long', year: 'numeric' })
    .format(new Date(ano, numeroMes - 1, 1))
}

function formatarData(data: string) {
  return dataCurta.format(new Date(`${data}T00:00:00Z`)).replace('.', '')
}

function GraficoFluxo({ dados }: { dados: FluxoDiario[] }) {
  const descricaoId = useId()
  const dadosOrdenados = dados
    .map((dia) => ({ ...dia, instante: Date.parse(`${dia.data}T00:00:00Z`) }))
    .filter(({ instante, entradas, saidas }) =>
      Number.isFinite(instante) && Number.isFinite(entradas) && Number.isFinite(saidas)
        && entradas >= 0 && saidas >= 0,
    )
    .sort((a, b) => a.instante - b.instante)

  if (dadosOrdenados.length === 0) {
    return (
      <div className={estilos.estadoGrafico} role="status">
        <IconeTransacoes tamanho={22} />
        <strong>O fluxo aparece com as primeiras movimentações</strong>
        <span>Registre uma entrada ou saída neste mês.</span>
      </div>
    )
  }

  const primeiroDia = dadosOrdenados[0]
  const ultimoDia = dadosOrdenados[dadosOrdenados.length - 1]
  const intervalo = ultimoDia.instante - primeiroDia.instante
  const margemGrafico = 6
  const acumulados: Array<{ data: string; x: number; entradas: number; saidas: number }> = []
  let entradasCentavos = 0
  let saidasCentavos = 0
  for (const dia of dadosOrdenados) {
    entradasCentavos += Math.round(dia.entradas * 100)
    saidasCentavos += Math.round(dia.saidas * 100)
    acumulados.push({
      data: dia.data,
      x: intervalo === 0
        ? 50
        : margemGrafico + ((dia.instante - primeiroDia.instante) / intervalo) * (100 - margemGrafico * 2),
      entradas: entradasCentavos,
      saidas: saidasCentavos,
    })
  }
  const maior = Math.max(entradasCentavos, saidasCentavos) || 100
  const altura = (valor: number) => margemGrafico + (1 - valor / maior) * (100 - margemGrafico * 2)
  const pontos = (chave: 'entradas' | 'saidas') => acumulados
    .map((dia) => `${dia.x},${altura(dia[chave])}`)
    .join(' ')
  const resumoAcessivel = acumulados.map((dia) =>
    `${formatarData(dia.data)}, entradas acumuladas ${moeda.format(dia.entradas / 100)}, saídas acumuladas ${moeda.format(dia.saidas / 100)}.`,
  ).join(' ')
  const niveis = maior === 1 ? [maior, 0] : [maior, maior / 2, 0]

  return (
    <div className={estilos.grafico}>
      <div className={estilos.gradeGrafico}>
        <div className={estilos.eixoValores} aria-hidden="true">
          {niveis.map((nivel) => <span key={nivel}>{moeda.format(nivel / 100)}</span>)}
        </div>
        <svg className={estilos.plotagem} role="img"
          aria-label="Evolução acumulada de entradas e saídas no mês" aria-describedby={descricaoId}>
          <desc id={descricaoId}>{resumoAcessivel}</desc>
          {niveis.map((nivel) => (
            <line key={nivel} x1="0%" x2="100%" y1={`${altura(nivel)}%`} y2={`${altura(nivel)}%`} />
          ))}
          <line x1="0%" x2="0%" y1="0%" y2="100%" />
          <svg className={estilos.seriesGrafico} viewBox="0 0 100 100"
            preserveAspectRatio="none" width="100%" height="100%">
            <polyline className={estilos.linhaEntradas} points={pontos('entradas')} />
            <polyline className={estilos.linhaSaidas} points={pontos('saidas')} />
          </svg>
          {acumulados.map((dia) => (
            <g key={dia.data}>
              <rect className={estilos.marcadorSaidas} x={`${dia.x}%`} y={`${altura(dia.saidas)}%`}
                width="10" height="10" rx="1" />
              <circle className={estilos.marcadorEntradas} cx={`${dia.x}%`} cy={`${altura(dia.entradas)}%`} r="3" />
            </g>
          ))}
        </svg>
        <div className={estilos.eixoDatas} aria-hidden="true">
          <span>{formatarData(primeiroDia.data)}</span>
          {intervalo > 0 ? <span>{formatarData(ultimoDia.data)}</span> : null}
        </div>
      </div>
      <div className={estilos.legendaGrafico}>
        <span><i className={estilos.marcaEntradas} aria-hidden="true" />Entradas acumuladas</span>
        <span><i className={estilos.marcaSaidas} aria-hidden="true" />Saídas acumuladas</span>
      </div>
    </div>
  )
}

export function TelaApp() {
  const { sessao } = useAutenticacao()
  const [mes, definirMes] = useState(mesAtual)
  const [dashboard, definirDashboard] = useState<DashboardResumo | null>(null)
  const [carregando, definirCarregando] = useState(true)
  const [erro, definirErro] = useState(false)

  useEffect(() => {
    let ativo = true

    async function carregar(primeiraCarga = false) {
      if (primeiraCarga) definirCarregando(true)
      try {
        const resumo = await servicoFinanceiro.obterDashboard(mes)
        if (!ativo) return
        definirDashboard(resumo)
        definirErro(false)
      } catch {
        if (ativo) definirErro(true)
      } finally {
        if (ativo && primeiraCarga) definirCarregando(false)
      }
    }

    void carregar(true)
    const atualizacao = window.setInterval(() => void carregar(), 2_000)
    return () => {
      ativo = false
      window.clearInterval(atualizacao)
    }
  }, [mes])

  if (!sessao) return null

  const taxaDisponivel = dashboard && dashboard.totalEntradas > 0
    ? (dashboard.saldo / dashboard.totalEntradas) * 100
    : 0

  return (
    <div className={estilos.pagina}>
      <header className={estilos.cabecalhoPagina}>
        <div>
          <p>Olá, {sessao.usuario.nome}</p>
          <h1>Visão geral</h1>
          <span>{sessao.contextoAtivo.nome}</span>
        </div>
        <div className={estilos.acoesCabecalho}>
          <label>
            <span>Mês de referência</span>
            <input aria-label="Mês de referência" type="month" value={mes}
              onChange={(evento) => {
                if (evento.target.value) definirMes(evento.target.value)
              }} />
          </label>
          <Link className={estilos.acaoPrimaria} to="/app/transacoes">
            <IconeMais tamanho={16} /> Nova transação
          </Link>
        </div>
      </header>

      {erro ? (
        <div className={estilos.avisoErro} role="alert">
          Não foi possível atualizar os dados. A última leitura continua visível.
        </div>
      ) : null}

      {carregando || !dashboard ? (
        <div className={estilos.carregando} role="status">Montando sua visão financeira…</div>
      ) : (
        <>
          <section className={estilos.faixaResumo} aria-label={`Resumo de ${formatarMes(mes)}`}>
            <div className={estilos.saldoPrincipal}>
              <span>Saldo do mês</span>
              <strong className={dashboard.saldo < 0 ? estilos.negativo : ''}>
                {moeda.format(dashboard.saldo)}
              </strong>
              <small>{taxaDisponivel.toLocaleString('pt-BR', { maximumFractionDigits: 1 })}% disponível</small>
            </div>
            <div className={estilos.indicador}>
              <span><i className={estilos.iconeEntrada}><IconeSetaCima tamanho={14} /></i>Entradas</span>
              <strong>{moeda.format(dashboard.totalEntradas)}</strong>
            </div>
            <div className={estilos.indicador}>
              <span><i className={estilos.iconeSaida}><IconeSetaBaixo tamanho={14} /></i>Saídas</span>
              <strong>{moeda.format(dashboard.totalSaidas)}</strong>
            </div>
          </section>

          <div className={estilos.gradeAnalise}>
            <section className={estilos.painelFluxo}>
              <header>
                <div><p>Movimento acumulado</p><h2>Fluxo do mês</h2></div>
                <span>{dashboard.fluxoDiario.length} {dashboard.fluxoDiario.length === 1 ? 'dia' : 'dias'} com registros</span>
              </header>
              <GraficoFluxo dados={dashboard.fluxoDiario} />
            </section>

            <section className={estilos.painelCategorias}>
              <header><p>Concentração das saídas</p><h2>Principais categorias</h2></header>
              {dashboard.principaisCategorias.length === 0 ? (
                <div className={estilos.estadoCategorias} role="status">Nenhuma saída registrada no período.</div>
              ) : (
                <ol>
                  {dashboard.principaisCategorias.map((categoria, indice) => {
                    const percentual = Number.isFinite(categoria.percentual)
                      ? Math.max(0, Math.min(categoria.percentual, 100))
                      : 0
                    return (
                      <li key={categoria.categoriaId}>
                        <div>
                          <span><b>{String(indice + 1).padStart(2, '0')}</b>{categoria.categoriaNome}</span>
                          <strong>{moeda.format(categoria.total)}</strong>
                        </div>
                        <span className={estilos.trilhoCategoria} aria-hidden="true">
                          <i style={{ width: `${percentual}%` }} />
                        </span>
                        <small>{percentual.toLocaleString('pt-BR')}% das saídas</small>
                      </li>
                    )
                  })}
                </ol>
              )}
            </section>
          </div>

          <section className={estilos.recentes}>
            <header>
              <div><p>Últimos lançamentos</p><h2>Transações recentes</h2></div>
              <Link to="/app/transacoes">Ver todas</Link>
            </header>
            {dashboard.transacoesRecentes.length === 0 ? (
              <div className={estilos.estadoVazio}>
                <IconeCarteira tamanho={24} />
                <strong>Comece registrando sua primeira transação</strong>
                <Link to="/app/transacoes">Ir para transações</Link>
              </div>
            ) : (
              <div className={estilos.listaRecentes}>
                {dashboard.transacoesRecentes.map((transacao) => (
                  <article key={transacao.id}>
                    <span className={transacao.tipo === 'ENTRADA' ? estilos.movimentoEntrada : estilos.movimentoSaida}>
                      {transacao.tipo === 'ENTRADA' ? <IconeSetaCima tamanho={14} /> : <IconeSetaBaixo tamanho={14} />}
                    </span>
                    <div><strong>{transacao.descricao}</strong><small>{transacao.categoria.nome}</small></div>
                    <time dateTime={transacao.data}>{formatarData(transacao.data)}</time>
                    <b className={transacao.tipo === 'ENTRADA' ? estilos.valorEntrada : ''}>
                      {transacao.tipo === 'ENTRADA' ? '+' : '−'} {moeda.format(transacao.valor)}
                    </b>
                  </article>
                ))}
              </div>
            )}
          </section>
        </>
      )}
    </div>
  )
}

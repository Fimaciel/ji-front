import { useEffect, useId, useMemo, useRef, useState, type CSSProperties } from 'react'
import { Link } from 'react-router-dom'
import { useAutenticacao } from '../autenticacao/useAutenticacao'
import {
  IconeCarteira,
  IconeMais,
  IconeSetaBaixo,
  IconeSetaCima,
  IconeTransacoes,
} from '../componentes/Icones'
import { CHAVE_SESSAO, lerSessaoAtual } from '../servicos/armazenamentoSessao'
import { servicoContextos, servicoFinanceiro } from '../servicos/instanciaAutenticacao'
import { dataLocalIso } from '../servicos/dataLocal'
import { ErroApi } from '../tipos/api'
import type { FiltrosRelatorio, RelatorioResumo, TipoTransacao } from '../tipos/financeiro'
import estilos from './TelaApp.module.css'

const moeda = new Intl.NumberFormat('pt-BR', {
  style: 'currency', currency: 'BRL', minimumFractionDigits: 2,
})

const dataCurta = new Intl.DateTimeFormat('pt-BR', {
  day: '2-digit', month: 'short', timeZone: 'UTC',
})

const dataNumerica = new Intl.DateTimeFormat('pt-BR', {
  day: '2-digit', month: '2-digit', year: 'numeric', timeZone: 'UTC',
})

const diaMesNumerico = new Intl.DateTimeFormat('pt-BR', {
  day: '2-digit', month: '2-digit', timeZone: 'UTC',
})

const mesCurto = new Intl.DateTimeFormat('pt-BR', { month: 'short', timeZone: 'UTC' })
const mesLongo = new Intl.DateTimeFormat('pt-BR', { month: 'long', timeZone: 'UTC' })
const mesAno = new Intl.DateTimeFormat('pt-BR', { month: 'long', year: 'numeric', timeZone: 'UTC' })

const NOMES_MESES = Array.from({ length: 12 }, (_, indice) => {
  const nome = mesLongo.format(Date.UTC(2000, indice, 1))
  return nome.charAt(0).toUpperCase() + nome.slice(1)
})

const DIA_EM_MS = 86_400_000
const LIMITE_ITENS = 5
const INTERVALO_VERIFICACAO_MS = 15_000

// ----- Períodos ---------------------------------------------------------------

type ModoPeriodo = 'SEMANAL' | 'MENSAL' | 'ANUAL'

type SelecaoPeriodo =
  | { modo: 'SEMANAL'; ano: number; semana: number }
  | { modo: 'MENSAL'; ano: number; mes: number }
  | { modo: 'ANUAL'; ano: number }

interface IntervaloPeriodo {
  modo: ModoPeriodo
  dataInicial: string
  dataFinal: string
  titulo: string
  granularidade: 'DIA' | 'MES'
  /** Datas `YYYY-MM-DD` (granularidade diária) ou meses `YYYY-MM` (granularidade mensal). */
  pontos: string[]
}

const MODOS: Array<{ modo: ModoPeriodo; rotulo: string }> = [
  { modo: 'SEMANAL', rotulo: 'Semanal' },
  { modo: 'MENSAL', rotulo: 'Mensal' },
  { modo: 'ANUAL', rotulo: 'Anual' },
]

function isoDeMs(ms: number) {
  return new Date(ms).toISOString().slice(0, 10)
}

function msDeIso(data: string) {
  return Date.parse(`${data}T00:00:00Z`)
}

function formatarData(data: string) {
  return dataCurta.format(msDeIso(data)).replace('.', '')
}

/** Semana ISO 8601 (segunda a domingo; a semana 1 contém a primeira quinta-feira do ano). */
function semanaIsoDe(ms: number) {
  const diaSemana = (new Date(ms).getUTCDay() + 6) % 7
  const quinta = ms + (3 - diaSemana) * DIA_EM_MS
  const ano = new Date(quinta).getUTCFullYear()
  const semana = 1 + Math.floor((quinta - Date.UTC(ano, 0, 1)) / (7 * DIA_EM_MS))
  return { ano, semana }
}

function semanasNoAnoIso(ano: number) {
  // 28 de dezembro sempre pertence à última semana ISO do próprio ano.
  return semanaIsoDe(Date.UTC(ano, 11, 28)).semana
}

function inicioSemanaIso(ano: number, semana: number) {
  const quatroJaneiro = Date.UTC(ano, 0, 4)
  const diaSemana = (new Date(quatroJaneiro).getUTCDay() + 6) % 7
  return quatroJaneiro - diaSemana * DIA_EM_MS + (semana - 1) * 7 * DIA_EM_MS
}

function diasEntre(inicioMs: number, quantidade: number) {
  return Array.from({ length: quantidade }, (_, indice) => isoDeMs(inicioMs + indice * DIA_EM_MS))
}

function calcularIntervalo(selecao: SelecaoPeriodo): IntervaloPeriodo {
  if (selecao.modo === 'SEMANAL') {
    const inicio = inicioSemanaIso(selecao.ano, selecao.semana)
    const pontos = diasEntre(inicio, 7)
    return {
      modo: 'SEMANAL',
      dataInicial: pontos[0],
      dataFinal: pontos[6],
      titulo: `Semana ${selecao.semana} de ${selecao.ano} (${dataNumerica.format(inicio)} a ${dataNumerica.format(inicio + 6 * DIA_EM_MS)})`,
      granularidade: 'DIA',
      pontos,
    }
  }

  if (selecao.modo === 'MENSAL') {
    const inicio = Date.UTC(selecao.ano, selecao.mes - 1, 1)
    const dias = (Date.UTC(selecao.ano, selecao.mes, 1) - inicio) / DIA_EM_MS
    const pontos = diasEntre(inicio, dias)
    return {
      modo: 'MENSAL',
      dataInicial: pontos[0],
      dataFinal: pontos[pontos.length - 1],
      titulo: mesAno.format(inicio),
      granularidade: 'DIA',
      pontos,
    }
  }

  const ano = String(selecao.ano).padStart(4, '0')
  return {
    modo: 'ANUAL',
    dataInicial: `${ano}-01-01`,
    dataFinal: `${ano}-12-31`,
    titulo: ano,
    granularidade: 'MES',
    pontos: Array.from({ length: 12 }, (_, indice) => `${ano}-${String(indice + 1).padStart(2, '0')}`),
  }
}

function selecaoParaData(modo: ModoPeriodo, dataIso: string): SelecaoPeriodo {
  const ms = msDeIso(dataIso)
  const data = new Date(ms)
  if (modo === 'SEMANAL') return { modo, ...semanaIsoDe(ms) }
  if (modo === 'MENSAL') return { modo, ano: data.getUTCFullYear(), mes: data.getUTCMonth() + 1 }
  return { modo, ano: data.getUTCFullYear() }
}

function selecaoInicial(): SelecaoPeriodo {
  return selecaoParaData('MENSAL', dataLocalIso())
}

function opcoesDeAno(selecionado: number) {
  const atual = Number(dataLocalIso().slice(0, 4))
  const primeiro = Math.min(atual - 15, selecionado)
  const ultimo = Math.max(atual + 1, selecionado)
  return Array.from({ length: ultimo - primeiro + 1 }, (_, indice) => ultimo - indice)
}

const ROTULO_SALDO: Record<ModoPeriodo, string> = {
  SEMANAL: 'Saldo da semana', MENSAL: 'Saldo do mês', ANUAL: 'Saldo do ano',
}

function SeletorPeriodo({ selecao, aoAlterar, intervalo }: {
  selecao: SelecaoPeriodo
  intervalo: IntervaloPeriodo
  aoAlterar: (selecao: SelecaoPeriodo) => void
}) {
  const id = useId()
  const anos = opcoesDeAno(selecao.ano)

  function trocarModo(modo: ModoPeriodo) {
    if (modo === selecao.modo) return
    const hoje = dataLocalIso()
    // Fora do período em curso, o 4º dia do intervalo pertence ao mesmo mês, ano e semana ISO de referência.
    const base = hoje >= intervalo.dataInicial && hoje <= intervalo.dataFinal
      ? hoje
      : isoDeMs(msDeIso(intervalo.dataInicial) + 3 * DIA_EM_MS)
    aoAlterar(selecaoParaData(modo, base))
  }

  const campoAno = (
    <label className={estilos.campoPeriodo}>
      <span>Ano</span>
      <select value={selecao.ano} onChange={(evento) => {
        const ano = Number(evento.target.value)
        if (!Number.isInteger(ano)) return
        if (selecao.modo === 'SEMANAL') {
          aoAlterar({ ...selecao, ano, semana: Math.min(selecao.semana, semanasNoAnoIso(ano)) })
        } else {
          aoAlterar({ ...selecao, ano })
        }
      }}>
        {anos.map((ano) => <option key={ano} value={ano}>{ano}</option>)}
      </select>
    </label>
  )

  return (
    <div className={estilos.seletorPeriodo}>
      <div className={estilos.campoPeriodo}>
        <span id={`${id}-modo`}>Período</span>
        <div className={estilos.modosPeriodo} role="group" aria-labelledby={`${id}-modo`}>
          {MODOS.map(({ modo, rotulo }) => (
            <button key={modo} type="button" aria-pressed={selecao.modo === modo}
              onClick={() => trocarModo(modo)}>
              {rotulo}
            </button>
          ))}
        </div>
      </div>
      {selecao.modo === 'SEMANAL' ? (
        <label className={estilos.campoPeriodo}>
          <span>Semana</span>
          <select value={selecao.semana} onChange={(evento) => {
            const semana = Number(evento.target.value)
            if (Number.isInteger(semana) && semana >= 1 && semana <= semanasNoAnoIso(selecao.ano)) {
              aoAlterar({ ...selecao, semana })
            }
          }}>
            {Array.from({ length: semanasNoAnoIso(selecao.ano) }, (_, indice) => {
              const semana = indice + 1
              const inicio = inicioSemanaIso(selecao.ano, semana)
              return (
                <option key={semana} value={semana}>
                  {`Semana ${semana} · ${diaMesNumerico.format(inicio)} a ${diaMesNumerico.format(inicio + 6 * DIA_EM_MS)}`}
                </option>
              )
            })}
          </select>
        </label>
      ) : null}
      {selecao.modo === 'MENSAL' ? (
        <label className={estilos.campoPeriodo}>
          <span>Mês</span>
          <select value={selecao.mes} onChange={(evento) => {
            const mes = Number(evento.target.value)
            if (Number.isInteger(mes) && mes >= 1 && mes <= 12) aoAlterar({ ...selecao, mes })
          }}>
            {NOMES_MESES.map((nome, indice) => <option key={nome} value={indice + 1}>{nome}</option>)}
          </select>
        </label>
      ) : null}
      {campoAno}
    </div>
  )
}

// ----- Projeção do relatório --------------------------------------------------

interface PontoSaldo { rotulo: string; saldo: number }

interface ProjecaoDashboard {
  totalEntradas: number
  totalSaidas: number
  saldo: number
  /** Saldo acumulado em centavos; vazio quando não há lançamentos no período. */
  serie: PontoSaldo[]
  categorias: Array<{ nome: string; total: number; percentual: number }>
  recentes: Array<{ id: string; data: string; descricao: string; categoria: string; tipo: TipoTransacao; valor: number }>
}

const centavos = (valor: number) => Math.round(valor * 100)
const valorValido = (valor: unknown): valor is number => typeof valor === 'number' && Number.isFinite(valor) && valor >= 0
const mesmoValor = (a: number, b: number) => Math.abs(a - b) <= 1

const compararTexto = new Intl.Collator('pt-BR', { numeric: true }).compare
const DATA_ISO = /^\d{4}-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/

/**
 * Converte o relatório restrito ao período e ao contexto exibido na projeção das quatro seções.
 * Retorna `null` quando a resposta não corresponde à consulta, está incompleta ou é inconsistente.
 */
function projetarRelatorio(
  relatorio: RelatorioResumo,
  filtros: FiltrosRelatorio,
  intervalo: IntervaloPeriodo,
  nomeContexto: string,
): ProjecaoDashboard | null {
  if (relatorio.dataInicial !== filtros.dataInicial || relatorio.dataFinal !== filtros.dataFinal) return null
  if (!Array.isArray(relatorio.contextos) || relatorio.contextos.length > 1) return null
  if (relatorio.contextos.length === 1 && relatorio.contextos[0] !== nomeContexto) return null
  if (!valorValido(relatorio.totalEntradas) || !valorValido(relatorio.totalSaidas)
      || !Number.isFinite(relatorio.saldo)) return null

  const transacoes = relatorio.transacoes
  if (!Array.isArray(transacoes) || transacoes.length !== relatorio.quantidadeTransacoes) return null

  let entradas = 0
  let saidas = 0
  const porDia = new Map<string, number>()
  const porCategoria = new Map<string, number>()

  for (const transacao of transacoes) {
    if (transacao.contexto !== nomeContexto || !valorValido(transacao.valor)
        || (transacao.tipo !== 'ENTRADA' && transacao.tipo !== 'SAIDA')
        || typeof transacao.data !== 'string' || !DATA_ISO.test(transacao.data)
        || transacao.data < filtros.dataInicial || transacao.data > filtros.dataFinal) return null

    const valor = centavos(transacao.valor)
    if (transacao.tipo === 'ENTRADA') {
      entradas += valor
    } else {
      saidas += valor
      porCategoria.set(transacao.categoria, (porCategoria.get(transacao.categoria) ?? 0) + valor)
    }
    porDia.set(transacao.data, (porDia.get(transacao.data) ?? 0) + (transacao.tipo === 'ENTRADA' ? valor : -valor))
  }

  // Os lançamentos devem cobrir integralmente os totais informados pelo relatório.
  if (!mesmoValor(entradas, centavos(relatorio.totalEntradas)) || !mesmoValor(saidas, centavos(relatorio.totalSaidas))
      || !mesmoValor(entradas - saidas, centavos(relatorio.saldo))) return null

  let serie: PontoSaldo[] = []
  if (transacoes.length > 0) {
    let movimentos: number[]
    if (intervalo.granularidade === 'DIA') {
      movimentos = intervalo.pontos.map((data) => porDia.get(data) ?? 0)
    } else {
      const porMes = new Map(intervalo.pontos.map((mes) => [mes, 0]))
      for (const { mes, entradas: entradaMes, saidas: saidaMes } of relatorio.fluxoMensal ?? []) {
        const subtotal = porMes.get(mes)
        if (subtotal === undefined || !valorValido(entradaMes) || !valorValido(saidaMes)) return null
        porMes.set(mes, subtotal + centavos(entradaMes) - centavos(saidaMes))
      }
      movimentos = [...porMes.values()]
    }

    let saldo = 0
    serie = intervalo.pontos.map((ponto, indice) => {
      saldo += movimentos[indice]
      return {
        rotulo: intervalo.granularidade === 'DIA'
          ? formatarData(ponto)
          : mesCurto.format(msDeIso(`${ponto}-01`)).replace('.', ''),
        saldo,
      }
    })
    if (!mesmoValor(saldo, entradas - saidas)) return null
  }

  const categorias = [...porCategoria]
    .sort(([nomeA, totalA], [nomeB, totalB]) => totalB - totalA || compararTexto(nomeA, nomeB))
    .slice(0, LIMITE_ITENS)
    .map(([nome, total]) => ({
      nome,
      total: total / 100,
      percentual: saidas > 0 ? Math.round((total / saidas) * 1000) / 10 : 0,
    }))

  const recentes = [...transacoes]
    .sort((a, b) => b.data.localeCompare(a.data) || compararTexto(String(b.id), String(a.id)))
    .slice(0, LIMITE_ITENS)
    .map(({ id, data, descricao, categoria, tipo, valor }) => ({
      id: String(id), data, descricao, categoria, tipo, valor,
    }))

  return {
    totalEntradas: entradas / 100,
    totalSaidas: saidas / 100,
    saldo: (entradas - saidas) / 100,
    serie,
    categorias,
    recentes,
  }
}

function projecaoVazia(): ProjecaoDashboard {
  return { totalEntradas: 0, totalSaidas: 0, saldo: 0, serie: [], categorias: [], recentes: [] }
}

// ----- Animações ---------------------------------------------------------------

const movimentoReduzido = () => typeof window.matchMedia === 'function'
  && window.matchMedia('(prefers-reduced-motion: reduce)').matches

/** Valor monetário que conta a partir do último valor exibido até o novo, em ~700 ms. */
function ValorAnimado({ valor }: { valor: number }) {
  const [exibido, definirExibido] = useState(() => movimentoReduzido() ? valor : 0)
  const anterior = useRef(exibido)

  useEffect(() => {
    const inicio = anterior.current
    if (inicio === valor || movimentoReduzido() || typeof window.requestAnimationFrame !== 'function') {
      anterior.current = valor
      definirExibido(valor)
      return
    }
    const duracao = 700
    let quadro = 0
    let comeco: number | null = null
    const passo = (agora: number) => {
      comeco ??= agora
      const progresso = Math.min((agora - comeco) / duracao, 1)
      const suavizado = 1 - (1 - progresso) ** 3
      const atual = progresso === 1 ? valor : inicio + (valor - inicio) * suavizado
      anterior.current = atual
      definirExibido(atual)
      if (progresso < 1) quadro = window.requestAnimationFrame(passo)
    }
    quadro = window.requestAnimationFrame(passo)
    return () => window.cancelAnimationFrame(quadro)
  }, [valor])

  return (
    <>
      <span aria-hidden="true">{moeda.format(exibido)}</span>
      <span className={estilos.somenteLeitor}>{moeda.format(valor)}</span>
    </>
  )
}

// ----- Gráfico ----------------------------------------------------------------

function GraficoFluxo({ intervalo, serie }: { intervalo: IntervaloPeriodo; serie: PontoSaldo[] }) {
  const id = useId()

  if (serie.length === 0) {
    return (
      <div className={estilos.estadoGrafico} role="status">
        <IconeTransacoes tamanho={22} />
        <strong>Sem movimentações neste período</strong>
        <span>Escolha outro período ou registre uma entrada ou saída.</span>
      </div>
    )
  }

  const saldos = serie.map(({ saldo }) => saldo)
  const minimo = Math.min(0, ...saldos)
  const maximo = Math.max(0, ...saldos) || (minimo === 0 ? 100 : 0)
  const altura = (valor: number) => ((maximo - valor) / (maximo - minimo)) * 100
  const meio = Math.round((maximo + minimo) / 2)
  const zeroVisivel = altura(0) > 15 && altura(0) < 85
  const niveis = [...new Set([maximo, zeroVisivel ? 0 : meio, minimo])]
  const ultimo = serie.length - 1
  const pontos = serie.map(({ saldo }, indice) => `${indice * 100 / ultimo},${altura(saldo)}`).join(' ')
  const indicesDatas = [...new Set([0, Math.round(ultimo / 4), Math.round(ultimo / 2), Math.round(ultimo * 3 / 4), ultimo])]
  const resumoAcessivel = serie.map(({ rotulo, saldo }) =>
    `${rotulo}, ${moeda.format(saldo / 100)}.`,
  ).join(' ')

  return (
    <div className={estilos.grafico}>
      <div className={estilos.gradeGrafico}>
        <div className={estilos.eixoValores} aria-hidden="true">
          {niveis.map((nivel) => (
            <span key={nivel}>
              <span className={estilos.reservaEixo}>{moeda.format(nivel / 100)}</span>
              <span className={estilos.rotuloEixo} style={{ top: `${altura(nivel)}%` }}>{moeda.format(nivel / 100)}</span>
            </span>
          ))}
        </div>
        <svg className={estilos.plotagem} role="img" viewBox="0 0 100 100" preserveAspectRatio="none"
          aria-label={`Evolução do saldo acumulado em ${intervalo.titulo}`} aria-describedby={`${id}-descricao`}>
          <desc id={`${id}-descricao`}>{resumoAcessivel}</desc>
          <defs>
            <linearGradient id={`${id}-area`} x1="0" x2="0" y1="0" y2="1">
              <stop className={estilos.areaInicio} offset="0%" />
              <stop className={estilos.areaFim} offset="100%" />
            </linearGradient>
          </defs>
          {niveis.map((nivel) => (
            <line key={nivel} x1="0" x2="100" y1={altura(nivel)} y2={altura(nivel)} />
          ))}
          <polygon points={`0,${altura(0)} ${pontos} 100,${altura(0)}`} fill={`url(#${id}-area)`} />
          <polyline className={estilos.linhaSaldo} points={pontos} />
        </svg>
        <div className={estilos.eixoDatas} aria-hidden="true">
          {indicesDatas.map((indice) => (
            <span key={indice} style={{ left: `${indice * 100 / ultimo}%` }}>{serie[indice].rotulo}</span>
          ))}
        </div>
      </div>
    </div>
  )
}

// ----- Tela -------------------------------------------------------------------

type ErroDashboard = 'sessao' | 'acesso' | 'contexto' | 'origem' | 'carregamento'

const MENSAGENS_ERRO: Record<Exclude<ErroDashboard, 'carregamento'>, string> = {
  sessao: 'A sessão mudou ou expirou. Entre novamente para acessar os dados do dashboard.',
  acesso: 'O acesso aos dados do dashboard foi negado.',
  contexto: 'O contexto ativo mudou em outra aba ou sessão. Os dados deste contexto foram ocultados.',
  origem: 'Os dados recebidos não correspondem ao período e ao contexto selecionados e foram ocultados.',
}

function classificarFalha(erro: unknown): { erro: ErroDashboard; ocultar: boolean } {
  const status = erro instanceof ErroApi ? erro.status : undefined
  if (status === 401 || status === 403) return { erro: 'acesso', ocultar: true }
  // Só falhas transitórias mantêm a última leitura; sem status não é possível descartar uma negativa de acesso.
  const transitoria = status !== undefined && (status === 408 || status === 429 || status >= 500)
  return { erro: 'carregamento', ocultar: !transitoria }
}

export function TelaApp() {
  const { sessao } = useAutenticacao()
  const [selecao, definirSelecao] = useState<SelecaoPeriodo>(selecaoInicial)
  const intervalo = useMemo(() => calcularIntervalo(selecao), [selecao])
  const usuarioId = sessao?.usuario.id
  const contextoId = sessao?.contextoAtivo.id
  const token = sessao?.token
  const exigeSelecao = sessao?.selecaoContextoNecessaria
  const escopo = useMemo(() => usuarioId && contextoId && token && !exigeSelecao
    ? { intervalo, usuarioId, contextoId, token }
    : null, [intervalo, usuarioId, contextoId, token, exigeSelecao])
  const [leitura, definirLeitura] = useState<{
    escopo: NonNullable<typeof escopo>
    projecao: ProjecaoDashboard | null
    erro: ErroDashboard | null
  } | null>(null)

  useEffect(() => {
    if (!escopo) return
    const escopoAtual = escopo
    const { intervalo, usuarioId, contextoId, token } = escopoAtual
    let ativo = true
    let consultaAtual: symbol | null = null
    let verificando = false
    let sessaoDivergente = false
    let precisaRecarregar = true

    function invalidar(erro: ErroDashboard) {
      consultaAtual = null
      precisaRecarregar = true
      definirLeitura({ escopo: escopoAtual, projecao: null, erro })
    }

    function conferirSessao() {
      const efetiva = lerSessaoAtual()
      const corresponde = efetiva?.token === token && efetiva.usuario?.id === usuarioId
        && efetiva.contextoAtivo?.id === contextoId && !efetiva.selecaoContextoNecessaria
      if (!corresponde && !sessaoDivergente) invalidar('sessao')
      sessaoDivergente = !corresponde
      return corresponde
    }

    async function confirmarContexto() {
      const contextos = await servicoContextos.listarContextos()
      const exibido = contextos.find((contexto) => contexto.id === contextoId)
      const ativos = contextos.filter((contexto) => contexto.ativo)
      return exibido?.ativo && ativos.length === 1 ? exibido : null
    }

    async function carregar() {
      if (!ativo || !conferirSessao() || consultaAtual) return
      const consulta = Symbol()
      consultaAtual = consulta
      precisaRecarregar = false

      const hoje = dataLocalIso()
      // Lançamentos não podem ser futuros: a consulta termina hoje no período em curso.
      const dataFinal = intervalo.dataFinal > hoje ? hoje : intervalo.dataFinal
      const filtros: FiltrosRelatorio = {
        dataInicial: intervalo.dataInicial,
        dataFinal,
        contextoIds: [contextoId],
      }
      const periodoFuturo = intervalo.dataInicial > hoje

      try {
        const [contexto, relatorio] = await Promise.all([
          confirmarContexto(),
          periodoFuturo ? Promise.resolve(null) : servicoFinanceiro.obterRelatorio(filtros),
        ])
        if (!ativo || consultaAtual !== consulta || !conferirSessao()) return
        if (!contexto) {
          invalidar('contexto')
          return
        }
        const projecao = relatorio ? projetarRelatorio(relatorio, filtros, intervalo, contexto.nome) : projecaoVazia()
        if (!projecao) {
          invalidar('origem')
          return
        }
        definirLeitura({ escopo: escopoAtual, projecao, erro: null })
      } catch (erro) {
        if (!ativo || consultaAtual !== consulta || !conferirSessao()) return
        const falha = classificarFalha(erro)
        precisaRecarregar = true
        definirLeitura((anterior) => ({
          escopo: escopoAtual,
          projecao: !falha.ocultar && anterior?.escopo === escopoAtual ? anterior.projecao : null,
          erro: falha.erro,
        }))
      } finally {
        if (consultaAtual === consulta) consultaAtual = null
      }
    }

    /**
     * Verificação leve: confirma o contexto ativo no servidor sem reconsultar o relatório.
     * O relatório só é refeito quando a leitura foi invalidada ou ao voltar à aba, após a confirmação.
     */
    async function verificarContexto() {
      if (!ativo || document.visibilityState !== 'visible' || !conferirSessao()) return
      if (consultaAtual || verificando) return
      verificando = true
      try {
        const contexto = await confirmarContexto()
        if (!ativo || consultaAtual || !conferirSessao()) return
        if (!contexto) invalidar('contexto')
        else if (precisaRecarregar) void carregar()
      } catch (erro) {
        if (!ativo || consultaAtual || !conferirSessao()) return
        const falha = classificarFalha(erro)
        if (falha.ocultar) invalidar(falha.erro)
      } finally {
        verificando = false
      }
    }

    function aoAlterarArmazenamento(evento: StorageEvent) {
      if (evento.key !== CHAVE_SESSAO && evento.key !== null) return
      if (!conferirSessao()) return
      if (evento.storageArea === window.localStorage && window.sessionStorage.getItem(CHAVE_SESSAO)) return

      // O armazenamento pode ter voltado à sessão atual enquanto os eventos aguardavam entrega.
      consultaAtual = null
      definirLeitura({ escopo: escopoAtual, projecao: null, erro: null })
      void carregar()
    }

    function aoAlterarVisibilidade() {
      if (document.visibilityState !== 'visible') return
      // Ao voltar à aba, a leitura é refeita por completo com o contexto reconfirmado.
      precisaRecarregar = true
      void verificarContexto()
    }

    window.addEventListener('storage', aoAlterarArmazenamento)
    document.addEventListener('visibilitychange', aoAlterarVisibilidade)
    void carregar()
    const verificacao = window.setInterval(() => void verificarContexto(), INTERVALO_VERIFICACAO_MS)
    return () => {
      ativo = false
      window.clearInterval(verificacao)
      window.removeEventListener('storage', aoAlterarArmazenamento)
      document.removeEventListener('visibilitychange', aoAlterarVisibilidade)
    }
  }, [escopo])

  if (!sessao) return null

  const leituraAtual = leitura?.escopo === escopo ? leitura : null
  const dashboard = leituraAtual?.projecao
  const erro = leituraAtual?.erro
  const mensagemErro = erro && erro !== 'carregamento'
    ? MENSAGENS_ERRO[erro]
    : dashboard
      ? 'Não foi possível atualizar o resumo deste período. A última leitura continua visível.'
      : 'Não foi possível carregar o resumo deste período. Uma nova tentativa será feita em instantes.'
  const taxaDisponivel = dashboard && dashboard.totalEntradas > 0
    ? (dashboard.saldo / dashboard.totalEntradas) * 100
    : 0

  return (
    <div className={estilos.pagina}>
      <header className={estilos.cabecalhoPagina}>
        <div>
          <p>Olá, {sessao.usuario.nome}</p>
          <h1>Visão geral</h1>
          <span>{sessao.contextoAtivo.nome} · {intervalo.titulo}</span>
        </div>
        <div className={estilos.acoesCabecalho}>
          <SeletorPeriodo selecao={selecao} intervalo={intervalo} aoAlterar={definirSelecao} />
          <Link aria-label="Nova transação" className={estilos.acaoPrimaria} to="/app/transacoes">
            <IconeMais tamanho={16} /> Nova transação
          </Link>
        </div>
      </header>

      {erro ? (
        <div className={estilos.avisoErro} role="alert">
          {mensagemErro}
        </div>
      ) : null}

      {dashboard ? (
        <div key={`${intervalo.dataInicial}:${intervalo.dataFinal}:${contextoId}`} className={estilos.conteudo}>
          <section className={estilos.faixaResumo} aria-label={`Resumo de ${intervalo.titulo}`}>
            <div className={estilos.saldoPrincipal}>
              <span>{ROTULO_SALDO[intervalo.modo]}</span>
              <strong className={dashboard.saldo < 0 ? estilos.negativo : ''}>
                <ValorAnimado valor={dashboard.saldo} />
              </strong>
              <small>{taxaDisponivel.toLocaleString('pt-BR', { maximumFractionDigits: 1 })}% disponível</small>
            </div>
            <div className={estilos.indicador}>
              <span><i className={estilos.iconeEntrada}><IconeSetaCima tamanho={14} /></i>Entradas</span>
              <strong><ValorAnimado valor={dashboard.totalEntradas} /></strong>
            </div>
            <div className={estilos.indicador}>
              <span><i className={estilos.iconeSaida}><IconeSetaBaixo tamanho={14} /></i>Saídas</span>
              <strong><ValorAnimado valor={dashboard.totalSaidas} /></strong>
            </div>
          </section>
          <div className={estilos.gradeAnalise}>
            <section className={estilos.painelFluxo}>
              <header>
                <h2>Fluxo de caixa</h2>
                <span>{intervalo.granularidade === 'DIA' ? 'Saldo acumulado por dia' : 'Saldo acumulado por mês'}</span>
              </header>
              <GraficoFluxo intervalo={intervalo} serie={dashboard.serie} />
            </section>
            <section className={estilos.painelCategorias}>
              <header><h2>Principais categorias</h2></header>
              {dashboard.categorias.length === 0 ? (
                <div className={estilos.estadoCategorias} role="status">Nenhuma saída registrada no período.</div>
              ) : (
                <ol>
                  {dashboard.categorias.map((categoria, posicao) => {
                    const percentual = Math.max(0, Math.min(categoria.percentual, 100))
                    return (
                      <li key={categoria.nome} style={{ '--ordem': posicao } as CSSProperties}>
                        <div>
                          <span>{categoria.nome}</span>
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
              <h2>Transações recentes</h2>
              <Link to="/app/transacoes">Ver todas</Link>
            </header>
            {dashboard.recentes.length === 0 ? (
              <div className={estilos.estadoVazio}>
                <IconeCarteira tamanho={24} />
                <strong>Nenhuma transação neste período</strong>
                <Link to="/app/transacoes">Ir para transações</Link>
              </div>
            ) : (
              <div className={estilos.listaRecentes}>
                {dashboard.recentes.map((transacao, posicao) => (
                  <article key={transacao.id} style={{ '--ordem': posicao } as CSSProperties}>
                    <span className={transacao.tipo === 'ENTRADA' ? estilos.movimentoEntrada : estilos.movimentoSaida}>
                      {transacao.tipo === 'ENTRADA' ? <IconeSetaCima tamanho={14} /> : <IconeSetaBaixo tamanho={14} />}
                    </span>
                    <div><strong>{transacao.descricao}</strong><small>{transacao.categoria}</small></div>
                    <time dateTime={transacao.data}>{formatarData(transacao.data)}</time>
                    <b className={transacao.tipo === 'ENTRADA' ? estilos.valorEntrada : ''}>
                      {transacao.tipo === 'ENTRADA' ? '+' : '−'} {moeda.format(transacao.valor)}
                    </b>
                  </article>
                ))}
              </div>
            )}
          </section>
        </div>
      ) : !erro && <div className={estilos.carregando} role="status">Carregando o resumo do período…</div>}
    </div>
  )
}

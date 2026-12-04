import { useEffect, useState } from 'react'
import { Link, useNavigate, useParams } from 'react-router-dom'
import { useAutenticacao } from '../autenticacao/useAutenticacao'
import { Botao } from '../componentes/Botao'
import { LogoJi } from '../componentes/LogoJi'
import { Mensagem } from '../componentes/Mensagem'
import { servicoContextos } from '../servicos/instanciaAutenticacao'
import { ErroApi } from '../tipos/api'
import type { ConviteContexto, StatusConvite } from '../tipos/autenticacao'
import estilos from './Contextos.module.css'

export function TelaConvitePublico() {
  const { token = '' } = useParams()
  const { sessao, recarregarContextos } = useAutenticacao()
  const navegar = useNavigate()
  const [convite, definirConvite] = useState<ConviteContexto | null>(null)
  const [erro, definirErro] = useState('')
  const [processando, definirProcessando] = useState(false)
  const [aceiteConfirmado, definirAceiteConfirmado] = useState(false)
  const [falhaAtualizacao, definirFalhaAtualizacao] = useState(false)

  useEffect(() => {
    servicoContextos.detalharConvite(token)
      .then((resultado) => { definirConvite(resultado); definirErro('') })
      .catch((erro: unknown) => definirErro(erro instanceof ErroApi && erro.codigo === 'convite-invalido'
        ? 'Não foi possível localizar este convite. Se você recebeu outro link, tente trocar de conta.'
        : 'Não foi possível carregar este convite.'))
  }, [token])

  async function aceitar() {
    if (!convite) return
    definirProcessando(true)
    try {
      await servicoContextos.aceitarConvite(convite.id)
      definirAceiteConfirmado(true)
      try { await recarregarContextos(); navegar('/app/contextos', { replace: true }) } catch { definirFalhaAtualizacao(true) }
    } catch (erro: unknown) {
      if (erro instanceof ErroApi && erro.codigo === 'convite-indisponivel') definirErro('Este convite expirou ou já foi respondido e não pode mais ser aceito.')
      else if (erro instanceof ErroApi && erro.codigo === 'participacao-existente') definirErro('Você já participa deste contexto. Troque de conta se recebeu o link para outra pessoa.')
      else definirErro('Não foi possível aceitar este convite. Use a conta cujo e-mail recebeu o link.')
    } finally {
      definirProcessando(false)
    }
  }

  return (
    <main className={estilos.selecaoPagina}>
      <section className={estilos.convitePainel}>
        <LogoJi tamanho={44} />
        {erro ? <Mensagem tom={aceiteConfirmado ? 'sucesso' : 'erro'}>{erro}</Mensagem> : convite ? (
          <>
            <div className={estilos.selecaoCabecalho}>
              <p>Convite para colaborar</p>
              <h1>{convite.contextoNome}</h1>
              <span>{convite.convidadoPor} convidou você como {convite.papelProposto.toLocaleLowerCase('pt-BR')}.</span>
            </div>
            {aceiteConfirmado ? <Mensagem tom="sucesso">Convite aceito com sucesso.</Mensagem> : null}
            {falhaAtualizacao ? (
              <>
                <Mensagem tom="informativa">O aceite foi confirmado, mas seus contextos ainda não foram atualizados.</Mensagem>
                <Botao larguraTotal carregando={processando} onClick={async () => {
                  definirProcessando(true)
                  try { await recarregarContextos(); definirFalhaAtualizacao(false); navegar('/app/contextos', { replace: true }) } catch { /* mantém o estado confirmado */ } finally { definirProcessando(false) }
                }}>Atualizar contextos</Botao>
              </>
            ) : null}
            <p>Use a conta cujo e-mail recebeu este link para responder ao convite.</p>
            {convite.status !== 'PENDENTE' ? (
              <Mensagem tom="informativa">Este convite está {rotuloStatus(convite.status)} e não pode mais ser aceito.</Mensagem>
            ) : sessao && !aceiteConfirmado ? (
              <Botao larguraTotal carregando={processando} onClick={aceitar}>Aceitar convite</Botao>
            ) : (
              <Link
                className={estilos.linkPrimario}
                to="/entrar"
                state={{ de: `/convite/${token}` }}
              >Entrar para responder</Link>
            )}
            <small className={estilos.validade}>Válido até {new Date(convite.dataExpiracao).toLocaleString('pt-BR')}</small>
          </>
        ) : <p className={estilos.estadoVazio}>Carregando convite…</p>}
      </section>
    </main>
  )
}

function rotuloStatus(status: StatusConvite) {
  return ({ PENDENTE: 'pendente', ACEITO: 'aceito', RECUSADO: 'recusado', EXPIRADO: 'expirado', CANCELADO: 'cancelado' } as const)[status]
}

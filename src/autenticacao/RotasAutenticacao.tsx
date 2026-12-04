import type { ReactNode } from 'react'
import { Navigate, useLocation } from 'react-router-dom'
import { useAutenticacao } from './useAutenticacao'
import { destinoInternoOuPadrao } from '../servicos/avisosNavegacao'
import estilos from '../telas/Autenticacao.module.css'

function AguardeSessao() {
  return (
    <main className={estilos.paginaAutenticacao} aria-busy="true" aria-label="Carregando sessão">
      <span className={estilos.carregandoPagina} aria-hidden="true" />
    </main>
  )
}

export function RotaProtegida({ children }: { children: ReactNode }) {
  const { sessao, carregandoSessao } = useAutenticacao()
  const localizacao = useLocation()

  if (carregandoSessao) return <AguardeSessao />
  if (!sessao) {
    return <Navigate to="/entrar" replace state={{ de: destinoInternoOuPadrao(`${localizacao.pathname}${localizacao.search}${localizacao.hash}`) }} />
  }
  if (sessao.selecaoContextoNecessaria && localizacao.pathname !== '/selecionar-contexto') {
    return <Navigate to="/selecionar-contexto" replace state={{ de: destinoInternoOuPadrao(`${localizacao.pathname}${localizacao.search}${localizacao.hash}`) }} />
  }
  return children
}

export function RotaPublica({ children }: { children: ReactNode }) {
  const { sessao, carregandoSessao } = useAutenticacao()
  const localizacao = useLocation()
  if (carregandoSessao) return <AguardeSessao />
  if (sessao) {
    const estado = localizacao.state as { de?: string } | null
    const destino = destinoInternoOuPadrao(estado?.de)
    return <Navigate
      to={sessao.selecaoContextoNecessaria ? '/selecionar-contexto' : destino}
      replace
      state={sessao.selecaoContextoNecessaria ? { de: destino } : undefined}
    />
  }
  return children
}

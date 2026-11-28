import { useId, useRef, useState } from 'react'
import { NavLink, Outlet, useLocation, useNavigate } from 'react-router-dom'
import { useAutenticacao } from '../autenticacao/useAutenticacao'
import { Botao } from './Botao'
import {
  IconeChevronBaixo,
  IconeConfiguracoes,
  IconeCarteira,
  IconeEtiqueta,
  IconeInicio,
  IconeSair,
  IconeTransacoes,
  IconeUsuario,
  IconeEmail,
  IconeRelatorio,
  IconeUpload,
} from './Icones'
import { LogoJi } from './LogoJi'
import estilos from './LayoutApp.module.css'

const titulos = new Map([
  ['/app', 'Dashboard'],
  ['/app/transacoes', 'Transações'],
  ['/app/importacoes', 'Importações'],
  ['/app/orcamentos', 'Orçamentos'],
  ['/app/categorias', 'Categorias'],
  ['/app/relatorios', 'Relatórios'],
  ['/app/contextos', 'Contextos'],
  ['/app/convites', 'Meus convites'],
  ['/app/colaboracao', 'Equipe do contexto'],
  ['/app/configuracoes', 'Configurações'],
])

export function LayoutApp() {
  const { sessao, sair, selecionarContexto } = useAutenticacao()
  const navegar = useNavigate()
  const { pathname, hash } = useLocation()
  const [saindo, definirSaindo] = useState(false)
  const [selecionando, definirSelecionando] = useState('')

  const [recolhida, definirRecolhida] = useState(false)
  const [menuAberto, definirMenuAberto] = useState(false)
  const botaoMenu = useRef<HTMLButtonElement>(null)
  const descricaoContextoId = useId()

  function fecharMenu() {
    definirMenuAberto(false)
    botaoMenu.current?.focus()
  }

  if (!sessao) return null

  async function encerrarSessao() {
    definirSaindo(true)
    try {
      await sair()
      navegar('/entrar', { replace: true })
    } finally {
      definirSaindo(false)
    }
  }

  async function trocarContexto(contextoId: string) {
    if (contextoId === sessao?.contextoAtivo.id) return
    definirSelecionando(contextoId)
    try {
      await selecionarContexto(contextoId)
    } finally {
      definirSelecionando('')
    }
  }

  const iniciais = `${sessao.usuario.nome[0] ?? ''}${sessao.usuario.sobrenome[0] ?? ''}`

  return (
    <div className={estilos.aplicacao}>
      <header className={estilos.cabecalho}>
        <button ref={botaoMenu} type="button" className={estilos.botaoMenu} aria-controls="navegacao-principal"
          aria-expanded={menuAberto} aria-label="Abrir navegação" onClick={() => definirMenuAberto(!menuAberto)}
          onKeyDown={(evento) => { if (evento.key === 'Escape' && menuAberto) fecharMenu() }}>
          <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
            <path d="M4 6h16M4 12h16M4 18h16" />
          </svg>
        </button>
        <nav className={estilos.caminho} aria-label="Localização">
          <NavLink to="/app">Início</NavLink>
          <span aria-hidden="true">/</span>
          <span aria-current="page">{hash === '#perfil' ? 'Perfil' : titulos.get(pathname)}</span>
        </nav>
        <div className={estilos.acoesCabecalho}>
          <details className={estilos.menuContexto}>
            <summary className={estilos.contexto} aria-label="Contexto ativo" aria-describedby={descricaoContextoId}>
              <span>{sessao.contextoAtivo.nome}</span>
              <small>{sessao.contextoAtivo.tipo} · {sessao.contextoAtivo.papel}</small>
              <IconeChevronBaixo tamanho={14} />
            </summary>
            <span id={descricaoContextoId} className={estilos.somenteLeitor}>
              {sessao.contextoAtivo.nome}, {sessao.contextoAtivo.tipo.toLocaleLowerCase('pt-BR')}, papel {sessao.contextoAtivo.papel.toLocaleLowerCase('pt-BR')}
            </span>
            <div className={estilos.listaContextos}>
              <p>Trocar contexto</p>
              {sessao.contextos.map((contexto) => (
                <button
                  key={contexto.id}
                  type="button"
                  className={contexto.id === sessao.contextoAtivo.id ? estilos.contextoAtivo : ''}
                  disabled={Boolean(selecionando)}
                  onClick={() => trocarContexto(contexto.id)}
                >
                  <span>{contexto.nome}</span>
                  <small>{contexto.id === sessao.contextoAtivo.id ? 'Ativo' : contexto.papel.toLocaleLowerCase('pt-BR')}</small>
                </button>
              ))}
              <NavLink to="/app/contextos">Gerenciar contextos</NavLink>
            </div>
          </details>
          <details className={estilos.menuUsuario}>
            <summary aria-label="Abrir menu do usuário">
              <span className={estilos.avatar}>{iniciais}</span>
              <span className={estilos.nomeCurto}>{sessao.usuario.nome}</span>
              <IconeChevronBaixo tamanho={14} />
            </summary>
            <div className={estilos.menuFlutuante} onClick={(evento) => {
              if (evento.target instanceof Element && evento.target.closest('a')) {
                evento.currentTarget.closest('details')?.removeAttribute('open')
              }
            }}>
              <div className={estilos.identidade}>
                <strong>{sessao.usuario.nomeCompleto}</strong>
                <span>{sessao.usuario.email}</span>
              </div>
              <NavLink className={estilos.atalhoMenu} to="/app/configuracoes#perfil">
                <IconeUsuario tamanho={17} /> Perfil
              </NavLink>
              <NavLink className={estilos.atalhoMenu} to="/app/configuracoes#preferencias">
                <IconeConfiguracoes tamanho={17} /> Configurações
              </NavLink>
              <Botao
                variante="fantasma"
                larguraTotal
                icone={<IconeSair tamanho={17} />}
                carregando={saindo}
                onClick={encerrarSessao}
              >
                Sair
              </Botao>
            </div>
          </details>
        </div>
      </header>

      <div className={`${estilos.corpo} ${recolhida ? estilos.recolhida : ''}`}>
        {menuAberto && <button type="button" className={estilos.fundoMenu} aria-label="Fechar navegação" onClick={fecharMenu} />}
        <aside id="navegacao-principal" className={`${estilos.barraLateral} ${menuAberto ? estilos.menuAberto : ''}`}
          aria-label="Navegação principal" onKeyDown={(evento) => { if (evento.key === 'Escape' && menuAberto) fecharMenu() }}>
          <div className={estilos.topoLateral}>
            <NavLink to="/app" aria-label="Ji — início" onClick={() => definirMenuAberto(false)}>
              <LogoJi tamanho={26} somenteSimbolo />
            </NavLink>
            <button type="button" className={estilos.recolher} aria-label={recolhida ? 'Expandir navegação' : 'Recolher navegação'}
              onClick={() => definirRecolhida(!recolhida)}>{recolhida ? '»' : '«'}</button>
          </div>
          <nav onClick={(evento) => { if (evento.target instanceof Element && evento.target.closest('a')) definirMenuAberto(false) }}>
            <NavLink
              to="/app"
              end
              aria-label="Visão geral"
              className={({ isActive }) => `${estilos.itemNavegacao} ${isActive ? estilos.ativo : ''}`}
            >
              <IconeInicio tamanho={19} /> <span>Dashboard</span>
            </NavLink>
            <NavLink
              to="/app/transacoes"
              aria-label="Transações"
              className={({ isActive }) => `${estilos.itemNavegacao} ${isActive ? estilos.ativo : ''}`}
            >
              <IconeTransacoes tamanho={19} /> <span>Transações</span>
            </NavLink>
            <NavLink
              to="/app/importacoes"
              aria-label="Importar transações"
              className={({ isActive }) => `${estilos.itemNavegacao} ${isActive ? estilos.ativo : ''}`}
            >
              <IconeUpload tamanho={19} /> <span>Importações</span>
            </NavLink>
            <NavLink
              to="/app/orcamentos"
              aria-label="Orçamentos"
              className={({ isActive }) => `${estilos.itemNavegacao} ${isActive ? estilos.ativo : ''}`}
            >
              <IconeCarteira tamanho={19} /> <span>Orçamentos</span>
            </NavLink>
            <NavLink
              to="/app/categorias"
              aria-label="Categorias"
              className={({ isActive }) => `${estilos.itemNavegacao} ${isActive ? estilos.ativo : ''}`}
            >
              <IconeEtiqueta tamanho={19} /> <span>Categorias</span>
            </NavLink>
            <NavLink
              to="/app/relatorios"
              aria-label="Relatórios"
              className={({ isActive }) => `${estilos.itemNavegacao} ${isActive ? estilos.ativo : ''}`}
            >
              <IconeRelatorio tamanho={19} /> <span>Relatórios</span>
            </NavLink>
            <NavLink
              to="/app/contextos"
              aria-label="Contextos"
              className={({ isActive }) => `${estilos.itemNavegacao} ${isActive ? estilos.ativo : ''}`}
            >
              <IconeUsuario tamanho={19} /> <span>Contextos</span>
            </NavLink>
            <NavLink
              to="/app/convites"
              aria-label="Meus convites"
              className={({ isActive }) => `${estilos.itemNavegacao} ${isActive ? estilos.ativo : ''}`}
            >
              <IconeEmail tamanho={19} /> <span>Meus convites</span>
            </NavLink>
            <NavLink
              to="/app/colaboracao"
              aria-label="Equipe do contexto"
              className={({ isActive }) => `${estilos.itemNavegacao} ${isActive ? estilos.ativo : ''}`}
            >
              <IconeUsuario tamanho={19} /> <span>Equipe</span>
            </NavLink>
            <NavLink
              to="/app/configuracoes"
              aria-label="Configurações"
              className={({ isActive }) => `${estilos.itemNavegacao} ${isActive ? estilos.ativo : ''}`}
            >
              <IconeConfiguracoes tamanho={19} /> <span>Configurações</span>
            </NavLink>
          </nav>
        </aside>
        <main className={estilos.principal}>
          <Outlet key={sessao.contextoAtivo.id} />
        </main>
      </div>
    </div>
  )
}

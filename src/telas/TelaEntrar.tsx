import { zodResolver } from '@hookform/resolvers/zod'
import { useForm } from 'react-hook-form'
import { Link, useLocation, useNavigate } from 'react-router-dom'
import { useEffect, useState } from 'react'
import { useAutenticacao } from '../autenticacao/useAutenticacao'
import { Botao } from '../componentes/Botao'
import { CampoFormulario } from '../componentes/CampoFormulario'
import { Checkbox } from '../componentes/Checkbox'
import { LayoutAutenticacao } from '../componentes/LayoutAutenticacao'
import { Mensagem } from '../componentes/Mensagem'
import type { DadosLogin } from '../validacoes/esquemasAutenticacao'
import { esquemaLogin } from '../validacoes/esquemasAutenticacao'
import { destinoInternoOuPadrao, limparAvisoEncerramento, obterAvisoEncerramento } from '../servicos/avisosNavegacao'
import estilos from './Autenticacao.module.css'

interface EstadoNavegacao {
  mensagem?: string
  de?: string
}

export function TelaEntrar() {
  const { entrar } = useAutenticacao()
  const navegar = useNavigate()
  const localizacao = useLocation()
  const estado = localizacao.state as EstadoNavegacao | null
  const [avisoEncerramento] = useState(obterAvisoEncerramento)
  const mensagemNavegacao = avisoEncerramento ?? estado?.mensagem
  const [erroGeral, definirErroGeral] = useState('')
  const [senhaVisivel, definirSenhaVisivel] = useState(false)
  const {
    register,
    handleSubmit,
    formState: { errors, isSubmitting },
  } = useForm<DadosLogin>({
    resolver: zodResolver(esquemaLogin),
    defaultValues: {
      email: '',
      senha: '',
      lembrar: false,
    },
  })

  useEffect(() => {
    if (avisoEncerramento) limparAvisoEncerramento()
  }, [avisoEncerramento])

  async function autenticar(dados: DadosLogin) {
    definirErroGeral('')
    try {
      const sessao = await entrar(dados)
      navegar(
        sessao.selecaoContextoNecessaria
          ? '/selecionar-contexto'
          : destinoInternoOuPadrao(estado?.de),
        { replace: true, state: sessao.selecaoContextoNecessaria ? { de: destinoInternoOuPadrao(estado?.de) } : undefined },
      )
    } catch {
      definirErroGeral('Não foi possível entrar. Confira o e-mail e a senha.')
    }
  }

  return (
    <LayoutAutenticacao
      titulo="Entrar na sua conta"
      subtitulo="Bem-vinda de volta. Continue de onde parou."
      tamanhoLogo={44}
    >
      <form className={estilos.formulario} onSubmit={handleSubmit(autenticar)} noValidate>
        {mensagemNavegacao ? <Mensagem tom="sucesso">{mensagemNavegacao}</Mensagem> : null}
        {erroGeral ? <Mensagem tom="erro">{erroGeral}</Mensagem> : null}
        <CampoFormulario
          id="email"
          rotulo="E-mail"
          type="email"
          inputMode="email"
          autoComplete="email"
          placeholder="você@email.com"
          erro={errors.email?.message}
          {...register('email')}
        />
        <CampoFormulario
          id="senha"
          rotulo="Senha"
          type={senhaVisivel ? 'text' : 'password'}
          autoComplete="current-password"
          placeholder="••••••••"
          erro={errors.senha?.message}
          sufixo={(
            <button
              type="button"
              aria-label={senhaVisivel ? 'Ocultar senha' : 'Mostrar senha'}
              aria-pressed={senhaVisivel}
              onClick={() => definirSenhaVisivel((visivel) => !visivel)}
            >
              <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                <path d="M2 12s3.6-7 10-7 10 7 10 7-3.6 7-10 7S2 12 2 12Z" />
                <circle cx="12" cy="12" r="3" />
                {senhaVisivel ? <path d="m3 3 18 18" /> : null}
              </svg>
            </button>
          )}
          {...register('senha')}
        />
        <div className={estilos.linhaOpcoes}>
          <Checkbox {...register('lembrar')}>Lembrar-me</Checkbox>
          <Link className={estilos.link} to="/recuperar-senha">Esqueci minha senha</Link>
        </div>
        <Botao type="submit" larguraTotal carregando={isSubmitting}>
          Entrar
        </Botao>
      </form>
      <div className={estilos.rodapeAutenticacao}>
        Não tem uma conta? <Link className={estilos.link} to="/cadastro" state={{ de: destinoInternoOuPadrao(estado?.de) }}>Criar conta</Link>
      </div>
    </LayoutAutenticacao>
  )
}

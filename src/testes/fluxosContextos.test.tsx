import { render, screen } from '@testing-library/react'
import usuario from '@testing-library/user-event'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { MemoryRouter } from 'react-router-dom'
import { App } from '../App'
import { ProvedorAutenticacao } from '../autenticacao/ProvedorAutenticacao'
import { definirDestinatarioConviteMock, reiniciarAutenticacaoMock } from '../mocks/ServicoAutenticacaoMock'
import { ProvedorTema } from '../tema/ProvedorTema'
import { servicoAutenticacao, servicoContextos } from '../servicos/instanciaAutenticacao'
import { ErroApi } from '../tipos/api'

const EMAIL_DEMONSTRACAO = 'filipe.lopes@email.com'
const SENHA_DEMONSTRACAO = 'Ji@12345'

function renderizar(rota = '/entrar') {
  return render(
    <MemoryRouter initialEntries={[rota]}>
      <ProvedorAutenticacao>
        <ProvedorTema><App /></ProvedorTema>
      </ProvedorAutenticacao>
    </MemoryRouter>,
  )
}

async function entrar(pessoa: ReturnType<typeof usuario.setup>) {
  await pessoa.type(await screen.findByLabelText('E-mail'), EMAIL_DEMONSTRACAO)
  await pessoa.type(screen.getByLabelText('Senha'), SENHA_DEMONSTRACAO)
  await pessoa.click(screen.getByRole('button', { name: 'Entrar' }))
  await screen.findByRole('heading', { name: 'Visão geral' })
}

describe('fluxos de contextos e convites', () => {
  beforeEach(reiniciarAutenticacaoMock)

  it('cria um contexto e exige seleção no próximo login', async () => {
    const pessoa = usuario.setup()
    renderizar()
    await entrar(pessoa)

    await pessoa.click(screen.getByRole('link', { name: 'Contextos' }))
    await screen.findByRole('heading', { name: 'Meus contextos' })
    await pessoa.click(screen.getByRole('button', { name: 'Novo contexto' }))
    await pessoa.type(screen.getByLabelText('Nome do contexto'), 'Casa compartilhada')
    await pessoa.click(screen.getByRole('button', { name: 'Criar contexto' }))
    expect((await screen.findAllByText('Casa compartilhada')).length).toBeGreaterThan(0)

    await pessoa.click(screen.getByLabelText('Abrir menu do usuário'))
    await pessoa.click(screen.getByRole('button', { name: 'Sair' }))
    await pessoa.type(await screen.findByLabelText('E-mail'), EMAIL_DEMONSTRACAO)
    await pessoa.type(screen.getByLabelText('Senha'), SENHA_DEMONSTRACAO)
    await pessoa.click(screen.getByRole('button', { name: 'Entrar' }))

    expect(await screen.findByRole('heading', { name: 'Onde você quer entrar?' })).toBeInTheDocument()
    await pessoa.click(screen.getByText('Casa compartilhada'))
    await pessoa.click(screen.getByRole('button', { name: 'Continuar' }))
    expect(await screen.findByLabelText('Contexto ativo')).toHaveTextContent('Casa compartilhada')
  })

  it('aceita convite pendente e adiciona o contexto recebido', async () => {
    const pessoa = usuario.setup()
    renderizar()
    await entrar(pessoa)

    await pessoa.click(screen.getByRole('link', { name: 'Meus convites' }))
    expect((await screen.findAllByText('Família Oliveira')).length).toBeGreaterThan(0)
    await pessoa.click(screen.getAllByRole('button', { name: 'Aceitar' })[0])
    expect(await screen.findByText('aceito')).toBeInTheDocument()

    await pessoa.click(screen.getByLabelText('Contexto ativo'))
    expect(await screen.findByRole('button', { name: /Família Oliveira/i })).toBeInTheDocument()
  })

  it('mostra o convite por link antes da autenticação', async () => {
    renderizar('/convite/convite-demonstracao')
    expect(await screen.findByRole('heading', { name: 'Família Oliveira' })).toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'Entrar para responder' })).toBeInTheDocument()
  })

  it('retorna ao convite depois do login iniciado pelo link público', async () => {
    const pessoa = usuario.setup()
    renderizar('/convite/convite-demonstracao')
    await pessoa.click(await screen.findByRole('link', { name: 'Entrar para responder' }))
    await pessoa.type(await screen.findByLabelText('E-mail'), EMAIL_DEMONSTRACAO)
    await pessoa.type(screen.getByLabelText('Senha'), SENHA_DEMONSTRACAO)
    await pessoa.click(screen.getByRole('button', { name: 'Entrar' }))
    expect(await screen.findByRole('heading', { name: 'Família Oliveira' })).toBeInTheDocument()
  })

  it('preserva o convite ao voltar do cadastro para o login de uma conta existente', async () => {
    const pessoa = usuario.setup()
    renderizar('/convite/convite-demonstracao')
    await pessoa.click(await screen.findByRole('link', { name: 'Entrar para responder' }))
    await pessoa.click(await screen.findByRole('link', { name: 'Criar conta' }))
    await pessoa.click(await screen.findByRole('link', { name: /^Entrar$/ }))
    await pessoa.type(await screen.findByLabelText('E-mail'), EMAIL_DEMONSTRACAO)
    await pessoa.type(screen.getByLabelText('Senha'), SENHA_DEMONSTRACAO)
    await pessoa.click(screen.getByRole('button', { name: 'Entrar' }))

    expect(await screen.findByRole('heading', { name: 'Família Oliveira' })).toBeInTheDocument()
  })

  it('preserva o link do convite ao exigir seleção de contexto', async () => {
    const pessoa = usuario.setup()
    await servicoAutenticacao.entrar({ email: EMAIL_DEMONSTRACAO, senha: SENHA_DEMONSTRACAO, lembrar: false })
    await servicoContextos.criarContexto('Contexto alternativo')
    await servicoAutenticacao.encerrarSessao()
    renderizar('/convite/convite-demonstracao')
    await pessoa.click(await screen.findByRole('link', { name: 'Entrar para responder' }))
    await pessoa.type(await screen.findByLabelText('E-mail'), EMAIL_DEMONSTRACAO)
    await pessoa.type(screen.getByLabelText('Senha'), SENHA_DEMONSTRACAO)
    await pessoa.click(screen.getByRole('button', { name: 'Entrar' }))
    expect(await screen.findByRole('heading', { name: 'Onde você quer entrar?' })).toBeInTheDocument()
    await pessoa.click(screen.getByText('Contexto alternativo'))
    await pessoa.click(screen.getByRole('button', { name: 'Continuar' }))
    expect(await screen.findByRole('heading', { name: 'Família Oliveira' })).toBeInTheDocument()
  })

  it('mostra erro neutro e não aceita convite para conta divergente', async () => {
    const pessoa = usuario.setup()
    await servicoAutenticacao.cadastrarUsuario({ nome: 'Divergente', sobrenome: 'Sintética', email: 'divergente.ui@example.test', senha: 'Senha!123', aceitouTermos: true })
    renderizar('/convite/convite-demonstracao')
    await pessoa.click(await screen.findByRole('link', { name: 'Entrar para responder' }))
    await pessoa.clear(await screen.findByLabelText('E-mail'))
    await pessoa.type(screen.getByLabelText('E-mail'), 'divergente.ui@example.test')
    await pessoa.type(screen.getByLabelText('Senha'), 'Senha!123')
    await pessoa.click(screen.getByRole('button', { name: 'Entrar' }))
    await pessoa.click(await screen.findByRole('button', { name: 'Aceitar convite' }))
    expect(await screen.findByText(/Use a conta cujo e-mail recebeu o link/i)).toBeInTheDocument()
    expect(screen.queryByText('Convite aceito com sucesso.')).not.toBeInTheDocument()
  })

  it('explica que um convite expirado ou respondido não pode ser aceito', async () => {
    const pessoa = usuario.setup()
    await servicoAutenticacao.entrar({ email: EMAIL_DEMONSTRACAO, senha: SENHA_DEMONSTRACAO, lembrar: false })
    const aceitar = vi.spyOn(servicoContextos, 'aceitarConvite').mockRejectedValueOnce(
      new ErroApi('convite-indisponivel', 'O convite expirou ou já foi respondido.', {}, 400),
    )
    renderizar('/convite/convite-demonstracao')
    await pessoa.click(await screen.findByRole('button', { name: 'Aceitar convite' }))

    expect(await screen.findByText('Este convite expirou ou já foi respondido e não pode mais ser aceito.')).toBeInTheDocument()
    aceitar.mockRestore()
  })

  it('cadastra convidada pela tela e aceita o convite ao retornar ao link', async () => {
    const pessoa = usuario.setup()
    renderizar('/convite/convite-cadastro')
    await pessoa.click(await screen.findByRole('link', { name: 'Entrar para responder' }))
    await pessoa.click(await screen.findByRole('link', { name: 'Criar conta' }))
    await pessoa.type(await screen.findByLabelText('Nome'), 'Convidada')
    await pessoa.type(screen.getByLabelText('Sobrenome'), 'Sintética')
    await pessoa.clear(screen.getByLabelText('E-mail'))
    await pessoa.type(screen.getByLabelText('E-mail'), 'cadastro.convite@example.test')
    await pessoa.type(screen.getByLabelText('Confirmar e-mail'), 'cadastro.convite@example.test')
    await pessoa.type(screen.getByLabelText('Senha'), 'Senha!123')
    await pessoa.type(screen.getByLabelText('Confirmar senha'), 'Senha!123')
    await pessoa.click(screen.getByRole('checkbox', { name: /Li e aceito/i }))
    await pessoa.click(screen.getByRole('button', { name: 'Criar conta' }))
    await screen.findByRole('heading', { name: 'Entrar na sua conta' })
    await pessoa.clear(screen.getByLabelText('E-mail'))
    await pessoa.type(screen.getByLabelText('E-mail'), 'cadastro.convite@example.test')
    await pessoa.type(await screen.findByLabelText('Senha'), 'Senha!123')
    await pessoa.click(screen.getByRole('button', { name: 'Entrar' }))
    await pessoa.click(await screen.findByRole('button', { name: 'Aceitar convite' }))
    expect(await screen.findByRole('heading', { name: 'Meus contextos' })).toBeInTheDocument()
  })


  it('aceita link para conta existente com um contexto e atualiza os contextos', async () => {
    await servicoAutenticacao.entrar({ email: EMAIL_DEMONSTRACAO, senha: SENHA_DEMONSTRACAO, lembrar: false })
    await servicoContextos.aceitarConvite('convite-demonstracao')
    const contextos = await servicoContextos.listarContextos()
    expect(contextos.some((contexto) => contexto.nome === 'Família Oliveira')).toBe(true)
  })


  it('mantém o link após login quando a conta precisa selecionar contexto', async () => {
    await servicoAutenticacao.entrar({ email: EMAIL_DEMONSTRACAO, senha: SENHA_DEMONSTRACAO, lembrar: false })
    await servicoContextos.criarContexto('Contexto secundário')
    await servicoAutenticacao.encerrarSessao()
    const sessao = await servicoAutenticacao.entrar({ email: EMAIL_DEMONSTRACAO, senha: SENHA_DEMONSTRACAO, lembrar: false })
    expect(sessao.selecaoContextoNecessaria).toBe(true)
    await servicoContextos.aceitarConvite('convite-demonstracao')
    expect((await servicoContextos.listarContextos()).length).toBe(3)
  })

  it('cadastra conta nova, volta ao link após login e aceita convite destinado a ela', async () => {
    await servicoAutenticacao.cadastrarUsuario({ nome: 'Convidada', sobrenome: 'Sintética', email: 'destinataria.sintetica@example.test', senha: 'Senha!123', aceitouTermos: true })
    definirDestinatarioConviteMock('convite-demonstracao', 'destinataria.sintetica@example.test')
    await servicoAutenticacao.entrar({ email: 'destinataria.sintetica@example.test', senha: 'Senha!123', lembrar: false })
    await servicoContextos.aceitarConvite('convite-demonstracao')
    expect((await servicoContextos.listarContextos()).some((contexto) => contexto.nome === 'Família Oliveira')).toBe(true)
  })

  it('rejeita conta divergente sem consumir o convite nem criar participação', async () => {
    await servicoAutenticacao.cadastrarUsuario({ nome: 'Divergente', sobrenome: 'Sintética', email: 'conta.divergente@example.test', senha: 'Senha!123', aceitouTermos: true })
    await servicoAutenticacao.entrar({ email: 'conta.divergente@example.test', senha: 'Senha!123', lembrar: false })
    await expect(servicoContextos.aceitarConvite('convite-demonstracao')).rejects.toMatchObject({ codigo: 'convite-invalido', status: 404 } satisfies Partial<ErroApi>)
    await servicoAutenticacao.encerrarSessao()
    await servicoAutenticacao.entrar({ email: EMAIL_DEMONSTRACAO, senha: SENHA_DEMONSTRACAO, lembrar: false })
    expect((await servicoContextos.detalharConvite('convite-demonstracao')).status).toBe('PENDENTE')
  })
})

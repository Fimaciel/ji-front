import { beforeEach, describe, expect, it } from 'vitest'
import {
  adicionarColaboradorElegivelMock,
  obterContaUsuarioMock,
  obterConvitesMock,
  obterConvitesEnviadosMock,
  obterEventosAuditoriaMock,
  obterParticipantesContextoMock,
  reiniciarAutenticacaoMock,
  ServicoAutenticacaoMock,
} from '../mocks/ServicoAutenticacaoMock'

const CHAVE_SESSAO = 'ji:sessao:v1'
const EMAIL_DEMONSTRACAO = 'filipe.lopes@email.com'
const SENHA_DEMONSTRACAO = 'Ji@12345'

const cadastroAna = {
  nome: 'Ana',
  sobrenome: 'Silva',
  cpf: '529.982.247-25',
  dataNascimento: '1990-01-01',
  email: 'ana@email.com',
  senha: 'Senha123!',
  aceitouTermos: true,
}

describe('ServicoAutenticacaoMock', () => {
  const servico = new ServicoAutenticacaoMock()

  beforeEach(() => {
    reiniciarAutenticacaoMock()
  })

  it('cria usuário, configuração padrão e contexto Pessoal somente em memória', async () => {
    await servico.cadastrarUsuario(cadastroAna)

    const conta = obterContaUsuarioMock(cadastroAna.email)
    expect(conta).toMatchObject({
      usuario: {
        nome: 'Ana',
        sobrenome: 'Silva',
        cpf: '52998224725',
        dataNascimento: '1990-01-01',
        ativo: true,
      },
      configuracao: {
        salarioMensal: 0,
        moeda: 'BRL',
        notificacoesAtivas: true,
        tema: 'AUTOMATICO',
      },
      contextoPessoal: {
        nome: 'Pessoal',
        tipo: 'PESSOAL',
        papel: 'ADMINISTRADOR',
      },
    })
    expect(Date.parse(conta?.usuario.criadoEm ?? '')).not.toBeNaN()
    expect(conta?.usuario.atualizadoEm).toBe(conta?.usuario.criadoEm)
    expect(JSON.stringify(conta)).not.toContain(cadastroAna.senha)
  })

  it('impede encerrar a conta do único administrador de contexto compartilhado', async () => {
    await servico.entrar({ email: EMAIL_DEMONSTRACAO, senha: SENHA_DEMONSTRACAO, lembrar: false })
    await servico.criarContexto('Contexto familiar')

    await expect(servico.encerrarConta()).rejects.toMatchObject({
      codigo: 'ultimo-administrador',
      status: 409,
      message: expect.stringContaining('Colaboração'),
    })
    expect(obterContaUsuarioMock(EMAIL_DEMONSTRACAO)?.usuario.ativo).toBe(true)
  })

  it('cancela convites recebidos pendentes ao encerrar a conta', async () => {
    await servico.entrar({ email: EMAIL_DEMONSTRACAO, senha: SENHA_DEMONSTRACAO, lembrar: false })
    expect(obterConvitesMock().find((convite) => convite.id === 'convite-demonstracao')?.status).toBe('PENDENTE')

    await servico.encerrarConta()

    expect(obterConvitesMock().find((convite) => convite.id === 'convite-demonstracao')?.status).toBe('CANCELADO')
    expect(obterContaUsuarioMock(EMAIL_DEMONSTRACAO)?.usuario.ativo).toBe(false)
  })

  it('limita convites à conta destinatária e exporta somente os próprios convites', async () => {
    await servico.entrar({ email: EMAIL_DEMONSTRACAO, senha: SENHA_DEMONSTRACAO, lembrar: false })

    const lista = await servico.listarConvites()
    expect(lista.map((convite) => convite.id)).toEqual(expect.arrayContaining(['convite-demonstracao', 'convite-divergente']))
    expect(lista.some((convite) => convite.id === 'convite-cadastro')).toBe(false)
    await expect(servico.recusarConvite('convite-cadastro')).rejects.toMatchObject({ codigo: 'convite-invalido', status: 404 })
    expect(obterConvitesMock().find((convite) => convite.id === 'convite-cadastro')?.status).toBe('PENDENTE')

    const arquivo = await servico.exportarDadosTitular()
    const dados = JSON.parse(await arquivo.conteudo.text()) as {
      convitesRecebidos: Array<Record<string, unknown> & { id: string }>
      convitesEnviados: Array<Record<string, unknown>>
    }
    expect(dados.convitesRecebidos.map((convite) => convite.id)).toEqual(expect.arrayContaining(['convite-demonstracao', 'convite-divergente']))
    expect(dados.convitesRecebidos.some((convite) => convite.id === 'convite-cadastro')).toBe(false)
    expect(dados.convitesRecebidos.every((convite) => !('emailConvidado' in convite))).toBe(true)
    expect(dados.convitesEnviados).toEqual([])
  })

  it('promove sucessor elegível, encerra a participação e cancela só os convites do titular', async () => {
    await servico.entrar({ email: EMAIL_DEMONSTRACAO, senha: SENHA_DEMONSTRACAO, lembrar: false })
    const contexto = await servico.criarContexto('Contexto com sucessor')
    await servico.cadastrarUsuario(cadastroAna)
    const sucessorId = adicionarColaboradorElegivelMock(contexto.id, cadastroAna.email)
    await servico.selecionarContexto(contexto.id)
    const conviteEnviado = await servico.convidarColaborador('destinatario.teste@example.test')

    await servico.encerrarConta()

    expect(obterConvitesEnviadosMock(contexto.id).find((convite) => convite.id === conviteEnviado.id)?.status).toBe('CANCELADO')
    expect(obterConvitesMock().find((convite) => convite.id === 'convite-demonstracao')?.status).toBe('CANCELADO')
    expect(obterConvitesMock().find((convite) => convite.id === 'convite-divergente')?.status).toBe('CANCELADO')
    expect(obterConvitesMock().find((convite) => convite.id === 'convite-cadastro')?.status).toBe('PENDENTE')
    const participantesContexto = obterParticipantesContextoMock(contexto.id)
    expect(participantesContexto.find((participante) => participante.id === sucessorId)).toMatchObject({
      papel: 'ADMINISTRADOR',
      ativo: true,
    })
    expect(participantesContexto.find((participante) => participante.usuarioId === 'usuario-demonstracao')).toMatchObject({
      papel: 'ADMINISTRADOR',
      ativo: false,
    })
    const sessaoSucessora = await servico.entrar({ email: cadastroAna.email, senha: cadastroAna.senha, lembrar: false })
    expect(sessaoSucessora.contextos.find((item) => item.id === contexto.id)?.papel).toBe('ADMINISTRADOR')
    await servico.selecionarContexto(contexto.id)
    await expect(servico.convidarColaborador('nova.pessoa@example.test')).resolves.toMatchObject({ status: 'PENDENTE' })
  })

  it('inclui na exportação um convite de colaboração recebido e redige o endereço de terceiros', async () => {
    await servico.entrar({ email: EMAIL_DEMONSTRACAO, senha: SENHA_DEMONSTRACAO, lembrar: false })
    const contexto = await servico.criarContexto('Contexto para convite recebido')
    await servico.selecionarContexto(contexto.id)
    const convite = await servico.convidarColaborador(cadastroAna.email)
    await servico.encerrarSessao()
    await servico.cadastrarUsuario(cadastroAna)
    await servico.entrar({ email: cadastroAna.email, senha: cadastroAna.senha, lembrar: false })

    const arquivo = await servico.exportarDadosTitular()
    const dados = JSON.parse(await arquivo.conteudo.text()) as {
      convitesRecebidos: Array<Record<string, unknown> & { id: string }>
    }
    expect(dados.convitesRecebidos.find((item) => item.id === convite.id)).toMatchObject({
      contextoNome: 'Contexto para convite recebido',
      status: 'PENDENTE',
      destinatarioRedigido: true,
    })
    expect(dados.convitesRecebidos.find((item) => item.id === convite.id)).not.toHaveProperty('emailConvidado')
  })

  it('rejeita e-mail e CPF já vinculados a contas ativas', async () => {
    await servico.cadastrarUsuario(cadastroAna)

    await expect(servico.cadastrarUsuario(cadastroAna)).rejects.toMatchObject({
      codigo: 'EMAIL_EM_USO',
    })
    await expect(
      servico.cadastrarUsuario({
        ...cadastroAna,
        email: 'outra-pessoa@email.com',
        cpf: '52998224725',
      }),
    ).rejects.toMatchObject({
      codigo: 'CPF_EM_USO',
      message: 'Este CPF já está vinculado a uma conta ativa.',
    })
  })

  it('aceita somente a senha cadastrada e devolve erro genérico para falhas', async () => {
    await servico.cadastrarUsuario(cadastroAna)

    await expect(
      servico.entrar({ email: cadastroAna.email, senha: 'senha-incorreta', lembrar: false }),
    ).rejects.toMatchObject({
      codigo: 'CREDENCIAIS_INVALIDAS',
      message: 'Não foi possível entrar. Confira o e-mail e a senha.',
    })
    await expect(
      servico.entrar({ email: 'nao-existe@email.com', senha: 'Senha123', lembrar: false }),
    ).rejects.toMatchObject({
      codigo: 'CREDENCIAIS_INVALIDAS',
      message: 'Não foi possível entrar. Confira o e-mail e a senha.',
    })
    await expect(
      servico.entrar({ email: cadastroAna.email, senha: cadastroAna.senha, lembrar: false }),
    ).resolves.toMatchObject({ usuario: { email: cadastroAna.email } })
  })

  it('guarda a sessão lembrada por sete dias sem senha ou CPF', async () => {
    const antes = Date.now()
    const sessao = await servico.entrar({
      email: EMAIL_DEMONSTRACAO,
      senha: SENHA_DEMONSTRACAO,
      lembrar: true,
    })
    const registro = localStorage.getItem(CHAVE_SESSAO)

    expect(registro).not.toBeNull()
    expect(sessionStorage.getItem(CHAVE_SESSAO)).toBeNull()
    expect(registro).not.toContain(SENHA_DEMONSTRACAO)
    expect(registro).not.toContain('cpf')
    expect(registro).not.toContain('dataNascimento')
    expect(Date.parse(sessao.expiraEm ?? '') - antes).toBeGreaterThan(6.99 * 24 * 60 * 60 * 1000)
  })

  it('usa somente sessionStorage quando Lembrar-me está desmarcado', async () => {
    const sessao = await servico.entrar({
      email: EMAIL_DEMONSTRACAO,
      senha: SENHA_DEMONSTRACAO,
      lembrar: false,
    })

    expect(sessao.expiraEm).toBeNull()
    expect(sessionStorage.getItem(CHAVE_SESSAO)).not.toBeNull()
    expect(localStorage.getItem(CHAVE_SESSAO)).toBeNull()
  })

  it('remove e ignora uma sessão persistente expirada', async () => {
    await servico.entrar({ email: EMAIL_DEMONSTRACAO, senha: SENHA_DEMONSTRACAO, lembrar: true })
    const registro = JSON.parse(localStorage.getItem(CHAVE_SESSAO) ?? '{}') as {
      sessao: { expiraEm: string }
    }
    registro.sessao.expiraEm = new Date(Date.now() - 1000).toISOString()
    localStorage.setItem(CHAVE_SESSAO, JSON.stringify(registro))

    await expect(servico.recuperarSessao()).resolves.toBeNull()
    expect(localStorage.getItem(CHAVE_SESSAO)).toBeNull()
  })

  it('não revela se o e-mail de recuperação existe', async () => {
    const existente = await servico.solicitarRecuperacao(EMAIL_DEMONSTRACAO)
    const inexistente = await servico.solicitarRecuperacao('ninguem@email.com')

    expect(Object.keys(existente).sort()).toEqual(Object.keys(inexistente).sort())
    expect(existente.tokenDemonstracao).toBe(inexistente.tokenDemonstracao)
  })

  it('distingue tokens válidos, expirados e utilizados e invalida após o uso', async () => {
    await servico.solicitarRecuperacao(EMAIL_DEMONSTRACAO)
    await expect(servico.validarTokenRedefinicao('token-demonstracao-valido')).resolves.toMatchObject({
      status: 'valido',
    })
    await expect(servico.validarTokenRedefinicao('token-demonstracao-expirado')).resolves.toEqual({
      status: 'expirado',
    })
    await expect(servico.validarTokenRedefinicao('token-demonstracao-utilizado')).resolves.toEqual({
      status: 'utilizado',
    })

    await servico.redefinirSenha({ token: 'token-demonstracao-valido', novaSenha: 'NovaSenha123' })
    await expect(servico.validarTokenRedefinicao('token-demonstracao-valido')).resolves.toEqual({
      status: 'utilizado',
    })
  })

  it('encerra a sessão e registra o logout na auditoria mockada', async () => {
    await servico.entrar({
      email: EMAIL_DEMONSTRACAO,
      senha: SENHA_DEMONSTRACAO,
      lembrar: false,
    })
    await servico.encerrarSessao()

    await expect(servico.recuperarSessao()).resolves.toBeNull()
    expect(obterEventosAuditoriaMock().at(-1)).toMatchObject({
      acao: 'LOGOUT',
      usuarioId: 'usuario-demonstracao',
    })
  })

  it('atualiza perfil, sessão e senha sem alterar o CPF', async () => {
    await servico.cadastrarUsuario(cadastroAna)
    await servico.entrar({ email: cadastroAna.email, senha: cadastroAna.senha, lembrar: false })

    const conta = await servico.atualizarPerfil({
      nome: 'Ana Maria',
      sobrenome: 'Silva',
      email: 'ana.nova@email.com',
      dataNascimento: '1991-02-03',
      senhaAtual: cadastroAna.senha,
      novaSenha: 'NovaSenha123',
      confirmacaoNovaSenha: 'NovaSenha123',
    })

    expect(conta).toMatchObject({
      nome: 'Ana Maria',
      email: 'ana.nova@email.com',
      cpf: '52998224725',
    })
    await servico.encerrarSessao()
    await expect(servico.entrar({
      email: 'ana.nova@email.com', senha: 'NovaSenha123', lembrar: false,
    })).resolves.toMatchObject({ usuario: { nome: 'Ana Maria' } })
    expect(obterEventosAuditoriaMock()).toEqual(expect.arrayContaining([
      expect.objectContaining({ acao: 'ATUALIZACAO_PERFIL' }),
    ]))
  })

  it('salva e restaura configurações e encerra a conta logicamente', async () => {
    await servico.entrar({
      email: EMAIL_DEMONSTRACAO,
      senha: SENHA_DEMONSTRACAO,
      lembrar: true,
    })
    await expect(servico.atualizarConfiguracao({
      salarioMensal: 5280.45,
      moeda: 'BRL',
      notificacoesAtivas: false,
    })).resolves.toMatchObject({ salarioMensal: 5280.45, notificacoesAtivas: false })
    await expect(servico.atualizarTema('ESCURO')).resolves.toMatchObject({ tema: 'ESCURO' })
    await expect(servico.restaurarConfiguracao()).resolves.toMatchObject({
      salarioMensal: 0,
      moeda: 'BRL',
      notificacoesAtivas: true,
      tema: 'AUTOMATICO',
    })

    await servico.encerrarConta()
    await expect(servico.recuperarSessao()).resolves.toBeNull()
    await expect(servico.entrar({
      email: EMAIL_DEMONSTRACAO,
      senha: SENHA_DEMONSTRACAO,
      lembrar: false,
    })).rejects.toMatchObject({ codigo: 'CREDENCIAIS_INVALIDAS' })
    expect(obterContaUsuarioMock(EMAIL_DEMONSTRACAO)?.usuario.ativo).toBe(false)
    expect(obterEventosAuditoriaMock().at(-1)).toMatchObject({ acao: 'ENCERRAMENTO_CONTA' })
  })
})

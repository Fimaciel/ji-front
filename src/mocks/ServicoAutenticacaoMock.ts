import type { ServicoAutenticacao } from '../servicos/ServicoAutenticacao'
import type { ServicoConta } from '../servicos/ServicoConta'
import type { ServicoContextos } from '../servicos/ServicoContextos'
import {
  atualizarUsuarioPersistido,
  atualizarSessaoPersistida,
  lerSessaoAtual,
  limparArmazenamentoJi,
  limparSessao,
  persistirSessao,
} from '../servicos/armazenamentoSessao'
import { ErroApi } from '../tipos/api'
import {
  ErroAutenticacao,
  type EntradaCadastroUsuario,
  type EntradaLogin,
  type EntradaRedefinicaoSenha,
  type EstadoTokenRedefinicao,
  type ContextoAtivo,
  type ContextoGerenciamento,
  type ConviteContexto,
  type ConviteEnviado,
  type Dependente,
  type EntradaDependente,
  type PapelContexto,
  type ParticipanteContexto,
  type ResultadoSolicitacaoRecuperacao,
  type SessaoAutenticada,
  type UsuarioResumo,
} from '../tipos/autenticacao'
import type {
  ConfiguracaoConta,
  ContaUsuario,
  EntradaAtualizacaoConfiguracao,
  EntradaAtualizacaoPerfil,
  TemaUsuario,
} from '../tipos/conta'
import type { ArquivoDownload } from '../tipos/financeiro'

const DURACAO_SESSAO_PERSISTENTE = 7 * 24 * 60 * 60 * 1000
const DURACAO_TOKEN_REDEFINICAO = 30 * 60 * 1000
const TOKEN_VALIDO = 'token-demonstracao-valido'
const SAL_CREDENCIAL_DEMONSTRACAO = 'ji-demo-v1'
const RESUMO_CREDENCIAL_DEMONSTRACAO =
  'e593c2f01fe6de2b984033b8292aac163e40197f2e66dcb5766a1c3b9a0fb2f7'

interface UsuarioMock extends UsuarioResumo {
  cpf?: string
  dataNascimento?: string
  ativo: boolean
  criadoEm: string
  atualizadoEm: string
}

interface CredencialMock {
  sal: string
  resumoSenha: string
}

interface ConfiguracaoUsuarioMock extends ConfiguracaoConta {
  salarioMensal: number
  moeda: 'BRL'
  notificacoesAtivas: boolean
  tema: TemaUsuario
}

interface ContaUsuarioMock {
  usuario: UsuarioMock
  credencial: CredencialMock
  configuracao: ConfiguracaoUsuarioMock
  contextos: ContextoAtivo[]
}

interface RegistroToken {
  email: string
  expiraEm: number
  utilizado: boolean
}

interface EventoAuditoria {
  acao:
    | 'LOGIN'
    | 'REDEFINICAO_SENHA'
    | 'LOGOUT'
    | 'ATUALIZACAO_PERFIL'
    | 'ATUALIZACAO_CONFIGURACAO'
    | 'ALTERACAO_TEMA'
    | 'RESTAURACAO_CONFIGURACAO'
    | 'ENCERRAMENTO_CONTA'
    | 'CRIACAO_CONTEXTO'
    | 'SELECAO_CONTEXTO'
    | 'ACEITE_CONVITE'
    | 'RECUSA_CONVITE'
  dataHora: string
  usuarioId?: string
}

let usuarios = new Map<string, ContaUsuarioMock>()
let tokens = new Map<string, RegistroToken>()
let eventosAuditoria: EventoAuditoria[] = []
let convites: ConviteContexto[] = []
let destinatariosConvites = new Map<string, string>()
let convitesEnviados = new Map<string, ConviteEnviado[]>()
let remetentesConvites = new Map<string, string>()
let participantes = new Map<string, ParticipanteContexto[]>()
let dependentes = new Map<string, Dependente[]>()

function normalizarEmail(email: string) {
  return email.trim().toLocaleLowerCase('pt-BR')
}

function normalizarCpf(cpf?: string) {
  const cpfNormalizado = cpf?.replace(/\D/g, '')
  return cpfNormalizado || undefined
}

function converterParaHexadecimal(bytes: Uint8Array) {
  return Array.from(bytes, (byte) => byte.toString(16).padStart(2, '0')).join('')
}

async function resumirSenha(senha: string, sal: string) {
  const dados = new TextEncoder().encode(`${sal}:${senha}`)
  const resumo = await globalThis.crypto.subtle.digest('SHA-256', dados)
  return converterParaHexadecimal(new Uint8Array(resumo))
}

function criarSalCredencial() {
  const bytes = new Uint8Array(16)
  globalThis.crypto.getRandomValues(bytes)
  return converterParaHexadecimal(bytes)
}

function criarContextoPessoal(usuarioId: string): ContextoAtivo {
  return {
    id: `contexto-pessoal-${usuarioId}`,
    nome: 'Pessoal',
    tipo: 'PESSOAL',
    papel: 'ADMINISTRADOR',
  }
}

function criarConfiguracaoPadrao(): ConfiguracaoUsuarioMock {
  return {
    salarioMensal: 0,
    moeda: 'BRL',
    notificacoesAtivas: true,
    tema: 'AUTOMATICO',
  }
}

function criarDadosIniciais() {
  const agora = new Date().toISOString()
  const usuarioDemonstracao: UsuarioMock = {
    id: 'usuario-demonstracao',
    nome: 'Filipe',
    sobrenome: 'Maciel Lopes',
    nomeCompleto: 'Filipe Maciel Lopes',
    email: 'filipe.lopes@email.com',
    ativo: true,
    criadoEm: agora,
    atualizadoEm: agora,
  }

  usuarios = new Map([
    [
      usuarioDemonstracao.email,
      {
        usuario: usuarioDemonstracao,
        credencial: {
          sal: SAL_CREDENCIAL_DEMONSTRACAO,
          resumoSenha: RESUMO_CREDENCIAL_DEMONSTRACAO,
        },
        configuracao: criarConfiguracaoPadrao(),
        contextos: [criarContextoPessoal(usuarioDemonstracao.id)],
      },
    ],
  ])
  tokens = new Map([
    [
      'token-demonstracao-expirado',
      { email: usuarioDemonstracao.email, expiraEm: Date.now() - 1, utilizado: false },
    ],
    [
      'token-demonstracao-utilizado',
      { email: usuarioDemonstracao.email, expiraEm: Date.now() + DURACAO_TOKEN_REDEFINICAO, utilizado: true },
    ],
  ])
  eventosAuditoria = []
  convitesEnviados = new Map()
  remetentesConvites = new Map()
  destinatariosConvites = new Map()
  participantes = new Map()
  dependentes = new Map()
  const contextoPessoalId = `contexto-pessoal-${usuarioDemonstracao.id}`
  participantes.set(contextoPessoalId, [{
    id: `participante-${usuarioDemonstracao.id}`,
    usuarioId: usuarioDemonstracao.id,
    nome: usuarioDemonstracao.nomeCompleto,
    email: usuarioDemonstracao.email,
    papel: 'ADMINISTRADOR',
    dataIngresso: agora,
    ativo: true,
  }])
  convites = [
    {
      id: 'convite-demonstracao',
      contextoId: 'contexto-familia-convidada',
      contextoNome: 'Família Oliveira',
      convidadoPor: 'Marina Oliveira',
      papelProposto: 'COLABORADOR',
      status: 'PENDENTE',
      dataCriacao: agora,
      dataExpiracao: new Date(Date.now() + 7 * 24 * 60 * 60 * 1000).toISOString(),
    },
    {
      id: 'convite-cadastro',
      contextoId: 'contexto-familia-cadastro',
      contextoNome: 'Família Cadastro',
      convidadoPor: 'Marina Oliveira',
      papelProposto: 'COLABORADOR',
      status: 'PENDENTE',
      dataCriacao: agora,
      dataExpiracao: new Date(Date.now() + 7 * 24 * 60 * 60 * 1000).toISOString(),
    },
  ]
  convites.push({
    ...convites[0],
    id: 'convite-divergente',
    contextoId: 'contexto-familia-divergente',
    contextoNome: 'Família Divergente',
    status: 'PENDENTE',
    dataResposta: undefined,
  })
  destinatariosConvites.set('convite-demonstracao', normalizarEmail(usuarioDemonstracao.email))
  destinatariosConvites.set('convite-divergente', normalizarEmail(usuarioDemonstracao.email))
  destinatariosConvites.set('convite-cadastro', 'cadastro.convite@example.test')
}

criarDadosIniciais()

function aguardarLatencia() {
  const atraso = import.meta.env.MODE === 'test' ? 0 : 180
  return new Promise<void>((resolver) => window.setTimeout(resolver, atraso))
}

function criarSessao(conta: ContaUsuarioMock, lembrar: boolean): SessaoAutenticada {
  const expiraEm = lembrar
    ? new Date(Date.now() + DURACAO_SESSAO_PERSISTENTE).toISOString()
    : null

  return {
    token: `sessao-mock-${conta.usuario.id}`,
    expiraEm,
    usuario: {
      id: conta.usuario.id,
      nome: conta.usuario.nome,
      sobrenome: conta.usuario.sobrenome,
      nomeCompleto: conta.usuario.nomeCompleto,
      email: conta.usuario.email,
    },
    contextoAtivo: { ...conta.contextos[0] },
    contextos: conta.contextos.map((contexto) => ({ ...contexto })),
    selecaoContextoNecessaria: conta.contextos.length > 1,
  }
}

export class ServicoAutenticacaoMock implements ServicoAutenticacao, ServicoConta, ServicoContextos {
  async cadastrarUsuario(entrada: EntradaCadastroUsuario) {
    await aguardarLatencia()
    const email = normalizarEmail(entrada.email)
    const contaExistente = usuarios.get(email)
    if (contaExistente?.usuario.ativo) {
      throw new ErroAutenticacao('EMAIL_EM_USO', 'Já existe uma conta ativa com este e-mail.')
    }

    const cpf = normalizarCpf(entrada.cpf)
    const cpfEmUso = cpf
      ? Array.from(usuarios.values()).some(
          (conta) => conta.usuario.ativo && conta.usuario.cpf === cpf,
        )
      : false
    if (cpfEmUso) {
      throw new ErroAutenticacao('CPF_EM_USO', 'Este CPF já está vinculado a uma conta ativa.')
    }

    const agora = new Date().toISOString()
    const usuario: UsuarioMock = {
      id: `usuario-${usuarios.size + 1}`,
      nome: entrada.nome.trim(),
      sobrenome: entrada.sobrenome.trim(),
      nomeCompleto: `${entrada.nome.trim()} ${entrada.sobrenome.trim()}`,
      email,
      cpf,
      dataNascimento: entrada.dataNascimento || undefined,
      ativo: true,
      criadoEm: agora,
      atualizadoEm: agora,
    }
    const sal = criarSalCredencial()
    usuarios.set(email, {
      usuario,
      credencial: {
        sal,
        resumoSenha: await resumirSenha(entrada.senha, sal),
      },
      configuracao: criarConfiguracaoPadrao(),
      contextos: [criarContextoPessoal(usuario.id)],
    })
  }

  async entrar(entrada: EntradaLogin) {
    await aguardarLatencia()
    const conta = usuarios.get(normalizarEmail(entrada.email))
    const senhaCorreta = conta
      ? (await resumirSenha(entrada.senha, conta.credencial.sal)) === conta.credencial.resumoSenha
      : false
    if (!conta?.usuario.ativo || !senhaCorreta) {
      throw new ErroAutenticacao(
        'CREDENCIAIS_INVALIDAS',
        'Não foi possível entrar. Confira o e-mail e a senha.',
      )
    }

    const sessao = criarSessao(conta, entrada.lembrar)
    persistirSessao(sessao, entrada.lembrar)
    eventosAuditoria.push({
      acao: 'LOGIN',
      dataHora: new Date().toISOString(),
      usuarioId: conta.usuario.id,
    })
    return sessao
  }

  async solicitarRecuperacao(emailInformado: string): Promise<ResultadoSolicitacaoRecuperacao> {
    await aguardarLatencia()
    const email = normalizarEmail(emailInformado)
    const expiraEm = Date.now() + DURACAO_TOKEN_REDEFINICAO
    tokens.set(TOKEN_VALIDO, { email, expiraEm, utilizado: false })
    return {
      tokenDemonstracao: TOKEN_VALIDO,
      expiraEm: new Date(expiraEm).toISOString(),
    }
  }

  async validarTokenRedefinicao(token: string): Promise<EstadoTokenRedefinicao> {
    await aguardarLatencia()
    const registro = tokens.get(token)
    if (!registro) return { status: 'invalido' }
    if (registro.utilizado) return { status: 'utilizado' }
    if (registro.expiraEm <= Date.now()) return { status: 'expirado' }
    return {
      status: 'valido',
      email: registro.email,
      expiraEm: new Date(registro.expiraEm).toISOString(),
    }
  }

  async redefinirSenha(entrada: EntradaRedefinicaoSenha) {
    const estado = await this.validarTokenRedefinicao(entrada.token)
    if (estado.status === 'expirado') {
      throw new ErroAutenticacao('TOKEN_EXPIRADO', 'Este link de recuperação expirou.')
    }
    if (estado.status === 'utilizado') {
      throw new ErroAutenticacao('TOKEN_UTILIZADO', 'Este link já foi utilizado.')
    }
    if (estado.status === 'invalido') {
      throw new ErroAutenticacao('TOKEN_INVALIDO', 'Este link de recuperação não é válido.')
    }

    const registro = tokens.get(entrada.token)
    if (registro) registro.utilizado = true
    const conta = usuarios.get(estado.email)
    if (conta) {
      const sal = criarSalCredencial()
      conta.credencial = {
        sal,
        resumoSenha: await resumirSenha(entrada.novaSenha, sal),
      }
      conta.usuario.atualizadoEm = new Date().toISOString()
    }
    eventosAuditoria.push({
      acao: 'REDEFINICAO_SENHA',
      dataHora: new Date().toISOString(),
      usuarioId: conta?.usuario.id,
    })
  }

  async recuperarSessao() {
    await aguardarLatencia()
    const sessao = lerSessaoAtual()
    if (!sessao) return null
    const conta = usuarios.get(sessao.usuario.email)
    return conta?.usuario.ativo ? sessao : null
  }

  async encerrarSessao() {
    await aguardarLatencia()
    const sessao = lerSessaoAtual()
    eventosAuditoria.push({
      acao: 'LOGOUT',
      dataHora: new Date().toISOString(),
      usuarioId: sessao?.usuario.id,
    })
    limparSessao()
  }

  async listarContextos(): Promise<ContextoGerenciamento[]> {
    await aguardarLatencia()
    const conta = this.obterContaAutenticada()
    const sessao = lerSessaoAtual()
    return conta.contextos.map((contexto) => ({
      ...contexto,
      quantidadeParticipantes: contexto.tipo === 'PESSOAL' ? 1 : 2,
      ativo: contexto.id === sessao?.contextoAtivo.id && !sessao.selecaoContextoNecessaria,
    }))
  }

  async criarContexto(nome: string): Promise<ContextoGerenciamento> {
    await aguardarLatencia()
    const conta = this.obterContaAutenticada()
    const contexto: ContextoAtivo = {
      id: `contexto-${conta.usuario.id}-${conta.contextos.length + 1}`,
      nome: nome.trim(),
      tipo: 'COMPARTILHADO',
      papel: 'ADMINISTRADOR',
    }
    conta.contextos.push(contexto)
    participantes.set(contexto.id, [{
      id: `participante-${contexto.id}-${conta.usuario.id}`,
      usuarioId: conta.usuario.id,
      nome: conta.usuario.nomeCompleto,
      email: conta.usuario.email,
      papel: 'ADMINISTRADOR',
      dataIngresso: new Date().toISOString(),
      ativo: true,
    }])
    const sessao = lerSessaoAtual()
    if (sessao) {
      atualizarSessaoPersistida({ ...sessao, contextos: conta.contextos.map((item) => ({ ...item })) })
    }
    eventosAuditoria.push({
      acao: 'CRIACAO_CONTEXTO',
      dataHora: new Date().toISOString(),
      usuarioId: conta.usuario.id,
    })
    return { ...contexto, quantidadeParticipantes: 1, ativo: false }
  }

  async selecionarContexto(contextoId: string): Promise<ContextoAtivo> {
    await aguardarLatencia()
    const conta = this.obterContaAutenticada()
    const contexto = conta.contextos.find((item) => item.id === contextoId)
    if (!contexto) throw new ErroApi('contexto-nao-encontrado', 'Contexto não encontrado.', {}, 404)
    const sessao = lerSessaoAtual()
    if (sessao) {
      atualizarSessaoPersistida({
        ...sessao,
        contextoAtivo: { ...contexto },
        contextos: conta.contextos.map((item) => ({ ...item })),
        selecaoContextoNecessaria: false,
      })
    }
    eventosAuditoria.push({
      acao: 'SELECAO_CONTEXTO',
      dataHora: new Date().toISOString(),
      usuarioId: conta.usuario.id,
    })
    return { ...contexto }
  }

  async listarConvites(): Promise<ConviteContexto[]> {
    await aguardarLatencia()
    const conta = this.obterContaAutenticada()
    const email = normalizarEmail(conta.usuario.email)
    return convites
      .filter((convite) => destinatariosConvites.get(convite.id) === email)
      .map((convite) => ({ ...convite }))
  }

  async detalharConvite(token: string): Promise<ConviteContexto> {
    await aguardarLatencia()
    const convite = convites.find((item) => item.id === token)
    if (!convite) throw new ErroApi('convite-invalido', 'Este convite não é válido.', {}, 400)
    return { ...convite }
  }

  async aceitarConvite(conviteId: string): Promise<ConviteContexto> {
    await aguardarLatencia()
    const conta = this.obterContaAutenticada()
    const convite = convites.find((item) => item.id === conviteId)
    if (!convite || convite.status !== 'PENDENTE') {
      throw new ErroApi('convite-indisponivel', 'Este convite não está mais disponível.', {}, 400)
    }
    if (destinatariosConvites.get(convite.id) !== normalizarEmail(conta.usuario.email)) {
      throw new ErroApi('convite-invalido', 'Este convite não pertence a esta conta.', {}, 404)
    }
    convite.status = 'ACEITO'
    convite.dataResposta = new Date().toISOString()
    if (!conta.contextos.some((item) => item.id === convite.contextoId)) {
      conta.contextos.push({
        id: convite.contextoId,
        nome: convite.contextoNome,
        tipo: 'COMPARTILHADO',
        papel: convite.papelProposto,
      })
      participantes.set(convite.contextoId, [{
        id: `participante-${convite.contextoId}-${conta.usuario.id}`,
        usuarioId: conta.usuario.id,
        nome: conta.usuario.nomeCompleto,
        email: conta.usuario.email,
        papel: convite.papelProposto,
        dataIngresso: convite.dataResposta,
        ativo: true,
      }])
    }
    eventosAuditoria.push({ acao: 'ACEITE_CONVITE', dataHora: convite.dataResposta, usuarioId: conta.usuario.id })
    return { ...convite }
  }

  async recusarConvite(conviteId: string): Promise<ConviteContexto> {
    await aguardarLatencia()
    const conta = this.obterContaAutenticada()
    const convite = convites.find((item) => item.id === conviteId)
    if (!convite || destinatariosConvites.get(convite.id) !== normalizarEmail(conta.usuario.email)) {
      throw new ErroApi('convite-invalido', 'Este convite não pertence a esta conta.', {}, 404)
    }
    if (convite.status !== 'PENDENTE') {
      throw new ErroApi('convite-indisponivel', 'Este convite não está mais disponível.', {}, 400)
    }
    convite.status = 'RECUSADO'
    convite.dataResposta = new Date().toISOString()
    eventosAuditoria.push({ acao: 'RECUSA_CONVITE', dataHora: convite.dataResposta, usuarioId: conta.usuario.id })
    return { ...convite }
  }

  async listarConvitesEnviados(): Promise<ConviteEnviado[]> {
    await aguardarLatencia()
    const contexto = this.obterContextoAtivoCompartilhado()
    return (convitesEnviados.get(contexto.id) ?? []).map((convite) => ({ ...convite }))
  }

  async convidarColaborador(emailInformado: string): Promise<ConviteEnviado> {
    await aguardarLatencia()
    const contexto = this.obterContextoAtivoCompartilhado(true)
    const email = normalizarEmail(emailInformado)
    const contaConvidada = usuarios.get(email)
    if (contaConvidada && !contaConvidada.usuario.ativo) {
      throw new ErroApi('conta-encerrada', 'A conta deste e-mail está encerrada e não pode receber convites.', {}, 409)
    }
    const lista = convitesEnviados.get(contexto.id) ?? []
    if (lista.some((convite) => convite.emailConvidado === email && convite.status === 'PENDENTE')) {
      throw new ErroApi('convite-pendente', 'Já existe um convite pendente para este e-mail.', {}, 409)
    }
    const agora = new Date()
    const convite: ConviteEnviado = {
      id: `convite-enviado-${contexto.id}-${lista.length + 1}`,
      emailConvidado: email,
      papelProposto: 'COLABORADOR',
      status: 'PENDENTE',
      dataCriacao: agora.toISOString(),
      dataExpiracao: new Date(agora.getTime() + 7 * 24 * 60 * 60 * 1000).toISOString(),
    }
    lista.unshift(convite)
    convitesEnviados.set(contexto.id, lista)
    remetentesConvites.set(convite.id, this.obterContaAutenticada().usuario.id)
    return { ...convite }
  }

  async reenviarConvite(conviteId: string): Promise<ConviteEnviado> {
    await aguardarLatencia()
    const contexto = this.obterContextoAtivoCompartilhado(true)
    const convite = (convitesEnviados.get(contexto.id) ?? []).find((item) => item.id === conviteId)
    if (!convite || convite.status !== 'PENDENTE') {
      throw new ErroApi('convite-indisponivel', 'Este convite não pode ser reenviado.', {}, 400)
    }
    const agora = new Date()
    convite.dataCriacao = agora.toISOString()
    convite.dataExpiracao = new Date(agora.getTime() + 7 * 24 * 60 * 60 * 1000).toISOString()
    return { ...convite }
  }

  async cancelarConvite(conviteId: string): Promise<void> {
    await aguardarLatencia()
    const contexto = this.obterContextoAtivoCompartilhado(true)
    const convite = (convitesEnviados.get(contexto.id) ?? []).find((item) => item.id === conviteId)
    if (!convite || convite.status !== 'PENDENTE') {
      throw new ErroApi('convite-indisponivel', 'Este convite não pode ser cancelado.', {}, 400)
    }
    convite.status = 'CANCELADO'
    convite.dataResposta = new Date().toISOString()
  }

  async listarParticipantes(): Promise<ParticipanteContexto[]> {
    await aguardarLatencia()
    const contexto = this.obterContextoAtivoCompartilhado()
    return (participantes.get(contexto.id) ?? []).map((participante) => ({ ...participante }))
  }

  async alterarPapelParticipante(
    participanteId: string,
    papel: PapelContexto,
  ): Promise<ParticipanteContexto> {
    await aguardarLatencia()
    const contexto = this.obterContextoAtivoCompartilhado(true)
    if (papel === 'DEPENDENTE') {
      throw new ErroApi('papel-invalido', 'Dependentes são gerenciados no cadastro de dependentes.')
    }
    const lista = participantes.get(contexto.id) ?? []
    const participante = lista.find((item) => item.id === participanteId && item.ativo)
    if (!participante) throw new ErroApi('participante-nao-encontrado', 'Participante não encontrado.', {}, 404)
    if (participante.papel === 'ADMINISTRADOR' && papel !== 'ADMINISTRADOR'
      && lista.filter((item) => item.ativo && item.papel === 'ADMINISTRADOR').length === 1) {
      throw new ErroApi('ultimo-administrador', 'O contexto precisa manter ao menos um administrador.', {}, 409)
    }
    participante.papel = papel
    return { ...participante }
  }

  async removerParticipante(participanteId: string): Promise<void> {
    await aguardarLatencia()
    const contexto = this.obterContextoAtivoCompartilhado(true)
    const lista = participantes.get(contexto.id) ?? []
    const participante = lista.find((item) => item.id === participanteId && item.ativo)
    if (!participante) throw new ErroApi('participante-nao-encontrado', 'Participante não encontrado.', {}, 404)
    if (participante.papel === 'ADMINISTRADOR'
      && lista.filter((item) => item.ativo && item.papel === 'ADMINISTRADOR').length === 1) {
      throw new ErroApi('ultimo-administrador', 'O contexto precisa manter ao menos um administrador.', {}, 409)
    }
    participante.ativo = false
    participante.dataSaida = new Date().toISOString()
  }

  async sairDoContexto(): Promise<void> {
    await aguardarLatencia()
    const conta = this.obterContaAutenticada()
    const contexto = this.obterContextoAtivoCompartilhado()
    const lista = participantes.get(contexto.id) ?? []
    const participante = lista.find((item) => item.usuarioId === conta.usuario.id && item.ativo)
    if (!participante) throw new ErroApi('participante-nao-encontrado', 'Participante não encontrado.', {}, 404)
    if (participante.papel === 'ADMINISTRADOR'
      && lista.filter((item) => item.ativo && item.papel === 'ADMINISTRADOR').length === 1) {
      throw new ErroApi('ultimo-administrador', 'Transfira a administração antes de sair.', {}, 409)
    }
    participante.ativo = false
    participante.dataSaida = new Date().toISOString()
    conta.contextos = conta.contextos.filter((item) => item.id !== contexto.id)
    const sessao = lerSessaoAtual()
    if (sessao) {
      atualizarSessaoPersistida({
        ...sessao,
        contextoAtivo: { ...conta.contextos[0] },
        contextos: conta.contextos.map((item) => ({ ...item })),
        selecaoContextoNecessaria: false,
      })
    }
  }

  async listarDependentes(): Promise<Dependente[]> {
    await aguardarLatencia()
    const contexto = this.obterContextoAtivoCompartilhado(true)
    return (dependentes.get(contexto.id) ?? []).map((dependente) => ({ ...dependente }))
  }

  async criarDependente(entrada: EntradaDependente): Promise<Dependente> {
    await aguardarLatencia()
    const contexto = this.obterContextoAtivoCompartilhado(true)
    if (entrada.tipo === 'LEITURA' && !entrada.email?.trim()) {
      throw new ErroApi('email-obrigatorio', 'Informe o e-mail do dependente com acesso de leitura.')
    }
    const lista = dependentes.get(contexto.id) ?? []
    const agora = new Date().toISOString()
    const dependente: Dependente = {
      id: `dependente-${contexto.id}-${lista.length + 1}`,
      nome: entrada.nome.trim(),
      dataNascimento: entrada.dataNascimento,
      tipo: entrada.tipo,
      dataCriacao: agora,
      dataAtualizacao: agora,
    }
    lista.push(dependente)
    dependentes.set(contexto.id, lista)
    if (entrada.tipo === 'LEITURA') this.criarConviteDependente(contexto.id, dependente.id, entrada.email!)
    return { ...dependente }
  }

  async atualizarDependente(dependenteId: string, entrada: EntradaDependente): Promise<Dependente> {
    await aguardarLatencia()
    const contexto = this.obterContextoAtivoCompartilhado(true)
    const dependente = (dependentes.get(contexto.id) ?? []).find((item) => item.id === dependenteId)
    if (!dependente) throw new ErroApi('dependente-nao-encontrado', 'Dependente não encontrado.', {}, 404)
    if (entrada.tipo === 'LEITURA' && !dependente.participanteId && !entrada.email?.trim()) {
      throw new ErroApi('email-obrigatorio', 'Informe o e-mail do dependente com acesso de leitura.')
    }
    dependente.nome = entrada.nome.trim()
    dependente.dataNascimento = entrada.dataNascimento
    dependente.tipo = entrada.tipo
    dependente.dataAtualizacao = new Date().toISOString()
    if (entrada.tipo === 'LEITURA' && !dependente.participanteId) {
      const pendente = (convitesEnviados.get(contexto.id) ?? [])
        .find((convite) => convite.dependenteId === dependente.id && convite.status === 'PENDENTE')
      if (pendente) pendente.status = 'CANCELADO'
      this.criarConviteDependente(contexto.id, dependente.id, entrada.email!)
    }
    return { ...dependente }
  }

  async excluirDependente(dependenteId: string): Promise<void> {
    await aguardarLatencia()
    const contexto = this.obterContextoAtivoCompartilhado(true)
    const lista = dependentes.get(contexto.id) ?? []
    if (!lista.some((item) => item.id === dependenteId)) {
      throw new ErroApi('dependente-nao-encontrado', 'Dependente não encontrado.', {}, 404)
    }
    dependentes.set(contexto.id, lista.filter((item) => item.id !== dependenteId))
    for (const convite of convitesEnviados.get(contexto.id) ?? []) {
      if (convite.dependenteId === dependenteId && convite.status === 'PENDENTE') convite.status = 'CANCELADO'
    }
  }

  async obterConta(): Promise<ContaUsuario> {
    await aguardarLatencia()
    const conta = this.obterContaAutenticada()
    return this.mapearConta(conta)
  }

  async atualizarPerfil(entrada: EntradaAtualizacaoPerfil): Promise<ContaUsuario> {
    await aguardarLatencia()
    const conta = this.obterContaAutenticada()
    const senhaCorreta = (await resumirSenha(entrada.senhaAtual, conta.credencial.sal))
      === conta.credencial.resumoSenha
    if (!senhaCorreta) {
      throw new ErroApi('senha-atual-invalida', 'A senha atual informada não confere.')
    }

    const novoEmail = normalizarEmail(entrada.email)
    const emailEmUso = usuarios.get(novoEmail)
    if (emailEmUso && emailEmUso !== conta && emailEmUso.usuario.ativo) {
      throw new ErroApi('email-em-uso', 'O e-mail informado já está em uso.', {}, 409)
    }
    if (entrada.novaSenha && entrada.novaSenha !== entrada.confirmacaoNovaSenha) {
      throw new ErroApi('senhas-divergentes', 'A nova senha e a confirmação devem ser iguais.')
    }

    const emailAnterior = conta.usuario.email
    conta.usuario.nome = entrada.nome.trim()
    conta.usuario.sobrenome = entrada.sobrenome.trim()
    conta.usuario.nomeCompleto = `${conta.usuario.nome} ${conta.usuario.sobrenome}`
    conta.usuario.email = novoEmail
    conta.usuario.dataNascimento = entrada.dataNascimento || undefined
    conta.usuario.atualizadoEm = new Date().toISOString()
    if (entrada.novaSenha) {
      const sal = criarSalCredencial()
      conta.credencial = { sal, resumoSenha: await resumirSenha(entrada.novaSenha, sal) }
    }
    if (emailAnterior !== novoEmail) {
      usuarios.delete(emailAnterior)
      usuarios.set(novoEmail, conta)
    }
    const resumo = this.criarResumo(conta.usuario)
    atualizarUsuarioPersistido(resumo)
    eventosAuditoria.push({
      acao: 'ATUALIZACAO_PERFIL',
      dataHora: new Date().toISOString(),
      usuarioId: conta.usuario.id,
    })
    return this.mapearConta(conta)
  }

  async atualizarConfiguracao(
    entrada: EntradaAtualizacaoConfiguracao,
  ): Promise<ConfiguracaoConta> {
    await aguardarLatencia()
    const conta = this.obterContaAutenticada()
    if (entrada.salarioMensal < 0 || !Number.isFinite(entrada.salarioMensal)) {
      throw new ErroApi('dados-invalidos', 'O salário mensal não pode ser negativo.')
    }
    conta.configuracao.salarioMensal = entrada.salarioMensal
    conta.configuracao.notificacoesAtivas = entrada.notificacoesAtivas
    conta.usuario.atualizadoEm = new Date().toISOString()
    eventosAuditoria.push({
      acao: 'ATUALIZACAO_CONFIGURACAO',
      dataHora: new Date().toISOString(),
      usuarioId: conta.usuario.id,
    })
    return { ...conta.configuracao }
  }

  async atualizarTema(tema: TemaUsuario): Promise<ConfiguracaoConta> {
    await aguardarLatencia()
    const conta = this.obterContaAutenticada()
    conta.configuracao.tema = tema
    conta.usuario.atualizadoEm = new Date().toISOString()
    eventosAuditoria.push({
      acao: 'ALTERACAO_TEMA',
      dataHora: new Date().toISOString(),
      usuarioId: conta.usuario.id,
    })
    return { ...conta.configuracao }
  }

  async restaurarConfiguracao(): Promise<ConfiguracaoConta> {
    await aguardarLatencia()
    const conta = this.obterContaAutenticada()
    conta.configuracao = criarConfiguracaoPadrao()
    conta.usuario.atualizadoEm = new Date().toISOString()
    eventosAuditoria.push({
      acao: 'RESTAURACAO_CONFIGURACAO',
      dataHora: new Date().toISOString(),
      usuarioId: conta.usuario.id,
    })
    return { ...conta.configuracao }
  }

  async exportarDadosTitular(): Promise<ArquivoDownload> {
    await aguardarLatencia()
    const conta = this.obterContaAutenticada()
    const perfil = this.mapearConta(conta)
    const email = normalizarEmail(conta.usuario.email)
    const contextosEParticipacoes = conta.contextos.map((contexto, indice) => ({
      contextoId: contexto.id,
      contextoNome: contexto.nome,
      tipoContexto: contexto.tipo,
      participacaoId: `participacao-${conta.usuario.id}-${indice + 1}`,
      papel: contexto.papel,
      dataIngresso: conta.usuario.criadoEm,
      dataSaida: null,
    }))
    const convitesEnviadosTitular = [...convitesEnviados.entries()].flatMap(([contextoId, lista]) => {
      return lista
        .filter((convite) => remetentesConvites.get(convite.id) === conta.usuario.id)
        .map((convite) => {
          const contexto = conta.contextos.find((item) => item.id === contextoId)
          return {
            id: convite.id,
            contextoId,
            contextoNome: contexto?.nome ?? '',
            papelProposto: convite.papelProposto,
            status: convite.status,
            dataCriacao: convite.dataCriacao,
            dataExpiracao: convite.dataExpiracao,
            dataResposta: convite.dataResposta ?? null,
            destinatarioRedigido: true,
          }
        })
    })
    const convitesRecebidosPublicos = convites
      .filter((convite) => destinatariosConvites.get(convite.id) === email
        && remetentesConvites.get(convite.id) !== conta.usuario.id)
      .map((convite) => ({
        id: convite.id,
        contextoId: convite.contextoId,
        contextoNome: convite.contextoNome,
        papelProposto: convite.papelProposto,
        status: convite.status,
        dataCriacao: convite.dataCriacao,
        dataExpiracao: convite.dataExpiracao,
        dataResposta: convite.dataResposta ?? null,
        destinatarioRedigido: true,
      }))
    const convitesRecebidosColaboracao = [...convitesEnviados.entries()].flatMap(([contextoId, lista]) => {
      return lista
        .filter((convite) => normalizarEmail(convite.emailConvidado) === email
          && remetentesConvites.get(convite.id) !== conta.usuario.id)
        .map((convite) => {
          const contexto = [...usuarios.values()]
            .flatMap((usuario) => usuario.contextos)
            .find((item) => item.id === contextoId)
          return {
            id: convite.id,
            contextoId,
            contextoNome: contexto?.nome ?? '',
            papelProposto: convite.papelProposto,
            status: convite.status,
            dataCriacao: convite.dataCriacao,
            dataExpiracao: convite.dataExpiracao,
            dataResposta: convite.dataResposta ?? null,
            destinatarioRedigido: true,
          }
        })
    })
    const convitesRecebidosTitular = [...convitesRecebidosPublicos, ...convitesRecebidosColaboracao]
    const dados = {
      geradaEm: new Date().toISOString(),
      perfil,
      configuracao: conta.configuracao,
      contextosEParticipacoes,
      transacoes: [],
      categoriasPersonalizadas: [],
      orcamentos: [],
      convitesEnviados: convitesEnviadosTitular,
      convitesRecebidos: convitesRecebidosTitular,
      dependentes: [],
      importacoes: [],
      auditoria: eventosAuditoria
        .filter((evento) => evento.usuarioId === conta.usuario.id)
        .map((evento, indice) => ({
          id: `auditoria-${conta.usuario.id}-${indice + 1}`,
          contextoId: null,
          acao: evento.acao,
          entidadeAfetada: 'USUARIO',
          registroId: conta.usuario.id,
          dataHora: evento.dataHora,
          detalhes: evento.acao,
        })),
    }
    return {
      conteudo: new Blob([JSON.stringify(dados)], { type: 'application/json' }),
      nome: `exportacao-dados-ji-${new Date().toISOString().slice(0, 10)}.json`,
    }
  }

  async encerrarConta() {
    await aguardarLatencia()
    const conta = this.obterContaAutenticada()
    const sucessoes: Array<{ participante: ParticipanteContexto; contextoId: string }> = []
    for (const contexto of conta.contextos.filter((item) => item.tipo === 'COMPARTILHADO' && item.papel === 'ADMINISTRADOR')) {
      const lista = participantes.get(contexto.id) ?? []
      const administradores = lista.filter((participante) => participante.ativo && participante.papel === 'ADMINISTRADOR')
      if (administradores.length === 1) {
        const sucessor = lista
          .filter((participante) => participante.ativo && participante.papel !== 'DEPENDENTE'
            && participante.usuarioId !== conta.usuario.id)
          .sort((a, b) => a.dataIngresso.localeCompare(b.dataIngresso) || a.id.localeCompare(b.id))[0]
        if (!sucessor) {
          throw new ErroApi('ultimo-administrador', 'Transfira a administração do contexto em Colaboração antes de encerrar a conta.', {}, 409)
        }
        sucessoes.push({ participante: sucessor, contextoId: contexto.id })
      } else if (administradores.length === 0) {
        throw new ErroApi('ultimo-administrador', 'Transfira a administração do contexto em Colaboração antes de encerrar a conta.', {}, 409)
      }
    }
    for (const { participante, contextoId } of sucessoes) {
      participante.papel = 'ADMINISTRADOR'
      const contaSucessora = [...usuarios.values()].find((item) => item.usuario.id === participante.usuarioId)
      const contextoSucessor = contaSucessora?.contextos.find((item) => item.id === contextoId)
      if (contextoSucessor) contextoSucessor.papel = 'ADMINISTRADOR'
      const sessaoSucessora = lerSessaoAtual()
      if (sessaoSucessora?.usuario.id === participante.usuarioId) {
        const contextos = sessaoSucessora.contextos.map((item) => item.id === contextoId
          ? { ...item, papel: 'ADMINISTRADOR' as const }
          : item)
        const contextoAtivo = sessaoSucessora.contextoAtivo.id === contextoId
          ? { ...sessaoSucessora.contextoAtivo, papel: 'ADMINISTRADOR' as const }
          : sessaoSucessora.contextoAtivo
        atualizarSessaoPersistida({ ...sessaoSucessora, contextos, contextoAtivo })
      }
    }

    const agora = new Date().toISOString()
    const email = normalizarEmail(conta.usuario.email)
    for (const convitesContexto of convitesEnviados.values()) {
      for (const convite of convitesContexto) {
        const remetenteProprio = remetentesConvites.get(convite.id) === conta.usuario.id
        const recebidoPeloTitular = convite.emailConvidado === email && !remetenteProprio
        if (convite.status === 'PENDENTE' && (remetenteProprio || recebidoPeloTitular)) {
          convite.status = 'CANCELADO'
          convite.dataResposta = agora
        }
      }
    }
    for (const convite of convites) {
      if (convite.status === 'PENDENTE' && destinatariosConvites.get(convite.id) === email) {
        convite.status = 'CANCELADO'
        convite.dataResposta = agora
      }
    }
    const contextosCompartilhados = new Set(conta.contextos
      .filter((contexto) => contexto.tipo === 'COMPARTILHADO').map((contexto) => contexto.id))
    for (const contextoId of contextosCompartilhados) {
      for (const participante of participantes.get(contextoId) ?? []) {
        if (participante.usuarioId === conta.usuario.id && participante.ativo) {
          participante.ativo = false
          participante.dataSaida = agora
        }
      }
    }
    conta.usuario.ativo = false
    conta.usuario.atualizadoEm = agora
    eventosAuditoria.push({
      acao: 'ENCERRAMENTO_CONTA',
      dataHora: new Date().toISOString(),
      usuarioId: conta.usuario.id,
    })
    limparArmazenamentoJi()
  }

  private obterContaAutenticada() {
    const sessao = lerSessaoAtual()
    const conta = sessao ? usuarios.get(sessao.usuario.email) : undefined
    if (!conta?.usuario.ativo) {
      throw new ErroApi('sessao-invalida', 'Faça login novamente.', {}, 401)
    }
    return conta
  }

  private obterContextoAtivoCompartilhado(exigirAdministrador = false) {
    const sessao = lerSessaoAtual()
    if (!sessao || sessao.contextoAtivo.tipo !== 'COMPARTILHADO') {
      throw new ErroApi('contexto-compartilhado-obrigatorio', 'Selecione um contexto compartilhado.', {}, 400)
    }
    if (exigirAdministrador && sessao.contextoAtivo.papel !== 'ADMINISTRADOR') {
      throw new ErroApi('acesso-negado', 'Somente administradores podem realizar esta ação.', {}, 403)
    }
    return sessao.contextoAtivo
  }

  private criarConviteDependente(contextoId: string, dependenteId: string, emailInformado: string) {
    const lista = convitesEnviados.get(contextoId) ?? []
    const agora = new Date()
    const convite: ConviteEnviado = {
      id: `convite-dependente-${contextoId}-${lista.length + 1}`,
      emailConvidado: normalizarEmail(emailInformado),
      papelProposto: 'DEPENDENTE',
      status: 'PENDENTE',
      dependenteId,
      dataCriacao: agora.toISOString(),
      dataExpiracao: new Date(agora.getTime() + 7 * 24 * 60 * 60 * 1000).toISOString(),
    }
    lista.unshift(convite)
    convitesEnviados.set(contextoId, lista)
    remetentesConvites.set(convite.id, this.obterContaAutenticada().usuario.id)
  }

  private criarResumo(usuario: UsuarioMock): UsuarioResumo {
    return {
      id: usuario.id,
      nome: usuario.nome,
      sobrenome: usuario.sobrenome,
      nomeCompleto: usuario.nomeCompleto,
      email: usuario.email,
    }
  }

  private mapearConta(conta: ContaUsuarioMock): ContaUsuario {
    return {
      id: conta.usuario.id,
      nome: conta.usuario.nome,
      sobrenome: conta.usuario.sobrenome,
      cpf: conta.usuario.cpf,
      dataNascimento: conta.usuario.dataNascimento,
      email: conta.usuario.email,
      dataCriacao: conta.usuario.criadoEm,
      dataAtualizacao: conta.usuario.atualizadoEm,
      configuracao: { ...conta.configuracao },
    }
  }
}

export function reiniciarAutenticacaoMock() {
  criarDadosIniciais()
  limparArmazenamentoJi()
}

export function obterEventosAuditoriaMock() {
  return [...eventosAuditoria]
}

export function obterConvitesMock() {
  return convites.map((convite) => ({ ...convite }))
}

export function obterConvitesEnviadosMock(contextoId: string) {
  return (convitesEnviados.get(contextoId) ?? []).map((convite) => ({ ...convite }))
}

export function obterParticipantesContextoMock(contextoId: string) {
  return (participantes.get(contextoId) ?? []).map((participante) => ({ ...participante }))
}

export function adicionarColaboradorElegivelMock(contextoId: string, email?: string) {
  const lista = participantes.get(contextoId) ?? []
  const conta = email ? usuarios.get(normalizarEmail(email)) : undefined
  const contexto = [...usuarios.values()].flatMap((item) => item.contextos).find((item) => item.id === contextoId)
  const participante: ParticipanteContexto = {
    id: `participante-sintetico-${contextoId}`,
    usuarioId: conta?.usuario.id ?? `usuario-sintetico-${contextoId}`,
    nome: conta?.usuario.nomeCompleto ?? 'Colaborador de teste',
    email: conta?.usuario.email ?? 'colaborador.teste@example.test',
    papel: 'COLABORADOR',
    dataIngresso: new Date(0).toISOString(),
    ativo: true,
  }
  lista.push(participante)
  participantes.set(contextoId, lista)
  if (conta && contexto && !conta.contextos.some((item) => item.id === contextoId)) {
    conta.contextos.push({ ...contexto, papel: 'COLABORADOR' })
  }
  return participante.id
}

export function obterContaUsuarioMock(email: string) {
  const conta = usuarios.get(normalizarEmail(email))
  if (!conta) return null

  return {
    usuario: { ...conta.usuario },
    configuracao: { ...conta.configuracao },
    contextoPessoal: { ...conta.contextos[0] },
    contextos: conta.contextos.map((contexto) => ({ ...contexto })),
  }
}

export function definirDestinatarioConviteMock(conviteId: string, email: string) {
  destinatariosConvites.set(conviteId, normalizarEmail(email))
}

let avisoEncerramentoPendente = false

/** Mantém apenas destinos relativos à aplicação; nunca redireciona para URL externa. */
export function destinoInternoOuPadrao(destino: unknown, padrao = '/app') {
  if (typeof destino !== 'string' || !destino.startsWith('/') || destino.startsWith('//')) return padrao
  try {
    const url = new URL(destino, window.location.origin)
    return `${url.pathname}${url.search}${url.hash}`
  } catch {
    return padrao
  }
}

export function registrarAvisoEncerramento() {
  avisoEncerramentoPendente = true
}

export function obterAvisoEncerramento() {
  if (!avisoEncerramentoPendente) return null
  return 'Conta encerrada. Seus dados foram preservados conforme as regras do Ji.'
}

export function limparAvisoEncerramento() {
  avisoEncerramentoPendente = false
}

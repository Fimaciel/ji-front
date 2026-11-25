import simbolo from '../assets/ji-logo-symbol.svg'
import vertical from '../assets/ji-logo-vertical.svg'
import estilos from './LogoJi.module.css'

interface PropriedadesLogoJi {
  tamanho?: number
  somenteSimbolo?: boolean
}

export function LogoJi({ tamanho = 40, somenteSimbolo = false }: PropriedadesLogoJi) {
  return (
    <img className={`${estilos.logo} ${somenteSimbolo ? '' : estilos.vertical}`} src={somenteSimbolo ? simbolo : vertical} alt="Ji" width={tamanho} />
  )
}

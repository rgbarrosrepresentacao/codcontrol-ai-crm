// Força da senha em 4 níveis, com texto simples para o usuário.
export function passwordStrength(senha: string): { nivel: 0 | 1 | 2 | 3 | 4; texto: string; cor: string } {
    if (!senha) return { nivel: 0, texto: '', cor: '' }
    let pontos = 0
    if (senha.length >= 8) pontos++
    if (senha.length >= 12) pontos++
    if (/[a-z]/.test(senha) && /[A-Z]/.test(senha)) pontos++
    if (/\d/.test(senha)) pontos++
    if (/[^A-Za-z0-9]/.test(senha)) pontos++
    if (senha.length < 6) return { nivel: 1, texto: 'Muito curta', cor: 'bg-red-500' }
    if (pontos <= 1) return { nivel: 1, texto: 'Fraca', cor: 'bg-red-500' }
    if (pontos === 2) return { nivel: 2, texto: 'Razoável', cor: 'bg-amber-500' }
    if (pontos === 3) return { nivel: 3, texto: 'Boa', cor: 'bg-lime-500' }
    return { nivel: 4, texto: 'Forte', cor: 'bg-emerald-500' }
}

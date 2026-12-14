/**
 * Roda uma vez quando o servidor liga.
 * Confere se a chave de administrador da OpenAI (créditos de IA) funciona e
 * anota o resultado no registro do servidor — sem nunca mostrar a chave.
 */
export async function register() {
    if (process.env.NEXT_RUNTIME !== 'nodejs') return
    const key = (process.env.OPENAI_ADMIN_KEY || '').trim()
    if (!key) {
        console.log('[AI_CREDITS] Créditos de IA desligados (sem OPENAI_ADMIN_KEY): todos usam a própria chave.')
        return
    }
    try {
        const res = await fetch('https://api.openai.com/v1/organization/projects?limit=1', {
            headers: { Authorization: `Bearer ${key}` },
            signal: AbortSignal.timeout(10_000),
        })
        if (res.ok) console.log('[AI_CREDITS] Chave de administrador da OpenAI: OK. Créditos de IA ligados.')
        else console.error(`[AI_CREDITS] Chave de administrador da OpenAI recusada (HTTP ${res.status}). Confira a chave no Coolify.`)
    } catch (err) {
        console.error('[AI_CREDITS] Não consegui testar a chave de administrador da OpenAI:', err instanceof Error ? err.message : 'erro')
    }
}

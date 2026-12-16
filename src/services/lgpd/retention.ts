import type { SupabaseClient } from '@supabase/supabase-js'

/** Quantos dias as cópias brutas das mensagens (fila do webhook) ficam guardadas. */
export const WEBHOOK_JOBS_KEEP_DAYS = 30

export function webhookJobsCutoff(now: Date = new Date(), days = WEBHOOK_JOBS_KEEP_DAYS): string {
    return new Date(now.getTime() - days * 24 * 60 * 60 * 1000).toISOString()
}

/**
 * Apaga as cópias brutas já processadas (concluídas ou com erro) com mais de 30 dias.
 * As da fila (pendentes/processando) ficam. A conversa no chat não muda: ela fica em "messages".
 * Nunca lança erro; devolve quantas apagou (ou -1 se falhou).
 */
export async function cleanupOldWebhookJobs(db: SupabaseClient, now: Date = new Date()): Promise<number> {
    try {
        const { error, count } = await db.from('webhook_jobs')
            .delete({ count: 'exact' })
            .in('status', ['done', 'failed'])
            .lt('created_at', webhookJobsCutoff(now))
        if (error) {
            console.error('[LGPD_RETENTION] Erro ao apagar cópias antigas:', error.message)
            return -1
        }
        if (count) console.log(`[LGPD_RETENTION] ${count} cópias brutas com mais de ${WEBHOOK_JOBS_KEEP_DAYS} dias apagadas.`)
        return count || 0
    } catch (err) {
        console.error('[LGPD_RETENTION] Falha ao apagar cópias antigas:', err)
        return -1
    }
}

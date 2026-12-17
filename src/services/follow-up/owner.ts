import type { SupabaseClient } from '@supabase/supabase-js';

/** Horas sem lembrete automático depois que o dono escreve na conversa. */
export const OWNER_FOLLOWUP_QUIET_HOURS = 24;

/**
 * O dono escreveu nesta conversa nas últimas 24 h? Então ele está cuidando dela e o lembrete
 * automático não sai (antes um lembrete contradisse uma oferta que o dono tinha feito).
 * Devolve o motivo do pulo, ou null.
 */
export async function ownerFollowUpSkip(db: SupabaseClient, conversationId: string, now: Date = new Date()): Promise<string | null> {
    const since = new Date(now.getTime() - OWNER_FOLLOWUP_QUIET_HOURS * 3_600_000).toISOString();
    const { data, error } = await db.from('messages').select('id')
        .eq('conversation_id', conversationId).eq('from_me', true).eq('ai_generated', false)
        .gte('created_at', since).limit(1);
    if (error) return null;
    return data && data.length ? `O dono escreveu nesta conversa nas últimas ${OWNER_FOLLOWUP_QUIET_HOURS} horas: ele está cuidando dela.` : null;
}

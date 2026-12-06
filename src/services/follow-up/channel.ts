import { isWithinServiceWindow } from '@/services/whatsapp/rules';

type Db = ReturnType<typeof import('@/lib/supabase-admin').getSupabaseAdmin>;

/**
 * O lembrete pode sair por este número agora?
 * - Evolution: precisa estar conectado (quando checkConnected).
 * - Meta: só dentro da janela de 24 h desde a última mensagem da cliente
 *   (fora dela a Meta só aceita modelo aprovado).
 * Devolve o motivo para pular, ou null se pode enviar.
 */
export async function followUpChannelSkip(
    supabase: Db,
    instance: { provider_type?: string | null; status?: string | null } | null,
    conversationId: string,
    checkConnected: boolean,
): Promise<string | null> {
    if (!instance) return 'Instância do WhatsApp não encontrada.';
    if (instance.provider_type === 'META') {
        const { data } = await supabase
            .from('messages')
            .select('created_at')
            .eq('conversation_id', conversationId)
            .eq('from_me', false)
            .order('created_at', { ascending: false })
            .limit(1)
            .maybeSingle();
        return isWithinServiceWindow(data?.created_at)
            ? null
            : 'Janela de 24 h da Meta fechada: fora dela só é possível mandar modelo aprovado.';
    }
    if (instance.provider_type && instance.provider_type !== 'EVOLUTION') {
        return `Tipo de número não suportado: ${instance.provider_type}.`;
    }
    if (checkConnected && instance.status !== 'connected') {
        return `Instância do WhatsApp está desconectada (status: ${instance.status}).`;
    }
    return null;
}

import { isWithinServiceWindow } from '@/services/whatsapp/rules';

type Db = ReturnType<typeof import('@/lib/supabase-admin').getSupabaseAdmin>;

/**
 * O lembrete pode sair por este número agora?
 * - Só pelo número oficial (API da Meta), e só dentro da janela de 24 h desde
 *   a última mensagem da cliente (grátis; fora dela a Meta só aceita modelo
 *   aprovado, que é pago).
 * - Evolution: nunca (o número da Evolution virou o suporte do CodControl).
 * Devolve o motivo para pular, ou null se pode enviar.
 */
export async function followUpChannelSkip(
    supabase: Db,
    instance: { provider_type?: string | null; status?: string | null } | null,
    conversationId: string,
): Promise<string | null> {
    if (!instance) return 'Instância do WhatsApp não encontrada.';
    if (instance.provider_type !== 'META') return 'O follow-up só sai pelo número oficial (API da Meta).';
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

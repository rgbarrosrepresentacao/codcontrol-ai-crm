/**
 * Avisos de entrega x follow-up de vendas:
 * - o número de suporte não faz follow-up de vendas;
 * - quem recebeu um aviso de entrega e não respondeu depois não recebe
 *   lembrete de venda.
 * Se as tabelas dos avisos ainda não existirem, nada é bloqueado.
 */
type Db = ReturnType<typeof import('@/lib/supabase-admin').getSupabaseAdmin>;

/** Número de suporte escolhido pelo dono (ou null). */
export async function supportInstanceOf(supabase: Db, userId: string): Promise<string | null> {
    const { data } = await supabase.from('delivery_notice_settings').select('support_instance_id').eq('user_id', userId).maybeSingle();
    return (data?.support_instance_id as string | null | undefined) || null;
}

/** Motivo para não mandar o follow-up de vendas, ou null se pode. */
export async function deliveryFollowUpBlock(supabase: Db, a: {
    supportInstanceId: string | null;
    conversationInstanceId: string | null;
    contactId: string;
    /** Última mensagem da cliente nesta conversa. */
    lastInboundAt: string | null;
}): Promise<string | null> {
    if (a.supportInstanceId && a.conversationInstanceId === a.supportInstanceId) {
        return 'Conversa no número de suporte: o follow-up de vendas não sai por ele.';
    }
    let q = supabase.from('delivery_notices').select('id').eq('contact_id', a.contactId).eq('status', 'enviado');
    if (a.lastInboundAt) q = q.gt('sent_at', a.lastInboundAt);
    const { data } = await q.limit(1);
    return data?.length ? 'A última mensagem para a cliente foi um aviso de entrega.' : null;
}

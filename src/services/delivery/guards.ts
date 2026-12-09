/**
 * Avisos de entrega x follow-up de vendas: quem recebeu um aviso de entrega
 * e não respondeu depois não recebe lembrete de venda.
 * Se as tabelas dos avisos ainda não existirem, nada é bloqueado.
 */
type Db = ReturnType<typeof import('@/lib/supabase-admin').getSupabaseAdmin>;

/** Motivo para não mandar o follow-up de vendas, ou null se pode. */
export async function deliveryFollowUpBlock(supabase: Db, a: {
    contactId: string;
    /** Última mensagem da cliente nesta conversa. */
    lastInboundAt: string | null;
}): Promise<string | null> {
    let q = supabase.from('delivery_notices').select('id').eq('contact_id', a.contactId).eq('status', 'enviado');
    if (a.lastInboundAt) q = q.gt('sent_at', a.lastInboundAt);
    const { data } = await q.limit(1);
    return data?.length ? 'A última mensagem para a cliente foi um aviso de entrega.' : null;
}

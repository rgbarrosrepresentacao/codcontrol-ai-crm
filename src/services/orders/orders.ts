/**
 * Pacote 2 — Grava o pedido confirmado. Sem integração automática com a Logzz:
 * o dono lança o pedido lá e marca o status na tela Pedidos.
 */
import { getSupabaseAdmin } from '@/lib/supabase-admin';
import type { OrderData } from './order-data';

export const ORDERS_PAGE_URL = `${process.env.NEXT_PUBLIC_APP_URL || 'https://codcontrolpro.bond'}/dashboard/pedidos`;

/** Link da conversa da cliente no CRM. */
export function chatPageUrl(contactId: string): string {
    return `${process.env.NEXT_PUBLIC_APP_URL || 'https://codcontrolpro.bond'}/dashboard/chat?contactId=${encodeURIComponent(contactId)}`;
}

export type NotificationStatus = 'pendente' | 'enviado' | 'falhou' | 'desligado';

interface CreateOrderInput {
    userId: string;
    contactId: string;
    conversationId: string | null;
    campaignId: string | null;
    productId: string | null;
    customerPhone: string;
    order: OrderData;
    usedPromo: boolean;
    /** Só em "Do meu jeito" ('livre'). Vazio = o padrão da tabela ('entrega'). */
    saleType?: 'livre';
}

export class OrderService {
    /**
     * Cria o pedido "a lançar". Se já existe um pendente para o contato
     * (índice único), devolve o existente em vez de duplicar.
     */
    static async create(input: CreateOrderInput): Promise<{ id: string; duplicated: boolean } | null> {
        const supabase = getSupabaseAdmin();
        const o = input.order;
        const { data, error } = await supabase.from('orders').insert({
            user_id: input.userId,
            contact_id: input.contactId,
            conversation_id: input.conversationId,
            campaign_id: input.campaignId,
            product_id: input.productId,
            product_name: o.produto,
            variation: o.variacao,
            quantity: o.quantidade,
            total_price: o.valor_total,
            used_promo: input.usedPromo,
            customer_name: o.nome,
            customer_phone: input.customerPhone,
            cpf: o.cpf,
            cep: o.cep,
            street: o.rua,
            number: o.numero,
            complement: o.complemento,
            neighborhood: o.bairro,
            city: o.cidade,
            state: o.estado,
            reference: o.ponto_referencia,
            delivery_preference: o.preferencia_entrega,
            notes: o.observacoes,
            raw_data: o,
            ...(input.saleType ? { sale_type: input.saleType } : {}),
        }).select('id').single();

        if (!error && data) return { id: data.id, duplicated: false };

        if (error?.code === '23505') {
            const { data: existing } = await supabase
                .from('orders')
                .select('id')
                .eq('contact_id', input.contactId)
                .eq('status', 'lancar')
                .maybeSingle();
            if (existing) return { id: existing.id, duplicated: true };
        }
        console.error('[ORDERS] Falha ao gravar pedido:', error?.message || error);
        return null;
    }

    /** A cliente tem um pedido "a lançar" (ainda não lançado na Logzz)? */
    static async hasPending(contactId: string): Promise<boolean> {
        const supabase = getSupabaseAdmin();
        const { data, error } = await supabase
            .from('orders')
            .select('id')
            .eq('contact_id', contactId)
            .eq('status', 'lancar')
            .limit(1);
        if (error) console.error('[ORDERS] Falha ao procurar pedido pendente:', error.message);
        return !!data && data.length > 0;
    }

    /** Acrescenta uma observação ao pedido "a lançar" da cliente (aparece na tela Pedidos). */
    static async appendNoteToPending(contactId: string, note: string): Promise<boolean> {
        const supabase = getSupabaseAdmin();
        const { data } = await supabase
            .from('orders')
            .select('id, notes')
            .eq('contact_id', contactId)
            .eq('status', 'lancar')
            .maybeSingle();
        if (!data) return false;
        const notes = [data.notes, note].filter(Boolean).join(' | ');
        const { error } = await supabase.from('orders').update({ notes }).eq('id', data.id);
        if (error) console.error('[ORDERS] Falha ao anotar mudança no pedido:', error.message);
        return !error;
    }

    static async setNotificationStatus(orderId: string, status: NotificationStatus): Promise<void> {
        const supabase = getSupabaseAdmin();
        const { error } = await supabase.from('orders').update({ notification_status: status }).eq('id', orderId);
        if (error) console.error('[ORDERS] Falha ao atualizar status do aviso:', error.message);
    }
}

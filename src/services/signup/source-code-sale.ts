import type { SupabaseClient } from '@supabase/supabase-js'
import { evolutionApi } from '@/lib/evolution'
import { toEvolutionNumber } from '@/services/whatsapp/rules'
import { amountInReais } from '@/lib/kiwify-plan'
import { supportInstance } from '@/services/signup/signup-code'

export type SourceCodeEvent = 'aprovada' | 'estornada'

function brl(n: number): string {
    return n > 0 ? n.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' }) : 'valor a conferir'
}

export function sourceCodeSaleText(ev: SourceCodeEvent, buyer: { name?: string; email?: string; phone?: string }, amount: unknown): string {
    const head = ev === 'aprovada'
        ? '💻 *Venda do código do CodControl!*'
        : '↩️ *Venda do código do CodControl estornada*'
    const tail = ev === 'aprovada'
        ? 'Chame a pessoa para combinar a instalação (30 dias de suporte começam na entrega).'
        : 'O pagamento voltou (reembolso ou chargeback). Não entregue o código.'
    return [
        head,
        '',
        `👤 *Nome:* ${buyer.name || 'Não informado'}`,
        `📧 *E-mail:* ${buyer.email || '—'}`,
        `📱 *WhatsApp:* ${buyer.phone || '—'}`,
        `💰 *Valor:* ${brl(amountInReais(amount))}`,
        '',
        tail,
    ].join('\n')
}

/**
 * Avisa o dono do CodControl (WhatsApp de avisos do administrador) pelo
 * número de suporte. Nunca lança erro; devolve se o aviso saiu.
 */
export async function alertSourceCodeSale(
    db: SupabaseClient,
    ev: SourceCodeEvent,
    buyer: { name?: string; email?: string; phone?: string },
    amount: unknown,
): Promise<boolean> {
    return sendToAdmin(db, sourceCodeSaleText(ev, buyer, amount))
}

/** Manda um texto para o WhatsApp de avisos do administrador, pelo número de suporte. */
export async function sendToAdmin(db: SupabaseClient, text: string): Promise<boolean> {
    try {
        const { data: admin } = await db
            .from('profiles')
            .select('notification_whatsapp')
            .eq('is_admin', true)
            .not('notification_whatsapp', 'is', null)
            .limit(1)
            .maybeSingle()
        const ownerPhone = admin?.notification_whatsapp
        const support = await supportInstance(db)
        if (!ownerPhone || !support) {
            console.error('[SOURCE_CODE_SALE] Sem WhatsApp de avisos do dono ou sem número de suporte conectado.')
            return false
        }
        const res = await evolutionApi.sendTextMessage(support.instance_name, toEvolutionNumber(ownerPhone), text)
        return !!res?.key?.id
    } catch (err) {
        console.error('[SOURCE_CODE_SALE] Erro ao avisar o dono:', err instanceof Error ? err.message : err)
        return false
    }
}

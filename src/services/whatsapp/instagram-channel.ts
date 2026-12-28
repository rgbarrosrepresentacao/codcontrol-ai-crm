/** O que muda no atendimento quando a conversa é pelo Direct do Instagram. */
import { pickSourceInstance } from '@/services/social/direct-account';
import { IG_PROVIDER } from '@/services/social/instagram-direct';
import type { AlertChannel } from './notifications';
import type { SaleMode } from './product-sheet';

type Db = ReturnType<typeof import('@/lib/supabase-admin').getSupabaseAdmin>;

/** O que a IA precisa saber quando a conversa é pelo Direct. */
export function instagramContext(saleMode: SaleMode): string {
    return [
        '[CANAL: DIRECT DO INSTAGRAM] Esta conversa é pelo Direct do Instagram, não pelo WhatsApp: não fale como se estivesse no WhatsApp e não ofereça áudio. Escreva mensagens curtas.',
        saleMode === 'entrega'
            ? 'Você não tem o telefone da cliente. Antes do resumo do pedido, peça o número de WhatsApp dela com DDD (a entrega precisa dele) e coloque no resumo uma linha "WhatsApp: (DDD) número".'
            : null,
    ].filter(Boolean).join(' ');
}

/** Por onde sai o aviso ao dono numa conversa do Direct: o WhatsApp dele, nunca o Instagram. */
export async function instagramAlertChannel(db: Db, userId: string, preferredId: string, fallback: AlertChannel): Promise<AlertChannel> {
    const { data } = await db.from('whatsapp_instances').select('id, user_id, instance_name, provider_type, status')
        .eq('user_id', userId).order('created_at', { ascending: true });
    const rows = data || [];
    const pick = rows.find(r => r.id === preferredId && r.provider_type !== IG_PROVIDER) || pickSourceInstance(rows);
    return pick ? { id: pick.id, user_id: pick.user_id, instance_name: pick.instance_name, provider_type: pick.provider_type } : fallback;
}

/** No Direct a cliente costuma perguntar o preço sem dizer de qual produto. */
export const DIRECT_UNKNOWN_PRODUCT = 'Há mais de um produto e ainda não dá para saber qual a cliente quer: não adivinhe nem passe preço. Pergunte de forma natural qual deles é, citando os nomes.';

/** O dono desmarcou algum produto no Direct: a IA fica só nos marcados. */
export const DIRECT_ONLY_MARKED = 'Neste Instagram você atende somente os produtos listados em "PRODUTOS QUE VOCÊ REPRESENTA". Não ofereça, não passe preço e não fale de outro produto; se perguntarem por outro, diga com educação que por aqui você não atende esse.';

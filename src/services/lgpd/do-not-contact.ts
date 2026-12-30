/**
 * Lista "Não contatar" (LGPD), separada por conta: quem pediu para sair ou teve os dados apagados
 * nunca mais recebe disparo nem lembrete de venda. Guarda só um código do número (hash), nunca o número.
 * Avisos de um pedido em andamento continuam (são sobre a compra dela). Se ela mesma chamar, a IA responde.
 */
import { createHash } from 'crypto';
import { phoneKey } from '@/services/whatsapp/rules';

type Db = ReturnType<typeof import('@/lib/supabase-admin').getSupabaseAdmin>;

export type DoNotContactReason = 'pediu_sair' | 'dados_apagados';

/** Código do número para esta conta (o mesmo número com ou sem 55 / 9 extra dá o mesmo código). */
export function phoneHash(userId: string, phone: string | null | undefined): string | null {
    const key = phoneKey(phone);
    if (!key || !userId) return null;
    return createHash('sha256').update(`${userId}:${key}`).digest('hex');
}

export async function addDoNotContact(db: Db, userId: string, phone: string | null | undefined, reason: DoNotContactReason): Promise<boolean> {
    const hash = phoneHash(userId, phone);
    if (!hash) return false;
    const { error } = await db.from('do_not_contact')
        .upsert({ user_id: userId, phone_hash: hash, reason }, { onConflict: 'user_id,phone_hash', ignoreDuplicates: true });
    if (error) console.warn('[LGPD] Falha ao guardar na lista Não contatar:', error.message);
    return !error;
}

/**
 * Quais destes números estão na lista desta conta (devolve os números, como vieram).
 * `strict`: se não der para ler a lista, lança erro (o disparo prefere não mandar).
 */
export async function doNotContactPhones(db: Db, userId: string, phones: string[], opts: { strict?: boolean } = {}): Promise<Set<string>> {
    const byHash = new Map<string, string[]>();
    for (const p of phones) {
        const h = phoneHash(userId, p);
        if (!h) continue;
        byHash.set(h, [...(byHash.get(h) || []), p]);
    }
    const out = new Set<string>();
    const hashes = [...byHash.keys()];
    for (let i = 0; i < hashes.length; i += 200) {
        const { data, error } = await db.from('do_not_contact').select('phone_hash')
            .eq('user_id', userId).in('phone_hash', hashes.slice(i, i + 200));
        if (error) {
            if (opts.strict) throw new Error(`Não deu para ler a lista Não contatar: ${error.message}`);
            console.warn('[LGPD] Falha ao ler a lista Não contatar:', error.message);
            return out;
        }
        for (const r of data || []) for (const p of byHash.get(r.phone_hash) || []) out.add(p);
    }
    return out;
}

export async function isDoNotContact(db: Db, userId: string, phone: string | null | undefined): Promise<boolean> {
    if (!phone) return false;
    return (await doNotContactPhones(db, userId, [phone])).size > 0;
}

/** Motivo para não mandar lembrete de venda a este contato, ou null. Em erro, não bloqueia. */
export async function contactDoNotContactBlock(db: Db, contactId: string): Promise<string | null> {
    const { data, error } = await db.from('contacts').select('user_id, phone, whatsapp_id').eq('id', contactId).maybeSingle();
    if (error || !data) return null;
    return (await isDoNotContact(db, data.user_id, data.phone || data.whatsapp_id))
        ? 'A cliente pediu para não receber mensagens (lista Não contatar).'
        : null;
}

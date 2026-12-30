/**
 * Números que o dono bloqueou no disparo: nunca recebem, nem pelo CRM nem pela lista.
 * É uma lista separada da "Não contatar" (quem pediu para sair), para o dono poder ver e desfazer.
 */
import { getSupabaseAdmin } from '@/lib/supabase-admin';
import { phoneKey } from '@/services/whatsapp/rules';
import { parseList } from './broadcast-list';

const db = () => getSupabaseAdmin();

export interface BlockedNumber { key: string; phone: string; name: string | null; createdAt: string }

/** Códigos (phoneKey) bloqueados. Se não der para ler, lança erro: o disparo prefere não mandar. */
export async function blockedKeys(userId: string): Promise<Set<string>> {
    const out = new Set<string>();
    for (let from = 0; from < 50_000; from += 1000) {
        const { data, error } = await db().from('broadcast_blocked').select('phone_key')
            .eq('user_id', userId).order('phone_key').range(from, from + 999);
        if (error) throw new Error(`Não deu para ler os números bloqueados: ${error.message}`);
        const page = (data || []) as { phone_key: string }[];
        for (const r of page) out.add(r.phone_key);
        if (page.length < 1000) break;
    }
    return out;
}

export async function isBlockedByOwner(userId: string, phone: string): Promise<boolean> {
    const key = phoneKey(phone);
    if (!key) return false;
    const { data, error } = await db().from('broadcast_blocked').select('phone_key').eq('user_id', userId).eq('phone_key', key).limit(1);
    if (error) throw new Error(`Não deu para ler os números bloqueados: ${error.message}`);
    return !!(data as unknown[] | null)?.length;
}

export async function listBlocked(userId: string): Promise<BlockedNumber[]> {
    const { data, error } = await db().from('broadcast_blocked').select('phone_key, phone, name, created_at')
        .eq('user_id', userId).order('created_at', { ascending: false }).limit(1000);
    if (error) throw new Error(error.message);
    return ((data || []) as { phone_key: string; phone: string; name: string | null; created_at: string }[])
        .map(r => ({ key: r.phone_key, phone: r.phone, name: r.name, createdAt: r.created_at }));
}

export async function blockNumbers(userId: string, text: string): Promise<{ ok: true; added: number; invalid: number } | { ok: false; error: string }> {
    const { entries, invalid } = parseList(text);
    if (!entries.length) return { ok: false, error: 'Não achei nenhum número com DDD.' };
    if (entries.length > 1000) return { ok: false, error: 'Bloqueie no máximo 1.000 números por vez.' };
    const rows = entries.map(e => ({ user_id: userId, phone_key: e.key, phone: e.phone, name: e.name }));
    const { error } = await db().from('broadcast_blocked').upsert(rows, { onConflict: 'user_id,phone_key', ignoreDuplicates: true });
    if (error) throw new Error(error.message);
    return { ok: true, added: entries.length, invalid };
}

export async function unblockNumber(userId: string, key: string): Promise<void> {
    const { error } = await db().from('broadcast_blocked').delete().eq('user_id', userId).eq('phone_key', key);
    if (error) throw new Error(error.message);
}

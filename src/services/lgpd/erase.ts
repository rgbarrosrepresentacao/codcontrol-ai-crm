/**
 * "Apagar dados da cliente" (LGPD): apaga conversa, mensagens, áudios e fotos, cópias brutas,
 * avisos de entrega e listas de disparo; pedidos de venda feita ficam (obrigação legal), os
 * cancelados/frustrados perdem nome, telefone, CPF e endereço. O número entra na lista "Não contatar"
 * e o pedido fica registrado (sem dados da cliente). O trabalho no banco é uma função só (tudo ou nada).
 */
import { phoneKey } from '@/services/whatsapp/rules';
import { phoneHash } from './do-not-contact';
import { chatMediaPaths } from './media';

type Db = ReturnType<typeof import('@/lib/supabase-admin').getSupabaseAdmin>;

/** Padrão do número (só dígitos) aceitando com/sem 55 e com/sem o 9 extra. */
export function phoneRegex(phone: string | null | undefined): string | null {
    const key = phoneKey(phone);
    if (!key) return null;
    if (key.startsWith('55') && key.length === 12) return `(55)?${key.slice(2, 4)}9?${key.slice(-8)}`;
    return key;
}

export interface EraseSummary {
    contatos: number;
    mensagens: number;
    arquivos: number;
    copias_brutas: number;
    avisos_entrega: number;
    listas_disparo: number;
    pedidos_guardados: number;
    pedidos_anonimizados: number;
}

export async function eraseCustomer(db: Db, a: { userId: string; contactId: string; requestedBy: string }):
    Promise<{ ok: true; summary: EraseSummary } | { ok: false; error: string }> {
    const { data: contact } = await db.from('contacts').select('id, phone, whatsapp_id')
        .eq('id', a.contactId).eq('user_id', a.userId).maybeSingle();
    if (!contact) return { ok: false, error: 'Contato não encontrado.' };

    const phone = contact.phone || contact.whatsapp_id || '';
    const { data, error } = await db.rpc('lgpd_erase_contact', {
        p_user_id: a.userId,
        p_contact_id: a.contactId,
        p_requested_by: a.requestedBy,
        p_phone_regex: phoneRegex(phone) || '',
        p_phone_hash: phoneHash(a.userId, phone) || '',
    });
    if (error || !data) {
        console.error('[LGPD] Falha ao apagar os dados da cliente:', error?.message);
        return { ok: false, error: 'Não consegui apagar. Nada foi apagado; tente de novo.' };
    }
    const r = data as Record<string, unknown>;

    // Número guardado fora do contato (bloqueados do disparo). A lista "Não contatar" continua barrando.
    const key = phoneKey(phone);
    if (key) {
        const { error: blockedErr } = await db.from('broadcast_blocked').delete().eq('user_id', a.userId).eq('phone_key', key);
        if (blockedErr) console.warn('[LGPD] Falha ao apagar o número dos bloqueados:', blockedErr.message);
    }

    // Arquivos (fora do banco): se falhar, o resto já foi apagado e o erro fica no registro do servidor.
    const paths = chatMediaPaths(Array.isArray(r.media_texts) ? (r.media_texts as string[]) : []);
    let arquivos = 0;
    for (let i = 0; i < paths.length; i += 100) {
        const { data: removed, error: stErr } = await db.storage.from('chat-media').remove(paths.slice(i, i + 100));
        if (stErr) console.warn('[LGPD] Falha ao apagar arquivos da cliente:', stErr.message);
        arquivos += removed?.length || 0;
    }

    const num = (k: string) => (typeof r[k] === 'number' ? (r[k] as number) : 0);
    const summary: EraseSummary = {
        contatos: num('contatos'),
        mensagens: num('mensagens'),
        arquivos,
        copias_brutas: num('copias_brutas'),
        avisos_entrega: num('avisos_entrega'),
        listas_disparo: num('listas_disparo'),
        pedidos_guardados: num('pedidos_guardados'),
        pedidos_anonimizados: num('pedidos_anonimizados'),
    };
    if (typeof r.request_id === 'string') {
        await db.from('lgpd_requests').update({ removed: summary }).eq('id', r.request_id).eq('user_id', a.userId);
    }
    console.log(`[LGPD] Dados de uma cliente apagados | conta=${a.userId} | ${JSON.stringify(summary)}`);
    return { ok: true, summary };
}

/** Frase para o dono depois de apagar. */
export function eraseSummaryText(s: EraseSummary): string {
    const parts = [`${s.mensagens} mensagens`, `${s.arquivos} áudios/fotos`];
    if (s.pedidos_anonimizados) parts.push(`${s.pedidos_anonimizados} pedido(s) cancelado(s) sem dados pessoais`);
    const kept = s.pedidos_guardados ? ` ${s.pedidos_guardados} pedido(s) de venda feita ficaram guardados (a lei exige).` : '';
    return `Dados apagados: ${parts.join(', ')}. O número entrou na lista Não contatar.${kept}`;
}

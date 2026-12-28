/**
 * Envio de UMA mensagem do dono para UM cliente, fora da tela do Chat
 * (hoje: pela conexão com o Claude). Faz o mesmo que o Chat ao Vivo:
 * manda pelo número da conversa, grava a mensagem como humana e pausa a IA
 * naquela conversa (etiqueta HUMANO), para a IA não atropelar o dono.
 */
import { getSupabaseAdmin } from '@/lib/supabase-admin';
import { evolutionApi } from '@/lib/evolution';
import { IG_PROVIDER } from '@/services/social/instagram-direct';

/** Janela da API Oficial: fora dela só dá para mandar modelo aprovado. */
export const META_WINDOW_HOURS = 24;

export type ManualSendResult =
    | { ok: true; messageId: string; contactName: string }
    | { ok: false; error: string };

/** A última mensagem da cliente ainda está dentro da janela de 24h da Meta? */
export function insideMetaWindow(lastInboundAt: string | null | undefined, now = Date.now()): boolean {
    if (!lastInboundAt) return false;
    const t = new Date(lastInboundAt).getTime();
    return Number.isFinite(t) && now - t < META_WINDOW_HOURS * 60 * 60 * 1000;
}

export async function sendManualText(userId: string, contactId: string, text: string): Promise<ManualSendResult> {
    const db = getSupabaseAdmin();
    const body = text.trim();
    if (!body) return { ok: false, error: 'A mensagem está vazia.' };

    const { data: contact } = await db.from('contacts')
        .select('id, name, push_name, phone, whatsapp_id, instance_id, ai_tag')
        .eq('id', contactId).eq('user_id', userId).maybeSingle();
    if (!contact) return { ok: false, error: 'Contato não encontrado nesta conta.' };
    if (contact.ai_tag === 'OPT_OUT') {
        return { ok: false, error: 'Esta cliente pediu para não receber mais mensagens. Não envie.' };
    }

    const { data: conversation } = await db.from('conversations')
        .select('id, instance_id')
        .eq('user_id', userId).eq('contact_id', contactId).maybeSingle();
    if (!conversation) return { ok: false, error: 'Esta cliente ainda não tem conversa no CRM.' };

    const instanceId = conversation.instance_id || contact.instance_id;
    const { data: instance } = await db.from('whatsapp_instances')
        .select('*').eq('id', instanceId).eq('user_id', userId).maybeSingle();
    if (!instance) return { ok: false, error: 'O número de WhatsApp desta conversa não foi encontrado.' };

    const to = String(contact.whatsapp_id || contact.phone || '');
    if (!to) return { ok: false, error: 'O contato está sem número de WhatsApp.' };

    let messageId = '';
    try {
        if (instance.provider_type === IG_PROVIDER) {
            const { data: lastIn } = await db.from('messages')
                .select('created_at').eq('user_id', userId).eq('contact_id', contactId).eq('from_me', false)
                .order('created_at', { ascending: false }).limit(1).maybeSingle();
            if (!insideMetaWindow(lastIn?.created_at)) {
                return { ok: false, error: `Pelo Direct só dá para responder até ${META_WINDOW_HOURS} horas depois da última mensagem da cliente. Já passou desse prazo: a cliente precisa mandar mensagem primeiro.` };
            }
            const { MessageService } = await import('@/services/whatsapp/messages');
            const result = await MessageService.send(instance.id, to, body);
            if (!result.success) return { ok: false, error: `O Instagram recusou o envio: ${result.error || 'erro desconhecido'}` };
            messageId = result.messageId || '';
        } else if (instance.provider_type === 'META') {
            const { data: lastIn } = await db.from('messages')
                .select('created_at').eq('user_id', userId).eq('contact_id', contactId).eq('from_me', false)
                .order('created_at', { ascending: false }).limit(1).maybeSingle();
            if (!insideMetaWindow(lastIn?.created_at)) {
                return { ok: false, error: `Pela API Oficial só dá para responder até ${META_WINDOW_HOURS} horas depois da última mensagem da cliente. Já passou desse prazo: a cliente precisa mandar mensagem primeiro.` };
            }
            const { MetaProvider } = await import('@/services/whatsapp/MetaProvider');
            // eslint-disable-next-line @typescript-eslint/no-explicit-any
            const provider = new MetaProvider(instance.meta_config as any, instance.meta_access_token_encrypted);
            const result = await provider.sendText(to, body);
            if (!result.success) return { ok: false, error: `O WhatsApp recusou o envio: ${result.error || 'erro desconhecido'}` };
            messageId = result.message_id || '';
        } else {
            if (instance.status !== 'connected') return { ok: false, error: 'O número de WhatsApp desta conversa está desconectado.' };
            await evolutionApi.sendPresence(instance.instance_name, to, 'composing').catch(() => undefined);
            const result = await evolutionApi.sendTextMessage(instance.instance_name, to, body);
            messageId = result?.key?.id || '';
        }
    } catch (err) {
        console.error('[MANUAL_SEND] Falha ao enviar:', err instanceof Error ? err.message : err);
        return { ok: false, error: 'Falha ao enviar pelo WhatsApp. Tente de novo em instantes.' };
    }

    const now = new Date().toISOString();
    const { error: insertError } = await db.from('messages').insert({
        user_id: userId,
        conversation_id: conversation.id,
        instance_id: instance.id,
        contact_id: contactId,
        from_me: true,
        content: body,
        type: 'text',
        ai_generated: false,
        status: 'sent',
        message_id: messageId,
    });
    if (insertError) console.error('[MANUAL_SEND] Mensagem enviada, mas não foi gravada:', insertError.message);
    await db.from('conversations').update({ last_message: body, last_message_at: now }).eq('id', conversation.id);
    // Igual ao Chat ao Vivo: quem respondeu foi uma pessoa, a IA pausa nesta conversa.
    await db.from('contacts').update({ ai_tag: 'HUMANO', followup_stage: 0 }).eq('id', contactId).eq('user_id', userId);
    await db.rpc('increment_messages_sent', { instance_id_param: instance.id });

    return { ok: true, messageId, contactName: String(contact.name || contact.push_name || 'cliente') };
}

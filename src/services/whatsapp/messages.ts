import { getSupabaseAdmin } from '@/lib/supabase-admin';
import { evolutionApi } from '@/lib/evolution';
import { MetaProvider, type MetaConfig } from './MetaProvider';
import { deliverableMediaUrl } from '@/services/storage/chat-media';
import { recordingDelayMs } from './funnel-flow';
import { directMeta, instagramToken } from '@/services/social/direct-account';
import {
    IG_PROVIDER, IG_UNSUPPORTED_FILE, instagramAttachmentType, instagramRecipient,
    sendInstagramAction, sendInstagramAttachment, sendInstagramText, type IgSendResult,
} from '@/services/social/instagram-direct';

export class MessageService {
    /** Envio pelo Direct do Instagram: pega o token da conta e nunca lança erro. */
    private static async viaInstagram(
        instance: { user_id: string; meta_config: unknown },
        remoteJid: string,
        action: (token: string, to: string) => Promise<IgSendResult>,
    ): Promise<IgSendResult> {
        try {
            const token = await instagramToken(getSupabaseAdmin(), instance.user_id, directMeta(instance.meta_config));
            const result = await action(token, instagramRecipient(remoteJid));
            if (!result.success) console.error(`[INSTAGRAM_SEND_FAILED] ${result.error}`);
            return result;
        } catch (err) {
            const msg = err instanceof Error ? err.message : String(err);
            console.error('[INSTAGRAM_SEND_FAILED]', msg);
            return { success: false, error: msg };
        }
    }

    /**
     * Salva uma mensagem no histórico
     */
    static async save(data: {
        user_id: string;
        conversation_id: string;
        instance_id: string;
        contact_id: string;
        message_id?: string;
        from_me: boolean;
        content: string;
        type: 'text' | 'audio' | 'image' | 'video' | 'document';
        ai_generated?: boolean;
        payload?: any;
    }) {
        const supabase = getSupabaseAdmin();
        await supabase.from('messages').insert({
            ...data,
            status: data.from_me ? 'sent' : 'delivered'
        });

        if (data.from_me) {
            await supabase.rpc('increment_messages_sent', { instance_id_param: data.instance_id });
        } else {
            await supabase.rpc('increment_messages_received', { instance_id_param: data.instance_id });
        }

        await supabase.from('conversations').update({ 
            last_message: data.content,
            last_message_at: new Date().toISOString()
        }).eq('id', data.conversation_id);

        // Se a mensagem for do contato, incrementa contador de não lidas
        if (!data.from_me) {
            await supabase.rpc('increment_unread_count', { conv_id: data.conversation_id });
        }
    }

    /**
     * Caso contrário (Meta ou Evolution Padrão), faz fallback pro comportamento antigo (URL)
     */
    static async sendAudio(instanceId: string, remoteJid: string, mediaUrl: string, base64Data?: string): Promise<{ success: boolean, messageId?: string, error?: string }> {
        const supabase = getSupabaseAdmin();
        const { data: instance, error } = await supabase
            .from('whatsapp_instances')
            .select('instance_name, provider_type, meta_config, meta_access_token_encrypted')
            .eq('id', instanceId)
            .single();

        if (error || !instance) {
            console.error(`[MessageService.sendAudio] Instância ${instanceId} não encontrada:`, error);
            return { success: false, error: 'Instância não encontrada' };
        }

        if (instance.provider_type === 'META') {
            try {
                // Para Meta, precisamos de uma URL pública.
                let audioUrl = mediaUrl;
                
                if (!audioUrl.startsWith('http') && audioUrl.length > 500) { 
                    const fileName = `temp-audios/${Date.now()}-${Math.random().toString(36).substring(7)}.ogg`;
                    const buffer = Buffer.from(audioUrl, 'base64');
                    
                    const { error: uploadError } = await supabase.storage
                        .from('funnel-assets')
                        .upload(fileName, buffer, { contentType: 'audio/ogg' });

                    if (uploadError) throw uploadError;

                    const { data: { publicUrl } } = supabase.storage
                        .from('funnel-assets')
                        .getPublicUrl(fileName);
                    
                    audioUrl = publicUrl;
                }

                // Ogg/Opus vai como mensagem de voz ("T2dnUw" é "OggS" em base64).
                const voice = !!base64Data?.startsWith('T2dnUw') || /\.ogg(\?|$)/i.test(audioUrl);
                // Arquivo do chat (pasta fechada): a Meta recebe um link que vale 1 hora.
                audioUrl = await deliverableMediaUrl(supabase, audioUrl);
                const provider = new MetaProvider(instance.meta_config as any, instance.meta_access_token_encrypted || '');
                const result = await provider.sendMedia(remoteJid, { link: audioUrl }, 'audio', undefined, { voice });
                return { success: result.success, messageId: result.message_id, error: result.error };
            } catch (err) {
                console.error('[MessageService.sendAudio] Erro ao processar áudio para Meta:', err);
                return { success: false, error: 'Erro no envio via Meta' };
            }
        } else {
            if (instance.provider_type === 'EVOLUTION' && base64Data) {
                console.log(`[EVOLUTION_SEND] Enviando áudio em base64 direto pela Evolution. Instance: ${instance.instance_name} | To: ${remoteJid}`);
                const result = await evolutionApi.sendWhatsAppAudio(instance.instance_name, remoteJid, base64Data);
                console.log(`[EVOLUTION_RESPONSE] Recebido resposta da Evolution (Áudio). MessageID: ${result?.key?.id}`);
                if (!result?.key?.id) {
                    console.error(`[EVOLUTION_SEND_FAILED] Evolution respondeu sem id de mensagem (áudio) para ${remoteJid}.`);
                    return { success: false, error: 'Evolution não confirmou o envio do áudio' };
                }
                return { success: true, messageId: result.key.id };
            } else {
                console.log(`[PROVIDER_ROUTER] Fallback sendAudio -> sendMedia (URL)`);
                return await this.sendMedia(instanceId, remoteJid, mediaUrl, 'audio');
            }
        }
    }

    /**
     * Áudio do funil como mensagem de voz: "gravado na hora", com "gravando áudio..."
     * antes (Evolution). Se o arquivo não puder ser baixado, vai pelo envio comum por link.
     */
    static async sendVoice(instanceId: string, remoteJid: string, url: string, seconds?: number): Promise<{ success: boolean, messageId?: string, error?: string }> {
        const supabase = getSupabaseAdmin();
        const { data: instance, error } = await supabase
            .from('whatsapp_instances')
            .select('instance_name, provider_type, meta_config, meta_access_token_encrypted')
            .eq('id', instanceId)
            .single();
        if (error || !instance) return { success: false, error: 'Instância não encontrada' };
        if (instance.provider_type === IG_PROVIDER) return this.sendMedia(instanceId, remoteJid, url, 'audio');

        const fileUrl = await deliverableMediaUrl(supabase, url);
        let buffer: Buffer;
        try {
            const file = await fetch(fileUrl, { signal: AbortSignal.timeout(30_000) });
            if (!file.ok) throw new Error(`HTTP ${file.status}`);
            buffer = Buffer.from(await file.arrayBuffer());
        } catch (err) {
            console.warn('[MessageService.sendVoice] Não baixei o áudio, enviando por link:', err instanceof Error ? err.message : err);
            return this.sendMedia(instanceId, remoteJid, url, 'audio');
        }

        const wait = recordingDelayMs(seconds);
        try {
            if (instance.provider_type === 'META') {
                // A Meta não tem "gravando...": a pausa deixa o envio com cara de gente.
                await new Promise(r => setTimeout(r, Math.min(wait, 8000)));
                const provider = new MetaProvider(instance.meta_config as MetaConfig, instance.meta_access_token_encrypted || '');
                const isOgg = buffer.subarray(0, 4).toString('latin1') === 'OggS';
                const mediaId = isOgg ? await provider.uploadMedia(buffer, 'audio/ogg') : null;
                const result = await provider.sendMedia(remoteJid, mediaId ? { id: mediaId } : { link: fileUrl }, 'audio', undefined, { voice: isOgg });
                return { success: result.success, messageId: result.message_id, error: result.error };
            }
            const result = await evolutionApi.sendWhatsAppAudio(instance.instance_name, remoteJid, buffer.toString('base64'), wait);
            return result?.key?.id
                ? { success: true, messageId: result.key.id }
                : { success: false, error: 'Evolution não confirmou o envio do áudio' };
        } catch (err) {
            const msg = err instanceof Error ? err.message : String(err);
            console.error(`[MessageService.sendVoice] Falha ao enviar para ${remoteJid}:`, msg);
            return { success: false, error: msg };
        }
    }

    /**
     * "digitando..." na Evolution antes de um texto do funil. Nunca lança erro.
     */
    static async showTyping(instanceId: string, remoteJid: string, ms: number): Promise<void> {
        try {
            const supabase = getSupabaseAdmin();
            const { data: instance } = await supabase
                .from('whatsapp_instances')
                .select('instance_name, provider_type, user_id, meta_config')
                .eq('id', instanceId)
                .maybeSingle();
            if (!instance) return;
            if (instance.provider_type === 'META') { await new Promise(r => setTimeout(r, ms)); return; }
            if (instance.provider_type === IG_PROVIDER) {
                await this.viaInstagram(instance, remoteJid, async (token, to) => {
                    await sendInstagramAction(token, to, 'typing_on');
                    return { success: true };
                });
                await new Promise(r => setTimeout(r, ms));
                return;
            }
            await evolutionApi.sendPresence(instance.instance_name, remoteJid, 'composing', ms);
        } catch (err) {
            console.warn('[MessageService.showTyping] Falhou:', err instanceof Error ? err.message : err);
        }
    }

    /**
     * Envia mídia via provedor correto
     */
    static async sendMedia(instanceId: string, remoteJid: string, url: string, type: 'image' | 'video' | 'audio' | 'document', caption?: string): Promise<{ success: boolean, messageId?: string, error?: string }> {
        const supabase = getSupabaseAdmin();
        const { data: instance, error } = await supabase
            .from('whatsapp_instances')
            .select('instance_name, provider_type, meta_config, meta_access_token_encrypted, user_id')
            .eq('id', instanceId)
            .single();

        if (error || !instance) {
            console.error(`[MessageService.sendMedia] Instância ${instanceId} não encontrada:`, error);
            return { success: false, error: 'Instância não encontrada' };
        }

        // Arquivo do chat (pasta fechada): o WhatsApp recebe um link que vale 1 hora.
        url = await deliverableMediaUrl(supabase, url);

        if (instance.provider_type === IG_PROVIDER) {
            const attachment = instagramAttachmentType(type, url);
            if (!attachment) return { success: false, error: IG_UNSUPPORTED_FILE };
            return this.viaInstagram(instance, remoteJid, async (token, to) => {
                const result = await sendInstagramAttachment(token, to, attachment, url);
                if (result.success && caption) await sendInstagramText(token, to, caption);
                return result;
            });
        }

        if (instance.provider_type === 'META') {
            // Validações defensivas para evitar falhas silenciosas
            const metaConfig = instance.meta_config as any;
            if (!metaConfig || !metaConfig.phone_number_id) {
                console.error(`[MessageService.sendMedia] ❌ META: meta_config ausente ou sem phone_number_id para instância ${instanceId}`);
                return { success: false, error: 'Configuração da Meta incompleta' };
            }
            if (!instance.meta_access_token_encrypted) {
                console.error(`[MessageService.sendMedia] ❌ META: meta_access_token_encrypted ausente para instância ${instanceId}`);
                return { success: false, error: 'Token da Meta ausente' };
            }

            // ── Validação defensiva de vídeo remoto para a Meta ────────────────────
            if (type === 'video') {
                try {
                    console.log(`[MessageService.sendMedia] [META_VALIDATION_REMOTE] Validando vídeo remoto: ${url}`);
                    const response = await fetch(url, { method: 'HEAD' });
                    
                    let mimeReal = response.headers.get('content-type') || '';
                    let sizeReal = parseInt(response.headers.get('content-length') || '0', 10);

                    // Se HEAD falhar ou retornar dados incompletos, tenta GET parcial
                    if (!response.ok || !mimeReal || !sizeReal) {
                        console.warn(`[MessageService.sendMedia] [META_VALIDATION_REMOTE] HEAD falhou ou retornou incompleto. Tentando GET parcial para cabeçalhos...`);
                        const getResponse = await fetch(url, {
                            headers: { 'Range': 'bytes=0-0' }
                        });
                        mimeReal = getResponse.headers.get('content-type') || mimeReal;
                        sizeReal = parseInt(getResponse.headers.get('content-range')?.split('/')?.[1] || getResponse.headers.get('content-length') || '0', 10);
                    }

                    console.log(`[MessageService.sendMedia] [META_VALIDATION_REMOTE] MIME real: "${mimeReal}" | Tamanho real: ${sizeReal} bytes`);

                    if (!mimeReal || !sizeReal) {
                        console.error(`[MessageService.sendMedia] [META_VALIDATION_REMOTE] Falha ao obter metadados do vídeo remoto.`);
                        return { success: false, error: 'Não foi possível validar o vídeo remotamente com segurança. Para envio pela API Oficial da Meta, envie vídeos em MP4 ou 3GP com até 16 MB.' };
                    }

                    const cleanMime = mimeReal.split(';')[0].trim().toLowerCase();
                    const allowedMetaVideoMimes = ['video/mp4', 'video/3gpp'];
                    const maxMetaVideoSize = 16 * 1024 * 1024; // 16 MB

                    if (!allowedMetaVideoMimes.includes(cleanMime)) {
                        console.error(`[MessageService.sendMedia] [META_VALIDATION_REMOTE] Formato de vídeo incompatível com Meta: "${cleanMime}"`);
                        return { success: false, error: 'Para envio pela API Oficial da Meta, envie vídeos em MP4 ou 3GP com até 16 MB.' };
                    }

                    if (sizeReal > maxMetaVideoSize) {
                        console.error(`[MessageService.sendMedia] [META_VALIDATION_REMOTE] Vídeo remoto excede 16 MB: ${sizeReal} bytes`);
                        return { success: false, error: 'Para envio pela API Oficial da Meta, envie vídeos em MP4 ou 3GP com até 16 MB.' };
                    }
                } catch (fetchErr: any) {
                    console.error(`[MessageService.sendMedia] [META_VALIDATION_REMOTE] Erro de rede ao buscar arquivo remoto:`, fetchErr.message);
                    return { success: false, error: 'Erro ao validar vídeo remoto. Para envio pela API Oficial da Meta, envie vídeos em MP4 ou 3GP com até 16 MB.' };
                }
            }

            console.log(`[MessageService.sendMedia] 📤 META: Enviando ${type} para ${remoteJid} | URL: ${url.slice(0, 80)}...`);
            
            try {
                const provider = new MetaProvider(metaConfig, instance.meta_access_token_encrypted);
                const result = await provider.sendMedia(remoteJid, { link: url }, type, caption);
                if (!result.success) {
                    console.error(`[MessageService.sendMedia] ❌ META: Erro no envio de ${type}:`, result.error);
                } else {
                    console.log(`[MessageService.sendMedia] ✅ META: ${type} enviado com sucesso. ID: ${result.message_id}`);
                }
                return { success: result.success, messageId: result.message_id, error: result.error };
            } catch (decryptErr: any) {
                console.error(`[MessageService.sendMedia] ❌ META: Erro ao descriptografar token:`, decryptErr);
                return { success: false, error: decryptErr.message };
            }
        } else {
            console.log(`[EVOLUTION_SEND] Enviando mídia/áudio via Evolution. Instance: ${instance.instance_name} | To: ${remoteJid}`);
            const result = await evolutionApi.sendMedia(instance.instance_name, remoteJid, url, type, caption);
            console.log(`[EVOLUTION_RESPONSE] Recebido resposta da Evolution para Mídia. MessageID: ${result?.key?.id}`);
            return { success: true, messageId: result?.key?.id };
        }
        return { success: false };
    }

    /**
     * Meta: marca a mensagem da cliente como lida (tique azul) e mostra "digitando…".
     * Na Evolution isso é feito pelo sendPresence. Nunca lança erro.
     */
    static async markMetaReadTyping(instanceId: string, incomingMessageId: string): Promise<void> {
        if (!incomingMessageId || incomingMessageId.startsWith('FALLBACK_')) return;
        try {
            const supabase = getSupabaseAdmin();
            const { data: instance } = await supabase
                .from('whatsapp_instances')
                .select('provider_type, meta_config, meta_access_token_encrypted')
                .eq('id', instanceId)
                .maybeSingle();
            if (!instance || instance.provider_type !== 'META' || !instance.meta_access_token_encrypted) return;
            const provider = new MetaProvider(instance.meta_config as MetaConfig, instance.meta_access_token_encrypted);
            await provider.markAsRead(incomingMessageId, true);
        } catch (err) {
            console.warn('[MessageService.markMetaReadTyping] Falhou:', err instanceof Error ? err.message : err);
        }
    }

    /**
     * Envia mensagem via provedor correto (Evolution ou Meta)
     * C3: Falhas de envio agora são tratadas explicitamente com log e marcação do contato.
     * C2 básico: Erro 131047 (janela 24h fechada) é identificado e registrado separadamente.
     */
    static async send(instanceId: string, remoteJid: string, text: string, contactId?: string): Promise<{ success: boolean, messageId?: string, error?: string }> {
        const supabase = getSupabaseAdmin();
        // Busca info da instância para saber o provedor
        const { data: instance, error } = await supabase
            .from('whatsapp_instances')
            .select('instance_name, provider_type, meta_config, meta_access_token_encrypted, user_id')
            .eq('id', instanceId)
            .single();

        if (error || !instance) {
            console.error(`[MessageService.send] Instância ${instanceId} não encontrada:`, error);
            return { success: false, error: 'Instância não encontrada' };
        }

        if (instance.provider_type === IG_PROVIDER) {
            const result = await this.viaInstagram(instance, remoteJid, (token, to) => sendInstagramText(token, to, text));
            if (!result.success && contactId) {
                await supabase.from('contacts')
                    .update({ ai_tag: 'ATENCAO', notes: `[${new Date().toLocaleString('pt-BR')}] ❌ Instagram: falha de envio — ${result.error}` })
                    .eq('id', contactId);
            }
            return result;
        }

        if (instance.provider_type === 'META') {
            const provider = new MetaProvider(instance.meta_config as any, instance.meta_access_token_encrypted || '');
            const result = await provider.sendText(remoteJid, text);

            if (!result.success) {
                // C2 básico: Detectar erro de janela de 24h da Meta
                const is24hWindowClosed = /131047|re-engagement|24 ?hours?/i.test(result.error || '');

                if (is24hWindowClosed) {
                    console.error(`[MessageService.send] ⛔ [META 131047] Janela de 24h fechada para ${remoteJid}. Mensagem NÃO enviada. Template necessário.`);
                } else {
                    console.error(`[MessageService.send] ❌ [META] Falha ao enviar para ${remoteJid}:`, result.error);
                }

                // C3: Marcar contato como "atenção necessária" se tivermos o contactId
                if (contactId) {
                    await supabase
                        .from('contacts')
                        .update({
                            ai_tag: 'ATENCAO',
                            notes: is24hWindowClosed
                                ? `[${new Date().toLocaleString('pt-BR')}] ⛔ Meta: Janela 24h fechada. Requer template para retomada.`
                                : `[${new Date().toLocaleString('pt-BR')}] ❌ Meta: Falha de envio — ${result.error}`
                        })
                        .eq('id', contactId);
                    console.warn(`[MessageService.send] 🏷️ Contato ${contactId} marcado como ATENCAO.`);
                }
            }
            return { success: result.success, messageId: result.message_id, error: result.error };
        } else {
            // Evolution API usa o nome da instância
            console.log(`[EVOLUTION_SEND] Enviando via Evolution pela IA/API. Instance: ${instance.instance_name} | To: ${remoteJid}`);
            let result: { key?: { id?: string } } | null;
            try {
                result = await evolutionApi.sendTextMessage(instance.instance_name, remoteJid, text);
            } catch (err: unknown) {
                // B13: erro da Evolution (número desconectado, fora do ar) vira falha visível, não derruba o atendimento.
                const msg = err instanceof Error ? err.message : String(err);
                console.error(`[EVOLUTION_SEND_FAILED] Erro da Evolution ao enviar para ${remoteJid}: ${msg}`);
                return { success: false, error: msg };
            }
            console.log(`[EVOLUTION_RESPONSE] Recebido resposta da Evolution. MessageID: ${result?.key?.id}`);
            // B13: sem id de mensagem a Evolution não confirmou o envio — registrar como falha.
            if (!result?.key?.id) {
                console.error(`[EVOLUTION_SEND_FAILED] Evolution respondeu sem id de mensagem para ${remoteJid}.`);
                return { success: false, error: 'Evolution não confirmou o envio' };
            }
            return { success: true, messageId: result.key.id };
        }
    }
}


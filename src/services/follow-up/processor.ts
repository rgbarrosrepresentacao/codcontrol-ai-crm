import { getSupabaseAdmin } from '@/lib/supabase-admin';
import { historyForAI } from '@/services/whatsapp/sales-flow';
import { ownerFollowUpSkip } from '@/services/follow-up/owner';
import { tagAllowedForFollowUp } from './schedule';
import { followupProductInfo, ownWayNote } from './product-info';
import type { Product } from '@/services/whatsapp/product-sheet';
import { FollowUpAIService } from './ai';
import { followUpChannelSkip } from './channel';
import { deliveryFollowUpBlock } from '@/services/delivery/guards';
import { hasUpcomingBooking } from '@/services/agenda/agenda-db';
import { keyForFeature } from '@/services/ai-credits/wallet';

const MAX_ATTEMPTS_TO_PROCESS = 10;

interface ProcessStats {
    success: boolean;
    attempts_locked: number;
    generated: number;
    skipped: number;
    failed: number;
    duration_ms: number;
}

export class FollowUpProcessor {
    /**
     * Processa as tentativas agendadas como 'pending', gerando as mensagens com IA
     */
    static async processPendingAttempts(): Promise<ProcessStats> {
        const startTime = Date.now();
        console.log('[FOLLOWUP_PROCESS_START] Iniciando processamento de tentativas pendentes...');

        const supabase = getSupabaseAdmin();
        const workerId = `worker-process-${Math.random().toString(36).substring(2, 15)}`;

        let attemptsLocked = 0;
        let generatedCount = 0;
        let skippedCount = 0;
        let failedCount = 0;

        try {
            // 1. Chamar RPC para travar as tentativas de forma atômica (SKIP LOCKED)
            const { data: lockedAttempts, error: lockErr } = await supabase
                .rpc('lock_followup_attempts', {
                    worker_id: workerId,
                    max_attempts_to_lock: MAX_ATTEMPTS_TO_PROCESS
                });

            if (lockErr) {
                throw new Error(`Erro ao travar tentativas via RPC: ${lockErr.message}`);
            }

            if (!lockedAttempts || lockedAttempts.length === 0) {
                console.log('[FOLLOWUP_PROCESS_DONE] Nenhuma tentativa pendente para processar.');
                return {
                    success: true,
                    attempts_locked: 0,
                    generated: 0,
                    skipped: 0,
                    failed: 0,
                    duration_ms: Date.now() - startTime
                };
            }

            attemptsLocked = lockedAttempts.length;
            console.log(`[FOLLOWUP_PROCESS_LOCKED] ${attemptsLocked} tentativas travadas para processamento.`);

            for (const attempt of lockedAttempts) {
                const correlationId = attempt.id;
                let skipReason = '';

                try {
                    // 2. Carregar configurações de follow-up do usuário
                    const { data: settings, error: settingsErr } = await supabase
                        .from('followup_settings')
                        .select('*')
                        .eq('user_id', attempt.user_id)
                        .single();

                    if (settingsErr || !settings) {
                        skipReason = 'Configurações de follow-up não encontradas.';
                    } else if (!settings.enabled) {
                        skipReason = 'Módulo de follow-up desativado pelo usuário.';
                    }

                    // 3. Carregar perfil do usuário para obter a chave da OpenAI
                    const { data: profile, error: profileErr } = await supabase
                        .from('profiles')
                        .select('openai_api_key, business_type')
                        .eq('id', attempt.user_id)
                        .single();

                    if (profileErr || !profile) {
                        skipReason = 'Perfil do usuário não encontrado.';
                    } else {
                        // Créditos de IA: chave própria ou do projeto do cliente; sem saldo, não manda follow-up.
                        const ai = await keyForFeature(supabase, { id: attempt.user_id, openai_api_key: profile.openai_api_key });
                        profile.openai_api_key = ai.key;
                        if (!ai.key) skipReason = ai.error || 'Chave da OpenAI (openai_api_key) não configurada no perfil.';
                    }

                    // 4. Carregar contato e validar status / Human Takeover
                    const { data: contact, error: contactErr } = await supabase
                        .from('contacts')
                        .select('*')
                        .eq('id', attempt.contact_id)
                        .single();

                    if (contactErr || !contact) {
                        skipReason = 'Contato associado não encontrado.';
                    }

                    // 5. Carregar conversa e validar status
                    const { data: conversation, error: convErr } = await supabase
                        .from('conversations')
                        .select('*')
                        .eq('id', attempt.conversation_id)
                        .single();

                    if (convErr || !conversation) {
                        skipReason = 'Conversa associada não encontrada.';
                    } else if (conversation.status !== 'open') {
                        skipReason = `Conversa está fechada (status: ${conversation.status}).`;
                    }

                    // 6. Carregar a instância e validar se é EVOLUTION
                    const { data: instance, error: instErr } = await supabase
                        .from('whatsapp_instances')
                        .select('*')
                        .eq('id', conversation?.instance_id)
                        .single();

                    if (instErr || !instance) {
                        skipReason = 'Instância do WhatsApp não encontrada.';
                    } else {
                        // Só o número oficial (Meta), dentro da janela de 24 h.
                        const channelSkip = await followUpChannelSkip(supabase, instance, attempt.conversation_id);
                        if (channelSkip) skipReason = channelSkip;
                    }

                    // 7. Obter a última mensagem para validações finais
                    const { data: lastMessages, error: msgErr } = await supabase
                        .from('messages')
                        .select('id, from_me, created_at, content')
                        .eq('conversation_id', attempt.conversation_id)
                        .order('created_at', { ascending: false })
                        .limit(1);

                    if (msgErr || !lastMessages || lastMessages.length === 0) {
                        skipReason = 'Nenhuma mensagem encontrada na conversa.';
                    } else {
                        const lastMsg = lastMessages[0];
                        
                        // A cliente respondeu: a conversa voltou a andar, o lembrete não é mais necessário.
                        if (!lastMsg.from_me) {
                            skipReason = 'A cliente respondeu: o lembrete não é mais necessário.';
                        }
                    }

                    // 7b. Avisos de entrega: o número de suporte não faz follow-up de vendas, e quem recebeu
                    //     um aviso de entrega (e não respondeu depois) não recebe lembrete de venda.
                    if (!skipReason && conversation) {
                        const { data: lastIn } = await supabase.from('messages').select('created_at')
                            .eq('conversation_id', attempt.conversation_id).eq('from_me', false)
                            .order('created_at', { ascending: false }).limit(1).maybeSingle();
                        const deliveryBlock = await deliveryFollowUpBlock(supabase, {
                            contactId: attempt.contact_id,
                            lastInboundAt: lastIn?.created_at || null,
                        });
                        if (deliveryBlock) skipReason = deliveryBlock;
                    }

                    // O dono escreveu na conversa nas últimas 24 h: ele está cuidando, o lembrete não sai.
                    if (!skipReason) {
                        const ownerSkip = await ownerFollowUpSkip(supabase, attempt.conversation_id);
                        if (ownerSkip) skipReason = ownerSkip;
                    }

                    // Quem já tem horário marcado na Agenda não recebe lembrete de venda.
                    if (!skipReason && await hasUpcomingBooking(supabase, attempt.user_id, attempt.contact_id, contact?.phone ?? null)) {
                        skipReason = 'A cliente já tem horário marcado na Agenda.';
                    }

                    // 8. Validar regras de negócio adicionais com base nos dados carregados
                    if (!skipReason && contact && settings) {
                        const aiTag = contact.ai_tag || '';
                        
                        // P0.7: cliente pediu para parar (opt-out) — nunca enviar follow-up.
                        if (aiTag === 'OPT_OUT') {
                            skipReason = 'Cliente pediu para não receber mensagens (tag OPT_OUT).';
                        }
                        // Fora da área de entrega: não adianta insistir.
                        if (aiTag === 'SEM_COBERTURA') {
                            skipReason = 'Endereço fora da área de entrega (tag SEM_COBERTURA).';
                        }

                        // Human Takeover
                        if (settings.stop_on_human_takeover && aiTag === 'HUMANO') {
                            skipReason = 'Atendimento assumido por humano (tag HUMANO).';
                        }

                        // Parar se houve venda (stop_on_sale)
                        const isClosedOrBuyer = ['COMPRADOR', 'FECHADO'].includes(aiTag);
                        if (settings.stop_on_sale && isClosedOrBuyer) {
                            skipReason = `Conversa concluída com venda/fechamento (tag ${aiTag}).`;
                        }

                        // Tags/status permitidos
                        if (!tagAllowedForFollowUp(settings.allowed_statuses, aiTag)) {
                            skipReason = `Tag atual "${aiTag}" não está na lista de tags permitidas.`;
                        }

                        // Limite de tentativas
                        if (attempt.attempt_number > settings.max_attempts) {
                            skipReason = `Número da tentativa (${attempt.attempt_number}) excede o máximo configurado (${settings.max_attempts}).`;
                        }
                    }

                    // ── SE HOUVER MOTIVO PARA SKIP ──
                    if (skipReason) {
                        console.log(`[FOLLOWUP_PROCESS_SKIPPED] [${correlationId}] Tentativa pulada. Motivo: ${skipReason}`);
                        
                        await supabase
                            .from('followup_attempts')
                            .update({
                                status: 'skipped',
                                reason: skipReason,
                                processed_at: new Date().toISOString(),
                                locked_at: null,
                                locked_by: null
                            })
                            .eq('id', attempt.id);

                        await supabase.from('followup_events').insert({
                            user_id: attempt.user_id,
                            contact_id: attempt.contact_id,
                            conversation_id: attempt.conversation_id,
                            attempt_id: attempt.id,
                            event_type: 'skipped',
                            metadata: {
                                attempt_number: attempt.attempt_number,
                                reason: skipReason
                            }
                        });

                        skippedCount++;
                        continue;
                    }

                    // 9. Buscar as últimas 20 mensagens da conversa para dar contexto à IA
                    const { data: historyMsgs, error: histErr } = await supabase
                        .from('messages')
                        .select('from_me, ai_generated, content, created_at')
                        .eq('conversation_id', attempt.conversation_id)
                        .order('created_at', { ascending: false }) // As 30 mais recentes...
                        .limit(30);

                    if (histErr) {
                        throw new Error(`Erro ao buscar histórico de mensagens: ${histErr.message}`);
                    }

                    // ...em ordem de conversa; as mensagens do dono vão marcadas para o lembrete seguir o que ele combinou.
                    const formattedHistory = historyForAI((historyMsgs || []).reverse());

                    // 10. Carregar configuração de IA do usuário (para obter bot_name, system_prompt, tone)
                    const { data: aiConfig } = await supabase
                        .from('ai_configurations')
                        .select('*')
                        .eq('user_id', attempt.user_id)
                        .or(`instance_id.eq.${instance.id},instance_id.is.null`)
                        .order('instance_id', { ascending: false, nullsFirst: false })
                        .order('created_at', { ascending: false })
                        .limit(1)
                        .maybeSingle();

                    // 10.2 Produto da conversa: preço, kits, prazo e condição especial (para o lembrete trazer novidade).
                    let productInfo = '';
                    if (contact?.active_campaign_id) {
                        const { data: prod } = await supabase.from('products').select('*')
                            .eq('user_id', attempt.user_id).eq('campaign_id', contact.active_campaign_id).maybeSingle();
                        productInfo = followupProductInfo(prod as Product | null);
                    }
                    // Sem ficha, quem vende "Do meu jeito" não pode receber lembrete de "paga na entrega".
                    if (!productInfo && profile?.business_type === 'livre') productInfo = ownWayNote();

                    const botName = aiConfig?.bot_name || 'Assistente';
                    const systemPrompt = aiConfig?.system_prompt || '';
                    const tone = aiConfig?.tone || 'professional';

                    // 10.5 Buscar perfil de aprendizado do usuário se existir (IA Adaptativa)
                    const { data: learningProfile } = await supabase
                        .from('followup_learning_profiles')
                        .select('*')
                        .eq('user_id', attempt.user_id)
                        .maybeSingle();

                    // 11. Chamar a IA para gerar a mensagem de follow-up
                    console.log(`[FOLLOWUP_AI_START] [${correlationId}] Gerando mensagem de follow-up via OpenAI...`);
                    
                    const genParams = {
                        openaiKey: profile!.openai_api_key!,
                        contactName: contact!.name || 'Cliente',
                        contactTag: contact!.ai_tag || 'Sem Tag',
                        contactNotes: contact!.notes || undefined,
                        history: formattedHistory,
                        botName,
                        systemPrompt,
                        tone,
                        strategy: settings!.strategy,
                        objective: settings!.objective,
                        attemptNumber: attempt.attempt_number,
                        maxAttempts: settings!.max_attempts,
                        customPrompt: settings!.custom_prompt || undefined,
                        productInfo: productInfo || undefined,
                        learningProfile
                    };
                    let aiResult = await FollowUpAIService.generateFollowUpMessage(genParams);
                    // A IA às vezes volta sem texto: tenta mais uma vez antes de dar o lembrete como falho.
                    if (!aiResult) {
                        console.warn(`[FOLLOWUP_AI_RETRY] [${correlationId}] A IA voltou sem texto. Tentando de novo...`);
                        aiResult = await FollowUpAIService.generateFollowUpMessage(genParams);
                    }

                    if (!aiResult) {
                        throw new Error('A OpenAI retornou uma resposta nula ou inválida.');
                    }

                    console.log(`[FOLLOWUP_AI_DONE] [${correlationId}] Mensagem gerada com sucesso. Motivo do silêncio: ${aiResult.silence_reason}`);

                    // 12. Salvar o resultado com status 'ready'
                    await supabase
                        .from('followup_attempts')
                        .update({
                            status: 'ready',
                            generated_message: aiResult.message,
                            silence_reason: aiResult.silence_reason,
                            strategy: settings!.strategy,
                            objective: settings!.objective,
                            processed_at: new Date().toISOString(),
                            locked_at: null,
                            locked_by: null
                        })
                        .eq('id', attempt.id);

                    // Registrar eventos
                    await supabase.from('followup_events').insert([
                        {
                            user_id: attempt.user_id,
                            contact_id: attempt.contact_id,
                            conversation_id: attempt.conversation_id,
                            attempt_id: attempt.id,
                            event_type: 'ai_generated',
                            metadata: {
                                attempt_number: attempt.attempt_number,
                                silence_reason: aiResult.silence_reason,
                                message_length: aiResult.message.length
                            }
                        },
                        {
                            user_id: attempt.user_id,
                            contact_id: attempt.contact_id,
                            conversation_id: attempt.conversation_id,
                            attempt_id: attempt.id,
                            event_type: 'ready',
                            metadata: {
                                attempt_number: attempt.attempt_number
                            }
                        }
                    ]);

                    generatedCount++;

                } catch (err: any) {
                    console.error(`[FOLLOWUP_AI_FAILED] [${correlationId}] Falha no processamento da IA:`, err.message || err);
                    
                    // Marcar tentativa como falha
                    await supabase
                        .from('followup_attempts')
                        .update({
                            status: 'failed',
                            error_message: err.message || 'Erro desconhecido durante processamento com IA',
                            processed_at: new Date().toISOString(),
                            locked_at: null,
                            locked_by: null
                        })
                        .eq('id', attempt.id);

                    await supabase.from('followup_events').insert({
                        user_id: attempt.user_id,
                        contact_id: attempt.contact_id,
                        conversation_id: attempt.conversation_id,
                        attempt_id: attempt.id,
                        event_type: 'failed',
                        metadata: {
                            attempt_number: attempt.attempt_number,
                            error: err.message || 'Erro na geração de IA'
                        }
                    });

                    failedCount++;
                }
            }

        } catch (err: any) {
            console.error('[FOLLOWUP_PROCESS_ERROR] Erro fatal no processador de follow-up:', err.message || err);
        }

        const duration = Date.now() - startTime;
        console.log(`[FOLLOWUP_PROCESS_DONE] Processamento concluído. Travados: ${attemptsLocked}, Gerados: ${generatedCount}, Pulados: ${skippedCount}, Falhas: ${failedCount}. Duração: ${duration}ms`);

        return {
            success: true,
            attempts_locked: attemptsLocked,
            generated: generatedCount,
            skipped: skippedCount,
            failed: failedCount,
            duration_ms: duration
        };
    }
}

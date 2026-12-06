import { getSupabaseAdmin } from '@/lib/supabase-admin';
import crypto from 'crypto';
import { ProcessorService } from '@/services/whatsapp/processor';
import { GuardService } from '@/services/whatsapp/guard';
import { ContactService } from '@/services/whatsapp/logistics';
import { CampaignService } from '@/services/whatsapp/campaigns';
import { chooseCampaign, type CampaignDecision } from '@/services/whatsapp/campaign-context';
import { AIService } from '@/services/whatsapp/ai';
import { MessageService } from '@/services/whatsapp/messages';
import { KnowledgeService } from '@/services/whatsapp/knowledge';
import { NotificationService } from '@/services/whatsapp/notifications';
import { evolutionApi } from '@/lib/evolution';
import { generateSpeech } from '@/lib/openai-tts';
import { buildDedupKeys, getRawText, PROTECTED_TAGS, buildDateTimeContext, isOptOut, isHumanRequest, extractAdContext, findRawAdPayload, formatOriginSource, toWhatsAppFormat, splitIntoBubbles, NO_COVERAGE_TAG } from '@/services/whatsapp/rules';
import { HANDOFF_MESSAGES } from '@/lib/constants';
import { ProductService } from '@/services/whatsapp/products';
import { parseOptionList } from '@/services/whatsapp/product-sheet';
import { parseCoverageList, isCovered, extractCep, buildCepContext, hasCoverageRestriction } from '@/services/logistics/coverage';
import { lookupCep } from '@/services/logistics/cep';
import { normalizeOrderData, missingOrderFields, hasRecentOrderSummary, claimsOrderConfirmed, addressMismatchWarning, detectPromo, formatSaleNotification, formatOrderMismatchAlert, ORDER_SUMMARY_MARKER } from '@/services/orders/order-data';
import { OrderService, ORDERS_PAGE_URL, chatPageUrl } from '@/services/orders/orders';

// ── Utilitário: limpa texto antes de converter em áudio ────────────────────
function cleanTextForAudio(text: string): string {
    const urlRegex = /(https?:\/\/[^\s]+|www\.[^\s]+|[a-zA-Z0-9-]+\.(com|net|org|io|app|bond|shop|top|site|online|me)[^\s]*)/gi;
    let clean = text.replace(urlRegex, '');

    // Normalização de Moeda para fala natural (ex: R$ 119,90 -> 119 reais e 90 centavos)
    clean = clean.replace(/R\$\s?(\d+),(\d{2})/g, (match, reais, centavos) => {
        const c = parseInt(centavos) > 0 ? ` e ${centavos} centavos` : '';
        return `${reais} reais${c}`;
    });

    clean = clean.replace(/[\u{1F300}-\u{1F9FF}]/gu, '');
    clean = clean.replace(/[*_~`#]/g, '');
    clean = clean.replace(/\s{2,}/g, ' ').trim();
    return clean || text;
}

export async function processWebhook(body: any, correlationId?: string, options: { isRetry?: boolean } = {}) {
    const supabase = getSupabaseAdmin();
    const eventType = (body.event || body.eventType || '').toLowerCase();
    const instanceName = body.instance;
    const correlationIdFinal = correlationId || body.correlation_id || crypto.randomUUID();

    // --- TRATAMENTO DE ACKS (CONFIRMAÇÕES DE LEITURA/ENTREGA/ERRO) ---
    if (eventType === 'messages.update' || eventType === 'messages_update') {
        const updates = Array.isArray(body.data) ? body.data : [body.data];
        for (const item of updates) {
            if (!item || !item.key || !item.update) continue;
            const messageId = item.key.id;
            const statusNumber = item.update.status;
            
            let newStatus = '';
            if (statusNumber === 2) newStatus = 'sent';
            else if (statusNumber === 3) newStatus = 'delivered';
            else if (statusNumber === 4) newStatus = 'read';
            else if (item.update.status === 'ERROR' || item.update.status === 5) newStatus = 'failed';

            const errorCode = item.update.error?.code || item.update.errorCode || null;
            const errorMessage = item.update.error?.message || item.update.error || item.update.message || null;

            if (errorCode || errorMessage || newStatus === 'failed') {
                newStatus = 'failed';
                console.error(`[EVOLUTION_FATAL] [${correlationIdFinal}] Falha de entrega na Evolution API! MsgID: ${messageId} | Instância: ${instanceName} | Erro: ${errorMessage} (Código: ${errorCode})`);
            } else if (newStatus) {
                console.log(`[EVOLUTION_ACK] [${correlationIdFinal}] MsgID: ${messageId} atualizada para status: ${newStatus}`);
            }

            if (newStatus) {
                await supabase.from('messages')
                    .update({ 
                        status: newStatus, 
                        error_code: errorCode ? String(errorCode) : null,
                        error_message: errorMessage ? String(errorMessage) : null,
                        last_status_at: new Date().toISOString()
                    })
                    .eq('message_id', messageId);
            }
        }
        return { success: true };
    }
    // -----------------------------------------------------------------

    const messageData = body.data?.message;
    const key = body.data?.key;
    if (!key || key.fromMe || !messageData) return;

    const messageId = key.id;
    const remoteJid = key.remoteJid;
    if (!remoteJid || remoteJid.endsWith('@g.us')) return;

    const rawText = getRawText(body);
    const isRetry = options.isRetry === true;

    // ── TRAVA DE DESDUPLICAÇÃO POR ID E POR CONTEÚDO (HASH) ──
    // O hash de conteúdo só existe para mensagens com texto (B4): mídias sem texto
    // não colidem mais entre si dentro do mesmo minuto.
    const dedupKeys = buildDedupKeys(remoteJid, messageId, rawText);

    const { error: dedupError } = await supabase
        .from('webhook_deduplication')
        .insert(dedupKeys.map(k => ({ message_id: k, instance_name: instanceName })));

    if (dedupError && (dedupError.code === '23505' || dedupError.message?.includes('duplicate key'))) {
        if (!isRetry) {
            console.log(`[WEBHOOK_DEDUP] [${correlationIdFinal}] Mensagem ou Hash ${dedupKeys.join(' / ')} já processados. Abortando.`);
            return;
        }
        // B3: numa retentativa do MESMO job, a trava já foi gravada pela tentativa
        // anterior, que falhou. Seguimos para que o cliente seja respondido.
        console.log(`[WEBHOOK_RETRY] [${correlationIdFinal}] Retentativa do job para ${messageId}: ignorando trava de deduplicação da tentativa anterior.`);
    }

    console.log(`[WEBHOOK_RECEIVED] [${correlationIdFinal}] Recebido de ${remoteJid}. Processando...`);

    await handleWebhookLogic(body, correlationIdFinal, isRetry);

    return { success: true };
}

async function handleWebhookLogic(body: any, correlationId: string, isRetry: boolean = false) {
    const supabase = getSupabaseAdmin();
    const correlationIdFinal = correlationId;
    const messageData = body.data?.message;
    const key = body.data?.key!;
    const messageId = key.id;
    const instanceName = body.instance;
    const remoteJid = key.remoteJid!;
    const isAudioMessage = !!(messageData.audioMessage || messageData.pttMessage);
    const rawText = body.data?.message?.conversation || body.data?.message?.extendedTextMessage?.text || '';

    let instance: any = null;
    let profile: any = null;

    try {
        const { data: instData, error: instanceErr } = await supabase
            .from('whatsapp_instances')
            .select('id, user_id, provider_type')
            .eq('instance_name', instanceName)
            .single();

        if (instanceErr) {
            throw new Error(`Database error fetching instance: ${instanceErr.message}`);
        }
        if (!instData) {
            console.log(`[CLIENT_WITHOUT_REPLY] [${correlationIdFinal}] Instance not found for name: ${instanceName}`);
            return;
        }
        instance = instData;

        const isMetaProvider = instance.provider_type === 'META';

        const OPT_OUT_REGEX = /^(sair|parar|stop|cancelar|nao quero|não quero|descadastrar|remover|bloquear|chega|para|pare)\s*[!.]*$/i;
        if (OPT_OUT_REGEX.test(rawText.trim())) {
            const phone = remoteJid.replace(/\D/g, '');
            const normalizedPhone = phone.startsWith('55') ? phone : '55' + phone;

            await supabase
                .from('blast_contacts')
                .update({ opted_out: true, opted_out_at: new Date().toISOString() })
                .eq('phone', normalizedPhone)
                .eq('opted_out', false);

            console.log(`[BLAST OPT-OUT] ⛔ ${phone} pediu para sair.`);
        }

        const { data: profData, error: profileErr } = await supabase
            .from('profiles')
            .select('*')
            .eq('id', instance.user_id)
            .single();

        if (profileErr) {
            throw new Error(`Database error fetching profile: ${profileErr.message}`);
        }
        if (!profData) {
            console.log(`[CLIENT_WITHOUT_REPLY] [${correlationIdFinal}] Profile not found for userId: ${instance.user_id}`);
            return;
        }
        profile = profData;

        const access = GuardService.checkAccess(profile);
        if (!access.hasAccess) {
            console.log(`[CLIENT_WITHOUT_REPLY] [${correlationIdFinal}] Access denied for user ${profile.id}: ${access.reason}`);
            return;
        }

        const result = await ProcessorService.extractMessageContent(body, instanceName, profile.openai_api_key);
        if (!result || (!result.text && !result.audioUrl)) {
            console.log(`[CLIENT_WITHOUT_REPLY] [${correlationIdFinal}] No text or audio content extracted from message.`);
            return;
        }
        const textMessage = result.text || '';

        const phone = remoteJid.replace(/\D/g, '');
        const contact = await ContactService.upsert(profile.id, instance.id, remoteJid, phone, body.data?.pushName);
        if (!contact) {
            throw new Error(`Failed to upsert contact for JID: ${remoteJid}`);
        }

        // ── B9 / P1.1: origem do lead (anúncio Click-to-WhatsApp) ──
        // Grava só na primeira mensagem vinda de anúncio; nunca sobrescreve.
        let originSource: string | null = (contact as any).origin_source || null;
        const rawAd = findRawAdPayload(body);
        if (rawAd) {
            console.log(`[AD_ORIGIN_RAW] [${correlationIdFinal}] ${JSON.stringify({ contact_id: contact.id, path: rawAd.path, payload: rawAd.payload })}`);
        }
        const adContext = extractAdContext(body);
        if (adContext && !originSource) {
            originSource = formatOriginSource(adContext);
            const { error: originErr } = await supabase.from('contacts').update({
                origin_source: originSource,
                origin_ad: adContext,
                origin_captured_at: new Date().toISOString()
            }).eq('id', contact.id).is('origin_source', null);
            if (originErr) {
                console.warn(`[AD_ORIGIN] [${correlationIdFinal}] Origem não gravada (migração 20261205_contacts_ad_origin pendente?): ${originErr.message}`);
            } else {
                console.log(`[AD_ORIGIN] [${correlationIdFinal}] Contato ${contact.id} veio de ${originSource}.`);
            }
        }

        if ((contact as any).last_message_id === key.id && !isRetry) {
            console.log(`[WEBHOOK] ♻️ Mensagem ${key.id} já processada anteriormente para este contato. Ignorando.`);
            return;
        }
        const { error: updateContactErr } = await supabase.from('contacts').update({ last_message_id: key.id }).eq('id', contact.id);
        if (updateContactErr) {
            throw new Error(`Database error updating contact last_message_id: ${updateContactErr.message}`);
        }

        let wantsAudio = contact.wants_audio ?? false;
        if (isAudioMessage && !wantsAudio) {
            wantsAudio = true;
            await supabase.from('contacts').update({ wants_audio: true }).eq('id', contact.id);
        }

        let conversationId: string | null = null;
        console.log(`[CONVERSATION_UPSERT] [${correlationIdFinal}] Tentando upsert de conversa para o contato ${contact.id}`);
        const { data: conv, error: convErr } = await supabase
            .from('conversations')
            .upsert({
                user_id: profile.id,
                instance_id: instance.id,
                contact_id: contact.id,
                status: 'open',
                updated_at: new Date().toISOString()
            }, { onConflict: 'user_id,contact_id' })
            .select('id')
            .maybeSingle();

        if (convErr) {
            console.error(`[CONVERSATION_UPSERT_FAILED] [${correlationIdFinal}] Erro no upsert de conversa para o contato ${contact.id}:`, convErr.message || convErr);
            // Fallback: Tenta buscar a conversa existente
            const { data: retryConv, error: retryErr } = await supabase
                .from('conversations')
                .select('id')
                .eq('user_id', profile.id)
                .eq('contact_id', contact.id)
                .maybeSingle();
            
            if (retryErr) {
                throw new Error(`Database error during conversation recovery: ${retryErr.message}`);
            }
            if (retryConv) {
                console.log(`[CONVERSATION_EXISTS_RECOVERED] [${correlationIdFinal}] Conversa existente recuperada via fallback após erro de upsert: ${retryConv.id}`);
                conversationId = retryConv.id;
            } else {
                throw new Error(`Failed to upsert or retrieve conversation: ${convErr.message}`);
            }
        } else {
            conversationId = conv?.id || null;
        }

        if (!conversationId) {
            throw new Error(`Failed to obtain conversation ID for contact ${contact.id}`);
        }

        // Numa retentativa, a mensagem do cliente pode já ter sido gravada pela tentativa anterior.
        let alreadySaved = false;
        if (isRetry) {
            const { data: existingMsg } = await supabase
                .from('messages')
                .select('id')
                .eq('message_id', key.id)
                .eq('conversation_id', conversationId)
                .limit(1)
                .maybeSingle();
            alreadySaved = !!existingMsg;
        }

        if (!alreadySaved) await MessageService.save({
            user_id: profile.id,
            conversation_id: conversationId,
            instance_id: instance.id,
            contact_id: contact.id,
            message_id: key.id,
            from_me: false,
            content: textMessage,
            type: isAudioMessage ? 'audio' : 'text',
            payload: result.audioUrl ? { audioUrl: result.audioUrl } : undefined
        });

        // ── VERIFICAÇÃO DA CONFIGURAÇÃO DA IA (Mapeada após a persistência da mensagem recebida) ──
        const { data: aiConfig, error: aiConfigErr } = await supabase
            .from('ai_configurations')
            .select('*')
            .eq('user_id', profile.id)
            .or(`instance_id.eq.${instance.id},instance_id.is.null`)
            .order('instance_id', { ascending: false, nullsFirst: false })
            .order('created_at', { ascending: false })
            .limit(1)
            .maybeSingle();

        if (aiConfigErr) {
            throw new Error(`Database error fetching AI configuration: ${aiConfigErr.message}`);
        }
        // ── P0.7: OPT-OUT E PEDIDO DE ATENDENTE (antes de qualquer resposta automática) ──
        // Pedido de atendente: só se a IA ainda estiver ativa para o contato.
        // Opt-out: vale SEMPRE (inclusive em atendimento humano), para travar o follow-up.
        // Comprador (PEDIDO_FECHADO) mantém a tag de venda; o dono só recebe o alerta.
        const optOutRequested = isOptOut(textMessage);
        const humanRequested = !optOutRequested && isHumanRequest(textMessage);
        const aiAlreadyPaused = GuardService.shouldPauseAI(contact.ai_tag);
        const handleOptOut = optOutRequested && contact.ai_tag !== 'OPT_OUT';
        const handleHuman = humanRequested && !aiAlreadyPaused;
        if (handleOptOut || handleHuman) {
            const newTag = handleOptOut ? 'OPT_OUT' : 'HUMANO';
            if (contact.ai_tag !== 'PEDIDO_FECHADO') {
                await supabase.from('contacts').update({
                    ai_tag: newTag,
                    is_funnel_active: false,
                    funnel_status: 'TRANSBORDADO'
                }).eq('id', contact.id);
            }
            console.log(`[HANDOFF] [${correlationIdFinal}] Contato ${contact.id} ${contact.ai_tag || 'sem tag'} -> ${contact.ai_tag === 'PEDIDO_FECHADO' ? 'mantido PEDIDO_FECHADO' : newTag} (mensagem: "${textMessage.slice(0, 60)}").`);

            // Resposta automática só quando a IA ainda estava atendendo (não fala por cima do humano).
            if (aiConfig && aiConfig.is_active && !aiAlreadyPaused) {
                const replyText = optOutRequested ? HANDOFF_MESSAGES.OPT_OUT : HANDOFF_MESSAGES.HUMAN_REQUEST;
                const sendResult = await MessageService.send(instance.id, remoteJid, replyText);
                await supabase.from('messages').insert({
                    user_id: profile.id,
                    conversation_id: conversationId,
                    instance_id: instance.id,
                    contact_id: contact.id,
                    from_me: true,
                    content: replyText,
                    type: 'text',
                    status: sendResult?.success ? 'sent' : 'failed',
                    ai_generated: true,
                    message_id: sendResult?.messageId
                });
            }

            await NotificationService.sendOwnerAlert(
                instanceName,
                profile.notification_whatsapp,
                optOutRequested ? 'Cliente pediu para parar de receber mensagens' : 'Cliente pediu para falar com uma pessoa',
                phone,
                contact.name || body.data?.pushName || null,
                textMessage
            );
            return;
        }

        if (!aiConfig || !aiConfig.is_active) {
            console.log(`[CLIENT_WITHOUT_REPLY] [${correlationIdFinal}] IA desativada ou não configurada para este usuário. Mensagem recebida persistida no histórico.`);
            return;
        }

        const FunnelService = (await import('@/services/whatsapp/funnels')).FunnelService;

        let campaignId = contact.active_campaign_id;
        let campaignPrompt = '';
        let catalogueContext = '';
        let intentResult = null;

        catalogueContext = await CampaignService.getCatalogueSummary(profile.id, instance.id);
        const isMultiProductMode = catalogueContext.length > 0;

        let campaignDecision: CampaignDecision | null = null;
        if (isMultiProductMode) {
            intentResult = await CampaignService.detectWithAI(profile.id, instance.id, textMessage, profile.openai_api_key, originSource || '');

            // Produto da mensagem: o detectado, o já guardado no contato ou o único da loja.
            // Guardar no contato evita perder a ficha quando a cliente não cita o produto.
            const detection = {
                current: contact.active_campaign_id || null,
                detectedId: intentResult?.campaign_id || null,
                score: intentResult?.confidence_score || 0,
            };
            campaignDecision = chooseCampaign({ ...detection, singleActiveId: null });
            if (campaignDecision.reason === 'nenhuma') {
                const onlyCampaign = await CampaignService.getSingleActiveCampaignId(profile.id, instance.id);
                campaignDecision = chooseCampaign({ ...detection, singleActiveId: onlyCampaign });
            }
            campaignId = campaignDecision.campaignId;

            if (campaignDecision.save && campaignId) {
                console.log(`[MAESTRO] 📌 Produto do contato: ${detection.current || 'nenhum'} -> ${campaignId} (${campaignDecision.reason}, ${detection.score}%)`);
                await supabase.from('contacts').update(
                    campaignDecision.reason === 'confirmada'
                        ? { active_campaign_id: campaignId, campaign_lock: true }
                        : { active_campaign_id: campaignId }
                ).eq('id', contact.id);
            } else if (campaignDecision.reason === 'temporaria') {
                console.log(`[MAESTRO] ⚠️ Contexto temporário sugerido (${detection.score}%): ${intentResult?.campaign_name}`);
            }

            if (intentResult && intentResult.campaign_id && (campaignDecision.reason === 'confirmada' || campaignDecision.reason === 'guardada')) {
                const intelLog = {
                    user_id: profile.id,
                    contact_id: contact.id,
                    message: textMessage,
                    detected_campaign_id: intentResult.campaign_id,
                    confidence_score: intentResult.confidence_score,
                    reason: intentResult.reason
                };
                // origin_source alimenta a tela Desempenho; se a coluna não existir, grava sem ela.
                const { error: intelErr } = await supabase.from('campaign_intelligence_logs').insert(originSource ? { ...intelLog, origin_source: originSource } : intelLog);
                if (intelErr && originSource) {
                    await supabase.from('campaign_intelligence_logs').insert(intelLog);
                }
            }
        }

        let sheetProductId: string | null = null;
        if (campaignId) {
            const { data: campData } = await supabase.from('campaigns').select('system_prompt').eq('id', campaignId).maybeSingle();
            if (campData) campaignPrompt = campData.system_prompt;

            // P0.3: ficha oficial do produto (só quando existe e está ativa para a IA).
            const { sheet, productId } = await ProductService.getSheetForCampaign(profile.id, campaignId);
            sheetProductId = productId || null;
            if (sheet) {
                campaignPrompt = `${sheet}\n\nMANUAL DA CAMPANHA:\n${campaignPrompt || ''}`;
                console.log(`[PRODUCT_SHEET] [${correlationIdFinal}] Ficha ${productId} aplicada (campanha ${campaignId}).`);
            }
        }

        const funnelStatus = contact.funnel_status || 'INATIVO';
        const isFunnelActive = contact.is_funnel_active ?? false;

        if (isFunnelActive && funnelStatus === 'EM_ANDAMENTO') {
            console.log(`[WEBHOOK] 🛡️ Bloqueio de Concorrência: Motor em andamento para ${phone}. Ignorando entrada.`);
            return;
        }

        let funnelJustStarted = false;
        const funnelIsLocked = (funnelStatus === 'FINALIZADO' || funnelStatus === 'TRANSBORDADO');

        if (!funnelIsLocked && intentResult && intentResult.confidence_score >= 90 && (funnelStatus !== 'EM_ANDAMENTO' || intentResult.confidence_score >= 98)) {
            const { data: campaign } = await supabase
                .from('campaigns')
                .select('name')
                .eq('id', intentResult.campaign_id)
                .single();

            if (campaign) {
                let { data: targetFunnel } = await supabase
                    .from('funnels')
                    .select('*')
                    .eq('user_id', profile.id)
                    .ilike('name', campaign.name)
                    .eq('is_active', true)
                    .maybeSingle();

                if (!targetFunnel) {
                    targetFunnel = await supabase
                        .from('funnels')
                        .select('*')
                        .eq('user_id', profile.id)
                        .eq('is_default', true)
                        .eq('is_active', true)
                        .maybeSingle()
                        .then(res => res.data);
                }

                if (targetFunnel) {
                    const { data: startNode } = await supabase
                        .from('funnel_steps')
                        .select('id')
                        .eq('funnel_id', targetFunnel.id)
                        .eq('node_type', 'start')
                        .maybeSingle();

                    if (startNode) {
                        await supabase.from('contacts').update({
                            is_funnel_active: true,
                            funnel_status: 'EM_ANDAMENTO',
                            current_funnel_id: targetFunnel.id
                        }).eq('id', contact.id);

                        FunnelService.execute(targetFunnel.id, startNode.id, instance.id, remoteJid, contact.id, profile.id)
                            .catch(err => console.error('[WEBHOOK] Error executing funnel:', err));

                        funnelJustStarted = true;
                    }
                }
            }
        }

        if (funnelStatus === 'PAUSADO' && !funnelJustStarted) {
            const currentNodeId = contact.funnel_current_node_id;
            if (currentNodeId && contact.current_funnel_id) {
                const { data: pausedNode } = await supabase
                    .from('funnel_steps')
                    .select('*')
                    .eq('id', currentNodeId)
                    .single();

                if (pausedNode?.node_type === 'condition') {
                    let handle = 'default';
                    if (profile.openai_api_key) {
                        const conditionLabel = pausedNode.node_data?.condition_label || 'O cliente demonstrou interesse?';
                        const evaluation = await AIService.evaluateCondition(
                            [{ role: 'user', content: textMessage }],
                            conditionLabel,
                            profile.openai_api_key
                        );

                        // Auto-heal OpenAI Key status if successful
                        if (profile.openai_key_status !== 'active') {
                            await supabase.from('profiles').update({
                                openai_key_status: 'active',
                                openai_key_error_at: null
                            }).eq('id', profile.id);
                            console.log(`[AIService] ✨ Status da chave OpenAI do usuário ${profile.id} restaurado para: active (via funil)`);
                        }

                        try {
                            await supabase.from('funnel_execution_logs').insert({
                                user_id: profile.id,
                                contact_id: contact.id,
                                funnel_id: contact.current_funnel_id,
                                node_id: currentNodeId,
                                node_type: 'condition',
                                customer_response: textMessage,
                                ai_decision: evaluation
                            });
                        } catch (logErr) {}

                        if (evaluation.decision === 'human') {
                            await supabase.from('contacts').update({ funnel_status: 'TRANSBORDADO', is_funnel_active: false }).eq('id', contact.id);
                        } else if (evaluation.confidence >= 70 && (evaluation.decision === 'yes' || evaluation.decision === 'no')) {
                            handle = evaluation.decision;
                        } else {
                            const { count: ambiguousCount } = await supabase
                                .from('funnel_execution_logs')
                                .select('*', { count: 'exact', head: true })
                                .eq('contact_id', contact.id)
                                .eq('node_id', currentNodeId)
                                .eq('node_type', 'condition')
                                .not('customer_response', 'is', null);

                            if ((ambiguousCount || 0) >= 3) {
                                await supabase.from('contacts').update({
                                    funnel_status: 'FINALIZADO',
                                    is_funnel_active: false,
                                }).eq('id', contact.id);
                            }
                        }
                    }

                    if (handle === 'yes' || handle === 'no') {
                        FunnelService.execute(contact.current_funnel_id, currentNodeId, instance.id, remoteJid, contact.id, profile.id, handle)
                            .catch(err => console.error('[WEBHOOK] Erro ao retomar condição:', err));
                        return;
                    }

                } else {
                    const nextNodeId = await FunnelService.getNextNodeId(contact.current_funnel_id, currentNodeId);
                    if (nextNodeId) {
                        try {
                            await supabase.from('funnel_execution_logs').insert({
                                user_id: profile.id,
                                contact_id: contact.id,
                                funnel_id: contact.current_funnel_id,
                                node_id: currentNodeId,
                                node_type: pausedNode?.node_type || 'text',
                                customer_response: textMessage
                            });
                        } catch (logErr) {}

                        FunnelService.execute(contact.current_funnel_id, nextNodeId, instance.id, remoteJid, contact.id, profile.id)
                            .catch(err => console.error('[WEBHOOK] Erro ao avançar funil:', err));
                        return;
                    } else {
                        await supabase.from('contacts').update({
                            funnel_status: 'FINALIZADO',
                            is_funnel_active: false,
                        }).eq('id', contact.id);
                    }
                }
            }
        }

        const lastUpdate = new Date(contact.updated_at).getTime();
        const now = new Date().getTime();
        const minutesSinceUpdate = (now - lastUpdate) / (1000 * 60);

        if (funnelStatus === 'EM_ANDAMENTO' && minutesSinceUpdate > 5 && !funnelJustStarted) {
            await supabase.from('contacts').update({
                funnel_status: 'FINALIZADO',
                is_funnel_active: false,
            }).eq('id', contact.id);
        }

        if (!funnelIsLocked && !isFunnelActive && (funnelStatus === 'INATIVO') && !funnelJustStarted) {
            const { data: defFunnel } = await supabase.from('funnels').select('*').eq('user_id', profile.id).eq('is_default', true).eq('is_active', true).maybeSingle();
            if (defFunnel) {
                const { data: startNode } = await supabase.from('funnel_steps').select('id').eq('funnel_id', defFunnel.id).eq('node_type', 'start').maybeSingle();
                if (startNode) {
                    await supabase.from('contacts').update({
                        is_funnel_active: true,
                        funnel_status: 'EM_ANDAMENTO',
                        current_funnel_id: defFunnel.id
                    }).eq('id', contact.id);

                    FunnelService.execute(defFunnel.id, startNode.id, instance.id, remoteJid, contact.id, profile.id)
                        .catch(err => console.error('[WEBHOOK] Error starting default funnel:', err));
                    funnelJustStarted = true;
                }
            }
        }

        if (funnelJustStarted) return;

        if (GuardService.shouldPauseAI(contact.ai_tag)) return;
        if (!profile.openai_api_key) return;
        if (!aiConfig) return;

        const waitTime = 500; // P1.1: Reduzido para 500ms para menor latência
        await new Promise(r => setTimeout(r, waitTime));

        const { data: lockResult, error: lockError } = await supabase
            .from('contacts')
            .update({ last_message_id: `HANDLED_${key.id}` })
            .eq('id', contact.id)
            .eq('last_message_id', key.id)
            .select('id, last_message_id')
            .maybeSingle();

        if (lockError) {
            throw new Error(`Database error acquiring CAS lock: ${lockError.message}`);
        }
        if (!lockResult) {
            console.warn(`[CAS_LOCK_FAILED] [${correlationId}] CAS lock falhou para key: ${key.id} | ContactID: ${contact.id} | RemoteJid: ${remoteJid}`);
            console.log(`[CLIENT_WITHOUT_REPLY] [${correlationId}] Concurrency lock failed, newer message exists. Skipping.`);
            return;
        }

        const { context: knowledgeContext, items: knowledgeItems } = await KnowledgeService.buildContext(profile.id, campaignId);
        const { data: history } = await supabase.from('messages').select('content, from_me').eq('conversation_id', conversationId).order('created_at', { ascending: false }).limit(50);
        const formattedHistory = (history || []).reverse().map(m => ({ role: m.from_me ? 'assistant' : 'user', content: m.content }));

        // B8: sempre no horário de Brasília, independentemente do fuso do servidor.
        const dateTimeContext = buildDateTimeContext();

        let customLeadContext = dateTimeContext;
        if (intentResult && campaignDecision?.reason === 'temporaria') {
            customLeadContext += `\nIMPORTANTE: a cliente vinha falando de outro produto e agora parece falar do "${intentResult.campaign_name}" (certeza ${intentResult.confidence_score}%). Confirme de forma natural se é desse produto que ela quer saber antes de seguir.`;
        } else if (intentResult && campaignDecision?.reason === 'guardada') {
            customLeadContext += `\nIMPORTANTE: a cliente parece interessada no produto "${intentResult.campaign_name}". Atenda sobre ele normalmente. Só se a mensagem dela for vaga, confirme de forma natural se é dele que ela está falando.`;
        }

        // ── CONSULTA DE CEP + ÁREA DE ENTREGA DO PRODUTO ──
        // O CEP mais recente da cliente é conferido nos Correios (ViaCEP) e na lista de
        // cidades da ficha. A IA recebe os dados oficiais e se entregamos ou não lá.
        let deliveryCities: string | null = null;
        if (sheetProductId) {
            const { data: prodCov } = await supabase.from('products').select('delivery_cities').eq('id', sheetProductId).maybeSingle();
            deliveryCities = prodCov?.delivery_cities ?? null;
        }
        const coverageList = parseCoverageList(deliveryCities);
        const recentCep = [...formattedHistory].reverse()
            .filter(m => m.role === 'user')
            .slice(0, 12)
            .map(m => extractCep(m.content))
            .find(Boolean) || null;
        if (recentCep) {
            try {
                const lookup = await lookupCep(recentCep);
                const covered = lookup.status === 'ok' ? isCovered(coverageList, lookup.address.city, lookup.address.uf) : null;
                const cepContext = buildCepContext(lookup, covered);
                if (cepContext) customLeadContext += `\n${cepContext}`;
                console.log(`[CEP_CHECK] [${correlationId}] status=${lookup.status}${lookup.status === 'ok' ? ` cidade=${lookup.address.city}/${lookup.address.uf}` : ''} entrega=${covered === null ? 'sem restrição' : covered ? 'sim' : 'NÃO'}`);

                // Kanban: fora da área → "Perdido" (SEM_COBERTURA). Voltou a ter CEP atendido → lead quente.
                if (covered === false && contact.ai_tag !== NO_COVERAGE_TAG) {
                    await supabase.from('contacts').update({ ai_tag: NO_COVERAGE_TAG })
                        .eq('id', contact.id)
                        .or(`ai_tag.is.null,ai_tag.not.in.(COMPRADOR,${PROTECTED_TAGS.join(',')})`);
                } else if (covered === true && contact.ai_tag === NO_COVERAGE_TAG) {
                    await supabase.from('contacts').update({ ai_tag: 'QUENTE' })
                        .eq('id', contact.id)
                        .eq('ai_tag', NO_COVERAGE_TAG);
                    contact.ai_tag = 'QUENTE';
                }
            } catch (cepErr: unknown) {
                console.warn(`[CEP_CHECK] [${correlationId}] Falha na consulta de CEP:`, cepErr instanceof Error ? cepErr.message : cepErr);
            }
        }

        let funnelSummary = '';
        if (contact.current_funnel_id) {
            funnelSummary = await FunnelService.getFunnelSummary(contact.current_funnel_id, contact.id) || '';
        }

        const startResponseGen = Date.now();
        let reply = await AIService.generateResponse(
            formattedHistory,
            aiConfig,
            profile.openai_api_key,
            knowledgeContext,
            customLeadContext,
            campaignPrompt,
            funnelSummary,
            catalogueContext,
            contact.lead_intelligence
        );
        const responseGenDuration = Date.now() - startResponseGen;
        console.log(`[AI_PERF] [OPENAI_LATENCY] [${correlationId}] generateResponse completou em ${responseGenDuration}ms`);
        if (!reply) {
            throw new Error(`AI generated an empty response (reply is null) for conversation ${conversationId}`);
        }

        // Auto-heal OpenAI Key status if successful
        if (profile.openai_key_status !== 'active') {
            await supabase.from('profiles').update({
                openai_key_status: 'active',
                openai_key_error_at: null
            }).eq('id', profile.id);
            console.log(`[AIService] ✨ Status da chave OpenAI do usuário ${profile.id} restaurado para: active`);
        }

        const { item: mediaItem, cleanReply } = KnowledgeService.detectMediaTrigger(reply, knowledgeItems);
        reply = toWhatsAppFormat(cleanReply);

        const canSendAudio = !!(aiConfig.audio_enabled && wantsAudio);

        if (canSendAudio) {
            try {
                const typingTime = Math.min(Math.max(reply.length * 20, 1000), 4000); // Reduzido delay do áudio
                const hasLink = /(https?:\/\/[^\s]+|www\.[^\s]+)/gi.test(reply);
                if (hasLink) {
                    await MessageService.send(instance.id, remoteJid, reply);
                    await new Promise(r => setTimeout(r, 800)); // Reduzido delay pós link
                }
                if (!isMetaProvider) {
                    await evolutionApi.sendPresence(instanceName, remoteJid, 'recording');
                    await new Promise(r => setTimeout(r, Math.max(typingTime - 1000, 800)));
                } else {
                    await new Promise(r => setTimeout(r, Math.max(typingTime - 500, 1000)));
                }
                const audioFormat = isMetaProvider ? 'opus' : 'mp3';
                const audioExt = isMetaProvider ? 'ogg' : 'mp3';
                const audioContentType = isMetaProvider ? 'audio/ogg' : 'audio/mp3';

                let voiceToUse = aiConfig.voice_id || 'marin';
                
                // Lista de vozes suportadas
                const VALID_VOICES = ['marin', 'nova', 'shimmer', 'coral', 'sage', 'cedar', 'echo', 'ash', 'alloy', 'onyx', 'fable'];
                if (!VALID_VOICES.includes(voiceToUse.toLowerCase())) {
                    voiceToUse = 'marin';
                }

                let audioB64: string;
                try {
                    audioB64 = await generateSpeech(cleanTextForAudio(reply), voiceToUse, profile.openai_api_key, audioFormat);
                } catch (err: any) {
                    const isNewVoice = ['marin', 'cedar', 'coral', 'sage', 'ash', 'alloy', 'fable'].includes(voiceToUse.toLowerCase());
                    if (isNewVoice) {
                        const fallbackVoice = ['cedar', 'echo', 'ash', 'alloy', 'onyx', 'fable'].includes(voiceToUse.toLowerCase()) ? 'echo' : 'nova';
                        console.warn(`[TTS_VOICE_FALLBACK] Voz "${voiceToUse}" falhou. Tentando voz clássica "${fallbackVoice}". Erro: ${err.message}`);
                        audioB64 = await generateSpeech(cleanTextForAudio(reply), fallbackVoice, profile.openai_api_key, audioFormat);
                    } else {
                        throw err;
                    }
                }

                // Upload para Supabase Storage
                const fileName = `sent-audios/${instance.id}/${crypto.randomUUID()}.${audioExt}`;
                const buffer = Buffer.from(audioB64, 'base64');
                const { error: uploadError } = await supabase.storage
                    .from('chat-media')
                    .upload(fileName, buffer, { contentType: audioContentType });

                let audioUrl = '';
                if (!uploadError) {
                    const { data: { publicUrl } } = supabase.storage
                        .from('chat-media')
                        .getPublicUrl(fileName);
                    audioUrl = publicUrl;
                } else {
                    console.error('[orchestrator] Storage upload error:', uploadError);
                }

                // Envia a URL do áudio e o base64 para o provedor (Evolution usará Base64 MP3, Meta usará URL Ogg)
                const audioResult = await MessageService.sendAudio(instance.id, remoteJid, audioUrl || audioB64, audioB64);

                console.log(`[MESSAGE_PERSIST] Persistindo mensagem de Áudio da IA no DB. MessageID: ${audioResult?.messageId}`);
                const { error: insertError } = await supabase.from('messages').insert({
                    user_id: profile.id,
                    conversation_id: conversationId,
                    instance_id: instance.id,
                    contact_id: contact.id,
                    from_me: true,
                    content: reply,
                    type: 'audio',
                    status: 'sent',
                    ai_generated: true,
                    message_id: audioResult?.messageId,
                    payload: audioUrl ? { audioUrl } : undefined
                });
                
                if (insertError) throw insertError;
            } catch (err) {
                console.error('[WEBHOOK] Erro ao enviar áudio, fazendo fallback para texto:', err);
                const fallbackResult = await MessageService.send(instance.id, remoteJid, reply);
                const { error: fallbackError } = await supabase.from('messages').insert({ user_id: profile.id, conversation_id: conversationId, instance_id: instance.id, contact_id: contact.id, from_me: true, content: reply, type: 'text', status: 'sent', ai_generated: true, message_id: fallbackResult?.messageId });
                if (fallbackError) console.error('[WEBHOOK] Erro fatal no fallback de texto:', fallbackError);
            }
        } else {
            // O "Resumo do pedido" e o "Posso confirmar?" vão juntos num balão só.
            const messageBlocks = splitIntoBubbles(reply, ORDER_SUMMARY_MARKER);
            for (const [index, block] of messageBlocks.entries()) {
                const chunkTypingTime = Math.min(Math.max(block.length * 20, 800), 3000); // P2.3: Reduzido delay de digitação
                if (!isMetaProvider) {
                    await evolutionApi.sendPresence(instanceName, remoteJid, 'composing');
                }
                await new Promise(r => setTimeout(r, chunkTypingTime));
                const txtResult = await MessageService.send(instance.id, remoteJid, block.trim());
                console.log(`[MESSAGE_PERSIST] Persistindo bloco de texto da IA no DB. MessageID: ${txtResult?.messageId}`);
                await supabase.from('messages').insert({
                    user_id: profile.id,
                    conversation_id: conversationId,
                    instance_id: instance.id,
                    contact_id: contact.id,
                    from_me: true,
                    content: block.trim(),
                    type: 'text',
                    status: 'sent',
                    ai_generated: true,
                    message_id: txtResult?.messageId
                });
                if (index < messageBlocks.length - 1) {
                    await new Promise(r => setTimeout(r, 400)); // P2.3: Reduzido delay entre blocos
                }
            }
        }

        if (mediaItem) {
            await KnowledgeService.sendMedia(instance.id, remoteJid, mediaItem, profile.id, conversationId, contact.id);
        }

        // ── BLOCO 4: Análise Secundária Inteligente e Paralela ──────────────────────────────────

        // ── Funções de Decisão (sem alterar generateResponse ou regras de venda) ──

        /**
         * Decide se deve pular a classificação do lead com base na tag atual e no histórico.
         * Não cria nenhuma coluna nova no banco. Usa somente o estado e o histórico já disponíveis.
         */
        const shouldSkipClassification = (currentTag: string | null | undefined, historyLength: number): { skip: boolean; reason: string } => {
            // Tags finais: reclassificar seria desperdício puro
            if (currentTag === 'COMPRADOR' || currentTag === 'FECHADO') {
                return { skip: true, reason: `tag já é final (${currentTag})` };
            }
            // Primeira interação do lead: classificar SEMPRE, independente do tamanho
            if (!currentTag || currentTag === 'NOVO_LEAD') {
                return { skip: false, reason: 'novo lead — classificação obrigatória' };
            }
            // Se o histórico tem poucas mensagens (conversa jovem), classificar sempre
            if (historyLength <= 4) {
                return { skip: false, reason: `histórico curto (${historyLength} msgs) — classificação necessária` };
            }
            // Para leads em andamento com histórico longo, classificar a cada 3 mensagens do cliente
            // Aproximação: mensagens do cliente = metade do histórico
            const clientMsgCount = Math.round(historyLength / 2);
            if (clientMsgCount % 3 !== 0) {
                return { skip: true, reason: `throttle — ${clientMsgCount} msgs do cliente desde a última classificação` };
            }
            return { skip: false, reason: 'intervalo de throttle atingido — reclassificando' };
        };

        /**
         * Decide se deve pular a análise de inteligência estratégica.
         * Preserva TODOS os sinais comerciais. Pula apenas ruído genuíno.
         */
        const shouldSkipIntelligence = (msg: string): { skip: boolean; reason: string; msgType: string } => {
            const trimmed = msg.trim().toLowerCase();

            // Palavras-chave comerciais: NUNCA pular, sempre geram inteligência
            const COMMERCIAL_SIGNALS = /(valor|preço|quanto|custo|frete|prazo|entrega|comprar|quero|link|pix|cartão|boleto|desconto|garantia|golpe|mentira|funciona|caro|barato|parcelar|parcela|visa|master|débito|crédito)/i;
            if (COMMERCIAL_SIGNALS.test(msg)) {
                return { skip: false, reason: 'sinal comercial detectado', msgType: 'comercial' };
            }

            // Mensagens irrelevantes: confirmações genéricas sem informação nova
            const IRRELEVANT_PATTERNS = [
                /^(ok|oks|okay|okey)$/i,
                /^(sim|s|ss|si|simm)$/i,
                /^(n[aã]o?|nn|n)$/i,
                /^(obrigad[ao]|obg|vlw|valeu|valew)$/i,
                /^(blz|beleza|bele|tá|ta|tá bom|ta bom|tudo bem|td bem|tdb)$/i,
                /^(oi|olá|ola|hey|eae|e aí|eai|ola|bom dia|boa tarde|boa noite)$/i,
                /^[\u{1F300}-\u{1F9FF}\u{2600}-\u{26FF}\u{2700}-\u{27BF}]+$/u,  // emoji isolado
                /^[👍👎❤️🙏😊😂🤣😍🥰😘🤔😅😁✅❌]+$/u,                           // emoji de reação
                /^(até logo|tchauu?|xau|tchau|flw|falou)$/i,
            ];
            const isIrrelevant = IRRELEVANT_PATTERNS.some(p => p.test(trimmed));
            if (isIrrelevant) {
                return { skip: true, reason: 'mensagem irrelevante — sem sinal comercial ou cognitivo', msgType: 'ruído' };
            }

            // Para qualquer outra mensagem (pergunta, objeção, dúvida, texto longo), analisar
            return { skip: false, reason: 'conteúdo com potencial informativo', msgType: 'geral' };
        };

        // ── Decisões de Skip ──
        const classifyDecision = shouldSkipClassification(contact.ai_tag, formattedHistory.length);
        const intelligenceDecision = shouldSkipIntelligence(textMessage);

        if (classifyDecision.skip) {
            console.log(`[AI_SKIP_CLASSIFICATION] [${correlationId}] Motivo: ${classifyDecision.reason} | tag atual: ${contact.ai_tag || 'none'}`);
        }
        if (intelligenceDecision.skip) {
            console.log(`[AI_SKIP_INTELLIGENCE] [${correlationId}] Motivo: ${intelligenceDecision.reason} | tipo: ${intelligenceDecision.msgType} | msg: "${textMessage.slice(0, 40)}"`);
        }

        // ── Execução Paralela das Análises Secundárias (Background - Fire-and-forget) ──
        // classifyContact, analyzeIntelligence e notificações de venda rodam em paralelo em background após resposta enviada
        const secondaryStart = Date.now();
        console.log(`[AI_SECONDARY_START] [${correlationId}] Iniciando análises secundárias em background | classify_skip=${classifyDecision.skip} | intelligence_skip=${intelligenceDecision.skip}`);

        const runSecondaryTasks = async () => {
            try {
                let newTag: string | null = null;
                // true somente na mensagem em que o contato PASSA a ser comprador (B1).
                let becameBuyer = false;

                // 1. Classificação de Contato (Background)
                if (!classifyDecision.skip) {
                    try {
                        const start = Date.now();
                        newTag = await AIService.classifyContact(formattedHistory, profile.openai_api_key);
                        const duration = Date.now() - start;
                        console.log(`[AI_PERF] [OPENAI_LATENCY] [${correlationId}] classifyContact completou em ${duration}ms`);
                        if (newTag) {
                            // Atualização condicional: nunca sobrescreve uma decisão humana/explícita
                            // (HUMANO, PEDIDO_FECHADO, OPT_OUT, ATENCAO) tomada enquanto a IA respondia.
                            const protectedList = `(${PROTECTED_TAGS.join(',')})`;
                            // Pacote 2: COMPRADOR só é gravado depois da trava do pedido (passo 3),
                            // que exige dados completos e o "sim" da cliente ao resumo.
                            if (newTag !== 'COMPRADOR') {
                                await supabase
                                    .from('contacts')
                                    .update({ ai_tag: newTag })
                                    .eq('id', contact.id)
                                    .or(`ai_tag.is.null,ai_tag.not.in.${protectedList}`);
                            }
                        }
                    } catch (classifyErr: any) {
                        console.error(`[AI_SECONDARY_FAILED] [${correlationId}] classifyContact falhou:`, classifyErr.message || classifyErr);
                    }
                }

                // 2. Análise de Inteligência Estratégica (Background)
                if (!intelligenceDecision.skip) {
                    try {
                        const start = Date.now();
                        const intel = await AIService.analyzeIntelligence(
                            [...formattedHistory, { role: 'assistant', content: reply }],
                            profile.openai_api_key,
                            contact.lead_intelligence
                        );
                        const duration = Date.now() - start;
                        console.log(`[AI_PERF] [OPENAI_LATENCY] [${correlationId}] analyzeIntelligence completou em ${duration}ms`);
                        if (intel) {
                            await supabase.from('contacts').update({ lead_intelligence: intel }).eq('id', contact.id);
                        }
                    } catch (intelErr: any) {
                        console.error(`[AI_SECONDARY_FAILED] [${correlationId}] analyzeIntelligence falhou:`, intelErr.message || intelErr);
                    }
                }

                // 3. Trava do pedido + venda (Pacote 2)
                // A venda só existe quando os dados de entrega estão completos E a cliente
                // disse "sim" ao "Resumo do pedido". A trava roda quando o classificador disse
                // COMPRADOR, OU há um resumo nas últimas mensagens (a resposta da IA sai em
                // vários balões e o classificador pode ter pulado o "sim" pelo limite de
                // frequência), OU a IA acabou de dizer à cliente que o pedido está confirmado.
                const summaryPending = hasRecentOrderSummary(formattedHistory);
                const replyClaimsConfirmed = claimsOrderConfirmed(reply);
                const saleCandidate = (newTag === 'COMPRADOR' || summaryPending || replyClaimsConfirmed) && contact.ai_tag !== 'COMPRADOR';
                const gateTrigger = [newTag === 'COMPRADOR' && 'classificador', summaryPending && 'resumo', replyClaimsConfirmed && 'ia-confirmou'].filter(Boolean).join('+');

                if (saleCandidate) {
                    // Para o alerta ao dono se a IA disse "confirmado" e nada foi gravado.
                    let orderSaved = false;
                    let notSavedReason = '';
                    let customerName: string | null = contact.name || null;
                    try {
                        const rawOrder = await AIService.extractOrderData([...formattedHistory, { role: 'assistant', content: reply }], profile.openai_api_key);
                        const order = normalizeOrderData(rawOrder);
                        if (order?.nome) customerName = order.nome;

                        // Ficha do produto: tamanhos/cores obrigatórios e preços para detectar promoção.
                        let prod: { regular_price: number | null; promo_price: number | null; sizes: string | null; colors: string | null } | null = null;
                        if (sheetProductId) {
                            const { data } = await supabase.from('products').select('regular_price, promo_price, sizes, colors').eq('id', sheetProductId).maybeSingle();
                            prod = data;
                        }
                        const variations = { sizes: parseOptionList(prod?.sizes), colors: parseOptionList(prod?.colors) };
                        const missing = missingOrderFields(order, variations);

                        // CEP conferido nos Correios: cidade/UF oficiais no pedido e trava de área de entrega.
                        if (order?.cep) {
                            const cepLookup = await lookupCep(order.cep);
                            if (cepLookup.status === 'invalid') {
                                missing.push('CEP que exista nos Correios');
                            } else if (cepLookup.status === 'ok') {
                                order.cidade = cepLookup.address.city;
                                order.estado = cepLookup.address.uf;
                                if (!order.bairro && cepLookup.address.neighborhood) order.bairro = cepLookup.address.neighborhood;
                                if (!order.rua && cepLookup.address.street) order.rua = cepLookup.address.street;
                                if (hasCoverageRestriction(coverageList) && isCovered(coverageList, order.cidade, order.estado) === false) {
                                    missing.push(`endereço na área de entrega (${order.cidade}/${order.estado} não é atendida)`);
                                }
                                // Rua diferente da do CEP: não trava (ela já confirmou), mas o dono é avisado.
                                const addressWarning = addressMismatchWarning(order, cepLookup.address);
                                if (addressWarning) {
                                    order.observacoes = [addressWarning, order.observacoes].filter(Boolean).join(' | ');
                                    console.log(`[ORDER_GATE] [${correlationId}] Rua informada não bate com o CEP ${cepLookup.address.cep} (${cepLookup.address.street}).`);
                                }
                            }
                        }

                        if (order && order.cliente_confirmou && missing.length === 0) {
                            // B1: transição atômica — só uma mensagem consegue virar comprador.
                            const { data: became } = await supabase
                                .from('contacts')
                                .update({ ai_tag: 'COMPRADOR' })
                                .eq('id', contact.id)
                                .or(`ai_tag.is.null,ai_tag.not.in.(COMPRADOR,${PROTECTED_TAGS.join(',')})`)
                                .select('id');
                            becameBuyer = !!became && became.length > 0;
                            if (!becameBuyer) notSavedReason = 'o contato está com uma etiqueta que não deixa virar venda (ex.: atendimento humano ou fora da área)';
                        } else {
                            notSavedReason = !order
                                ? 'não consegui ler os dados do pedido na conversa'
                                : !order.cliente_confirmou
                                    ? 'o sistema não identificou o "sim" da cliente ao resumo do pedido'
                                    : `faltou ${missing.join(', ')}`;
                            console.log(`[ORDER_GATE] [${correlationId}] Ainda não é venda | gatilho=${gateTrigger} | confirmou=${order?.cliente_confirmou ?? false} | faltando=${missing.join(', ') || 'nada'}`);
                            if (newTag === 'COMPRADOR') {
                                // Lead quente: a IA continua coletando dados / confirmando o resumo.
                                await supabase
                                    .from('contacts')
                                    .update({ ai_tag: 'QUENTE' })
                                    .eq('id', contact.id)
                                    .or(`ai_tag.is.null,ai_tag.not.in.(COMPRADOR,${PROTECTED_TAGS.join(',')})`);
                            }
                        }

                        if (becameBuyer && order) {
                            const toNum = (v: number | string | null | undefined) => (v === null || v === undefined ? null : Number(v));
                            const usedPromo = prod
                                ? detectPromo(order, toNum(prod.promo_price), toNum(prod.regular_price))
                                : order.usou_promocao;

                            const saved = await OrderService.create({
                                userId: profile.id,
                                contactId: contact.id,
                                conversationId: conversationId || null,
                                campaignId: campaignId || null,
                                productId: sheetProductId,
                                customerPhone: phone,
                                order,
                                usedPromo,
                            });
                            console.log(`[ORDER_CREATED] [${correlationId}] Pedido ${saved?.id || 'NÃO GRAVADO'}${saved?.duplicated ? ' (já existia)' : ''} | gatilho=${gateTrigger} | valor=${order.valor_total ?? '?'} | promo=${usedPromo}`);
                            orderSaved = !!saved;
                            if (!saved) notSavedReason = 'erro ao gravar o pedido no banco';

                            if (saved && !saved.duplicated) {
                                if (profile.sale_notifications_enabled && profile.notification_whatsapp) {
                                    const text = formatSaleNotification(order, phone, usedPromo, ORDERS_PAGE_URL);
                                    const sent = await NotificationService.sendSaleNotification(instanceName, text, profile.notification_whatsapp);
                                    await OrderService.setNotificationStatus(saved.id, sent ? 'enviado' : 'falhou');
                                } else {
                                    await OrderService.setNotificationStatus(saved.id, 'desligado');
                                }
                            }
                            // A resposta da IA ao "sim" já confirma o pedido para a cliente
                            // (ORDER_CLOSING_GUARD), então não há mais uma despedida separada.
                        }
                    } catch (saleErr: any) {
                        notSavedReason = 'erro ao processar o pedido';
                        console.error(`[AI_SECONDARY_FAILED] [${correlationId}] Processamento de venda/pedido falhou:`, saleErr.message || saleErr);
                    }

                    // Rede de segurança: a IA disse à cliente "pedido confirmado", mas nada foi
                    // gravado. O dono é avisado na hora para não perder a venda.
                    if (replyClaimsConfirmed && !orderSaved) {
                        console.warn(`[ORDER_MISMATCH] [${correlationId}] A IA disse que o pedido foi confirmado, mas ele não foi gravado | motivo=${notSavedReason || 'não identificado'}`);
                        if (profile.sale_notifications_enabled && profile.notification_whatsapp) {
                            const alertText = formatOrderMismatchAlert(phone, customerName, notSavedReason || 'não identificado', chatPageUrl(contact.id));
                            await NotificationService.sendSaleNotification(instanceName, alertText, profile.notification_whatsapp, 'Alerta de pedido não registrado');
                        }
                    }
                }
            } catch (err: any) {
                console.error(`[AI_SECONDARY_FAILED] [${correlationId}] Erro global na execução de background:`, err.message || err);
            }
        };

        // Dispara em background
        runSecondaryTasks().catch(err => {
            console.error(`[AI_SECONDARY_FAILED] [${correlationId}] Erro não tratado no runSecondaryTasks:`, err);
        });
    } catch (err: any) {
        console.error(`[WEBHOOK_JOB_FAILED] [${correlationId}] Erro no webhook:`, err);
        try {
            if (err?.message === 'OPENAI_QUOTA_EXCEEDED' || err?.message === 'OPENAI_INVALID_KEY') {
                const finalUserId = profile?.id || instance?.user_id;
                if (finalUserId) {
                    const status = err.message === 'OPENAI_QUOTA_EXCEEDED' ? 'insufficient_quota' : 'invalid_key';
                    await supabase.from('profiles').update({
                        openai_key_status: status,
                        openai_key_error_at: new Date().toISOString()
                    }).eq('id', finalUserId);
                    console.log(`[AIService] [${correlationId}] ⚠️ Status da chave OpenAI do usuário ${finalUserId} atualizado para: ${status}`);
                }
            }
        } catch (dbErr) {
            console.error(`[WEBHOOK_JOB_FAILED] [${correlationId}] Erro ao atualizar status da chave no perfil:`, dbErr);
        }
        throw err;
    }
}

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
import { historyForAI, isOwnerMessage, ownerActiveRecently, OWNER_PAUSE_MINUTES, OWNER_MESSAGES_RULE, isReturningAdClick, RETURNING_CLIENT_RULE, salesStageHint, skipRepeatedEmoji, type HistoryRow } from '@/services/whatsapp/sales-flow';
import { buildDedupKeys, getRawText, PROTECTED_TAGS, PAUSE_TAGS, buildDateTimeContext, isOptOut, isHumanRequest, extractAdContext, findRawAdPayload, formatOriginSource, toWhatsAppFormat, splitIntoBubbles, NO_COVERAGE_TAG, stripBotMarkers } from '@/services/whatsapp/rules';
import { HANDOFF_MESSAGES } from '@/lib/constants';
import { ProductService } from '@/services/whatsapp/products';
import { parseOptionList, formatBRL, type SaleMode } from '@/services/whatsapp/product-sheet';
import { resolveSaleMode, scriptAsksCep } from '@/services/whatsapp/sale-mode';
import { directMeta, instagramContactLabel } from '@/services/social/direct-account';
import { IG_PROVIDER, splitForInstagram } from '@/services/social/instagram-direct';
import { DIRECT_ONLY_MARKED, DIRECT_UNKNOWN_PRODUCT, instagramAlertChannel, instagramContext } from '@/services/whatsapp/instagram-channel';
import { notifyUser } from '@/services/push/push';
import { messagePush, handoffPush, salePush, questionPush, quotePush, bookingPush, agendaPush } from '@/services/push/push-content';
import { actionDetails, agendaAlertText, agendaContext, bookingFailedReply, claimsUnmarked, takeAgendaMarkers, BOOKING_FALLBACK_QUESTION, FALSE_BOOKING_INSTRUCTION, CHANGE_TITLES, changeDetails, type AgendaChange } from '@/services/agenda/agenda';
import { agendaStore, applyAgendaActions, loadAgenda } from '@/services/agenda/agenda-db';
import { ASK_OWNER_CONTEXT, bookingDetails, isBookingCall, isBookingScript, isQuoteSummary, orderMissingText, ownerCallFrom, ownerCallText, priceTalked, quoteRequestText, quoteSummaryLines, recentlyAsked, thinksOrderPlaced } from '@/services/whatsapp/ask-owner';
import { parseCoverageList, isCovered, extractCep, buildCepContext, hasCoverageRestriction, streetAlreadyAsked } from '@/services/logistics/coverage';
import { lookupCep, searchCepByAddress } from '@/services/logistics/cep';
import { isSocioMessage, handleSocioMessage } from '@/services/socio/socio';
import { mentionsAddress, pickCep, shouldLookupAddress, spokenAddressContext, storedLookupValid } from '@/services/logistics/spoken-address';
import { resolveAiKey, creditGate } from '@/services/ai-credits/wallet';
import { describeStep, pickFunnel, quickReplyKind } from '@/services/whatsapp/funnel-flow';
import { classifyFunnelReply, FUNNEL_NOTES } from '@/services/whatsapp/funnel-reply';
import {
    normalizeOrderData, missingOrderFields, claimsOrderConfirmed, addressMismatchWarning, detectPromo,
    formatSaleNotification, formatOrderMismatchAlert, formatChangeRequestAlert, ORDER_SUMMARY_MARKER, summaryPayment, isFullSummary,
    isOrderSummary, confirmationState, orderGateContext, buyerContext, isChangeRequest, summaryProblems,
    summaryRetryInstruction, missingDataQuestion, lastOrderSummary, summaryFacts, variationComplete,
    FALSE_CONFIRMATION_INSTRUCTION, type OrderGateResult, type ConfirmationState,
} from '@/services/orders/order-data';
import { addDoNotContact } from '@/services/lgpd/do-not-contact';
import { detectCrisis, crisisContext, crisisAlertText, crisisAlertedRecently, type CrisisHit } from '@/services/whatsapp/crisis';
import { OrderService, ORDERS_PAGE_URL, chatPageUrl } from '@/services/orders/orders';
import { sendPurchaseToMeta } from '@/services/ads/meta-ads';
import { afterDeliveryReply, deliveryChatContext, findDeliveryOrder, findRecentOrder, recentOrderContext, takeDeliveryMarkers } from '@/services/delivery/delivery-chat';
import { audioContext, audioPreferenceFrom, hasLink, replyMode, sentCheckoutLink, stripLinks, unknownLinks, willReplyWithAudio, UNKNOWN_LINK_INSTRUCTION, type AudioPreference } from '@/services/whatsapp/reply-mode';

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
            .select('id, user_id, provider_type, meta_config')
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
        const isInstagram = instance.provider_type === IG_PROVIDER;
        const direct = isInstagram ? directMeta(instance.meta_config) : null;
        // Direct: produtos, campanhas e jeito de atender são os do WhatsApp que o dono escolheu.
        const catalogInstanceId: string = direct?.source_instance_id || instance.id;
        // Avisos ao dono saem pelo caminho certo para cada tipo de número (ver NotificationService).
        const ownChannel = { id: instance.id, user_id: instance.user_id, instance_name: instanceName, provider_type: instance.provider_type };
        const alertChannel = isInstagram ? await instagramAlertChannel(supabase, instance.user_id, catalogInstanceId, ownChannel) : ownChannel;

        const OPT_OUT_REGEX = /^(sair|parar|stop|cancelar|nao quero|não quero|descadastrar|remover|bloquear|chega|para|pare)\s*[!.]*$/i;
        if (!isInstagram && OPT_OUT_REGEX.test(rawText.trim())) {
            const phone = remoteJid.replace(/\D/g, '');
            const normalizedPhone = phone.startsWith('55') ? phone : '55' + phone;

            // Só nas listas da conta dona deste número (antes marcava em todas as contas).
            await supabase
                .from('blast_contacts')
                .update({ opted_out: true, opted_out_at: new Date().toISOString() })
                .eq('user_id', instance.user_id)
                .eq('phone', normalizedPhone)
                .eq('opted_out', false);
            // LGPD: lista "Não contatar" desta conta (vale também para listas importadas depois e lembretes).
            await addDoNotContact(supabase, instance.user_id, phone, 'pediu_sair');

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

        // Créditos de IA: usa a chave própria do cliente ou a chave do projeto dele (créditos CodControl).
        profile.openai_api_key = (await resolveAiKey(supabase, profile)).key;

        const result = await ProcessorService.extractMessageContent(body, instanceName, profile.openai_api_key);
        if (!result || (!result.text && !result.audioUrl)) {
            console.log(`[CLIENT_WITHOUT_REPLY] [${correlationIdFinal}] No text or audio content extracted from message.`);
            return;
        }
        const textMessage = result.text || '';

        // Sócio no WhatsApp: o dono da conta (WhatsApp de avisos) falando com o número da própria IA.
        if (!isInstagram && await isSocioMessage(profile, remoteJid)) {
            await handleSocioMessage({ userId: profile.id, instanceId: instance.id, remoteJid, text: textMessage, aiKey: profile.openai_api_key, correlationId: correlationIdFinal });
            return;
        }

        // O Direct não informa telefone: nos avisos ao dono vai o @ da cliente.
        const phone = isInstagram ? '' : remoteJid.replace(/\D/g, '');
        const who = isInstagram ? instagramContactLabel(body.data?.igUsername) : phone;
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

        // Só registra que a cliente já mandou áudio; a decisão áudio/texto é por mensagem (shouldReplyWithAudio).
        if (isAudioMessage && !contact.wants_audio) {
            await supabase.from('contacts').update({ wants_audio: true }).eq('id', contact.id);
        }
        // Pediu para falar por áudio ("fala em áudio", "não sei ler") ou por escrito: o CRM guarda
        // e responde sempre desse jeito, até ela pedir o contrário.
        const audioAskedNow = audioPreferenceFrom(textMessage);
        if (audioAskedNow && contact.audio_preference !== audioAskedNow) {
            const { error: prefErr } = await supabase.from('contacts').update({ audio_preference: audioAskedNow }).eq('id', contact.id);
            if (prefErr) console.warn(`[AUDIO_PREF] [${correlationIdFinal}] Não consegui guardar a preferência:`, prefErr.message);
            else console.log(`[AUDIO_PREF] [${correlationIdFinal}] Cliente pediu ${audioAskedNow === 'audio' ? 'áudio' : 'texto'}.`);
            contact.audio_preference = audioAskedNow;
        }
        const audioPreference: AudioPreference | null = contact.audio_preference === 'audio' || contact.audio_preference === 'texto' ? contact.audio_preference : null;

        // Detector de crise: Procon, Reclame Aqui, advogado, polícia (sempre) ou golpe, dinheiro de
        // volta (de quem já tem pedido) → o dono é avisado na hora; a IA responde uma vez com calma e pausa.
        let crisis: CrisisHit | null = null;
        if (detectCrisis(textMessage, { hasOrder: true })) {
            try {
                const { data: anyOrder } = await supabase.from('orders').select('id')
                    .eq('user_id', profile.id).eq('contact_id', contact.id).neq('status', 'cancelado').limit(1);
                const hasOrder = !!anyOrder?.length;
                crisis = detectCrisis(textMessage, { hasOrder });
                if (crisis) {
                    const aiWillAnswer = !GuardService.shouldPauseAI(contact.ai_tag) && direct?.ai_on !== false;
                    console.log(`[CRISIS] [${correlationIdFinal}] ${crisis.reason} | tem pedido=${hasOrder} | IA responde=${aiWillAnswer}`);
                    if (!crisisAlertedRecently(contact.id)) {
                        const customerName = contact.name || body.data?.pushName || null;
                        void notifyUser(profile.id, 'message', handoffPush(contact.id, customerName, who, `Alerta de crise: ${crisis.reason}`));
                        if (profile.notification_whatsapp) {
                            await NotificationService.sendSaleNotification(alertChannel, crisisAlertText({
                                hit: crisis, name: customerName, phone: who, message: textMessage, hasOrder, aiWillAnswer, chatUrl: chatPageUrl(contact.id),
                            }), profile.notification_whatsapp, 'Alerta de crise');
                        }
                    }
                }
            } catch (crisisErr: unknown) {
                console.warn(`[CRISIS] [${correlationIdFinal}] Falha no aviso de crise:`, crisisErr instanceof Error ? crisisErr.message : crisisErr);
            }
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

        // Aviso no celular do dono (não espera: não pode atrasar a resposta da IA).
        if (!alreadySaved) {
            void notifyUser(profile.id, 'message', messagePush(contact.id, contact.name || body.data?.pushName || null, who, textMessage, isAudioMessage ? 'audio' : 'text'));
        }

        // ── VERIFICAÇÃO DA CONFIGURAÇÃO DA IA (Mapeada após a persistência da mensagem recebida) ──
        const { data: aiConfig, error: aiConfigErr } = await supabase
            .from('ai_configurations')
            .select('*')
            .eq('user_id', profile.id)
            .or(`instance_id.eq.${catalogInstanceId},instance_id.is.null`)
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
            if (aiConfig && aiConfig.is_active && !aiAlreadyPaused && direct?.ai_on !== false) {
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

            void notifyUser(profile.id, 'message', handoffPush(
                contact.id,
                contact.name || body.data?.pushName || null,
                who,
                optOutRequested ? 'Cliente pediu para parar de receber mensagens' : 'Cliente pediu para falar com uma pessoa'
            ));
            await NotificationService.sendOwnerAlert(
                alertChannel,
                profile.notification_whatsapp,
                optOutRequested ? 'Cliente pediu para parar de receber mensagens' : 'Cliente pediu para falar com uma pessoa',
                who,
                contact.name || body.data?.pushName || null,
                textMessage
            );
            return;
        }

        if (!aiConfig || !aiConfig.is_active || direct?.ai_on === false) {
            console.log(`[CLIENT_WITHOUT_REPLY] [${correlationIdFinal}] IA desativada ou não configurada para este usuário. Mensagem recebida persistida no histórico.`);
            return;
        }

        const FunnelService = (await import('@/services/whatsapp/funnels')).FunnelService;

        // Direct: um produto desmarcado não vale, mesmo que já estivesse guardado na conversa.
        const offProducts: string[] = direct?.off_campaign_ids || [];
        const savedCampaignId: string | null = contact.active_campaign_id && !offProducts.includes(contact.active_campaign_id) ? contact.active_campaign_id : null;

        let campaignId = savedCampaignId;
        let campaignPrompt = '';
        let catalogueContext = '';
        let intentResult = null;

        catalogueContext = await CampaignService.getCatalogueSummary(profile.id, catalogInstanceId, offProducts);
        const isMultiProductMode = catalogueContext.length > 0;

        let campaignDecision: CampaignDecision | null = null;
        if (isMultiProductMode) {
            intentResult = await CampaignService.detectWithAI(profile.id, catalogInstanceId, textMessage, profile.openai_api_key, originSource || '', offProducts);

            // Produto da mensagem: o detectado, o já guardado no contato ou o único da loja.
            // Guardar no contato evita perder a ficha quando a cliente não cita o produto.
            const detection = {
                current: savedCampaignId,
                detectedId: intentResult?.campaign_id || null,
                score: intentResult?.confidence_score || 0,
            };
            campaignDecision = chooseCampaign({ ...detection, singleActiveId: null });
            if (campaignDecision.reason === 'nenhuma') {
                const onlyCampaign = await CampaignService.getSingleActiveCampaignId(profile.id, catalogInstanceId, offProducts);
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
        // Venda por link (Kiwify, Hotmart...): sem CEP, endereço nem resumo; a IA manda o link da ficha.
        let saleMode: SaleMode = 'entrega';
        let productCheckoutLinks: string[] = [];
        if (campaignId) {
            const { data: campData } = await supabase.from('campaigns').select('system_prompt').eq('id', campaignId).maybeSingle();
            if (campData) campaignPrompt = campData.system_prompt;

            // P0.3: ficha oficial do produto (só quando existe e está ativa para a IA).
            const { sheet, productId, saleMode: mode, checkoutLinks } = await ProductService.getSheetForCampaign(profile.id, campaignId);
            sheetProductId = productId || null;
            saleMode = mode;
            productCheckoutLinks = checkoutLinks;
            if (sheet) {
                campaignPrompt = `${sheet}\n\nMANUAL DA CAMPANHA:\n${campaignPrompt || ''}`;
                console.log(`[PRODUCT_SHEET] [${correlationIdFinal}] Ficha ${productId} aplicada (campanha ${campaignId}).`);
            }
        }
        // Sem ficha de produto, vale a resposta da conta em "Como você vende?".
        saleMode = resolveSaleMode({ productId: sheetProductId, saleMode }, profile.business_type);
        // "Do meu jeito": o dono escreveu como vende; o sistema não impõe CEP, cidades nem "paga na entrega".
        const ownWay = saleMode === 'livre';

        let funnelStatus: string = contact.funnel_status || 'INATIVO';
        const isFunnelActive = contact.is_funnel_active ?? false;
        // Mensagem que chegou enquanto o funil enviava e voltou para a fila (funnels.ts).
        const duringFunnel = body.duringFunnel === true;

        if (funnelStatus === 'EM_ANDAMENTO') {
            if (isFunnelActive && FunnelService.engineAlive(contact.funnel_lock_until)) {
                console.log(`[WEBHOOK] 🛡️ Funil enviando para ${phone}: a mensagem é respondida quando ele parar.`);
                return;
            }
            // O servidor reiniciou no meio do funil: encerra e a IA atende.
            await supabase.from('contacts').update({ funnel_status: 'FINALIZADO', is_funnel_active: false, funnel_lock_until: null }).eq('id', contact.id);
            funnelStatus = 'FINALIZADO';
        }

        let funnelJustStarted = false;
        const funnelIsLocked = (funnelStatus === 'FINALIZADO' || funnelStatus === 'TRANSBORDADO');

        if (!isInstagram && !funnelIsLocked && !duringFunnel && intentResult && intentResult.confidence_score >= 90) {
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
                    .order('created_at', { ascending: false })
                    .then(res => ({ data: pickFunnel(res.data, instance.id) }));

                if (!targetFunnel) {
                    targetFunnel = await supabase
                        .from('funnels')
                        .select('*')
                        .eq('user_id', profile.id)
                        .eq('is_default', true)
                        .eq('is_active', true)
                        .order('created_at', { ascending: false })
                        .then(res => pickFunnel(res.data, instance.id));
                }

                // Já no meio de um funil, só troca se for OUTRO (senão uma pergunta sobre o produto reiniciaria tudo).
                if (targetFunnel && (funnelStatus === 'INATIVO' || targetFunnel.id !== contact.current_funnel_id)) {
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
                            current_funnel_id: targetFunnel.id,
                            funnel_lock_until: FunnelService.leaseUntil()
                        }).eq('id', contact.id);

                        FunnelService.execute(targetFunnel.id, startNode.id, instance.id, remoteJid, contact.id, profile.id)
                            .catch(err => console.error('[WEBHOOK] Error executing funnel:', err));

                        funnelJustStarted = true;
                    }
                }
            }
        }

        // ── Cliente escreveu com o funil parado (esperando resposta ou no bloco Espera) ──
        let funnelNote: string | null = null;
        let funnelResume: { funnelId: string; pausedNodeId: string; nextNodeId: string } | null = null;

        if ((funnelStatus === 'PAUSADO' || funnelStatus === 'ESPERANDO') && !funnelJustStarted && contact.current_funnel_id && contact.funnel_current_node_id) {
            const funnelId: string = contact.current_funnel_id;
            const currentNodeId: string = contact.funnel_current_node_id;
            const { data: pausedNode } = await supabase.from('funnel_steps').select('*').eq('id', currentNodeId).maybeSingle();

            // Continua o funil a partir de um bloco, sem deixar duas mensagens continuarem juntas.
            const continueFunnel = async (fromNodeId: string, handle = 'default') => {
                const { data: claimed } = await supabase.from('contacts')
                    .update({ funnel_status: 'EM_ANDAMENTO', funnel_lock_until: FunnelService.leaseUntil() })
                    .eq('id', contact.id).eq('funnel_status', 'PAUSADO').eq('funnel_current_node_id', currentNodeId)
                    .select('id');
                if (!claimed?.length) return;
                FunnelService.execute(funnelId, fromNodeId, instance.id, remoteJid, contact.id, profile.id, handle)
                    .catch(err => console.error('[WEBHOOK] Erro ao continuar o funil:', err));
            };

            if (!pausedNode) {
                await FunnelService.finalize(contact.id);
            } else if (funnelStatus === 'PAUSADO' && pausedNode.node_type === 'condition') {
                // "Ok" que chegou antes da pergunta: não é a resposta, segue esperando.
                if (duringFunnel && quickReplyKind(textMessage) === 'seguir') return;
                let conditionClosed = false;
                if (!duringFunnel) {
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
                                funnel_id: funnelId,
                                node_id: currentNodeId,
                                node_type: 'condition',
                                customer_response: textMessage,
                                ai_decision: evaluation
                            });
                        } catch (logErr) {}

                        if (evaluation.decision === 'human') {
                            conditionClosed = true;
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
                                conditionClosed = true;
                                await supabase.from('contacts').update({
                                    funnel_status: 'FINALIZADO',
                                    is_funnel_active: false,
                                }).eq('id', contact.id);
                            }
                        }
                    }

                    if (handle === 'yes' || handle === 'no') {
                        await continueFunnel(currentNodeId, handle);
                        return;
                    }
                }
                if (!conditionClosed) funnelNote = FUNNEL_NOTES.condition(pausedNode.node_data?.condition_label || 'O cliente demonstrou interesse?');
            } else {
                const kind = await classifyFunnelReply(describeStep(pausedNode), textMessage, profile.openai_api_key);
                if (kind === 'comprar') {
                    // Quer comprar: o funil para e a IA fecha o pedido.
                    await FunnelService.finalize(contact.id);
                    console.log(`[FUNNEL] Cliente quer comprar: funil encerrado para ${contact.id}.`);
                } else if (funnelStatus === 'PAUSADO' && !duringFunnel) {
                    const nextNodeId = await FunnelService.getNextNodeId(funnelId, currentNodeId);
                    try {
                        await supabase.from('funnel_execution_logs').insert({
                            user_id: profile.id,
                            contact_id: contact.id,
                            funnel_id: funnelId,
                            node_id: currentNodeId,
                            node_type: pausedNode.node_type || 'text',
                            customer_response: textMessage
                        });
                    } catch (logErr) {}

                    if (!nextNodeId) {
                        await FunnelService.finalize(contact.id);
                    } else if (kind === 'seguir') {
                        await continueFunnel(nextNodeId);
                        return;
                    } else {
                        // Dúvida: a IA responde e, depois, o funil continua.
                        funnelNote = FUNNEL_NOTES.question;
                        funnelResume = { funnelId, pausedNodeId: currentNodeId, nextNodeId };
                    }
                } else if (kind === 'seguir') {
                    return; // um "ok" no meio da espera: o funil segue no horário
                } else {
                    funnelNote = FUNNEL_NOTES.waiting;
                }
            }
        }

        if (!isInstagram && !funnelIsLocked && !isFunnelActive && (funnelStatus === 'INATIVO') && !funnelJustStarted) {
            const { data: defaults } = await supabase.from('funnels').select('*').eq('user_id', profile.id).eq('is_default', true).eq('is_active', true).order('created_at', { ascending: false });
            const defFunnel = pickFunnel(defaults, instance.id);
            if (defFunnel) {
                const { data: startNode } = await supabase.from('funnel_steps').select('id').eq('funnel_id', defFunnel.id).eq('node_type', 'start').maybeSingle();
                if (startNode) {
                    await supabase.from('contacts').update({
                        is_funnel_active: true,
                        funnel_status: 'EM_ANDAMENTO',
                        current_funnel_id: defFunnel.id,
                        funnel_lock_until: FunnelService.leaseUntil()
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

        // Créditos de IA: sem saldo, só termina conversa em andamento (nunca para no meio de uma venda).
        const creditCheck = await creditGate(supabase, profile.id, contact.id);
        if (!creditCheck.allowed) {
            console.log(`[CLIENT_WITHOUT_REPLY] [${correlationId}] Créditos de IA acabaram (conta ${profile.id}); a mensagem fica para o dono.`);
            return;
        }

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
        const { data: history } = await supabase.from('messages').select('content, from_me, ai_generated, created_at').eq('conversation_id', conversationId).order('created_at', { ascending: false }).limit(50);
        const historyRows = ((history || []) as HistoryRow[]).reverse();
        // Mensagens do dono vão marcadas: a IA segue o que ele combinou em vez de achar que foi ela.
        const formattedHistory = historyForAI(historyRows);

        // O dono acabou de escrever nesta conversa: a IA não fala por cima dele.
        if (ownerActiveRecently(historyRows)) {
            console.log(`[CLIENT_WITHOUT_REPLY] [${correlationId}] O dono escreveu nesta conversa há menos de ${OWNER_PAUSE_MINUTES} min; a IA espera.`);
            return;
        }
        // Emoji atrás de emoji: a IA já respondeu um há pouco; não repete a mesma pergunta.
        if (skipRepeatedEmoji(historyRows)) {
            console.log(`[CLIENT_WITHOUT_REPLY] [${correlationId}] Só emoji de novo logo depois de uma resposta; a IA não repete.`);
            return;
        }

        // B8: sempre no horário de Brasília, independentemente do fuso do servidor.
        const dateTimeContext = buildDateTimeContext();

        let customLeadContext = dateTimeContext;
        if (historyRows.some(isOwnerMessage)) customLeadContext += `\n${OWNER_MESSAGES_RULE}`;
        if (isReturningAdClick(textMessage, historyRows)) {
            customLeadContext += `\n${RETURNING_CLIENT_RULE}`;
            console.log(`[RETURNING_CLIENT] [${correlationId}] Cliente clicou de novo no anúncio; sem nova apresentação.`);
        }
        // A IA fica sabendo se a resposta dela vai virar áudio (senão ela diz "não consigo mandar áudio").
        const audioEnabled = isInstagram ? false : aiConfig.audio_enabled;
        const willBeAudio = willReplyWithAudio({ audioEnabled, customerSentAudio: isAudioMessage, preference: audioPreference });
        const audioNote = audioContext({ audioEnabled, willBeAudio, preference: audioPreference, askedNow: audioAskedNow });
        if (audioNote) customLeadContext += `\n${audioNote}`;
        if (isInstagram) customLeadContext += `\n${instagramContext(saleMode)}`;
        if (isInstagram && isMultiProductMode && !campaignId) customLeadContext += `\n${DIRECT_UNKNOWN_PRODUCT}`;
        if (offProducts.length && isMultiProductMode) customLeadContext += `\n${DIRECT_ONLY_MARKED}`;
        if (intentResult && campaignDecision?.reason === 'temporaria') {
            customLeadContext += `\nIMPORTANTE: a cliente vinha falando de outro produto e agora parece falar do "${intentResult.campaign_name}" (certeza ${intentResult.confidence_score}%). Confirme de forma natural se é desse produto que ela quer saber antes de seguir.`;
        } else if (intentResult && campaignDecision?.reason === 'guardada') {
            customLeadContext += `\nIMPORTANTE: a cliente parece interessada no produto "${intentResult.campaign_name}". Atenda sobre ele normalmente. Só se a mensagem dela for vaga, confirme de forma natural se é dele que ela está falando.`;
        }

        // ── CONSULTA DE CEP + ÁREA DE ENTREGA DO PRODUTO ──
        // O CEP mais recente da cliente é conferido nos Correios (ViaCEP) e na lista de
        // cidades da ficha. A IA recebe os dados oficiais e se entregamos ou não lá.
        // Etiqueta atual: outra mensagem da cliente pode ter acabado de registrar o pedido.
        const { data: freshTag } = await supabase.from('contacts').select('ai_tag').eq('id', contact.id).maybeSingle();
        if (freshTag) contact.ai_tag = freshTag.ai_tag;
        if (GuardService.shouldPauseAI(contact.ai_tag)) return;
        // "Já comprou" = tem pedido esperando ser lançado na Logzz. Depois de lançado,
        // ela pode comprar de novo normalmente.
        const wasBuyerAtStart = await OrderService.hasPending(contact.id);
        // Pedido já enviado para a entrega (Logzz): a Camila recebe os dados da entrega
        // e, depois da resposta, avisa o dono ou chama uma pessoa quando precisa.
        const sentOrder = wasBuyerAtStart ? null : await findDeliveryOrder(supabase, profile.id, contact.id);
        // Pedido "do jeito do dono" já enviado não é entrega da Logzz: sem transportadora nem "paga na entrega".
        const deliveryOrder = sentOrder?.sale_type === 'livre' ? null : sentOrder;
        // Último pedido fora da entrega (a lançar, entregue, cancelado, venda por link): a IA sabe a situação dele.
        const recentOrder = deliveryOrder ? null : sentOrder ?? await findRecentOrder(supabase, profile.id, contact.id);

        // Ficha: cidades atendidas, tamanhos/cores obrigatórios e preços (para detectar promoção).
        let productInfo: { delivery_cities: string | null; sizes: string | null; colors: string | null; regular_price: number | string | null; promo_price: number | string | null } | null = null;
        if (sheetProductId) {
            const { data: prodRow } = await supabase.from('products')
                .select('delivery_cities, sizes, colors, regular_price, promo_price')
                .eq('id', sheetProductId)
                .maybeSingle();
            productInfo = prodRow ?? null;
        }
        const productOptions = { sizes: parseOptionList(productInfo?.sizes), colors: parseOptionList(productInfo?.colors) };
        // Cidades da Logzz só valem na venda paga na entrega.
        const coverageList = parseCoverageList(ownWay ? null : productInfo?.delivery_cities ?? null);
        // Ajuda com CEP (Correios): na entrega sempre; "Do meu jeito" só se o dono cita CEP no que escreveu.
        const usesCep = saleMode === 'entrega' || (ownWay && scriptAsksCep(aiConfig.system_prompt, campaignPrompt));
        let cepCovered = false;
        const recentCep = [...formattedHistory].reverse()
            .filter(m => m.role === 'user')
            .slice(0, 12)
            .map(m => extractCep(m.content))
            .find(Boolean) || null;
        // ── CEP PELO ENDEREÇO FALADO ──
        // Cliente sem CEP (não sabe ou não sabe escrever): fala cidade, bairro e rua; o CRM
        // procura nos Correios e guarda o CEP achado na cliente. Nunca trava o atendimento.
        let cepToCheck = recentCep;
        let spokenCep: string | null = null;
        if (!recentCep && !wasBuyerAtStart && usesCep) {
            const stored = storedLookupValid(contact.address_lookup);
            if (stored && !mentionsAddress(textMessage)) {
                cepToCheck = stored.cep.replace(/\D/g, '');
                spokenCep = cepToCheck;
                customLeadContext += `\n${spokenAddressContext({ status: 'stored', address: stored })}`;
            } else if (shouldLookupAddress({
                deliverySale: true,
                alreadyBuyer: false,
                typedCep: false,
                lastUserMessage: textMessage,
                lastAssistantMessages: formattedHistory.filter(m => m.role === 'assistant').slice(-2).map(m => m.content),
            })) {
                try {
                    const spoken = await AIService.extractSpokenAddress(formattedHistory, profile.openai_api_key);
                    let note = '';
                    if (!spoken || (!spoken.rua && !spoken.cidade && !spoken.bairro)) {
                        note = '';
                    } else if (!spoken.cidade || !spoken.uf) {
                        note = spokenAddressContext({ status: 'no_city' });
                    } else if (!spoken.rua) {
                        note = spokenAddressContext({ status: 'no_street' });
                    } else {
                        const rows = await searchCepByAddress(spoken.uf, spoken.cidade, spoken.rua);
                        if (rows) {
                            const pick = pickCep(rows, spoken);
                            note = spokenAddressContext(pick);
                            if (pick.status === 'found') {
                                cepToCheck = pick.address.cep.replace(/\D/g, '');
                                spokenCep = cepToCheck;
                                const saved = { ...pick.address, at: new Date().toISOString() };
                                const { error: saveErr } = await supabase.from('contacts').update({ address_lookup: saved }).eq('id', contact.id);
                                if (saveErr) console.warn(`[CEP_FALADO] [${correlationId}] Não consegui guardar o CEP achado:`, saveErr.message);
                                contact.address_lookup = saved;
                            }
                            console.log(`[CEP_FALADO] [${correlationId}] ${pick.status}${pick.status === 'found' ? ` cep=${pick.address.cep}` : pick.status === 'ambiguous' ? ` perguntar=${pick.ask}` : ''} | ${rows.length} resultado(s) | cidade=${spoken.cidade}/${spoken.uf}`);
                        }
                    }
                    if (note) customLeadContext += `\n${note}`;
                } catch (spokenErr: unknown) {
                    console.warn(`[CEP_FALADO] [${correlationId}] Busca pelo endereço falhou:`, spokenErr instanceof Error ? spokenErr.message : spokenErr);
                }
            }
        }

        // Quem já tem pedido registrado não precisa conferir o endereço de novo.
        if (cepToCheck && !wasBuyerAtStart && usesCep) {
            try {
                const lookup = await lookupCep(cepToCheck);
                const covered = lookup.status === 'ok' ? isCovered(coverageList, lookup.address.city, lookup.address.uf) : null;
                cepCovered = lookup.status === 'ok' && covered !== false;
                const streetAsked = lookup.status === 'ok' && streetAlreadyAsked(formattedHistory, lookup.address.street);
                const cepContext = buildCepContext(lookup, covered, coverageList, { ownWay, streetAsked });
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

        // Fechamento: com o CEP atendido, tamanho e cor vêm antes do nome e do endereço.
        if (cepCovered && saleMode === 'entrega' && !wasBuyerAtStart && (productOptions.sizes.length || productOptions.colors.length)) {
            const choices = [
                productOptions.sizes.length ? `o tamanho (${productOptions.sizes.join(', ')})` : null,
                productOptions.colors.length ? `a cor (${productOptions.colors.join(', ')})` : null,
            ].filter(Boolean).join(' e ');
            customLeadContext += `\n[ANTES DO RESUMO] Confira no histórico se a cliente já escolheu ${choices}. Se ainda não escolheu, pergunte isso agora: é o próximo passo, antes do nome e do número da casa.`;
        }

        // Etapa da venda: viu o preço e ainda não mandou o CEP → o próximo passo é o CEP.
        const stageHint = salesStageHint({ rows: historyRows, hasCep: !!cepToCheck, saleMode, isBuyer: wasBuyerAtStart || !!deliveryOrder || !!recentOrder });
        if (stageHint) customLeadContext += `\n${stageHint}`;

        // ── TRAVA DO PEDIDO (roda ANTES da resposta) ──
        // O "sim" da cliente ao resumo é conferido por regra fixa. Se ela confirmou, o
        // pedido é gravado agora e a IA só diz "confirmado" quando ele foi registrado.
        const toNum = (v: number | string | null | undefined) => (v === null || v === undefined || v === '' ? null : Number(v));
        const runOrderGate = async (trigger: string): Promise<OrderGateResult> => {
            let tagged = false;
            let savedId: string | null = null;
            try {
                // Na entrega pelo Direct o WhatsApp precisa vir na conversa (o Instagram não informa).
                const needPhone = isInstagram && saleMode === 'entrega';
                const order = normalizeOrderData(await AIService.extractOrderData(formattedHistory, profile.openai_api_key, { ownWay, needPhone }));
                if (!order) return { status: 'error', reason: 'não consegui ler os dados do pedido na conversa' };
                order.cliente_confirmou = true; // o "sim" já foi conferido por regra fixa

                // O resumo que a cliente confirmou vale mais que a leitura da IA (tamanho, cor e valor).
                const summary = lastOrderSummary(formattedHistory, ownWay ? isFullSummary : isOrderSummary);
                if (summary) {
                    const facts = summaryFacts(summary, productOptions);
                    if (facts.variation && !variationComplete(order.variacao, productOptions)) order.variacao = facts.variation;
                    if (facts.total) order.valor_total = facts.total;
                }

                // CEP conferido nos Correios: cidade/UF oficiais no pedido e trava de área de entrega.
                const cepIssues: string[] = [];
                if (order.cep) {
                    const cepLookup = await lookupCep(order.cep);
                    if (cepLookup.status === 'invalid') {
                        cepIssues.push('CEP que exista nos Correios');
                    } else if (cepLookup.status === 'ok') {
                        order.cidade = cepLookup.address.city;
                        order.estado = cepLookup.address.uf;
                        if (!order.bairro && cepLookup.address.neighborhood) order.bairro = cepLookup.address.neighborhood;
                        if (!order.rua && cepLookup.address.street) order.rua = cepLookup.address.street;
                        if (hasCoverageRestriction(coverageList) && isCovered(coverageList, order.cidade, order.estado) === false) {
                            cepIssues.push(`endereço na área de entrega (${order.cidade}/${order.estado} não é atendida)`);
                        }
                        // Rua diferente da do CEP: não trava (ela já confirmou), mas o dono é avisado.
                        const addressWarning = addressMismatchWarning(order, cepLookup.address);
                        if (addressWarning) {
                            order.observacoes = [addressWarning, order.observacoes].filter(Boolean).join(' | ');
                            console.log(`[ORDER_GATE] [${correlationId}] Rua informada não bate com o CEP ${cepLookup.address.cep} (${cepLookup.address.street}).`);
                        }
                    }
                }
                const phoneIssues = needPhone && !order.telefone ? ['WhatsApp com DDD'] : [];
                const missing = [...new Set([...missingOrderFields(order, productOptions, { ownWay }), ...cepIssues, ...phoneIssues])];
                if (missing.length) {
                    console.log(`[ORDER_GATE] [${correlationId}] Ainda não é venda | gatilho=${trigger} | faltando=${missing.join(', ')}`);
                    return { status: 'missing', order, missing };
                }

                // Etiqueta de venda. Só atendimento humano/opt-out bloqueia (a área de entrega
                // já foi conferida acima). Pedido em dobro é barrado pelo banco: uma cliente só
                // tem um pedido "a lançar" por vez (OrderService.create devolve o que já existe).
                const previousTag = contact.ai_tag;
                const { data: became } = await supabase
                    .from('contacts')
                    .update({ ai_tag: 'COMPRADOR' })
                    .eq('id', contact.id)
                    .or(`ai_tag.is.null,ai_tag.not.in.(${PAUSE_TAGS.join(',')})`)
                    .select('id');
                if (!became || became.length === 0) {
                    const { data: current } = await supabase.from('contacts').select('ai_tag').eq('id', contact.id).maybeSingle();
                    return { status: 'blocked', reason: `o contato está com a etiqueta ${current?.ai_tag || 'desconhecida'}, que não deixa virar venda` };
                }
                tagged = previousTag !== 'COMPRADOR';
                contact.ai_tag = 'COMPRADOR';

                const usedPromo = productInfo
                    ? detectPromo(order, toNum(productInfo.promo_price), toNum(productInfo.regular_price))
                    : order.usou_promocao;
                const saved = await OrderService.create({
                    userId: profile.id,
                    contactId: contact.id,
                    conversationId: conversationId || null,
                    campaignId: campaignId || null,
                    productId: sheetProductId,
                    customerPhone: phone || order.telefone || '',
                    order,
                    usedPromo,
                    saleType: ownWay ? 'livre' : undefined,
                });
                if (!saved) throw new Error('erro ao gravar o pedido no banco');
                savedId = saved.id;
                console.log(`[ORDER_CREATED] [${correlationId}] Pedido ${saved.id}${saved.duplicated ? ' (já existia)' : ''} | gatilho=${trigger} | valor=${order.valor_total ?? '?'} | promo=${usedPromo}`);

                if (!saved.duplicated) {
                    // Cliente veio de anúncio: avisa a Meta da venda (só se o dono ligou e escolheu avisar
                    // no pedido; o padrão é avisar na entrega). Nunca trava a venda.
                    void sendPurchaseToMeta({
                        userId: profile.id,
                        orderId: saved.id,
                        contactId: contact.id,
                        conversationId: conversationId || null,
                        value: order.valor_total,
                        productName: order.produto || null,
                        trigger: 'pedido',
                    });
                    void notifyUser(profile.id, 'sale', salePush(saved.id, order.nome, [order.produto, order.variacao].filter(Boolean).join(' — ') || null, formatBRL(order.valor_total) || null));
                    try {
                        if (profile.sale_notifications_enabled && profile.notification_whatsapp) {
                            const orderContact = isInstagram ? [order.telefone, who].filter(Boolean).join(' — ') : phone;
                            let text = formatSaleNotification(order, orderContact, usedPromo, ORDERS_PAGE_URL, { ownWay, payment: summaryPayment(summary) });
                            if (spokenCep && (order.cep || '').replace(/\D/g, '') === spokenCep) {
                                text += `\n\n📍 *CEP achado pelo endereço que a cliente falou* (ela não sabia o CEP). Confira o endereço antes de ${ownWay ? 'enviar' : 'lançar na Logzz'}.`;
                            }
                            const sent = await NotificationService.sendSaleNotification(alertChannel, text, profile.notification_whatsapp);
                            await OrderService.setNotificationStatus(saved.id, sent ? 'enviado' : 'falhou');
                        } else {
                            await OrderService.setNotificationStatus(saved.id, 'desligado');
                        }
                    } catch (notifyErr: unknown) {
                        console.error(`[ORDER_CREATED] [${correlationId}] Pedido salvo, mas o aviso ao dono falhou:`, notifyErr instanceof Error ? notifyErr.message : notifyErr);
                        await OrderService.setNotificationStatus(saved.id, 'falhou');
                    }
                }
                return { status: saved.duplicated ? 'already' : 'created', order };
            } catch (gateErr: unknown) {
                const msg = gateErr instanceof Error ? gateErr.message : String(gateErr);
                console.error(`[ORDER_GATE] [${correlationId}] Falha ao registrar o pedido (gatilho=${trigger}):`, msg);
                if (tagged && !savedId) {
                    // Sem pedido gravado, o contato não pode ficar como comprador.
                    await supabase.from('contacts').update({ ai_tag: 'QUENTE' }).eq('id', contact.id).eq('ai_tag', 'COMPRADOR');
                    contact.ai_tag = 'QUENTE';
                }
                return { status: 'error', reason: msg === 'erro ao gravar o pedido no banco' ? msg : 'erro ao processar o pedido' };
            }
        };

        let confirmState: ConfirmationState = 'none';
        let gate: OrderGateResult | null = null;
        const changeRequested = wasBuyerAtStart && isChangeRequest(textMessage);
        if (wasBuyerAtStart) {
            customLeadContext += `\n${buyerContext(formattedHistory, changeRequested, { ownWay })}`;
        } else {
            // Venda por link não tem resumo nem "sim" ao resumo: a plataforma de pagamento confirma.
            if (saleMode === 'entrega' || ownWay) {
                confirmState = confirmationState(formattedHistory, { ownWay });
                if (confirmState === 'confirmed') {
                    gate = await runOrderGate('sim-da-cliente');
                    console.log(`[ORDER_GATE] [${correlationId}] Cliente disse sim ao resumo | resultado=${gate.status}`);
                } else if (confirmState === 'not_confirmed') {
                    console.log(`[ORDER_GATE] [${correlationId}] Resumo aberto, mas a mensagem não é um "sim" claro: pedido ainda não registrado.`);
                }
                const gateContext = orderGateContext(confirmState, gate, { ownWay });
                if (gateContext) customLeadContext += `\n${gateContext}`;
            }
            if (deliveryOrder) customLeadContext += `\n${deliveryChatContext(deliveryOrder)}`;
        }
        if (recentOrder) customLeadContext += `\n${recentOrderContext(recentOrder)}`;
        // Cliente com pedido na entrega (ou já entregue/pago) falando dele: "pedido confirmado" é verdade, não é erro.
        const deliveryTopic = (!!sentOrder || (!!recentOrder && ['entregue', 'pago'].includes(recentOrder.status))) && confirmState === 'none';

        // A IA chama o dono quando não sabe responder (conversa de venda; a de entrega tem regras próprias).
        // Ligado por padrão; o dono desliga em "Vigia e avisos". Erro ao ler a configuração = desligado.
        let askOwnerOn = false;
        if (!deliveryOrder) {
            const { data: watchRow, error: watchErr } = await supabase.from('owner_watch_settings').select('ask_owner_on').eq('user_id', profile.id).maybeSingle();
            askOwnerOn = !watchErr && watchRow?.ask_owner_on !== false;
            if (askOwnerOn) customLeadContext += `\n${ASK_OWNER_CONTEXT}`;
        }
        // Agenda ligada: a IA vê os horários livres e marca de verdade (só em conversa de venda).
        const agenda = !deliveryOrder && !crisis ? await loadAgenda(supabase, profile.id, contact.id, phone) : null;
        if (agenda) customLeadContext += `\n${agendaContext({ ...agenda, now: new Date() })}`;
        if (crisis) customLeadContext += `\n${crisisContext(crisis)}`;
        if (funnelNote) customLeadContext += `\n${funnelNote}`;

        // ── RESPOSTA EM DOBRO ──
        // Se a cliente mandou outra mensagem enquanto esta era processada, quem responde é
        // o processamento da mensagem nova (com tudo junto). Esta resposta é cancelada.
        const isStillLatest = async (stage: string): Promise<boolean> => {
            const { data: latest } = await supabase.from('contacts').select('last_message_id').eq('id', contact.id).maybeSingle();
            if (!latest || latest.last_message_id === `HANDLED_${key.id}`) return true;
            console.log(`[DEBOUNCE] [${correlationId}] A cliente mandou outra mensagem (${stage}). Esta resposta foi cancelada; a próxima responde tudo junto.`);
            return false;
        };
        if (!(await isStillLatest('antes de gerar a resposta'))) return;

        // Meta: tique azul + "digitando…" enquanto a resposta é preparada (sem esperar).
        if (isMetaProvider) void MessageService.markMetaReadTyping(instance.id, key.id);
        else if (isInstagram) void MessageService.showTyping(instance.id, remoteJid, 0);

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
            contact.lead_intelligence,
            { saleMode }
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

        // ── CONFERÊNCIA DA RESPOSTA ANTES DE SAIR ──
        // Resumo incompleto ("[seu nome completo]", sem tamanho/cor, sem referência) ou
        // "pedido confirmado" sem o pedido estar registrado: a IA refaz uma vez; se
        // insistir, sai uma pergunta pronta pedindo o que falta.
        const orderRegistered = wasBuyerAtStart || (gate !== null && gate.status !== 'missing' && gate.status !== 'blocked');
        const checkReply = (text: string) => ({
            problems: !orderRegistered && (ownWay ? isFullSummary(text) : isOrderSummary(text))
                ? summaryProblems(text, { ...productOptions, history: formattedHistory })
                : [],
            falseConfirm: !orderRegistered && !deliveryTopic && claimsOrderConfirmed(text),
            falseBooking: !!agenda && !takeAgendaMarkers(text, new Date()).actions.length && claimsUnmarked(text, agenda.upcoming),
        });
        let replyCheck = checkReply(reply);
        if (replyCheck.problems.length || replyCheck.falseConfirm || replyCheck.falseBooking) {
            console.log(`[REPLY_CHECK] [${correlationId}] Refazendo a resposta | resumo_faltando=${replyCheck.problems.join(', ') || 'nada'} | disse_confirmado_sem_registro=${replyCheck.falseConfirm} | disse_marcado_sem_marcar=${replyCheck.falseBooking}`);
            const fixes = [
                replyCheck.problems.length ? summaryRetryInstruction(replyCheck.problems) : null,
                replyCheck.falseConfirm ? FALSE_CONFIRMATION_INSTRUCTION : null,
                replyCheck.falseBooking ? FALSE_BOOKING_INSTRUCTION : null,
            ].filter(Boolean).join('\n');
            const retry = await AIService.generateResponse(
                formattedHistory,
                aiConfig,
                profile.openai_api_key,
                knowledgeContext,
                `${customLeadContext}\n${fixes}`,
                campaignPrompt,
                funnelSummary,
                catalogueContext,
                contact.lead_intelligence,
                { saleMode }
            );
            if (retry) reply = retry;
            replyCheck = checkReply(reply);
            if (replyCheck.problems.length || replyCheck.falseConfirm || replyCheck.falseBooking) {
                const fallback = replyCheck.problems.length
                    ? missingDataQuestion(replyCheck.problems)
                    : replyCheck.falseBooking ? BOOKING_FALLBACK_QUESTION
                        : gate?.status === 'missing' ? missingDataQuestion(gate.missing) : null;
                if (fallback) reply = fallback;
                console.warn(`[REPLY_CHECK] [${correlationId}] A IA repetiu o erro | ${fallback ? 'enviada pergunta pronta' : 'enviada a resposta refeita'} | resumo_faltando=${replyCheck.problems.join(', ') || 'nada'} | disse_confirmado_sem_registro=${replyCheck.falseConfirm}`);
            }
        }

        // Venda por link: só sai link cadastrado pelo dono. Inventou → refaz uma vez; insistiu → o link sai da resposta.
        if (saleMode === 'link') {
            const allowedSources = [campaignPrompt, knowledgeContext, catalogueContext, aiConfig.system_prompt, recentOrder ? recentOrderContext(recentOrder) : null];
            let invented = unknownLinks(reply, allowedSources);
            if (invented.length) {
                console.warn(`[LINK_CHECK] [${correlationId}] A IA escreveu ${invented.length} link(s) fora da ficha. Refazendo a resposta.`);
                const retry = await AIService.generateResponse(
                    formattedHistory,
                    aiConfig,
                    profile.openai_api_key,
                    knowledgeContext,
                    `${customLeadContext}\n${UNKNOWN_LINK_INSTRUCTION}`,
                    campaignPrompt,
                    funnelSummary,
                    catalogueContext,
                    contact.lead_intelligence,
                    { saleMode }
                );
                if (retry) reply = retry;
                invented = unknownLinks(reply, allowedSources);
                if (invented.length) {
                    reply = stripLinks(reply, invented);
                    console.warn(`[LINK_CHECK] [${correlationId}] A IA insistiu: link(s) fora da ficha tirados da resposta.`);
                }
            }
        }

        if (!(await isStillLatest('antes de enviar'))) return;

        // Agenda: marca, remarca ou desmarca ANTES de a resposta sair (se o horário sumiu, a resposta muda).
        let agendaDone: AgendaChange[] = [];
        if (agenda) {
            const taken = takeAgendaMarkers(reply, new Date());
            reply = taken.text;
            if (taken.actions.length) {
                try {
                    const outcome = await applyAgendaActions(agendaStore(supabase, profile.id), agenda, taken.actions, {
                        contactId: contact.id, name: contact.name || body.data?.pushName || null, phone,
                    });
                    agendaDone = outcome.done;
                    if (outcome.failure) reply = bookingFailedReply(outcome.failure.problem, outcome.failure.suggestions);
                    console.log(`[AGENDA] [${correlationId}] ${outcome.done.map(d => d.kind).join(', ') || 'nada marcado'}${outcome.failure ? ` | não deu: ${outcome.failure.problem}` : ''}`);
                } catch (agendaErr: unknown) {
                    console.warn(`[AGENDA] [${correlationId}] Falha ao marcar:`, agendaErr instanceof Error ? agendaErr.message : agendaErr);
                    // Não diz que marcou; o marcador abaixo manda o pedido para o dono.
                    reply = `Só um instante: vou confirmar esse horário com a equipe e já te respondo por aqui. 😊 [AVISAR_DONO: PEDIDO DE HORÁRIO - ${actionDetails(taken.actions[0])}]`;
                }
            }
            // O dono fica sabendo mesmo que a resposta seja cancelada: o horário já está gravado.
            for (const change of agendaDone) {
                const customerName = change.name || contact.name || body.data?.pushName || null;
                void notifyUser(profile.id, 'message', agendaPush(contact.id, CHANGE_TITLES[change.kind], customerName, who, changeDetails(change)));
                if (profile.notification_whatsapp) {
                    void NotificationService.sendSaleNotification(alertChannel, agendaAlertText({ ...change, name: customerName }, { phone: who, chatUrl: chatPageUrl(contact.id) }), profile.notification_whatsapp, 'Agenda')
                        .catch(err => console.warn(`[AGENDA] [${correlationId}] Falha no aviso ao dono:`, err instanceof Error ? err.message : err));
                }
            }
            if (agendaDone.some(c => c.kind !== 'desmarcado')) {
                const blocked = ['COMPRADOR', 'FECHADO', 'PROPOSTA_ENVIADA', 'LEAD_QUALIFICADO', ...PROTECTED_TAGS].join(',');
                await supabase.from('contacts').update({ ai_tag: 'LEAD_QUALIFICADO' }).eq('id', contact.id).or(`ai_tag.is.null,ai_tag.not.in.(${blocked})`);
            }
        }

        // Marcadores da Camila para avisar o dono ou chamar uma pessoa: a cliente nunca vê.
        const deliveryMarks = takeDeliveryMarkers(reply);
        reply = deliveryMarks.text;

        const { item: mediaItem, cleanReply } = KnowledgeService.detectMediaTrigger(reply, knowledgeItems);
        reply = stripBotMarkers(toWhatsAppFormat(cleanReply));

        // Texto, áudio, ou os dois (resumo, pedido confirmado e link vão sempre por escrito).
        const mode = replyMode({
            audioEnabled,
            customerSentAudio: isAudioMessage,
            preference: audioPreference,
            isOrderSummary: isOrderSummary(reply),
            orderJustRegistered: gate?.status === 'created' || gate?.status === 'already',
            hasLink: hasLink(reply),
        });
        if (mode !== 'texto' || audioAskedNow) console.log(`[REPLY_MODE] [${correlationId}] resposta=${mode} | preferência=${audioPreference || 'nenhuma'} | mandou_áudio=${isAudioMessage}`);
        const sendStatus = (r: { success: boolean } | null | undefined) => (r?.success ? 'sent' : 'failed');

        /**
         * Manda a resposta em áudio. 'falhou' = não saiu (aí vai por escrito); 'cancelado' = a cliente
         * mandou outra mensagem enquanto o áudio era preparado (a próxima resposta responde tudo junto).
         */
        const sendAsAudio = async (checkLatest = true): Promise<'enviado' | 'falhou' | 'cancelado'> => {
            try {
                const typingTime = Math.min(Math.max(reply.length * 20, 1000), 4000); // Reduzido delay do áudio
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

                if (checkLatest && !(await isStillLatest('antes de mandar o áudio'))) return 'cancelado';
                // Envia a URL do áudio e o base64 para o provedor (Evolution usará Base64 MP3, Meta usará URL Ogg)
                const audioResult = await MessageService.sendAudio(instance.id, remoteJid, audioUrl || audioB64, audioB64);
                // Áudio não saiu: cai no plano B abaixo e manda o mesmo texto escrito.
                if (!audioResult?.success) throw new Error(`áudio não enviado: ${audioResult?.error || 'sem confirmação'}`);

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
                
                if (insertError) console.error('[WEBHOOK] Áudio enviado, mas não foi gravado no histórico:', insertError.message);
                return 'enviado';
            } catch (err) {
                console.error('[WEBHOOK] Erro ao enviar áudio:', err);
                return 'falhou';
            }
        };

        /** Manda a resposta por escrito (em balões). Devolve false se foi cancelada antes do 1º balão. */
        const sendAsText = async (): Promise<boolean> => {
            // O "Resumo do pedido" e o "Posso confirmar?" vão juntos num balão só.
            // Instagram: cada mensagem tem limite de tamanho (uma linha no chat para cada uma).
            const messageBlocks = splitIntoBubbles(reply, ORDER_SUMMARY_MARKER)
                .flatMap(block => (isInstagram ? splitForInstagram(block) : [block]));
            for (const [index, block] of messageBlocks.entries()) {
                const chunkTypingTime = Math.min(Math.max(block.length * 20, 800), 3000); // P2.3: Reduzido delay de digitação
                if (isInstagram) {
                    void MessageService.showTyping(instance.id, remoteJid, 0);
                } else if (!isMetaProvider) {
                    await evolutionApi.sendPresence(instanceName, remoteJid, 'composing');
                } else if (index > 0) {
                    // Meta: o "digitando…" some quando o 1º balão sai; liga de novo para os próximos.
                    void MessageService.markMetaReadTyping(instance.id, key.id);
                }
                await new Promise(r => setTimeout(r, chunkTypingTime));
                // Última conferência: a cliente mandou outra mensagem durante o "digitando…"?
                if (index === 0 && !(await isStillLatest('depois do digitando'))) return false;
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
                    status: sendStatus(txtResult),
                    ai_generated: true,
                    message_id: txtResult?.messageId
                });
                if (index < messageBlocks.length - 1) {
                    await new Promise(r => setTimeout(r, 400)); // P2.3: Reduzido delay entre blocos
                }
            }
            return true;
        };

        let sent = true;
        if (mode === 'audio') {
            // Áudio não saiu: manda o mesmo texto escrito.
            const audio = await sendAsAudio();
            if (audio === 'cancelado') sent = false;
            else if (audio === 'falhou') sent = await sendAsText();
        } else if (mode === 'texto_e_audio') {
            sent = await sendAsText();
            if (sent) {
                await new Promise(r => setTimeout(r, 800));
                await sendAsAudio(false); // o texto já saiu: o áudio vai junto
            }
        } else {
            sent = await sendAsText();
        }
        // Cancelada antes de sair: a resposta da mensagem nova cuida de tudo (foto, avisos, etiquetas).
        if (!sent) return;

        // Crise: depois desta resposta calma, uma pessoa assume (o dono já foi avisado).
        if (crisis) {
            const { error: pauseErr } = await supabase.from('contacts').update({ ai_tag: 'HUMANO', is_funnel_active: false, funnel_status: 'TRANSBORDADO' })
                .eq('id', contact.id).or('ai_tag.is.null,ai_tag.not.in.(OPT_OUT,PEDIDO_FECHADO)');
            console.log(`[CRISIS] [${correlationId}] IA pausada nesta conversa${pauseErr ? ` (falhou: ${pauseErr.message})` : ''}.`);
        }

        // Venda por link: a cliente recebeu o link de pagamento → "Proposta enviada" no CRM.
        // Quando a plataforma avisar que pagou, o pedido vira "Pago" (avisos de pagamento).
        if (saleMode === 'link' && sentCheckoutLink(reply, productCheckoutLinks)) {
            const blocked = ['COMPRADOR', 'FECHADO', 'PROPOSTA_ENVIADA', ...PROTECTED_TAGS].join(',');
            const { error: linkErr } = await supabase.from('contacts').update({ checkout_sent_at: new Date().toISOString() }).eq('id', contact.id);
            if (linkErr) console.warn(`[CHECKOUT_LINK] [${correlationId}] Não consegui anotar o link enviado:`, linkErr.message);
            await supabase.from('contacts').update({ ai_tag: 'PROPOSTA_ENVIADA' }).eq('id', contact.id)
                .or(`ai_tag.is.null,ai_tag.not.in.(${blocked})`);
            console.log(`[CHECKOUT_LINK] [${correlationId}] Link de pagamento enviado para a cliente.`);
        }

        // Orçamento/atendimento: a IA mandou o "Pedido de orçamento" → o dono é avisado para mandar o preço
        // e a conversa vira "Qualificado" no CRM. Sempre avisa (é o fechamento desse tipo de negócio).
        if (saleMode === 'orcamento' && !deliveryOrder && isQuoteSummary(reply)) {
            try {
                const blocked = ['COMPRADOR', 'FECHADO', 'PROPOSTA_ENVIADA', 'LEAD_QUALIFICADO', ...PROTECTED_TAGS].join(',');
                await supabase.from('contacts').update({ ai_tag: 'LEAD_QUALIFICADO' }).eq('id', contact.id)
                    .or(`ai_tag.is.null,ai_tag.not.in.(${blocked})`);
                if (!recentlyAsked(contact.id, 'orcamento')) {
                    const customerName = contact.name || body.data?.pushName || null;
                    void notifyUser(profile.id, 'message', quotePush(contact.id, customerName, who));
                    let sentWa = false;
                    if (profile.notification_whatsapp) {
                        sentWa = await NotificationService.sendSaleNotification(alertChannel, quoteRequestText({
                            name: customerName, phone: who, summary: quoteSummaryLines(reply), chatUrl: chatPageUrl(contact.id),
                        }), profile.notification_whatsapp, 'Pedido de orçamento');
                    }
                    console.log(`[QUOTE] [${correlationId}] Pedido de orçamento montado pela IA | aviso no WhatsApp=${sentWa}`);
                }
            } catch (quoteErr: unknown) {
                console.warn(`[QUOTE] [${correlationId}] Falha ao avisar o pedido de orçamento:`, quoteErr instanceof Error ? quoteErr.message : quoteErr);
            }
        }

        if (mediaItem) {
            await KnowledgeService.sendMedia(instance.id, remoteJid, mediaItem, profile.id, conversationId, contact.id);
        }

        // Conversa de venda: a IA não soube responder (avisa o dono e continua) ou chamou uma
        // pessoa (avisa o dono e pausa). Nunca trava o atendimento.
        if (!deliveryOrder) {
            const rawCall = ownerCallFrom(deliveryMarks, reply, { booking: !agenda && isBookingScript(aiConfig.system_prompt, campaignPrompt) });
            // O pedido de orçamento (ou o horário marcado pela agenda) já avisou o dono: sem segundo aviso.
            const call = rawCall?.kind === 'perguntar' && ((saleMode === 'orcamento' && isQuoteSummary(reply)) || (agendaDone.length > 0 && isBookingCall(rawCall.reason))) ? null : rawCall;
            // Na crise o dono já recebeu o alerta de crise: sem segundo aviso.
            // Pedido de horário é o próprio atendimento: avisa mesmo com o aviso de dúvidas desligado.
            const booking = call?.kind === 'perguntar' && isBookingCall(call.reason);
            if (call && !crisis && (call.kind === 'chamar' || askOwnerOn || booking)) {
                try {
                    const customerName = contact.name || body.data?.pushName || null;
                    if (call.kind === 'chamar') {
                        await supabase.from('contacts').update({ ai_tag: 'HUMANO', is_funnel_active: false, funnel_status: 'TRANSBORDADO' })
                            .eq('id', contact.id).or('ai_tag.is.null,ai_tag.not.in.(OPT_OUT,PEDIDO_FECHADO)');
                    }
                    // Horário diferente avisa de novo; o mesmo pedido repetido não.
                    if (!recentlyAsked(contact.id, booking ? `horario:${call.reason.toLowerCase()}` : call.kind)) {
                        void notifyUser(profile.id, 'message', call.kind === 'chamar'
                            ? handoffPush(contact.id, customerName, who, 'A IA chamou você numa conversa')
                            : booking
                                ? bookingPush(contact.id, customerName, who, bookingDetails(call.reason))
                                : questionPush(contact.id, customerName, who, call.reason));
                        let sentWa = false;
                        if (profile.notification_whatsapp) {
                            sentWa = await NotificationService.sendSaleNotification(alertChannel, ownerCallText({
                                kind: call.kind, reason: call.reason, name: customerName, phone: who, question: textMessage, chatUrl: chatPageUrl(contact.id),
                            }), profile.notification_whatsapp, call.kind === 'chamar' ? 'IA chamou o dono' : 'IA perguntou ao dono');
                        }
                        console.log(`[ASK_OWNER] [${correlationId}] ${call.kind === 'chamar' ? 'Chamou uma pessoa (IA pausada)' : 'Perguntou ao dono'} | motivo=${call.reason} | aviso no WhatsApp=${sentWa}`);
                    }
                } catch (askErr: unknown) {
                    console.warn(`[ASK_OWNER] [${correlationId}] Falha ao avisar o dono:`, askErr instanceof Error ? askErr.message : askErr);
                }
            }
        }

        // A cliente fala como quem já comprou ("tô aguardando", "quando chega?"), mas não tem
        // pedido no CRM (caso Michele, 14/12): o dono é avisado. Mesmo interruptor do aviso acima.
        if (!deliveryOrder && askOwnerOn && !wasBuyerAtStart && (saleMode === 'entrega' || ownWay)
            && thinksOrderPlaced(textMessage) && priceTalked(formattedHistory)) {
            try {
                const { data: anyOrder } = await supabase.from('orders').select('id')
                    .eq('user_id', profile.id).eq('contact_id', contact.id).neq('status', 'cancelado')
                    .gte('created_at', new Date(Date.now() - 60 * 86_400_000).toISOString()).limit(1);
                if (!anyOrder?.length && !recentlyAsked(contact.id, 'pedido')) {
                    const customerName = contact.name || body.data?.pushName || null;
                    void notifyUser(profile.id, 'message', questionPush(contact.id, customerName, who, 'acha que comprou, mas o pedido não está registrado'));
                    let sentWa = false;
                    if (profile.notification_whatsapp) {
                        sentWa = await NotificationService.sendSaleNotification(alertChannel, orderMissingText({
                            name: customerName, phone: who, question: textMessage, chatUrl: chatPageUrl(contact.id),
                        }), profile.notification_whatsapp, 'Pedido não registrado');
                    }
                    console.log(`[ORDER_MISSING] [${correlationId}] Cliente fala como quem comprou, mas não tem pedido | aviso no WhatsApp=${sentWa}`);
                }
            } catch (missErr: unknown) {
                console.warn(`[ORDER_MISSING] [${correlationId}] Falha ao conferir o pedido:`, missErr instanceof Error ? missErr.message : missErr);
            }
        }

        // Pedido na entrega: remarcar, endereço ou pagamento → aviso ao dono; cancelar ou
        // reclamação → chama uma pessoa (a IA pausa nesta conversa). Nunca lança erro.
        if (deliveryOrder) {
            await afterDeliveryReply({
                db: supabase,
                userId: profile.id,
                order: deliveryOrder,
                contact: { id: contact.id, name: contact.name || body.data?.pushName || null },
                phone: who,
                conversationId,
                textMessage,
                reply,
                // Na crise o dono já recebeu o alerta de crise e a IA já pausou: sem segundo aviso.
                marks: crisis ? { ...deliveryMarks, alert: null, handoff: null } : deliveryMarks,
                alertChannel,
                ownerPhone: profile.notification_whatsapp || null,
                chatUrl: chatPageUrl(contact.id),
                correlationId,
            });
        }

        // Dúvida respondida no meio do funil: a sequência continua.
        if (funnelResume && !crisis) {
            void FunnelService.resumeAfterAnswer({ ...funnelResume, instanceId: instance.id, remoteJid, contactId: contact.id, userId: profile.id, handledKey: key.id })
                .catch(err => console.error('[FUNNEL] Erro ao continuar depois da resposta:', err));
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

                // 1. Classificação de Contato (Background)
                if (!classifyDecision.skip) {
                    try {
                        const start = Date.now();
                        newTag = await AIService.classifyContact(formattedHistory, profile.openai_api_key);
                        const duration = Date.now() - start;
                        console.log(`[AI_PERF] [OPENAI_LATENCY] [${correlationId}] classifyContact completou em ${duration}ms`);
                        if (newTag) {
                            // Atualização condicional: nunca sobrescreve uma decisão humana/explícita
                            // (HUMANO, PEDIDO_FECHADO, OPT_OUT, ATENCAO) nem quem já comprou (COMPRADOR).
                            const protectedList = `(COMPRADOR,${PROTECTED_TAGS.join(',')})`;
                            // Venda (COMPRADOR/FECHADO) só existe com pedido registrado pela trava
                            // do pedido, que exige dados completos e o "sim" da cliente ao resumo.
                            if (newTag !== 'COMPRADOR' && newTag !== 'FECHADO') {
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
                        // Ficha nova (não a antiga devolvida em caso de falha): guarda a hora, que aparece no resumo do chat.
                        if (intel && intel !== contact.lead_intelligence) {
                            await supabase.from('contacts').update({ lead_intelligence: { ...intel, updated_at: new Date().toISOString() } }).eq('id', contact.id);
                        }
                    } catch (intelErr: any) {
                        console.error(`[AI_SECONDARY_FAILED] [${correlationId}] analyzeIntelligence falhou:`, intelErr.message || intelErr);
                    }
                }

                // 3. Pedido: rede de segurança depois da resposta (a trava principal roda
                // ANTES da resposta, quando a cliente diz "sim" ao resumo).
                let finalGate = gate;
                if (gate?.status === 'error') {
                    finalGate = await runOrderGate('nova-tentativa');
                    console.log(`[ORDER_GATE] [${correlationId}] Nova tentativa de registrar o pedido | resultado=${finalGate.status}`);
                }
                const registered = wasBuyerAtStart || deliveryTopic || finalGate?.status === 'created' || finalGate?.status === 'already';

                // Classificador achou que já comprou, mas não há pedido registrado: lead quente.
                if ((newTag === 'COMPRADOR' || newTag === 'FECHADO') && !registered && contact.ai_tag !== 'COMPRADOR') {
                    await supabase
                        .from('contacts')
                        .update({ ai_tag: 'QUENTE' })
                        .eq('id', contact.id)
                        .or(`ai_tag.is.null,ai_tag.not.in.(COMPRADOR,${PROTECTED_TAGS.join(',')})`);
                }

                // A cliente confirmou (ou a IA disse "confirmado") e o pedido não foi salvo:
                // o dono é avisado na hora para não perder a venda.
                const replyClaimsConfirmed = claimsOrderConfirmed(reply);
                const gateFailed = finalGate?.status === 'blocked' || finalGate?.status === 'error';
                if (!registered && (replyClaimsConfirmed || gateFailed)) {
                    const reason = !finalGate
                        ? 'o sistema não identificou um "sim" claro da cliente ao resumo do pedido'
                        : finalGate.status === 'missing'
                            ? `faltou ${finalGate.missing.join(', ')}`
                            : finalGate.status === 'blocked' || finalGate.status === 'error'
                                ? finalGate.reason
                                : 'não identificado';
                    console.warn(`[ORDER_MISMATCH] [${correlationId}] Pedido não registrado | motivo=${reason} | ia_disse_confirmado=${replyClaimsConfirmed}`);
                    if (profile.sale_notifications_enabled && profile.notification_whatsapp) {
                        const gateOrder = finalGate && 'order' in finalGate ? finalGate.order : null;
                        const alertText = formatOrderMismatchAlert(who, gateOrder?.nome || contact.name || null, reason, chatPageUrl(contact.id), replyClaimsConfirmed);
                        await NotificationService.sendSaleNotification(alertChannel, alertText, profile.notification_whatsapp, 'Alerta de pedido não registrado');
                    }
                }

                // Quem já comprou pediu mudança: observação no pedido + aviso ao dono.
                if (changeRequested) {
                    const noted = await OrderService.appendNoteToPending(contact.id, `✏️ Depois de confirmar, a cliente pediu: "${textMessage.slice(0, 200)}"`);
                    console.log(`[ORDER_CHANGE] [${correlationId}] Cliente que já comprou pediu mudança | anotado no pedido=${noted}`);
                    if (profile.sale_notifications_enabled && profile.notification_whatsapp) {
                        const alertText = formatChangeRequestAlert(who, contact.name || null, textMessage, chatPageUrl(contact.id), { ownWay });
                        await NotificationService.sendSaleNotification(alertChannel, alertText, profile.notification_whatsapp, 'Alerta de mudança no pedido');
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

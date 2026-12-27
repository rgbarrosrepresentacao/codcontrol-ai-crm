/**
 * "Testar minha IA": monta a resposta como o atendimento de verdade monta
 * (orchestrator.ts), com as mesmas regras e a mesma IA, mas SEM banco, SEM envio,
 * SEM pedido e SEM aviso. O que aconteceria vira uma anotação para o dono ler.
 *
 * Se uma regra do orchestrator mudar, mude aqui também.
 */
import { AIService } from '@/services/whatsapp/ai';
import { agendaContext, bookingFailedReply, claimsUnmarked, takeAgendaMarkers, changeDetails, CHANGE_TITLES, BOOKING_FALLBACK_QUESTION, FALSE_BOOKING_INSTRUCTION, type Appointment } from '@/services/agenda/agenda';
import { applyAgendaActions, dryStore, type Agenda } from '@/services/agenda/agenda-db';
import { KnowledgeService } from '@/services/whatsapp/knowledge';
import { historyForAI, salesStageHint, skipRepeatedEmoji, type HistoryRow } from '@/services/whatsapp/sales-flow';
import { buildDateTimeContext, isOptOut, isHumanRequest, toWhatsAppFormat, splitIntoBubbles, stripBotMarkers } from '@/services/whatsapp/rules';
import { HANDOFF_MESSAGES } from '@/lib/constants';
import { parseOptionList, formatBRL, type SaleMode } from '@/services/whatsapp/product-sheet';
import { scriptAsksCep } from '@/services/whatsapp/sale-mode';
import { ASK_OWNER_CONTEXT, bookingDetails, isBookingCall, isBookingScript, isQuoteSummary, ownerCallFrom, priceTalked, thinksOrderPlaced } from '@/services/whatsapp/ask-owner';
import { parseCoverageList, isCovered, extractCep, buildCepContext, hasCoverageRestriction, streetAlreadyAsked } from '@/services/logistics/coverage';
import { lookupCep, searchCepByAddress } from '@/services/logistics/cep';
import { pickCep, shouldLookupAddress, spokenAddressContext } from '@/services/logistics/spoken-address';
import {
    normalizeOrderData, missingOrderFields, claimsOrderConfirmed, ORDER_SUMMARY_MARKER, isFullSummary,
    isOrderSummary, confirmationState, orderGateContext, buyerContext, isChangeRequest, summaryProblems,
    summaryRetryInstruction, missingDataQuestion, lastOrderSummary, summaryFacts, variationComplete,
    FALSE_CONFIRMATION_INSTRUCTION, formatAddress, type OrderGateResult, type OrderData,
} from '@/services/orders/order-data';
import { detectCrisis, crisisContext } from '@/services/whatsapp/crisis';
import { takeDeliveryMarkers } from '@/services/delivery/delivery-chat';
import { audioContext, audioPreferenceFrom, hasLink, replyMode, sentCheckoutLink, stripLinks, unknownLinks, willReplyWithAudio, UNKNOWN_LINK_INSTRUCTION, type AudioPreference } from '@/services/whatsapp/reply-mode';

export interface SimMessage { from: 'cliente' | 'ia'; text: string }

export interface SimScenario {
    aiConfig: { bot_name?: string | null; system_prompt?: string | null; audio_enabled?: boolean | null };
    /** Ficha do produto + manual da campanha, do mesmo jeito que o atendimento junta. */
    campaignPrompt: string;
    /** Aviso de "parece que ela falou de outro produto" (detecção automática). */
    campaignNote?: string | null;
    saleMode: SaleMode;
    product: { delivery_cities?: string | null; sizes?: string | null; colors?: string | null } | null;
    checkoutLinks: string[];
    knowledge: { context: string; items: Array<{ id: string; name: string; media_type: string; media_url: string }> };
    catalogue: string;
    askOwnerOn: boolean;
    aiKey: string;
    /** Agenda ligada: mesmos horários livres do atendimento; no teste nada é gravado. */
    agenda?: Agenda | null;
}

export interface SimState { orderRegistered: boolean; /** Horários que o teste já "marcou". */ booked?: Appointment[] }

export interface SimNote { tone: 'info' | 'aviso' | 'venda'; text: string }

export interface SimReply {
    /** Balões que a cliente receberia. */
    bubbles: string[];
    media: { name: string; type: string; url: string } | null;
    /** O que entra no histórico da próxima mensagem (um item por balão, mais a mídia). */
    history: string[];
    notes: SimNote[];
    /** A IA pararia nesta conversa (uma pessoa assume). */
    paused: boolean;
    state: SimState;
}

const orderNote = (o: OrderData) => [
    o.nome && `Nome: ${o.nome}`,
    o.produto && `Produto: ${[o.produto, o.variacao].filter(Boolean).join(' — ')}`,
    o.quantidade && o.quantidade > 1 && `Quantidade: ${o.quantidade}`,
    o.valor_total && `Valor: ${formatBRL(o.valor_total)}`,
    formatAddress(o) && `Endereço: ${formatAddress(o)}`,
].filter(Boolean).join(' | ');

export async function simulateReply(s: SimScenario, history: SimMessage[], message: string, state: SimState): Promise<SimReply> {
    const textMessage = message.trim();
    const notes: SimNote[] = [];
    const now = new Date().toISOString();
    const rows: HistoryRow[] = [
        ...history.map(m => ({ content: m.text, from_me: m.from === 'ia', ai_generated: m.from === 'ia' ? true : null, created_at: now })),
        { content: textMessage, from_me: false, created_at: now },
    ];
    const fixed = (text: string, note: SimNote): SimReply => ({ bubbles: [text], media: null, history: [text], notes: [note], paused: true, state });

    if (isOptOut(textMessage)) return fixed(HANDOFF_MESSAGES.OPT_OUT, { tone: 'aviso', text: 'Ela pararia de mandar mensagens para esta pessoa e você seria avisado.' });
    if (isHumanRequest(textMessage)) return fixed(HANDOFF_MESSAGES.HUMAN_REQUEST, { tone: 'aviso', text: 'A IA passaria a conversa para você e pararia de responder. Você seria avisado.' });

    const crisis = detectCrisis(textMessage, { hasOrder: state.orderRegistered });
    const formattedHistory = historyForAI(rows);
    if (skipRepeatedEmoji(rows)) {
        return { bubbles: [], media: null, history: [], notes: [{ tone: 'info', text: 'Só emoji logo depois de uma resposta: a IA não repete a pergunta.' }], paused: false, state };
    }

    const { saleMode, aiConfig, campaignPrompt } = s;
    const ownWay = saleMode === 'livre';
    let ctx = buildDateTimeContext();

    const preference: AudioPreference | null = [...rows].reverse()
        .filter(r => !r.from_me)
        .map(r => audioPreferenceFrom(r.content || ''))
        .find(Boolean) || null;
    const willBeAudio = willReplyWithAudio({ audioEnabled: !!aiConfig.audio_enabled, customerSentAudio: false, preference });
    const audioNote = audioContext({ audioEnabled: !!aiConfig.audio_enabled, willBeAudio, preference, askedNow: audioPreferenceFrom(textMessage) });
    if (audioNote) ctx += `\n${audioNote}`;
    if (s.campaignNote) ctx += `\n${s.campaignNote}`;

    // ── CEP e área de entrega ──
    const productOptions = { sizes: parseOptionList(s.product?.sizes), colors: parseOptionList(s.product?.colors) };
    const coverageList = parseCoverageList(ownWay ? null : s.product?.delivery_cities ?? null);
    const usesCep = saleMode === 'entrega' || (ownWay && scriptAsksCep(aiConfig.system_prompt, campaignPrompt));
    let cepCovered = false;
    const recentCep = [...formattedHistory].reverse()
        .filter(m => m.role === 'user')
        .slice(0, 12)
        .map(m => extractCep(m.content))
        .find(Boolean) || null;
    let cepToCheck = recentCep;
    if (!recentCep && !state.orderRegistered && usesCep && shouldLookupAddress({
        deliverySale: true,
        alreadyBuyer: false,
        typedCep: false,
        lastUserMessage: textMessage,
        lastAssistantMessages: formattedHistory.filter(m => m.role === 'assistant').slice(-2).map(m => m.content),
    })) {
        const spoken = await AIService.extractSpokenAddress(formattedHistory, s.aiKey);
        let note = '';
        if (spoken && (spoken.rua || spoken.cidade || spoken.bairro)) {
            if (!spoken.cidade || !spoken.uf) note = spokenAddressContext({ status: 'no_city' });
            else if (!spoken.rua) note = spokenAddressContext({ status: 'no_street' });
            else {
                const found = await searchCepByAddress(spoken.uf, spoken.cidade, spoken.rua);
                if (found) {
                    const pick = pickCep(found, spoken);
                    note = spokenAddressContext(pick);
                    if (pick.status === 'found') cepToCheck = pick.address.cep.replace(/\D/g, '');
                }
            }
        }
        if (note) ctx += `\n${note}`;
    }
    if (cepToCheck && !state.orderRegistered && usesCep) {
        const lookup = await lookupCep(cepToCheck);
        const covered = lookup.status === 'ok' ? isCovered(coverageList, lookup.address.city, lookup.address.uf) : null;
        cepCovered = lookup.status === 'ok' && covered !== false;
        const streetAsked = lookup.status === 'ok' && streetAlreadyAsked(formattedHistory, lookup.address.street);
        const cepContext = buildCepContext(lookup, covered, coverageList, { ownWay, streetAsked });
        if (cepContext) ctx += `\n${cepContext}`;
        if (lookup.status === 'ok') {
            notes.push({
                tone: covered === false ? 'aviso' : 'info',
                text: `CEP conferido: ${lookup.address.city}/${lookup.address.uf}${covered === null ? '' : covered ? ', você entrega lá' : ', fora da sua área de entrega'}.`,
            });
        } else if (lookup.status === 'invalid') {
            notes.push({ tone: 'aviso', text: 'Esse CEP não existe nos Correios.' });
        }
    }

    if (cepCovered && saleMode === 'entrega' && !state.orderRegistered && (productOptions.sizes.length || productOptions.colors.length)) {
        const choices = [
            productOptions.sizes.length ? `o tamanho (${productOptions.sizes.join(', ')})` : null,
            productOptions.colors.length ? `a cor (${productOptions.colors.join(', ')})` : null,
        ].filter(Boolean).join(' e ');
        ctx += `\n[ANTES DO RESUMO] Confira no histórico se a cliente já escolheu ${choices}. Se ainda não escolheu, pergunte isso agora: é o próximo passo, antes do nome e do número da casa.`;
    }

    const stageHint = salesStageHint({ rows, hasCep: !!cepToCheck, saleMode, isBuyer: state.orderRegistered });
    if (stageHint) ctx += `\n${stageHint}`;

    // ── Trava do pedido, sem gravar nada ──
    const dryOrderGate = async (): Promise<OrderGateResult> => {
        const order = normalizeOrderData(await AIService.extractOrderData(formattedHistory, s.aiKey, { ownWay }));
        if (!order) return { status: 'error', reason: 'não consegui ler os dados do pedido na conversa' };
        order.cliente_confirmou = true;
        const summary = lastOrderSummary(formattedHistory, ownWay ? isFullSummary : isOrderSummary);
        if (summary) {
            const facts = summaryFacts(summary, productOptions);
            if (facts.variation && !variationComplete(order.variacao, productOptions)) order.variacao = facts.variation;
            if (facts.total) order.valor_total = facts.total;
        }
        const cepIssues: string[] = [];
        if (order.cep) {
            const found = await lookupCep(order.cep);
            if (found.status === 'invalid') cepIssues.push('CEP que exista nos Correios');
            else if (found.status === 'ok') {
                order.cidade = found.address.city;
                order.estado = found.address.uf;
                if (!order.bairro && found.address.neighborhood) order.bairro = found.address.neighborhood;
                if (!order.rua && found.address.street) order.rua = found.address.street;
                if (hasCoverageRestriction(coverageList) && isCovered(coverageList, order.cidade, order.estado) === false) {
                    cepIssues.push(`endereço na área de entrega (${order.cidade}/${order.estado} não é atendida)`);
                }
            }
        }
        const missing = [...new Set([...missingOrderFields(order, productOptions, { ownWay }), ...cepIssues])];
        return missing.length ? { status: 'missing', order, missing } : { status: 'created', order };
    };

    let gate: OrderGateResult | null = null;
    if (state.orderRegistered) {
        ctx += `\n${buyerContext(formattedHistory, isChangeRequest(textMessage), { ownWay })}`;
        if (isChangeRequest(textMessage)) notes.push({ tone: 'aviso', text: 'Você receberia um aviso: a cliente pediu mudança depois de confirmar.' });
    } else if (saleMode === 'entrega' || ownWay) {
        const confirmState = confirmationState(formattedHistory, { ownWay });
        if (confirmState === 'confirmed') gate = await dryOrderGate();
        const gateContext = orderGateContext(confirmState, gate, { ownWay });
        if (gateContext) ctx += `\n${gateContext}`;
    }
    if (s.askOwnerOn) ctx += `\n${ASK_OWNER_CONTEXT}`;
    const booked = state.booked || [];
    const agenda = s.agenda && !crisis
        ? { ...s.agenda, appointments: [...s.agenda.appointments, ...booked], upcoming: booked.filter(a => new Date(a.starts_at) > new Date()) }
        : null;
    if (agenda) ctx += `\n${agendaContext({ ...agenda, now: new Date() })}`;
    if (crisis) ctx += `\n${crisisContext(crisis)}`;

    // ── Resposta e conferências (iguais às do atendimento) ──
    const generate = (extra?: string) => AIService.generateResponse(
        formattedHistory, aiConfig, s.aiKey, s.knowledge.context, extra ? `${ctx}\n${extra}` : ctx,
        campaignPrompt, '', s.catalogue, null, { saleMode },
    );
    let reply = await generate();
    if (!reply) throw new Error('A IA não devolveu resposta.');

    const orderRegistered = state.orderRegistered || (gate !== null && gate.status !== 'missing' && gate.status !== 'blocked');
    const checkReply = (text: string) => ({
        problems: !orderRegistered && (ownWay ? isFullSummary(text) : isOrderSummary(text))
            ? summaryProblems(text, { ...productOptions, history: formattedHistory })
            : [],
        falseConfirm: !orderRegistered && claimsOrderConfirmed(text),
        falseBooking: !!agenda && !takeAgendaMarkers(text, new Date()).actions.length && claimsUnmarked(text, agenda.upcoming),
    });
    let check = checkReply(reply);
    if (check.problems.length || check.falseConfirm || check.falseBooking) {
        const fixes = [
            check.problems.length ? summaryRetryInstruction(check.problems) : null,
            check.falseConfirm ? FALSE_CONFIRMATION_INSTRUCTION : null,
            check.falseBooking ? FALSE_BOOKING_INSTRUCTION : null,
        ].filter(Boolean).join('\n');
        reply = (await generate(fixes)) || reply;
        check = checkReply(reply);
        if (check.problems.length || check.falseConfirm || check.falseBooking) {
            const fallback = check.problems.length
                ? missingDataQuestion(check.problems)
                : check.falseBooking ? BOOKING_FALLBACK_QUESTION
                    : gate?.status === 'missing' ? missingDataQuestion(gate.missing) : null;
            if (fallback) reply = fallback;
        }
        notes.push({ tone: 'info', text: 'O sistema corrigiu a resposta antes de mandar (faltava dado no resumo ou ela falou em pedido ou horário confirmado cedo demais).' });
    }

    if (saleMode === 'link') {
        const allowed = [campaignPrompt, s.knowledge.context, s.catalogue, aiConfig.system_prompt || ''];
        let invented = unknownLinks(reply, allowed);
        if (invented.length) {
            reply = (await generate(UNKNOWN_LINK_INSTRUCTION)) || reply;
            invented = unknownLinks(reply, allowed);
            if (invented.length) reply = stripLinks(reply, invented);
            notes.push({ tone: 'info', text: 'A IA escreveu um link que não está cadastrado; o sistema tirou antes de mandar.' });
        }
    }

    // Agenda: faz de conta que marcou (nada é gravado) e mostra o que aconteceria.
    let nextBooked = booked;
    let agendaDone = 0;
    if (agenda) {
        const taken = takeAgendaMarkers(reply, new Date());
        reply = taken.text;
        if (taken.actions.length) {
            const outcome = await applyAgendaActions(dryStore, agenda, taken.actions, { contactId: null, name: null, phone: 'teste' });
            nextBooked = agenda.upcoming;
            agendaDone = outcome.done.length;
            for (const change of outcome.done) notes.push({ tone: 'venda', text: `${CHANGE_TITLES[change.kind]}: ${changeDetails(change)}. No WhatsApp, iria para a tela Agenda e você receberia o aviso.` });
            if (outcome.failure) {
                reply = bookingFailedReply(outcome.failure.problem, outcome.failure.suggestions);
                notes.push({ tone: 'info', text: 'A IA escolheu um horário que não está livre; o sistema respondeu com os horários livres de verdade.' });
            }
        }
    }

    const marks = takeDeliveryMarkers(reply);
    const { item, cleanReply } = KnowledgeService.detectMediaTrigger(marks.text, s.knowledge.items);
    reply = stripBotMarkers(toWhatsAppFormat(cleanReply));

    const mode = replyMode({
        audioEnabled: !!aiConfig.audio_enabled,
        customerSentAudio: false,
        preference,
        isOrderSummary: isOrderSummary(reply),
        orderJustRegistered: gate?.status === 'created',
        hasLink: hasLink(reply),
    });
    if (mode === 'audio') notes.push({ tone: 'info', text: 'Essa resposta iria em áudio.' });
    if (mode === 'texto_e_audio') notes.push({ tone: 'info', text: 'Essa resposta iria por escrito e também em áudio.' });

    let paused = !!crisis;
    if (crisis) notes.push({ tone: 'aviso', text: `Alerta de crise (${crisis.reason}): você seria avisado na hora e a IA pararia depois desta resposta.` });

    const quoteReady = saleMode === 'orcamento' && isQuoteSummary(reply);
    if (quoteReady) notes.push({ tone: 'venda', text: 'Pedido de orçamento pronto: você receberia o aviso para mandar o preço.' });

    const rawCall = ownerCallFrom(marks, reply, { booking: !agenda && isBookingScript(s.aiConfig.system_prompt, s.campaignPrompt) });
    const call = rawCall?.kind === 'perguntar' && (quoteReady || (agendaDone > 0 && isBookingCall(rawCall.reason))) ? null : rawCall;
    const booking = call?.kind === 'perguntar' && isBookingCall(call.reason);
    if (call && !crisis && (call.kind === 'chamar' || s.askOwnerOn || booking)) {
        if (call.kind === 'chamar') {
            paused = true;
            notes.push({ tone: 'aviso', text: `Ela chamaria você e pararia nesta conversa. Motivo: ${call.reason}.` });
        } else if (booking) {
            notes.push({ tone: 'venda', text: `Você receberia um pedido de horário: ${bookingDetails(call.reason)}.` });
        } else {
            notes.push({ tone: 'aviso', text: `Você receberia um aviso com a pergunta: ${call.reason}.` });
        }
    }
    if (s.askOwnerOn && !state.orderRegistered && (saleMode === 'entrega' || ownWay) && gate?.status !== 'created'
        && thinksOrderPlaced(textMessage) && priceTalked(formattedHistory)) {
        notes.push({ tone: 'aviso', text: 'Você receberia um aviso: a cliente fala como quem já comprou, mas não há pedido.' });
    }

    if (gate?.status === 'created' && gate.order) notes.push({ tone: 'venda', text: `Aqui o pedido seria registrado. ${orderNote(gate.order)}` });
    if (gate?.status === 'missing') notes.push({ tone: 'info', text: `Ainda não vira pedido. Falta: ${gate.missing.join(', ')}.` });
    if (saleMode === 'link' && sentCheckoutLink(reply, s.checkoutLinks)) {
        notes.push({ tone: 'venda', text: 'Link de pagamento enviado: a cliente iria para "Proposta enviada" no CRM.' });
    }

    const media = item ? { name: String(item.name), type: String(item.media_type), url: String(item.media_url) } : null;
    if (media) notes.push({ tone: 'info', text: `Mandaria o arquivo "${media.name}".` });

    const bubbles = splitIntoBubbles(reply, ORDER_SUMMARY_MARKER).map(b => b.trim()).filter(Boolean);
    return {
        bubbles,
        media,
        history: item ? [...bubbles, `[MÍDIA ENVIADA: ${item.id} | ${item.name}]`] : bubbles,
        notes,
        paused,
        state: { orderRegistered: state.orderRegistered || gate?.status === 'created', booked: nextBooked },
    };
}

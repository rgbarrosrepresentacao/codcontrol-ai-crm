import crypto from 'crypto';
import { getSupabaseAdmin } from '@/lib/supabase-admin';
import { MessageService } from './messages';
import { GuardService } from './guard';
import { shouldPauseAI } from './rules';
import {
    describeStep, funnelSummaryFrom, INLINE_WAIT_SECONDS, linkMessage, nextStepId, stepCaption, stepContent,
    stepType, typingDelayMs, waitSeconds, type FlowEdge, type FlowStep,
} from './funnel-flow';

/** Pausa entre uma mensagem e a próxima. */
const GAP_MS = 1500;
/** Enquanto o motor está enviando, renova este prazo. Vencido = o servidor caiu no meio. */
const LEASE_MS = 5 * 60_000;

const sleep = (ms: number) => new Promise(r => setTimeout(r, ms));
const lease = () => new Date(Date.now() + LEASE_MS).toISOString();
const later = (ms: number) => new Date(Date.now() + ms).toISOString();

interface Sent {
    type: 'text' | 'image' | 'video' | 'audio';
    content: string;
    success: boolean;
    messageId?: string;
    /** Arquivo do áudio (o chat mostra o player; a IA lê o texto). */
    audioUrl?: string;
}

interface WaitingContact {
    id: string;
    user_id: string;
    instance_id: string | null;
    whatsapp_id: string;
    ai_tag: string | null;
    current_funnel_id: string | null;
    funnel_current_node_id: string | null;
    funnel_lock_until: string;
}

export class FunnelService {
    /** O motor está enviando agora? (senão, "EM_ANDAMENTO" ficou de um servidor reiniciado) */
    static engineAlive(lockUntil: string | null | undefined): boolean {
        return !!lockUntil && new Date(lockUntil).getTime() > Date.now();
    }

    static leaseUntil = lease;

    static async load(funnelId: string): Promise<{ steps: FlowStep[]; edges: FlowEdge[] }> {
        const supabase = getSupabaseAdmin();
        const [{ data: steps, error: stepsErr }, { data: edges, error: edgesErr }] = await Promise.all([
            supabase.from('funnel_steps').select('*').eq('funnel_id', funnelId).order('order_index', { ascending: true }),
            supabase.from('funnel_edges').select('source_node_id, target_node_id, source_handle').eq('funnel_id', funnelId),
        ]);
        if (stepsErr || edgesErr) throw new Error(stepsErr?.message || edgesErr?.message);
        return { steps: (steps || []) as FlowStep[], edges: (edges || []) as FlowEdge[] };
    }

    static async getNextNodeId(funnelId: string, currentNodeId: string, handle: string = 'default'): Promise<string | null> {
        const { steps, edges } = await this.load(funnelId);
        return nextStepId(steps, edges, currentNodeId, handle);
    }

    /**
     * Executa o funil a partir de um bloco, até terminar, esperar a cliente ou agendar uma espera.
     */
    static async execute(
        funnelId: string,
        startNodeId: string,
        instanceId: string,
        remoteJid: string,
        contactId: string,
        userId: string,
        useHandle: string = 'default'
    ): Promise<void> {
        const supabase = getSupabaseAdmin();
        let currentNodeId: string | null = startNodeId;
        let handle = useHandle;
        let conversationId: string | null | undefined = undefined; // carregado na 1ª mensagem enviada
        let initialTag: string | null | undefined = undefined;
        let stopped = false;
        const lastBefore = await this.lastClientMessage(contactId);

        console.log(`[FUNNEL_ENGINE] 🚀 Funil ${funnelId} a partir de ${startNodeId} (${handle})`);

        try {
            const { steps, edges } = await this.load(funnelId);
            const byId = new Map(steps.map(s => [s.id, s]));
            const goNext = async (fromId: string, via = 'default') => {
                const next = nextStepId(steps, edges, fromId, via);
                if (!next || next === fromId) { await this.finalize(contactId); return null; }
                return next;
            };

            for (let guard = 0; currentNodeId && guard < 200; guard++) {
                const { data: contact } = await supabase
                    .from('contacts')
                    .select('is_funnel_active, ai_tag')
                    .eq('id', contactId)
                    .single();
                if (initialTag === undefined) initialTag = contact?.ai_tag ?? null;
                // Parado por fora: atendente, "sair", IA pausada ou a cliente acabou de comprar.
                const bought = contact?.ai_tag === 'COMPRADOR' && initialTag !== 'COMPRADOR';
                if (!contact || contact.is_funnel_active === false || shouldPauseAI(contact.ai_tag) || bought) {
                    console.log('[FUNNEL_ENGINE] 🛑 Funil parado para este contato.');
                    if (bought) await this.finalize(contactId);
                    stopped = true;
                    break;
                }

                const node = byId.get(currentNodeId);
                if (!node) { console.error(`[FUNNEL_ENGINE] ❌ Bloco não encontrado: ${currentNodeId}`); await this.finalize(contactId); break; }
                const type = stepType(node);

                if (type === 'start' || (type === 'condition' && handle !== 'default')) {
                    currentNodeId = await goNext(node.id, handle);
                    handle = 'default';
                    continue;
                }
                if (type === 'condition') { await this.pause(contactId, node.id); break; }
                if (type === 'delay') {
                    const seconds = waitSeconds(node);
                    if (seconds > INLINE_WAIT_SECONDS) {
                        await this.schedule(contactId, node.id, seconds * 1000);
                        console.log(`[FUNNEL_ENGINE] ⏳ Espera de ${seconds}s agendada.`);
                        break;
                    }
                    await this.hold(contactId, node.id);
                    await sleep(seconds * 1000);
                    currentNodeId = await goNext(node.id);
                    continue;
                }

                await this.hold(contactId, node.id);
                try {
                    await supabase.from('funnel_execution_logs').insert({
                        user_id: userId,
                        contact_id: contactId,
                        funnel_id: funnelId,
                        node_id: node.id,
                        node_type: type,
                        action_executed: describeStep(node)
                    });
                    const sent = await this.sendStep(node, instanceId, remoteJid);
                    if (sent) {
                        if (conversationId === undefined) {
                            const { data: conv } = await supabase
                                .from('conversations')
                                .select('id')
                                .eq('user_id', userId)
                                .eq('contact_id', contactId)
                                .maybeSingle();
                            conversationId = conv?.id || null;
                        }
                        await this.persistSent(sent, { userId, contactId, instanceId, conversationId: conversationId ?? null });
                    }
                } catch (execErr) {
                    console.error(`[FUNNEL_ENGINE] ❌ Erro ao executar bloco ${node.id}:`, execErr);
                }

                if (type === 'end') { await this.finalize(contactId); break; }
                if (node.wait_for_reply === true) { await this.pause(contactId, node.id); break; }
                currentNodeId = await goNext(node.id);
                if (currentNodeId) await sleep(GAP_MS);
            }
        } catch (fatalErr) {
            console.error('[FUNNEL_ENGINE] 💀 Erro fatal:', fatalErr);
            await this.finalize(contactId);
        }

        if (!stopped) await this.replayIncoming(contactId, instanceId, remoteJid, lastBefore);
    }

    // ── Estado do funil no contato (nunca passa por cima de um funil já parado) ──

    private static async setState(contactId: string, values: Record<string, unknown>): Promise<void> {
        const { error } = await getSupabaseAdmin().from('contacts').update(values).eq('id', contactId).eq('is_funnel_active', true);
        if (error) console.error('[FUNNEL_ENGINE] Não consegui gravar o estado do funil:', error.message);
    }

    private static hold(contactId: string, nodeId: string) {
        return this.setState(contactId, { funnel_current_node_id: nodeId, funnel_status: 'EM_ANDAMENTO', funnel_lock_until: lease() });
    }

    private static pause(contactId: string, nodeId: string) {
        return this.setState(contactId, { funnel_current_node_id: nodeId, funnel_status: 'PAUSADO', funnel_lock_until: null });
    }

    private static schedule(contactId: string, nodeId: string, ms: number) {
        return this.setState(contactId, { funnel_current_node_id: nodeId, funnel_status: 'ESPERANDO', funnel_lock_until: later(ms) });
    }

    static async finalize(contactId: string): Promise<void> {
        await this.setState(contactId, { funnel_status: 'FINALIZADO', is_funnel_active: false, funnel_lock_until: null });
    }

    // ── Envio ──

    private static async sendStep(node: FlowStep, instanceId: string, remoteJid: string): Promise<Sent | null> {
        const content = stepContent(node);
        const caption = stepCaption(node);
        const type = stepType(node);
        const result = (kind: Sent['type'], text: string, r: { success?: boolean; messageId?: string } | null): Sent =>
            ({ type: kind, content: text, success: !!r?.success, messageId: r?.messageId });

        switch (type) {
            case 'text':
            case 'end':
            case 'action': {
                const text = type === 'action' ? linkMessage(node) : content;
                if (!text) return null;
                await MessageService.showTyping(instanceId, remoteJid, typingDelayMs(text));
                return result('text', text, await MessageService.send(instanceId, remoteJid, text));
            }
            case 'audio': {
                if (!content) return null;
                const seconds = Number(node.node_data?.duration_seconds) || undefined;
                const r = await MessageService.sendVoice(instanceId, remoteJid, content, seconds);
                return { ...result('audio', describeStep(node), r), audioUrl: content };
            }
            case 'image':
            case 'video': {
                if (!content) return null;
                try {
                    return result(type, content, await MessageService.sendMedia(instanceId, remoteJid, content, type, caption));
                } catch (err) {
                    console.error(`[FUNNEL_ENGINE] Falha ao enviar ${type}:`, err instanceof Error ? err.message : err);
                    return result(type, content, null);
                }
            }
            default:
                return null;
        }
    }

    /**
     * B10: grava no histórico (messages) o que o funil enviou, para o chat do CRM
     * e para a IA saberem o que o cliente já recebeu. Falhas aqui nunca param o funil.
     */
    private static async persistSent(
        sent: Sent,
        ctx: { userId: string; contactId: string; instanceId: string; conversationId: string | null }
    ): Promise<void> {
        if (!ctx.conversationId) return;
        try {
            await getSupabaseAdmin().from('messages').insert({
                user_id: ctx.userId,
                conversation_id: ctx.conversationId,
                instance_id: ctx.instanceId,
                contact_id: ctx.contactId,
                from_me: true,
                content: sent.content,
                type: sent.type,
                status: sent.success ? 'sent' : 'failed',
                ai_generated: true,
                message_id: sent.messageId,
                payload: sent.audioUrl ? { audioUrl: sent.audioUrl } : undefined
            });
        } catch (err) {
            console.error('[FUNNEL_ENGINE] Falha ao gravar mensagem do funil no histórico:', err);
        }
    }

    // ── Cliente que escreveu enquanto o funil enviava ──

    private static async lastClientMessage(contactId: string): Promise<{ message_id: string | null; created_at: string } | null> {
        const { data } = await getSupabaseAdmin()
            .from('messages')
            .select('message_id, created_at')
            .eq('contact_id', contactId)
            .eq('from_me', false)
            .order('created_at', { ascending: false })
            .limit(1)
            .maybeSingle();
        return data ?? null;
    }

    /**
     * O que a cliente escreveu no meio do envio volta para a fila (uma vez), para a IA
     * responder agora que o funil parou.
     */
    private static async replayIncoming(contactId: string, instanceId: string, remoteJid: string, before: { created_at: string } | null): Promise<void> {
        try {
            const supabase = getSupabaseAdmin();
            let query = supabase.from('messages').select('message_id, content')
                .eq('contact_id', contactId).eq('from_me', false);
            if (before) query = query.gt('created_at', before.created_at);
            const { data: incoming } = await query.order('created_at', { ascending: false }).limit(before ? 10 : 1);
            const last = incoming?.[0];
            if (!last?.message_id) return;
            const text = [...incoming!].reverse().map(m => m.content || '').filter(Boolean).join('\n');
            const { data: contact } = await supabase.from('contacts').select('funnel_status, ai_tag').eq('id', contactId).maybeSingle();
            if (!contact || contact.funnel_status === 'TRANSBORDADO' || shouldPauseAI(contact.ai_tag)) return;
            const { data: instance } = await supabase.from('whatsapp_instances').select('instance_name, provider_type').eq('id', instanceId).maybeSingle();
            if (!instance) return;
            const provider = instance.provider_type === 'META' ? 'meta' : 'evolution';
            const { error } = await supabase.from('webhook_jobs').insert({
                correlation_id: crypto.randomUUID(),
                provider,
                instance_name: instance.instance_name,
                event_type: 'messages.upsert',
                provider_event_id: `funnel-replay:${last.message_id}`,
                payload: {
                    event: 'messages.upsert',
                    instance: instance.instance_name,
                    provider: provider === 'meta' ? 'meta' : undefined,
                    duringFunnel: true,
                    data: { key: { fromMe: false, remoteJid, id: last.message_id }, message: { conversation: text } },
                },
                status: 'pending',
                attempts: 1, // já foi gravada: o processamento trata como nova tentativa
            });
            if (error) { if (error.code !== '23505') console.error('[FUNNEL_ENGINE] Não consegui reenfileirar a mensagem:', error.message); return; }
            const origin = `http://127.0.0.1:${process.env.PORT || 3000}`;
            fetch(`${origin}/api/cron/webhook-jobs`, { headers: { Authorization: `Bearer ${process.env.CRON_SECRET}` } }).catch(() => { /* o cron pega em 1 min */ });
        } catch (err) {
            console.error('[FUNNEL_ENGINE] Falha ao conferir mensagens do meio do funil:', err);
        }
    }

    // ── Retomadas ──

    /**
     * Depois que a IA respondeu uma dúvida, o funil continua (se a cliente não escreveu de novo).
     */
    static async resumeAfterAnswer(params: {
        funnelId: string; pausedNodeId: string; nextNodeId: string; instanceId: string;
        remoteJid: string; contactId: string; userId: string; handledKey: string;
    }): Promise<void> {
        await sleep(4000);
        const supabase = getSupabaseAdmin();
        const { data: claimed } = await supabase
            .from('contacts')
            .update({ funnel_status: 'EM_ANDAMENTO', funnel_lock_until: lease() })
            .eq('id', params.contactId)
            .eq('funnel_status', 'PAUSADO')
            .eq('funnel_current_node_id', params.pausedNodeId)
            .eq('last_message_id', `HANDLED_${params.handledKey}`)
            .eq('is_funnel_active', true)
            .select('id');
        if (!claimed?.length) return;
        await this.execute(params.funnelId, params.nextNodeId, params.instanceId, params.remoteJid, params.contactId, params.userId);
    }

    /**
     * Cron: continua os funis cujo bloco "Espera" venceu.
     */
    static async resumeDueWaits(limit = 25): Promise<{ resumed: number; postponed: number; cancelled: number }> {
        const supabase = getSupabaseAdmin();
        const counts = { resumed: 0, postponed: 0, cancelled: 0 };
        const { data: due, error } = await supabase
            .from('contacts')
            .select('id, user_id, instance_id, whatsapp_id, ai_tag, current_funnel_id, funnel_current_node_id, funnel_lock_until')
            .eq('funnel_status', 'ESPERANDO')
            .eq('is_funnel_active', true)
            .lte('funnel_lock_until', new Date().toISOString())
            .order('funnel_lock_until', { ascending: true })
            .limit(limit);
        if (error) throw new Error(error.message);

        for (const contact of (due || []) as WaitingContact[]) {
            // Trava: só um processo pega cada espera.
            const { data: claimed } = await supabase
                .from('contacts')
                .update({ funnel_status: 'EM_ANDAMENTO', funnel_lock_until: lease() })
                .eq('id', contact.id)
                .eq('funnel_status', 'ESPERANDO')
                .eq('funnel_lock_until', contact.funnel_lock_until)
                .select('id');
            if (!claimed?.length) continue;

            try {
                const decision = await this.canResume(contact);
                if (decision.action === 'later') {
                    await this.schedule(contact.id, contact.funnel_current_node_id!, decision.minutes * 60_000);
                    counts.postponed++;
                    continue;
                }
                if (decision.action === 'cancel') {
                    console.log(`[FUNNEL_WAIT] Funil encerrado para ${contact.id}: ${decision.reason}`);
                    await this.finalize(contact.id);
                    counts.cancelled++;
                    continue;
                }
                const next = await this.getNextNodeId(contact.current_funnel_id!, contact.funnel_current_node_id!);
                if (!next) { await this.finalize(contact.id); counts.cancelled++; continue; }
                void this.execute(contact.current_funnel_id!, next, contact.instance_id!, contact.whatsapp_id, contact.id, contact.user_id)
                    .catch(err => console.error('[FUNNEL_WAIT] Erro ao continuar o funil:', err));
                counts.resumed++;
            } catch (err) {
                console.error(`[FUNNEL_WAIT] Falha ao continuar o funil de ${contact.id}:`, err);
                await this.schedule(contact.id, contact.funnel_current_node_id!, 5 * 60_000);
                counts.postponed++;
            }
        }
        return counts;
    }

    /** Ao fim de uma espera: ainda faz sentido mandar o resto? */
    private static async canResume(contact: WaitingContact): Promise<
        { action: 'go' } | { action: 'later'; minutes: number } | { action: 'cancel'; reason: string }
    > {
        const supabase = getSupabaseAdmin();
        const cancel = (reason: string) => ({ action: 'cancel' as const, reason });
        if (!contact.instance_id || !contact.current_funnel_id || !contact.funnel_current_node_id) return cancel('dados incompletos');
        if (shouldPauseAI(contact.ai_tag) || contact.ai_tag === 'COMPRADOR' || contact.ai_tag === 'FECHADO') return cancel(`etiqueta ${contact.ai_tag}`);

        const [{ data: funnel }, { data: instance }, { data: profile }, { data: aiConfig }] = await Promise.all([
            supabase.from('funnels').select('is_active').eq('id', contact.current_funnel_id).maybeSingle(),
            supabase.from('whatsapp_instances').select('provider_type').eq('id', contact.instance_id).maybeSingle(),
            supabase.from('profiles').select('*').eq('id', contact.user_id).maybeSingle(),
            supabase.from('ai_configurations').select('is_active').eq('user_id', contact.user_id)
                .or(`instance_id.eq.${contact.instance_id},instance_id.is.null`)
                .order('instance_id', { ascending: false, nullsFirst: false })
                .order('created_at', { ascending: false }).limit(1).maybeSingle(),
        ]);
        if (!funnel?.is_active) return cancel('funil desligado');
        if (!instance) return cancel('número removido');
        if (!profile || !GuardService.checkAccess(profile).hasAccess) return cancel('conta sem acesso');
        if (!aiConfig?.is_active) return cancel('IA desligada');

        const weekAgo = new Date(Date.now() - 7 * 86_400_000).toISOString();
        const { data: orders } = await supabase.from('orders').select('id')
            .eq('contact_id', contact.id).neq('status', 'cancelado').gte('created_at', weekAgo).limit(1);
        if (orders?.length) return cancel('já fez um pedido');

        const { data: recent } = await supabase.from('messages').select('from_me, ai_generated, created_at')
            .eq('contact_id', contact.id).order('created_at', { ascending: false }).limit(30);
        const age = (iso: string) => (Date.now() - new Date(iso).getTime()) / 60_000;
        // O dono está atendendo: espera. A cliente está conversando agora: espera um pouco.
        if (recent?.some(m => m.from_me && m.ai_generated === false && age(m.created_at) < 10)) return { action: 'later', minutes: 10 };
        const lastClient = recent?.find(m => !m.from_me);
        if (lastClient && age(lastClient.created_at) < 3) return { action: 'later', minutes: 3 };
        // Número oficial: a Meta só deixa mandar mensagem livre até 24 h depois da cliente escrever.
        if (instance.provider_type === 'META' && (!lastClient || age(lastClient.created_at) > 23.9 * 60)) return cancel('passou das 24 h da Meta');
        return { action: 'go' };
    }

    /**
     * Resumo comercial para a IA
     */
    static async getFunnelSummary(funnelId: string, contactId: string): Promise<string | null> {
        const supabase = getSupabaseAdmin();
        try {
            const { data: logs } = await supabase
                .from('funnel_execution_logs')
                .select('node_type, action_executed, customer_response')
                .eq('contact_id', contactId)
                .eq('funnel_id', funnelId)
                .order('created_at', { ascending: true })
                .limit(30);
            return funnelSummaryFrom(logs || []);
        } catch {
            return null;
        }
    }

    /**
     * "Testar no meu WhatsApp": manda o funil inteiro para o número do dono, sem esperar
     * respostas (esperas de até 3 s; nas perguntas Sim/Não, segue o "Sim").
     */
    static async sendTest(funnelId: string, instanceId: string, remoteJid: string): Promise<{ sent: number; failed: number }> {
        const { steps, edges } = await this.load(funnelId);
        const byId = new Map(steps.map(s => [s.id, s]));
        const counts = { sent: 0, failed: 0 };
        let currentId: string | null = steps.find(s => stepType(s) === 'start')?.id ?? steps[0]?.id ?? null;
        const seen = new Set<string>();
        while (currentId && !seen.has(currentId)) {
            seen.add(currentId);
            const node = byId.get(currentId);
            if (!node) break;
            const type = stepType(node);
            if (type === 'delay') await sleep(Math.min(waitSeconds(node), 3) * 1000);
            else if (type !== 'start' && type !== 'condition') {
                const result = await this.sendStep(node, instanceId, remoteJid);
                if (result?.success) counts.sent++;
                else if (result) counts.failed++;
                if (type === 'end' || counts.failed >= 2) break;
                await sleep(GAP_MS);
            }
            currentId = nextStepId(steps, edges, currentId, type === 'condition' ? 'yes' : 'default');
        }
        return counts;
    }
}

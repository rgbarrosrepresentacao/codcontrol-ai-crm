/**
 * Sócio no WhatsApp — atende o DONO da conta quando ele escreve do WhatsApp de
 * avisos (Configurações) para o número da própria IA. Cada conta tem o seu:
 * só o número de avisos da conta dona daquele WhatsApp é reconhecido, e todas
 * as consultas e ações ficam presas a essa conta.
 *
 * Consultas respondem na hora. Ações viram uma proposta "Posso? Responda OK"
 * que vale 10 minutos; só o OK do dono faz a ação. Tudo fica no mesmo
 * registro do Conectar Claude, marcado como "Sócio no WhatsApp".
 */
import { getSupabaseAdmin } from '@/lib/supabase-admin';
import { chatCompletion } from '@/lib/openai-chat';
import { MessageService } from '@/services/whatsapp/messages';
import { ToolInputError, type McpContext } from '@/services/mcp/protocol';
import {
    HELP_TEXT, MAX_ROUNDS, PENDING_MINUTES, isCancelReply, isHelp, isOkReply, isOwnerPhone, pendingValid,
    systemPrompt, toOpenAiTool, trimHistory, whatsappText, type HistoryItem, type PendingAction,
} from './rules';
import { SOCIO_ACTION_TOOLS, SOCIO_READ_TOOLS, describeAction, findSocioTool } from './tools';

const db = () => getSupabaseAdmin();
const VIA = 'Sócio no WhatsApp';

/**
 * Esta mensagem é do dono falando com o Sócio? Só olha o banco quando o
 * telefone bate com o WhatsApp de avisos (clientes comuns não custam nada).
 */
export async function isSocioMessage(profile: { id: string; notification_whatsapp?: string | null }, remoteJid: string): Promise<boolean> {
    if (!isOwnerPhone(profile.notification_whatsapp, remoteJid)) return false;
    const { data, error } = await db().from('owner_watch_settings').select('socio_on').eq('user_id', profile.id).maybeSingle();
    if (error) {
        console.warn(`[SOCIO] Não deu para ler se o Sócio está ligado (${error.message}). Segue como cliente.`);
        return false;
    }
    return data?.socio_on === true;
}

interface SessionRow { history: HistoryItem[]; pending: PendingAction | null; pending_expires_at: string | null }

async function loadSession(userId: string): Promise<SessionRow> {
    const { data } = await db().from('socio_sessions').select('history, pending, pending_expires_at').eq('user_id', userId).maybeSingle();
    return {
        history: Array.isArray(data?.history) ? trimHistory(data.history as HistoryItem[]) : [],
        pending: (data?.pending as PendingAction | null) ?? null,
        pending_expires_at: (data?.pending_expires_at as string | null) ?? null,
    };
}

async function saveSession(userId: string, history: HistoryItem[], pending: PendingAction | null): Promise<void> {
    const { error } = await db().from('socio_sessions').upsert({
        user_id: userId,
        history: trimHistory(history),
        pending,
        pending_expires_at: pending ? new Date(Date.now() + PENDING_MINUTES * 60_000).toISOString() : null,
        updated_at: new Date().toISOString(),
    }, { onConflict: 'user_id' });
    if (error) console.error('[SOCIO] Falha ao guardar a conversa:', error.message);
}

const ctxFor = (userId: string): McpContext => ({ userId, connectionId: null, accessLevel: 'total', via: VIA });
const clip = (s: string, n: number) => (s.length > n ? `${s.slice(0, n)}\n…(cortado)` : s);

/** Faz a ação que esperava o OK. */
async function runPending(userId: string, pending: PendingAction): Promise<string> {
    const found = findSocioTool(pending.tool);
    if (!found?.action) return 'Não consegui fazer: ação desconhecida.';
    const args = pending.tool === 'enviar_mensagem' ? { ...pending.args, confirmado: true } : pending.args;
    try {
        const result = await found.tool.run(args, ctxFor(userId));
        return result.replace(/use pausar_ia_conversa com acao "devolver"/g, 'me peça "devolve para a IA"');
    } catch (err) {
        if (err instanceof ToolInputError) return `Não deu para fazer: ${err.message}`;
        console.error('[SOCIO] Falha na ação:', err instanceof Error ? err.message : err);
        return 'Deu um erro e a ação não foi feita. Tente de novo daqui a pouco.';
    }
}

interface BrainResult { reply: string; pending: PendingAction | null }

/** Conversa com o modelo: consulta o que precisar e, se for ação, devolve a proposta. */
async function think(userId: string, aiKey: string, history: HistoryItem[], text: string): Promise<BrainResult> {
    const tools = [...SOCIO_READ_TOOLS, ...SOCIO_ACTION_TOOLS].map(toOpenAiTool);
    const messages: Array<Record<string, unknown>> = [
        { role: 'system', content: systemPrompt() },
        ...history.map(h => ({ role: h.role, content: h.content })),
        { role: 'user', content: text },
    ];
    const ctx = ctxFor(userId);

    for (let round = 0; round < MAX_ROUNDS; round++) {
        const res = await chatCompletion(aiKey, { messages, tools, maxTokens: 900 }, 45_000);
        if (!res.ok) {
            const body = (await res.text()).slice(0, 200);
            console.error(`[SOCIO] OpenAI recusou (${res.status}): ${body}`);
            return { reply: res.status === 401 || res.status === 429 ? 'Estou sem créditos de IA agora. Confira em Créditos de IA no CRM.' : 'Não consegui pensar agora. Tente de novo daqui a pouco.', pending: null };
        }
        const json = await res.json() as { choices?: Array<{ message?: { content?: string | null; tool_calls?: Array<{ id: string; function: { name: string; arguments: string } }> } }> };
        const msg = json.choices?.[0]?.message;
        const calls = msg?.tool_calls || [];
        if (!calls.length) return { reply: whatsappText(msg?.content || 'Não entendi. Mande "ajuda" para ver o que eu faço.'), pending: null };

        messages.push({ role: 'assistant', content: msg?.content ?? null, tool_calls: calls });
        for (const call of calls) {
            const found = findSocioTool(call.function.name);
            let args: Record<string, unknown> = {};
            try { args = JSON.parse(call.function.arguments || '{}'); } catch { /* argumentos quebrados viram {} */ }
            let output: string;
            if (!found) {
                output = 'Essa ferramenta não existe.';
            } else if (found.action) {
                try {
                    delete args.confirmado;
                    const description = await describeAction(userId, call.function.name, args);
                    // Ação: para aqui e pede o OK do dono.
                    return {
                        reply: `${description}\n\n*Posso fazer?* Responda *OK* (vale por ${PENDING_MINUTES} minutos) ou *não*.`,
                        pending: { tool: call.function.name, args, description },
                    };
                } catch (err) {
                    output = err instanceof ToolInputError ? `Erro: ${err.message}` : 'Erro ao conferir a ação.';
                }
            } else {
                try {
                    output = clip(await found.tool.run(args, ctx), 6000);
                } catch (err) {
                    output = err instanceof ToolInputError ? `Erro: ${err.message}` : 'Erro ao buscar os dados.';
                    if (!(err instanceof ToolInputError)) console.error(`[SOCIO] Falha em ${call.function.name}:`, err instanceof Error ? err.message : err);
                }
            }
            messages.push({ role: 'tool', tool_call_id: call.id, content: output });
        }
    }
    return { reply: 'Esse pedido ficou grande demais para mim. Pode dividir em partes?', pending: null };
}

/**
 * Responde o dono. Nunca lança erro (o atendimento das clientes não pode cair por causa do Sócio).
 */
export async function handleSocioMessage(p: {
    userId: string; instanceId: string; remoteJid: string; text: string; aiKey: string | null; correlationId: string;
}): Promise<void> {
    const send = async (reply: string) => {
        const r = await MessageService.send(p.instanceId, p.remoteJid, reply);
        if (!r.success) console.error(`[SOCIO] [${p.correlationId}] Resposta não saiu: ${r.error}`);
    };
    try {
        const text = (p.text || '').trim();
        console.log(`[SOCIO] [${p.correlationId}] Dono da conta ${p.userId.slice(0, 8)} falou com o Sócio.`);
        if (!text) return send('Por enquanto eu entendo só texto e áudio. 🙂');
        if (isHelp(text)) return send(HELP_TEXT);

        const session = await loadSession(p.userId);
        const pending = session.pending && pendingValid(session.pending_expires_at) ? session.pending : null;

        if (pending && isOkReply(text)) {
            const result = await runPending(p.userId, pending);
            console.log(`[SOCIO] [${p.correlationId}] OK do dono: ${pending.tool} feito.`);
            await saveSession(p.userId, [...session.history, { role: 'user', content: text }, { role: 'assistant', content: result }], null);
            return send(result);
        }
        if (pending && isCancelReply(text)) {
            const reply = 'Certo, não fiz nada. 👍';
            await saveSession(p.userId, [...session.history, { role: 'user', content: text }, { role: 'assistant', content: reply }], null);
            return send(reply);
        }
        if (!pending && session.pending && isOkReply(text)) {
            const reply = 'Esse OK chegou depois dos 10 minutos, então não fiz nada. Me peça de novo que eu confirmo.';
            await saveSession(p.userId, [...session.history, { role: 'user', content: text }, { role: 'assistant', content: reply }], null);
            return send(reply);
        }

        if (!p.aiKey) return send('Estou sem créditos de IA agora. Confira em Créditos de IA no CRM. (Mande "ajuda" para ver o que eu faço.)');
        const { reply, pending: next } = await think(p.userId, p.aiKey, session.history, text);
        if (next) console.log(`[SOCIO] [${p.correlationId}] Ação proposta, esperando OK: ${next.tool}.`);
        await saveSession(p.userId, [...session.history, { role: 'user', content: text }, { role: 'assistant', content: reply }], next);
        return send(reply);
    } catch (err) {
        console.error(`[SOCIO] [${p.correlationId}] Erro:`, err instanceof Error ? err.message : err);
        await send('Deu um erro aqui. Tente de novo daqui a pouco.').catch(() => {});
    }
}

/**
 * Ferramentas do dia a dia: resumo de vendas, conversas, pedidos, pausar a IA,
 * mandar mensagem para UM cliente, ligar/desligar a IA e o Conhecimento.
 * Sempre filtrado pela conta dona do link. Nada aqui apaga dados, mostra chaves
 * de API ou faz disparo em massa.
 */
import { z } from 'zod';
import { sendDeliveredPurchase } from '@/services/ads/meta-ads';
import { getSupabaseAdmin } from '@/lib/supabase-admin';
import { formatBRL } from '@/services/whatsapp/product-sheet';
import { isInstanceOnline } from '@/lib/dashboard-metrics';
import { sendManualText } from '@/services/chat/manual-send';
import { ToolInputError, type McpTool } from './protocol';
import { McpConnectionService } from './connections';
import { toInputSchema, parseArgs, maskPhone } from './tools';

const ID = z.string().regex(/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i, 'id inválido');
type Row = Record<string, unknown>;
const db = () => getSupabaseAdmin();

export const ORDER_STATUSES = ['lancar', 'lancado', 'entregue', 'frustrado', 'aguardando_pagamento', 'pago', 'cancelado'] as const;
const ORDER_STATUS_LABEL: Record<string, string> = {
    lancar: 'a lançar na Logzz', lancado: 'lançado', entregue: 'entregue', frustrado: 'frustrado', aguardando_pagamento: 'aguardando pagamento (link)', pago: 'pago (link)', cancelado: 'cancelado',
};

/** Limite de mensagens que o Claude manda por hora (proteção contra disparo em massa). */
export const MAX_MESSAGES_PER_HOUR = 20;

const TAG_LABEL: Record<string, string> = {
    HUMANO: 'IA pausada (com você)',
    PEDIDO_FECHADO: 'pedido fechado (IA pausada)',
    OPT_OUT: 'pediu para não receber mensagens',
    ATENCAO: 'precisa de atenção',
    SEM_COBERTURA: 'fora da área de entrega',
};
export const tagLabel = (tag: unknown) => (tag ? TAG_LABEL[String(tag)] || String(tag) : 'IA atendendo');

// ── Datas (horário de Brasília, sem horário de verão) ─────────────────────

const SP_OFFSET = '-03:00';

/** Início do período em ISO: hoje = meia-noite de hoje em Brasília. */
export function periodStart(periodo: 'hoje' | '7dias' | '30dias', now = new Date()): string {
    const today = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Sao_Paulo', year: 'numeric', month: '2-digit', day: '2-digit' }).format(now);
    const start = new Date(`${today}T00:00:00${SP_OFFSET}`);
    const days = periodo === 'hoje' ? 0 : periodo === '7dias' ? 6 : 29;
    start.setUTCDate(start.getUTCDate() - days);
    return start.toISOString();
}

export const fmtWhen = (iso: unknown) => (iso
    ? new Date(String(iso)).toLocaleString('pt-BR', { timeZone: 'America/Sao_Paulo', day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' })
    : '—');

const clip = (s: unknown, n: number) => {
    const t = String(s ?? '').replace(/\s+/g, ' ').trim();
    return t.length > n ? `${t.slice(0, n - 1)}…` : t;
};

const contactName = (c: Row | null | undefined) => String(c?.name || c?.push_name || 'sem nome');

async function ownedContact(userId: string, id: string): Promise<Row | null> {
    const { data } = await db().from('contacts').select('id, name, push_name, phone, ai_tag, instance_id, active_campaign_id, origin_source, last_message_at').eq('id', id).eq('user_id', userId).maybeSingle();
    return (data as Row | null) ?? null;
}

// ── Esquemas ───────────────────────────────────────────────────────────────

const emptySchema = z.object({}).strict();

export const resumoSchema = z.object({
    periodo: z.enum(['hoje', '7dias', '30dias']).optional().describe('Período do resumo (padrão: hoje).'),
}).strict();

export const listarConversasSchema = z.object({
    filtro: z.enum(['todas', 'precisam_de_voce', 'nao_lidas']).optional().describe('"precisam_de_voce" = conversas em que a IA está pausada esperando o dono; "nao_lidas" = com mensagem não lida. Padrão: todas.'),
    limite: z.number().int().min(1).max(30).optional().describe('Quantas conversas (padrão 15, máximo 30).'),
}).strict();

export const verConversaSchema = z.object({
    contact_id: ID.describe('id do contato (veja listar_conversas).'),
    limite: z.number().int().min(1).max(80).optional().describe('Quantas mensagens recentes (padrão 30, máximo 80).'),
}).strict();

export const pausarIaSchema = z.object({
    contact_id: ID.describe('id do contato (veja listar_conversas).'),
    acao: z.enum(['pausar', 'devolver']).describe('"pausar" = a IA para de responder esta cliente; "devolver" = a IA volta a atender.'),
}).strict();

export const atualizarPedidoSchema = z.object({
    order_id: ID.describe('id do pedido (veja listar_pedidos).'),
    status: z.enum(ORDER_STATUSES).optional().describe('Nova situação: lancar (a lançar na Logzz), lancado, entregue, frustrado, aguardando_pagamento, pago (venda por link) ou cancelado.'),
    observacao: z.string().min(1).max(500).optional().describe('Observação que vai ser ACRESCENTADA ao pedido (não apaga as antigas).'),
}).strict();

export const enviarMensagemSchema = z.object({
    contact_id: ID.describe('id do contato (veja listar_conversas).'),
    texto: z.string().min(1).max(2000).describe('Texto exato que vai para a cliente.'),
    confirmado: z.boolean().optional().describe('Só use true depois que o dono viu este texto e esta cliente e disse que pode enviar. Sem true, a ferramenta só mostra a prévia.'),
}).strict();

export const ligarIaSchema = z.object({
    config_id: ID.describe('id da configuração (veja ver_config_ia).'),
    ligada: z.boolean().describe('true = a IA atende; false = a IA para de responder TODOS os clientes deste número.'),
}).strict();

export const salvarConhecimentoSchema = z.object({
    knowledge_id: ID.optional().describe('Para editar: id do item (veja listar_conhecimento). Sem id, cria um novo.'),
    name: z.string().min(1).max(120).optional().describe('Nome do arquivo (ex.: "Foto do body preto"). Obrigatório ao criar.'),
    description: z.string().min(1).max(2000).optional().describe('Quando a IA deve mandar este arquivo (ex.: "quando a cliente pedir foto do produto"). Obrigatório ao criar.'),
    media_url: z.string().url().startsWith('https://', 'use um link https').max(1000).optional().describe('Link público (https) da foto, vídeo ou PDF. Obrigatório ao criar.'),
    media_type: z.enum(['image', 'video', 'document']).optional().describe('Tipo do arquivo. Obrigatório ao criar.'),
    campaign_id: ID.nullable().optional().describe('Campanha em que a IA usa este arquivo. null = todas as campanhas.'),
}).strict();

// ── Ferramentas: consultar ───────────────────────────────────────────────

const verResumo: McpTool = {
    name: 'ver_resumo',
    title: 'Ver o resumo de vendas e atendimento',
    description: 'Resumo do período (hoje, 7 ou 30 dias): pedidos e valor vendido por situação, contatos novos, mensagens recebidas, conversas esperando o dono e situação dos números de WhatsApp. Bom para começar qualquer conversa com o dono.',
    inputSchema: toInputSchema(resumoSchema),
    readOnly: true,
    async run(args, ctx) {
        const { periodo = 'hoje' } = parseArgs(resumoSchema, args);
        const since = periodStart(periodo);
        const [ordersRes, newContactsRes, inboundRes, waitingRes, toLaunchRes, instancesRes] = await Promise.all([
            db().from('orders').select('status, total_price').eq('user_id', ctx.userId).gte('created_at', since),
            db().from('contacts').select('id', { count: 'exact', head: true }).eq('user_id', ctx.userId).gte('created_at', since),
            db().from('messages').select('id', { count: 'exact', head: true }).eq('user_id', ctx.userId).eq('from_me', false).gte('created_at', since),
            db().from('contacts').select('id', { count: 'exact', head: true }).eq('user_id', ctx.userId).eq('ai_tag', 'HUMANO'),
            db().from('orders').select('id', { count: 'exact', head: true }).eq('user_id', ctx.userId).eq('status', 'lancar'),
            db().from('whatsapp_instances').select('display_name, instance_name, status, provider_type, meta_status').eq('user_id', ctx.userId).neq('provider_type', 'INSTAGRAM'),
        ]);
        const orders = (ordersRes.data || []) as Row[];
        const byStatus = new Map<string, { n: number; total: number }>();
        for (const o of orders) {
            const k = String(o.status);
            const cur = byStatus.get(k) || { n: 0, total: 0 };
            cur.n++; cur.total += Number(o.total_price) || 0;
            byStatus.set(k, cur);
        }
        const sold = orders.filter(o => o.status !== 'cancelado').reduce((s, o) => s + (Number(o.total_price) || 0), 0);
        const label = periodo === 'hoje' ? 'HOJE' : periodo === '7dias' ? 'ÚLTIMOS 7 DIAS' : 'ÚLTIMOS 30 DIAS';
        const instances = (instancesRes.data || []) as Row[];
        return [
            `RESUMO — ${label}`,
            `Pedidos: ${orders.length} | Vendido (sem cancelados): ${formatBRL(sold) || 'R$ 0,00'}`,
            ...[...byStatus.entries()].map(([k, v]) => `  - ${ORDER_STATUS_LABEL[k] || k}: ${v.n} (${formatBRL(v.total) || 'R$ 0,00'})`),
            `Contatos novos: ${newContactsRes.count ?? 0} | Mensagens recebidas: ${inboundRes.count ?? 0}`,
            '',
            'AGORA:',
            `- Conversas esperando você (IA pausada): ${waitingRes.count ?? 0}`,
            `- Pedidos a lançar na Logzz: ${toLaunchRes.count ?? 0}`,
            ...instances.map(i => `- Número ${String(i.display_name || i.instance_name)}: ${isInstanceOnline(i as never) ? 'conectado' : 'DESCONECTADO'}`),
        ].join('\n');
    },
};

const listarConversas: McpTool = {
    name: 'listar_conversas',
    title: 'Listar conversas',
    description: 'Lista as conversas mais recentes do WhatsApp: cliente, última mensagem, não lidas e se a IA está atendendo ou pausada. Use o contact_id para ver a conversa, pausar a IA ou responder.',
    inputSchema: toInputSchema(listarConversasSchema),
    readOnly: true,
    async run(args, ctx) {
        const { filtro = 'todas', limite = 15 } = parseArgs(listarConversasSchema, args);
        const join = filtro === 'precisam_de_voce' ? 'contacts!inner' : 'contacts';
        let q = db().from('conversations')
            .select(`contact_id, unread_count, last_message, last_message_at, ${join}(name, push_name, phone, ai_tag)`)
            .eq('user_id', ctx.userId).order('last_message_at', { ascending: false, nullsFirst: false }).limit(limite);
        if (filtro === 'precisam_de_voce') q = q.eq('contacts.ai_tag', 'HUMANO');
        if (filtro === 'nao_lidas') q = q.gt('unread_count', 0);
        const { data, error } = await q;
        if (error) throw new Error(error.message);
        const rows = (data || []) as Row[];
        if (!rows.length) return filtro === 'todas' ? 'Nenhuma conversa ainda.' : 'Nenhuma conversa com esse filtro.';
        return rows.map(r => {
            const c = r.contacts as Row | null;
            const unread = Number(r.unread_count) > 0 ? ` | ${Number(r.unread_count)} não lida(s)` : '';
            return `- ${contactName(c)} (contact_id: ${String(r.contact_id)}) | ${maskPhone(c?.phone)} | ${tagLabel(c?.ai_tag)}${unread}\n  ${fmtWhen(r.last_message_at)}: "${clip(r.last_message, 140)}"`;
        }).join('\n');
    },
};

const verConversa: McpTool = {
    name: 'ver_conversa',
    title: 'Ver uma conversa',
    description: 'Mostra as mensagens recentes de uma conversa (cliente, IA e dono), a situação da IA nela e os pedidos dessa cliente.',
    inputSchema: toInputSchema(verConversaSchema),
    readOnly: true,
    async run(args, ctx) {
        const { contact_id, limite = 30 } = parseArgs(verConversaSchema, args);
        const contact = await ownedContact(ctx.userId, contact_id);
        if (!contact) throw new ToolInputError('Contato não encontrado nesta conta.');
        const [{ data: msgs }, { data: orders }] = await Promise.all([
            db().from('messages').select('from_me, ai_generated, content, type, created_at')
                .eq('user_id', ctx.userId).eq('contact_id', contact_id).order('created_at', { ascending: false }).limit(limite),
            db().from('orders').select('id, created_at, status, product_name, variation, total_price')
                .eq('user_id', ctx.userId).eq('contact_id', contact_id).order('created_at', { ascending: false }).limit(5),
        ]);
        const lines = ((msgs || []) as Row[]).reverse().map(m => {
            const who = !m.from_me ? 'Cliente' : m.ai_generated ? 'IA' : 'Você';
            const kind = String(m.type || 'text');
            const text = kind === 'text' ? clip(m.content, 600) : `[${kind === 'audio' ? 'áudio' : kind === 'image' ? 'imagem' : kind}]${m.content ? ` ${clip(m.content, 300)}` : ''}`;
            return `[${fmtWhen(m.created_at)}] ${who}: ${text}`;
        });
        const orderLines = ((orders || []) as Row[]).map(o => `- ${fmtWhen(o.created_at)} | ${ORDER_STATUS_LABEL[String(o.status)] || String(o.status)} | ${String(o.product_name || 'produto?')}${o.variation ? ` — ${String(o.variation)}` : ''} | ${formatBRL(o.total_price as number | null) || 'valor?'} (order_id: ${String(o.id)})`);
        return [
            `CONVERSA COM ${contactName(contact)} (${maskPhone(contact.phone)})`,
            `Situação: ${tagLabel(contact.ai_tag)}${contact.origin_source ? ` | Origem: ${String(contact.origin_source)}` : ''}`,
            '',
            ...(lines.length ? lines : ['(sem mensagens)']),
            '',
            'PEDIDOS DESTA CLIENTE:',
            ...(orderLines.length ? orderLines : ['- nenhum']),
        ].join('\n');
    },
};

const listarNumeros: McpTool = {
    name: 'listar_numeros',
    title: 'Ver os números de WhatsApp',
    description: 'Mostra os números de WhatsApp da conta, se estão conectados e quantas mensagens cada um recebeu e enviou.',
    inputSchema: toInputSchema(emptySchema),
    readOnly: true,
    async run(args, ctx) {
        parseArgs(emptySchema, args);
        const { data, error } = await db().from('whatsapp_instances')
            .select('id, display_name, instance_name, status, provider_type, meta_status, messages_received, messages_sent')
            .eq('user_id', ctx.userId).neq('provider_type', 'INSTAGRAM');
        if (error) throw new Error(error.message);
        const rows = (data || []) as Row[];
        if (!rows.length) return 'Nenhum número de WhatsApp cadastrado.';
        return rows.map(i => `- ${String(i.display_name || i.instance_name)} (id: ${String(i.id)}) | ${i.provider_type === 'META' ? 'API Oficial' : 'WhatsApp por QR Code'} | ${isInstanceOnline(i as never) ? 'conectado' : 'DESCONECTADO'} | recebidas: ${Number(i.messages_received) || 0} | enviadas: ${Number(i.messages_sent) || 0}`).join('\n');
    },
};

const listarConhecimento: McpTool = {
    name: 'listar_conhecimento',
    title: 'Listar o Conhecimento da IA',
    description: 'Lista as fotos, vídeos e PDFs que a IA pode mandar para as clientes, com a regra de quando mandar e a campanha de cada um.',
    inputSchema: toInputSchema(emptySchema),
    readOnly: true,
    async run(args, ctx) {
        parseArgs(emptySchema, args);
        const { data, error } = await db().from('ai_knowledge').select('id, name, description, media_type, media_url, campaign_id, campaigns(name)')
            .eq('user_id', ctx.userId).order('created_at', { ascending: false });
        if (error) throw new Error(error.message);
        const rows = (data || []) as Row[];
        if (!rows.length) return 'Nenhum arquivo no Conhecimento ainda. Use salvar_conhecimento para adicionar.';
        return rows.map(k => `- ${String(k.name)} (id: ${String(k.id)}) | ${String(k.media_type)} | campanha: ${(k.campaigns as Row | null)?.name ? String((k.campaigns as Row).name) : 'todas'}\n  Quando mandar: ${clip(k.description, 300)}\n  Arquivo: ${String(k.media_url)}`).join('\n');
    },
};

// ── Ferramentas: editar ──────────────────────────────────────────────────

const pausarIa: McpTool = {
    name: 'pausar_ia_conversa',
    title: 'Pausar ou devolver a IA numa conversa',
    description: 'Pausa a IA numa conversa (o dono assume) ou devolve a conversa para a IA voltar a atender. Não envia mensagem.',
    inputSchema: toInputSchema(pausarIaSchema),
    readOnly: false,
    async run(args, ctx) {
        const { contact_id, acao } = parseArgs(pausarIaSchema, args);
        const contact = await ownedContact(ctx.userId, contact_id);
        if (!contact) throw new ToolInputError('Contato não encontrado nesta conta.');
        if (acao === 'devolver' && contact.ai_tag === 'OPT_OUT') {
            throw new ToolInputError('Esta cliente pediu para não receber mais mensagens. A IA não deve voltar a falar com ela.');
        }
        const patch = acao === 'pausar' ? { ai_tag: 'HUMANO', followup_stage: 0 } : { ai_tag: null };
        const { error } = await db().from('contacts').update(patch).eq('id', contact_id).eq('user_id', ctx.userId);
        if (error) throw new Error(error.message);
        await McpConnectionService.audit(ctx, 'pausar_ia_conversa', contact_id, `IA ${acao === 'pausar' ? 'pausada' : 'devolvida'} na conversa com ${contactName(contact)}`);
        return acao === 'pausar'
            ? `✅ IA pausada na conversa com ${contactName(contact)}. Ela não responde mais esta cliente até a conversa ser devolvida.`
            : `✅ Conversa com ${contactName(contact)} devolvida para a IA. Ela responde a próxima mensagem da cliente.`;
    },
};

const atualizarPedido: McpTool = {
    name: 'atualizar_pedido',
    title: 'Mudar a situação de um pedido',
    description: 'Muda a situação de um pedido (a lançar, lançado, entregue, frustrado, cancelado) e/ou acrescenta uma observação. Não apaga pedidos nem muda dados da cliente.',
    inputSchema: toInputSchema(atualizarPedidoSchema),
    readOnly: false,
    async run(args, ctx) {
        const { order_id, status, observacao } = parseArgs(atualizarPedidoSchema, args);
        if (!status && !observacao) throw new ToolInputError('Nada para mudar: informe a situação (status) e/ou uma observação.');
        const { data: order } = await db().from('orders').select('id, status, notes, customer_name, product_name').eq('id', order_id).eq('user_id', ctx.userId).maybeSingle();
        if (!order) throw new ToolInputError('Pedido não encontrado nesta conta (veja listar_pedidos).');
        const patch: Row = { updated_at: new Date().toISOString() };
        if (status) patch.status = status;
        if (observacao) {
            const stamp = new Date().toLocaleString('pt-BR', { timeZone: 'America/Sao_Paulo', day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' });
            patch.notes = [order.notes, `[${stamp}] ${observacao.trim()}`].filter(Boolean).join('\n');
        }
        const { error } = await db().from('orders').update(patch).eq('id', order_id).eq('user_id', ctx.userId);
        if (error) throw new Error(error.message);
        if (status === 'entregue' && order.status !== 'entregue') void sendDeliveredPurchase(ctx.userId, order_id);
        const what = [status ? `situação: ${ORDER_STATUS_LABEL[String(order.status)] || order.status} → ${ORDER_STATUS_LABEL[status]}` : '', observacao ? 'observação acrescentada' : ''].filter(Boolean).join(' | ');
        await McpConnectionService.audit(ctx, 'atualizar_pedido', order_id, `Pedido de ${String(order.customer_name || 'cliente')} (${String(order.product_name || 'produto')}) | ${what}`);
        return `✅ Pedido de ${String(order.customer_name || 'cliente')} atualizado — ${what}.`;
    },
};

const salvarConhecimento: McpTool = {
    name: 'salvar_conhecimento',
    title: 'Adicionar ou editar um arquivo do Conhecimento',
    description: 'Adiciona (sem knowledge_id) ou edita uma foto, vídeo ou PDF que a IA pode mandar, com a regra de quando mandar. O arquivo precisa estar num link público https. Mostre ao dono antes de salvar.',
    inputSchema: toInputSchema(salvarConhecimentoSchema),
    readOnly: false,
    async run(args, ctx) {
        const { knowledge_id, ...rest } = parseArgs(salvarConhecimentoSchema, args);
        const row = Object.fromEntries(Object.entries(rest).filter(([, v]) => v !== undefined)) as Row;
        const fields = Object.keys(row);
        if (row.campaign_id) {
            const { data: camp } = await db().from('campaigns').select('id').eq('id', String(row.campaign_id)).eq('user_id', ctx.userId).maybeSingle();
            if (!camp) throw new ToolInputError('Campanha não encontrada nesta conta (veja listar_campanhas).');
        }
        let saved: Row;
        if (knowledge_id) {
            if (!fields.length) throw new ToolInputError('Nada para mudar: informe pelo menos um campo.');
            const { data, error } = await db().from('ai_knowledge').update(row).eq('id', knowledge_id).eq('user_id', ctx.userId).select('id, name').maybeSingle();
            if (error) throw new Error(error.message);
            if (!data) throw new ToolInputError('Item não encontrado nesta conta (veja listar_conhecimento).');
            saved = data as Row;
        } else {
            if (!row.name || !row.description || !row.media_url || !row.media_type) {
                throw new ToolInputError('Para adicionar, informe nome (name), quando mandar (description), o link do arquivo (media_url) e o tipo (media_type).');
            }
            const { data, error } = await db().from('ai_knowledge').insert({ ...row, user_id: ctx.userId }).select('id, name').single();
            if (error || !data) throw new Error(error?.message || 'falha ao salvar');
            saved = data as Row;
        }
        await McpConnectionService.audit(ctx, 'salvar_conhecimento', String(saved.id), `Conhecimento "${String(saved.name)}" ${knowledge_id ? 'atualizado' : 'adicionado'} | campos: ${fields.join(', ')}`);
        return `✅ Conhecimento ${knowledge_id ? 'atualizado' : 'adicionado'}: "${String(saved.name)}" (id: ${String(saved.id)}). Campos: ${fields.join(', ')}`;
    },
};

// ── Ferramentas: acesso total ────────────────────────────────────────────

const enviarMensagem: McpTool = {
    name: 'enviar_mensagem',
    title: 'Mandar mensagem para uma cliente',
    description: `Manda UMA mensagem de texto para UMA cliente que já conversa com a loja, como se fosse o dono respondendo pelo Chat. A IA pausa nessa conversa depois do envio. Passo obrigatório: chame primeiro SEM "confirmado" para ver a prévia, mostre ao dono o texto e a cliente, e só chame de novo com confirmado: true depois que o dono disser que pode enviar. Nunca use para disparo em massa (limite de ${MAX_MESSAGES_PER_HOUR} por hora). Nunca invente promoção, prazo ou preço.`,
    inputSchema: toInputSchema(enviarMensagemSchema),
    readOnly: false,
    level: 'total',
    async run(args, ctx) {
        const { contact_id, texto, confirmado } = parseArgs(enviarMensagemSchema, args);
        const contact = await ownedContact(ctx.userId, contact_id);
        if (!contact) throw new ToolInputError('Contato não encontrado nesta conta.');
        if (contact.ai_tag === 'OPT_OUT') throw new ToolInputError('Esta cliente pediu para não receber mais mensagens. Não envie.');

        if (confirmado !== true) {
            return [
                'PRÉVIA — nada foi enviado ainda.',
                `Para: ${contactName(contact)} (${maskPhone(contact.phone)})`,
                'Texto:',
                texto.trim(),
                '',
                'Mostre isto ao dono. Se ele disser que pode enviar, chame enviar_mensagem de novo com os mesmos dados e confirmado: true.',
            ].join('\n');
        }

        const since = new Date(Date.now() - 60 * 60 * 1000).toISOString();
        const { count } = await db().from('mcp_audit_log').select('id', { count: 'exact', head: true })
            .eq('user_id', ctx.userId).eq('tool', 'enviar_mensagem').gte('created_at', since);
        if ((count ?? 0) >= MAX_MESSAGES_PER_HOUR) {
            throw new ToolInputError(`Limite de ${MAX_MESSAGES_PER_HOUR} mensagens por hora pelo Claude atingido (proteção contra disparo em massa). Tente mais tarde ou responda pelo Chat do CRM.`);
        }

        const result = await sendManualText(ctx.userId, contact_id, texto);
        if (!result.ok) throw new ToolInputError(result.error);
        await McpConnectionService.audit(ctx, 'enviar_mensagem', contact_id, `Mensagem enviada para ${result.contactName}: "${clip(texto, 200)}"`);
        return `✅ Mensagem enviada para ${result.contactName}. A IA ficou pausada nesta conversa; para ela voltar a atender, use pausar_ia_conversa com acao "devolver".`;
    },
};

const ligarIa: McpTool = {
    name: 'ligar_ia',
    title: 'Ligar ou desligar a IA vendedora',
    description: 'Liga ou desliga a IA de um número inteiro. Desligada, ela não responde NENHUMA cliente desse número. Só use quando o dono pedir claramente.',
    inputSchema: toInputSchema(ligarIaSchema),
    readOnly: false,
    level: 'total',
    async run(args, ctx) {
        const { config_id, ligada } = parseArgs(ligarIaSchema, args);
        const { data, error } = await db().from('ai_configurations').update({ is_active: ligada, updated_at: new Date().toISOString() })
            .eq('id', config_id).eq('user_id', ctx.userId).select('id, bot_name').maybeSingle();
        if (error) throw new Error(error.message);
        if (!data) throw new ToolInputError('Configuração não encontrada nesta conta (veja ver_config_ia).');
        await McpConnectionService.audit(ctx, 'ligar_ia', config_id, `IA ${ligada ? 'LIGADA' : 'DESLIGADA'}`);
        return ligada ? '✅ IA ligada: ela volta a responder as clientes.' : '⏸️ IA desligada: ela não responde mais nenhuma cliente deste número até ser ligada de novo.';
    },
};

export const OPERATION_TOOLS: McpTool[] = [
    verResumo, listarConversas, verConversa, listarNumeros, listarConhecimento,
    pausarIa, atualizarPedido, salvarConhecimento,
    enviarMensagem, ligarIa,
];

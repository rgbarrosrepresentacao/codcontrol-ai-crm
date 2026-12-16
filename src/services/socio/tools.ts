/**
 * Sócio no WhatsApp — as ferramentas que ele pode usar.
 * Reaproveita as do Conectar Claude (mesmas regras, sempre só da conta do dono)
 * e acrescenta duas consultas curtas: buscar cliente pelo nome e ver as IAs.
 * Ações (que mudam algo) nunca rodam direto: viram uma proposta e esperam o OK.
 */
import { z } from 'zod';
import { getSupabaseAdmin } from '@/lib/supabase-admin';
import { ToolInputError, type McpTool } from '@/services/mcp/protocol';
import { MCP_TOOLS } from '@/services/mcp/registry';
import { toInputSchema, parseArgs, maskPhone } from '@/services/mcp/tools';
import { tagLabel, fmtWhen } from '@/services/mcp/tools-operacao';
import { formatBRL } from '@/services/whatsapp/product-sheet';

type Row = Record<string, unknown>;
const db = () => getSupabaseAdmin();

const ID = z.string().regex(/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i, 'id inválido');
const contactName = (c: Row | null | undefined) => String(c?.name || c?.push_name || 'sem nome');

const buscarSchema = z.object({
    nome: z.string().min(2).max(60).describe('Nome (ou parte do nome) da cliente, ou o final do telefone.'),
}).strict();

const buscarCliente: McpTool = {
    name: 'buscar_cliente',
    title: 'Buscar cliente',
    description: 'Acha clientes pelo nome (ou parte) ou pelo final do telefone. Devolve o contact_id para ver a conversa, pausar a IA ou mandar mensagem.',
    inputSchema: toInputSchema(buscarSchema),
    readOnly: true,
    async run(args, ctx) {
        const { nome } = parseArgs(buscarSchema, args);
        const term = nome.replace(/[%_,()]/g, ' ').trim();
        const digits = term.replace(/\D/g, '');
        let q = db().from('contacts').select('id, name, push_name, phone, ai_tag, last_message_at').eq('user_id', ctx.userId);
        q = digits.length >= 4 && digits.length === term.replace(/\s/g, '').length
            ? q.ilike('phone', `%${digits}`)
            : q.or(`name.ilike.%${term}%,push_name.ilike.%${term}%`);
        const { data, error } = await q.order('last_message_at', { ascending: false, nullsFirst: false }).limit(8);
        if (error) throw new Error(error.message);
        const rows = (data || []) as Row[];
        if (!rows.length) return `Nenhuma cliente com "${term}".`;
        return rows.map(c => `- ${contactName(c)} (contact_id: ${String(c.id)}) | ${maskPhone(c.phone)} | ${tagLabel(c.ai_tag)} | última mensagem: ${fmtWhen(c.last_message_at)}`).join('\n');
    },
};

const emptySchema = z.object({}).strict();

const listarIas: McpTool = {
    name: 'listar_ias',
    title: 'Ver as IAs da conta',
    description: 'Lista as IAs vendedoras da conta (nome, número e se está ligada), com o config_id para ligar ou desligar.',
    inputSchema: toInputSchema(emptySchema),
    readOnly: true,
    async run(args, ctx) {
        parseArgs(emptySchema, args);
        const [{ data, error }, { data: inst }] = await Promise.all([
            db().from('ai_configurations').select('id, instance_id, bot_name, is_active').eq('user_id', ctx.userId),
            db().from('whatsapp_instances').select('id, display_name, instance_name').eq('user_id', ctx.userId),
        ]);
        if (error) throw new Error(error.message);
        const rows = (data || []) as Row[];
        if (!rows.length) return 'Nenhuma IA configurada ainda.';
        const numberName = (id: unknown) => {
            const i = ((inst || []) as Row[]).find(x => x.id === id);
            return i ? String(i.display_name || i.instance_name) : 'todos os números';
        };
        return rows.map(c => `- ${String(c.bot_name || 'IA')} (config_id: ${String(c.id)}) | número: ${numberName(c.instance_id)} | ${c.is_active ? 'LIGADA' : 'DESLIGADA'}`).join('\n');
    },
};

const READ_NAMES = ['ver_resumo', 'listar_conversas', 'ver_conversa', 'listar_pedidos', 'ver_lucro_anuncios', 'listar_numeros'];
export const ACTION_NAMES = ['pausar_ia_conversa', 'atualizar_pedido', 'enviar_mensagem', 'ligar_ia'];

const byName = (n: string) => {
    const t = MCP_TOOLS.find(x => x.name === n);
    if (!t) throw new Error(`Ferramenta ${n} não existe.`);
    return t;
};

/** Consultas: rodam na hora. */
export const SOCIO_READ_TOOLS: McpTool[] = [buscarCliente, listarIas, ...READ_NAMES.map(byName)];
/** Ações: só rodam depois do OK do dono. */
export const SOCIO_ACTION_TOOLS: McpTool[] = ACTION_NAMES.map(byName);

export function findSocioTool(name: string): { tool: McpTool; action: boolean } | null {
    const read = SOCIO_READ_TOOLS.find(t => t.name === name);
    if (read) return { tool: read, action: false };
    const act = SOCIO_ACTION_TOOLS.find(t => t.name === name);
    return act ? { tool: act, action: true } : null;
}

const STATUS_LABEL: Record<string, string> = {
    lancar: 'a lançar na Logzz', lancado: 'lançado', entregue: 'entregue', frustrado: 'frustrado',
    aguardando_pagamento: 'aguardando pagamento', pago: 'pago', cancelado: 'cancelado',
};

async function ownedContact(userId: string, id: unknown): Promise<Row> {
    const parsed = ID.safeParse(id);
    if (!parsed.success) throw new ToolInputError('Cliente não encontrada (use buscar_cliente para achar o contact_id).');
    const { data } = await db().from('contacts').select('id, name, push_name, phone, ai_tag').eq('id', parsed.data).eq('user_id', userId).maybeSingle();
    if (!data) throw new ToolInputError('Cliente não encontrada nesta conta (use buscar_cliente).');
    return data as Row;
}

/**
 * Monta a frase "vou fazer X" de uma ação, conferindo que a cliente, o pedido
 * ou a IA são desta conta. Erro → volta para o modelo como resposta da ferramenta.
 */
export async function describeAction(userId: string, name: string, args: Record<string, unknown>): Promise<string> {
    if (name === 'pausar_ia_conversa') {
        const c = await ownedContact(userId, args.contact_id);
        if (args.acao === 'devolver') {
            if (c.ai_tag === 'OPT_OUT') throw new ToolInputError('Esta cliente pediu para não receber mensagens. A IA não pode voltar a falar com ela.');
            return `Devolver a conversa com *${contactName(c)}* (${maskPhone(c.phone)}) para a IA. Ela responde a próxima mensagem da cliente.`;
        }
        if (args.acao !== 'pausar') throw new ToolInputError('acao precisa ser "pausar" ou "devolver".');
        return `Pausar a IA na conversa com *${contactName(c)}* (${maskPhone(c.phone)}). A IA para de responder essa cliente até você devolver.`;
    }
    if (name === 'atualizar_pedido') {
        const id = ID.safeParse(args.order_id);
        if (!id.success) throw new ToolInputError('Pedido não encontrado (use listar_pedidos ou ver_conversa).');
        const { data: o } = await db().from('orders').select('id, status, customer_name, product_name, total_price').eq('id', id.data).eq('user_id', userId).maybeSingle();
        if (!o) throw new ToolInputError('Pedido não encontrado nesta conta.');
        const status = typeof args.status === 'string' ? args.status : null;
        const obs = typeof args.observacao === 'string' ? args.observacao.trim() : '';
        if (!status && !obs) throw new ToolInputError('Diga a nova situação ou a observação.');
        if (status && !STATUS_LABEL[status]) throw new ToolInputError('Situação inválida.');
        const what = [
            status ? `de *${STATUS_LABEL[String(o.status)] || o.status}* para *${STATUS_LABEL[status]}*` : '',
            obs ? `com a observação "${obs.slice(0, 200)}"` : '',
        ].filter(Boolean).join(' ');
        return `Mudar o pedido de *${String(o.customer_name || 'cliente')}* (${String(o.product_name || 'produto')}, ${formatBRL(o.total_price as number | null) || 'valor?'}) ${what}.`;
    }
    if (name === 'enviar_mensagem') {
        const c = await ownedContact(userId, args.contact_id);
        if (c.ai_tag === 'OPT_OUT') throw new ToolInputError('Esta cliente pediu para não receber mensagens. Não dá para enviar.');
        const texto = typeof args.texto === 'string' ? args.texto.trim() : '';
        if (!texto) throw new ToolInputError('Falta o texto da mensagem.');
        if (texto.length > 2000) throw new ToolInputError('Mensagem muito grande (máximo 2000 letras).');
        return `Mandar para *${contactName(c)}* (${maskPhone(c.phone)}) esta mensagem:\n\n"${texto}"\n\nA IA fica pausada nessa conversa depois do envio.`;
    }
    if (name === 'ligar_ia') {
        const id = ID.safeParse(args.config_id);
        if (!id.success) throw new ToolInputError('IA não encontrada (use listar_ias).');
        const { data: cfg } = await db().from('ai_configurations').select('id, bot_name').eq('id', id.data).eq('user_id', userId).maybeSingle();
        if (!cfg) throw new ToolInputError('IA não encontrada nesta conta (use listar_ias).');
        return args.ligada === true
            ? `*Ligar* a IA ${String(cfg.bot_name || '')}. Ela volta a responder as clientes.`
            : `*Desligar* a IA ${String(cfg.bot_name || '')}. Ela para de responder *todas* as clientes desse número até você ligar de novo.`;
    }
    throw new ToolInputError('Ação desconhecida.');
}

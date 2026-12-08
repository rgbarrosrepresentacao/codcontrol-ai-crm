/**
 * Ferramentas do follow-up (lembretes automáticos para a cliente que sumiu).
 * Ligar o follow-up faz o CRM mandar mensagens sozinho para clientes reais,
 * por isso salvar exige "Acesso total".
 */
import { z } from 'zod';
import { getSupabaseAdmin } from '@/lib/supabase-admin';
import { ToolInputError, type McpTool } from './protocol';
import { McpConnectionService } from './connections';
import { toInputSchema, parseArgs } from './tools';

type Row = Record<string, unknown>;
const db = () => getSupabaseAdmin();

export const FOLLOWUP_DEFAULTS = {
    enabled: false,
    delay_minutes: 60,
    max_attempts: 2,
    allowed_start_time: '08:00',
    allowed_end_time: '21:00',
    allowed_days: [0, 1, 2, 3, 4, 5, 6],
    allowed_statuses: [] as string[],
    stop_on_reply: true,
    stop_on_human_takeover: true,
    stop_on_sale: true,
    stop_on_status_change: true,
    strategy: 'consultivo',
    objective: 'recuperar_venda',
    custom_prompt: '',
    use_ai: true,
};

const STRATEGIES = ['muito_leve', 'leve', 'consultivo', 'persuasivo'] as const;
const OBJECTIVES = ['recuperar_venda', 'tirar_duvida', 'agendar_atendimento', 'confirmar_pagamento', 'reativar_cliente', 'personalizado'] as const;
const DAY_NAMES = ['dom', 'seg', 'ter', 'qua', 'qui', 'sex', 'sáb'];
const HHMM = z.string().regex(/^([01][0-9]|2[0-3]):[0-5][0-9]$/, 'use HH:MM (ex.: 08:00)');

export const salvarFollowupSchema = z.object({
    ligado: z.boolean().optional().describe('Liga ou desliga o follow-up. Ligado, o CRM manda lembretes sozinho para clientes reais. Só ligue quando o dono pedir.'),
    minutos_primeiro_lembrete: z.number().int().min(5).max(1440).optional().describe('Minutos depois da última mensagem da IA, com a cliente sem responder, para o 1º lembrete (padrão 60).'),
    max_lembretes: z.number().int().min(1).max(5).optional().describe('Quantos lembretes por sumiço (padrão 2). O 2º sai ~20 h depois da última mensagem da cliente. Na API Oficial, depois de 24 h nada é enviado.'),
    horario_inicio: HHMM.optional().describe('Início do horário permitido (Brasília), ex.: "08:00".'),
    horario_fim: HHMM.optional().describe('Fim do horário permitido (Brasília), ex.: "21:00".'),
    dias: z.array(z.number().int().min(0).max(6)).min(1).max(7).optional().describe('Dias permitidos: 0 = domingo ... 6 = sábado.'),
    estrategia: z.enum(STRATEGIES).optional().describe('Tom dos lembretes: muito_leve, leve, consultivo (recomendado) ou persuasivo.'),
    objetivo: z.enum(OBJECTIVES).optional().describe('Objetivo: recuperar_venda (padrão), tirar_duvida, agendar_atendimento, confirmar_pagamento, reativar_cliente ou personalizado.'),
    instrucoes: z.string().max(3000).optional().describe('Instruções extras para a IA que escreve os lembretes (o jeito da loja). Nunca prometa desconto, brinde ou prazo que o dono não informou.'),
    parar_quando_humano_assume: z.boolean().optional().describe('Não manda lembrete quando uma pessoa assumiu a conversa (padrão: sim).'),
}).strict();

const strategyLabel: Record<string, string> = { muito_leve: 'muito leve', leve: 'leve', consultivo: 'consultivo', persuasivo: 'persuasivo' };

export function describeFollowup(s: typeof FOLLOWUP_DEFAULTS): string {
    const days = [...(s.allowed_days || [])].sort().map(d => DAY_NAMES[d]).join(', ');
    return [
        `Situação: ${s.enabled ? 'LIGADO (mandando lembretes)' : 'desligado'}`,
        `1º lembrete: ${s.delay_minutes} min depois da última mensagem da IA sem resposta`,
        `Máximo de lembretes por sumiço: ${s.max_attempts} (o 2º sai ~20 h depois da última mensagem da cliente; na API Oficial nada sai depois de 24 h)`,
        `Horário: ${String(s.allowed_start_time).slice(0, 5)} às ${String(s.allowed_end_time).slice(0, 5)} | Dias: ${days}`,
        `Estratégia: ${strategyLabel[s.strategy] || s.strategy} | Objetivo: ${s.objective}`,
        `Para quando: a cliente responde, fecha pedido, pede para parar, está fora da área de entrega${s.stop_on_human_takeover ? ', ou uma pessoa assumiu a conversa' : ''}.`,
        `Instruções para a IA dos lembretes: ${s.custom_prompt ? `\n${s.custom_prompt}` : '(nenhuma)'}`,
    ].join('\n');
}

const STATUS_LABEL: Record<string, string> = {
    pending: 'aguardando', processing: 'escrevendo', ready: 'pronto para enviar', sent: 'enviado', failed: 'falhou', skipped: 'pulado',
};

const verFollowup: McpTool = {
    name: 'ver_followup',
    title: 'Ver o follow-up (lembretes automáticos)',
    description: 'Mostra como o follow-up está configurado (ligado ou não, tempos, horário, estratégia, instruções) e os últimos lembretes com o texto e o resultado.',
    inputSchema: toInputSchema(z.object({}).strict()),
    readOnly: true,
    async run(args, ctx) {
        parseArgs(z.object({}).strict(), args);
        const [{ data: settings }, { data: attempts }] = await Promise.all([
            db().from('followup_settings').select('*').eq('user_id', ctx.userId).maybeSingle(),
            db().from('followup_attempts').select('status, attempt_number, generated_message, reason, created_at, contacts(name, push_name)')
                .eq('user_id', ctx.userId).order('created_at', { ascending: false }).limit(10),
        ]);
        const current = { ...FOLLOWUP_DEFAULTS, ...((settings as Row | null) || {}) } as typeof FOLLOWUP_DEFAULTS;
        const lines = [
            settings ? 'FOLLOW-UP — CONFIGURAÇÃO ATUAL' : 'FOLLOW-UP — ainda não configurado (valem os padrões abaixo)',
            describeFollowup(current),
            '',
            'ÚLTIMOS LEMBRETES:',
        ];
        const rows = (attempts || []) as Row[];
        if (!rows.length) lines.push('- nenhum ainda');
        for (const a of rows) {
            const c = a.contacts as Row | null;
            const when = new Date(String(a.created_at)).toLocaleString('pt-BR', { timeZone: 'America/Sao_Paulo', day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' });
            const text = a.generated_message ? ` | "${String(a.generated_message).slice(0, 200)}"` : '';
            const why = a.status === 'skipped' || a.status === 'failed' ? ` | motivo: ${String(a.reason || '').slice(0, 160)}` : '';
            lines.push(`- ${when} | ${String(c?.name || c?.push_name || 'cliente')} | lembrete ${String(a.attempt_number)} | ${STATUS_LABEL[String(a.status)] || String(a.status)}${text}${why}`);
        }
        return lines.join('\n');
    },
};

const salvarFollowup: McpTool = {
    name: 'salvar_followup',
    title: 'Configurar o follow-up',
    description: 'Muda só os campos informados do follow-up (tempos, horário, dias, estratégia, instruções) e pode ligar/desligar. Ligado, o CRM manda lembretes sozinho para clientes reais: mostre a configuração ao dono e só ligue com o ok dele.',
    inputSchema: toInputSchema(salvarFollowupSchema),
    readOnly: false,
    level: 'total',
    async run(args, ctx) {
        const input = parseArgs(salvarFollowupSchema, args);
        const fields = Object.keys(input);
        if (!fields.length) throw new ToolInputError('Nada para mudar: informe pelo menos um campo.');

        const { data: existing } = await db().from('followup_settings').select('*').eq('user_id', ctx.userId).maybeSingle();
        const current = { ...FOLLOWUP_DEFAULTS, ...((existing as Row | null) || {}) } as typeof FOLLOWUP_DEFAULTS;
        const next = {
            ...current,
            ...(input.ligado !== undefined && { enabled: input.ligado }),
            ...(input.minutos_primeiro_lembrete !== undefined && { delay_minutes: input.minutos_primeiro_lembrete }),
            ...(input.max_lembretes !== undefined && { max_attempts: input.max_lembretes }),
            ...(input.horario_inicio !== undefined && { allowed_start_time: input.horario_inicio }),
            ...(input.horario_fim !== undefined && { allowed_end_time: input.horario_fim }),
            ...(input.dias !== undefined && { allowed_days: [...new Set(input.dias)].sort() }),
            ...(input.estrategia !== undefined && { strategy: input.estrategia }),
            ...(input.objetivo !== undefined && { objective: input.objetivo }),
            ...(input.instrucoes !== undefined && { custom_prompt: input.instrucoes.trim() }),
            ...(input.parar_quando_humano_assume !== undefined && { stop_on_human_takeover: input.parar_quando_humano_assume }),
        };
        if (String(next.allowed_start_time).slice(0, 5) >= String(next.allowed_end_time).slice(0, 5)) {
            throw new ToolInputError('O horário de início precisa ser antes do horário de fim.');
        }

        const row = {
            user_id: ctx.userId,
            enabled: next.enabled,
            delay_minutes: next.delay_minutes,
            max_attempts: next.max_attempts,
            allowed_start_time: String(next.allowed_start_time).slice(0, 5),
            allowed_end_time: String(next.allowed_end_time).slice(0, 5),
            allowed_days: next.allowed_days,
            allowed_statuses: next.allowed_statuses,
            stop_on_reply: next.stop_on_reply,
            stop_on_human_takeover: next.stop_on_human_takeover,
            stop_on_sale: next.stop_on_sale,
            stop_on_status_change: next.stop_on_status_change,
            strategy: next.strategy,
            objective: next.objective,
            custom_prompt: next.custom_prompt || '',
            use_ai: true,
            updated_at: new Date().toISOString(),
        };
        const { error } = await db().from('followup_settings').upsert(row, { onConflict: 'user_id' });
        if (error) throw new Error(error.message);

        await McpConnectionService.audit(ctx, 'salvar_followup', null, `Follow-up ${input.ligado === true ? 'LIGADO' : input.ligado === false ? 'DESLIGADO' : 'ajustado'} | campos: ${fields.join(', ')}`);
        return ['✅ Follow-up salvo.', '', describeFollowup(row as unknown as typeof FOLLOWUP_DEFAULTS)].join('\n');
    },
};

export const FOLLOWUP_TOOLS: McpTool[] = [verFollowup, salvarFollowup];

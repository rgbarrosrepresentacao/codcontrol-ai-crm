/**
 * Ferramenta "ver_lucro_anuncios": o Claude lê o mesmo relatório da tela
 * "Lucro por anúncio" para dizer ao dono qual anúncio dá lucro e qual não dá.
 * Só leitura.
 */
import { z } from 'zod';
import type { McpTool } from './protocol';
import { toInputSchema, parseArgs } from './tools';
import { loadAdProfit } from '@/services/ads/report';

const schema = z.object({
    periodo: z.enum(['hoje', '7d', '30d']).optional().describe('Período: hoje, 7d (padrão) ou 30d.'),
}).strict();

const brl = (v: number | null) => (v === null ? '—' : v.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' }));

const verLucroAnuncios: McpTool = {
    name: 'ver_lucro_anuncios',
    title: 'Ver o lucro de cada anúncio',
    description: 'Mostra, por anúncio da Meta: gasto, conversas, pedidos, entregues, frustrados, a caminho, faturamento, lucro até agora e lucro previsto. Use para dizer ao dono qual anúncio manter, ajustar ou pausar.',
    inputSchema: toInputSchema(schema),
    readOnly: true,
    async run(args, ctx) {
        const { periodo } = parseArgs(schema, args);
        const r = await loadAdProfit(ctx.userId, periodo || '7d');
        const t = r.totals;
        const lines = [
            `LUCRO POR ANÚNCIO — ${r.period.label} (${r.period.from} a ${r.period.to})`,
            r.settings.ad_account_ids.length
                ? `Gasto atualizado em: ${r.settings.last_sync_at ? new Date(r.settings.last_sync_at).toLocaleString('pt-BR', { timeZone: 'America/Sao_Paulo' }) : 'nunca'}`
                : 'ATENÇÃO: nenhuma conta de anúncio escolhida na tela "Lucro por anúncio"; o gasto aparece zerado.',
            ...(r.settings.last_sync_error ? [`ERRO ao puxar o gasto: ${r.settings.last_sync_error}`] : []),
            `TOTAL: gasto ${brl(t.spend)} | ${t.conversations} conversas | ${t.orders} pedidos (${t.delivered} entregues, ${t.frustrated} frustrados, ${t.pending} a caminho) | faturamento entregue ${brl(t.revenue)} | você recebe ${brl(t.received)} (${t.realValue} de ${t.delivered} entregues com o valor real da Logzz) | lucro até agora ${brl(t.profit)} | lucro previsto ${brl(t.forecastProfit)}`,
            `Taxa de entrega usada no previsto: ${Math.round(r.deliveryRate * 100)}%${r.deliveryRateFromHistory ? ' (histórico da conta)' : ' (padrão, sem histórico)'}.`,
            ...(r.missingCostProducts ? [`ATENÇÃO: ${r.missingCostProducts} produto(s) vendido(s) sem custo na ficha; o lucro está maior do que o real.`] : []),
            '',
            ...(r.ads.length ? r.ads.map(a => [
                `- ${a.name}${a.campaign ? ` [campanha: ${a.campaign}]` : ''} (id: ${a.ad_id})`,
                `  gasto ${brl(a.spend)} | ${a.conversations} conversas (${brl(a.costPerConversation)} cada) | ${a.orders} pedidos (${brl(a.costPerOrder)} cada)`,
                `  entregues ${a.delivered} | frustrados ${a.frustrated} | a caminho ${a.pending} | faturamento ${brl(a.revenue)} | você recebe ${brl(a.received)} | lucro ${brl(a.profit)} | previsto ${brl(a.forecastProfit)}`,
            ].join('\n')) : ['Nenhum anúncio com gasto ou cliente no período.']),
        ];
        return lines.join('\n');
    },
};

export const ADS_TOOLS: McpTool[] = [verLucroAnuncios];

/**
 * Dashboard → quadro "Vigia e Resumo diário": situação, chaves (tudo começa desligado),
 * "Conferir agora" e "Mandar o resumo agora". Cada conta só vê e mexe no que é dela.
 */
import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { getAuthenticatedUser } from '@/lib/supabase-server';
import { runVigia, saveWatchSettings, sendSummaryNow, watchOverview } from '@/services/watch/vigia';

export const dynamic = 'force-dynamic';
export const maxDuration = 120;

async function currentUserId(): Promise<string | null> {
    try {
        return (await getAuthenticatedUser()).user.id;
    } catch {
        return null;
    }
}

export async function GET() {
    const userId = await currentUserId();
    if (!userId) return NextResponse.json({ error: 'Não autorizado' }, { status: 401 });
    try {
        return NextResponse.json(await watchOverview(userId));
    } catch (err) {
        console.error('[VIGIA] Falha ao montar a tela:', err instanceof Error ? err.message : err);
        return NextResponse.json({ error: 'Não foi possível carregar o Vigia.' }, { status: 500 });
    }
}

const schema = z.object({
    vigiaOn: z.boolean(),
    summaryOn: z.boolean(),
    summaryHour: z.number().int().min(6, 'O resumo sai entre 6h e 12h.').max(12, 'O resumo sai entre 6h e 12h.'),
    adAlertOn: z.boolean(),
    adSpendLimit: z.number().min(5, 'O limite de gasto precisa ser de pelo menos R$ 5.').max(10000, 'Limite de gasto alto demais.'),
    adConversationLimit: z.number().int().min(3, 'O limite de conversas precisa ser de pelo menos 3.').max(1000, 'Limite de conversas alto demais.'),
    askOwnerOn: z.boolean().optional(),
    socioOn: z.boolean().optional(),
});

export async function PATCH(req: NextRequest) {
    const userId = await currentUserId();
    if (!userId) return NextResponse.json({ error: 'Não autorizado' }, { status: 401 });
    const parsed = schema.safeParse(await req.json().catch(() => null));
    if (!parsed.success) return NextResponse.json({ error: parsed.error.issues[0]?.message || 'Dados inválidos.' }, { status: 400 });
    try {
        await saveWatchSettings(userId, parsed.data);
        const d = parsed.data;
        console.log(`[VIGIA] Conta ${userId.slice(0, 8)} salvou: vigia=${d.vigiaOn} resumo=${d.summaryOn}(${d.summaryHour}h) anuncio=${d.adAlertOn}(R$${d.adSpendLimit}/${d.adConversationLimit} conversas) ia_pergunta=${d.askOwnerOn ?? 'igual'} socio=${d.socioOn ?? 'igual'}.`);
        return NextResponse.json({ ok: true });
    } catch (err) {
        console.error('[VIGIA] Falha ao salvar:', err instanceof Error ? err.message : err);
        return NextResponse.json({ error: err instanceof Error ? err.message : 'Não foi possível salvar.' }, { status: 500 });
    }
}

// Um clique por vez: evita conferir ou mandar resumo repetido sem querer.
const lastAction = new Map<string, number>();
const WAIT_MS: Record<string, number> = { conferir: 30_000, resumo: 60_000 };

export async function POST(req: NextRequest) {
    const userId = await currentUserId();
    if (!userId) return NextResponse.json({ error: 'Não autorizado' }, { status: 401 });
    const body = await req.json().catch(() => null) as { acao?: string } | null;
    const acao = body?.acao;
    if (acao !== 'conferir' && acao !== 'resumo') return NextResponse.json({ error: 'Ação inválida.' }, { status: 400 });

    const key = `${userId}:${acao}`;
    const last = lastAction.get(key) || 0;
    if (Date.now() - last < WAIT_MS[acao]) {
        return NextResponse.json({ error: 'Espere um pouquinho antes de tentar de novo.' }, { status: 429 });
    }
    lastAction.set(key, Date.now());

    try {
        if (acao === 'conferir') {
            const r = await runVigia({ userId, forceMeta: true });
            if (r.missingTable) return NextResponse.json({ error: 'O Vigia ainda não foi ativado no banco de dados.' }, { status: 409 });
            if (!r.accounts) return NextResponse.json({ error: 'Ligue o Vigia (ou outra chave) e salve antes de conferir.' }, { status: 400 });
            return NextResponse.json({ ok: true, alerts: r.alerts, resolved: r.resolved });
        }
        const r = await sendSummaryNow(userId);
        if (!r.whatsapp && !r.push) {
            return NextResponse.json({
                error: r.noPhone
                    ? 'Cadastre o seu WhatsApp de avisos em Configurações (ou instale o app no celular) para receber o resumo.'
                    : 'O resumo não chegou: nenhum número conectado conseguiu mandar. Confira a tela WhatsApp.',
            }, { status: 502 });
        }
        return NextResponse.json({ ok: true, whatsapp: r.whatsapp, push: r.push });
    } catch (err) {
        lastAction.delete(key);
        console.error(`[VIGIA] Falha em "${acao}":`, err instanceof Error ? err.message : err);
        return NextResponse.json({ error: 'Não foi possível agora. Tente de novo em instantes.' }, { status: 500 });
    }
}

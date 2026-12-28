/**
 * Tela Pedidos → "Avaliação no Google": ligar/desligar, dias, nome, link,
 * situação do modelo na Meta e os últimos pedidos. Sai pelo número oficial.
 */
import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { getAuthenticatedUser } from '@/lib/supabase-server';
import { officialNumber } from '@/services/delivery/notices';
import { reviewOverview, saveReviewSettings } from '@/services/reviews/reviews';
import { isGoogleReviewLink } from '@/services/reviews/review-text';

export const dynamic = 'force-dynamic';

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
    return NextResponse.json(await reviewOverview(userId));
}

const schema = z.object({
    enabled: z.boolean(),
    delayDays: z.union([z.literal(1), z.literal(3), z.literal(7), z.literal(15)]),
    companyName: z.string().trim().max(60, 'Nome da empresa muito grande (máximo 60 letras).'),
    reviewLink: z.string().trim().max(300, 'Link muito grande.'),
});

export async function PATCH(req: NextRequest) {
    const userId = await currentUserId();
    if (!userId) return NextResponse.json({ error: 'Não autorizado' }, { status: 401 });
    const parsed = schema.safeParse(await req.json().catch(() => null));
    if (!parsed.success) return NextResponse.json({ error: parsed.error.issues[0]?.message || 'Dados inválidos.' }, { status: 400 });
    const s = parsed.data;
    if (s.reviewLink && !isGoogleReviewLink(s.reviewLink)) {
        return NextResponse.json({ error: 'Esse não parece o link de avaliação do Google. Ele começa com https://g.page ou https://search.google.com.' }, { status: 400 });
    }
    if (s.enabled) {
        if (!s.companyName) return NextResponse.json({ error: 'Escreva o nome da empresa (ele aparece na mensagem).' }, { status: 400 });
        if (!s.reviewLink) return NextResponse.json({ error: 'Cole o link de avaliação do Google.' }, { status: 400 });
        if (!(await officialNumber(userId))) return NextResponse.json({ error: 'Conecte o número oficial (API da Meta) antes de ligar.' }, { status: 400 });
    }
    try {
        await saveReviewSettings(userId, s);
        console.log(`[AVALIACAO] Usuário ${userId} salvou o pedido de avaliação (ligado: ${s.enabled}, ${s.delayDays} dia(s)).`);
        return NextResponse.json({ ok: true });
    } catch (err) {
        console.error('[AVALIACAO] Falha ao salvar:', err instanceof Error ? err.message : err);
        return NextResponse.json({ error: 'Não foi possível salvar.' }, { status: 500 });
    }
}

/**
 * Tela Pedidos → "Avisos de entrega": nome da empresa, interruptores das
 * mensagens (todos começam desligados), situação dos modelos na Meta e os
 * últimos avisos. As mensagens saem pelo número oficial.
 */
import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { getAuthenticatedUser } from '@/lib/supabase-server';
import { noticeOverview, saveNoticeSettings, settingsProblem } from '@/services/delivery/notices';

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
    return NextResponse.json(await noticeOverview(userId));
}

const schema = z.object({
    companyName: z.string().trim().max(60, 'Nome da empresa muito grande (máximo 60 letras).'),
    on: z.object({ agendado: z.boolean(), dia_entrega: z.boolean(), nao_entregue: z.boolean() }),
    alertOwner: z.boolean(),
});

export async function PATCH(req: NextRequest) {
    const userId = await currentUserId();
    if (!userId) return NextResponse.json({ error: 'Não autorizado' }, { status: 401 });
    const parsed = schema.safeParse(await req.json().catch(() => null));
    if (!parsed.success) return NextResponse.json({ error: parsed.error.issues[0]?.message || 'Dados inválidos.' }, { status: 400 });
    const problem = await settingsProblem(userId, parsed.data);
    if (problem) return NextResponse.json({ error: problem }, { status: 400 });
    try {
        await saveNoticeSettings(userId, parsed.data);
        const on = Object.entries(parsed.data.on).filter(([, v]) => v).map(([k]) => k).join(', ') || 'nenhum';
        console.log(`[DELIVERY_NOTICES] Usuário ${userId} salvou os avisos (ligados: ${on}).`);
        return NextResponse.json({ ok: true });
    } catch (err) {
        console.error('[DELIVERY_NOTICES] Falha ao salvar:', err instanceof Error ? err.message : err);
        return NextResponse.json({ error: 'Não foi possível salvar.' }, { status: 500 });
    }
}

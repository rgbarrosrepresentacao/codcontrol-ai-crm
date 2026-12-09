/**
 * Tela Pedidos → "Avisos de entrega": número de suporte, textos e
 * interruptores das mensagens (todos começam desligados), e os últimos avisos.
 */
import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { getAuthenticatedUser } from '@/lib/supabase-server';
import { noticeOverview, saveNoticeSettings, settingsProblem } from '@/services/delivery/notices';
import { MAX_NOTICE_TEXT } from '@/services/delivery/notice-text';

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

const text = z.string().max(MAX_NOTICE_TEXT, `Texto muito grande (máximo ${MAX_NOTICE_TEXT} letras).`);
const phone = z.string().trim().max(30, 'Número muito grande.').nullish().transform(v => v || null);
const schema = z.object({
    supportInstanceId: z.string().regex(/^[0-9a-f-]{36}$/i, 'Número de suporte inválido.').nullable(),
    companyName: z.string().trim().max(60, 'Nome da empresa muito grande (máximo 60 letras).'),
    on: z.object({ agendado: z.boolean(), dia_entrega: z.boolean(), nao_entregue: z.boolean() }),
    alertOwner: z.boolean(),
    texts: z.object({ agendado: text, dia_entrega: text, nao_entregue: text }),
    supportPhone: phone,
    salesPhone: phone,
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

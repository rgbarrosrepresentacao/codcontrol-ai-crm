/**
 * Tela Pedidos → "Lembrete de Pix": ligar/desligar, tempo, nome da empresa,
 * situação do modelo na Meta e os últimos lembretes. Sai pelo número oficial.
 */
import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { getAuthenticatedUser } from '@/lib/supabase-server';
import { officialNumber } from '@/services/delivery/notices';
import { reminderOverview, saveReminderSettings } from '@/services/payments/reminders';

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
    return NextResponse.json(await reminderOverview(userId));
}

const schema = z.object({
    enabled: z.boolean(),
    delayMinutes: z.union([z.literal(15), z.literal(30), z.literal(60), z.literal(180)]),
    companyName: z.string().trim().max(60, 'Nome da empresa muito grande (máximo 60 letras).'),
});

export async function PATCH(req: NextRequest) {
    const userId = await currentUserId();
    if (!userId) return NextResponse.json({ error: 'Não autorizado' }, { status: 401 });
    const parsed = schema.safeParse(await req.json().catch(() => null));
    if (!parsed.success) return NextResponse.json({ error: parsed.error.issues[0]?.message || 'Dados inválidos.' }, { status: 400 });
    if (parsed.data.enabled) {
        if (!parsed.data.companyName) return NextResponse.json({ error: 'Escreva o nome da empresa (ele aparece na mensagem).' }, { status: 400 });
        if (!(await officialNumber(userId))) return NextResponse.json({ error: 'Conecte o número oficial (API da Meta) antes de ligar o lembrete.' }, { status: 400 });
    }
    try {
        await saveReminderSettings(userId, parsed.data);
        console.log(`[PIX_LEMBRETE] Usuário ${userId} salvou o lembrete (ligado: ${parsed.data.enabled}, ${parsed.data.delayMinutes} min).`);
        return NextResponse.json({ ok: true });
    } catch (err) {
        console.error('[PIX_LEMBRETE] Falha ao salvar:', err instanceof Error ? err.message : err);
        return NextResponse.json({ error: 'Não foi possível salvar.' }, { status: 500 });
    }
}

/**
 * Tela Pedidos → "Ligar à Logzz": o link de avisos do dono, os últimos
 * avisos recebidos e a chave "atualizar sozinho".
 */
import { NextRequest, NextResponse } from 'next/server';
import { getAuthenticatedUser } from '@/lib/supabase-server';
import { createWebhook, getWebhookInfo, recentEvents, setAutoUpdate } from '@/services/logzz/webhook';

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
    const [info, events] = await Promise.all([getWebhookInfo(userId), recentEvents(userId)]);
    return NextResponse.json({ ...info, events });
}

/** Cria o link ou troca por um novo (o antigo para de funcionar). */
export async function POST() {
    const userId = await currentUserId();
    if (!userId) return NextResponse.json({ error: 'Não autorizado' }, { status: 401 });
    try {
        const url = await createWebhook(userId);
        console.log(`[LOGZZ_WEBHOOK] Link novo criado para o usuário ${userId}.`);
        return NextResponse.json({ url });
    } catch (err) {
        console.error('[LOGZZ_WEBHOOK] Falha ao criar o link:', err instanceof Error ? err.message : err);
        return NextResponse.json({ error: 'Não foi possível criar o link.' }, { status: 500 });
    }
}

export async function PATCH(req: NextRequest) {
    const userId = await currentUserId();
    if (!userId) return NextResponse.json({ error: 'Não autorizado' }, { status: 401 });
    const body = await req.json().catch(() => ({}));
    if (typeof body?.autoUpdate !== 'boolean') return NextResponse.json({ error: 'Informe autoUpdate (sim ou não).' }, { status: 400 });
    try {
        await setAutoUpdate(userId, body.autoUpdate);
        console.log(`[LOGZZ_WEBHOOK] Usuário ${userId}: atualizar sozinho = ${body.autoUpdate}.`);
        return NextResponse.json({ ok: true });
    } catch {
        return NextResponse.json({ error: 'Crie o link primeiro.' }, { status: 400 });
    }
}

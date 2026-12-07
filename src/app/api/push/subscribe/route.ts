export const dynamic = 'force-dynamic';
import { NextRequest, NextResponse } from 'next/server';
import { createSupabaseServerClient } from '@/lib/supabase-server';
import { getSupabaseAdmin } from '@/lib/supabase-admin';

/** Guarda (ou atualiza) este aparelho para receber avisos. */
export async function POST(req: NextRequest) {
    const session = await createSupabaseServerClient();
    const { data: { user } } = await session.auth.getUser();
    if (!user) return NextResponse.json({ error: 'Não autenticado' }, { status: 401 });

    const body = await req.json().catch(() => ({}));
    const sub = body?.subscription;
    const endpoint: unknown = sub?.endpoint;
    const p256dh: unknown = sub?.keys?.p256dh;
    const auth: unknown = sub?.keys?.auth;
    if (typeof endpoint !== 'string' || !endpoint.startsWith('https://') || typeof p256dh !== 'string' || typeof auth !== 'string') {
        return NextResponse.json({ error: 'Inscrição inválida' }, { status: 400 });
    }

    const row: Record<string, unknown> = {
        user_id: user.id,
        endpoint,
        p256dh,
        auth,
        user_agent: (req.headers.get('user-agent') || '').slice(0, 300),
    };
    if (typeof body.notifyMessages === 'boolean') row.notify_messages = body.notifyMessages;
    if (typeof body.notifySales === 'boolean') row.notify_sales = body.notifySales;

    const { data, error } = await getSupabaseAdmin()
        .from('push_subscriptions')
        .upsert(row, { onConflict: 'endpoint' })
        .select('notify_messages, notify_sales')
        .single();
    if (error) {
        console.error('[PUSH] Erro ao salvar aparelho:', error.message);
        return NextResponse.json({ error: 'Não deu para salvar' }, { status: 500 });
    }
    return NextResponse.json({ ok: true, notifyMessages: data.notify_messages, notifySales: data.notify_sales });
}

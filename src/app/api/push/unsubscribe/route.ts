export const dynamic = 'force-dynamic';
import { NextRequest, NextResponse } from 'next/server';
import { createSupabaseServerClient } from '@/lib/supabase-server';
import { getSupabaseAdmin } from '@/lib/supabase-admin';

/** Para de mandar avisos para este aparelho. */
export async function POST(req: NextRequest) {
    const session = await createSupabaseServerClient();
    const { data: { user } } = await session.auth.getUser();
    if (!user) return NextResponse.json({ error: 'Não autenticado' }, { status: 401 });
    const body = await req.json().catch(() => ({}));
    if (typeof body?.endpoint !== 'string') return NextResponse.json({ error: 'Aparelho não informado' }, { status: 400 });
    await getSupabaseAdmin().from('push_subscriptions').delete().eq('user_id', user.id).eq('endpoint', body.endpoint);
    return NextResponse.json({ ok: true });
}

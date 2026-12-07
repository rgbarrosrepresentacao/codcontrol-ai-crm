export const dynamic = 'force-dynamic';
import { NextResponse } from 'next/server';
import { createSupabaseServerClient } from '@/lib/supabase-server';
import { notifyUser } from '@/services/push/push';

/** Manda um aviso de teste só para os aparelhos do próprio usuário. */
export async function POST() {
    const session = await createSupabaseServerClient();
    const { data: { user } } = await session.auth.getUser();
    if (!user) return NextResponse.json({ error: 'Não autenticado' }, { status: 401 });
    const sent = await notifyUser(user.id, 'test', {
        title: '✅ Avisos ligados',
        body: 'Assim vão chegar as mensagens novas e as vendas.',
        url: '/dashboard/app',
        tag: 'teste',
    });
    return NextResponse.json({ ok: sent > 0, sent });
}

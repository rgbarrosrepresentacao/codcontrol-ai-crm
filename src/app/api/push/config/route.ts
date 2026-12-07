export const dynamic = 'force-dynamic';
import { NextResponse } from 'next/server';
import { createSupabaseServerClient } from '@/lib/supabase-server';
import { getVapidKeys } from '@/services/push/push';

/** Chave pública dos avisos (não é segredo: o navegador precisa dela para se inscrever). */
export async function GET() {
    const session = await createSupabaseServerClient();
    const { data: { user } } = await session.auth.getUser();
    if (!user) return NextResponse.json({ error: 'Não autenticado' }, { status: 401 });
    const keys = await getVapidKeys();
    if (!keys) return NextResponse.json({ error: 'Avisos indisponíveis no momento' }, { status: 503 });
    return NextResponse.json({ publicKey: keys.publicKey });
}

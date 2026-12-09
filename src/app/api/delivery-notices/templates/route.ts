/** "Pedir aprovação à Meta": cria na conta da Meta os modelos das mensagens de entrega que ainda faltam. */
import { NextResponse } from 'next/server';
import { getAuthenticatedUser } from '@/lib/supabase-server';
import { requestTemplates } from '@/services/delivery/notices';

export const dynamic = 'force-dynamic';

const lastCall = new Map<string, number>();

export async function POST() {
    let userId: string;
    try {
        userId = (await getAuthenticatedUser()).user.id;
    } catch {
        return NextResponse.json({ error: 'Não autorizado' }, { status: 401 });
    }
    if (Date.now() - (lastCall.get(userId) || 0) < 15_000) {
        return NextResponse.json({ error: 'Espere alguns segundos antes de pedir de novo.' }, { status: 429 });
    }
    lastCall.set(userId, Date.now());
    const r = await requestTemplates(userId);
    if (!r.ok) return NextResponse.json({ error: r.error, created: r.created }, { status: 400 });
    return NextResponse.json({ ok: true, created: r.created });
}

/** "Pedir aprovação à Meta": cria o modelo do pedido de avaliação na conta do dono. */
import { NextResponse } from 'next/server';
import { getAuthenticatedUser } from '@/lib/supabase-server';
import { requestReviewTemplate } from '@/services/reviews/reviews';

export const dynamic = 'force-dynamic';

export async function POST() {
    let userId: string;
    try {
        userId = (await getAuthenticatedUser()).user.id;
    } catch {
        return NextResponse.json({ error: 'Não autorizado' }, { status: 401 });
    }
    const r = await requestReviewTemplate(userId);
    if (!r.ok) return NextResponse.json({ error: r.error }, { status: 400 });
    return NextResponse.json({ ok: true });
}

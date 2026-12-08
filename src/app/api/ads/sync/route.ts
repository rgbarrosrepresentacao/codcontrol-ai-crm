/** Botão "Atualizar gasto agora": puxa da Meta o gasto dos últimos dias. */
import { NextRequest, NextResponse } from 'next/server';
import { getAuthenticatedUser } from '@/lib/supabase-server';
import { syncAdSpend } from '@/services/ads/meta-ads';

export const dynamic = 'force-dynamic';
export const maxDuration = 120;

export async function POST(req: NextRequest) {
    let userId: string;
    try {
        userId = (await getAuthenticatedUser()).user.id;
    } catch {
        return NextResponse.json({ error: 'Não autorizado' }, { status: 401 });
    }
    const body = await req.json().catch(() => ({}));
    const days = Math.min(30, Math.max(1, Number(body?.days) || 3));
    const result = await syncAdSpend(userId, days);
    return NextResponse.json(result, { status: result.ok ? 200 : 400 });
}

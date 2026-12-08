/** Relatório "Lucro por anúncio" do dono logado. ?period=hoje|7d|30d */
import { NextRequest, NextResponse } from 'next/server';
import { getAuthenticatedUser } from '@/lib/supabase-server';
import { loadAdProfit } from '@/services/ads/report';

export const dynamic = 'force-dynamic';

export async function GET(req: NextRequest) {
    let userId: string;
    try {
        userId = (await getAuthenticatedUser()).user.id;
    } catch {
        return NextResponse.json({ error: 'Não autorizado' }, { status: 401 });
    }
    const period = req.nextUrl.searchParams.get('period') || '7d';
    try {
        return NextResponse.json(await loadAdProfit(userId, ['hoje', '7d', '30d'].includes(period) ? period : '7d'));
    } catch (err) {
        console.error('[ADS_PROFIT] Falha ao montar o relatório:', err instanceof Error ? err.message : err);
        return NextResponse.json({ error: 'Não foi possível montar o relatório.' }, { status: 500 });
    }
}

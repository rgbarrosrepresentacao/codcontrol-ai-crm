/** Cron (a cada hora): atualiza o gasto dos anúncios de todas as contas configuradas. */
import { NextRequest, NextResponse } from 'next/server';
import { syncAllAdSpend } from '@/services/ads/meta-ads';

export const dynamic = 'force-dynamic';
export const maxDuration = 300;
export const revalidate = 0;

export async function GET(req: NextRequest) {
    const cronSecret = process.env.CRON_SECRET;
    if (!cronSecret) return NextResponse.json({ success: false, error: 'CRON_SECRET is not configured' }, { status: 503 });
    if (req.headers.get('authorization') !== `Bearer ${cronSecret}`) {
        return NextResponse.json({ success: false, error: 'Unauthorized' }, { status: 401 });
    }
    try {
        const result = await syncAllAdSpend();
        console.log(`[ADS_SPEND] ${result.users} conta(s), ${result.rows} linha(s), ${result.errors} com erro.`);
        return NextResponse.json({ success: true, ...result });
    } catch (err) {
        console.error('[ADS_SPEND] Falha no cron:', err instanceof Error ? err.message : err);
        return NextResponse.json({ success: false }, { status: 500 });
    }
}

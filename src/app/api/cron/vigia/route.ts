/** Cron (a cada 5 minutos): Vigia, alerta de anúncio e Resumo diário de todas as contas com alguma chave ligada. */
import { NextRequest, NextResponse } from 'next/server';
import { runVigia } from '@/services/watch/vigia';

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
        const result = await runVigia();
        if (result.alerts || result.resolved || result.summaries || result.errors) {
            console.log(`[VIGIA] ${result.accounts} conta(s): ${result.alerts} aviso(s), ${result.resolved} resolvido(s), ${result.summaries} resumo(s), ${result.errors} com erro.`);
        }
        return NextResponse.json({ success: true, ...result });
    } catch (err) {
        console.error('[VIGIA] Falha no cron:', err instanceof Error ? err.message : err);
        return NextResponse.json({ success: false }, { status: 500 });
    }
}

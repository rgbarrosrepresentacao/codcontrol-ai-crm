/** Cron (a cada 5 minutos): manda os avisos de entrega da fila que já estão na hora (só das 8h às 21h). */
import { NextRequest, NextResponse } from 'next/server';
import { processDueNotices } from '@/services/delivery/notices';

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
        const result = await processDueNotices();
        if (result.sent || result.failed || result.skipped || result.later) {
            console.log(`[DELIVERY_NOTICES] Rodada: ${result.sent} enviado(s) (${result.free} grátis, ${result.paid} pelo modelo pago), ${result.skipped} pulado(s), ${result.failed} com falha, ${result.later} para depois, ${result.waiting} esperando o número voltar.`);
        }
        return NextResponse.json({ success: true, ...result });
    } catch (err) {
        console.error('[DELIVERY_NOTICES] Falha no cron:', err instanceof Error ? err.message : err);
        return NextResponse.json({ success: false }, { status: 500 });
    }
}

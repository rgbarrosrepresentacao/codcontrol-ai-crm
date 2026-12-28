/** Cron (a cada 5 minutos): manda os avisos de entrega, os lembretes de Pix e os pedidos de avaliação que já estão na hora (só das 8h às 21h). */
import { NextRequest, NextResponse } from 'next/server';
import { processDueNotices } from '@/services/delivery/notices';
import { processDuePaymentReminders } from '@/services/payments/reminders';
import { processDueReviewRequests } from '@/services/reviews/reviews';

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
        // O lembrete de Pix não pode derrubar os avisos de entrega (e vice-versa).
        const pix = await processDuePaymentReminders().catch(err => {
            console.error('[PIX_LEMBRETE] Falha no cron:', err instanceof Error ? err.message : err);
            return null;
        });
        if (pix && (pix.sent || pix.failed || pix.skipped)) {
            console.log(`[PIX_LEMBRETE] Rodada: ${pix.sent} enviado(s), ${pix.skipped} pulado(s), ${pix.failed} com falha, ${pix.waiting} esperando.`);
        }
        const reviews = await processDueReviewRequests().catch(err => {
            console.error('[AVALIACAO] Falha no cron:', err instanceof Error ? err.message : err);
            return null;
        });
        if (reviews && (reviews.sent || reviews.failed || reviews.skipped)) {
            console.log(`[AVALIACAO] Rodada: ${reviews.sent} enviado(s), ${reviews.skipped} pulado(s), ${reviews.failed} com falha, ${reviews.waiting} esperando.`);
        }
        return NextResponse.json({ success: true, ...result, pix, reviews });
    } catch (err) {
        console.error('[DELIVERY_NOTICES] Falha no cron:', err instanceof Error ? err.message : err);
        return NextResponse.json({ success: false }, { status: 500 });
    }
}

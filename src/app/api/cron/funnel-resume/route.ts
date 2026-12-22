export const dynamic = 'force-dynamic';
export const revalidate = 0;

import { NextRequest, NextResponse } from 'next/server';
import { FunnelService } from '@/services/whatsapp/funnels';

/** Continua os funis cujo bloco "Espera" já venceu (chamado a cada minuto pelo cron.mjs). */
export async function GET(req: NextRequest) {
    const cronSecret = process.env.CRON_SECRET;
    if (!cronSecret || req.headers.get('authorization') !== `Bearer ${cronSecret}`) {
        return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    }
    try {
        return NextResponse.json({ success: true, ...(await FunnelService.resumeDueWaits()) });
    } catch (err) {
        console.error('[FUNNEL_WAIT] Erro:', err);
        return NextResponse.json({ error: 'Falha ao continuar os funis' }, { status: 500 });
    }
}

export const dynamic = 'force-dynamic'
import { NextRequest, NextResponse } from 'next/server'
import { processDueBroadcasts } from '@/services/broadcast/broadcast'

export const maxDuration = 300
export const revalidate = 0

/**
 * Roda a tela "Disparo para clientes" (chamado pelo cron.mjs a cada 2 minutos).
 * O endereço ficou com o nome antigo (blast) para não precisar mexer no agendamento.
 */
export async function GET(req: NextRequest) {
    const cronSecret = process.env.CRON_SECRET;
    if (!cronSecret || req.headers.get('authorization') !== `Bearer ${cronSecret}`) {
        console.error('[BLAST_CRON] 🚫 Acesso não autorizado negado ou CRON_SECRET não configurado.');
        return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    }

    try {
        return NextResponse.json({ success: true, clientes: await processDueBroadcasts() })
    } catch (err) {
        const message = err instanceof Error ? err.message : String(err)
        console.error('[DISPARO] Falha na rodada:', message)
        return NextResponse.json({ error: message }, { status: 500 })
    }
}

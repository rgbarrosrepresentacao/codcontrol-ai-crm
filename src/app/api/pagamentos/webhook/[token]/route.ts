/**
 * Recebe os avisos das plataformas de pagamento (Kiwify, Hotmart, Cakto, Eduzz, Ticto...).
 * O link tem um segredo no fim; sem ele, nada acontece. Responde na hora e registra a
 * venda logo depois (algumas plataformas desistem se a resposta demora mais de 8 segundos).
 */
import { NextRequest, NextResponse, after } from 'next/server';
import { parsePaymentWebhook, parseRawBody } from '@/services/payments/parse';
import { findPaymentWebhookOwner, processPaymentEvents } from '@/services/payments/webhook';

export const dynamic = 'force-dynamic';
export const maxDuration = 60;

const MAX_BODY = 512_000;

export async function POST(req: NextRequest, { params }: { params: Promise<{ token: string }> }) {
    const { token } = await params;
    const userId = await findPaymentWebhookOwner(token);
    if (!userId) return NextResponse.json({ ok: false }, { status: 404 });

    const raw = await req.text();
    if (raw.length > MAX_BODY) return NextResponse.json({ ok: false, error: 'Aviso grande demais' }, { status: 413 });
    const body = parseRawBody(raw, req.headers.get('content-type'));
    const events = parsePaymentWebhook(body, {
        'x-hotmart-hottok': req.headers.get('x-hotmart-hottok'),
        'x-cakto-signature': req.headers.get('x-cakto-signature'),
    });
    after(async () => {
        try {
            const r = await processPaymentEvents(userId, events, body);
            console.log(`[PAGAMENTOS] Conta ${userId.slice(0, 8)}: ${events.map((e, i) => `${e.platform}/${e.kind} → ${r[i]?.result}`).join(' | ')}`);
        } catch (err) {
            console.error('[PAGAMENTOS] Falha ao processar aviso:', err instanceof Error ? err.message : err);
        }
    });
    return NextResponse.json({ ok: true, received: events.length });
}

/** Algumas plataformas testam o link com GET antes de salvar. */
export async function GET(_req: NextRequest, { params }: { params: Promise<{ token: string }> }) {
    const { token } = await params;
    const userId = await findPaymentWebhookOwner(token);
    if (!userId) return NextResponse.json({ ok: false }, { status: 404 });
    return NextResponse.json({ ok: true, message: 'Link de avisos de pagamento do CodControl funcionando.' });
}

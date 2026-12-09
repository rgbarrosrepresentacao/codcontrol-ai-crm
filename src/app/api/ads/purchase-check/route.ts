/**
 * "Testar aviso" do Lucro por anúncio: confere se a Meta vai aceitar o aviso
 * de venda (GET), sem mandar venda nenhuma, e liga o WhatsApp a um conjunto
 * de dados quando falta (POST).
 */
import { NextResponse } from 'next/server';
import { getAuthenticatedUser } from '@/lib/supabase-server';
import { checkPurchaseSetup, linkWhatsappDataset } from '@/services/ads/meta-ads';

export const dynamic = 'force-dynamic';

async function currentUserId(): Promise<string | null> {
    try {
        return (await getAuthenticatedUser()).user.id;
    } catch {
        return null;
    }
}

export async function GET() {
    const userId = await currentUserId();
    if (!userId) return NextResponse.json({ error: 'Não autorizado' }, { status: 401 });
    return NextResponse.json(await checkPurchaseSetup(userId));
}

export async function POST() {
    const userId = await currentUserId();
    if (!userId) return NextResponse.json({ error: 'Não autorizado' }, { status: 401 });
    const linked = await linkWhatsappDataset(userId);
    if (!linked.ok) return NextResponse.json({ error: linked.error }, { status: 400 });
    return NextResponse.json({ ...linked, check: await checkPurchaseSetup(userId) });
}

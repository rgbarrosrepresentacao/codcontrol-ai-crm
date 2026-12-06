/**
 * Links de conexão do Claude (tela Configurações): listar, criar e desligar.
 * Só o dono logado mexe nos próprios links. O link completo só aparece na
 * resposta de criação.
 */
import { NextRequest, NextResponse } from 'next/server';
import { getAuthenticatedUser } from '@/lib/supabase-server';
import { getSupabaseAdmin } from '@/lib/supabase-admin';
import { McpConnectionService, canUseMcp } from '@/services/mcp/connections';

export const dynamic = 'force-dynamic';

/** Usuário logado que pode usar a conexão (por enquanto, só o administrador). */
async function currentUserId(): Promise<string | null> {
    try {
        const { user } = await getAuthenticatedUser();
        const { data: profile } = await getSupabaseAdmin().from('profiles').select('is_admin').eq('id', user.id).maybeSingle();
        return canUseMcp(profile) ? user.id : null;
    } catch {
        return null;
    }
}

export async function GET() {
    const userId = await currentUserId();
    if (!userId) return NextResponse.json({ error: 'Não autorizado' }, { status: 401 });
    try {
        return NextResponse.json({ connections: await McpConnectionService.listActive(userId) });
    } catch (err) {
        console.error('[MCP_CONNECTIONS] Falha ao listar:', err instanceof Error ? err.message : err);
        return NextResponse.json({ error: 'Falha ao carregar as conexões' }, { status: 500 });
    }
}

export async function POST(req: NextRequest) {
    const userId = await currentUserId();
    if (!userId) return NextResponse.json({ error: 'Não autorizado' }, { status: 401 });
    const body = await req.json().catch(() => ({}));
    const name = typeof body?.name === 'string' ? body.name : 'Claude';
    try {
        const created = await McpConnectionService.create(userId, name);
        console.log(`[MCP_CONNECTIONS] Nova conexão ${created.connection.id} criada pelo usuário ${userId}.`);
        return NextResponse.json(created);
    } catch (err) {
        return NextResponse.json({ error: err instanceof Error ? err.message : 'Falha ao criar a conexão' }, { status: 400 });
    }
}

export async function DELETE(req: NextRequest) {
    const userId = await currentUserId();
    if (!userId) return NextResponse.json({ error: 'Não autorizado' }, { status: 401 });
    const id = req.nextUrl.searchParams.get('id');
    if (!id) return NextResponse.json({ error: 'Informe a conexão' }, { status: 400 });
    try {
        const revoked = await McpConnectionService.revoke(userId, id);
        if (revoked) console.log(`[MCP_CONNECTIONS] Conexão ${id} desligada pelo usuário ${userId}.`);
        return NextResponse.json({ revoked });
    } catch (err) {
        console.error('[MCP_CONNECTIONS] Falha ao desligar:', err instanceof Error ? err.message : err);
        return NextResponse.json({ error: 'Falha ao desligar a conexão' }, { status: 500 });
    }
}

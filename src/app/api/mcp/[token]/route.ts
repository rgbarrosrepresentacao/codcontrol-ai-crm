/**
 * Conexão MCP do CRM (Streamable HTTP, sem sessão): o Claude manda POST com
 * mensagens JSON-RPC e recebe a resposta em JSON. O link secreto identifica
 * a conta; sem link válido, a resposta é 404.
 */
import { NextRequest } from 'next/server';
import { getSupabaseAdmin } from '@/lib/supabase-admin';
import { GuardService } from '@/services/whatsapp/guard';
import { McpConnectionService, canUseMcp } from '@/services/mcp/connections';
import { handleMcpMessage, type McpContext } from '@/services/mcp/protocol';
import { MCP_TOOLS, MCP_INSTRUCTIONS } from '@/services/mcp/registry';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const json = (body: unknown, status = 200) =>
    new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' } });

export async function POST(req: NextRequest, { params }: { params: Promise<{ token: string }> }) {
    const { token } = await params;
    const connection = await McpConnectionService.findActive(token);
    if (!connection) return json({ error: 'Link de conexão inválido ou desligado.' }, 404);

    // Mesma regra do atendimento: assinatura ativa, trial ou admin.
    const { data: profile } = await getSupabaseAdmin().from('profiles').select('*').eq('id', connection.user_id).maybeSingle();
    if (!canUseMcp(profile)) {
        return json({ jsonrpc: '2.0', id: null, error: { code: -32001, message: 'Conta não encontrada para este link de conexão.' } }, 403);
    }
    if (!GuardService.checkAccess(profile).hasAccess) {
        return json({ jsonrpc: '2.0', id: null, error: { code: -32001, message: 'Assinatura inativa: renove o plano para usar a conexão com o Claude.' } }, 403);
    }

    let body: unknown;
    try {
        body = await req.json();
    } catch {
        return json({ jsonrpc: '2.0', id: null, error: { code: -32700, message: 'Parse error' } }, 400);
    }

    const ctx: McpContext = { userId: connection.user_id, connectionId: connection.id, accessLevel: connection.access_level };
    if (Array.isArray(body)) {
        const replies = [];
        for (const message of body) {
            const reply = await handleMcpMessage(message, ctx, MCP_TOOLS, MCP_INSTRUCTIONS);
            if (reply) replies.push(reply);
        }
        return replies.length ? json(replies) : new Response(null, { status: 202 });
    }
    const reply = await handleMcpMessage(body, ctx, MCP_TOOLS, MCP_INSTRUCTIONS);
    return reply ? json(reply) : new Response(null, { status: 202 });
}

// Sem canal aberto do servidor para o Claude (não precisamos): só POST.
export async function GET() {
    return new Response(null, { status: 405, headers: { Allow: 'POST' } });
}

export async function DELETE() {
    return new Response(null, { status: 405, headers: { Allow: 'POST' } });
}

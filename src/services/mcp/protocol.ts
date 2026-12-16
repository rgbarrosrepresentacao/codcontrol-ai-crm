/**
 * Conexão MCP do CRM — protocolo (JSON-RPC 2.0 sobre HTTP, sem sessão).
 * O Claude (claude.ai, app do Claude ou Claude Code) chama
 * POST /api/mcp/<link-secreto> e cada ferramenta só enxerga os dados do dono
 * do link. Funções puras: a rota só passa a mensagem e devolve a resposta.
 */

export const SERVER_INFO = { name: 'codcontrol-crm', title: 'CodControl CRM', version: '1.0.0' };
export const SUPPORTED_PROTOCOL_VERSIONS = ['2025-11-25', '2025-06-18', '2025-03-26', '2024-11-05'] as const;
export const LATEST_PROTOCOL_VERSION = SUPPORTED_PROTOCOL_VERSIONS[0];

/** Nível de permissão do link: o dono da conta escolhe ao criar. */
export type AccessLevel = 'ler' | 'editar' | 'total';
export const ACCESS_LEVELS: readonly AccessLevel[] = ['ler', 'editar', 'total'];
const LEVEL_RANK: Record<AccessLevel, number> = { ler: 0, editar: 1, total: 2 };

export function isAccessLevel(v: unknown): v is AccessLevel {
    return typeof v === 'string' && (ACCESS_LEVELS as readonly string[]).includes(v);
}

export interface McpContext {
    userId: string;
    /** Link do Claude que fez o pedido. null = Sócio no WhatsApp (não usa link). */
    connectionId: string | null;
    /** Sem nível informado vale o mais restrito. */
    accessLevel?: AccessLevel;
    /** De onde veio o pedido, para o registro (ex.: "Sócio no WhatsApp"). */
    via?: string;
}

export interface McpTool {
    name: string;
    title: string;
    description: string;
    /** JSON Schema (type: object) dos argumentos. */
    inputSchema: Record<string, unknown>;
    readOnly: boolean;
    /** Nível mínimo do link para usar a ferramenta. Padrão: "ler" se só lê, senão "editar". */
    level?: AccessLevel;
    run(args: Record<string, unknown>, ctx: McpContext): Promise<string>;
}

export function toolLevel(t: Pick<McpTool, 'readOnly' | 'level'>): AccessLevel {
    return t.level ?? (t.readOnly ? 'ler' : 'editar');
}

/** O link deste contexto pode usar a ferramenta? */
export function canUseTool(ctx: Pick<McpContext, 'accessLevel'>, t: Pick<McpTool, 'readOnly' | 'level'>): boolean {
    return LEVEL_RANK[ctx.accessLevel ?? 'ler'] >= LEVEL_RANK[toolLevel(t)];
}

export const LEVEL_LABEL: Record<AccessLevel, string> = { ler: 'Só ver', editar: 'Ver e editar', total: 'Acesso total' };

/** Erro que vai para o Claude como está (dado inválido, item não encontrado...). */
export class ToolInputError extends Error {}

type JsonRpcId = string | number | null;
export interface JsonRpcResponse {
    jsonrpc: '2.0';
    id: JsonRpcId;
    result?: unknown;
    error?: { code: number; message: string };
}

const ok = (id: JsonRpcId, result: unknown): JsonRpcResponse => ({ jsonrpc: '2.0', id, result });
const fail = (id: JsonRpcId, code: number, message: string): JsonRpcResponse => ({ jsonrpc: '2.0', id, error: { code, message } });

/**
 * Responde uma mensagem JSON-RPC. Devolve null quando não há resposta
 * (notificação do cliente, como "notifications/initialized").
 */
export async function handleMcpMessage(
    message: unknown,
    ctx: McpContext,
    tools: McpTool[],
    instructions: string,
): Promise<JsonRpcResponse | null> {
    if (!message || typeof message !== 'object' || Array.isArray(message)) return fail(null, -32600, 'Invalid Request');
    const msg = message as Record<string, unknown>;
    const hasId = msg.id !== undefined && msg.id !== null;
    const id: JsonRpcId = hasId && (typeof msg.id === 'string' || typeof msg.id === 'number') ? msg.id : null;

    if (msg.jsonrpc !== '2.0' || typeof msg.method !== 'string') {
        // Resposta do cliente a um pedido nosso (não fazemos pedidos) ou mensagem inválida.
        if ('result' in msg || 'error' in msg) return null;
        return fail(id, -32600, 'Invalid Request');
    }
    if (!hasId) return null; // notificação: nada a responder

    const params = (msg.params && typeof msg.params === 'object' ? msg.params : {}) as Record<string, unknown>;
    switch (msg.method) {
        case 'initialize': {
            const requested = typeof params.protocolVersion === 'string' ? params.protocolVersion : '';
            const protocolVersion = (SUPPORTED_PROTOCOL_VERSIONS as readonly string[]).includes(requested) ? requested : LATEST_PROTOCOL_VERSION;
            return ok(id, {
                protocolVersion,
                capabilities: { tools: { listChanged: false } },
                serverInfo: SERVER_INFO,
                instructions,
            });
        }
        case 'ping':
            return ok(id, {});
        case 'tools/list':
            return ok(id, {
                tools: tools.filter(t => canUseTool(ctx, t)).map(t => ({
                    name: t.name,
                    title: t.title,
                    description: t.description,
                    inputSchema: t.inputSchema,
                    annotations: { title: t.title, readOnlyHint: t.readOnly, destructiveHint: toolLevel(t) === 'total', idempotentHint: t.readOnly, openWorldHint: false },
                })),
            });
        case 'tools/call': {
            const name = typeof params.name === 'string' ? params.name : '';
            const tool = tools.find(t => t.name === name);
            if (!tool) return fail(id, -32602, `Ferramenta desconhecida: ${name || '(sem nome)'}`);
            if (!canUseTool(ctx, tool)) {
                const text = `Este link de conexão é "${LEVEL_LABEL[ctx.accessLevel ?? 'ler']}" e não permite "${tool.title}". O dono da conta pode mudar o nível no menu "Conectar Claude" do CRM.`;
                return ok(id, { content: [{ type: 'text', text }], isError: true });
            }
            const args = (params.arguments && typeof params.arguments === 'object' && !Array.isArray(params.arguments)
                ? params.arguments
                : {}) as Record<string, unknown>;
            try {
                const text = await tool.run(args, ctx);
                return ok(id, { content: [{ type: 'text', text }], isError: false });
            } catch (err) {
                const known = err instanceof ToolInputError;
                if (!known) console.error(`[MCP] Falha na ferramenta ${name}:`, err instanceof Error ? err.message : err);
                const text = known ? (err as Error).message : 'Erro interno ao executar a ferramenta. Tente de novo em instantes.';
                return ok(id, { content: [{ type: 'text', text }], isError: true });
            }
        }
        default:
            return fail(id, -32601, `Método não suportado: ${msg.method}`);
    }
}

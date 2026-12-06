import { describe, it, expect, vi } from 'vitest';

// Banco falso: grava cada consulta (tabela + filtros) e responde o que o teste mandar.
const holder = vi.hoisted(() => ({ client: null as unknown }));
vi.mock('@/lib/supabase-admin', () => ({ getSupabaseAdmin: () => holder.client }));
vi.mock('@/services/whatsapp/guard', () => ({
    GuardService: { checkAccess: (p: { ok?: boolean } | null) => ({ hasAccess: !!p?.ok }) },
}));

import { handleMcpMessage, ToolInputError, SUPPORTED_PROTOCOL_VERSIONS, type McpTool, type McpContext, type JsonRpcResponse } from './protocol';
import { newConnectionToken, hashToken, looksLikeToken, connectionUrl, canUseMcp, McpConnectionService, MAX_ACTIVE_CONNECTIONS } from './connections';
import { MCP_TOOLS, MCP_INSTRUCTIONS, saveProductSchema, saveCampaignSchema, saveAiConfigSchema, parseArgs, checkPromo, sheetUsage, maskPhone } from './tools';
import { POST } from '@/app/api/mcp/[token]/route';
import { ORDER_CLOSING_GUARD } from '@/lib/constants';

type Op = [string, unknown[]];
interface Call { table: string; ops: Op[] }
interface DbResult { data: unknown; error: { message: string } | null }

function fakeDb(respond: (call: Call) => DbResult = () => ({ data: null, error: null })): Call[] {
    const calls: Call[] = [];
    holder.client = {
        from(table: string) {
            const call: Call = { table, ops: [] };
            calls.push(call);
            const builder: Record<string, unknown> = new Proxy({}, {
                get(_target, prop) {
                    if (prop === 'then') {
                        return (resolve: (v: DbResult) => unknown, reject: (e: unknown) => unknown) =>
                            Promise.resolve().then(() => respond(call)).then(resolve, reject);
                    }
                    return (...args: unknown[]) => {
                        call.ops.push([String(prop), args]);
                        return builder;
                    };
                },
            });
            return builder;
        },
    };
    return calls;
}

/** A consulta tem esta operação (e, se dados, com estes argumentos)? */
const has = (call: Call, op: string, ...args: unknown[]) =>
    call.ops.some(([o, a]) => o === op && args.every((x, i) => JSON.stringify(a[i]) === JSON.stringify(x)));

function findCall(calls: Call[], table: string, op: string): Call {
    const c = calls.find(x => x.table === table && has(x, op));
    if (!c) throw new Error(`nenhuma chamada ${op} em ${table}`);
    return c;
}
const payload = (call: Call, op: string) => call.ops.find(([o]) => o === op)?.[1][0];

const USER = '11111111-1111-4111-8111-111111111111';
const CONN = '22222222-2222-4222-8222-222222222222';
const PROD = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const CAMP = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
const INST = 'cccccccc-cccc-4ccc-8ccc-cccccccccccc';
const OTHER_INST = 'dddddddd-dddd-4ddd-8ddd-dddddddddddd';
const CFG = 'eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee';
const ctx: McpContext = { userId: USER, connectionId: CONN };

let nextId = 1;
const rpc = (method: string, params?: unknown) =>
    handleMcpMessage({ jsonrpc: '2.0', id: nextId++, method, params }, ctx, MCP_TOOLS, MCP_INSTRUCTIONS);

async function callTool(name: string, args: Record<string, unknown> = {}) {
    const res = await rpc('tools/call', { name, arguments: args });
    const result = res?.result as { content: { type: string; text: string }[]; isError: boolean };
    return { text: result.content[0].text, isError: result.isError };
}

describe('protocolo MCP', () => {
    it('initialize: usa a versão pedida quando o CRM conhece', async () => {
        const res = await rpc('initialize', { protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name: 'teste', version: '1' } });
        expect(res?.result).toMatchObject({
            protocolVersion: '2025-06-18',
            capabilities: { tools: { listChanged: false } },
            serverInfo: { name: 'codcontrol-crm' },
        });
        expect((res?.result as { instructions: string }).instructions).toContain('ver_regras_da_ia');
    });

    it('initialize: versão desconhecida recebe a mais nova que o CRM fala', async () => {
        const res = await rpc('initialize', { protocolVersion: '1999-01-01' });
        expect((res?.result as { protocolVersion: string }).protocolVersion).toBe(SUPPORTED_PROTOCOL_VERSIONS[0]);
    });

    it('ping responde vazio', async () => {
        expect((await rpc('ping'))?.result).toEqual({});
    });

    it('notificação e resposta do cliente não têm resposta', async () => {
        expect(await handleMcpMessage({ jsonrpc: '2.0', method: 'notifications/initialized' }, ctx, MCP_TOOLS, '')).toBeNull();
        expect(await handleMcpMessage({ jsonrpc: '2.0', id: 9, result: {} }, ctx, MCP_TOOLS, '')).toBeNull();
    });

    it('mensagem inválida e método desconhecido', async () => {
        expect((await handleMcpMessage('oi', ctx, MCP_TOOLS, ''))?.error?.code).toBe(-32600);
        expect((await handleMcpMessage({ id: 1, method: 'ping' }, ctx, MCP_TOOLS, ''))?.error?.code).toBe(-32600);
        expect((await rpc('resources/list'))?.error?.code).toBe(-32601);
    });

    it('tools/list: todas as ferramentas com esquema de objeto fechado', async () => {
        const res = await rpc('tools/list');
        const tools = (res?.result as { tools: Array<{ name: string; description: string; inputSchema: Record<string, unknown>; annotations: { readOnlyHint: boolean } }> }).tools;
        expect(tools.map(t => t.name)).toEqual(MCP_TOOLS.map(t => t.name));
        for (const t of tools) {
            expect(t.name).toMatch(/^[a-z_]{3,64}$/);
            expect(t.description.length).toBeGreaterThan(20);
            expect(t.inputSchema.type).toBe('object');
            expect(t.inputSchema).not.toHaveProperty('$schema');
            expect(t.inputSchema.additionalProperties).toBe(false);
        }
        const writers = tools.filter(t => !t.annotations.readOnlyHint).map(t => t.name).sort();
        expect(writers).toEqual(['salvar_campanha', 'salvar_config_ia', 'salvar_produto']);
    });

    it('ferramenta desconhecida é erro do protocolo', async () => {
        expect((await rpc('tools/call', { name: 'apagar_tudo' }))?.error?.code).toBe(-32602);
    });

    it('erro de dado volta para o Claude; erro interno não vaza detalhes', async () => {
        const tools: McpTool[] = [
            { name: 'a', title: 'a', description: 'x', inputSchema: { type: 'object' }, readOnly: true, run: async () => { throw new ToolInputError('Produto não encontrado nesta conta.'); } },
            { name: 'b', title: 'b', description: 'x', inputSchema: { type: 'object' }, readOnly: true, run: async () => { throw new Error('detalhe interno XYZ'); } },
        ];
        const spy = vi.spyOn(console, 'error').mockImplementation(() => {});
        const a = await handleMcpMessage({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name: 'a' } }, ctx, tools, '');
        const b = await handleMcpMessage({ jsonrpc: '2.0', id: 2, method: 'tools/call', params: { name: 'b' } }, ctx, tools, '');
        spy.mockRestore();
        expect(a?.result).toEqual({ content: [{ type: 'text', text: 'Produto não encontrado nesta conta.' }], isError: true });
        expect((b?.result as { isError: boolean }).isError).toBe(true);
        expect(JSON.stringify(b?.result)).not.toContain('XYZ');
    });
});

describe('validação dos dados', () => {
    it('produto: recusa campo que não existe, situação inválida e troca de dono', () => {
        expect(saveProductSchema.safeParse({ name: 'Calça', preco: 10 }).success).toBe(false);
        expect(saveProductSchema.safeParse({ name: 'Calça', status: 'ativo' }).success).toBe(false);
        expect(saveProductSchema.safeParse({ name: 'Calça', user_id: USER }).success).toBe(false);
        expect(saveProductSchema.safeParse({ name: 'Calça', promo_rule: null }).success).toBe(false);
    });

    it('produto: aceita uma ficha completa', () => {
        const r = saveProductSchema.safeParse({
            name: 'Calça Modeladora', status: 'teste', regular_price: 139.99, promo_price: 99.99, promo_rule: 'negociacao',
            sizes: 'P, M, G', colors: 'Preto, Nude', delivery_cities: 'São Luís/MA', campaign_id: CAMP,
            offers: [{ label: '2 unidades', price: 249.9 }], faqs: [{ q: 'Paga na entrega?', a: 'Sim.' }],
        });
        expect(r.success).toBe(true);
    });

    it('campanha: a frase do anúncio não pode ficar vazia nem nula', () => {
        expect(saveCampaignSchema.safeParse({ campaign_id: CAMP, trigger_phrase: null }).success).toBe(false);
        expect(saveCampaignSchema.safeParse({ campaign_id: CAMP, trigger_phrase: '' }).success).toBe(false);
        expect(saveCampaignSchema.safeParse({ campaign_id: CAMP, trigger_phrase: 'Quero a calça' }).success).toBe(true);
    });

    it('config da IA: não liga/desliga a IA e só aceita vozes conhecidas', () => {
        expect(saveAiConfigSchema.safeParse({ config_id: CFG, is_active: false }).success).toBe(false);
        expect(saveAiConfigSchema.safeParse({ config_id: CFG, voice_id: 'robo' }).success).toBe(false);
        expect(saveAiConfigSchema.safeParse({ config_id: CFG, voice_id: 'marin' }).success).toBe(true);
    });

    it('parseArgs explica o erro com o nome do campo', () => {
        expect(() => parseArgs(saveProductSchema, { status: 'ativo' })).toThrow(ToolInputError);
        expect(() => parseArgs(saveProductSchema, { status: 'ativo' })).toThrow(/status/);
    });
});

describe('regras da ficha', () => {
    it('promoção precisa ser menor que o preço e as datas em ordem', () => {
        expect(() => checkPromo({ regular_price: 139.99, promo_price: 99.99 })).not.toThrow();
        expect(() => checkPromo({ regular_price: 99.99, promo_price: 99.99 })).toThrow(ToolInputError);
        expect(() => checkPromo({ regular_price: 99, promo_price: 120 })).toThrow(/menor/);
        expect(() => checkPromo({ promo_starts_at: '2026-12-10', promo_ends_at: '2026-12-01' })).toThrow(/início/);
        expect(() => checkPromo({ regular_price: null, promo_price: 50 })).not.toThrow();
    });

    it('explica se a IA usa a ficha', () => {
        expect(sheetUsage({ campaign_id: null, use_in_ai: true, status: 'teste' }, null)).toMatch(/^Não/);
        expect(sheetUsage({ campaign_id: CAMP, use_in_ai: true, status: 'encerrado' }, 'X')).toMatch(/encerrado/);
        expect(sheetUsage({ campaign_id: CAMP, use_in_ai: false, status: 'teste' }, 'X')).toMatch(/desligado/);
        expect(sheetUsage({ campaign_id: CAMP, use_in_ai: true, status: 'vencedor' }, 'Calça')).toBe('Sim — ligada à campanha "Calça".');
    });

    it('telefone da cliente só aparece com o final', () => {
        expect(maskPhone('5598999996010')).toBe('tel. final 6010');
        expect(maskPhone(null)).toBe('sem telefone');
    });
});

describe('link de conexão', () => {
    it('gera links fortes e diferentes', () => {
        const a = newConnectionToken();
        const b = newConnectionToken();
        expect(a).not.toBe(b);
        expect(a).toHaveLength(43);
        expect(looksLikeToken(a)).toBe(true);
    });

    it('o banco só guarda o hash', () => {
        expect(hashToken('abc')).toMatch(/^[0-9a-f]{64}$/);
        expect(hashToken('abc')).toBe(hashToken('abc'));
    });

    it('recusa formatos estranhos sem consultar o banco', async () => {
        const calls = fakeDb();
        for (const bad of ['', 'curto', '../../etc/passwd', 'a'.repeat(80), 'a b'.repeat(20)]) {
            expect(await McpConnectionService.findActive(bad)).toBeNull();
        }
        expect(calls).toHaveLength(0);
    });

    it('só o administrador usa a conexão (por enquanto)', () => {
        expect(canUseMcp({ is_admin: true })).toBe(true);
        expect(canUseMcp({ is_admin: false })).toBe(false);
        expect(canUseMcp(null)).toBe(false);
    });

    it('monta a URL sem barra dupla', () => {
        expect(connectionUrl('TOKEN', 'https://codcontrolpro.bond/')).toBe('https://codcontrolpro.bond/api/mcp/TOKEN');
    });

    it('criar: guarda hash + final e devolve o link só nesta resposta', async () => {
        const calls = fakeDb(call => has(call, 'insert')
            ? { data: { id: CONN, name: 'Claude', token_hint: 'abcd', created_at: '2026-12-06T12:00:00Z', last_used_at: null }, error: null }
            : { data: [], error: null });
        const { url } = await McpConnectionService.create(USER, 'Claude');
        const token = url.split('/api/mcp/')[1];
        expect(looksLikeToken(token)).toBe(true);
        const inserted = payload(findCall(calls, 'mcp_connections', 'insert'), 'insert');
        expect(inserted).toMatchObject({ user_id: USER, token_hash: hashToken(token), token_hint: token.slice(-4) });
        expect(JSON.stringify(calls)).not.toContain(token);
    });

    it('criar: respeita o limite de links ativos', async () => {
        fakeDb(() => ({ data: Array.from({ length: MAX_ACTIVE_CONNECTIONS }, (_, i) => ({ id: String(i) })), error: null }));
        await expect(McpConnectionService.create(USER, 'Claude')).rejects.toThrow(/Limite/);
    });

    it('encontrar: procura pelo hash e ignora links desligados', async () => {
        const token = newConnectionToken();
        const calls = fakeDb(call => has(call, 'select') ? { data: { id: CONN, user_id: USER }, error: null } : { data: null, error: null });
        expect(await McpConnectionService.findActive(token)).toEqual({ id: CONN, user_id: USER });
        expect(has(calls[0], 'eq', 'token_hash', hashToken(token))).toBe(true);
        expect(has(calls[0], 'is', 'revoked_at', null)).toBe(true);
        expect(JSON.stringify(calls)).not.toContain(token);
    });
});

describe('ferramentas (sempre na conta do link)', () => {
    it('ver_regras_da_ia mostra as regras fixas de fechamento', async () => {
        const { text, isError } = await callTool('ver_regras_da_ia');
        expect(isError).toBe(false);
        expect(text).toContain(ORDER_CLOSING_GUARD.trim().slice(0, 60));
    });

    it('listar_produtos só consulta a conta do link', async () => {
        const calls = fakeDb(call => call.table === 'products'
            ? { data: [{ id: PROD, name: 'Calça', status: 'teste', use_in_ai: true, campaign_id: CAMP, regular_price: 139.99, promo_price: 99.99, promo_rule: 'negociacao', sizes: 'P, M', colors: 'Preto', delivery_cities: null, delivery_time: '1 a 2 dias' }], error: null }
            : { data: [{ id: CAMP, name: 'Calça Modeladora' }], error: null });
        const { text } = await callTool('listar_produtos');
        expect(text).toContain(`Calça (id: ${PROD})`);
        expect(text).toContain('Sim — ligada à campanha "Calça Modeladora"');
        expect(calls.length).toBeGreaterThan(0);
        for (const c of calls) expect(has(c, 'eq', 'user_id', USER)).toBe(true);
    });

    it('salvar_produto: recusa campo que não existe antes de tocar no banco', async () => {
        const calls = fakeDb();
        const { isError, text } = await callTool('salvar_produto', { name: 'Calça', user_id: USER });
        expect(isError).toBe(true);
        expect(text).toMatch(/Dados inválidos/);
        expect(calls).toHaveLength(0);
    });

    it('salvar_produto: não mexe em produto de outra conta', async () => {
        const calls = fakeDb(); // a busca filtrada pela conta não acha o produto
        const { text, isError } = await callTool('salvar_produto', { product_id: PROD, regular_price: 10 });
        expect(isError).toBe(true);
        expect(text).toBe('Produto não encontrado nesta conta.');
        expect(has(calls[0], 'eq', 'user_id', USER)).toBe(true);
        expect(calls.some(c => has(c, 'update'))).toBe(false);
    });

    it('salvar_produto: uma campanha só tem um produto', async () => {
        const calls = fakeDb(call => {
            if (call.table === 'campaigns') return { data: { id: CAMP, name: 'Calça Modeladora' }, error: null };
            if (call.table === 'products' && has(call, 'eq', 'campaign_id', CAMP)) return { data: [{ id: 'outro', name: 'Short' }], error: null };
            return { data: null, error: null };
        });
        const { text, isError } = await callTool('salvar_produto', { name: 'Calça', campaign_id: CAMP });
        expect(isError).toBe(true);
        expect(text).toContain('já está ligada ao produto "Short"');
        expect(calls.some(c => has(c, 'insert'))).toBe(false);
    });

    it('salvar_produto: confere a promoção junto com o preço já salvo', async () => {
        fakeDb(call => call.table === 'products'
            ? { data: { id: PROD, user_id: USER, name: 'Calça', regular_price: 99.9, promo_price: null, campaign_id: null, status: 'teste', use_in_ai: true }, error: null }
            : { data: null, error: null });
        const { text, isError } = await callTool('salvar_produto', { product_id: PROD, promo_price: 120 });
        expect(isError).toBe(true);
        expect(text).toMatch(/menor que o preço normal/);
    });

    it('salvar_produto: cria na conta do link e registra no histórico', async () => {
        const saved = { id: PROD, user_id: USER, name: 'Calça', campaign_id: null, status: 'teste', use_in_ai: true, regular_price: 139.99, promo_price: null, offers: [], faqs: [], objections: [] };
        const calls = fakeDb(call => call.table === 'products' && has(call, 'insert') ? { data: saved, error: null } : { data: null, error: null });
        const log = vi.spyOn(console, 'log').mockImplementation(() => {});
        const { text, isError } = await callTool('salvar_produto', { name: 'Calça', regular_price: 139.99 });
        log.mockRestore();
        expect(isError).toBe(false);
        expect(text).toContain('✅ Produto criado: "Calça"');
        expect(payload(findCall(calls, 'products', 'insert'), 'insert')).toEqual({ name: 'Calça', regular_price: 139.99, user_id: USER });
        expect(payload(findCall(calls, 'mcp_audit_log', 'insert'), 'insert')).toMatchObject({ user_id: USER, connection_id: CONN, tool: 'salvar_produto', target_id: PROD });
    });

    it('salvar_campanha: cria DESLIGADA, no único número da conta', async () => {
        const calls = fakeDb(call => {
            if (call.table === 'whatsapp_instances') return { data: [{ id: INST, instance_name: 'loja', display_name: 'Loja', status: 'connected' }], error: null };
            if (call.table === 'campaigns' && has(call, 'insert')) return { data: { id: CAMP, name: 'Calça', is_active: false, instance_id: INST }, error: null };
            return { data: null, error: null };
        });
        const log = vi.spyOn(console, 'log').mockImplementation(() => {});
        const { text, isError } = await callTool('salvar_campanha', { name: 'Calça', trigger_phrase: 'Quero a calça modeladora', system_prompt: 'Você vende a calça modeladora com carinho e sem pressa.' });
        log.mockRestore();
        expect(isError).toBe(false);
        expect(text).toContain('desligada (a IA ainda não usa)');
        expect(payload(findCall(calls, 'campaigns', 'insert'), 'insert')).toMatchObject({ is_active: false, user_id: USER, instance_id: INST });
    });

    it('salvar_campanha: exige a frase do anúncio ao criar', async () => {
        fakeDb(call => call.table === 'whatsapp_instances' ? { data: [{ id: INST }], error: null } : { data: null, error: null });
        const { text, isError } = await callTool('salvar_campanha', { name: 'Calça', system_prompt: 'Você vende a calça modeladora com carinho.' });
        expect(isError).toBe(true);
        expect(text).toMatch(/trigger_phrase/);
    });

    it('salvar_campanha: número de outra conta é recusado', async () => {
        const calls = fakeDb(call => call.table === 'whatsapp_instances' ? { data: [{ id: INST }], error: null } : { data: null, error: null });
        const { isError, text } = await callTool('salvar_campanha', { campaign_id: CAMP, instance_id: OTHER_INST });
        expect(isError).toBe(true);
        expect(text).toMatch(/não encontrado nesta conta/);
        expect(calls.some(c => has(c, 'update'))).toBe(false);
    });

    it('salvar_campanha: avisa quando liga uma campanha sem produto', async () => {
        fakeDb(call => {
            if (call.table === 'whatsapp_instances') return { data: [{ id: INST, display_name: 'Loja' }], error: null };
            if (call.table === 'campaigns' && has(call, 'update')) return { data: { id: CAMP, name: 'Calça', is_active: true, instance_id: INST }, error: null };
            if (call.table === 'campaigns') return { data: { id: CAMP, name: 'Calça' }, error: null };
            if (call.table === 'products') return { data: [], error: null };
            return { data: null, error: null };
        });
        const log = vi.spyOn(console, 'log').mockImplementation(() => {});
        const { text } = await callTool('salvar_campanha', { campaign_id: CAMP, is_active: true });
        log.mockRestore();
        expect(text).toContain('LIGADA no atendimento');
        expect(text).toContain('não tem produto ligado');
    });

    it('salvar_config_ia: só muda a configuração da própria conta', async () => {
        const calls = fakeDb();
        const { isError, text } = await callTool('salvar_config_ia', { config_id: CFG, tone: 'amigável' });
        expect(isError).toBe(true);
        expect(text).toMatch(/não encontrada nesta conta/);
        expect(has(findCall(calls, 'ai_configurations', 'update'), 'eq', 'user_id', USER)).toBe(true);
    });

    it('listar_pedidos não mostra o telefone inteiro da cliente', async () => {
        const calls = fakeDb(() => ({
            data: [{ created_at: '2026-12-06T15:00:00Z', status: 'lancar', customer_name: 'Cliente Teste', customer_phone: '5500999990000', product_name: 'Calça', variation: 'M, Preta', quantity: 1, total_price: 139.99, used_promo: false, city: 'São Luís', state: 'MA', notes: null }],
            error: null,
        }));
        const { text } = await callTool('listar_pedidos', { limite: 5 });
        expect(text).toContain('tel. final 0000');
        expect(text).not.toContain('5500999990000');
        expect(has(calls[0], 'eq', 'user_id', USER)).toBe(true);
        expect(has(calls[0], 'limit', 5)).toBe(true);
    });
});

describe('rota /api/mcp/[link]', () => {
    const token = newConnectionToken();
    const post = (body: unknown, tk = token) => POST(
        new Request(`https://codcontrolpro.bond/api/mcp/${tk}`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json', Accept: 'application/json, text/event-stream' },
            body: typeof body === 'string' ? body : JSON.stringify(body),
        }) as never,
        { params: Promise.resolve({ token: tk }) },
    );
    const db = (assinaturaAtiva: boolean, admin = true) => fakeDb(call => {
        if (call.table === 'mcp_connections' && has(call, 'select')) {
            return has(call, 'eq', 'token_hash', hashToken(token)) ? { data: { id: CONN, user_id: USER }, error: null } : { data: null, error: null };
        }
        if (call.table === 'profiles') return { data: { id: USER, ok: assinaturaAtiva, is_admin: admin }, error: null };
        return { data: null, error: null };
    });
    const ping = { jsonrpc: '2.0', id: 1, method: 'ping' };

    it('link errado → 404', async () => {
        db(true);
        expect((await post(ping, newConnectionToken())).status).toBe(404);
    });

    it('conta que não é administradora → 403', async () => {
        db(true, false);
        const r = await post(ping);
        expect(r.status).toBe(403);
        expect(JSON.stringify(await r.json())).toContain('administrador');
    });

    it('assinatura inativa → 403', async () => {
        db(false);
        expect((await post(ping)).status).toBe(403);
    });

    it('initialize → 200 em JSON', async () => {
        db(true);
        const r = await post({ jsonrpc: '2.0', id: 1, method: 'initialize', params: { protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name: 't', version: '1' } } });
        expect(r.status).toBe(200);
        expect(r.headers.get('content-type')).toContain('application/json');
        const body = await r.json() as JsonRpcResponse;
        expect((body.result as { serverInfo: { name: string } }).serverInfo.name).toBe('codcontrol-crm');
    });

    it('notificação → 202 sem corpo', async () => {
        db(true);
        const r = await post({ jsonrpc: '2.0', method: 'notifications/initialized' });
        expect(r.status).toBe(202);
        expect(await r.text()).toBe('');
    });

    it('JSON quebrado → erro -32700', async () => {
        db(true);
        const r = await post('{oi');
        expect(r.status).toBe(400);
        expect(((await r.json()) as JsonRpcResponse).error?.code).toBe(-32700);
    });
});

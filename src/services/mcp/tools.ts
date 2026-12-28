/**
 * Ferramentas de configuração da conexão MCP: o Claude cadastra produtos
 * (fichas), escreve os manuais de vendas das campanhas e ajusta a configuração
 * geral da IA. As ferramentas do dia a dia ficam em tools-operacao.ts e a lista
 * completa em registry.ts. Tudo sempre filtrado pela conta dona do link.
 * Nada aqui apaga dados ou mostra chaves de API.
 */
import { z } from 'zod';
import { getSupabaseAdmin } from '@/lib/supabase-admin';
import { closingGuardFor, conductGuardFor, humanSalesGuardFor } from '@/lib/constants';
import { formatProductSheet, isSheetActive, formatBRL, type Product } from '@/services/whatsapp/product-sheet';
import { ToolInputError, type McpTool } from './protocol';
import { McpConnectionService } from './connections';

// ── Validação ────────────────────────────────────────────────────────────

const ID = z.string().regex(/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i, 'id inválido');

/** JSON Schema dos argumentos (formato que o Claude lê). */
export function toInputSchema(schema: z.ZodType): Record<string, unknown> {
    const json = z.toJSONSchema(schema) as Record<string, unknown>;
    delete json.$schema;
    return json;
}

export function parseArgs<T>(schema: z.ZodType<T>, args: unknown): T {
    const r = schema.safeParse(args ?? {});
    if (!r.success) {
        const issues = r.error.issues.map(i => `${i.path.join('.') || 'argumentos'}: ${i.message}`).join('; ');
        throw new ToolInputError(`Dados inválidos — ${issues}`);
    }
    return r.data;
}

const optText = (max: number, description: string) => z.string().max(max).nullable().optional().describe(description);
const optMoney = (description: string) => z.number().min(0).max(1_000_000).nullable().optional().describe(description);
const optDate = (description: string) => z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'use AAAA-MM-DD').nullable().optional().describe(description);
const qaList = (description: string) => z.array(z.object({ q: z.string().min(1).max(500), a: z.string().min(1).max(3000) })).max(50).optional().describe(description);

export const saveProductSchema = z.object({
    product_id: ID.optional().describe('Para editar: id do produto (veja listar_produtos). Sem id, cria um produto novo.'),
    name: z.string().min(1).max(120).optional().describe('Nome do produto (obrigatório ao criar).'),
    campaign_id: ID.nullable().optional().describe('Campanha (manual de vendas) deste produto. Cada campanha só pode ter UM produto. Sem campanha, a IA não usa a ficha.'),
    status: z.enum(['teste', 'vencedor', 'pausado', 'encerrado']).optional().describe('Situação do produto. "encerrado" tira a ficha da IA.'),
    use_in_ai: z.boolean().optional().describe('Se a IA usa esta ficha no atendimento.'),
    sku: optText(60, 'Código interno (SKU).'),
    description: optText(4000, 'Descrição do produto.'),
    benefits: optText(4000, 'Benefícios, um por linha.'),
    regular_price: optMoney('Preço normal em reais (ex.: 139.99).'),
    promo_price: optMoney('Preço promocional em reais (ex.: 99.99). Precisa ser menor que o preço normal.'),
    promo_rule: z.enum(['negociacao', 'anunciada']).optional().describe('Quando usar a promoção: "negociacao" = só se a cliente pedir desconto ou achar caro; "anunciada" = a IA já oferece.'),
    promo_starts_at: optDate('Início da promoção (AAAA-MM-DD).'),
    promo_ends_at: optDate('Fim da promoção (AAAA-MM-DD).'),
    offers: z.array(z.object({
        label: z.string().min(1).max(120),
        price: z.number().min(0).max(1_000_000).nullable(),
        link: z.string().url().max(500).regex(/^https:\/\//, 'o link precisa começar com https://').nullable().optional(),
    })).max(10).optional()
        .describe('Kits/ofertas, ex.: [{"label": "2 unidades", "price": 249.9}]. Na venda por link, cada oferta pode ter "link" (link de pagamento dela). Lista vazia apaga.'),
    sale_mode: z.enum(['entrega', 'link', 'orcamento', 'livre']).optional().describe('Como o produto é vendido: "entrega" = paga na entrega (a IA pega CEP, endereço e faz o resumo); "link" = a IA manda o link de pagamento (Kiwify, Hotmart...); "orcamento" = serviço ou orçamento (gráfica, clínica, loja física...): a IA tira dúvidas, pergunta o que a equipe precisa e avisa o dono para mandar o preço; "livre" = do jeito do dono (Correios, paga depois, retirada...): a IA segue as instruções e a ficha, faz o resumo e o pedido aparece em Pedidos.'),
    quote_questions: z.string().max(1000).nullable().optional().describe('Modo "orcamento": o que a IA pergunta antes de passar o pedido de orçamento (ex.: "qual produto, quantidade, tamanho e se já tem a arte"). Modo "livre": o que pedir para fechar o pedido (ex.: "nome, endereço com CEP e CPF"). null apaga.'),
    checkout_url: z.string().url().max(500).regex(/^https:\/\//, 'o link precisa começar com https://').nullable().optional().describe('Venda por link: link de pagamento geral do produto. null apaga.'),
    sizes: optText(300, 'Tamanhos separados por vírgula (ex.: "P, M, G, GG"). Vazio = produto sem tamanho.'),
    colors: optText(300, 'Cores separadas por vírgula (ex.: "Preto, Nude"). Vazio = produto sem cor.'),
    size_guide: optText(4000, 'Tabela de medidas ou como escolher o tamanho.'),
    cost: optMoney('Custo do produto (interno: a IA nunca fala).'),
    logzz_product_code: optText(120, 'Código do produto na Logzz (interno).'),
    payment_terms: optText(1000, 'Como a cliente paga (ex.: "Na entrega, em dinheiro, Pix ou cartão").'),
    delivery_regions: optText(2000, 'Regiões de entrega (texto livre para a IA).'),
    delivery_cities: optText(4000, 'Cidades atendidas, separadas por vírgula (ex.: "São Luís/MA, Raposa/MA"). Vazio = todo o Brasil. O CEP da cliente é conferido com esta lista.'),
    delivery_time: optText(300, 'Prazo de entrega (ex.: "1 a 2 dias").'),
    warranty: optText(1000, 'Garantia.'),
    policies: optText(2000, 'Trocas e devoluções.'),
    availability: optText(300, 'Estoque/disponibilidade (só o que for verdade).'),
    faqs: qaList('Perguntas frequentes: [{"q": "pergunta", "a": "resposta"}]. Lista vazia apaga.'),
    objections: qaList('Objeções e respostas aprovadas: [{"q": "objeção", "a": "resposta"}]. Lista vazia apaga.'),
    approved_arguments: optText(4000, 'Argumentos de venda aprovados.'),
    approved_proofs: optText(4000, 'Provas e depoimentos aprovados (só reais, nunca inventados).'),
}).strict();

export const saveCampaignSchema = z.object({
    campaign_id: ID.optional().describe('Para editar: id da campanha (veja listar_campanhas). Sem id, cria uma campanha nova, DESLIGADA.'),
    name: z.string().min(1).max(120).optional().describe('Nome da campanha (normalmente o nome do produto ou do anúncio). Obrigatório ao criar.'),
    trigger_phrase: z.string().min(3).max(500).optional().describe('Frase do anúncio que identifica esta campanha (ex.: a mensagem pronta do botão do anúncio). Se o número tiver mais de uma campanha ligada, é por ela que a IA descobre de qual produto a cliente fala. Obrigatória ao criar.'),
    system_prompt: z.string().min(20).max(30000).optional().describe('Manual de vendas: como a IA apresenta e vende ESTE produto (tom, primeira mensagem, roteiro, objeções). Os fatos (preço, prazo, garantia, cidades) ficam na ficha do produto. Obrigatório ao criar.'),
    is_active: z.boolean().optional().describe('Liga ou desliga a campanha no atendimento real. Só ligue quando o dono pedir.'),
    instance_id: ID.optional().describe('Número de WhatsApp da campanha. Ao criar, é obrigatório se a conta tiver mais de um número (veja listar_campanhas).'),
}).strict();

const VOICES = ['marin', 'nova', 'shimmer', 'coral', 'sage', 'cedar', 'echo', 'ash', 'alloy', 'onyx', 'fable'] as const;

export const saveAiConfigSchema = z.object({
    config_id: ID.describe('id da configuração (veja ver_config_ia).'),
    bot_name: z.string().min(1).max(60).optional().describe('Nome da atendente quando não há manual de campanha.'),
    system_prompt: z.string().max(20000).optional().describe('Regras gerais da IA para todos os produtos (ficam abaixo das regras fixas e acima do manual da campanha).'),
    tone: z.string().max(60).optional().describe('Tom de voz (ex.: "amigável").'),
    audio_enabled: z.boolean().optional().describe('Responder em áudio para quem manda áudio.'),
    voice_id: z.enum(VOICES).optional().describe('Voz dos áudios.'),
}).strict();

const productIdSchema = z.object({ product_id: ID.describe('id do produto (veja listar_produtos).') }).strict();
const campaignIdSchema = z.object({ campaign_id: ID.describe('id da campanha (veja listar_campanhas).') }).strict();
const emptySchema = z.object({}).strict();
const listOrdersSchema = z.object({
    status: z.string().max(30).optional().describe('Filtrar pela situação (ex.: "lancar" = a lançar na Logzz).'),
    limite: z.number().int().min(1).max(50).optional().describe('Quantos pedidos (padrão 20, máximo 50).'),
}).strict();

// ── Consultas (sempre da conta do link) ─────────────────────────────────

type Row = Record<string, unknown>;
const db = () => getSupabaseAdmin();

async function ownedProduct(userId: string, id: string): Promise<Product | null> {
    const { data } = await db().from('products').select('*').eq('id', id).eq('user_id', userId).maybeSingle();
    return (data as Product | null) ?? null;
}

async function ownedCampaign(userId: string, id: string): Promise<Row | null> {
    const { data } = await db().from('campaigns').select('id, name, trigger_phrase, system_prompt, is_active, instance_id, updated_at').eq('id', id).eq('user_id', userId).maybeSingle();
    return (data as Row | null) ?? null;
}

async function userInstances(userId: string): Promise<Row[]> {
    const { data } = await db().from('whatsapp_instances').select('id, instance_name, display_name, status, provider_type').eq('user_id', userId).neq('provider_type', 'INSTAGRAM');
    return (data as Row[] | null) ?? [];
}

const instanceLabel = (i: Row | undefined) => (i ? String(i.display_name || i.instance_name || i.id) : 'número não encontrado');

/** Telefone da cliente só com o final (o Claude não precisa do número inteiro). */
export function maskPhone(phone: unknown): string {
    const digits = String(phone ?? '').replace(/\D/g, '');
    return digits.length >= 4 ? `tel. final ${digits.slice(-4)}` : 'sem telefone';
}

/** A IA usa esta ficha no atendimento? (e por quê não) */
export function sheetUsage(p: Pick<Product, 'use_in_ai' | 'status' | 'campaign_id'>, campaignName: string | null): string {
    if (!p.campaign_id) return 'Não — o produto não está ligado a nenhuma campanha.';
    if (!isSheetActive(p)) return p.use_in_ai ? 'Não — o produto está encerrado.' : 'Não — "usar na IA" está desligado.';
    return `Sim — ligada à campanha "${campaignName || p.campaign_id}".`;
}

/** Confere preços e datas da promoção já com os valores que vão ficar salvos. */
export function checkPromo(p: Partial<Product>): void {
    const regular = p.regular_price === null || p.regular_price === undefined ? null : Number(p.regular_price);
    const promo = p.promo_price === null || p.promo_price === undefined ? null : Number(p.promo_price);
    if (regular !== null && promo !== null && promo >= regular) {
        throw new ToolInputError(`O preço promocional (${formatBRL(promo)}) precisa ser menor que o preço normal (${formatBRL(regular)}).`);
    }
    if (p.promo_starts_at && p.promo_ends_at && p.promo_starts_at > p.promo_ends_at) {
        throw new ToolInputError('A data de início da promoção é depois da data de fim.');
    }
}

// ── Ferramentas ─────────────────────────────────────────────────────────

const verRegras: McpTool = {
    name: 'ver_regras_da_ia',
    title: 'Ver as regras fixas da IA vendedora',
    description: 'Mostra como a IA monta cada resposta e as regras fixas que valem sempre (verdade comercial, jeito de atender, fechamento do pedido). Leia antes de escrever ou mudar um manual de campanha, para não repetir nem contradizer essas regras.',
    inputSchema: toInputSchema(emptySchema),
    readOnly: true,
    async run(args, ctx) {
        parseArgs(emptySchema, args);
        // "Do meu jeito" tem outro roteiro de fechamento; os demais veem as regras de sempre.
        let accountType: string | null = null;
        try {
            const { data } = await db().from('profiles').select('business_type').eq('id', ctx.userId).maybeSingle();
            accountType = (data as { business_type?: string | null } | null)?.business_type ?? null;
        } catch { /* sem o perfil, mostra as regras padrão */ }
        const mode = accountType === 'livre' ? 'livre' : 'entrega';
        return [
            'COMO A IA MONTA CADA RESPOSTA (de cima para baixo, a de cima manda mais):',
            '1. Regras fixas do sistema (abaixo). Valem sempre, para todos os produtos.',
            '2. Regras gerais da conta (ver_config_ia → system_prompt).',
            '3. FICHA OFICIAL DO PRODUTO: os fatos (preço, promoção, prazo, cidades atendidas, tamanhos, cores, garantia). Fica em salvar_produto.',
            '4. MANUAL DA CAMPANHA: o jeito de vender este produto (tom, primeira mensagem, roteiro, objeções). Fica em salvar_campanha.',
            '5. Avisos do sistema na hora (CEP conferido nos Correios, pedido registrado ou não, tamanho/cor que faltam).',
            '',
            'DICAS PARA UM BOM MANUAL:',
            '- Não repita preço, prazo, cidades ou garantia no manual: escreva na ficha. Assim, quando mudar, muda num lugar só.',
            '- Cada parágrafo da primeira mensagem vira um balão no WhatsApp. Prefira 2 ou 3 parágrafos curtos.',
            mode === 'livre'
                ? '- Esta conta vende "Do meu jeito": escreva nas instruções (ou no manual) como entrega, como o cliente paga, o que pedir para fechar e quando pedir. O sistema cuida do resumo e da confirmação.'
                : '- O sistema já cuida do fechamento (CEP, tamanho/cor, nome, endereço, resumo e confirmação). O manual não precisa de roteiro de fechamento.',
            '- Nunca invente depoimentos, números de clientes, escassez ou prazos de promoção.',
            '',
            'REGRAS FIXAS DO SISTEMA:',
            conductGuardFor(mode).trim(),
            humanSalesGuardFor(mode).trim(),
            closingGuardFor(mode).trim(),
        ].join('\n');
    },
};

const listarProdutos: McpTool = {
    name: 'listar_produtos',
    title: 'Listar produtos',
    description: 'Lista os produtos (fichas) da loja com preço, promoção, tamanhos, cores, cidades atendidas, campanha ligada e se a IA usa a ficha.',
    inputSchema: toInputSchema(emptySchema),
    readOnly: true,
    async run(args, ctx) {
        parseArgs(emptySchema, args);
        const { data, error } = await db().from('products')
            .select('id, name, status, use_in_ai, campaign_id, regular_price, promo_price, promo_rule, sizes, colors, delivery_cities, delivery_time')
            .eq('user_id', ctx.userId).order('created_at', { ascending: false });
        if (error) throw new Error(error.message);
        const products = (data || []) as Product[];
        if (!products.length) return 'Nenhum produto cadastrado ainda. Use salvar_produto para criar o primeiro.';
        const { data: camps } = await db().from('campaigns').select('id, name').eq('user_id', ctx.userId);
        const campName = new Map(((camps || []) as Row[]).map(c => [String(c.id), String(c.name)]));
        return products.map(p => {
            const camp = p.campaign_id ? campName.get(p.campaign_id) || null : null;
            return [
                `- ${p.name} (id: ${p.id})`,
                `  Situação: ${p.status} | IA usa a ficha? ${sheetUsage(p, camp)}`,
                `  Preço: ${formatBRL(p.regular_price) || 'não informado'}${p.promo_price ? ` | Promoção: ${formatBRL(p.promo_price)} (${p.promo_rule || 'sem regra'})` : ''}`,
                `  Tamanhos: ${p.sizes || '—'} | Cores: ${p.colors || '—'} | Prazo: ${p.delivery_time || '—'}`,
                `  Cidades atendidas: ${p.delivery_cities || 'todo o Brasil'}`,
            ].join('\n');
        }).join('\n');
    },
};

const verProduto: McpTool = {
    name: 'ver_produto',
    title: 'Ver a ficha completa de um produto',
    description: 'Mostra todos os campos da ficha de um produto e como a IA lê essa ficha no atendimento.',
    inputSchema: toInputSchema(productIdSchema),
    readOnly: true,
    async run(args, ctx) {
        const { product_id } = parseArgs(productIdSchema, args);
        const p = await ownedProduct(ctx.userId, product_id);
        if (!p) throw new ToolInputError('Produto não encontrado nesta conta.');
        const camp = p.campaign_id ? await ownedCampaign(ctx.userId, p.campaign_id) : null;
        const fields: Row = { ...p };
        delete fields.user_id;
        return [
            `FICHA: ${p.name}`,
            `IA usa a ficha? ${sheetUsage(p, camp ? String(camp.name) : null)}`,
            '',
            'CAMPOS SALVOS:',
            JSON.stringify(fields, null, 2),
            '',
            'COMO A IA LÊ ESTA FICHA:',
            formatProductSheet(p),
        ].join('\n');
    },
};

const salvarProduto: McpTool = {
    name: 'salvar_produto',
    title: 'Criar ou editar um produto',
    description: 'Cria um produto novo (sem product_id) ou muda só os campos informados de um produto existente. Use apenas fatos que o dono informou: nunca invente preço, prazo, garantia, estoque ou depoimentos. Mostre ao dono o que vai salvar antes de usar esta ferramenta.',
    inputSchema: toInputSchema(saveProductSchema),
    readOnly: false,
    async run(args, ctx) {
        const input = parseArgs(saveProductSchema, args);
        const { product_id, ...rest } = input;
        const row = Object.fromEntries(Object.entries(rest).filter(([, v]) => v !== undefined)) as Partial<Product>;
        const fields = Object.keys(row);
        if (!product_id && !row.name) throw new ToolInputError('Para criar um produto, informe pelo menos o nome (name).');
        if (product_id && !fields.length) throw new ToolInputError('Nada para mudar: informe pelo menos um campo.');

        const existing = product_id ? await ownedProduct(ctx.userId, product_id) : null;
        if (product_id && !existing) throw new ToolInputError('Produto não encontrado nesta conta.');
        checkPromo({ ...(existing || {}), ...row });

        let campaignName: string | null = null;
        const campaignId = row.campaign_id !== undefined ? row.campaign_id : existing?.campaign_id ?? null;
        if (campaignId) {
            const camp = await ownedCampaign(ctx.userId, campaignId);
            if (!camp) throw new ToolInputError('Campanha não encontrada nesta conta (veja listar_campanhas).');
            campaignName = String(camp.name);
            if (row.campaign_id) {
                let q = db().from('products').select('id, name').eq('user_id', ctx.userId).eq('campaign_id', campaignId);
                if (product_id) q = q.neq('id', product_id);
                const { data: others } = await q.limit(1);
                const other = (others as Row[] | null)?.[0];
                if (other) throw new ToolInputError(`A campanha "${campaignName}" já está ligada ao produto "${String(other.name)}". Cada campanha só pode ter um produto: desligue o outro antes (campaign_id: null).`);
            }
        }

        const now = new Date().toISOString();
        const { data, error } = product_id
            ? await db().from('products').update({ ...row, updated_at: now }).eq('id', product_id).eq('user_id', ctx.userId).select('*').single()
            : await db().from('products').insert({ ...row, user_id: ctx.userId }).select('*').single();
        if (error || !data) throw new Error(error?.message || 'falha ao salvar o produto');
        const saved = data as Product;

        await McpConnectionService.audit(ctx, 'salvar_produto', saved.id, `Produto "${saved.name}" ${product_id ? 'atualizado' : 'criado'} | campos: ${fields.join(', ')}`);
        return [
            `✅ Produto ${product_id ? 'atualizado' : 'criado'}: "${saved.name}" (id: ${saved.id})`,
            `Campos salvos: ${fields.join(', ')}`,
            `IA usa a ficha? ${sheetUsage(saved, campaignName)}`,
            '',
            'COMO A IA VAI LER ESTA FICHA:',
            formatProductSheet(saved),
        ].join('\n');
    },
};

const listarCampanhas: McpTool = {
    name: 'listar_campanhas',
    title: 'Listar campanhas e números de WhatsApp',
    description: 'Lista as campanhas (manuais de vendas) com o produto ligado, se estão ligadas e o número de WhatsApp de cada uma. Também lista os números de WhatsApp da conta.',
    inputSchema: toInputSchema(emptySchema),
    readOnly: true,
    async run(args, ctx) {
        parseArgs(emptySchema, args);
        const [instances, campsRes, prodsRes] = await Promise.all([
            userInstances(ctx.userId),
            db().from('campaigns').select('id, name, trigger_phrase, system_prompt, is_active, instance_id').eq('user_id', ctx.userId).order('created_at', { ascending: false }),
            db().from('products').select('name, campaign_id').eq('user_id', ctx.userId),
        ]);
        const camps = (campsRes.data || []) as Row[];
        const productByCampaign = new Map(((prodsRes.data || []) as Row[]).filter(p => p.campaign_id).map(p => [String(p.campaign_id), String(p.name)]));
        const lines = [
            'NÚMEROS DE WHATSAPP DA CONTA:',
            ...(instances.length
                ? instances.map(i => `- ${instanceLabel(i)} (id: ${String(i.id)}) — ${i.status === 'connected' ? 'conectado' : 'desconectado'}`)
                : ['- nenhum número cadastrado']),
            '',
            'CAMPANHAS:',
        ];
        if (!camps.length) lines.push('- nenhuma campanha ainda. Use salvar_campanha para criar.');
        for (const c of camps) {
            const prompt = String(c.system_prompt || '');
            lines.push(
                `- ${String(c.name)} (id: ${String(c.id)}) — ${c.is_active ? 'LIGADA' : 'desligada'}`,
                `  Número: ${instanceLabel(instances.find(i => i.id === c.instance_id))} | Produto: ${productByCampaign.get(String(c.id)) || 'nenhum (a IA vende sem ficha!)'}`,
                `  Palavras do anúncio: ${c.trigger_phrase || '—'} | Manual: ${prompt.length} caracteres — "${prompt.slice(0, 120).replace(/\s+/g, ' ')}${prompt.length > 120 ? '…' : ''}"`,
            );
        }
        return lines.join('\n');
    },
};

const verCampanha: McpTool = {
    name: 'ver_campanha',
    title: 'Ver o manual completo de uma campanha',
    description: 'Mostra o manual de vendas completo de uma campanha, o produto ligado e o número de WhatsApp.',
    inputSchema: toInputSchema(campaignIdSchema),
    readOnly: true,
    async run(args, ctx) {
        const { campaign_id } = parseArgs(campaignIdSchema, args);
        const c = await ownedCampaign(ctx.userId, campaign_id);
        if (!c) throw new ToolInputError('Campanha não encontrada nesta conta.');
        const [{ data: prods }, instances] = await Promise.all([
            db().from('products').select('id, name').eq('user_id', ctx.userId).eq('campaign_id', campaign_id),
            userInstances(ctx.userId),
        ]);
        const prod = (prods as Row[] | null)?.[0];
        return [
            `CAMPANHA: ${String(c.name)} (id: ${String(c.id)}) — ${c.is_active ? 'LIGADA' : 'desligada'}`,
            `Número: ${instanceLabel(instances.find(i => i.id === c.instance_id))}`,
            `Produto ligado: ${prod ? `${String(prod.name)} (id: ${String(prod.id)})` : 'nenhum'}`,
            `Palavras do anúncio: ${c.trigger_phrase || '—'}`,
            '',
            'MANUAL DE VENDAS:',
            String(c.system_prompt || ''),
        ].join('\n');
    },
};

const salvarCampanha: McpTool = {
    name: 'salvar_campanha',
    title: 'Criar ou editar uma campanha',
    description: 'Cria uma campanha nova (sem campaign_id; ela nasce DESLIGADA) ou muda só os campos informados. O manual (system_prompt) diz como vender o produto; os fatos ficam na ficha do produto. Leia ver_regras_da_ia antes de escrever um manual. Mostre o manual ao dono antes de salvar e só ligue a campanha (is_active: true) quando ele pedir.',
    inputSchema: toInputSchema(saveCampaignSchema),
    readOnly: false,
    async run(args, ctx) {
        const input = parseArgs(saveCampaignSchema, args);
        const { campaign_id, ...rest } = input;
        const row = Object.fromEntries(Object.entries(rest).filter(([, v]) => v !== undefined)) as Row;
        const fields = Object.keys(row);
        const instances = await userInstances(ctx.userId);

        if (row.instance_id && !instances.some(i => i.id === row.instance_id)) {
            throw new ToolInputError('Número de WhatsApp não encontrado nesta conta (veja listar_campanhas).');
        }

        let saved: Row;
        if (campaign_id) {
            if (!fields.length) throw new ToolInputError('Nada para mudar: informe pelo menos um campo.');
            if (!(await ownedCampaign(ctx.userId, campaign_id))) throw new ToolInputError('Campanha não encontrada nesta conta.');
            const { data, error } = await db().from('campaigns').update({ ...row, updated_at: new Date().toISOString() })
                .eq('id', campaign_id).eq('user_id', ctx.userId).select('id, name, is_active, instance_id').single();
            if (error || !data) throw new Error(error?.message || 'falha ao salvar a campanha');
            saved = data as Row;
        } else {
            if (!row.name || !row.trigger_phrase || !row.system_prompt) {
                throw new ToolInputError('Para criar uma campanha, informe o nome (name), a frase do anúncio (trigger_phrase) e o manual de vendas (system_prompt).');
            }
            if (!row.instance_id) {
                if (instances.length !== 1) {
                    throw new ToolInputError(instances.length
                        ? 'A conta tem mais de um número de WhatsApp: informe instance_id (veja listar_campanhas).'
                        : 'A conta não tem número de WhatsApp cadastrado. Conecte um número no CRM antes.');
                }
                row.instance_id = instances[0].id;
            }
            const { data, error } = await db().from('campaigns').insert({ is_active: false, ...row, user_id: ctx.userId })
                .select('id, name, is_active, instance_id').single();
            if (error || !data) throw new Error(error?.message || 'falha ao criar a campanha');
            saved = data as Row;
        }

        await McpConnectionService.audit(ctx, 'salvar_campanha', String(saved.id), `Campanha "${String(saved.name)}" ${campaign_id ? 'atualizada' : 'criada'} | campos: ${fields.join(', ')}${row.is_active !== undefined ? ` | ligada=${String(row.is_active)}` : ''}`);
        let warning = '';
        if (saved.is_active) {
            const { data: linked } = await db().from('products').select('id').eq('user_id', ctx.userId).eq('campaign_id', String(saved.id)).limit(1);
            if (!(linked as Row[] | null)?.length) {
                warning = '⚠️ Atenção: a campanha está LIGADA, mas não tem produto ligado. A IA vai vender sem a ficha oficial (sem preço e prazo conferidos). Ligue um produto com salvar_produto (campaign_id).';
            }
        }
        return [
            `✅ Campanha ${campaign_id ? 'atualizada' : 'criada'}: "${String(saved.name)}" (id: ${String(saved.id)})`,
            `Campos salvos: ${fields.join(', ') || 'nenhum'}`,
            `Situação: ${saved.is_active ? 'LIGADA no atendimento' : 'desligada (a IA ainda não usa)'} | Número: ${instanceLabel(instances.find(i => i.id === saved.instance_id))}`,
            warning,
            campaign_id ? '' : 'Próximo passo: ligue um produto a esta campanha com salvar_produto (campaign_id).',
        ].filter(Boolean).join('\n');
    },
};

const verConfigIa: McpTool = {
    name: 'ver_config_ia',
    title: 'Ver a configuração geral da IA',
    description: 'Mostra a configuração geral da IA vendedora (nome, regras gerais, tom, áudio e voz). Chaves de API nunca aparecem.',
    inputSchema: toInputSchema(emptySchema),
    readOnly: true,
    async run(args, ctx) {
        parseArgs(emptySchema, args);
        const [{ data, error }, instances] = await Promise.all([
            db().from('ai_configurations').select('id, instance_id, bot_name, system_prompt, tone, language, is_active, audio_enabled, voice_id').eq('user_id', ctx.userId),
            userInstances(ctx.userId),
        ]);
        if (error) throw new Error(error.message);
        const configs = (data || []) as Row[];
        if (!configs.length) return 'Nenhuma configuração de IA ainda. Crie pela tela "IA" do CRM.';
        return configs.map(c => [
            `CONFIGURAÇÃO (id: ${String(c.id)}) — número: ${c.instance_id ? instanceLabel(instances.find(i => i.id === c.instance_id)) : 'todos os números'}`,
            `IA ${c.is_active ? 'LIGADA' : 'DESLIGADA'} (ligar/desligar: ferramenta ligar_ia, só com acesso total)`,
            `Nome da atendente: ${c.bot_name || '—'} | Tom: ${c.tone || '—'} | Áudio: ${c.audio_enabled ? `sim (voz ${c.voice_id || 'padrão'})` : 'não'}`,
            'Regras gerais:',
            String(c.system_prompt || '(vazio)'),
        ].join('\n')).join('\n\n');
    },
};

const salvarConfigIa: McpTool = {
    name: 'salvar_config_ia',
    title: 'Mudar a configuração geral da IA',
    description: 'Muda só os campos informados da configuração geral da IA (nome da atendente, regras gerais, tom, áudio, voz). Para ligar ou desligar a IA use ligar_ia. Mostre ao dono o que vai mudar antes de salvar.',
    inputSchema: toInputSchema(saveAiConfigSchema),
    readOnly: false,
    async run(args, ctx) {
        const { config_id, ...rest } = parseArgs(saveAiConfigSchema, args);
        const row = Object.fromEntries(Object.entries(rest).filter(([, v]) => v !== undefined));
        const fields = Object.keys(row);
        if (!fields.length) throw new ToolInputError('Nada para mudar: informe pelo menos um campo.');
        const { data, error } = await db().from('ai_configurations').update({ ...row, updated_at: new Date().toISOString() })
            .eq('id', config_id).eq('user_id', ctx.userId).select('id').maybeSingle();
        if (error) throw new Error(error.message);
        if (!data) throw new ToolInputError('Configuração não encontrada nesta conta (veja ver_config_ia).');
        await McpConnectionService.audit(ctx, 'salvar_config_ia', config_id, `Configuração da IA atualizada | campos: ${fields.join(', ')}`);
        return `✅ Configuração da IA atualizada. Campos salvos: ${fields.join(', ')}`;
    },
};

const listarPedidos: McpTool = {
    name: 'listar_pedidos',
    title: 'Listar pedidos',
    description: 'Lista os pedidos mais recentes (cliente, produto, valor, cidade, situação e observações), com o order_id para mudar a situação (atualizar_pedido) e o contact_id para ver a conversa.',
    inputSchema: toInputSchema(listOrdersSchema),
    readOnly: true,
    async run(args, ctx) {
        const { status, limite } = parseArgs(listOrdersSchema, args);
        let q = db().from('orders')
            .select('id, contact_id, created_at, status, customer_name, customer_phone, product_name, variation, quantity, total_price, used_promo, city, state, notes')
            .eq('user_id', ctx.userId).order('created_at', { ascending: false }).limit(limite ?? 20);
        if (status) q = q.eq('status', status);
        const { data, error } = await q;
        if (error) throw new Error(error.message);
        const orders = (data || []) as Row[];
        if (!orders.length) return status ? `Nenhum pedido com a situação "${status}".` : 'Nenhum pedido ainda.';
        return orders.map(o => {
            const when = new Date(String(o.created_at)).toLocaleString('pt-BR', { timeZone: 'America/Sao_Paulo', day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' });
            const product = `${String(o.product_name || 'produto?')}${o.variation ? ` — ${String(o.variation)}` : ''}${Number(o.quantity) > 1 ? ` (x${String(o.quantity)})` : ''}`;
            const value = `${formatBRL(o.total_price as number | null) || 'valor?'}${o.used_promo ? ' (promoção)' : ''}`;
            const notes = o.notes ? ` | Obs.: ${String(o.notes).slice(0, 160)}` : '';
            return `- ${when} | ${String(o.status)} | ${String(o.customer_name || 'sem nome')} | ${maskPhone(o.customer_phone)} | ${product} | ${value} | ${[o.city, o.state].filter(Boolean).join('/')}${notes} (order_id: ${String(o.id)}${o.contact_id ? ` | contact_id: ${String(o.contact_id)}` : ''})`;
        }).join('\n');
    },
};

/** Ferramentas de configuração (produtos, campanhas, IA). A lista completa fica em registry.ts. */
export const CONFIG_TOOLS: McpTool[] = [
    verRegras, listarProdutos, verProduto, salvarProduto,
    listarCampanhas, verCampanha, salvarCampanha,
    verConfigIa, salvarConfigIa, listarPedidos,
];

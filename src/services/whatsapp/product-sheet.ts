/**
 * P0.3 — Ficha de Produto: tipos e formatação (funções puras, testáveis).
 * A ficha é a fonte oficial dos fatos comerciais que a IA pode falar.
 * Campos internos (custo, código Logzz) NUNCA entram no texto da IA.
 */

import { parseCoverageList, hasCoverageRestriction } from '@/services/logistics/coverage';

export type ProductStatus = 'teste' | 'vencedor' | 'pausado' | 'encerrado';
export type PromoRule = 'negociacao' | 'anunciada';

export interface QA { q: string; a: string }
export interface Offer { label: string; price: number | null; /** Venda por link: link de pagamento desta oferta. */ link?: string | null }

/**
 * Como o produto é vendido: entrega com pagamento na entrega (padrão), link de pagamento,
 * orçamento/atendimento (serviço, gráfica, clínica...: a IA tira dúvidas, junta o que
 * a equipe precisa e passa o pedido de orçamento para o dono) ou do jeito do dono
 * ('livre': envio pelos Correios, paga depois, retirada...; a IA segue o que ele escreveu).
 */
export type SaleMode = 'entrega' | 'link' | 'orcamento' | 'livre';

export const SALE_MODES: readonly SaleMode[] = ['entrega', 'link', 'orcamento', 'livre'];

export interface Product {
    id: string;
    user_id: string;
    campaign_id: string | null;
    name: string;
    sku: string | null;
    status: ProductStatus;
    description: string | null;
    benefits: string | null;
    regular_price: number | null;
    promo_price: number | null;
    promo_rule?: PromoRule | null;
    promo_starts_at?: string | null; // YYYY-MM-DD
    promo_ends_at?: string | null;   // YYYY-MM-DD
    offers: Offer[] | null;
    sizes?: string | null;       // "P, M, G, GG"
    colors?: string | null;      // "Preto, Nude"
    size_guide?: string | null;  // tabela de medidas / como escolher
    cost: number | null;
    logzz_product_code: string | null;
    payment_terms: string | null;
    delivery_regions: string | null;
    delivery_cities?: string | null; // cidades onde a Logzz entrega (vazio = todo o Brasil)
    delivery_time: string | null;
    warranty: string | null;
    policies: string | null;
    availability: string | null;
    faqs: QA[] | null;
    objections: QA[] | null;
    approved_arguments: string | null;
    approved_proofs: string | null;
    use_in_ai: boolean;
    sale_mode?: SaleMode | null;
    checkout_url?: string | null;
    /** Orçamento: o que a IA pergunta antes de passar o pedido para a equipe. Do meu jeito: o que pedir para fechar. */
    quote_questions?: string | null;
}

export const PRODUCT_STATUS_LABELS: Record<ProductStatus, string> = {
    teste: 'Em teste',
    vencedor: 'Vencedor',
    pausado: 'Pausado',
    encerrado: 'Encerrado',
};

export const PROMO_RULE_LABELS: Record<PromoRule, string> = {
    negociacao: 'Só quando o cliente pedir desconto ou achar caro',
    anunciada: 'Anunciar a promoção (está em vigor)',
};

/** Data de hoje em Brasília, no formato YYYY-MM-DD. */
export function todayBR(now: Date = new Date()): string {
    return new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Sao_Paulo' }).format(now);
}

function formatDateBR(iso: string): string {
    const [y, m, d] = iso.slice(0, 10).split('-');
    return `${d}/${m}/${y}`;
}

/** Promoção existe hoje? (preço preenchido e dentro do período, se houver). */
export function isPromoActive(p: Pick<Product, 'promo_price' | 'promo_starts_at' | 'promo_ends_at'>, now: Date = new Date()): boolean {
    if (p.promo_price === null || p.promo_price === undefined) return false;
    const today = todayBR(now);
    if (p.promo_starts_at && today < p.promo_starts_at.slice(0, 10)) return false;
    if (p.promo_ends_at && today > p.promo_ends_at.slice(0, 10)) return false;
    return true;
}

/** A ficha só vai para a IA se estiver marcada e o produto não estiver encerrado. */
export function isSheetActive(p: Pick<Product, 'use_in_ai' | 'status'> | null | undefined): boolean {
    return !!p && p.use_in_ai === true && p.status !== 'encerrado';
}

export function formatBRL(value: number | string | null | undefined): string | null {
    if (value === null || value === undefined || value === '') return null;
    const n = typeof value === 'string' ? Number(value) : value;
    if (!Number.isFinite(n)) return null;
    return n.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
}

/** Converte "97,90" / "1.297,90" / "97.9" em número. Vazio → null. */
export function parseBRL(input: string | null | undefined): number | null {
    const raw = (input || '').replace(/[R$\s]/g, '');
    if (!raw) return null;
    const normalized = raw.includes(',') ? raw.replace(/\./g, '').replace(',', '.') : raw;
    const n = Number(normalized);
    return Number.isFinite(n) ? Math.round(n * 100) / 100 : null;
}

function clean(s: string | null | undefined): string {
    return (s || '').trim();
}

/** "P, M; G / GG" → ["P", "M", "G", "GG"] (sem repetidos). */
export function parseOptionList(s: string | null | undefined): string[] {
    const items = (s || '').split(/[,;/\n]+/).map(x => x.trim()).filter(Boolean);
    return [...new Set(items)];
}

function fold(s: string): string {
    return s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
}

function escapeRegExp(s: string): string {
    return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

/** A escolha da cliente cita uma das opções? (palavra inteira, sem acento/maiúscula). */
/**
 * Padrão de uma opção aceitando plural e masculino/feminino: na conversa a
 * cliente diz "preta" para "Preto" e "nude" para "Nudes".
 */
function optionPattern(opt: string): string {
    const o = fold(opt).trim();
    const base = o.length > 2 && o.endsWith('s') ? o.slice(0, -1) : o;
    const stem = base.length > 2 && /[oa]$/.test(base) ? `${escapeRegExp(base.slice(0, -1))}[oa]` : escapeRegExp(base);
    return `${stem}s?`;
}

export function matchesOption(choice: string | null | undefined, options: string[]): boolean {
    const text = fold(choice || '');
    if (!text) return false;
    return options.some(opt => fold(opt).trim() && new RegExp(`(^|[^a-z0-9])${optionPattern(opt)}([^a-z0-9]|$)`).test(text));
}

/** Primeira opção da ficha que aparece no texto (ex.: o tamanho escrito no resumo). */
export function findOption(text: string | null | undefined, options: string[]): string | null {
    return options.find(opt => matchesOption(text, [opt])) ?? null;
}

/**
 * Monta o bloco "FICHA OFICIAL DO PRODUTO" injetado antes do manual da campanha.
 * Só inclui o que foi preenchido. Campos vazios viram "não informado" apenas
 * nos itens críticos (preço, prazo, garantia), para a IA saber que deve confirmar.
 */
export function saleModeOf(p: Pick<Product, 'sale_mode'> | null | undefined): SaleMode {
    const mode = p?.sale_mode;
    return mode && SALE_MODES.includes(mode) ? mode : 'entrega';
}

/** Links de pagamento cadastrados no produto (o geral e os das ofertas). */
export function checkoutLinks(p: Pick<Product, 'checkout_url' | 'offers'> | null | undefined): string[] {
    if (!p) return [];
    return [p.checkout_url, ...(p.offers || []).map(o => o?.link)].map(l => clean(l)).filter((l): l is string => !!l);
}

export function formatProductSheet(p: Product, now: Date = new Date()): string {
    const lines: string[] = [];
    const add = (label: string, value: string | null | undefined) => {
        const v = clean(value);
        if (v) lines.push(`- ${label}: ${v}`);
    };
    const critical = (label: string, value: string | null | undefined) => {
        lines.push(`- ${label}: ${clean(value) || 'NÃO INFORMADO (diga que essa informação você não tem aqui agora; não invente)'}`);
    };

    const mode = saleModeOf(p);
    const byLink = mode === 'link';
    const byQuote = mode === 'orcamento';
    const ownWay = mode === 'livre';
    lines.push('━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━');
    lines.push(`FICHA OFICIAL ${byQuote ? 'DO NEGÓCIO / SERVIÇO' : 'DO PRODUTO'}: ${clean(p.name)}`);
    lines.push('Estes são os ÚNICOS fatos comerciais que você pode afirmar. Se algo não estiver aqui nem no manual, não invente.');
    lines.push('PRIORIDADE: se o manual da campanha disser outro preço, prazo, garantia, oferta ou promoção, VALE ESTA FICHA.');
    lines.push('━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━');

    add('O que é', p.description);
    add('Benefícios', p.benefits);

    const regular = formatBRL(p.regular_price);
    const promo = isPromoActive(p, now) ? formatBRL(p.promo_price) : null;
    const until = p.promo_ends_at ? ` (válida até ${formatDateBR(p.promo_ends_at)})` : '';

    if (byQuote && !regular && !promo) {
        // Orçamento: sem preço fixo, quem passa o valor é a equipe.
        lines.push('- Preço: NÃO há preço fixo. Nunca diga valor nem faixa de preço que não esteja nesta ficha: diga que a equipe faz o orçamento certinho.');
    } else if (!regular) {
        // Sem preço normal: o preço promocional é o único preço.
        critical('Preço', promo);
    } else {
        critical('Preço', regular);
        if (!promo) {
            lines.push('- Promoção: nenhuma ativa. Não ofereça desconto.');
        } else if (p.promo_rule === 'anunciada') {
            lines.push(`- PROMOÇÃO EM VIGOR${until}: ${promo} (de ${regular}). Pode anunciar o "de/por" desde o início.`);
        } else {
            lines.push(`- Preço promocional disponível${until}: ${promo}.`);
            lines.push('  COMO USAR: apresente SEMPRE o preço normal primeiro e não mencione a promoção de início.');
            lines.push('  Na PRIMEIRA reclamação de preço ou PRIMEIRO pedido de desconto ("tá caro", "achei caro", "faz mais barato?", "tem desconto?", "vi por R$ X em outro lugar", "só tenho R$ X"), NÃO baixe ainda:');
            lines.push(`  acolha, mostre o valor com 1 ou 2 benefícios desta ficha ligados ao que ela contou, ${byLink ? 'lembre que o pagamento é seguro, pelo link' : byQuote ? 'mostre o que está incluído no serviço' : ownWay ? 'lembre como funciona o pagamento (do jeito que o dono explicou)' : 'lembre que ela só paga quando receber'}`);
            lines.push('  e pergunte se, conseguindo uma condição especial, ela já fecha o pedido.');
            lines.push(`  Libere o ${promo} se ela insistir no preço ou pedir desconto de novo, se disser que fecha com a condição especial,`);
            lines.push('  ou se estiver desistindo da compra ("não tenho esse dinheiro", "vou deixar pra depois", "aí não dá").');
            lines.push(`  Ao liberar, trate como condição especial da loja, sem inventar prazo ou escassez, e já conduza para fechar o pedido. Nunca ofereça menos que ${promo}.`);
            lines.push(`  OFERTA DA CLIENTE: se ela disser quanto paga por 1 unidade ("pago 130", "faz por 130?", "vi por 130 em outro lugar") e o valor for de ${promo} até ${regular}, aceite o valor DELA na hora ("Fechado! Faço por R$ X pra você 😊") e já siga para o pedido. Não ofereça menos do que ela pediu.`);
            lines.push(`  Se o valor dela for abaixo de ${promo}, ofereça ${promo} como condição especial (nunca menos). O valor combinado é o que vai no resumo do pedido.`);
        }
    }

    const offers = (p.offers || []).filter(o => clean(o?.label));
    if (offers.length) {
        lines.push('- Ofertas/kits disponíveis:');
        for (const o of offers) {
            const price = formatBRL(o.price);
            const link = byLink ? clean(o.link) : null;
            lines.push(`  • ${clean(o.label)}${price ? ` — ${price}` : ''}${link ? ` — link de pagamento: ${link}` : ''}`);
        }
    }

    const sizes = parseOptionList(p.sizes);
    const colors = parseOptionList(p.colors);
    if (sizes.length) {
        lines.push(`- Tamanhos disponíveis: ${sizes.join(', ')}. Ofereça SOMENTE estes tamanhos.`);
        const guide = clean(p.size_guide);
        if (guide) lines.push(`- Tabela de medidas / como escolher o tamanho: ${guide}`);
        else lines.push('- NÃO há tabela de medidas: NUNCA indique tamanho pelo peso, altura ou numeração (você não tem essa informação). Pergunte qual tamanho ela costuma usar (P, M, G...) e ofereça esse. Se ela não souber, diga que vai confirmar a tabela de medidas com a equipe.');
    }
    if (colors.length) lines.push(`- Cores disponíveis: ${colors.join(', ')}. Ofereça SOMENTE estas cores.`);
    if (sizes.length || colors.length) {
        const what = [sizes.length ? 'o tamanho' : '', colors.length ? 'a cor' : ''].filter(Boolean).join(' e ');
        lines.push(byLink
            ? `- ANTES DE MANDAR O LINK: pergunte e confirme ${what}.`
            : byQuote
                ? `- NO PEDIDO DE ORÇAMENTO: pergunte e confirme ${what} e coloque no resumo.`
                : `- NO PEDIDO: pergunte e confirme ${what} antes do resumo, e coloque no "Resumo do pedido".`);
    }

    if (byLink) {
        lines.push('- COMO COMPRAR: pelo LINK DE PAGAMENTO (não é pago na entrega). A cliente paga e preenche os dados no próprio link.');
        const general = clean(p.checkout_url);
        if (general) lines.push(`- Link de pagamento${offers.some(o => clean(o.link)) ? ' (quando ela não escolher uma oferta específica)' : ''}: ${general}`);
        if (!checkoutLinks(p).length) lines.push('- NENHUM LINK CADASTRADO: não mande link nenhum; se ela quiser comprar, diga que vai chamar uma pessoa da equipe.');
    }
    if (ownWay) {
        lines.push('- COMO VENDE: do jeito do dono. Entrega, pagamento e dados: siga o que está nesta ficha, no manual e nas instruções dele.');
        const data = clean(p.quote_questions);
        if (data) lines.push(`- O QUE PEDIR PARA FECHAR O PEDIDO (peça só isto): ${data}`);
        add('Forma de pagamento', p.payment_terms);
    } else if (byQuote) {
        lines.push('- COMO FUNCIONA: atendimento e ORÇAMENTO. Não é venda na entrega nem por link: você tira as dúvidas, pergunta o que a equipe precisa e passa o pedido de orçamento. Quem dá o preço final é a equipe.');
        const qs = clean(p.quote_questions);
        lines.push(qs
            ? `- O QUE PERGUNTAR PARA O ORÇAMENTO (do jeito que o dono pediu): ${qs}`
            : '- O QUE PERGUNTAR PARA O ORÇAMENTO: o que a pessoa precisa, a quantidade (se fizer sentido) e para quando precisa.');
        add('Forma de pagamento', p.payment_terms);
    } else {
        critical('Forma de pagamento', p.payment_terms);
    }
    add(byQuote ? 'Cidades/regiões atendidas' : 'Regiões atendidas', p.delivery_regions);
    const coverage = parseCoverageList(p.delivery_cities);
    if (mode === 'entrega' && hasCoverageRestriction(coverage)) {
        const names = [...coverage.states.map(uf => `${uf} (estado todo)`), ...coverage.cities.map(c => (c.uf ? `${c.city}/${c.uf}` : c.city))];
        const list = names.length <= 30 ? `: ${names.join(', ')}` : ' (lista grande cadastrada no sistema)';
        lines.push(`- ENTREGA SÓ EM ALGUMAS CIDADES${list}.`);
        lines.push('  Quando a cliente quiser comprar, peça o CEP PRIMEIRO, antes dos outros dados: o sistema confere nos Correios se entregamos lá. Nunca confirme entrega numa cidade fora da lista.');
    }
    if (ownWay) {
        // Sem "NÃO INFORMADO": o prazo e a garantia podem estar nas instruções do dono.
        add('Prazo de entrega', p.delivery_time);
        add('Garantia', p.warranty);
        add('Políticas (troca, devolução, frete)', p.policies);
        add('Disponibilidade', p.availability);
    } else if (byQuote) {
        add('Prazo de produção/entrega', p.delivery_time);
        add('Garantia', p.warranty);
        add('Políticas', p.policies);
        add('Horário de atendimento', p.availability);
    } else {
        critical('Prazo de entrega', p.delivery_time);
        critical('Garantia', p.warranty);
        add('Políticas (troca, devolução, frete)', p.policies);
        add('Disponibilidade', p.availability);
    }
    add('Argumentos aprovados', p.approved_arguments);
    add('Provas/depoimentos aprovados (use só estes)', p.approved_proofs);

    const faqs = (p.faqs || []).filter(f => clean(f?.q) && clean(f?.a));
    if (faqs.length) {
        lines.push('- Perguntas frequentes (respostas oficiais):');
        for (const f of faqs) lines.push(`  • P: ${clean(f.q)}\n    R: ${clean(f.a)}`);
    }

    const objections = (p.objections || []).filter(o => clean(o?.q) && clean(o?.a));
    if (objections.length) {
        lines.push('- Objeções e respostas aprovadas:');
        for (const o of objections) lines.push(`  • "${clean(o.q)}" → ${clean(o.a)}`);
    }

    lines.push('━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━');
    return lines.join('\n');
}

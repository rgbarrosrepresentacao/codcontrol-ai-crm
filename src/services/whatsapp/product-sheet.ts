/**
 * P0.3 — Ficha de Produto: tipos e formatação (funções puras, testáveis).
 * A ficha é a fonte oficial dos fatos comerciais que a IA pode falar.
 * Campos internos (custo, código Logzz) NUNCA entram no texto da IA.
 */

export type ProductStatus = 'teste' | 'vencedor' | 'pausado' | 'encerrado';

export interface QA { q: string; a: string }
export interface Offer { label: string; price: number | null }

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
    offers: Offer[] | null;
    cost: number | null;
    logzz_product_code: string | null;
    payment_terms: string | null;
    delivery_regions: string | null;
    delivery_time: string | null;
    warranty: string | null;
    policies: string | null;
    availability: string | null;
    faqs: QA[] | null;
    objections: QA[] | null;
    approved_arguments: string | null;
    approved_proofs: string | null;
    use_in_ai: boolean;
}

export const PRODUCT_STATUS_LABELS: Record<ProductStatus, string> = {
    teste: 'Em teste',
    vencedor: 'Vencedor',
    pausado: 'Pausado',
    encerrado: 'Encerrado',
};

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

/**
 * Monta o bloco "FICHA OFICIAL DO PRODUTO" injetado antes do manual da campanha.
 * Só inclui o que foi preenchido. Campos vazios viram "não informado" apenas
 * nos itens críticos (preço, prazo, garantia), para a IA saber que deve confirmar.
 */
export function formatProductSheet(p: Product): string {
    const lines: string[] = [];
    const add = (label: string, value: string | null | undefined) => {
        const v = clean(value);
        if (v) lines.push(`- ${label}: ${v}`);
    };
    const critical = (label: string, value: string | null | undefined) => {
        lines.push(`- ${label}: ${clean(value) || 'NÃO INFORMADO (diga que vai confirmar com a equipe)'}`);
    };

    lines.push('━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━');
    lines.push(`FICHA OFICIAL DO PRODUTO: ${clean(p.name)}`);
    lines.push('Estes são os ÚNICOS fatos comerciais que você pode afirmar. Se algo não estiver aqui nem no manual, não invente.');
    lines.push('━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━');

    add('O que é', p.description);
    add('Benefícios', p.benefits);

    const regular = formatBRL(p.regular_price);
    const promo = formatBRL(p.promo_price);
    if (promo && regular) critical('Preço', `${promo} (preço normal ${regular})`);
    else critical('Preço', promo || regular);

    const offers = (p.offers || []).filter(o => clean(o?.label));
    if (offers.length) {
        lines.push('- Ofertas/kits disponíveis:');
        for (const o of offers) {
            const price = formatBRL(o.price);
            lines.push(`  • ${clean(o.label)}${price ? ` — ${price}` : ''}`);
        }
    }

    critical('Forma de pagamento', p.payment_terms);
    add('Regiões atendidas', p.delivery_regions);
    critical('Prazo de entrega', p.delivery_time);
    critical('Garantia', p.warranty);
    add('Políticas (troca, devolução, frete)', p.policies);
    add('Disponibilidade', p.availability);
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

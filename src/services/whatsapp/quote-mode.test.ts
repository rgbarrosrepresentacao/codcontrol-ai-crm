import { describe, it, expect } from 'vitest';
import { formatProductSheet, saleModeOf, type Product } from './product-sheet';
import { humanSalesGuardFor, HUMAN_SALES_GUARD, QUOTE_CLOSING_GUARD } from '@/lib/constants';
import { isQuoteSummary, quoteSummaryLines, quoteRequestText } from './ask-owner';
import { salesStageHint } from './sales-flow';

const grafica: Product = {
    id: 'p9', user_id: 'u1', campaign_id: 'c1',
    name: 'Gráfica Exemplo', sku: null, status: 'teste',
    description: 'Cartão de visita, panfleto, banner, adesivo e fachada.',
    benefits: null, regular_price: null, promo_price: null,
    offers: [{ label: '1.000 cartões de visita', price: 90 }],
    cost: null, logzz_product_code: null,
    payment_terms: null, delivery_regions: 'Cuiabá e Várzea Grande', delivery_time: '2 a 5 dias úteis',
    delivery_cities: 'Cuiabá - MT',
    warranty: null, policies: null, availability: 'Seg a sex, 8h às 18h',
    faqs: [], objections: [], approved_arguments: null, approved_proofs: null,
    use_in_ai: true, sale_mode: 'orcamento', checkout_url: null,
    quote_questions: 'produto, quantidade, tamanho e se já tem a arte',
};

describe('modo orçamento / atendimento', () => {
    it('reconhece o modo', () => {
        expect(saleModeOf(grafica)).toBe('orcamento');
        expect(saleModeOf({ sale_mode: null })).toBe('entrega');
        expect(saleModeOf({ sale_mode: 'qualquer' as never })).toBe('entrega');
    });

    it('a ficha não fala de entrega, CEP nem "NÃO INFORMADO" de preço', () => {
        const sheet = formatProductSheet(grafica);
        expect(sheet).toContain('FICHA OFICIAL DO NEGÓCIO / SERVIÇO');
        expect(sheet).toContain('NÃO há preço fixo');
        expect(sheet).toContain('O QUE PERGUNTAR PARA O ORÇAMENTO (do jeito que o dono pediu): produto, quantidade');
        expect(sheet).toContain('1.000 cartões de visita');
        expect(sheet).toContain('Horário de atendimento: Seg a sex');
        expect(sheet).not.toMatch(/CEP/);
        expect(sheet).not.toMatch(/ENTREGA SÓ EM ALGUMAS CIDADES/);
        expect(sheet).not.toMatch(/NÃO INFORMADO/);
    });

    it('sem perguntas cadastradas usa as perguntas padrão', () => {
        expect(formatProductSheet({ ...grafica, quote_questions: null })).toContain('o que a pessoa precisa, a quantidade');
    });

    it('regras de atendimento sem CEP e sem "paga na entrega"', () => {
        const g = humanSalesGuardFor('orcamento');
        expect(g).not.toMatch(/CEP/);
        expect(g).not.toMatch(/pagamento na entrega/);
        expect(g).toContain('perguntas do orçamento');
        expect(humanSalesGuardFor('entrega')).toBe(HUMAN_SALES_GUARD);
        expect(humanSalesGuardFor('link')).toBe(HUMAN_SALES_GUARD);
        expect(QUOTE_CLOSING_GUARD).toContain('Pedido de orçamento');
    });

    it('não pede CEP como próximo passo', () => {
        const rows = [{ from_me: true, content: 'Fica R$ 90,00 os 1.000 cartões' }] as never;
        expect(salesStageHint({ rows, hasCep: false, saleMode: 'orcamento', isBuyer: false })).toBeNull();
    });

    it('acha o resumo do pedido de orçamento e monta o aviso ao dono', () => {
        const reply = '📝 *Pedido de orçamento*\n• Serviço/produto: Banner\n• Detalhes: 1 banner 2x1m, com arte pronta, para sexta\n• Nome: Ana\n\nEstá certinho? Já passo para a equipe montar o seu orçamento.';
        expect(isQuoteSummary(reply)).toBe(true);
        expect(isQuoteSummary('Oi! Fazemos banner sim 😊')).toBe(false);
        const lines = quoteSummaryLines(reply);
        expect(lines).toContain('• Serviço/produto: Banner');
        expect(lines).not.toContain('Está certinho');
        const text = quoteRequestText({ name: 'Ana', phone: '5500000000000', summary: lines, chatUrl: null });
        expect(text).toContain('Novo pedido de orçamento');
        expect(text).toContain('2x1m');
    });
});

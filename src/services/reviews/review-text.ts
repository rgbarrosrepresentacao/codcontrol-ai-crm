/**
 * Pedido de avaliação no Google (número oficial): texto do modelo da Meta,
 * prazos e conferência do link. Funções puras, para testar sem banco.
 */
import { companyForTemplate, firstName, oneLine } from '@/services/delivery/notice-text';

export const REVIEW_TEMPLATE = 'pedido_avaliacao_google';
export const REVIEW_LANGUAGE = 'pt_BR';

/** Quantos dias depois da entrega (ou do pagamento, na venda por link) o pedido sai. */
export const DELAY_DAYS = [1, 3, 7, 15] as const;
export type ReviewDelay = (typeof DELAY_DAYS)[number];
export const DEFAULT_DELAY_DAYS: ReviewDelay = 3;
export const DELAY_DAYS_LABEL: Record<ReviewDelay, string> = {
    1: '1 dia depois',
    3: '3 dias depois',
    7: '7 dias depois',
    15: '15 dias depois',
};

/** Dados de exemplo que a Meta pede para aprovar o modelo (e que a tela mostra). */
export const REVIEW_EXAMPLE = ['Maria', 'Curso de Confeitaria', 'https://g.page/r/exemplo/review'];

/**
 * Texto do modelo, com {{1}}, {{2}}, {{3}}. Sem brinde, desconto ou pedido de
 * nota: o Google proíbe (e a Meta trataria como propaganda, bem mais cara).
 */
export function reviewBody(company: string | null | undefined): string {
    return `Olá, {{1}}! Aqui é da ${companyForTemplate(company)}. 😊 Queremos saber como foi a sua experiência com {{2}}. Se puder, conte no Google, leva menos de um minuto: {{3}} Obrigado pela sua opinião!`;
}

/** Dados na ordem dos {{n}} do modelo. Nunca vazios (a Meta recusa). */
export function reviewParams(d: { nome: string | null; produto: string | null; link: string }): string[] {
    return [
        oneLine(firstName(d.nome)) || 'cliente',
        oneLine(d.produto) || 'o nosso atendimento',
        oneLine(d.link, 500),
    ];
}

const SHORT_GOOGLE_HOSTS = ['g.page', 'g.co', 'goo.gl', 'maps.app.goo.gl'];
const GOOGLE_HOST = /^(?:[a-z0-9-]+\.)*google\.(?:com(?:\.[a-z]{2})?|co\.[a-z]{2}|[a-z]{2})$/;

/** Só aceita link do Google, com https: o que vai para o cliente é o link de avaliação. */
export function isGoogleReviewLink(raw: string | null | undefined): boolean {
    try {
        const u = new URL(String(raw || '').trim());
        const host = u.hostname.toLowerCase();
        return u.protocol === 'https:' && !u.username && (SHORT_GOOGLE_HOSTS.includes(host) || GOOGLE_HOST.test(host));
    } catch {
        return false;
    }
}

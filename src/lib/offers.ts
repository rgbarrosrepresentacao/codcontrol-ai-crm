/**
 * O que o CodControl vende. Um lugar só para preço, link e explicação,
 * usado na página inicial, na tela de Planos, no fim do teste e no aviso de renovação.
 *
 * Os links de pagamento são criados pelo dono na Kiwify. Enquanto um link
 * estiver vazio, o botão aparece como "em breve" (ninguém paga errado).
 */

export const PLAN_SLUG = 'completo'

export const COMPLETE_PLAN = {
    slug: PLAN_SLUG,
    name: 'CodControl Completo',
    price: 'R$ 59,99',
    period: '/mês',
    trialDays: 7,
    maxWhatsapp: 3,
    /** Link da assinatura de R$ 59,99/mês na Kiwify. */
    checkoutUrl: '',
    features: [
        'Até 3 números de WhatsApp',
        'IA vendedora que atende e fecha pedidos',
        'CRM e funil de vendas',
        'API Oficial do WhatsApp (Meta)',
        'Base de Conhecimento da IA',
        'Campanhas e follow-up automático',
        'Avisos de entrega e integração com a Logzz',
        'Lucro, anúncios e relatórios',
    ],
} as const

export const SOURCE_CODE_OFFER = {
    name: 'Sistema completo (código do CodControl)',
    price: 'R$ 1.500',
    period: 'pagamento único',
    /** Link do produto de pagamento único de R$ 1.500 na Kiwify. */
    checkoutUrl: '',
    includes: [
        'Código completo do CodControl',
        'Instalação feita por nós no seu servidor (servidor, banco e domínio)',
        '30 dias de suporte para tirar dúvidas',
    ],
    license: 'Você pode usar e cobrar dos seus clientes pelo serviço, mas não pode revender nem repassar o código.',
    notIncluded: 'Custos mensais que ficam com você: servidor (VPS), domínio, OpenAI e Meta.',
} as const

/** Junta o código de afiliado ao link, quando houver. */
export function withAffiliate(url: string, affiliateId?: string | null): string {
    if (!url || !affiliateId) return url
    return `${url}${url.includes('?') ? '&' : '?'}afid=${encodeURIComponent(affiliateId)}`
}

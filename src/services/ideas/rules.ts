/** Menu de ideias dos clientes: regras puras (sem banco), testáveis. */

export const IDEA_MIN = 10
export const IDEA_MAX = 1500
/** Trava contra repetição sem querer: ideias por conta em 24 horas. */
export const IDEAS_PER_DAY = 5

export const IDEA_STATUS = {
    nova: 'Recebida',
    analisando: 'Em análise',
    vou_fazer: 'Vamos fazer',
    feito: 'Pronta',
    nao_agora: 'Por enquanto não',
} as const

export type IdeaStatus = keyof typeof IDEA_STATUS

export const isIdeaStatus = (v: unknown): v is IdeaStatus => typeof v === 'string' && Object.hasOwn(IDEA_STATUS, v)

/** Texto digitado, sem espaços sobrando; null quando curto ou longo demais. */
export function cleanIdea(raw: unknown): string | null {
    if (typeof raw !== 'string') return null
    const text = raw.replace(/\r\n/g, '\n').replace(/\n{3,}/g, '\n\n').trim()
    return text.length >= IDEA_MIN && text.length <= IDEA_MAX ? text : null
}

/** Aviso que chega no WhatsApp do dono do CodControl. */
export function newIdeaText(client: { name?: string | null; email?: string | null }, message: string): string {
    return [
        '💡 *Ideia nova de um cliente!*',
        '',
        `👤 ${client.name?.trim() || client.email || 'Não informado'}`,
        '',
        message,
        '',
        'Para responder: Administração → Ideias dos clientes.',
    ].join('\n')
}

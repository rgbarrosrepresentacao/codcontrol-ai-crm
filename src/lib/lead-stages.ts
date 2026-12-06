/**
 * Etiqueta do contato (ai_tag) → coluna do Kanban.
 * Fonte única: a IA, o classificador, o transbordo e o opt-out gravam
 * etiquetas diferentes; todas precisam cair na coluna certa.
 */
export const TAG_TO_STAGE: Record<string, string> = {
    // Colunas do próprio Kanban
    NOVO_LEAD: 'NOVO',
    EM_ATENDIMENTO: 'ATENDIMENTO',
    QUALIFICADO: 'QUALIFICADO',
    INTERESSADO: 'INTERESSADO',
    PROPOSTA_ENVIADA: 'PROPOSTA',
    AGUARDANDO_RESPOSTA: 'AGUARDANDO',
    HUMANO: 'HUMANO',
    FECHADO: 'FECHADO',
    PERDIDO: 'PERDIDO',
    // Classificador da IA (temperatura)
    FRIO: 'ATENDIMENTO',
    MORNO: 'ATENDIMENTO',
    QUENTE: 'INTERESSADO',
    LEAD_QUALIFICADO: 'QUALIFICADO',
    COMPRADOR: 'FECHADO',
    // Atendimento: precisa de uma pessoa
    ATENCAO: 'HUMANO',
    // Cliente pediu para não receber mais mensagens
    OPT_OUT: 'PERDIDO',
    SEM_COBERTURA: 'PERDIDO',
    // Antigas
    PEDIDO_FECHADO: 'FECHADO',
    POSSIVEL_COMPRADOR: 'INTERESSADO',
    LEAD_FRIO: 'PERDIDO',
    CANCELADO: 'PERDIDO',
};

export function mapTagToStage(tag: string | null | undefined): string {
    if (!tag) return 'NOVO';
    return TAG_TO_STAGE[tag] || 'NOVO';
}

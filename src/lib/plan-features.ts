/**
 * plan-features.ts
 *
 * Helper centralizado de features por plano.
 * NUNCA espalhe regras de plano pelo código — use sempre estas funções.
 *
 * Desde 2026-12: um plano só ("completo") com tudo liberado.
 * O que é só do administrador (painel Admin) continua protegido por is_admin.
 */

export interface PlanProfile {
    is_admin: boolean
    plan_slug?: string | null // vem do JOIN profiles → plans
}

/** API Oficial da Meta (WhatsApp Cloud API): liberada para todas as contas. */
export function canUseMetaAPI(_profile?: PlanProfile | null): boolean {
    return true
}

/** Base de Conhecimento da IA: liberada para todas as contas. */
export function canUseKnowledgeBase(_profile?: PlanProfile | null): boolean {
    return true
}

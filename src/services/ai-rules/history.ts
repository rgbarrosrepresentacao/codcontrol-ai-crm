/**
 * Histórico das regras da IA (tabela ai_rules_history, preenchida por gatilho no banco).
 * Funções puras: nomes em português e onde cada texto mora para "Voltar a este texto".
 */

export type RuleKind = 'manual' | 'regras_gerais' | 'lembretes';
export type RuleSource = 'painel' | 'sistema' | 'antes_15_12';

export interface RuleHistoryEntry {
    id: string;
    kind: RuleKind;
    target_id: string;
    target_name: string | null;
    old_text: string;
    new_length: number | null;
    source: RuleSource;
    changed_at: string;
}

export const KIND_LABEL: Record<RuleKind, string> = {
    manual: 'Manual de vendas',
    regras_gerais: 'Regras gerais da IA',
    lembretes: 'Texto dos lembretes',
};

export const SOURCE_LABEL: Record<RuleSource, string> = {
    painel: 'você, pelo painel',
    sistema: 'Claude, Sócio ou sistema',
    antes_15_12: 'texto de antes de 15/12',
};

/** Onde o texto mora, para restaurar. */
export function restoreTarget(kind: RuleKind): { table: 'campaigns' | 'ai_configurations' | 'followup_settings'; column: 'system_prompt' | 'custom_prompt' } {
    if (kind === 'manual') return { table: 'campaigns', column: 'system_prompt' };
    if (kind === 'regras_gerais') return { table: 'ai_configurations', column: 'system_prompt' };
    return { table: 'followup_settings', column: 'custom_prompt' };
}

const n = (v: number) => v.toLocaleString('pt-BR');

/** Título da troca: "Manual de vendas · Body Modelador DivaSlim". */
export function entryTitle(e: Pick<RuleHistoryEntry, 'kind' | 'target_name'>): string {
    const name = (e.target_name || '').trim();
    return e.kind === 'manual' && name ? `${KIND_LABEL.manual} · ${name}` : KIND_LABEL[e.kind] || 'Regra da IA';
}

/** "6.270 → 6.734 letras" (tamanho de antes → tamanho que ficou). */
export function sizeChange(e: Pick<RuleHistoryEntry, 'old_text' | 'new_length'>): string {
    const before = (e.old_text || '').length;
    return e.new_length == null ? `${n(before)} letras` : `${n(before)} → ${n(e.new_length)} letras`;
}

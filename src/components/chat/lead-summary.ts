/**
 * Resumo da cliente no topo do chat ao vivo: usa a ficha que a IA já escreve a cada resposta
 * (contacts.lead_intelligence). Sem custo novo de IA. Funções puras (testadas).
 */

export interface LeadIntelligence {
    lead_summary?: string | null;
    main_objection?: string | null;
    next_best_action?: string | null;
    buying_stage?: string | null;
    updated_at?: string | null;
}

export type SummaryTone = 'slate' | 'amber' | 'orange' | 'emerald' | 'rose';

export interface LeadSummaryView {
    stage: { label: string; tone: SummaryTone } | null;
    want: string | null;
    blocker: string | null;
    next: string | null;
    /** "hoje às 19:43", "ontem às 08:10", "13/12 às 18:47" ou null (resumos antigos não têm hora). */
    when: string | null;
}

const STAGES: Record<string, { label: string; tone: SummaryTone }> = {
    frio: { label: 'Fria', tone: 'slate' },
    morno: { label: 'Morna', tone: 'amber' },
    quente: { label: 'Quente', tone: 'orange' },
    comprador: { label: 'Comprou', tone: 'emerald' },
    perdido: { label: 'Desistiu', tone: 'slate' },
    precisa_humano: { label: 'Precisa de você', tone: 'rose' },
};

/** Textos que não dizem nada ("nenhuma", "n/a") não viram linha. */
function clean(v: unknown): string | null {
    if (typeof v !== 'string') return null;
    const t = v.replace(/\s+/g, ' ').trim();
    if (!t) return null;
    if (/^(n\/?a|nenhum[a]?|nada|null|undefined|-+|sem obje[cç][aã]o|n[aã]o h[aá]|n[aã]o identificad[ao])\.?$/i.test(t)) return null;
    return t;
}

const TZ = 'America/Sao_Paulo';

function dayKey(d: Date): string {
    return new Intl.DateTimeFormat('en-CA', { timeZone: TZ, year: 'numeric', month: '2-digit', day: '2-digit' }).format(d);
}

export function summaryWhen(iso: string | null | undefined, now: Date = new Date()): string | null {
    if (!iso) return null;
    const d = new Date(iso);
    if (Number.isNaN(d.getTime())) return null;
    const hm = new Intl.DateTimeFormat('pt-BR', { timeZone: TZ, hour: '2-digit', minute: '2-digit' }).format(d);
    const today = dayKey(now);
    const yesterday = dayKey(new Date(now.getTime() - 24 * 60 * 60 * 1000));
    const day = dayKey(d);
    if (day === today) return `hoje às ${hm}`;
    if (day === yesterday) return `ontem às ${hm}`;
    const dm = new Intl.DateTimeFormat('pt-BR', { timeZone: TZ, day: '2-digit', month: '2-digit' }).format(d);
    return `${dm} às ${hm}`;
}

export function leadSummaryView(intel: LeadIntelligence | null | undefined, now: Date = new Date()): LeadSummaryView | null {
    if (!intel || typeof intel !== 'object') return null;
    const want = clean(intel.lead_summary);
    const blocker = clean(intel.main_objection);
    const next = clean(intel.next_best_action);
    if (!want && !blocker && !next) return null;
    const stage = STAGES[(intel.buying_stage || '').trim()] || null;
    return { stage, want, blocker, next, when: summaryWhen(intel.updated_at, now) };
}

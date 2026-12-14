/**
 * Banco falso do Supabase, só para testes: filtra as linhas de cada tabela
 * e anota o que foi gravado (insert, update e upsert).
 */
export type Row = Record<string, unknown>

export type FakeStore = {
    rows: Record<string, Row[]>
    inserts: Array<{ table: string; row: Row }>
    updates: Array<{ table: string; patch: Row }>
    upserts: Array<{ table: string; row: Row }>
}

export const fakeStore = (rows: Record<string, Row[]> = {}): FakeStore => ({ rows, inserts: [], updates: [], upserts: [] })

export class FakeQuery {
    private filters: Array<(r: Row) => boolean> = []
    constructor(private s: FakeStore, private table: string) {}
    select() { return this }
    eq(k: string, v: unknown) { this.filters.push(r => r[k] === v); return this }
    in(k: string, v: unknown[]) { this.filters.push(r => v.includes(r[k])); return this }
    gte(k: string, v: string) { this.filters.push(r => String(r[k]) >= v); return this }
    order() { return this }
    limit() { return this }
    insert(row: Row) { this.s.inserts.push({ table: this.table, row }); return this }
    update(patch: Row) { this.s.updates.push({ table: this.table, patch }); return this }
    upsert(row: Row) { this.s.upserts.push({ table: this.table, row }); return this }
    private rows() { return (this.s.rows[this.table] || []).filter(r => this.filters.every(f => f(r))) }
    async single() {
        const r = this.rows()[0]
        return r ? { data: r, error: null } : { data: null, error: { message: 'nenhuma linha' } }
    }
    async maybeSingle() { return { data: this.rows()[0] || null, error: null } }
    then(ok: (v: { data: Row[]; error: null }) => unknown) { return Promise.resolve({ data: this.rows(), error: null }).then(ok) }
}

/**
 * Banco falso para os testes dos avisos da Meta e do Instagram: a fila não aceita a mesma
 * mensagem duas vezes (como a de verdade) e dá para fazer o banco falhar.
 */
export type FakeDbError = { code: string; message: string }
type Job = { provider: string; provider_event_id: string } & Record<string, unknown>

export const NETWORK_DOWN: FakeDbError = { code: '', message: 'TypeError: fetch failed' }
export const READ_ONLY: FakeDbError = { code: '25006', message: 'cannot execute INSERT in a read-only transaction' }

export function fakeWebhookDb(instance: Record<string, unknown>) {
    const state = {
        jobs: [] as Job[],
        /** Mensagens (pelo código) cuja gravação na fila falha enquanto estiverem aqui. */
        failing: new Map<string, FakeDbError>(),
        /** Erro na busca do número/conta. */
        lookupError: null as FakeDbError | null,
    }

    const from = (table: string) => {
        const query = {
            select: () => query,
            eq: () => query,
            in: () => query,
            filter: () => query,
            contains: () => query,
            update: () => query,
            async maybeSingle() {
                if (table !== 'whatsapp_instances') return { data: null, error: null }
                return state.lookupError ? { data: null, error: state.lookupError } : { data: instance, error: null }
            },
            async insert(job: Job) {
                const failure = state.failing.get(job.provider_event_id)
                if (failure) return { error: failure }
                if (state.jobs.some(j => j.provider === job.provider && j.provider_event_id === job.provider_event_id)) {
                    return { error: { code: '23505', message: 'duplicate key value violates unique constraint' } }
                }
                state.jobs.push(job)
                return { error: null }
            },
            then: (ok: (v: { data: never[]; error: null }) => unknown) => Promise.resolve({ data: [], error: null }).then(ok),
        }
        return query
    }

    return { state, client: { from }, queued: () => state.jobs.map(j => j.provider_event_id) }
}

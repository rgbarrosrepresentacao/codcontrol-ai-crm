import { describe, it, expect, vi } from 'vitest'
import type { SupabaseClient } from '@supabase/supabase-js'

vi.mock('@/lib/evolution', () => ({ evolutionApi: { sendTextMessage: vi.fn() } }))

import { evolutionApi } from '@/lib/evolution'
import { sendToAdmin, sourceCodeSaleText } from './source-code-sale'

type Table = { list?: unknown[]; one?: unknown }

/** Consulta falsa: aguardada direto devolve a lista; maybeSingle devolve uma linha. */
class FakeQuery {
    constructor(private t: Table) {}
    select() { return this }
    eq() { return this }
    not() { return this }
    in() { return this }
    order() { return this }
    limit() { return this }
    async maybeSingle() { return { data: this.t.one ?? null, error: null } }
    then<R>(ok: (v: { data: unknown[]; error: null }) => R) { return Promise.resolve({ data: this.t.list ?? [], error: null }).then(ok) }
}

const fakeDb = (tables: Record<string, Table>) =>
    ({ from: (table: string) => new FakeQuery(tables[table] || {}) }) as unknown as SupabaseClient

describe('sourceCodeSaleText', () => {
    it('venda aprovada traz os dados de quem comprou e o valor', () => {
        const t = sourceCodeSaleText('aprovada', { name: 'Ana Lima', email: 'ana@exemplo.com', phone: '11999990000' }, '150000')
        expect(t).toContain('Venda do código do CodControl!')
        expect(t).toContain('Ana Lima')
        expect(t).toContain('ana@exemplo.com')
        expect(t).toContain('1.500,00')
        expect(t).toContain('combinar a instalação')
    })
    it('estorno avisa para não entregar', () => {
        const t = sourceCodeSaleText('estornada', {}, 0)
        expect(t).toContain('estornada')
        expect(t).toContain('Não entregue o código')
        expect(t).toContain('Não informado')
    })
})

describe('sendToAdmin', () => {
    it('avisa o dono pelo número de suporte mandando só os dígitos (a Evolution acha o WhatsApp com ou sem o 9)', async () => {
        const send = vi.mocked(evolutionApi.sendTextMessage)
        send.mockResolvedValue({ key: { id: 'm1' } } as Awaited<ReturnType<typeof evolutionApi.sendTextMessage>>)
        const db = fakeDb({
            profiles: { list: [{ id: 'admin-1' }], one: { notification_whatsapp: '98 99999-1234' } },
            whatsapp_instances: { one: { instance_name: 'suporte' } },
        })
        expect(await sendToAdmin(db, 'Oi, dono')).toBe(true)
        expect(send).toHaveBeenCalledWith('suporte', '5598999991234', 'Oi, dono')
    })
})

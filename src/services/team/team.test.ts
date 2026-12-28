import { beforeEach, describe, expect, it, vi } from 'vitest'

const sent: string[] = []
vi.mock('web-push', () => ({
    default: {
        generateVAPIDKeys: () => ({ publicKey: 'p', privateKey: 'k' }),
        sendNotification: async (sub: { endpoint: string }) => { sent.push(sub.endpoint) },
    },
}))

let current: ReturnType<typeof fakeDb>
vi.mock('@/lib/supabase-admin', () => ({ getSupabaseAdmin: () => current.db }))

import { resolveAccount } from './account'
import { acceptInvite, findInvite } from './accept'
import { removeMember } from './remove'
import { markAttendant } from './attendant'
import { hashInviteToken, inviteExpiry, newInviteToken } from './invite-token'
import { checkAccept, cleanName, isInviteToken, isMemberPage, memberState, ownerHasAccess } from './team'
import { notifyUser } from '@/services/push/push'

type Row = Record<string, unknown>

/** Banco de mentira em memória com o mínimo que a equipe usa. */
function fakeDb(tables: Record<string, Row[]>, opts: { createError?: { code: string; message: string } } = {}) {
    const users: string[] = []
    const deleted: string[] = []
    const from = (table: string) => {
        const rows = () => (tables[table] ||= [])
        const filters: ((r: Row) => boolean)[] = []
        let action: 'select' | 'update' | 'delete' = 'select'
        let patch: Row = {}
        const run = () => {
            const match = rows().filter(r => filters.every(f => f(r)))
            if (action === 'update') match.forEach(r => Object.assign(r, patch))
            if (action === 'delete') tables[table] = rows().filter(r => !match.includes(r))
            return { data: match.map(r => ({ ...r })), error: null as null | { message: string } }
        }
        const q = {
            select: () => q,
            order: () => q,
            eq: (k: string, v: unknown) => { filters.push(r => r[k] === v); return q },
            in: (k: string, v: unknown[]) => { filters.push(r => v.includes(r[k])); return q },
            is: (k: string, v: null) => { filters.push(r => (r[k] ?? null) === v); return q },
            not: (k: string) => { filters.push(r => (r[k] ?? null) !== null); return q },
            update: (p: Row) => { action = 'update'; patch = p; return q },
            delete: () => { action = 'delete'; return q },
            maybeSingle: async () => { const res = run(); return { data: res.data[0] ?? null, error: res.error } },
            then: (resolve: (v: unknown) => unknown) => Promise.resolve(run()).then(resolve),
        }
        return q
    }
    const db = {
        from,
        auth: {
            admin: {
                createUser: async ({ email }: { email: string }) => {
                    if (opts.createError) return { data: { user: null }, error: opts.createError }
                    const id = `novo-${users.length + 1}`
                    users.push(id)
                    // o gatilho do cadastro cria o perfil com teste grátis
                    ;(tables.profiles ||= []).push({ id, email, stripe_subscription_status: 'trialing', trial_ends_at: '2099-01-01' })
                    return { data: { user: { id } }, error: null }
                },
                deleteUser: async (id: string) => { deleted.push(id); return { error: null } },
            },
        },
    }
    return { db: db as never, tables, users, deleted }
}

const token = 'A'.repeat(32)
const invite = (over: Row = {}) => ({ id: 'c1', owner_id: 'dono', name: 'Bia', member_id: null, invite_token_hash: hashInviteToken(token), invite_expires_at: inviteExpiry(), ...over })
const input = { token, name: 'Bia Souza', email: 'bia@exemplo.com', password: 'senha-forte-1' }

describe('regras da equipe', () => {
    it('atendente só abre chat, agenda e app', () => {
        expect(isMemberPage('/dashboard/chat')).toBe(true)
        expect(isMemberPage('/dashboard/agenda')).toBe(true)
        expect(isMemberPage('/dashboard/app')).toBe(true)
        expect(isMemberPage('/dashboard')).toBe(false)
        expect(isMemberPage('/dashboard/chatbot')).toBe(false)
        expect(isMemberPage('/dashboard/whatsapp')).toBe(false)
        expect(isMemberPage('/dashboard/equipe')).toBe(false)
    })
    it('código do convite tem o formato certo e só o resumo é guardado', () => {
        const t = newInviteToken()
        expect(isInviteToken(t)).toBe(true)
        expect(hashInviteToken(t)).toMatch(/^[0-9a-f]{64}$/)
        expect(isInviteToken('curto')).toBe(false)
    })
    it('confere o que a pessoa preencheu', () => {
        expect(checkAccept(input)).toMatchObject({ ok: true })
        expect(checkAccept({ ...input, token: 'x' })).toMatchObject({ ok: false })
        expect(checkAccept({ ...input, password: '1234567' })).toMatchObject({ ok: false })
        expect(checkAccept({ ...input, email: 'errado' })).toMatchObject({ ok: false })
        expect(cleanName('  A  ')).toBeNull()
        expect(cleanName('  Bia   Souza ')).toBe('Bia Souza')
    })
    it('estado do atendente', () => {
        expect(memberState({ member_id: 'u', invite_expires_at: null })).toBe('ativo')
        expect(memberState({ member_id: null, invite_expires_at: inviteExpiry() })).toBe('convidado')
        expect(memberState({ member_id: null, invite_expires_at: '2000-01-01' })).toBe('convite_vencido')
    })
    it('atendente só trabalha enquanto o dono tem acesso', () => {
        const now = new Date('2026-06-10T12:00:00Z')
        expect(ownerHasAccess({ is_admin: true }, now)).toBe(true)
        expect(ownerHasAccess({ stripe_subscription_status: 'active' }, now)).toBe(true)
        expect(ownerHasAccess({ stripe_subscription_status: 'active', trial_ends_at: '2026-06-09T12:00:00Z' }, now)).toBe(true)
        expect(ownerHasAccess({ stripe_subscription_status: 'active', trial_ends_at: '2026-06-01T00:00:00Z' }, now)).toBe(false)
        expect(ownerHasAccess({ stripe_subscription_status: 'trialing', trial_ends_at: '2026-06-12T00:00:00Z' }, now)).toBe(true)
        expect(ownerHasAccess({ stripe_subscription_status: 'trialing', trial_ends_at: '2026-06-01T00:00:00Z' }, now)).toBe(false)
        expect(ownerHasAccess({ stripe_subscription_status: 'active', is_active: false }, now)).toBe(false)
        expect(ownerHasAccess({ stripe_subscription_status: 'canceled' }, now)).toBe(false)
        expect(ownerHasAccess(null, now)).toBe(false)
    })
})

describe('de quem são os dados', () => {
    it('atendente trabalha na conta do dono', async () => {
        const f = fakeDb({ team_members: [{ owner_id: 'dono', member_id: 'ana', name: 'Ana' }] })
        expect(await resolveAccount('ana', f.db)).toEqual({ userId: 'ana', accountId: 'dono', member: { name: 'Ana' } })
        expect(await resolveAccount('dono', f.db)).toEqual({ userId: 'dono', accountId: 'dono', member: null })
    })
    it('se a consulta falhar, a pessoa fica só na própria conta', async () => {
        const q = { select: () => q, eq: () => q, maybeSingle: async () => ({ data: null, error: { message: 'fora do ar' } }) }
        const db = { from: () => q } as never
        expect(await resolveAccount('ana', db)).toEqual({ userId: 'ana', accountId: 'ana', member: null })
    })
})

describe('aceitar o convite', () => {
    it('cria o login sem teste grátis e liga à conta do dono', async () => {
        const f = fakeDb({ team_members: [invite()], profiles: [{ id: 'dono', name: 'Loja Teste' }] })
        expect(await findInvite(f.db, token)).toMatchObject({ name: 'Bia', ownerName: 'Loja Teste' })
        expect(await acceptInvite(f.db, input)).toEqual({ ok: true })
        expect(f.tables.team_members[0]).toMatchObject({ member_id: 'novo-1', email: 'bia@exemplo.com', invite_token_hash: null })
        expect(f.tables.profiles.find(p => p.id === 'novo-1')).toMatchObject({ stripe_subscription_status: 'team_member', trial_ends_at: null })
    })
    it('o mesmo link não serve duas vezes', async () => {
        const f = fakeDb({ team_members: [invite()] })
        await acceptInvite(f.db, input)
        expect(await acceptInvite(f.db, { ...input, email: 'outra@exemplo.com' })).toMatchObject({ ok: false, status: 404 })
        expect(f.users).toHaveLength(1)
    })
    it('convite vencido não cria nada', async () => {
        const f = fakeDb({ team_members: [invite({ invite_expires_at: '2000-01-01' })] })
        expect(await acceptInvite(f.db, input)).toMatchObject({ ok: false, status: 404 })
        expect(f.users).toHaveLength(0)
    })
    it('e-mail que já tem conta: avisa e mantém o convite', async () => {
        const f = fakeDb({ team_members: [invite()] }, { createError: { code: 'email_exists', message: 'already registered' } })
        expect(await acceptInvite(f.db, input)).toMatchObject({ ok: false, status: 409 })
        expect(f.tables.team_members[0].member_id).toBeNull()
    })
})

describe('tirar atendente', () => {
    it('apaga o login criado só para atender e solta as conversas', async () => {
        const f = fakeDb({
            team_members: [invite({ member_id: 'ana' })],
            profiles: [{ id: 'ana', stripe_subscription_status: 'team_member' }],
            conversations: [{ id: 'v1', user_id: 'dono', assigned_to: 'ana', assigned_name: 'Ana' }],
        })
        expect(await removeMember(f.db, 'dono', 'c1')).toEqual({ ok: true })
        expect(f.tables.team_members).toHaveLength(0)
        expect(f.tables.conversations[0]).toMatchObject({ assigned_to: null, assigned_name: null })
        expect(f.deleted).toEqual(['ana'])
    })
    it('quem virou cliente só sai da equipe (a conta fica)', async () => {
        const f = fakeDb({ team_members: [invite({ member_id: 'ana' })], profiles: [{ id: 'ana', stripe_subscription_status: 'active' }] })
        expect(await removeMember(f.db, 'dono', 'c1')).toEqual({ ok: true })
        expect(f.deleted).toEqual([])
    })
    it('um dono não mexe na equipe de outro', async () => {
        const f = fakeDb({ team_members: [invite({ member_id: 'ana' })] })
        expect(await removeMember(f.db, 'outro', 'c1')).toMatchObject({ ok: false, status: 404 })
        expect(f.tables.team_members).toHaveLength(1)
    })
})

describe('quem está atendendo', () => {
    it('marca e solta só a conversa da conta', async () => {
        const f = fakeDb({ conversations: [{ id: 'v1', user_id: 'dono', contact_id: 'k1' }, { id: 'v2', user_id: 'alheio', contact_id: 'k1' }] })
        const account = { userId: 'ana', accountId: 'dono', member: { name: 'Ana' } }
        await markAttendant(f.db, account, { contactId: 'k1' }, true)
        expect(f.tables.conversations[0]).toMatchObject({ assigned_to: 'ana', assigned_name: 'Ana' })
        expect(f.tables.conversations[1].assigned_to).toBeUndefined()
        await markAttendant(f.db, account, { conversationId: 'v1' }, false)
        expect(f.tables.conversations[0]).toMatchObject({ assigned_to: null, assigned_name: null })
    })
})

describe('avisos no celular', () => {
    beforeEach(() => {
        sent.length = 0
        const sub = (user_id: string) => ({ id: user_id, user_id, endpoint: user_id, p256dh: 'a', auth: 'b', notify_messages: true, notify_sales: true })
        current = fakeDb({
            push_config: [{ id: 1, vapid_public: 'p', vapid_private: 'k' }],
            team_members: [{ owner_id: 'dono', member_id: 'ana' }, { owner_id: 'dono', member_id: null }],
            push_subscriptions: [sub('dono'), sub('ana'), sub('alheio')],
        })
    })
    const payload = { title: 't', body: 'b', url: '/dashboard/chat', tag: 'x' }
    it('mensagem nova avisa o dono e os atendentes', async () => {
        await notifyUser('dono', 'message', payload)
        expect(sent.sort()).toEqual(['ana', 'dono'])
    })
    it('venda avisa só o dono', async () => {
        await notifyUser('dono', 'sale', payload)
        expect(sent).toEqual(['dono'])
    })
})

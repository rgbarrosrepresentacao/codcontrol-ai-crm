import { describe, it, expect, vi } from 'vitest'
import { chatMediaPath, mediaViewUrl, chatMediaOwnedBy } from '@/lib/chat-media-url'
import { deliverableMediaUrl, fetchMediaBuffer } from '@/services/storage/chat-media'
import { cleanupOldWebhookJobs, webhookJobsCutoff } from '@/services/lgpd/retention'

const BASE = 'https://proj.supabase.co/storage/v1/object/public/chat-media/'
const owner = { userId: 'u-1', instanceIds: ['inst-1'], instanceNames: ['meta_u1'] }

describe('chatMediaPath', () => {
    it('lê o caminho do endereço público antigo', () => {
        expect(chatMediaPath(BASE + 'received-audios/meta_u1/a.ogg')).toBe('received-audios/meta_u1/a.ogg')
        expect(chatMediaPath(BASE + 'sent-audios/inst-1/b.mp3?x=1')).toBe('sent-audios/inst-1/b.mp3')
    })
    it('ignora o que não é do chat-media e caminhos perigosos', () => {
        expect(chatMediaPath('https://proj.supabase.co/storage/v1/object/public/funnel-assets/x.png')).toBeNull()
        expect(chatMediaPath(BASE + 'received-audios/../segredo')).toBeNull()
        expect(chatMediaPath(null)).toBeNull()
        expect(chatMediaPath('Olá, tudo bem?')).toBeNull()
    })
})

describe('mediaViewUrl', () => {
    it('troca o endereço do chat pelo /api/media e deixa o resto igual', () => {
        expect(mediaViewUrl(BASE + 'u-1/conv/c.png')).toBe('/api/media/u-1/conv/c.png')
        expect(mediaViewUrl('blob:abc')).toBe('blob:abc')
        expect(mediaViewUrl(undefined)).toBeUndefined()
    })
})

describe('chatMediaOwnedBy', () => {
    it('aceita só arquivos desta conta', () => {
        expect(chatMediaOwnedBy('received-audios/meta_u1/a.ogg', owner)).toBe(true)
        expect(chatMediaOwnedBy('received-images/meta_u1/a.jpg', owner)).toBe(true)
        expect(chatMediaOwnedBy('sent-audios/inst-1/a.mp3', owner)).toBe(true)
        expect(chatMediaOwnedBy('u-1/conv/c.png', owner)).toBe(true)
        expect(chatMediaOwnedBy('received-audios/meta_outra/a.ogg', owner)).toBe(false)
        expect(chatMediaOwnedBy('sent-audios/inst-2/a.mp3', owner)).toBe(false)
        expect(chatMediaOwnedBy('u-2/conv/c.png', owner)).toBe(false)
        expect(chatMediaOwnedBy('u-1', owner)).toBe(false)
    })
})

function storageDb(signed: string | null, blob?: Blob) {
    const createSignedUrl = vi.fn().mockResolvedValue(signed ? { data: { signedUrl: signed }, error: null } : { data: null, error: { message: 'x' } })
    const download = vi.fn().mockResolvedValue(blob ? { data: blob, error: null } : { data: null, error: { message: 'x' } })
    const db = { storage: { from: vi.fn(() => ({ createSignedUrl, download })) } }
    return { db: db as never, createSignedUrl, download }
}

describe('deliverableMediaUrl', () => {
    it('arquivo do chat vira link temporário', async () => {
        const { db, createSignedUrl } = storageDb('https://signed/1')
        expect(await deliverableMediaUrl(db, BASE + 'sent-audios/inst-1/a.mp3')).toBe('https://signed/1')
        expect(createSignedUrl).toHaveBeenCalledWith('sent-audios/inst-1/a.mp3', 3600)
    })
    it('arquivo de fora volta igual; se falhar, volta o original', async () => {
        const { db, createSignedUrl } = storageDb(null)
        expect(await deliverableMediaUrl(db, 'https://x/funnel-assets/a.png')).toBe('https://x/funnel-assets/a.png')
        expect(createSignedUrl).not.toHaveBeenCalled()
        expect(await deliverableMediaUrl(db, BASE + 'u-1/c/a.png')).toBe(BASE + 'u-1/c/a.png')
    })
})

describe('fetchMediaBuffer', () => {
    it('arquivo do chat é baixado direto pelo servidor', async () => {
        const { db, download } = storageDb(null, new Blob([new Uint8Array([1, 2, 3])]))
        const buf = await fetchMediaBuffer(db, BASE + 'received-audios/meta_u1/a.ogg')
        expect([...buf]).toEqual([1, 2, 3])
        expect(download).toHaveBeenCalledWith('received-audios/meta_u1/a.ogg')
    })
})

describe('cleanupOldWebhookJobs', () => {
    it('apaga só concluídas/erro com mais de 30 dias', async () => {
        const lt = vi.fn().mockResolvedValue({ error: null, count: 4 })
        const inFn = vi.fn(() => ({ lt }))
        const del = vi.fn(() => ({ in: inFn }))
        const db = { from: vi.fn(() => ({ delete: del })) }
        const now = new Date('2026-12-31T12:00:00Z')
        expect(await cleanupOldWebhookJobs(db as never, now)).toBe(4)
        expect(db.from).toHaveBeenCalledWith('webhook_jobs')
        expect(inFn).toHaveBeenCalledWith('status', ['done', 'failed'])
        expect(lt).toHaveBeenCalledWith('created_at', webhookJobsCutoff(now))
        expect(webhookJobsCutoff(now)).toBe('2026-12-01T12:00:00.000Z')
    })
    it('não quebra o resto da limpeza se der erro', async () => {
        const db = { from: vi.fn(() => { throw new Error('caiu') }) }
        expect(await cleanupOldWebhookJobs(db as never)).toBe(-1)
    })
})

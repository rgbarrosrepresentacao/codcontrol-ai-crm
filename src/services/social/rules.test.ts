import { describe, it, expect } from 'vitest'
import { validatePost, ownMediaUrl, countHashtags, needsRefresh, friendlyError, isTemporaryError, isVideoUrl } from './rules'
import { authorizeUrl, instagramConfig } from './instagram'

const U = '11111111-1111-1111-1111-111111111111'
const ACC = '22222222-2222-2222-2222-222222222222'
const img = (n = 'a') => `https://x.supabase.co/storage/v1/object/public/social-media/${U}/${n}.jpg`
const vid = (n = 'v') => `https://x.supabase.co/storage/v1/object/public/social-media/${U}/${n}.mp4`
const NOW = new Date('2026-12-17T12:00:00Z')

describe('validatePost', () => {
    it('foto agora', () => {
        const r = validatePost({ accountId: ACC, mediaType: 'IMAGE', mediaUrls: [img()], caption: ' Oi ' }, U, NOW)
        expect(r.ok).toBe(true)
        if (r.ok) { expect(r.post.caption).toBe('Oi'); expect(r.post.scheduled_at).toBe(NOW.toISOString()) }
    })
    it('foto de outra conta é ignorada', () => {
        expect(validatePost({ accountId: ACC, mediaType: 'IMAGE', mediaUrls: [img().replace(U, 'outra')] }, U, NOW).ok).toBe(false)
    })
    it('foto não pode ser vídeo', () => expect(validatePost({ accountId: ACC, mediaType: 'IMAGE', mediaUrls: [vid()] }, U, NOW).ok).toBe(false))
    it('reels precisa de vídeo', () => {
        expect(validatePost({ accountId: ACC, mediaType: 'REELS', mediaUrls: [img()] }, U, NOW).ok).toBe(false)
        expect(validatePost({ accountId: ACC, mediaType: 'REELS', mediaUrls: [vid()] }, U, NOW).ok).toBe(true)
    })
    it('carrossel de 2 a 10', () => {
        expect(validatePost({ accountId: ACC, mediaType: 'CAROUSEL', mediaUrls: [img()] }, U, NOW).ok).toBe(false)
        expect(validatePost({ accountId: ACC, mediaType: 'CAROUSEL', mediaUrls: [img('a'), vid('b')] }, U, NOW).ok).toBe(true)
        expect(validatePost({ accountId: ACC, mediaType: 'CAROUSEL', mediaUrls: Array.from({ length: 11 }, (_, i) => img(String(i))) }, U, NOW).ok).toBe(false)
    })
    it('agendamento no passado e longe demais', () => {
        expect(validatePost({ accountId: ACC, mediaType: 'IMAGE', mediaUrls: [img()], scheduledAt: '2026-12-17T10:00:00Z' }, U, NOW).ok).toBe(false)
        expect(validatePost({ accountId: ACC, mediaType: 'IMAGE', mediaUrls: [img()], scheduledAt: '2027-06-01T10:00:00Z' }, U, NOW).ok).toBe(false)
        const r = validatePost({ accountId: ACC, mediaType: 'IMAGE', mediaUrls: [img()], scheduledAt: '2026-12-19T22:00:00Z' }, U, NOW)
        expect(r.ok && r.post.scheduled_at).toBe('2026-12-19T22:00:00.000Z')
    })
    it('hashtags e legenda longa', () => {
        const tags = Array.from({ length: 31 }, (_, i) => `#t${i}`).join(' ')
        expect(validatePost({ accountId: ACC, mediaType: 'IMAGE', mediaUrls: [img()], caption: tags }, U, NOW).ok).toBe(false)
        expect(validatePost({ accountId: ACC, mediaType: 'IMAGE', mediaUrls: [img()], caption: 'a'.repeat(2201) }, U, NOW).ok).toBe(false)
    })
    it('conta inválida', () => expect(validatePost({ accountId: 'x', mediaType: 'IMAGE', mediaUrls: [img()] }, U, NOW).ok).toBe(false))
})

describe('ajudantes', () => {
    it('ownMediaUrl', () => {
        expect(ownMediaUrl(img(), U)).toBe(true)
        expect(ownMediaUrl('http://x.supabase.co/storage/v1/object/public/social-media/' + U + '/a.jpg', U)).toBe(false)
        expect(ownMediaUrl(42, U)).toBe(false)
    })
    it('countHashtags', () => expect(countHashtags('oi #body #modelador e #COD! email@x.com')).toBe(3))
    it('isVideoUrl', () => { expect(isVideoUrl(vid())).toBe(true); expect(isVideoUrl(img())).toBe(false) })
    it('needsRefresh', () => {
        const day = 86_400_000
        expect(needsRefresh(new Date(NOW.getTime() + 5 * day).toISOString(), new Date(NOW.getTime() - 50 * day).toISOString(), NOW)).toBe(true)
        expect(needsRefresh(new Date(NOW.getTime() + 40 * day).toISOString(), null, NOW)).toBe(false)
        expect(needsRefresh(new Date(NOW.getTime() + 5 * day).toISOString(), new Date(NOW.getTime() - 3_600_000).toISOString(), NOW)).toBe(false)
        expect(needsRefresh(new Date(NOW.getTime() - day).toISOString(), null, NOW)).toBe(false)
    })
    it('friendlyError', () => {
        expect(friendlyError('Error validating access token: Session has expired (code 190)')).toMatch(/Conecte o Instagram de novo/)
        expect(friendlyError('The aspect ratio is not supported')).toMatch(/tamanho/)
        expect(friendlyError('xyz')).toMatch(/recusou/)
    })
    it('isTemporaryError', () => {
        expect(isTemporaryError('An unexpected error has occurred. Please retry your request later. (code 2)')).toBe(true)
        expect(isTemporaryError('Invalid parameter (code 100)')).toBe(false)
    })
})

describe('instagram config', () => {
    it('sem chaves não está pronto', () => expect(instagramConfig({}).ready).toBe(false))
    it('link de login com permissões e volta certa', () => {
        const env = { INSTAGRAM_APP_ID: '123', INSTAGRAM_APP_SECRET: 's', APP_URL: 'https://codcontrolpro.bond/' }
        const u = new URL(authorizeUrl('abc', env))
        expect(u.host).toBe('www.instagram.com')
        expect(u.searchParams.get('client_id')).toBe('123')
        expect(u.searchParams.get('redirect_uri')).toBe('https://codcontrolpro.bond/api/social/instagram/callback')
        expect(u.searchParams.get('scope')).toBe('instagram_business_basic,instagram_business_content_publish')
        expect(u.searchParams.get('state')).toBe('abc')
        expect(u.toString()).not.toContain('s&')
    })
    it('endereço de volta usa só o domínio, mesmo com caminho na APP_URL', () => {
        const c = instagramConfig({ APP_URL: 'https://codcontrolpro.bond/api/whatsapp/webhook' })
        expect(c.redirectUri).toBe('https://codcontrolpro.bond/api/social/instagram/callback')
        expect(instagramConfig({}).redirectUri).toBe('https://codcontrolpro.bond/api/social/instagram/callback')
    })
})

import { isPrivateAddress, looksLikeJpeg } from './rules'
import { parseBrasilia } from '../mcp/tools-social'

describe('importar foto com segurança', () => {
    it('isPrivateAddress', () => {
        for (const ip of ['127.0.0.1', '10.1.2.3', '172.16.0.1', '172.31.9.9', '192.168.0.10', '169.254.169.254', '100.64.0.1', '0.0.0.0', '::1', 'fd00::1', 'fe80::1', '::ffff:127.0.0.1'])
            expect(isPrivateAddress(ip), ip).toBe(true)
        for (const ip of ['8.8.8.8', '172.32.0.1', '187.53.110.246', '2606:4700::1'])
            expect(isPrivateAddress(ip), ip).toBe(false)
    })
    it('looksLikeJpeg', () => {
        expect(looksLikeJpeg(new Uint8Array([0xff, 0xd8, 0xff, 0xe0]))).toBe(true)
        expect(looksLikeJpeg(new Uint8Array([0x89, 0x50, 0x4e, 0x47]))).toBe(false)
    })
    it('parseBrasilia', () => {
        expect(parseBrasilia('')).toBe('')
        expect(parseBrasilia('2026-12-20T19:30')).toBe('2026-12-20T19:30:00-03:00')
        expect(new Date(parseBrasilia('2026-12-20 19:30')).toISOString()).toBe('2026-12-20T22:30:00.000Z')
        expect(parseBrasilia('2026-12-20T19:30:00Z')).toBe('2026-12-20T19:30:00Z')
        expect(() => parseBrasilia('amanhã às 7')).toThrow()
    })
})

import { describe, it, expect } from 'vitest'
import { createHmac } from 'node:crypto'
import {
    instagramAttachmentType, instagramErrorText, InstagramSendError, labelInstagramContact, plainForInstagram, splitForInstagram, iceBreakerQuestions } from './instagram-direct'
import {
    buildInstagramBody, echoContent, instagramVerifyToken, instagramWebhookSecrets, isStaleInstagramEvent,
    parseInstagramEvents, verifyInstagramSignature,
} from './instagram-inbound'
import { directMeta, instagramContactLabel, pickSourceInstance } from './direct-account'
import { authorizeUrl } from './instagram'
import { instagramContext } from '../whatsapp/instagram-channel'
import { normalizeOrderData, summaryFacts } from '../orders/order-data'
import { noticeJid } from '../delivery/plan'

const bytes = (s: string) => Buffer.byteLength(s, 'utf8')
const ACCOUNT = '1784000000000001'
const CUSTOMER = '9990000000000001'

const event = (message: Record<string, unknown>, from = CUSTOMER, to = ACCOUNT) => ({
    object: 'instagram',
    entry: [{ id: ACCOUNT, messaging: [{ sender: { id: from }, recipient: { id: to }, timestamp: 1_800_000_000_000, message: { mid: 'm1', ...message } }] }],
})

describe('envio no Direct', () => {
    it('tira o negrito e o riscado do WhatsApp', () => {
        expect(plainForInstagram('*Resumo do pedido* de ~R$ 99~ R$ 79')).toBe('Resumo do pedido de R$ 99 R$ 79')
    })
    it('divide texto grande sem partir palavra nem emoji', () => {
        expect(splitForInstagram('Oi!')).toEqual(['Oi!'])
        const long = Array.from({ length: 80 }, (_, i) => `Frase número ${i} com acentuação e 😀.`).join(' ')
        const parts = splitForInstagram(long, 200)
        expect(parts.length).toBeGreaterThan(1)
        expect(parts.every(p => bytes(p) <= 200 && !p.includes('�'))).toBe(true)
        expect(parts.join(' ').replace(/\s+/g, ' ')).toBe(long)
        const emojis = splitForInstagram('😀'.repeat(100), 30)
        expect(emojis.join('')).toBe('😀'.repeat(100))
    })
    it('só manda os formatos que o Instagram aceita', () => {
        expect(instagramAttachmentType('image', 'https://x.test/a.JPG?token=1')).toBe('image')
        expect(instagramAttachmentType('image', 'https://x.test/a.webp')).toBeNull()
        expect(instagramAttachmentType('audio', 'https://x.test/a.ogg')).toBeNull()
        expect(instagramAttachmentType('audio', 'https://x.test/a.m4a')).toBe('audio')
        expect(instagramAttachmentType('document', 'https://x.test/a.pdf')).toBe('file')
    })
    it('nos avisos ao dono, quem veio do Direct aparece como Instagram', () => {
        expect(labelInstagramContact(`📱 *WhatsApp:* ${instagramContactLabel('maria.teste')}`)).toBe('📱 *Instagram:* @maria.teste (Instagram)')
        expect(labelInstagramContact('📱 *WhatsApp:* cliente do Instagram')).toBe('📱 *Instagram:* cliente do Instagram')
        expect(labelInstagramContact('📱 *WhatsApp:* 5511988887777 — @maria (Instagram)')).toContain('*WhatsApp:* 5511')
    })
    it('explica a regra das 24 horas', () => {
        expect(instagramErrorText(new InstagramSendError('outside window', 10, 2534022))).toContain('24 horas')
    })
})

describe('aviso de mensagem do Instagram', () => {
    it('confere a assinatura', () => {
        const secrets = instagramWebhookSecrets({ INSTAGRAM_APP_SECRET: 'segredo-de-teste' })
        const raw = '{"object":"instagram"}'
        const good = 'sha256=' + createHmac('sha256', 'segredo-de-teste').update(raw).digest('hex')
        expect(verifyInstagramSignature(raw, good, secrets)).toBe(true)
        expect(verifyInstagramSignature(raw + ' ', good, secrets)).toBe(false)
        expect(verifyInstagramSignature(raw, null, secrets)).toBe(false)
    })
    it('código de verificação fixo, sem precisar de outra configuração', () => {
        const token = instagramVerifyToken({ ENCRYPTION_KEY: 'x'.repeat(32) })
        expect(token).toHaveLength(32)
        expect(instagramVerifyToken({ ENCRYPTION_KEY: 'x'.repeat(32) })).toBe(token)
        expect(instagramVerifyToken({})).toBeNull()
    })
    it('mensagem da cliente vira o mesmo formato do WhatsApp', () => {
        const [ev] = parseInstagramEvents(event({ text: 'tem tamanho M?', referral: { ad_id: '123', ads_context_data: { ad_title: 'Vestido' } } }))
        expect(ev).toMatchObject({ kind: 'message', customerId: CUSTOMER, mid: 'm1', text: 'tem tamanho M?' })
        const body = buildInstagramBody(ev, { instanceName: `ig_${ACCOUNT}`, pushName: 'Teste', username: 'teste' })
        expect(body.data.key).toEqual({ fromMe: false, remoteJid: `${CUSTOMER}@instagram`, id: 'm1' })
        expect(body.data.message).toEqual({ conversation: 'tem tamanho M?' })
        expect(body.data.referral).toEqual({ source_id: '123', headline: 'Vestido' })
    })
    it('resposta escrita no app é um eco', () => {
        const [ev] = parseInstagramEvents(event({ text: 'oi', is_echo: true }, ACCOUNT, CUSTOMER))
        expect(ev).toMatchObject({ kind: 'echo', customerId: CUSTOMER })
    })
    it('foto, story, publicação e mensagem apagada', () => {
        const [photo] = parseInstagramEvents(event({ attachments: [{ type: 'image', payload: { url: 'https://cdn.test/f' } }] }))
        expect(echoContent(photo)).toEqual({ content: '[Foto]', type: 'image' })
        const body = buildInstagramBody(photo, { instanceName: 'ig_1', mediaUrl: 'https://s.test/f.jpg', pushName: null, username: null })
        expect(body.metaMediaUrl).toBe('https://s.test/f.jpg')
        expect(parseInstagramEvents(event({ text: 'quanto?', reply_to: { story: { id: 's' } } }))[0].text).toBe('(Respondendo ao seu story) quanto?')
        expect(parseInstagramEvents(event({ attachments: [{ type: 'share', payload: { url: 'https://cdn.test/p' } }] }))[0].text).toBe('[Compartilhou uma publicação]')
        expect(parseInstagramEvents(event({ is_deleted: true }))).toEqual([])
        expect(parseInstagramEvents({ object: 'page' })).toEqual([])
    })
    it('não responde aviso de mais de 24 horas', () => {
        expect(isStaleInstagramEvent(1000, 1000 + 25 * 3600_000)).toBe(true)
        expect(isStaleInstagramEvent(Date.now())).toBe(false)
    })
})

describe('conta ligada', () => {
    it('a IA vem ligada e usa o número oficial por padrão', () => {
        expect(directMeta({}).ai_on).toBe(true)
        expect(directMeta({ ai_on: false }).ai_on).toBe(false)
        expect(directMeta({}).off_campaign_ids).toEqual([]);
        expect(directMeta({ off_campaign_ids: ['x'] }).off_campaign_ids).toEqual(['x']);
        const rows = [
            { id: 'ig', provider_type: 'INSTAGRAM', status: 'connected' },
            { id: 'qr', provider_type: 'EVOLUTION', status: 'connected' },
            { id: 'meta', provider_type: 'META', status: 'connected' },
        ]
        expect(pickSourceInstance(rows)?.id).toBe('meta')
        expect(pickSourceInstance(rows.slice(0, 2))?.id).toBe('qr')
        expect(pickSourceInstance(rows.slice(0, 1))).toBeNull()
        expect(instagramContactLabel('loja_teste')).toBe('@loja_teste (Instagram)')
    })
    it('só pede a permissão de mensagens quando é para o Direct', () => {
        const env = { INSTAGRAM_APP_ID: '1', INSTAGRAM_APP_SECRET: '2', NEXT_PUBLIC_APP_URL: 'https://exemplo.test' }
        expect(new URL(authorizeUrl('s', env)).searchParams.get('scope')).not.toContain('manage_messages')
        expect(new URL(authorizeUrl('s', env, true)).searchParams.get('scope')).toContain('instagram_business_manage_messages')
    })
})

describe('pedido e avisos pelo Direct', () => {
    it('pede o WhatsApp só na venda com entrega', () => {
        expect(instagramContext('entrega')).toContain('WhatsApp')
        expect(instagramContext('entrega')).toContain('DDD')
        expect(instagramContext('link')).not.toContain('DDD')
    })
    it('guarda o WhatsApp informado, e ele não vira tamanho do produto', () => {
        expect(normalizeOrderData({ telefone: '(11) 98888-7777' })?.telefone).toBe('5511988887777')
        expect(normalizeOrderData({ telefone: '123' })?.telefone).toBeUndefined()
        const facts = summaryFacts('Resumo do pedido\nTamanho: G\nWhatsApp: (11) 98888-7777', { sizes: ['P', 'M', 'G'] })
        expect(facts.variation).toBe('G')
    })
    it('aviso de entrega vai para o WhatsApp do pedido', () => {
        expect(noticeJid('5511988887777@s.whatsapp.net', null)).toBe('5511988887777@s.whatsapp.net')
        expect(noticeJid(`${CUSTOMER}@instagram`, '5511988887777')).toBe('5511988887777@s.whatsapp.net')
        expect(noticeJid(`${CUSTOMER}@instagram`, '')).toBeNull()
    })
})

describe('botões de produto do Direct', () => {
    it('usa a frase de gatilho, no máximo 4', () => {
        const list = [1, 2, 3, 4, 5].map(n => ({ id: `c${n}`, name: `Produto ${n}`, trigger_phrase: `Quero o produto ${n}` }));
        const q = iceBreakerQuestions(list);
        expect(q).toHaveLength(4);
        expect(q[0]).toEqual({ question: 'Quero o produto 1', payload: 'produto_c1' });
    });

    it('sem gatilho (ou gatilho longo), usa o nome', () => {
        const q = iceBreakerQuestions([{ id: 'a', name: 'Cinta', trigger_phrase: 'x'.repeat(200) }, { id: 'b', name: 'Meia', trigger_phrase: null }]);
        expect(q.map(i => i.question)).toEqual(['Quero saber sobre Cinta', 'Quero saber sobre Meia']);
    });

    it('o toque no botão vale mesmo sem código de mensagem', () => {
        const events = parseInstagramEvents({
            object: 'instagram',
            entry: [{ id: '100', messaging: [{ sender: { id: '200' }, recipient: { id: '100' }, timestamp: 5, postback: { title: 'Quero o produto 1' } }] }],
        });
        expect(events).toMatchObject([{ kind: 'message', customerId: '200', text: 'Quero o produto 1', mid: 'pb_200_5' }]);
    });
});

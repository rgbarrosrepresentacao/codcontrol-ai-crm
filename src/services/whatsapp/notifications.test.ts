import { describe, it, expect, vi, beforeEach } from 'vitest'

const sendText = vi.fn()
vi.mock('@/lib/evolution', () => ({ evolutionApi: { sendTextMessage: (...a: unknown[]) => sendText(...a) } }))
vi.mock('@/lib/supabase-admin', () => ({ getSupabaseAdmin: vi.fn() }))
vi.mock('@/services/whatsapp/messages', () => ({ MessageService: { send: vi.fn() } }))
vi.mock('@/services/whatsapp/MetaProvider', () => ({ MetaProvider: vi.fn() }))

import { NotificationService } from './notifications'

const EVOLUTION = { id: 'inst-1', user_id: 'dono-1', instance_name: 'loja', provider_type: 'EVOLUTION' }

describe('aviso ao dono pelo número da Evolution', () => {
    beforeEach(() => {
        sendText.mockReset()
        vi.spyOn(console, 'log').mockImplementation(() => undefined)
        vi.spyOn(console, 'error').mockImplementation(() => undefined)
    })

    it('manda só os dígitos com 55 (a Evolution acha sozinha o WhatsApp com ou sem o 9 a mais)', async () => {
        sendText.mockResolvedValue({ key: { id: 'msg-1' } })
        const ok = await NotificationService.sendSaleNotification(EVOLUTION, 'Venda nova!', '98 99999-1234')
        expect(ok).toBe(true)
        expect(sendText).toHaveBeenCalledWith('loja', '5598999991234', 'Venda nova!')
    })

    it('se a Evolution recusar, devolve falso sem quebrar', async () => {
        sendText.mockRejectedValue(new Error('Failed to send message: Bad Request'))
        const ok = await NotificationService.sendSaleNotification(EVOLUTION, 'Venda nova!', '98 99999-1234')
        expect(ok).toBe(false)
    })
})

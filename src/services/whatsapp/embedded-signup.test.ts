import { describe, it, expect } from 'vitest';
import {
    embeddedSignupSettings, cleanMetaId, exchangeCode, subscribeApp, registerNumber, requestCoexistenceSync,
    randomPin, digitsOnly, friendlyMetaError, MetaStepError,
} from './embedded-signup';

type Call = { url: string; init?: RequestInit };
function fakeFetch(responses: Array<{ ok?: boolean; body: unknown }>) {
    const calls: Call[] = [];
    const fn = async (url: string, init?: RequestInit) => {
        calls.push({ url, init });
        const r = responses.shift() || { body: {} };
        return { ok: r.ok !== false, status: r.ok === false ? 400 : 200, json: async () => r.body } as Response;
    };
    return { fn, calls };
}

describe('conexão fácil da API Oficial', () => {
    it('só liga com app, configuração e chave secreta', () => {
        expect(embeddedSignupSettings({})).toBeNull();
        expect(embeddedSignupSettings({ META_APP_ID: '1', META_ES_CONFIG_ID: '2' })).toBeNull();
        const s = embeddedSignupSettings({ META_APP_ID: ' 123 ', META_ES_CONFIG_ID: '456', META_APP_SECRET: 'x' });
        expect(s).toMatchObject({ appId: '123', configId: '456' });
        expect(JSON.stringify(s)).not.toContain('"x"');
    });

    it('aceita só ids numéricos', () => {
        expect(cleanMetaId('123456789')).toBe('123456789');
        expect(cleanMetaId(' 123456789 ')).toBe('123456789');
        expect(cleanMetaId('12a')).toBeNull();
        expect(cleanMetaId(undefined)).toBeNull();
    });

    it('troca o código pelo token', async () => {
        const { fn, calls } = fakeFetch([{ body: { access_token: 'TOKEN', token_type: 'bearer' } }]);
        expect(await exchangeCode('CODE', 'APP', 'SECRET', fn)).toBe('TOKEN');
        expect(calls[0].url).toContain('/oauth/access_token?');
        expect(calls[0].url).toContain('code=CODE');
    });

    it('erro da Meta vira MetaStepError', async () => {
        const { fn } = fakeFetch([{ ok: false, body: { error: { message: 'Invalid code', code: 100 } } }]);
        await expect(exchangeCode('X', 'A', 'S', fn)).rejects.toBeInstanceOf(MetaStepError);
    });

    it('assina a conta e registra o número com PIN', async () => {
        const { fn, calls } = fakeFetch([{ body: { success: true } }, { body: { success: true } }]);
        await subscribeApp('111', 'T', fn);
        await registerNumber('222', '123456', 'T', fn);
        expect(calls[0].url).toMatch(/\/111\/subscribed_apps$/);
        expect(calls[0].init?.method).toBe('POST');
        expect((calls[0].init?.headers as Record<string, string>).Authorization).toBe('Bearer T');
        expect(calls[1].url).toMatch(/\/222\/register$/);
        expect(JSON.parse(String(calls[1].init?.body))).toEqual({ messaging_product: 'whatsapp', pin: '123456' });
    });

    it('coexistência pede contatos e histórico e não trava se um falhar', async () => {
        const { fn, calls } = fakeFetch([{ body: { success: true } }, { ok: false, body: { error: { message: 'recusado' } } }]);
        const failed = await requestCoexistenceSync('333', 'T', fn);
        expect(calls.map(c => JSON.parse(String(c.init?.body)).sync_type)).toEqual(['smb_app_state_sync', 'history']);
        expect(failed).toHaveLength(1);
    });

    it('PIN, número e mensagens simples', () => {
        expect(randomPin()).toMatch(/^\d{6}$/);
        expect(digitsOnly('+55 65 99999-0000')).toBe('5565999990000');
        expect(friendlyMetaError('token', new Error('x'))).toContain('Conectar');
        expect(friendlyMetaError('registrar', new Error('two-step verification PIN mismatch'))).toContain('duas etapas');
    });
});

import { describe, it, expect, vi, afterEach } from 'vitest';
import { buildChatBody, chatCompletion, chatModel, isLegacyModel, DEFAULT_CHAT_MODEL, FALLBACK_CHAT_MODEL } from './openai-chat';

const messages = [{ role: 'user', content: 'oi' }];

afterEach(() => {
    vi.unstubAllGlobals();
    vi.unstubAllEnvs();
    vi.restoreAllMocks();
});

describe('modelo do ChatGPT', () => {
    it('padrão é o gpt-6-luna; dá para voltar pelo servidor sem publicar código', () => {
        vi.stubEnv('OPENAI_CHAT_MODEL', '');
        expect(chatModel()).toBe(DEFAULT_CHAT_MODEL);
        vi.stubEnv('OPENAI_CHAT_MODEL', 'gpt-4o-mini');
        expect(chatModel()).toBe('gpt-4o-mini');
        expect(isLegacyModel('gpt-4o-mini')).toBe(true);
        expect(isLegacyModel('gpt-6-luna')).toBe(false);
    });

    it('modelo novo: sem raciocínio (rápido), max_completion_tokens e JSON', () => {
        expect(buildChatBody({ messages, temperature: 0.6, maxTokens: 500, json: true }, 'gpt-6-luna')).toEqual({
            model: 'gpt-6-luna', messages, reasoning_effort: 'none', temperature: 0.6, max_completion_tokens: 500,
            response_format: { type: 'json_object' },
        });
    });

    it('modelo novo pensando: não manda temperature', () => {
        const body = buildChatBody({ messages, temperature: 0.7, effort: 'low' }, 'gpt-6-luna');
        expect(body.reasoning_effort).toBe('low');
        expect(body).not.toHaveProperty('temperature');
    });

    it('modelo antigo: igual era antes', () => {
        expect(buildChatBody({ messages, temperature: 0.1, maxTokens: 20 }, 'gpt-4o-mini')).toEqual({
            model: 'gpt-4o-mini', messages, temperature: 0.1, max_tokens: 20,
        });
    });
});

describe('plano B automático', () => {
    const reply = (status: number, body = '{}') => new Response(body, { status });
    const sentModels = (fetchMock: ReturnType<typeof vi.fn>) =>
        fetchMock.mock.calls.map(c => JSON.parse((c[1] as RequestInit).body as string) as Record<string, unknown>);

    it('deu certo de primeira: uma chamada só', async () => {
        const fetchMock = vi.fn().mockResolvedValue(reply(200));
        vi.stubGlobal('fetch', fetchMock);
        const res = await chatCompletion('k', { messages, temperature: 0.6 }, 1000);
        expect(res.status).toBe(200);
        expect(fetchMock).toHaveBeenCalledTimes(1);
        expect(sentModels(fetchMock)[0].model).toBe(DEFAULT_CHAT_MODEL);
    });

    it('temperature recusada: tenta de novo sem ela, no mesmo modelo', async () => {
        vi.spyOn(console, 'warn').mockImplementation(() => {});
        const fetchMock = vi.fn().mockResolvedValueOnce(reply(400, 'temperature not supported')).mockResolvedValueOnce(reply(200));
        vi.stubGlobal('fetch', fetchMock);
        const res = await chatCompletion('k', { messages, temperature: 0.6 }, 1000);
        expect(res.status).toBe(200);
        const [a, b] = sentModels(fetchMock);
        expect(a).toHaveProperty('temperature');
        expect(b).not.toHaveProperty('temperature');
        expect(b.model).toBe(DEFAULT_CHAT_MODEL);
    });

    it('modelo indisponível: cai para o modelo reserva, que não está para sair do ar', async () => {
        vi.spyOn(console, 'warn').mockImplementation(() => {});
        vi.spyOn(console, 'error').mockImplementation(() => {});
        const fetchMock = vi.fn()
            .mockResolvedValueOnce(reply(404, 'model not found'))
            .mockResolvedValueOnce(reply(404, 'model not found'))
            .mockResolvedValueOnce(reply(200));
        vi.stubGlobal('fetch', fetchMock);
        const res = await chatCompletion('k', { messages, temperature: 0, maxTokens: 20 }, 1000);
        expect(res.status).toBe(200);
        const last = sentModels(fetchMock)[2];
        expect(FALLBACK_CHAT_MODEL).toBe('gpt-5.6-luna');
        expect(last).toEqual({ model: FALLBACK_CHAT_MODEL, messages, reasoning_effort: 'none', temperature: 0, max_completion_tokens: 20 });
    });

    it('chave errada ou sem crédito: não troca de modelo (o erro segue igual)', async () => {
        for (const status of [401, 429, 500]) {
            const fetchMock = vi.fn().mockResolvedValue(reply(status));
            vi.stubGlobal('fetch', fetchMock);
            expect((await chatCompletion('k', { messages }, 1000)).status).toBe(status);
            expect(fetchMock).toHaveBeenCalledTimes(1);
        }
    });
});

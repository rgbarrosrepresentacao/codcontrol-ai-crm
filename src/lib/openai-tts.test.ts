import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { generateSpeech, spokenMatches, DEFAULT_VOICE_MODEL } from './openai-tts';

vi.mock('@/services/ai-credits/wallet', () => ({ recordAiUsage: vi.fn() }));

beforeEach(() => {
    vi.stubEnv('OPENAI_TTS_MODEL', '');
    vi.spyOn(console, 'log').mockImplementation(() => {});
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    vi.spyOn(console, 'error').mockImplementation(() => {});
});
afterEach(() => {
    vi.unstubAllGlobals();
    vi.unstubAllEnvs();
    vi.restoreAllMocks();
});

const spoke = (transcript: string) => new Response(JSON.stringify({ choices: [{ message: { audio: { data: 'T2dnUw==', transcript } } }] }), { status: 200 });

describe('o áudio disse o que foi pedido?', () => {
    it('aceita diferença só de acento, pontuação, emoji e "R$" falado como reais', () => {
        expect(spokenMatches('Oi, amor! Tudo bem? 😍', 'oi amor, tudo bem')).toBe(true);
        expect(spokenMatches('Sai por R$ 99 no total', 'Sai por 99 reais no total.')).toBe(true);
    });
    it('recusa quando o modelo responde em vez de ler', () => {
        expect(spokenMatches('Qual é o seu nome?', 'Eu sou um assistente virtual, não tenho nome.')).toBe(false);
    });
    it('recusa introdução, comentário no final e áudio cortado', () => {
        const pedido = 'Me confirma o seu endereço com o número da casa';
        expect(spokenMatches(pedido, `Claro, vou ler: ${pedido}`)).toBe(false);
        expect(spokenMatches(pedido, `${pedido}. Posso ajudar em algo mais?`)).toBe(false);
        expect(spokenMatches(pedido, 'Me confirma o seu endereço')).toBe(false);
        expect(spokenMatches(pedido, '')).toBe(false);
    });
    it('texto longo tolera uma palavra diferente no meio', () => {
        const longo = 'um dois três quatro cinco seis sete oito nove dez onze doze treze catorze quinze dezesseis dezessete dezoito dezenove vinte';
        expect(spokenMatches(longo, longo.replace('dez ', 'déis '))).toBe(true);
        expect(spokenMatches(longo, longo.replace('dez onze', 'x y'))).toBe(false);
    });
});

describe('voz pelo gpt-audio-1.5', () => {
    it('manda o texto como roteiro e devolve o áudio em base64', async () => {
        const fetchMock = vi.fn().mockResolvedValue(spoke('Seu pedido saiu!'));
        vi.stubGlobal('fetch', fetchMock);
        await expect(generateSpeech('Seu pedido saiu!', 'marin', 'k', 'opus')).resolves.toBe('T2dnUw==');
        const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit];
        const body = JSON.parse(init.body as string);
        expect(url).toBe('https://api.openai.com/v1/chat/completions');
        expect(body.model).toBe(DEFAULT_VOICE_MODEL);
        expect(body.audio).toEqual({ voice: 'marin', format: 'opus' });
        expect(body.messages.at(-1).content).toBe('<roteiro>\nSeu pedido saiu!\n</roteiro>');
    });

    it('não manda emoji para ser falado', async () => {
        const fetchMock = vi.fn().mockResolvedValue(spoke('Já separo o seu'));
        vi.stubGlobal('fetch', fetchMock);
        await generateSpeech('Já separo o seu ✅ 😍', 'marin', 'k');
        expect(JSON.parse((fetchMock.mock.calls[0][1] as RequestInit).body as string).messages.at(-1).content).toBe('<roteiro>\nJá separo o seu\n</roteiro>');
    });

    it('saiu diferente: tenta mais uma vez e, se acertar, usa', async () => {
        const fetchMock = vi.fn().mockResolvedValueOnce(spoke('Claro! Seu pedido saiu!')).mockResolvedValueOnce(spoke('Seu pedido saiu!'));
        vi.stubGlobal('fetch', fetchMock);
        await expect(generateSpeech('Seu pedido saiu!', 'marin', 'k')).resolves.toBe('T2dnUw==');
        expect(fetchMock).toHaveBeenCalledTimes(2);
    });

    it('saiu diferente duas vezes: dá erro (a resposta vai por escrito)', async () => {
        const fetchMock = vi.fn().mockImplementation(async () => spoke('Não posso ajudar com isso.'));
        vi.stubGlobal('fetch', fetchMock);
        await expect(generateSpeech('Qual é o seu CEP?', 'marin', 'k')).rejects.toThrow('diferente');
        expect(fetchMock).toHaveBeenCalledTimes(2);
    });

    it('chave sem acesso: não insiste', async () => {
        const fetchMock = vi.fn().mockResolvedValue(new Response(JSON.stringify({ error: { message: 'sem acesso' } }), { status: 404 }));
        vi.stubGlobal('fetch', fetchMock);
        await expect(generateSpeech('Oi', 'marin', 'k')).rejects.toThrow('sem acesso');
        expect(fetchMock).toHaveBeenCalledTimes(1);
    });
});

import { describe, it, expect } from 'vitest';
import { buildEvolutionLikeMessage, metaMediaToDownload, isStaleMetaMessage, metaStatusUpdate, describeLocation } from './meta-normalize';

describe('mensagens da API oficial da Meta', () => {
    it('texto, botão e lista viram conversa', () => {
        expect(buildEvolutionLikeMessage({ type: 'text', text: { body: 'oi' } })).toEqual({ conversation: 'oi' });
        expect(buildEvolutionLikeMessage({ type: 'button', button: { text: 'Quero sim' } })).toEqual({ conversation: 'Quero sim' });
        expect(buildEvolutionLikeMessage({ type: 'interactive', interactive: { list_reply: { title: 'Tamanho M' } } })).toEqual({ conversation: 'Tamanho M' });
    });
    it('foto chega com o endereço baixado e a legenda (antes era descartada)', () => {
        const m = { type: 'image', image: { id: 'img1', caption: 'esse é meu endereço', mime_type: 'image/jpeg' } };
        expect(metaMediaToDownload(m)).toEqual({ id: 'img1', kind: 'image' });
        expect(buildEvolutionLikeMessage(m, 'https://x/f.jpeg')).toEqual({ imageMessage: { url: 'https://x/f.jpeg', caption: 'esse é meu endereço', mimetype: 'image/jpeg' } });
    });
    it('áudio continua indo para transcrição', () => {
        const m = { type: 'audio', audio: { id: 'a1' } };
        expect(metaMediaToDownload(m)).toEqual({ id: 'a1', kind: 'audio' });
        expect(buildEvolutionLikeMessage(m, 'u')).toEqual({ audioMessage: { url: 'u' }, pttMessage: { url: 'u' } });
    });
    it('localização, documento, vídeo e figurinha não são mais descartados', () => {
        expect(buildEvolutionLikeMessage({ type: 'location', location: { latitude: -19.9, longitude: -43.9, name: 'Casa' } }))
            .toEqual({ locationMessage: { degreesLatitude: -19.9, degreesLongitude: -43.9, name: 'Casa', address: undefined } });
        expect(buildEvolutionLikeMessage({ type: 'document', document: { filename: 'comprovante.pdf' } })).toMatchObject({ conversation: '[Documento: comprovante.pdf]' });
        expect(buildEvolutionLikeMessage({ type: 'video', video: {} })).toEqual({ videoMessage: { caption: undefined } });
        expect(buildEvolutionLikeMessage({ type: 'sticker' })).toEqual({ stickerMessage: {} });
        expect(metaMediaToDownload({ type: 'video', video: { id: 'v' } })).toBeNull();
    });
    it('reação e tipos desconhecidos são ignorados', () => {
        expect(buildEvolutionLikeMessage({ type: 'reaction' })).toBeNull();
        expect(buildEvolutionLikeMessage({ type: 'unsupported' })).toBeNull();
        expect(buildEvolutionLikeMessage({ type: 'text', text: { body: '' } })).toBeNull();
    });
    it('mensagem com mais de 24 h não é respondida (reenvio atrasado da Meta)', () => {
        const now = new Date('2026-12-06T18:00:00Z');
        const s = (d: string) => String(Math.floor(new Date(d).getTime() / 1000));
        expect(isStaleMetaMessage(s('2026-12-05T17:00:00Z'), now)).toBe(true);
        expect(isStaleMetaMessage(s('2026-12-06T17:59:00Z'), now)).toBe(false);
        expect(isStaleMetaMessage(undefined, now)).toBe(false);
    });
    it('confirmação de entrega só avança e falha vira "falhou" com o motivo', () => {
        expect(metaStatusUpdate({ id: 'w', status: 'delivered' })).toEqual({ status: 'delivered', from: ['sending', 'sent'] });
        expect(metaStatusUpdate({ id: 'w', status: 'read' })?.from).toContain('delivered');
        expect(metaStatusUpdate({ id: 'w', status: 'sent' })).toBeNull();
        const f = metaStatusUpdate({ id: 'w', status: 'failed', errors: [{ code: 131047, title: 'Re-engagement message' }] });
        expect(f?.status).toBe('failed');
        expect(f?.reason).toContain('131047');
    });
    it('localização vira texto útil para a IA', () => {
        expect(describeLocation({ degreesLatitude: -19.9, degreesLongitude: -43.9, address: 'Av. Afonso Pena' })).toContain('Av. Afonso Pena');
        expect(describeLocation(null)).toBe('[Localização]');
    });
});

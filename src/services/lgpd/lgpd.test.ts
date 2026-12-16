import { describe, it, expect } from 'vitest';
import { phoneHash } from './do-not-contact';
import { chatMediaPaths } from './media';

describe('LGPD', () => {
    it('código do número: mesmo número em formatos diferentes dá o mesmo código; contas diferentes, códigos diferentes', () => {
        const a = phoneHash('conta-1', '5511987654321');
        expect(a).toMatch(/^[0-9a-f]{64}$/);
        expect(phoneHash('conta-1', '11987654321')).toBe(a);
        expect(phoneHash('conta-1', '551187654321')).toBe(a);
        expect(phoneHash('conta-1', '5511987654321@s.whatsapp.net')).toBe(a);
        expect(phoneHash('conta-2', '5511987654321')).not.toBe(a);
        expect(phoneHash('conta-1', '')).toBeNull();
        expect(phoneHash('', '5511987654321')).toBeNull();
    });

    it('acha só os áudios e fotos da conversa, nunca fotos de produto', () => {
        const base = 'https://x.supabase.co/storage/v1/object/public/chat-media/';
        const paths = chatMediaPaths([
            `${base}received-audios/meta_d44e/abc.ogg`,
            JSON.stringify({ audioUrl: `${base}sent-audios/u1/m1.mp3` }),
            `foto ${base}received-images/meta_d44e/f.jpeg?t=1 e de novo ${base}received-audios/meta_d44e/abc.ogg`,
            `${base}d44e3ba1-user/kb/produto.png`,
            `${base}received-audios/../segredo.ogg`,
            null,
        ]);
        expect(paths.sort()).toEqual([
            'received-audios/meta_d44e/abc.ogg',
            'received-images/meta_d44e/f.jpeg',
            'sent-audios/u1/m1.mp3',
        ]);
    });
});

import { phoneRegex, eraseSummaryText } from './erase';

describe('apagar dados da cliente', () => {
    it('padrão do número aceita com e sem 55 e com e sem o 9', () => {
        const re = new RegExp(`^(${phoneRegex('5511987654321')})$`);
        for (const p of ['5511987654321', '551187654321', '11987654321', '1187654321']) expect(re.test(p)).toBe(true);
        expect(re.test('5511987654322')).toBe(false);
        expect(re.test('5521987654321')).toBe(false);
        expect(phoneRegex('')).toBeNull();
    });
    it('frase para o dono', () => {
        const t = eraseSummaryText({ contatos: 1, mensagens: 40, arquivos: 3, copias_brutas: 12, avisos_entrega: 0, listas_disparo: 0, pedidos_guardados: 1, pedidos_anonimizados: 0 });
        expect(t).toBe('Dados apagados: 40 mensagens, 3 áudios/fotos. O número entrou na lista Não contatar. 1 pedido(s) de venda feita ficaram guardados (a lei exige).');
    });
});

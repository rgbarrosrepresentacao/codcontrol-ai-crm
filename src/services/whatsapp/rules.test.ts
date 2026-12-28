import { describe, it, expect } from 'vitest';
import {
    buildDedupKeys, shouldPauseAI, sanitizeClassifierTag, canClassifierOverwrite,
    isOptOut, isHumanRequest, buildDateTimeContext, extractAdContext, formatOriginSource,
    resolveContactName, resolveContactStatus, safeEqual, getRawText, shouldReplyWithAudio, phoneKey, isWithinServiceWindow, toTemplateParam,
    canReclassify, reclassifiedTag,
} from './rules';

describe('buildDedupKeys (B4)', () => {
    const now = new Date('2026-12-05T15:30:10Z');
    it('usa ID + hash quando há texto', () => {
        const keys = buildDedupKeys('5511@s.whatsapp.net', 'ID1', 'Oi', now);
        expect(keys).toHaveLength(2);
        expect(keys[0]).toBe('ID1');
        expect(keys[1]).toMatch(/^HASH_/);
    });
    it('não gera hash para mídia sem texto: dois áudios no mesmo minuto não colidem', () => {
        const a = buildDedupKeys('5511@s.whatsapp.net', 'AUDIO1', '', now);
        const b = buildDedupKeys('5511@s.whatsapp.net', 'AUDIO2', '   ', now);
        expect(a).toEqual(['AUDIO1']);
        expect(b).toEqual(['AUDIO2']);
    });
    it('mesmo texto no mesmo minuto gera o mesmo hash', () => {
        const a = buildDedupKeys('x', 'A', 'quero', now);
        const b = buildDedupKeys('x', 'B', 'quero', new Date('2026-12-05T15:30:50Z'));
        expect(a[1]).toBe(b[1]);
    });
});

describe('shouldPauseAI (B2)', () => {
    it('pausa só em tags de decisão explícita', () => {
        expect(shouldPauseAI('HUMANO')).toBe(true);
        expect(shouldPauseAI('PEDIDO_FECHADO')).toBe(true);
        expect(shouldPauseAI('OPT_OUT')).toBe(true);
    });
    it('classificações automáticas não pausam', () => {
        for (const t of ['FECHADO', 'PERDIDO', 'COMPRADOR', 'QUENTE', null, undefined, '']) {
            expect(shouldPauseAI(t as any)).toBe(false);
        }
    });
});

describe('classificador', () => {
    it('saneia a saída', () => {
        expect(sanitizeClassifierTag(' quente. ')).toBe('QUENTE');
        expect(sanitizeClassifierTag('COMPRADOR\n')).toBe('COMPRADOR');
        expect(sanitizeClassifierTag('Acho que é QUENTE')).toBeNull();
        expect(sanitizeClassifierTag('')).toBeNull();
    });
    it('não sobrescreve tags protegidas', () => {
        expect(canClassifierOverwrite('HUMANO')).toBe(false);
        expect(canClassifierOverwrite('OPT_OUT')).toBe(false);
        expect(canClassifierOverwrite('MORNO')).toBe(true);
        expect(canClassifierOverwrite(null)).toBe(true);
    });
    it('reclassificar não desfaz decisões nem inventa etiqueta ou venda', () => {
        for (const tag of ['HUMANO', 'OPT_OUT', 'ATENCAO', 'PEDIDO_FECHADO', 'SEM_COBERTURA', 'COMPRADOR', 'FECHADO']) {
            expect(canReclassify(tag)).toBe(false);
            expect(reclassifiedTag(tag, 'INTERESSADO')).toBe(tag);
        }
        expect(reclassifiedTag('MORNO', 'interessado')).toBe('INTERESSADO');
        expect(reclassifiedTag('MORNO', 'TAG')).toBe('MORNO');
        expect(reclassifiedTag('MORNO', 'COMPRADOR')).toBe('MORNO');
        expect(reclassifiedTag('MORNO', 'FECHADO')).toBe('MORNO');
        expect(reclassifiedTag(null, undefined)).toBeNull();
    });
});

describe('opt-out e pedido de atendente (P0.7)', () => {
    it('detecta opt-out só como mensagem inteira', () => {
        expect(isOptOut('Parar')).toBe(true);
        expect(isOptOut('para de me mandar mensagem')).toBe(true);
        expect(isOptOut('não quero mais receber mensagens')).toBe(true);
        expect(isOptOut('me tira dessa lista')).toBe(true);
    });
    it('não confunde resposta a uma oferta com opt-out', () => {
        expect(isOptOut('não quero!')).toBe(false);
        expect(isOptOut('cancelar')).toBe(false);
        expect(isOptOut('não quero o kit de 3, só 1')).toBe(false);
        expect(isOptOut('para quando chega?')).toBe(false);
    });
    it('detecta pedido de humano', () => {
        expect(isHumanRequest('atendente')).toBe(true);
        expect(isHumanRequest('Quero falar com um atendente')).toBe(true);
        expect(isHumanRequest('posso falar com uma pessoa real?')).toBe(true);
        expect(isHumanRequest('me passa pro vendedor por favor')).toBe(true);
    });
    it('não confunde perguntas comuns', () => {
        expect(isHumanRequest('quanto custa?')).toBe(false);
        expect(isHumanRequest('a pessoa que recebe precisa pagar na hora?')).toBe(false);
        expect(isHumanRequest('')).toBe(false);
    });
});

describe('buildDateTimeContext (B8)', () => {
    it('lista os próximos 7 dias com data, ano e quantos dias faltam (27/12: errava "sábado")', () => {
        const ctx = buildDateTimeContext(new Date('2026-12-27T15:00:00Z'));
        expect(ctx).toContain('segunda-feira, 28/12/2026 (faltam 1 dia)');
        expect(ctx).toContain('sábado, 02/01/2027 (faltam 6 dias)');
    });
    it('usa o fuso de São Paulo', () => {
        // 21:00 UTC = 18:00 em São Paulo
        const ctx = buildDateTimeContext(new Date('2026-12-05T21:00:00Z'));
        expect(ctx).toContain('18:00');
        expect(ctx).toContain('05/12/2026');
    });
});

describe('extractAdContext', () => {
    it('lê externalAdReply da Evolution', () => {
        const body = { data: { message: { extendedTextMessage: { text: 'Oi', contextInfo: { externalAdReply: { title: 'Kit Massageador', sourceId: '123', sourceUrl: 'https://fb.me/x', ctwaClid: 'abc' } } } } } };
        const ad = extractAdContext(body)!;
        expect(ad.source).toBe('ctwa_evolution');
        expect(ad.sourceId).toBe('123');
        expect(ad.ctwaClid).toBe('abc');
        expect(formatOriginSource(ad)).toBe('anuncio "Kit Massageador" id:123');
    });
    it('lê referral da Meta', () => {
        const ad = extractAdContext({ data: { message: { conversation: 'Oi' }, referral: { source_id: '999', source_type: 'ad', ctwa_clid: 'zz', headline: 'Promo' } } })!;
        expect(ad.source).toBe('ctwa_meta');
        expect(ad.sourceId).toBe('999');
        expect(ad.title).toBe('Promo');
    });
    it('retorna null sem anúncio', () => {
        expect(extractAdContext({ data: { message: { conversation: 'Oi' } } })).toBeNull();
    });
});

describe('contato (B7)', () => {
    it('não sobrescreve nome editado no CRM', () => {
        expect(resolveContactName({ name: 'Maria Silva', push_name: 'Mari', phone: '5511' }, 'Mari 🌸', '5511')).toBe('Maria Silva');
    });
    it('atualiza nome automático', () => {
        expect(resolveContactName({ name: '5511', push_name: null, phone: '5511' }, 'Mari', '5511')).toBe('Mari');
        expect(resolveContactName({ name: 'Mari', push_name: 'Mari', phone: '5511' }, 'Mariana', '5511')).toBe('Mariana');
    });
    it('não rebaixa cliente', () => {
        expect(resolveContactStatus('customer')).toBe('customer');
        expect(resolveContactStatus('new')).toBe('active');
    });
});

describe('utilitários', () => {
    it('safeEqual', () => {
        expect(safeEqual('abc', 'abc')).toBe(true);
        expect(safeEqual('abc', 'abd')).toBe(false);
        expect(safeEqual('abc', '')).toBe(false);
        expect(safeEqual(null, 'abc')).toBe(false);
    });
    it('getRawText', () => {
        expect(getRawText({ data: { message: { conversation: 'a' } } })).toBe('a');
        expect(getRawText({ data: { message: { extendedTextMessage: { text: 'b' } } } })).toBe('b');
        expect(getRawText({})).toBe('');
    });
});

import { withWebhookToken, checkEvolutionWebhookToken } from './rules';

describe('segurança do webhook (P0.2)', () => {
    it('acrescenta o token à URL', () => {
        expect(withWebhookToken('https://codcontrolpro.bond/api/whatsapp/webhook', 's3cr3t')).toBe('https://codcontrolpro.bond/api/whatsapp/webhook?token=s3cr3t');
        expect(withWebhookToken('https://x.com/w', '')).toBe('https://x.com/w');
    });
    it('sem segredo configurado aceita como antes', () => {
        expect(checkEvolutionWebhookToken(null, undefined, true)).toEqual({ allowed: true, verified: false, reason: 'secret_not_configured' });
    });
    it('token correto é verificado', () => {
        expect(checkEvolutionWebhookToken('abc', 'abc', true).verified).toBe(true);
    });
    it('token errado: só avisa na transição, rejeita com enforce', () => {
        expect(checkEvolutionWebhookToken('x', 'abc', false).allowed).toBe(true);
        expect(checkEvolutionWebhookToken('x', 'abc', true).allowed).toBe(false);
        expect(checkEvolutionWebhookToken(null, 'abc', true).reason).toBe('missing_token');
    });
});

import { findRawAdPayload } from './rules';

describe('log bruto do anúncio (P1.1 prep)', () => {
    it('acha o externalAdReply e remove a miniatura', () => {
        const body = { data: { message: { extendedTextMessage: { text: 'Oi', contextInfo: { externalAdReply: { title: 'Kit', sourceId: '1', thumbnail: 'AAAA', jpegThumbnail: 'BBBB' } } } } } };
        const raw = findRawAdPayload(body)!;
        expect(raw.path).toBe('message.extendedTextMessage.contextInfo.externalAdReply');
        expect(raw.payload).toEqual({ title: 'Kit', sourceId: '1' });
    });
    it('acha o referral da Meta e ignora mensagem comum', () => {
        expect(findRawAdPayload({ data: { referral: { source_id: '9' } } })!.path).toBe('data.referral');
        expect(findRawAdPayload({ data: { message: { conversation: 'Oi' } } })).toBeNull();
    });
});

import { toWhatsAppJid, toEvolutionNumber } from './rules';

describe('número de alerta do dono', () => {
    it('acrescenta o 55 quando o número foi salvo sem DDI', () => {
        expect(toWhatsAppJid('98 99999-1234')).toBe('5598999991234@s.whatsapp.net');
        expect(toWhatsAppJid('(11) 3333-4444')).toBe('551133334444@s.whatsapp.net');
    });
    it('mantém número que já tem DDI ou já é JID', () => {
        expect(toWhatsAppJid('+55 98 99999-1234')).toBe('5598999991234@s.whatsapp.net');
        expect(toWhatsAppJid('559899991234@s.whatsapp.net')).toBe('559899991234@s.whatsapp.net');
    });
});

describe('número para enviar pela Evolution', () => {
    it('manda só os dígitos com 55, sem montar o endereço (a Evolution acha se usa o 9 ou não)', () => {
        expect(toEvolutionNumber('98 99999-1234')).toBe('5598999991234');
        expect(toEvolutionNumber('(11) 3333-4444')).toBe('551133334444');
        expect(toEvolutionNumber('+55 98 99999-1234')).toBe('5598999991234');
        expect(toEvolutionNumber('5598999991234')).toBe('5598999991234');
    });
    it('endereço que já veio do WhatsApp segue como está', () => {
        expect(toEvolutionNumber('559899991234@s.whatsapp.net')).toBe('559899991234@s.whatsapp.net');
        expect(toEvolutionNumber('189777000000000@lid')).toBe('189777000000000@lid');
    });
});

describe('formatação do WhatsApp', () => {
    it('troca **negrito** por *negrito* e limpa títulos e links', async () => {
        const { toWhatsAppFormat } = await import('./rules');
        expect(toWhatsAppFormat('- **Efeito modelador**: ótimo')).toBe('- *Efeito modelador*: ótimo');
        expect(toWhatsAppFormat('### Benefícios')).toBe('*Benefícios*');
        expect(toWhatsAppFormat('Veja [aqui](https://site.com/x)')).toBe('Veja aqui: https://site.com/x');
        expect(toWhatsAppFormat('📋 *Resumo do pedido*')).toBe('📋 *Resumo do pedido*');
    });
});

describe('áudio ou texto na resposta', () => {
    const base = { audioEnabled: true, customerSentAudio: true, isOrderSummary: false, orderJustRegistered: false };
    it('responde em áudio só quando a cliente mandou áudio agora', () => {
        expect(shouldReplyWithAudio(base)).toBe(true);
        expect(shouldReplyWithAudio({ ...base, customerSentAudio: false })).toBe(false);
        expect(shouldReplyWithAudio({ ...base, audioEnabled: false })).toBe(false);
    });
    it('resumo e confirmação do pedido sempre em texto (teste de 06/12 mandou o resumo em áudio)', () => {
        expect(shouldReplyWithAudio({ ...base, isOrderSummary: true })).toBe(false);
        expect(shouldReplyWithAudio({ ...base, orderJustRegistered: true })).toBe(false);
    });
});

describe('avisos e janela da Meta', () => {
    it('reconhece o mesmo celular com e sem o 9 da frente', () => {
        expect(phoneKey('5531988887777')).toBe(phoneKey('553188887777'));
        expect(phoneKey('(31) 98888-7777')).toBe('553188887777');
        expect(phoneKey('553188887777@s.whatsapp.net')).toBe('553188887777');
        expect(phoneKey('5531988887777')).not.toBe(phoneKey('5521988887777'));
        expect(phoneKey('123')).toBeNull();
    });
    it('janela de atendimento: até 23h30 depois da última mensagem da pessoa', () => {
        const now = new Date('2026-12-06T18:00:00Z');
        expect(isWithinServiceWindow('2026-12-06T10:00:00Z', now)).toBe(true);
        expect(isWithinServiceWindow('2026-12-05T18:10:00Z', now)).toBe(false);
        expect(isWithinServiceWindow(null, now)).toBe(false);
    });
    it('texto do modelo da Meta vai numa linha só', () => {
        const t = toTemplateParam('🎯 *NOVA VENDA*\n\n📦 Produto: Body\n\tValor:    R$ 89');
        expect(t).not.toMatch(/[\n\t]/);
        expect(t).not.toMatch(/\s{2,}/);
        expect(t).not.toContain('*');
        expect(toTemplateParam('x'.repeat(2000)).length).toBeLessThanOrEqual(900);
    });
});

/**
 * Áudio e links no atendimento. Funções puras (sem banco), para testar.
 *
 * - A cliente pode pedir áudio ("fala em áudio", "não sei ler") ou texto ("manda escrito").
 *   O CRM guarda essa preferência na cliente e responde sempre do jeito que ela pediu.
 * - A IA é avisada de como a resposta vai sair, para nunca dizer "não consigo mandar áudio".
 * - Link nunca vai só falado: vai escrito (e, para quem prefere áudio, também em áudio).
 * - Venda por link: a IA só pode mandar links cadastrados pelo dono.
 */

export type AudioPreference = 'audio' | 'texto';

const norm = (s: string) => s.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/\s+/g, ' ').trim();

const WANTS_AUDIO = [
    /\b(fala|fale|falar|responde|responda|responder|manda|mande|mandar|envia|envie|grava|grave|me responde|me manda)\b[^.?!]{0,25}\b(por|em|no|um|de|com)? ?(audio|audios|voz)\b/,
    /\b(audio|audios) (por favor|pfv|pf)\b/,
    /\bso (por|em|no) audio\b/,
    /\bprefiro (por )?audio\b/,
    /\bnao (sei|consigo|posso) (ler|escrever|digitar)\b/,
    /\bnao (sei|consigo) le\b/,
    /\bsou analfabet[ao]\b/,
    /\bnao (estou|to|tou) (conseguindo|entendendo) (ler|o que (ta|esta) escrito)\b/,
];

const WANTS_TEXT = [
    /\b(manda|mande|mandar|responde|responda|fala|fale|escreve|escreva|pode ser|prefiro)\b[^.?!]{0,20}\b(por escrito|escrito|em texto|por texto|mensagem escrita)\b/,
    /\bnao (posso|consigo|da pra|da para) (ouvir|escutar)\b/,
    /\bsem audio\b/,
    /\bnao (manda|mande|precisa mandar) (mais )?audio\b/,
];

/** O que a cliente pediu nesta mensagem: áudio, texto ou nada. */
export function audioPreferenceFrom(message: string | null | undefined): AudioPreference | null {
    const t = norm(message || '');
    if (!t) return null;
    if (WANTS_TEXT.some(r => r.test(t))) return 'texto';
    if (WANTS_AUDIO.some(r => r.test(t))) return 'audio';
    return null;
}

/** Vai responder em áudio? (decidido antes da IA escrever, para avisá-la.) */
export function willReplyWithAudio(o: {
    audioEnabled: boolean | null | undefined;
    customerSentAudio: boolean;
    preference: AudioPreference | null | undefined;
}): boolean {
    if (!o.audioEnabled || o.preference === 'texto') return false;
    return o.customerSentAudio || o.preference === 'audio';
}

export type ReplyMode = 'texto' | 'audio' | 'texto_e_audio';

/**
 * Como a resposta sai.
 * - Resumo do pedido, pedido confirmado e links vão por escrito (ela precisa conferir/tocar);
 *   para quem está falando por áudio, vão também em áudio.
 * - O resto vai em áudio para quem está falando por áudio.
 */
export function replyMode(o: {
    audioEnabled: boolean | null | undefined;
    customerSentAudio: boolean;
    preference: AudioPreference | null | undefined;
    isOrderSummary: boolean;
    orderJustRegistered: boolean;
    hasLink: boolean;
}): ReplyMode {
    if (!willReplyWithAudio(o)) return 'texto';
    if (o.isOrderSummary || o.orderJustRegistered || o.hasLink) return 'texto_e_audio';
    return 'audio';
}

/** Aviso para a IA sobre como a resposta vai sair. Vazio quando não há nada a dizer. */
export function audioContext(o: {
    audioEnabled: boolean | null | undefined;
    willBeAudio: boolean;
    preference: AudioPreference | null | undefined;
    askedNow: AudioPreference | null;
}): string {
    if (o.willBeAudio) {
        return [
            '[SUA RESPOSTA VAI EM ÁUDIO] Esta resposta vai ser enviada como áudio, com a sua voz. Você CONSEGUE mandar áudio: nunca diga que não consegue mandar áudio.',
            'Fale como numa conversa, com frases curtas e simples. Não precisa avisar que está mandando áudio: responda direto o que ela perguntou.',
            'Se a cliente disse que não sabe ler ou escrever, nunca peça para ela escrever ou ler algo: peça para ela FALAR por áudio (por exemplo, falar o endereço ou os números do CEP).',
            'O resumo do pedido e os links vão também por escrito, automaticamente.',
        ].join(' ');
    }
    if (!o.audioEnabled && (o.preference === 'audio' || o.askedNow === 'audio')) {
        return '[ÁUDIO DESLIGADO] Nesta conta as respostas são escritas. Se a cliente pedir áudio ou disser que não sabe ler, explique com carinho que por aqui você responde escrito, use frases bem curtas e simples e ofereça chamar uma pessoa da equipe.';
    }
    if (o.askedNow === 'texto') {
        return '[RESPOSTA ESCRITA] A cliente pediu para conversar por escrito: responda em texto normalmente.';
    }
    return '';
}

/* ─── Links ─────────────────────────────────────────────────────────────── */

const URL_RE = /\bhttps?:\/\/[^\s<>"'()]+|\bwww\.[^\s<>"'()]+/gi;

const cleanUrl = (u: string) => u.replace(/[.,;:!?)\]}*_~]+$/, '');
const urlKey = (u: string) => cleanUrl(u).toLowerCase().replace(/^https?:\/\//, '').replace(/^www\./, '').replace(/\/+$/, '');

/** Links que aparecem no texto (sem pontuação colada no fim). */
export function extractLinks(text: string | null | undefined): string[] {
    return [...new Set((text || '').match(URL_RE)?.map(cleanUrl) || [])];
}

export function hasLink(text: string | null | undefined): boolean {
    return extractLinks(text).length > 0;
}

/** Links da resposta que o dono não cadastrou (ficha, manual, conhecimento). */
export function unknownLinks(reply: string, allowedSources: (string | null | undefined)[]): string[] {
    const allowed = new Set(allowedSources.flatMap(s => extractLinks(s)).map(urlKey));
    return extractLinks(reply).filter(u => !allowed.has(urlKey(u)));
}

/** Tira da resposta os links não cadastrados (último recurso, se a IA insistir). */
export function stripLinks(reply: string, links: string[]): string {
    let out = reply;
    for (const l of links) out = out.split(l).join('');
    return out.replace(/[ \t]{2,}/g, ' ').replace(/\n{3,}/g, '\n\n').replace(/[:\-–]\s*$/gm, '').trim();
}

/** A resposta mandou algum dos links de pagamento cadastrados? */
export function sentCheckoutLink(reply: string, checkoutLinks: (string | null | undefined)[]): boolean {
    const keys = new Set(checkoutLinks.filter(Boolean).flatMap(l => extractLinks(l)).map(urlKey));
    return extractLinks(reply).some(u => keys.has(urlKey(u)));
}

export const UNKNOWN_LINK_INSTRUCTION =
    '[LINK NÃO CADASTRADO] Sua resposta tinha um link que não está na ficha. Refaça a resposta usando SÓ os links de pagamento da ficha, exatamente como estão escritos. Se não houver link para o que ela quer, diga que vai chamar uma pessoa da equipe.';

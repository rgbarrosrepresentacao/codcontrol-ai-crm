/**
 * Cliente escreveu no meio do funil: decide se o funil segue, se a IA responde a dúvida
 * antes, ou se ela já quer comprar. E os avisos para a IA nesses casos.
 */
import { chatCompletion } from '@/lib/openai-chat';
import { quickReplyKind, type ReplyKind } from './funnel-flow';

export async function classifyFunnelReply(lastSent: string, reply: string, key: string | null | undefined): Promise<ReplyKind> {
    const quick = quickReplyKind(reply);
    if (quick) return quick;
    if (!key) return 'seguir'; // sem IA ninguém responde a dúvida: o funil segue como antes
    const fallback: ReplyKind = reply.includes('?') ? 'duvida' : 'seguir';
    try {
        const response = await chatCompletion(key, {
            messages: [
                {
                    role: 'system',
                    content: `Você analisa a resposta de uma cliente no WhatsApp no meio de uma sequência automática de vendas.
Classifique:
- "seguir": respondeu, concordou, cumprimentou ou disse algo que não precisa de resposta antes de continuar.
- "duvida": fez uma pergunta, pediu uma informação ou colocou uma objeção que precisa ser respondida.
- "comprar": quer fazer o pedido agora (diz que quer comprar ou levar, pergunta como pedir, manda endereço, CEP ou nome para o pedido).
Responda em JSON: {"tipo":"seguir"|"duvida"|"comprar"}`,
                },
                { role: 'user', content: `Última mensagem da sequência: "${lastSent.slice(0, 500)}"\nResposta da cliente: "${reply.slice(0, 500)}"` },
            ],
            temperature: 0,
            json: true,
        }, 8000);
        if (!response.ok) return fallback;
        const data = await response.json();
        const kind = JSON.parse(data.choices?.[0]?.message?.content || '{}').tipo;
        return kind === 'seguir' || kind === 'duvida' || kind === 'comprar' ? kind : fallback;
    } catch (err) {
        console.warn('[FUNNEL] Não consegui classificar a resposta:', err instanceof Error ? err.message : err);
        return fallback;
    }
}

export const FUNNEL_NOTES = {
    question: '[FUNIL AUTOMÁTICO] A cliente fez uma pergunta no meio da sequência de mensagens da loja. Responda só a dúvida dela, curto (1 a 3 frases), sem se apresentar de novo, sem repetir o que a sequência já mandou, sem pedir CEP, endereço ou dados e sem terminar com pergunta: a sequência continua sozinha logo depois da sua resposta.',
    waiting: '[FUNIL AUTOMÁTICO] Uma sequência automática da loja ainda vai mandar mais mensagens para esta cliente. Responda só o que ela perguntou, curto, sem repetir o que já foi enviado.',
    condition: (label: string) => `[FUNIL AUTOMÁTICO] A sequência da loja está esperando a cliente decidir: "${label}". Responda a dúvida dela e, no fim, volte a essa pergunta com naturalidade.`,
};

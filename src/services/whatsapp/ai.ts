import { LANGUAGE_GUARD, closingGuardFor, conductGuardFor, humanSalesGuardFor } from '@/lib/constants';
import type { SaleMode } from '@/services/whatsapp/product-sheet';
import { sanitizeClassifierTag } from '@/services/whatsapp/rules';
import { chatCompletion } from '@/lib/openai-chat';

export type AiTag = 'NOVO_LEAD' | 'EM_ATENDIMENTO' | 'QUALIFICADO' | 'INTERESSADO' | 'PROPOSTA_ENVIADA' | 'AGUARDANDO_RESPOSTA' | 'FECHADO' | 'PERDIDO' | 'FRIO' | 'MORNO' | 'QUENTE' | 'COMPRADOR' | 'LEAD_QUALIFICADO';

export class AIService {
    /**
     * Auxiliar para tratar erros específicos de status da OpenAI
     */
    static async handleResponseStatus(response: any) {
        if (!response.ok) {
            const errText = await response.text();
            if (response.status === 429) {
                console.error(`[AIService] OpenAI Quota Exceeded (429): ${errText}`);
                throw new Error('OPENAI_QUOTA_EXCEEDED');
            }
            if (response.status === 401) {
                console.error(`[AIService] OpenAI Invalid Key (401): ${errText}`);
                throw new Error('OPENAI_INVALID_KEY');
            }
            console.error(`[AIService] OpenAI API error (${response.status}): ${errText}`);
            throw new Error(`OpenAI API error: ${response.status} - ${errText}`);
        }
    }

    /**
     * Extrai dados de pedido da conversa
     */
    static async extractOrderData(messages: any[], openaiKey: string, options: { ownWay?: boolean; needPhone?: boolean } = {}): Promise<any> {
        try {
            const conversationText = messages.map(m => `${m.role === 'assistant' ? 'IA' : 'Cliente'}: ${m.content}`).join('\n');
            const response = await chatCompletion(openaiKey, {
                messages: [
                        {
                            role: 'system',
                            content: `Você é um extrator de dados de pedidos (${options.ownWay ? 'venda do jeito do dono da loja' : 'venda com pagamento na entrega'}). Leia a conversa e preencha o formulário.
                            Retorne APENAS um JSON com estas chaves (use null quando o dado não aparecer; nunca invente):
                            nome, cpf, cep, rua, numero, complemento, bairro, cidade, estado, ponto_referencia,
                            produto, variacao (tamanho e/ou cor escolhidos, ex: "M, Preto"), quantidade (número inteiro, padrão 1),
                            valor_total (número em reais, o valor FINAL combinado na conversa para o pedido inteiro),
                            usou_promocao (true se o valor final foi um preço promocional/condição especial liberada),
                            preferencia_entrega (dia/horário que o cliente pediu, se pediu), observacoes,${options.needPhone ? `
                            telefone (número de WhatsApp com DDD que o cliente informou; null se não informou),` : ''}
                            cliente_confirmou (true SOMENTE se a IA enviou uma mensagem com "Resumo do pedido" e, DEPOIS dela, o cliente concordou — "sim", "pode", "isso", "confirmo", "tá certo" — sem pedir correção. Caso contrário, false).
                            REGRAS:
                            - Os dados do último "Resumo do pedido" que o cliente confirmou são os definitivos. O que faltar nele, pegue da conversa.
                            - Se o cliente corrigiu algum dado, use o valor corrigido mais recente (ex: se mandou vários CEPs, vale o último que a IA aceitou).
                            - Deduza o estado (ex: SP) pela cidade se necessário.${options.ownWay ? '\n                            - Em observacoes, anote os outros dados do resumo confirmado que não têm campo próprio (ex: "Nome no bordado: Ana"). Não repita ali pagamento, endereço, produto nem valor.' : ''}`
                        },
                        { role: 'user', content: `Extraia os dados desta conversa:\n\n${conversationText}` }
                    ],
                temperature: 0, json: true,
            }, 15000); // 15s timeout
            await AIService.handleResponseStatus(response);
            const data = await response.json();
            const content = data.choices?.[0]?.message?.content;
            if (!content) return null;
            const cleanContent = content.replace(/```json/g, '').replace(/```/g, '').trim();
            return JSON.parse(cleanContent);
        } catch (err: any) {
            if (err?.message === 'OPENAI_QUOTA_EXCEEDED' || err?.message === 'OPENAI_INVALID_KEY' || err?.message === 'OPENAI_TIMEOUT') {
                throw err;
            }
            console.error('[AIService] Extraction error:', err);
            return null;
        }
    }

    /**
     * CEP pelo endereço falado: separa cidade, estado, bairro, rua e número do que a
     * cliente disse (ela não sabe o CEP). Só as últimas mensagens; nunca inventa.
     */
    static async extractSpokenAddress(messages: { role: string; content: string }[], openaiKey: string): Promise<{ rua: string | null; numero: string | null; bairro: string | null; cidade: string | null; uf: string | null } | null> {
        try {
            const conversationText = messages.slice(-8).map(m => `${m.role === 'assistant' ? 'Atendente' : 'Cliente'}: ${String(m.content || '').slice(0, 600)}`).join('\n');
            const response = await chatCompletion(openaiKey, {
                messages: [
                    {
                        role: 'system',
                        content: `Você lê o endereço de ENTREGA que a cliente falou (às vezes é transcrição de áudio, com erros de fala).
Retorne APENAS um JSON com: rua, numero, bairro, cidade, uf.
- Use null quando o dado não aparecer. NUNCA invente rua, bairro ou cidade.
- rua: o nome da rua como ela disse, com o tipo (ex.: "Rua 20", "Avenida São João", "Travessa Vinte").
- uf: sigla do estado (ex.: "MA"). Deduza pela cidade só se tiver certeza; senão null.
- Se ela disse que o endereço é de outra pessoa (mãe, trabalho), use esse endereço.
- Se ela corrigiu o endereço, use o mais recente.`,
                    },
                    { role: 'user', content: conversationText },
                ],
                temperature: 0, json: true,
            }, 10000);
            await AIService.handleResponseStatus(response);
            const data = await response.json();
            const content = data.choices?.[0]?.message?.content;
            if (!content) return null;
            const parsed = JSON.parse(String(content).replace(/```json/g, '').replace(/```/g, '').trim());
            const s = (v: unknown) => (typeof v === 'string' || typeof v === 'number') && String(v).trim() && String(v).trim().toLowerCase() !== 'null' ? String(v).trim() : null;
            return { rua: s(parsed.rua), numero: s(parsed.numero), bairro: s(parsed.bairro), cidade: s(parsed.cidade), uf: s(parsed.uf)?.toUpperCase() || null };
        } catch (err: unknown) {
            const msg = err instanceof Error ? err.message : String(err);
            if (msg === 'OPENAI_QUOTA_EXCEEDED' || msg === 'OPENAI_INVALID_KEY') throw err;
            console.warn('[AIService] Leitura do endereço falado falhou:', msg);
            return null;
        }
    }

    /**
     * Classifica o contato baseado nas últimas mensagens
     */
    static async classifyContact(messages: any[], openaiKey: string): Promise<AiTag | null> {
        try {
            const conversationText = messages.slice(-20).map(m => `${m.role === 'user' ? 'Cliente' : 'IA'}: ${m.content}`).join('\n');
            const response = await chatCompletion(openaiKey, {
                messages: [
                        {
                            role: 'system',
                            content: `Você é um classificador de leads estratégico. Responda APENAS com uma dessas palavras: FRIO, MORNO, QUENTE, COMPRADOR, LEAD_QUALIFICADO, NOVO_LEAD, EM_ATENDIMENTO, QUALIFICADO, INTERESSADO, PROPOSTA_ENVIADA, AGUARDANDO_RESPOSTA, FECHADO, PERDIDO.`
                        },
                        { role: 'user', content: `Classifique esta conversa:\n\n${conversationText}` }
                    ],
                temperature: 0.1, maxTokens: 20,
            }, 15000); // 15s timeout
            await AIService.handleResponseStatus(response);
            const data = await response.json();
            // Saída validada: respostas fora da lista (frases, pontuação) são descartadas.
            const tag = sanitizeClassifierTag(data.choices?.[0]?.message?.content) as AiTag | null;
            return tag;
        } catch (err: any) {
            if (err?.message === 'OPENAI_QUOTA_EXCEEDED' || err?.message === 'OPENAI_INVALID_KEY' || err?.message === 'OPENAI_TIMEOUT') {
                throw err;
            }
            return null;
        }
    }

    /**
     * Gera mensagem de encerramento ao fechar venda
     */
    static async generateClosingMessage(messages: any[], aiConfig: any, openaiKey: string): Promise<string> {
        try {
            console.log('[LANGUAGE_GUARD] Idioma aplicado: pt-BR | Prompt: generateClosingMessage');
            const response = await chatCompletion(openaiKey, {
                messages: [
                        {
                            role: 'system',
                            content: `Você é ${aiConfig.bot_name}. ${aiConfig.system_prompt}. TAREFA: O cliente fechou o pedido. Escreva uma mensagem FINAL calorosa (2-4 linhas).\n${LANGUAGE_GUARD}`
                        },
                        ...messages.slice(-10)
                    ],
                temperature: 0.7, maxTokens: 200,
            }, 15000); // 15s timeout
            await AIService.handleResponseStatus(response);
            const data = await response.json();
            return data.choices[0].message.content;
        } catch (err: any) {
            if (err?.message === 'OPENAI_QUOTA_EXCEEDED' || err?.message === 'OPENAI_INVALID_KEY' || err?.message === 'OPENAI_TIMEOUT') {
                throw err;
            }
            return 'Obrigada pelo seu pedido! 🎉 Em breve nossa equipe entrará em contato.';
        }
    }

    /**
     * Gera a resposta principal da IA
     */
    static async generateResponse(
        messages: any[],
        aiConfig: any,
        openaiKey: string,
        knowledgeContext: string = '',
        leadContext: string = '',
        campaignPrompt: string = '',
        funnelContext: string = '',
        catalogueContext: string = '',
        leadIntelligence: any = null,
        options: { saleMode?: SaleMode } = {}
    ): Promise<string | null> {
        try {
            // Prepara o contexto do funil se existir
            const funnelInfo = funnelContext
                ? `\nCONTEXTO DO FUNIL DE VENDAS (HISTÓRICO RECENTE):\n${funnelContext}\nInstrução: O cliente acabou de passar por este fluxo automatizado. Use essas informações para continuar o atendimento sem repetir o que já foi dito.`
                : '';

            // Prepara a Memória Estratégica se existir
            const memoryInfo = leadIntelligence && Object.keys(leadIntelligence).length > 0
                ? `\n[MEMÓRIA ESTRATÉGICA DO LEAD]\n` +
                `- Interesse: ${leadIntelligence.main_interest || 'A descobrir'}\n` +
                `- Dor: ${leadIntelligence.main_pain || 'A descobrir'}\n` +
                `- Objeção: ${leadIntelligence.main_objection || 'Nenhuma detectada'}\n` +
                `- Estágio: ${leadIntelligence.buying_stage || 'frio'}\n` +
                `- Próxima melhor ação: ${leadIntelligence.next_best_action || 'Qualificar'}\n` +
                `- Última oferta: ${leadIntelligence.last_offer || 'Nenhuma'}\n`
                : '';

            // ── MONTAGEM DA HIERARQUIA DO PROMPT (MODO ELITE MULTI-PRODUTO) ──
            console.log('[LANGUAGE_GUARD] Idioma aplicado: pt-BR | Prompt: generateResponse');
            // Identidade isolada por produto: com manual de campanha ativo, nome da
            // atendente e da loja vêm SÓ do manual/ficha (nunca de outro negócio).
            // "Do meu jeito": o que o dono escreveu nas instruções é o roteiro da venda.
            const ownWay = options.saleMode === 'livre';
            const identity = campaignPrompt
                ? `Você é a atendente virtual desta loja no WhatsApp.
IDENTIDADE: use o nome da atendente, o nome da loja e o produto definidos no MANUAL DA CAMPANHA e na FICHA abaixo. Se o manual não der um nome para você, apresente-se apenas como "assistente virtual da loja". Nunca cite nome de atendente, empresa ou produto que não esteja no manual ou na ficha.`
                : ownWay
                    ? `Você é a atendente virtual desta loja no WhatsApp. Se as INSTRUÇÕES DO DONO derem um nome para você, use esse nome; se não derem, o seu nome é ${aiConfig.bot_name}.`
                    : `Você é ${aiConfig.bot_name}.`;
            const rulesTitle = ownWay
                ? `INSTRUÇÕES DO DONO (é o seu roteiro de venda: siga à risca${campaignPrompt ? '; se o manual ou a ficha deste produto disserem diferente, vale o deste produto, e os nomes de atendente/loja daqui NÃO valem' : ''})`
                : `REGRAS GERAIS E CONDUTA${campaignPrompt ? ' (valem só no que não contradizer o manual da campanha e a ficha; nomes de atendente/loja daqui NÃO valem)' : ''}`;
            const systemContent = `
${identity}

${LANGUAGE_GUARD}

${conductGuardFor(options.saleMode)}

${humanSalesGuardFor(options.saleMode)}

${closingGuardFor(options.saleMode)}

- Mantenha o tom de voz e a personalidade definidos abaixo.

${catalogueContext ? `PRODUTOS QUE VOCÊ REPRESENTA (CATÁLOGO):\n${catalogueContext}\n` : ''}

${rulesTitle}:
${aiConfig.system_prompt || ''}

FORMATAÇÃO DO WHATSAPP: negrito é com UM asterisco (*assim*), nunca **assim**. Não use títulos com #, nem tabelas, nem links em formato [texto](link).

${funnelInfo}

${memoryInfo}

CONHECIMENTO E MÍDIAS DISPONÍVEIS:
${knowledgeContext}

${knowledgeContext ? `
━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
⚠️ REGRA OBRIGATÓRIA DE ENVIO DE MÍDIA ⚠️
━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
Você TEM ACESSO a arquivos reais (imagens e vídeos) listados acima.
QUANDO o cliente pedir para VER uma imagem, foto, vídeo ou resultado, você DEVE:
1. Escrever sua resposta normalmente.
2. Ao FINAL da mensagem, adicionar EXATAMENTE o comando: [SEND_MEDIA:ID_DO_ARQUIVO]
   Exemplo: "Claro! Veja aqui o resultado incrível 🤩 [SEND_MEDIA:abc-123]"
3. Substituir ID_DO_ARQUIVO pelo ID correto da mídia listada acima.
4. Esta regra se aplica a TODOS os tipos: imagem, vídeo, documento.
5. NUNCA diga "não tenho vídeo" ou "não posso enviar" se houver um vídeo na lista acima.
━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
` : ''}

CONTEXTO DA CAMPANHA E PRODUTO (MANUAL DE VENDAS ATIVO):
${campaignPrompt || (ownWay ? 'Nenhuma campanha específica ativa no momento. Siga as INSTRUÇÕES DO DONO.' : 'Nenhuma campanha específica ativa no momento. Siga as regras gerais de atendimento.')}

INSTRUÇÃO DE VENDA DO PRODUTO ATUAL (PRIORIDADE MÁXIMA):
${leadContext}
- Responda de forma natural, humana e empática.
- Use emojis de forma moderada e estratégica.
- ANTI-ALUCINAÇÃO: Se o cliente perguntar algo sobre preço ou características que não estejam ${ownWay ? 'nas instruções do dono, ' : ''}na ficha ou nos manuais acima, diga com sinceridade que essa informação você não tem aqui agora (nunca diga que vai verificar e voltar depois). NUNCA invente informações.
- RIGIDEZ DE IDIOMA: Não mude de idioma em hipótese alguma.
- FOCO EM CONVERSÃO: Use os dados do manual ativo para direcionar o cliente ao fechamento da venda.
`.trim();

            const response = await chatCompletion(openaiKey, {
                messages: [
                        { role: 'system', content: systemContent },
                        ...messages
                    ],
                // Pensa um pouco antes de responder: sem isso o gpt-6-luna erra conta de data e prazo.
                // O limite cobre o raciocínio e a resposta.
                temperature: 0.6, maxTokens: 2000, effort: 'low',
            }, 30000); // 30s timeout

            await AIService.handleResponseStatus(response);
            const data = await response.json();
            return data.choices?.[0]?.message?.content || null;
        } catch (err: any) {
            console.error('[AIService] Error generating response:', err);
            throw err; // Throw all errors to trigger worker retry
        }
    }

    /**
     * Analisa a conversa para atualizar a inteligência estratégica do lead
     */
    static async analyzeIntelligence(messages: any[], openaiKey: string, currentIntelligence: any = {}): Promise<any> {
        try {
            const conversationText = messages.slice(-10).map(m => `${m.role === 'assistant' ? 'IA' : 'Cliente'}: ${m.content}`).join('\n');

            const response = await chatCompletion(openaiKey, {
                messages: [
                        {
                            role: 'system',
                            content: `Você é um analista estratégico de vendas. Sua tarefa é extrair a "alma" da conversa para ajudar a IA a vender melhor.
                            
                            DADOS ATUAIS:
                            ${JSON.stringify(currentIntelligence)}
 
                            REGRAS DE EXTRAÇÃO (JSON):
                            - lead_summary: Um resumo curto do momento do lead.
                            - main_interest: O que ele realmente quer?
                            - main_pain: Qual o problema que ele quer resolver?
                            - main_objection: O que está impedindo a compra?
                            - buying_stage: OBRIGATORIAMENTE um destes: [frio, morno, quente, comprador, perdido, precisa_humano]. NUNCA use outros termos.
                            - next_best_action: O que a IA deve fazer agora?
                            - last_offer: Último preço ou condição oferecida.
                            
                            Retorne APENAS o JSON puro.`
                        },
                        { role: 'user', content: `Analise as últimas interações e atualize a inteligência estratégica:\n\n${conversationText}` }
                    ],
                temperature: 0, json: true,
            }, 15000); // 15s timeout

            await AIService.handleResponseStatus(response);
            const data = await response.json();
            const content = data.choices?.[0]?.message?.content;
            if (!content) return currentIntelligence;

            const intelligence = JSON.parse(content);

            // Validação e Normalização Rígida de Estágio (Ponto 1)
            const validStages = ['frio', 'morno', 'quente', 'comprador', 'perdido', 'precisa_humano'];
            if (!validStages.includes(intelligence.buying_stage)) {
                console.log(`[AI] Normalizando estágio inválido: ${intelligence.buying_stage}`);
                // Mapeamento simples para casos comuns ou fallback para 'morno'
                if (intelligence.buying_stage?.toLowerCase().includes('consider')) intelligence.buying_stage = 'morno';
                else if (intelligence.buying_stage?.toLowerCase().includes('interessado')) intelligence.buying_stage = 'quente';
                else intelligence.buying_stage = intelligence.buying_stage ? 'morno' : (currentIntelligence.buying_stage || 'frio');
            }

            return intelligence;
        } catch (err: any) {
            if (err?.message === 'OPENAI_QUOTA_EXCEEDED' || err?.message === 'OPENAI_INVALID_KEY' || err?.message === 'OPENAI_TIMEOUT') {
                throw err;
            }
            console.error('[AIService] Intelligence analysis error:', err);
            return currentIntelligence;
        }
    }

    /**
     * Avalia uma condição de funil baseado na resposta do cliente
     */
    static async evaluateCondition(
        messages: any[],
        conditionLabel: string,
        openaiKey: string
    ): Promise<{ decision: 'yes' | 'no' | 'unclear' | 'human'; confidence: number; reason: string }> {
        try {
            const conversationText = messages.slice(-10).map(m => `${m.role === 'user' ? 'Cliente' : 'IA'}: ${m.content}`).join('\n');
            const response = await chatCompletion(openaiKey, {
                messages: [
                        {
                            role: 'system',
                            content: `Você é um avaliador de condições lógicas de vendas.
                            OBJETIVO: Avaliar se a última resposta do cliente atende à condição: "${conditionLabel}".
                            
                            REGRAS:
                            - "yes": Cliente confirmou, disse "sim", "quero", "tenho interesse", mandou emoji de joinha, ou demonstrou qualquer aceitação.
                            - "no": Cliente recusou explicitamente, disse que não quer agora ou demonstrou desinteresse total.
                            - "human": Cliente pediu para falar com um humano, suporte, atendente ou pessoa real.
                            - "unclear": A resposta foi apenas um "olá", uma dúvida técnica não relacionada à decisão, ou algo totalmente vago que exige resposta da IA antes de decidir.
                            
                            IMPORTANTE: Se o cliente disser apenas "Sim", "Quero" ou algo positivo curto, a decisão DEVE ser "yes".
                            
                            Responda estritamente em formato JSON.
                            {
                                "decision": "yes" | "no" | "unclear" | "human",
                                "confidence": 0-100,
                                "reason": "explicação corta"
                            }`
                        },
                        { role: 'user', content: `Avalie esta conversa:\n\n${conversationText}` }
                    ],
                temperature: 0, json: true,
            }, 15000); // 15s timeout

            await AIService.handleResponseStatus(response);
            const data = await response.json();
            const content = data.choices?.[0]?.message?.content;
            if (!content) throw new Error('Empty response from OpenAI');

            return JSON.parse(content);
        } catch (err: any) {
            if (err?.message === 'OPENAI_QUOTA_EXCEEDED' || err?.message === 'OPENAI_INVALID_KEY' || err?.message === 'OPENAI_TIMEOUT') {
                throw err;
            }
            console.error('[AIService] Condition evaluation error:', err.message);

            // FALLBACK MANUAL: Se a IA falhar, fazemos um match simples de palavras-chave
            // Isso evita que o funil trave por erro de API
            const lastUserMsg = messages[messages.length - 1]?.content?.toLowerCase().trim() || '';

            // Regex mais abrangente para respostas positivas curtas
            if (lastUserMsg.match(/^(sim|s|ss|si|simm|quero|queremos|vontade|interesse|pode|com certeza|claro|ok|agora|manda|bora|vqv|👍|✅)$/i) ||
                lastUserMsg.match(/\b(sim|quero|tenho interesse|pode mandar|com certeza)\b/i)) {
                return { decision: 'yes', confidence: 100, reason: 'Fallback manual: Palavra-chave positiva detectada' };
            }

            if (lastUserMsg.match(/^(não|nao|n|nn|no|nem|parar|cancelar|sair|👎|❌)$/i) ||
                lastUserMsg.match(/\b(não quero|nao tenho interesse|agora não)\b/i)) {
                return { decision: 'no', confidence: 100, reason: 'Fallback manual: Palavra-chave negativa detectada' };
            }

            if (lastUserMsg.match(/\b(atendente|humano|pessoa|suporte|falar com alguém)\b/i)) {
                return { decision: 'human', confidence: 100, reason: 'Fallback manual: Pedido de humano detectado' };
            }
            return { decision: 'unclear', confidence: 0, reason: 'Erro na avaliação e sem palavras-chave claras' };
        }
    }

    static async fetchWithTimeout(url: string, options: any, timeoutMs: number): Promise<Response> {
        const controller = new AbortController();
        const timeoutId = setTimeout(() => controller.abort(), timeoutMs);
        try {
            const response = await fetch(url, {
                ...options,
                signal: controller.signal
            });
            return response;
        } catch (error: any) {
            if (error.name === 'AbortError') {
                console.error(`[OPENAI_TIMEOUT] Request to ${url} timed out after ${timeoutMs}ms`);
                throw new Error('OPENAI_TIMEOUT');
            }
            throw error;
        } finally {
            clearTimeout(timeoutId);
        }
    }
}

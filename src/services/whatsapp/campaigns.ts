import { getSupabaseAdmin } from '@/lib/supabase-admin';
import { chatCompletion } from '@/lib/openai-chat';


export class CampaignService {
    /** `exclude`: campanhas que não valem nesta conversa (produtos desmarcados no Direct). */
    static async getCatalogueSummary(userId: string, instanceId: string, exclude: string[] = []): Promise<string> {
        const supabase = getSupabaseAdmin();
        const { data } = await supabase
            .from('campaigns')
            .select('id, name, trigger_phrase')
            .eq('user_id', userId)
            .eq('instance_id', instanceId)
            .eq('is_active', true);

        const campaigns = (data || []).filter(c => !exclude.includes(c.id));
        if (campaigns.length === 0) return '';

        return campaigns.map(c => `- ${c.name}: Gatilho: ${c.trigger_phrase}`).join('\n');
    }

    /** Loja com um produto só: devolve o id da única campanha ativa da instância (senão null). */
    static async getSingleActiveCampaignId(userId: string, instanceId: string, exclude: string[] = []): Promise<string | null> {
        const supabase = getSupabaseAdmin();
        const { data } = await supabase
            .from('campaigns')
            .select('id')
            .eq('user_id', userId)
            .eq('instance_id', instanceId)
            .eq('is_active', true)
            .limit(2 + exclude.length);
        const campaigns = (data || []).filter(c => !exclude.includes(c.id));
        return campaigns.length === 1 ? campaigns[0].id : null;
    }

    static async detect(userId: string, instanceId: string, textMessage: string, exclude: string[] = []): Promise<string | null> {
        const supabase = getSupabaseAdmin();
        const { data } = await supabase
            .from('campaigns')
            .select('*')
            .eq('user_id', userId)
            .eq('instance_id', instanceId)
            .eq('is_active', true);

        const campaigns = (data || []).filter(c => !exclude.includes(c.id));
        if (campaigns.length === 0) return null;

        const normalize = (txt: string) => txt?.toLowerCase()?.normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/[.,\/#!$%\^&\*;:{}=\-_`~()!]/g,"")?.replace(/\s{2,}/g," ")?.trim() || "";
        const normalizedMessage = normalize(textMessage);

        const scoredCampaigns = campaigns.map(c => {
            const normalizedTrigger = normalize(c.trigger_phrase);
            const normalizedName = normalize(c.name);
            let score = 0;

            if (normalizedMessage === normalizedTrigger) score += 1000;
            if (normalizedName.length > 3 && normalizedMessage.includes(normalizedName)) score += (normalizedName.length * 10);
            if (normalizedTrigger.length > 3 && normalizedMessage.includes(normalizedTrigger)) score += normalizedTrigger.length;

            return { ...c, score };
        });

        const matchedCampaign = scoredCampaigns
            .filter(c => c.score > 0)
            .sort((a, b) => b.score - a.score)[0];

        return matchedCampaign?.id || null;
    }

    /**
     * Usa IA para detectar intenção de produto com Score de Confiança (Engine V2)
     */
    static async detectWithAI(userId: string, instanceId: string, textMessage: string, openaiKey: string, origin: string = '', exclude: string[] = []): Promise<{ 
        campaign_id: string | null, 
        campaign_name: string | null,
        confidence_score: number, 
        reason: string 
    }> {
        const supabase = getSupabaseAdmin();
        // 1. Tenta a detecção rápida por texto (Score 100 se bater exato)
        const fastId = await this.detect(userId, instanceId, textMessage, exclude);
        if (fastId) {
            const { data: camp } = await supabase.from('campaigns').select('name').eq('id', fastId).single();
            return {
                campaign_id: fastId,
                campaign_name: camp?.name || null,
                confidence_score: 100,
                reason: "Mensagem corresponde exatamente ao gatilho ou nome do produto."
            };
        }

        // 2. Busca campanhas disponíveis para esta instância
        const { data: active } = await supabase
            .from('campaigns')
            .select('id, name, trigger_phrase')
            .eq('user_id', userId)
            .eq('instance_id', instanceId)
            .eq('is_active', true);

        const campaigns = (active || []).filter(c => !exclude.includes(c.id));
        if (campaigns.length === 0) {
            return { campaign_id: null, campaign_name: null, confidence_score: 0, reason: "Nenhuma campanha ativa encontrada." };
        }

        try {
            const response = await chatCompletion(openaiKey, {
                    messages: [
                        {
                            role: 'system',
                            content: `Você é o Motor de Intenção de Produto (Engine V2). Sua tarefa é analisar a mensagem do cliente e identificar o interesse em um dos produtos.
                            
                            ORIGEM DO LEAD: ${origin || 'Desconhecida'}
                            (Dê mais peso a produtos relacionados à origem se a mensagem for ambígua)

                            PRODUTOS DISPONÍVEIS:
                            ${campaigns.map(c => `- ID: ${c.id} | Nome: ${c.name} | Gatilho: ${c.trigger_phrase}`).join('\n')}
                            
                            REGRAS:
                            - Retorne um JSON com: campaign_id, campaign_name, confidence_score (0-100), reason.
                            - Se não houver relação clara, retorne campaign_id: null e score baixo.
                            - Se a origem for específica, aumente o score do produto relacionado se houver a mínima menção.`
                        },
                        { role: 'user', content: textMessage }
                    ],
                    temperature: 0,
                    json: true,
            }, 20000);

            if (!response.ok) throw new Error();
            const data = await response.json();
            const result = JSON.parse(data.choices?.[0]?.message?.content);

            // Só aceita um id que exista entre as campanhas ativas (a IA pode inventar um).
            const match = campaigns.find(c => c.id === result.campaign_id);
            return {
                campaign_id: match ? match.id : null,
                campaign_name: match ? match.name : (result.campaign_name || null),
                confidence_score: result.confidence_score || 0,
                reason: result.reason || ""
            };
        } catch (err) {
            console.error('[CampaignService] AI detection error:', err);
            return { campaign_id: null, campaign_name: null, confidence_score: 0, reason: "Erro no processamento da IA." };
        }
    }
}

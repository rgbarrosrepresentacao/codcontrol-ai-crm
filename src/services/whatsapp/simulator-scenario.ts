/**
 * "Testar minha IA": junta do banco o mesmo que o atendimento usa para responder
 * (regras gerais, campanha, ficha, arquivos, catálogo). Só lê, e só dados do dono.
 */
import { loadAgenda } from '@/services/agenda/agenda-db';
import type { SupabaseClient } from '@supabase/supabase-js';
import { CampaignService } from '@/services/whatsapp/campaigns';
import { ProductService } from '@/services/whatsapp/products';
import { KnowledgeService } from '@/services/whatsapp/knowledge';
import { chooseCampaign, type CampaignDecision } from '@/services/whatsapp/campaign-context';
import { resolveSaleMode } from '@/services/whatsapp/sale-mode';
import type { SimNote, SimScenario } from '@/services/whatsapp/simulator';

export interface ScenarioInput {
    userId: string;
    /** Vazio: conta que ainda não conectou um WhatsApp (testa só com as instruções gerais). */
    instanceId: string;
    /** Id da campanha, 'auto' (a IA descobre, como no WhatsApp) ou 'nenhuma'. */
    campaign: string;
    /** Produto que a conversa de teste já tinha (só no automático, como no contato). */
    currentCampaignId: string | null;
    message: string;
    aiKey: string;
    businessType: string | null;
}

/** Onde o "Responda assim" grava. */
export interface TeachTarget { table: 'campaigns' | 'ai_configurations'; id: string; name: string }

export type ScenarioResult =
    | { error: string }
    | {
        scenario: Omit<SimScenario, 'aiKey'>;
        teach: TeachTarget | null;
        campaignName: string | null;
        /** O produto que fica guardado para a próxima mensagem do teste (automático). */
        nextCampaignId: string | null;
        notes: SimNote[];
    };

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export async function loadScenario(supabase: SupabaseClient, input: ScenarioInput): Promise<ScenarioResult> {
    const { userId, instanceId, message, aiKey } = input;
    if (instanceId) {
        if (!UUID.test(instanceId)) return { error: 'Escolha um número.' };
        const { data: instance } = await supabase.from('whatsapp_instances').select('id').eq('id', instanceId).eq('user_id', userId).maybeSingle();
        if (!instance) return { error: 'Número não encontrado.' };
    }

    // Mesma escolha de regras gerais do atendimento: a do número, senão a geral.
    let configQuery = supabase.from('ai_configurations').select('*').eq('user_id', userId);
    if (instanceId) configQuery = configQuery.or(`instance_id.eq.${instanceId},instance_id.is.null`);
    const { data: aiConfig, error: aiConfigErr } = await configQuery
        .order('instance_id', { ascending: false, nullsFirst: false })
        .order('created_at', { ascending: false })
        .limit(1)
        .maybeSingle();
    if (aiConfigErr) return { error: 'Não consegui ler a configuração da IA. Tente de novo.' };
    if (!aiConfig) return { error: 'Primeiro configure a sua atendente em "Atendente IA".' };

    const notes: SimNote[] = [];
    if (!aiConfig.is_active) notes.push({ tone: 'aviso', text: 'A IA está desligada: no WhatsApp ela não responderia. Ligue em "Atendente IA".' });

    const catalogue = instanceId ? await CampaignService.getCatalogueSummary(userId, instanceId) : '';

    // ── Produto (campanha) desta mensagem ──
    let campaignId: string | null = null;
    let nextCampaignId: string | null = null;
    let decision: CampaignDecision | null = null;
    let detected: { campaign_name: string | null; confidence_score: number } | null = null;
    if (input.campaign === 'auto') {
        const current = input.currentCampaignId && UUID.test(input.currentCampaignId) ? input.currentCampaignId : null;
        campaignId = current;
        nextCampaignId = current;
        if (catalogue) {
            const intent = await CampaignService.detectWithAI(userId, instanceId, message, aiKey, '');
            const detection = { current, detectedId: intent.campaign_id, score: intent.confidence_score || 0 };
            decision = chooseCampaign({ ...detection, singleActiveId: null });
            if (decision.reason === 'nenhuma') {
                const only = await CampaignService.getSingleActiveCampaignId(userId, instanceId);
                decision = chooseCampaign({ ...detection, singleActiveId: only });
            }
            campaignId = decision.campaignId;
            if (decision.save && campaignId) nextCampaignId = campaignId;
            detected = intent;
        }
    } else if (input.campaign !== 'nenhuma') {
        if (!UUID.test(input.campaign)) return { error: 'Escolha um produto.' };
        campaignId = input.campaign;
    }

    let campaignPrompt = '';
    let campaignName: string | null = null;
    if (campaignId) {
        const { data: camp } = await supabase.from('campaigns')
            .select('name, system_prompt, is_active, instance_id')
            .eq('id', campaignId).eq('user_id', userId).maybeSingle();
        if (!camp) return { error: 'Campanha não encontrada.' };
        campaignPrompt = camp.system_prompt || '';
        campaignName = camp.name;
        if (!camp.is_active) notes.push({ tone: 'aviso', text: 'Essa campanha está pausada: no WhatsApp a IA não usaria ela.' });
    }

    const { sheet, productId, saleMode: sheetMode, checkoutLinks } = await ProductService.getSheetForCampaign(userId, campaignId);
    if (sheet) campaignPrompt = `${sheet}\n\nMANUAL DA CAMPANHA:\n${campaignPrompt}`;
    const saleMode = resolveSaleMode({ productId: productId || null, saleMode: sheetMode }, input.businessType);

    let product: SimScenario['product'] = null;
    if (productId) {
        const { data } = await supabase.from('products').select('delivery_cities, sizes, colors').eq('id', productId).eq('user_id', userId).maybeSingle();
        product = data ?? null;
    }

    const knowledge = await KnowledgeService.buildContext(userId, campaignId);
    const { data: watch, error: watchErr } = await supabase.from('owner_watch_settings').select('ask_owner_on').eq('user_id', userId).maybeSingle();

    let campaignNote: string | null = null;
    if (detected && decision?.reason === 'temporaria') {
        campaignNote = `IMPORTANTE: a cliente vinha falando de outro produto e agora parece falar do "${detected.campaign_name}" (certeza ${detected.confidence_score}%). Confirme de forma natural se é desse produto que ela quer saber antes de seguir.`;
    } else if (detected && decision?.reason === 'guardada') {
        campaignNote = `IMPORTANTE: a cliente parece interessada no produto "${detected.campaign_name}". Atenda sobre ele normalmente. Só se a mensagem dela for vaga, confirme de forma natural se é dele que ela está falando.`;
    }

    return {
        scenario: {
            aiConfig,
            campaignPrompt,
            campaignNote,
            saleMode,
            product,
            checkoutLinks,
            knowledge,
            catalogue,
            askOwnerOn: !watchErr && watch?.ask_owner_on !== false,
            agenda: await loadAgenda(supabase, userId, null),
        },
        teach: campaignId && campaignName
            ? { table: 'campaigns', id: campaignId, name: `Manual da campanha "${campaignName}"` }
            : { table: 'ai_configurations', id: aiConfig.id, name: 'Instruções gerais da sua atendente' },
        campaignName,
        nextCampaignId,
        notes,
    };
}

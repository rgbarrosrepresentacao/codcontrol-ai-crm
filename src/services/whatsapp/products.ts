import { getSupabaseAdmin } from '@/lib/supabase-admin';
import { formatProductSheet, isSheetActive, type Product } from '@/services/whatsapp/product-sheet';

export class ProductService {
    /**
     * Ficha oficial do produto ligado à campanha, pronta para o prompt.
     * Retorna '' quando não há ficha ativa, quando a tabela ainda não existe
     * (migração não aplicada) ou em qualquer erro: a IA segue como antes.
     */
    static async getSheetForCampaign(userId: string, campaignId: string | null | undefined): Promise<{ sheet: string; productId: string | null }> {
        if (!campaignId) return { sheet: '', productId: null };
        try {
            const supabase = getSupabaseAdmin();
            const { data, error } = await supabase
                .from('products')
                .select('*')
                .eq('user_id', userId)
                .eq('campaign_id', campaignId)
                .maybeSingle();

            if (error) {
                console.warn(`[PRODUCT_SHEET] Ficha indisponível para campanha ${campaignId}: ${error.message}`);
                return { sheet: '', productId: null };
            }
            if (!isSheetActive(data as Product | null)) return { sheet: '', productId: null };

            return { sheet: formatProductSheet(data as Product), productId: (data as Product).id };
        } catch (err) {
            console.warn(`[PRODUCT_SHEET] Erro ao carregar ficha: ${err instanceof Error ? err.message : String(err)}`);
            return { sheet: '', productId: null };
        }
    }
}

import { getSupabaseAdmin } from '@/lib/supabase-admin';
import { checkoutLinks, formatProductSheet, isSheetActive, saleModeOf, type Product, type SaleMode } from '@/services/whatsapp/product-sheet';

export interface CampaignSheet { sheet: string; productId: string | null; saleMode: SaleMode; checkoutLinks: string[] }
const NO_SHEET: CampaignSheet = { sheet: '', productId: null, saleMode: 'entrega', checkoutLinks: [] };

export class ProductService {
    /**
     * Ficha oficial do produto ligado à campanha, pronta para o prompt.
     * Retorna '' quando não há ficha ativa, quando a tabela ainda não existe
     * (migração não aplicada) ou em qualquer erro: a IA segue como antes.
     */
    static async getSheetForCampaign(userId: string, campaignId: string | null | undefined): Promise<CampaignSheet> {
        if (!campaignId) return NO_SHEET;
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
                return NO_SHEET;
            }
            if (!isSheetActive(data as Product | null)) return NO_SHEET;

            const p = data as Product;
            return { sheet: formatProductSheet(p), productId: p.id, saleMode: saleModeOf(p), checkoutLinks: checkoutLinks(p) };
        } catch (err) {
            console.warn(`[PRODUCT_SHEET] Erro ao carregar ficha: ${err instanceof Error ? err.message : String(err)}`);
            return NO_SHEET;
        }
    }
}

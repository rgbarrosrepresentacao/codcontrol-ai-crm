import { evolutionApi } from '@/lib/evolution';
import { getSupabaseAdmin } from '@/lib/supabase-admin';
import { toWhatsAppJid } from '@/services/whatsapp/rules';

export class NotificationService {
    /**
     * Alerta curto ao dono da loja (pedido de atendente, opt-out). Nunca lança erro.
     */
    static async sendOwnerAlert(instanceName: string, ownerPhone: string | null | undefined, title: string, customerPhone: string, customerName: string | null, customerText: string) {
        if (!ownerPhone) return false;
        try {
            const remoteJid = toWhatsAppJid(ownerPhone);
            const message = `⚠️ *${title}*\n\n👤 *Cliente:* ${customerName || 'Não informado'}\n📱 *WhatsApp:* ${customerPhone}\n💬 *Mensagem:* "${customerText.slice(0, 300)}"\n\nA IA foi pausada nesta conversa. Responda pelo chat do CRM.`;
            await evolutionApi.sendTextMessage(instanceName, remoteJid, message);
            return true;
        } catch (err) {
            console.error('[Notification] ❌ Erro ao enviar alerta ao dono:', err);
            return false;
        }
    }

    /**
     * Envia o aviso de venda (texto já montado por formatSaleNotification) ao dono.
     * Nunca lança erro; devolve se o envio deu certo.
     */
    static async sendSaleNotification(instanceName: string, message: string, ownerPhone: string, kind = 'Aviso de venda'): Promise<boolean> {
        try {
            const result = await evolutionApi.sendTextMessage(instanceName, toWhatsAppJid(ownerPhone), message);
            if (!result?.key?.id) {
                console.error(`[Notification] ❌ Evolution não confirmou o envio (${kind}).`);
                return false;
            }
            console.log(`[Notification] ✅ ${kind} enviado ao dono.`);
            return true;
        } catch (err) {
            console.error(`[Notification] ❌ Erro ao enviar ${kind}:`, err);
            return false;
        }
    }
}

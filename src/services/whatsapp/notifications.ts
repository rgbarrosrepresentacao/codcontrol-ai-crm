import { evolutionApi } from '@/lib/evolution';
import { getSupabaseAdmin } from '@/lib/supabase-admin';
import { toWhatsAppJid, toEvolutionNumber, phoneKey, isWithinServiceWindow, toTemplateParam } from '@/services/whatsapp/rules';
import { MessageService } from '@/services/whatsapp/messages';
import { MetaProvider, type MetaConfig } from '@/services/whatsapp/MetaProvider';
import { supportInstance } from '@/services/signup/signup-code';
import { labelInstagramContact } from '@/services/social/instagram-direct';

/** Número que recebeu a mensagem da cliente (de onde o aviso sai primeiro). */
export interface AlertChannel {
    id: string;
    user_id: string;
    instance_name: string;
    provider_type?: string | null;
}

/**
 * Modelo aprovado da Meta usado quando não há outro jeito de avisar o dono.
 * Criar na Central Meta: nome "aviso_crm", categoria Utilidade, idioma Português (BR),
 * corpo: "Aviso do CRM: {{1}}".
 */
export const OWNER_ALERT_TEMPLATE = 'aviso_crm';

async function sendViaEvolution(instanceName: string, ownerPhone: string, message: string): Promise<boolean> {
    try {
        const result = await evolutionApi.sendTextMessage(instanceName, toEvolutionNumber(ownerPhone), message);
        return !!result?.key?.id;
    } catch (err) {
        console.error('[Notification] Erro da Evolution:', err instanceof Error ? err.message : err);
        return false;
    }
}

/** O dono mandou mensagem para este número da Meta nas últimas 23h30? (aí pode receber texto livre) */
async function ownerWindowOpen(channel: AlertChannel, ownerPhone: string): Promise<boolean> {
    const key = phoneKey(ownerPhone);
    if (!key) return false;
    const supabase = getSupabaseAdmin();
    const { data: contacts } = await supabase
        .from('contacts')
        .select('id, phone')
        .eq('user_id', channel.user_id)
        .ilike('phone', `%${key.slice(-8)}`)
        .limit(5);
    const ids = (contacts || []).filter(c => phoneKey(c.phone) === key).map(c => c.id);
    if (!ids.length) return false;
    const { data: last } = await supabase
        .from('messages')
        .select('created_at')
        .in('contact_id', ids)
        .eq('instance_id', channel.id)
        .eq('from_me', false)
        .order('created_at', { ascending: false })
        .limit(1)
        .maybeSingle();
    return isWithinServiceWindow(last?.created_at);
}

/**
 * Entrega um aviso ao dono pelo caminho que funciona:
 * 1. Número da Evolution: manda direto (como sempre foi).
 * 2. Número da Meta: primeiro um número da Evolution conectado do mesmo dono;
 *    senão, texto livre pela Meta se o dono falou com esse número nas últimas 24 h;
 *    senão, o modelo aprovado "aviso_crm".
 * Nunca lança erro; devolve se algum caminho deu certo.
 */
async function deliverToOwner(channel: AlertChannel, ownerPhone: string, text: string, kind: string): Promise<boolean> {
    const message = labelInstagramContact(text);
    if (await deliverOwnChannels(channel, ownerPhone, message, kind)) return true;
    return deliverViaSupport(channel, ownerPhone, message, kind);
}

/**
 * Último recurso (igual ao Vigia): nenhum número da conta conseguiu mandar. O aviso sai pelo
 * número de suporte do CodControl, como texto normal (grátis). Serve para quem só tem o número
 * oficial e ainda não aprovou o modelo "aviso_crm" na Meta. Nunca lança erro.
 */
async function deliverViaSupport(channel: AlertChannel, ownerPhone: string, message: string, kind: string): Promise<boolean> {
    try {
        const support = await supportInstance(getSupabaseAdmin());
        if (!support || support.instance_name === channel.instance_name) return false;
        const body = `📢 *Aviso da sua conta no CodControl*\n_(enviado pelo número de suporte do CodControl, porque os seus números não conseguiram mandar)_\n\n${message}`;
        const ok = await sendViaEvolution(support.instance_name, ownerPhone, body);
        console.log(ok ? `[Notification] ✅ ${kind} enviado ao dono pelo número de suporte do CodControl.` : `[Notification] ❌ ${kind}: o número de suporte também não conseguiu mandar.`);
        return ok;
    } catch (err) {
        console.error(`[Notification] ❌ ${kind}: erro no número de suporte:`, err instanceof Error ? err.message : err);
        return false;
    }
}

/** Tenta pelos números da própria conta. */
async function deliverOwnChannels(channel: AlertChannel, ownerPhone: string, message: string, kind: string): Promise<boolean> {
    // O Direct do Instagram não manda mensagem para telefone: sem WhatsApp na conta, vai pelo suporte.
    if (channel.provider_type === 'INSTAGRAM') return false;
    if (channel.provider_type !== 'META') {
        const ok = await sendViaEvolution(channel.instance_name, ownerPhone, message);
        console.log(ok ? `[Notification] ✅ ${kind} enviado ao dono.` : `[Notification] ❌ Evolution não confirmou o envio (${kind}).`);
        return ok;
    }

    const supabase = getSupabaseAdmin();
    try {
        // Preferência do dono: avisos saem pelo número da Evolution enquanto ele estiver conectado.
        const { data: evo } = await supabase
            .from('whatsapp_instances')
            .select('instance_name')
            .eq('user_id', channel.user_id)
            .eq('provider_type', 'EVOLUTION')
            .eq('status', 'connected')
            .limit(1)
            .maybeSingle();
        if (evo?.instance_name && await sendViaEvolution(evo.instance_name, ownerPhone, message)) {
            console.log(`[Notification] ✅ ${kind} enviado ao dono pelo número da Evolution (${evo.instance_name}).`);
            return true;
        }

        if (await ownerWindowOpen(channel, ownerPhone)) {
            const res = await MessageService.send(channel.id, toWhatsAppJid(ownerPhone), message);
            if (res.success) {
                console.log(`[Notification] ✅ ${kind} enviado ao dono pelo número da Meta (conversa aberta).`);
                return true;
            }
        }

        const { data: meta } = await supabase
            .from('whatsapp_instances')
            .select('meta_config, meta_access_token_encrypted')
            .eq('id', channel.id)
            .maybeSingle();
        if (meta?.meta_config && meta.meta_access_token_encrypted) {
            const provider = new MetaProvider(meta.meta_config as MetaConfig, meta.meta_access_token_encrypted);
            const res = await provider.sendTemplate(toWhatsAppJid(ownerPhone), OWNER_ALERT_TEMPLATE, 'pt_BR', [
                { type: 'body', parameters: [{ type: 'text', text: toTemplateParam(message) }] },
            ]);
            if (res.success) {
                console.log(`[Notification] ✅ ${kind} enviado ao dono pelo modelo "${OWNER_ALERT_TEMPLATE}".`);
                return true;
            }
            console.error(`[Notification] ❌ ${kind} não saiu: sem conversa aberta, sem número da Evolution conectado e o modelo "${OWNER_ALERT_TEMPLATE}" falhou (${res.error}). Crie e aprove o modelo na Central Meta.`);
        }
    } catch (err) {
        console.error(`[Notification] ❌ Erro ao enviar ${kind}:`, err instanceof Error ? err.message : err);
    }
    return false;
}

export class NotificationService {
    /**
     * Alerta curto ao dono da loja (pedido de atendente, opt-out). Nunca lança erro.
     */
    static async sendOwnerAlert(channel: AlertChannel, ownerPhone: string | null | undefined, title: string, customerPhone: string, customerName: string | null, customerText: string) {
        if (!ownerPhone) return false;
        const message = `⚠️ *${title}*\n\n👤 *Cliente:* ${customerName || 'Não informado'}\n📱 *WhatsApp:* ${customerPhone}\n💬 *Mensagem:* "${customerText.slice(0, 300)}"\n\nA IA foi pausada nesta conversa. Responda pelo chat do CRM.`;
        return deliverToOwner(channel, ownerPhone, message, 'Alerta ao dono');
    }

    /**
     * Envia o aviso de venda (texto já montado por formatSaleNotification) ao dono.
     * Nunca lança erro; devolve se o envio deu certo.
     */
    static async sendSaleNotification(channel: AlertChannel, message: string, ownerPhone: string, kind = 'Aviso de venda'): Promise<boolean> {
        return deliverToOwner(channel, ownerPhone, message, kind);
    }
}

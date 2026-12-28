import { getSupabaseAdmin } from '@/lib/supabase-admin';
import { resolveContactName, resolveContactStatus } from '@/services/whatsapp/rules';

export class ContactService {
    /**
     * Cria ou atualiza o contato no CRM
     */
    static async upsert(userId: string, instanceId: string, remoteJid: string, phone: string, pushName: string | null) {
        const supabase = getSupabaseAdmin();

        // B7: contato existente é ATUALIZADO sem perder o nome editado no CRM
        // nem rebaixar o status "customer" para "active".
        const { data: existing, error: findError } = await supabase
            .from('contacts')
            .select('*')
            .eq('user_id', userId)
            .eq('whatsapp_id', remoteJid)
            .maybeSingle();

        if (findError) {
            throw new Error(`Database error loading contact: ${findError.message}`);
        }

        if (existing) {
            const { data: updated, error: updateError } = await supabase
                .from('contacts')
                .update({
                    instance_id: instanceId,
                    // Instagram não informa telefone (vem vazio): mantém o que já houver.
                    phone: phone || existing.phone || null,
                    push_name: pushName || existing.push_name,
                    name: resolveContactName(existing, pushName, phone),
                    status: resolveContactStatus(existing.status),
                    last_message_at: new Date().toISOString(),
                    followup_stage: 0
                })
                .eq('id', existing.id)
                .select('*')
                .single();

            if (updateError) {
                throw new Error(`Database error updating contact: ${updateError.message}`);
            }
            return updated;
        }

        // Contato novo: mesmo upsert original (protege contra duas mensagens simultâneas).
        const { data: contact, error } = await supabase.from('contacts').upsert({
            user_id: userId,
            instance_id: instanceId,
            whatsapp_id: remoteJid,
            phone: phone || null,
            push_name: pushName,
            name: pushName || phone || null,
            status: 'active',
            last_message_at: new Date().toISOString(),
            followup_stage: 0
        }, { onConflict: 'user_id,whatsapp_id' })
        .select('*')
        .single();

        if (error) {
            throw new Error(`Database error upserting contact: ${error.message}`);
        }

        return contact;
    }
}

export class LogisticsService {
    /**
     * Valida se a localidade/CEP é atendida
     */
    static async check(userId: string, input: string): Promise<string | null> {
        const supabase = getSupabaseAdmin();
        const { data: rules } = await supabase.from('logistics_rules').select('*').eq('user_id', userId).eq('is_active', true);
        if (!rules || rules.length === 0) return null;

        const normalizedInput = input.toLowerCase().trim();
        const cleanInput = normalizedInput.replace(/[^a-z0-9]/g, '');
        const isPotentialZip = /^[0-9]{5,8}$/.test(cleanInput);

        for (const rule of rules) {
            if (rule.type === 'zipcode' && isPotentialZip) {
                if (rule.content.includes(cleanInput)) return `[SISTEMA: CEP ${input} ATENDIDO]`;
            } else if (rule.type === 'city') {
                if (normalizedInput.includes(rule.content.toLowerCase())) return `[SISTEMA: CIDADE ${input} ATENDIDA]`;
            }
        }
        return null;
    }
}

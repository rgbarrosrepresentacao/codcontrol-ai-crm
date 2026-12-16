/** Botão "Apagar dados da cliente" (LGPD): texto da confirmação e chamada ao servidor. */
export const ERASE_CONFIRM_TEXT = (name: string) =>
    `Apagar os dados de "${name}"?\n\n` +
    'Isso apaga para sempre a conversa, as mensagens, os áudios e fotos, os avisos de entrega e o resumo da IA dela.\n' +
    'Pedidos de venda feita ficam guardados (a lei exige); pedidos cancelados ou frustrados perdem nome, telefone, CPF e endereço.\n' +
    'O número entra na lista "Não contatar": não recebe mais disparos nem lembretes. Se ela mesma chamar de novo, a IA responde.\n\n' +
    'Não dá para desfazer.';

export async function eraseCustomerData(contactId: string): Promise<{ ok: boolean; message: string }> {
    try {
        const res = await fetch('/api/lgpd/apagar', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ contactId }),
        });
        const data = await res.json().catch(() => ({}));
        if (!res.ok) return { ok: false, message: data?.error || 'Não consegui apagar. Tente de novo.' };
        return { ok: true, message: data?.message || 'Dados apagados.' };
    } catch {
        return { ok: false, message: 'Sem conexão. Nada foi apagado; tente de novo.' };
    }
}

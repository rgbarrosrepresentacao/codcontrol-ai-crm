import cron from 'node-cron';

console.log('[CRON-SERVICE] Started background cron job runner.');

// ── Webhook Jobs (processador da fila principal) — roda a cada 1 minuto ───────
// CRÍTICO: é este cron que consome a fila webhook_jobs e faz a IA responder.
// Usa lock atômico FOR UPDATE SKIP LOCKED no Postgres — seguro contra duplicidade.
cron.schedule('*/1 * * * *', async () => {
    console.log(`[CRON-WEBHOOK-JOBS] Triggering at ${new Date().toLocaleString('pt-BR', { timeZone: 'America/Sao_Paulo' })}`);
    try {
        const port = process.env.PORT || 3000;
        const res = await fetch(`http://127.0.0.1:${port}/api/cron/webhook-jobs`, {
            headers: { 
                'Content-Type': 'application/json',
                'Authorization': `Bearer ${process.env.CRON_SECRET}`
            }
        });
        const data = await res.text();
        console.log(`[CRON-WEBHOOK-JOBS] Response (${res.status}):`, data);
    } catch (error) {
        console.error('[CRON-WEBHOOK-JOBS] Error:', error.message);
    }
});

// ── Blast Inteligente — roda a cada 2 minutos ─────────────────────────────────
// O delay real entre mensagens é controlado pelo scheduled_at de cada item.
// Esse ciclo apenas "acorda" e processa o que já passou do horário agendado.
cron.schedule('*/2 * * * *', async () => {
    console.log(`[CRON-BLAST] Triggering at ${new Date().toLocaleString('pt-BR', { timeZone: 'America/Sao_Paulo' })}`);
    try {
        const port = process.env.PORT || 3000;
        const res = await fetch(`http://127.0.0.1:${port}/api/cron/blast`, {
            headers: { 
                'Content-Type': 'application/json',
                'Authorization': `Bearer ${process.env.CRON_SECRET}`
            }
        });
        const data = await res.text();
        console.log(`[CRON-BLAST] Response (${res.status}):`, data);
    } catch (error) {
        console.error('[CRON-BLAST] Error:', error.message);
    }
});

// ── Follow-up (IA de resgate) — roda a cada 5 minutos ────────────────────────
// DESATIVADO: O módulo de follow-up automático antigo foi desativado.
// cron.schedule('*/5 * * * *', async () => {
//     console.log(`[CRON-FOLLOWUP] Triggering at ${new Date().toLocaleString('pt-BR', { timeZone: 'America/Sao_Paulo' })}`);
//     try {
//         const port = process.env.PORT || 3000;
//         const res = await fetch(`http://127.0.0.1:${port}/api/cron/followup`, {
//             headers: { 
//                 'Content-Type': 'application/json',
//                 'Authorization': `Bearer ${process.env.CRON_SECRET}`
//             }
//         });
//         const data = await res.text();
//         console.log(`[CRON-FOLLOWUP] Response (${res.status}):`, data);
//     } catch (error) {
//         console.error('[CRON-FOLLOWUP] Error:', error.message);
//     }
// });

// ── Novo Módulo de Follow-up (Agendamento de Tentativas) — roda a cada 5 minutos ────
cron.schedule('*/5 * * * *', async () => {
    console.log(`[CRON-FOLLOWUP-NEW] Triggering at ${new Date().toLocaleString('pt-BR', { timeZone: 'America/Sao_Paulo' })}`);
    try {
        const port = process.env.PORT || 3000;
        const res = await fetch(`http://127.0.0.1:${port}/api/cron/follow-up`, {
            headers: { 
                'Content-Type': 'application/json',
                'Authorization': `Bearer ${process.env.CRON_SECRET}`
            }
        });
        const data = await res.text();
        console.log(`[CRON-FOLLOWUP-NEW] Response (${res.status}):`, data);
    } catch (error) {
        console.error('[CRON-FOLLOWUP-NEW] Error:', error.message);
    }
});

// ── Novo Módulo de Follow-up (Processamento de Mensagens com IA) — roda a cada 5 minutos ────
cron.schedule('*/5 * * * *', async () => {
    console.log(`[CRON-FOLLOWUP-PROCESS] Triggering at ${new Date().toLocaleString('pt-BR', { timeZone: 'America/Sao_Paulo' })}`);
    try {
        const port = process.env.PORT || 3000;
        const res = await fetch(`http://127.0.0.1:${port}/api/cron/follow-up/process`, {
            headers: { 
                'Content-Type': 'application/json',
                'Authorization': `Bearer ${process.env.CRON_SECRET}`
            }
        });
        const data = await res.text();
        console.log(`[CRON-FOLLOWUP-PROCESS] Response (${res.status}):`, data);
    } catch (error) {
        console.error('[CRON-FOLLOWUP-PROCESS] Error:', error.message);
    }
});

// ── Novo Módulo de Follow-up (Envio das Mensagens Ready) — roda a cada 5 minutos ────
cron.schedule('*/5 * * * *', async () => {
    console.log(`[CRON-FOLLOWUP-SEND] Triggering at ${new Date().toLocaleString('pt-BR', { timeZone: 'America/Sao_Paulo' })}`);
    try {
        const port = process.env.PORT || 3000;
        const res = await fetch(`http://127.0.0.1:${port}/api/cron/follow-up/send`, {
            headers: { 
                'Content-Type': 'application/json',
                'Authorization': `Bearer ${process.env.CRON_SECRET}`
            }
        });
        const data = await res.text();
        console.log(`[CRON-FOLLOWUP-SEND] Response (${res.status}):`, data);
    } catch (error) {
        console.error('[CRON-FOLLOWUP-SEND] Error:', error.message);
    }
});

// ── Avisos de entrega (número de suporte) — a cada 5 minutos ──────────────────
// Só manda das 8h às 21h; cada aviso tem seu interruptor (todos começam desligados).
cron.schedule('*/5 * * * *', async () => {
    try {
        const port = process.env.PORT || 3000;
        const res = await fetch(`http://127.0.0.1:${port}/api/cron/delivery-notices`, {
            headers: {
                'Content-Type': 'application/json',
                'Authorization': `Bearer ${process.env.CRON_SECRET}`
            }
        });
        const data = await res.text();
        if (res.status !== 200 || !data.includes('"sent":0,"skipped":0,"failed":0,"later":0')) {
            console.log(`[CRON-DELIVERY-NOTICES] Response (${res.status}):`, data);
        }
    } catch (error) {
        console.error('[CRON-DELIVERY-NOTICES] Error:', error.message);
    }
});

// ── Redes sociais: publica os posts agendados no Instagram — a cada minuto ──
cron.schedule('*/1 * * * *', async () => {
    try {
        const port = process.env.PORT || 3000;
        const res = await fetch(`http://127.0.0.1:${port}/api/cron/social-posts`, {
            headers: {
                'Content-Type': 'application/json',
                'Authorization': `Bearer ${process.env.CRON_SECRET}`
            }
        });
        const data = await res.text();
        if (res.status !== 200 || !/"publicados":0,"aguardando":0,"erros":0,"tokensRenovados":0/.test(data)) {
            console.log(`[CRON-SOCIAL] Response (${res.status}):`, data);
        }
    } catch (error) {
        console.error('[CRON-SOCIAL] Error:', error.message);
    }
});

// ── Vigia e Resumo diário — a cada 5 minutos ─────────────────────────────────
// Confere se algo quebrou e avisa o dono (uma vez por problema); manda o resumo de
// ontem na hora escolhida. Só age nas contas que ligaram as chaves no Dashboard.
cron.schedule('*/5 * * * *', async () => {
    try {
        const port = process.env.PORT || 3000;
        const res = await fetch(`http://127.0.0.1:${port}/api/cron/vigia`, {
            headers: {
                'Content-Type': 'application/json',
                'Authorization': `Bearer ${process.env.CRON_SECRET}`
            }
        });
        const data = await res.text();
        if (res.status !== 200 || !/"alerts":0,"resolved":0,"summaries":0,"errors":0/.test(data)) {
            console.log(`[CRON-VIGIA] Response (${res.status}):`, data);
        }
    } catch (error) {
        console.error('[CRON-VIGIA] Error:', error.message);
    }
});

// ── Lucro por anúncio: puxa o gasto dos anúncios da Meta — de hora em hora, no minuto 15 ──
cron.schedule('15 * * * *', async () => {
    try {
        const port = process.env.PORT || 3000;
        const res = await fetch(`http://127.0.0.1:${port}/api/cron/ads-spend`, {
            headers: {
                'Content-Type': 'application/json',
                'Authorization': `Bearer ${process.env.CRON_SECRET}`
            }
        });
        const data = await res.text();
        console.log(`[CRON-ADS-SPEND] Response (${res.status}):`, data);
    } catch (error) {
        console.error('[CRON-ADS-SPEND] Error:', error.message);
    }
});

// ── Cleanup de mídias antigas — roda 1 vez por dia às 3h da manhã ────────────
// Remove do Supabase Storage mídias com mais de 60 dias para economizar espaço.
cron.schedule('0 3 * * *', async () => {
    console.log(`[CRON-CLEANUP] Triggering at ${new Date().toLocaleString('pt-BR', { timeZone: 'America/Sao_Paulo' })}`);
    try {
        const port = process.env.PORT || 3000;
        const res = await fetch(`http://127.0.0.1:${port}/api/cron/cleanup`, {
            headers: { 
                'Content-Type': 'application/json',
                'Authorization': `Bearer ${process.env.CRON_SECRET}`
            }
        });
        const data = await res.text();
        console.log(`[CRON-CLEANUP] Response (${res.status}):`, data);
    } catch (error) {
        console.error('[CRON-CLEANUP] Error:', error.message);
    }
});

// ── Novo Módulo de Follow-up (Aprendizado Contínuo) — roda 1 vez por dia às 4h da manhã ────
cron.schedule('0 4 * * *', async () => {
    console.log(`[CRON-FOLLOWUP-LEARN] Triggering at ${new Date().toLocaleString('pt-BR', { timeZone: 'America/Sao_Paulo' })}`);
    try {
        const port = process.env.PORT || 3000;
        const res = await fetch(`http://127.0.0.1:${port}/api/cron/follow-up/learn`, {
            headers: { 
                'Content-Type': 'application/json',
                'Authorization': `Bearer ${process.env.CRON_SECRET}`
            }
        });
        const data = await res.text();
        console.log(`[CRON-FOLLOWUP-LEARN] Response (${res.status}):`, data);
    } catch (error) {
        console.error('[CRON-FOLLOWUP-LEARN] Error:', error.message);
    }
});

// ── Funil de vendas: continua os blocos "Espera" que venceram — a cada minuto ──
cron.schedule('*/1 * * * *', async () => {
    try {
        const port = process.env.PORT || 3000;
        const res = await fetch(`http://127.0.0.1:${port}/api/cron/funnel-resume`, {
            headers: {
                'Content-Type': 'application/json',
                'Authorization': `Bearer ${process.env.CRON_SECRET}`
            }
        });
        const data = await res.text();
        if (res.status !== 200 || !/"resumed":0,"postponed":0,"cancelled":0/.test(data)) {
            console.log(`[CRON-FUNIL] Response (${res.status}):`, data);
        }
    } catch (error) {
        console.error('[CRON-FUNIL] Error:', error.message);
    }
});

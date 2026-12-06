/**
 * Versão da Graph API da Meta usada em todo o CRM (WhatsApp oficial, modelos e Conversions API).
 * A v19/v20 saiu do ar em 2026 e a Meta passou a redirecionar as chamadas sozinha para outra
 * versão, sem aviso. Fixar aqui evita mudança de comportamento de surpresa.
 * Para trocar sem mexer no código: variável META_GRAPH_VERSION (ex.: v26.0).
 */
export const GRAPH_API_VERSION = (process.env.META_GRAPH_VERSION || '').trim() || 'v24.0';
export const GRAPH_API_BASE = `https://graph.facebook.com/${GRAPH_API_VERSION}`;

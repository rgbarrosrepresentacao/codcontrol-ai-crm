-- ════════════════════════════════════════════════════════════════════
-- Vigia e Resumo diário (Etapa 1 do "Sócio do COD")
-- 1) owner_watch_settings: as chaves da tela (TUDO COMEÇA DESLIGADO),
--    os limites do alerta de anúncio e o controle do resumo (1 por dia).
-- 2) owner_alerts: problemas que o Vigia achou. Um alerta por
--    (conta, tipo, ref): é avisado uma vez e fecha quando volta ao normal.
-- 3) owner_alert_open(): abre ou mantém aberto um alerta numa chamada só
--    (seguro mesmo se duas conferências rodarem ao mesmo tempo).
-- Idempotente. Escrita só pelo servidor; o dono só lê o que é dele.
-- ════════════════════════════════════════════════════════════════════

CREATE TABLE IF NOT EXISTS public.owner_watch_settings (
    user_id UUID PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
    vigia_on BOOLEAN NOT NULL DEFAULT false,          -- avisa quando algo quebra
    summary_on BOOLEAN NOT NULL DEFAULT false,        -- resumo de ontem, todo dia
    summary_hour SMALLINT NOT NULL DEFAULT 8,         -- hora do resumo (São Paulo)
    ad_alert_on BOOLEAN NOT NULL DEFAULT false,       -- anúncio gastando sem pedido
    ad_spend_limit NUMERIC(10,2) NOT NULL DEFAULT 20, -- R$ gastos sem pedido
    ad_conversation_limit INTEGER NOT NULL DEFAULT 15,-- conversas sem pedido
    last_summary_day DATE,                            -- dia (SP) do último resumo enviado
    last_run_at TIMESTAMPTZ,                          -- última conferência do Vigia
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    CONSTRAINT chk_watch_summary_hour CHECK (summary_hour BETWEEN 6 AND 12),
    CONSTRAINT chk_watch_ad_limits CHECK (ad_spend_limit >= 0 AND ad_conversation_limit >= 0)
);

CREATE TABLE IF NOT EXISTS public.owner_alerts (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
    kind TEXT NOT NULL,                     -- tipo do problema (numero_desconectado, meta_chave...)
    ref TEXT NOT NULL DEFAULT '',           -- o que exatamente (número, pedido, anúncio...)
    title TEXT NOT NULL,
    detail TEXT,
    first_seen_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    last_seen_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    alerted_at TIMESTAMPTZ,                 -- quando o aviso saiu (vazio = ainda não avisou)
    resolved_at TIMESTAMPTZ,                -- quando voltou ao normal (vazio = aberto)
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    CONSTRAINT uq_owner_alert UNIQUE (user_id, kind, ref)
);
CREATE INDEX IF NOT EXISTS idx_owner_alerts_open ON public.owner_alerts(user_id) WHERE resolved_at IS NULL;
CREATE INDEX IF NOT EXISTS idx_owner_alerts_recent ON public.owner_alerts(user_id, last_seen_at DESC);

-- Abre o alerta, ou atualiza o que já está aberto. Se ele tinha fechado e o
-- problema voltou, reabre do zero (conta o tempo de novo e avisa de novo).
CREATE OR REPLACE FUNCTION public.owner_alert_open(p_user UUID, p_kind TEXT, p_ref TEXT, p_title TEXT, p_detail TEXT)
RETURNS public.owner_alerts
LANGUAGE sql
SECURITY INVOKER
SET search_path = public
AS $$
    INSERT INTO public.owner_alerts AS a (user_id, kind, ref, title, detail)
    VALUES (p_user, p_kind, COALESCE(p_ref, ''), p_title, p_detail)
    ON CONFLICT (user_id, kind, ref) DO UPDATE SET
        title = EXCLUDED.title,
        detail = EXCLUDED.detail,
        last_seen_at = now(),
        first_seen_at = CASE WHEN a.resolved_at IS NOT NULL THEN now() ELSE a.first_seen_at END,
        alerted_at = CASE WHEN a.resolved_at IS NOT NULL THEN NULL ELSE a.alerted_at END,
        resolved_at = NULL
    RETURNING a.*;
$$;
REVOKE ALL ON FUNCTION public.owner_alert_open(UUID, TEXT, TEXT, TEXT, TEXT) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.owner_alert_open(UUID, TEXT, TEXT, TEXT, TEXT) FROM anon, authenticated;
GRANT EXECUTE ON FUNCTION public.owner_alert_open(UUID, TEXT, TEXT, TEXT, TEXT) TO service_role;

ALTER TABLE public.owner_watch_settings ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.owner_alerts ENABLE ROW LEVEL SECURITY;

DO $$
BEGIN
    IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE tablename = 'owner_watch_settings' AND policyname = 'Owner reads own watch settings') THEN
        CREATE POLICY "Owner reads own watch settings" ON public.owner_watch_settings FOR SELECT USING (user_id = auth.uid());
    END IF;
    IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE tablename = 'owner_alerts' AND policyname = 'Owner reads own alerts') THEN
        CREATE POLICY "Owner reads own alerts" ON public.owner_alerts FOR SELECT USING (user_id = auth.uid());
    END IF;
END $$;

-- Reversão:
--   DROP FUNCTION IF EXISTS public.owner_alert_open(UUID, TEXT, TEXT, TEXT, TEXT);
--   DROP TABLE IF EXISTS public.owner_alerts;
--   DROP TABLE IF EXISTS public.owner_watch_settings;

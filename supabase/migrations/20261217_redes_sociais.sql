-- Redes sociais: Instagram conectado e posts agendados (17/12/2026)
-- O token do Instagram fica criptografado (ENCRYPTION_KEY) e nunca sai do servidor:
-- social_accounts não tem política de leitura para o navegador.
--
-- Desfazer (rollback):
--   drop table if exists public.social_posts;
--   drop table if exists public.social_accounts;
--   delete from storage.buckets where id = 'social-media';  -- só se estiver vazio

create table if not exists public.social_accounts (
    id uuid primary key default gen_random_uuid(),
    user_id uuid not null references public.profiles(id) on delete cascade,
    platform text not null default 'instagram' check (platform in ('instagram')),
    external_id text not null,                 -- id da conta no Instagram
    username text,
    picture_url text,
    access_token_enc text not null,            -- criptografado
    token_expires_at timestamptz,
    token_refreshed_at timestamptz not null default now(),
    status text not null default 'conectado' check (status in ('conectado','desconectado','erro')),
    last_error text,
    created_at timestamptz not null default now(),
    updated_at timestamptz not null default now(),
    unique (user_id, platform, external_id)
);
create index if not exists social_accounts_user_idx on public.social_accounts (user_id);
alter table public.social_accounts enable row level security;
-- Sem política: só o servidor (chave de serviço) lê. O token nunca vai para o navegador.

create table if not exists public.social_posts (
    id uuid primary key default gen_random_uuid(),
    user_id uuid not null references public.profiles(id) on delete cascade,
    account_id uuid not null references public.social_accounts(id) on delete cascade,
    media_type text not null check (media_type in ('IMAGE','CAROUSEL','REELS')),
    media_urls jsonb not null default '[]'::jsonb,
    caption text not null default '',
    scheduled_at timestamptz not null default now(),
    status text not null default 'agendado' check (status in ('agendado','publicando','publicado','erro','cancelado')),
    container_id text,                         -- "rascunho" criado no Instagram antes de publicar
    child_ids jsonb not null default '[]'::jsonb,
    locked_until timestamptz,
    attempts integer not null default 0,
    media_id text,                             -- id do post publicado
    permalink text,
    error text,
    published_at timestamptz,
    created_at timestamptz not null default now(),
    updated_at timestamptz not null default now()
);
create index if not exists social_posts_due_idx on public.social_posts (status, scheduled_at);
create index if not exists social_posts_user_idx on public.social_posts (user_id, scheduled_at desc);
create index if not exists social_posts_account_idx on public.social_posts (account_id);
alter table public.social_posts enable row level security;
drop policy if exists "social_posts: dono lê o seu" on public.social_posts;
create policy "social_posts: dono lê o seu" on public.social_posts for select to authenticated using ((select auth.uid()) = user_id);

-- Fotos e vídeos dos posts: o Instagram baixa por um link público.
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('social-media', 'social-media', true, 104857600, array['image/jpeg','video/mp4','video/quicktime'])
on conflict (id) do nothing;

-- LGPD parte 2: fecha a pasta chat-media (áudios e fotos das conversas).
-- Aplicar SÓ depois de publicar o código que abre os arquivos por /api/media e por link temporário.
-- Os endereços antigos guardados nas mensagens continuam iguais; só deixam de abrir sem login.

update storage.buckets set public = false where id = 'chat-media';

drop policy if exists "chat-media: leitura publica" on storage.objects;

create policy "chat-media: dono pode ler" on storage.objects
    for select to authenticated
    using (bucket_id = 'chat-media' and (storage.foldername(name))[1] = (auth.uid())::text);

-- Para desfazer (reabrir como era):
--   update storage.buckets set public = true where id = 'chat-media';
--   drop policy if exists "chat-media: dono pode ler" on storage.objects;
--   create policy "chat-media: leitura publica" on storage.objects for select to public using (bucket_id = 'chat-media');

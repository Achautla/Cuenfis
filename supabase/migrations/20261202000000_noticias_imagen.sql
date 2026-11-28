-- Imagen de referencia de cada noticia (la que manda el medio en su RSS). Solo https.
alter table public.noticias add column if not exists imagen text;
alter table public.noticias drop constraint if exists noticias_imagen_https;
alter table public.noticias add constraint noticias_imagen_https check (imagen is null or (imagen ~ '^https://' and char_length(imagen) <= 600));

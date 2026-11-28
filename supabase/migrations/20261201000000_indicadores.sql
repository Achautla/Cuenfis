-- Indicadores económicos oficiales (Banxico): CETES a 28 días e inflación anual. Idempotente.
-- Requiere la migración de noticias automáticas (tabla ajustes_servidor, pg_cron y pg_net)
-- y la función indicadores-banxico desplegada con el secreto BANXICO_TOKEN.

create table if not exists public.indicadores (
  serie text primary key,
  valor numeric not null,
  fecha date not null,
  titulo text,
  fuente text,
  actualizado timestamptz not null default now()
);
alter table public.indicadores enable row level security;
-- Son datos públicos: cualquiera los lee, solo el servidor los escribe
drop policy if exists "indicadores_leer" on public.indicadores;
create policy "indicadores_leer" on public.indicadores for select to anon, authenticated using (true);
revoke insert, update, delete on public.indicadores from anon, authenticated;

insert into public.ajustes_servidor (clave, valor)
values ('indicadores_cron', replace(gen_random_uuid()::text || gen_random_uuid()::text, '-', ''))
on conflict (clave) do nothing;

-- Una vez al día, 13:05 UTC (7:05 de la mañana en el centro de México)
select cron.unschedule(jobid) from cron.job where jobname = 'indicadores-banxico';
select cron.schedule('indicadores-banxico', '5 13 * * *', $job$
  select net.http_post(
    url := 'https://wrupizvgedpszankbsyu.supabase.co/functions/v1/indicadores-banxico',
    headers := jsonb_build_object('Content-Type', 'application/json',
      'x-cuenfis-cron', (select valor from public.ajustes_servidor where clave = 'indicadores_cron')),
    body := '{}'::jsonb,
    timeout_milliseconds := 60000
  );
$job$);

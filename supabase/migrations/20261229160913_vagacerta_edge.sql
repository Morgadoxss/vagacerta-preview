-- =====================================================================
-- VagaCerta — tabelas e agendamento das Edge Functions
-- =====================================================================
-- Schema real do VagaCerta (conferido no código em 29/12/2026):
-- NÃO existem tabelas profiles/candidaturas/alertas. Tudo de cada
-- usuário (currículo, adaptações, cartas, candidaturas, vagas
-- salvas e alertas) mora num único JSON: payload de
-- public.vagacerta_user_data, uma linha por usuário. Login é o
-- Supabase Auth. Se o SQL Editor acusar uma tabela dessas como
-- inexistente, o SQL colado não é este arquivo.
--
-- O que esta migration faz:
--   0. Garante public.vagacerta_user_data (cria se não existir) com
--      RLS: cada usuário só lê/escreve a própria linha.
--   1. Cria 3 tabelas de apoio (uso de IA, antiduplicação de alertas
--      e registro de execuções), todas com RLS ligada e SEM policy
--      pública: só as Edge Functions (secret key) acessam. Usuário
--      logado e visitante não leem nem escrevem nelas.
--   2. Cria a função vagacerta_consume_usage (incremento atômico dos
--      limites diários), executável só pela secret key.
--   3. Habilita pg_cron + pg_net e agenda a verificação diária de
--      alertas às 11:17 UTC (08:17 em São Paulo).
--
-- PASSOS MANUAIS ANTES DE RODAR (valores só no painel, nunca no repo):
--   a) Crie os secrets das funções (Edge Functions > Secrets):
--      GEMINI_API_KEY, SENDGRID_API_KEY, ALERTS_FROM_EMAIL,
--      ADMIN_EMAIL e ALERTS_CRON_SECRET (texto aleatório longo).
--   b) Guarde no Vault (SQL Editor) a URL do projeto e o MESMO valor
--      de ALERTS_CRON_SECRET — comandos comentados no fim deste
--      arquivo, com placeholders para você trocar pelos valores reais
--      só na hora de rodar no painel.
--   c) Publique as funções (CLI ou painel) — ver supabase/README.md.
--
-- A migration é idempotente onde dá: rodar de novo não duplica
-- tabelas nem o agendamento.
-- =====================================================================


-- ---------------------------------------------------------------------
-- 0) Dados de cada usuário: uma linha por conta, tudo num JSON.
--    payload = { resume, adaptedResumes, coverLetters, applications,
--                savedJobs, alerts, aiSettings: { model } }
--    (a chave pessoal do Gemini NUNCA entra no payload — o frontend
--    remove antes de gravar). O frontend lê/grava com upsert em
--    user_id; as Edge Functions leem com a secret key.
-- ---------------------------------------------------------------------
create table if not exists public.vagacerta_user_data (
  user_id uuid primary key,
  payload jsonb not null default '{}'::jsonb,
  updated_at timestamptz not null default now()
);

-- Se a tabela já existia (é o caso no projeto atual), garante as
-- colunas que o código usa, sem tocar nos dados.
alter table public.vagacerta_user_data
  add column if not exists payload jsonb not null default '{}'::jsonb;
alter table public.vagacerta_user_data
  add column if not exists updated_at timestamptz not null default now();

comment on table public.vagacerta_user_data is
  'Dados de cada usuário do VagaCerta num único JSON (currículo, adaptações, cartas, candidaturas, vagas salvas, alertas). RLS: cada um só acessa a própria linha.';

alter table public.vagacerta_user_data enable row level security;

-- Visitante (anon) não acessa nada; usuário logado só a própria linha.
revoke all on public.vagacerta_user_data from anon;
grant select, insert, update, delete on public.vagacerta_user_data to authenticated;

drop policy if exists vagacerta_user_data_select_own on public.vagacerta_user_data;
create policy vagacerta_user_data_select_own
  on public.vagacerta_user_data
  for select to authenticated
  using (auth.uid() = user_id);

drop policy if exists vagacerta_user_data_insert_own on public.vagacerta_user_data;
create policy vagacerta_user_data_insert_own
  on public.vagacerta_user_data
  for insert to authenticated
  with check (auth.uid() = user_id);

drop policy if exists vagacerta_user_data_update_own on public.vagacerta_user_data;
create policy vagacerta_user_data_update_own
  on public.vagacerta_user_data
  for update to authenticated
  using (auth.uid() = user_id)
  with check (auth.uid() = user_id);

drop policy if exists vagacerta_user_data_delete_own on public.vagacerta_user_data;
create policy vagacerta_user_data_delete_own
  on public.vagacerta_user_data
  for delete to authenticated
  using (auth.uid() = user_id);

-- ---------------------------------------------------------------------
-- 1) Uso diário (limites anti-abuso da chave automática do Gemini e
--    das buscas de vagas). Contador genérico por janela: identity é
--    o id do usuário ou 'global' (teto de todo mundo), bucket é o
--    tipo de uso ('ai' | 'test-key' | 'job-search') e window_start é
--    o início da janela (dia UTC).
-- ---------------------------------------------------------------------
create table if not exists public.vagacerta_ai_usage (
  identity text not null,
  bucket text not null,
  window_start timestamptz not null,
  count integer not null default 0,
  primary key (identity, bucket, window_start)
);

comment on table public.vagacerta_ai_usage is
  'Contadores de uso por janela (identidade = usuário ou global, bucket = tipo de uso). Só as Edge Functions acessam.';

-- ---------------------------------------------------------------------
-- 2) Antiduplicação dos alertas: cada (usuário, alerta, vaga) só é
--    avisada uma vez. job_key é estável entre dias (fonte + id
--    externo ou hash da URL), gerado pela função de alertas.
-- ---------------------------------------------------------------------
create table if not exists public.vagacerta_alert_notified (
  user_id uuid not null,
  alert_id text not null,
  job_key text not null,
  notified_at timestamptz not null default now(),
  primary key (user_id, alert_id, job_key)
);

comment on table public.vagacerta_alert_notified is
  'Vagas já avisadas por e-mail, para o mesmo alerta nunca repetir a mesma vaga. Só as Edge Functions acessam.';

-- ---------------------------------------------------------------------
-- 3) Registro das execuções de alertas (agendadas e manuais), com as
--    contagens de cada uma. Quem impede e-mail repetido entre
--    execuções é o antiduplicação acima.
-- ---------------------------------------------------------------------
create table if not exists public.vagacerta_alert_runs (
  id bigint generated always as identity primary key,
  started_at timestamptz not null default now(),
  finished_at timestamptz,
  users_scanned integer not null default 0,
  alerts_checked integer not null default 0,
  emails_sent integer not null default 0,
  jobs_found integer not null default 0,
  -- jsonb (lista de {code, count}), igual à tabela real do projeto:
  -- o código grava errors como lista, nunca número solto.
  errors jsonb not null default '[]'::jsonb
);

comment on table public.vagacerta_alert_runs is
  'Uma linha por execução de alertas, com as contagens. Só as Edge Functions acessam.';

-- ---------------------------------------------------------------------
-- RLS ligada e NENHUMA policy: anon e authenticated não acessam.
-- A secret key das Edge Functions ignora RLS, então elas funcionam.
-- Os revokes abaixo são cinto e suspensório.
-- ---------------------------------------------------------------------
alter table public.vagacerta_ai_usage enable row level security;
alter table public.vagacerta_alert_notified enable row level security;
alter table public.vagacerta_alert_runs enable row level security;

revoke all on public.vagacerta_ai_usage from anon, authenticated;
revoke all on public.vagacerta_alert_notified from anon, authenticated;
revoke all on public.vagacerta_alert_runs from anon, authenticated;

-- A secret key (service_role) ignora RLS, mas ainda precisa de
-- privilégio de tabela. Se as tabelas nasceram de outro SQL sem
-- grant, insert/select direto das funções falha com 42501 mesmo com
-- RLS ignorada — garante aqui, idempotente.
grant all on public.vagacerta_user_data to service_role;
grant all on public.vagacerta_ai_usage to service_role;
grant all on public.vagacerta_alert_notified to service_role;
grant all on public.vagacerta_alert_runs to service_role;

-- Se vagacerta_alert_runs já existia com errors integer (versão
-- anterior desta migration), converte para jsonb: o código grava
-- lista de {code, count}. Se já é jsonb, não faz nada.
do $$
begin
  if exists (
    select 1 from information_schema.columns
    where table_schema = 'public'
      and table_name = 'vagacerta_alert_runs'
      and column_name = 'errors'
      and data_type <> 'jsonb'
  ) then
    alter table public.vagacerta_alert_runs
      alter column errors drop default;
    alter table public.vagacerta_alert_runs
      alter column errors type jsonb
      using case
        when errors is null or errors = 0 then '[]'::jsonb
        else jsonb_build_array(jsonb_build_object('code', 'LEGACY', 'count', errors))
      end;
    alter table public.vagacerta_alert_runs
      alter column errors set default '[]'::jsonb;
  end if;
end $$;

-- ---------------------------------------------------------------------
-- Incremento atômico de um contador de uso.
--   p_identity: id do usuário ou 'global'
--   p_bucket: 'ai' | 'test-key' | 'job-search'
--   p_window_seconds: tamanho da janela (86400 = 1 dia)
--   p_limit: teto da janela
-- Devolve se pode usar, quanto já usou na janela, o teto e quando a
-- janela renova. Quando bloqueia, NÃO incrementa.
-- ---------------------------------------------------------------------
create or replace function public.vagacerta_consume_usage(
  p_identity text,
  p_bucket text,
  p_window_seconds integer,
  p_limit integer
)
returns table (
  allowed boolean,
  used_count integer,
  usage_limit integer,
  resets_at timestamptz
)
language plpgsql
security definer
set search_path = public
as $$
declare
  v_window_start timestamptz :=
    date_trunc('day', now() at time zone 'utc') at time zone 'utc';
  v_count integer;
begin
  insert into public.vagacerta_ai_usage (identity, bucket, window_start, count)
  values (p_identity, p_bucket, v_window_start, 0)
  on conflict (identity, bucket, window_start) do nothing;

  select count into v_count
    from public.vagacerta_ai_usage
   where identity = p_identity
     and bucket = p_bucket
     and window_start = v_window_start
     for update;

  if v_count >= p_limit then
    return query select false, v_count, p_limit,
      v_window_start + make_interval(secs => p_window_seconds);
    return;
  end if;

  update public.vagacerta_ai_usage
     set count = count + 1
   where identity = p_identity
     and bucket = p_bucket
     and window_start = v_window_start;

  return query select true, v_count + 1, p_limit,
    v_window_start + make_interval(secs => p_window_seconds);
end;
$$;

comment on function public.vagacerta_consume_usage(text, text, integer, integer) is
  'Reserva 1 uso de um teto por janela (identidade/bucket) de forma atômica. Só a secret key executa.';

-- Só a secret key (service_role) pode executar: usuário logado não
-- pode zerar nem inflar o próprio contador chamando a função direto.
revoke all on function public.vagacerta_consume_usage(text, text, integer, integer)
  from public, anon, authenticated;
grant execute on function public.vagacerta_consume_usage(text, text, integer, integer)
  to service_role;

-- Remove uma eventual sobrecarga antiga com outra assinatura, para
-- a chamada das funções nunca cair na versão errada.
drop function if exists public.vagacerta_consume_usage(uuid, text, integer, integer);

-- ---------------------------------------------------------------------
-- Agendamento diário dos alertas (pg_cron + pg_net).
-- 11:17 UTC = 08:17 em São Paulo (minuto quebrado de propósito, para
-- não cair no pico do minuto cheio). O pg_net é assíncrono: enfileira
-- a chamada e a resposta fica em net._http_response para conferir.
--
-- A URL do projeto e o segredo do cron vêm do Vault — nunca escritos
-- aqui, porque o comando do job fica legível em cron.job. Crie os
-- dois segredos no Vault ANTES de rodar esta parte (comandos
-- comentados no fim do arquivo). Se os segredos ainda não existirem,
-- o job é criado mesmo assim e a chamada diária falha até eles
-- existirem — crie os segredos e confira no dia seguinte.
-- ---------------------------------------------------------------------
create extension if not exists pg_cron;
create extension if not exists pg_net;

-- Remove um agendamento anterior com o mesmo nome (idempotência).
select cron.unschedule(jobname)
from cron.job
where jobname in ('vagacerta-alertas-diarios', 'vagacerta-alerts');

select cron.schedule(
  'vagacerta-alertas-diarios',
  '17 11 * * *',
  $$
  select net.http_post(
    url := (select decrypted_secret from vault.decrypted_secrets
             where name = 'vagacerta_project_url')
           || '/functions/v1/alerts-run',
    headers := jsonb_build_object(
      'Content-Type', 'application/json',
      'x-cron-secret', (select decrypted_secret from vault.decrypted_secrets
                         where name = 'vagacerta_alerts_cron_secret')
    ),
    body := '{"scope":"scheduled"}'::jsonb,
    timeout_milliseconds := 120000
  );
  $$
);

-- =====================================================================
-- PASSOS MANUAIS (rodar uma vez no SQL Editor, trocando os
-- placeholders pelos valores reais — NÃO salvar os valores no repo):
--
-- 1) URL do projeto no Vault (sem barra no fim):
--      select vault.create_secret(
--        'https://SEU-PROJETO.supabase.co',  -- <-- trocar
--        'vagacerta_project_url'
--      );
--
-- 2) Segredo do cron no Vault — o MESMO valor do secret
--    ALERTS_CRON_SECRET das Edge Functions:
--      select vault.create_secret(
--        'COLE-AQUI-O-MESMO-VALOR-DE-ALERTS_CRON_SECRET',  -- <-- trocar
--        'vagacerta_alerts_cron_secret'
--      );
--
--    Se precisar trocar um valor depois, use vault.update_secret com
--    o id do segredo (select id, name from vault.secrets;).
--
-- 3) Conferir o agendamento e as últimas execuções:
--      select jobname, schedule, active from cron.job;
--      select * from cron.job_run_details
--       order by start_time desc limit 5;
--      select status_code, created from net._http_response
--       order by created desc limit 5;
--      select * from public.vagacerta_alert_runs
--       order by started_at desc limit 5;
--
-- 4) Rodar de novo no mesmo dia é seguro: o antiduplicação por vaga
--    impede e-mail repetido. Use o botão do site (alertas >
--    verificar) ou aguarde a próxima execução agendada.
-- =====================================================================

-- 5) Diagnóstico (só se algum erro citar tabela que não existe, ex.
--    "relation public.candidaturas does not exist"): este arquivo
--    não referencia nenhuma tabela além das vagacerta_* acima. Para
--    achar um objeto antigo no banco que referencie algo assim:
--      select schemaname, viewname from pg_views
--       where definition ilike '%candidaturas%';
--      select event_object_table, trigger_name
--        from information_schema.triggers
--       where trigger_schema = 'public';
--      select table_name from information_schema.tables
--       where table_schema = 'public' order by 1;
-- =====================================================================

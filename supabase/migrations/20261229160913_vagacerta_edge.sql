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
--    das buscas de vagas). Uma linha por usuário/dia.
-- ---------------------------------------------------------------------
create table if not exists public.vagacerta_ai_usage (
  user_id uuid not null,
  day date not null default (now() at time zone 'utc')::date,
  server_key_calls integer not null default 0,
  test_key_calls integer not null default 0,
  job_search_calls integer not null default 0,
  updated_at timestamptz not null default now(),
  primary key (user_id, day)
);

comment on table public.vagacerta_ai_usage is
  'Contadores diários por usuário: IA com a chave do servidor, testes de chave e buscas de vagas. Só as Edge Functions acessam.';

-- ---------------------------------------------------------------------
-- 2) Antiduplicação dos alertas: cada (usuário, alerta, vaga) só é
--    avisada uma vez. job_id é estável entre dias (fonte + id externo
--    ou hash da URL), gerado pela função de alertas.
-- ---------------------------------------------------------------------
create table if not exists public.vagacerta_alert_notified (
  user_id uuid not null,
  alert_id text not null,
  job_id text not null,
  notified_at timestamptz not null default now(),
  primary key (user_id, alert_id, job_id)
);

comment on table public.vagacerta_alert_notified is
  'Vagas já avisadas por e-mail, para o mesmo alerta nunca repetir a mesma vaga. Só as Edge Functions acessam.';

-- ---------------------------------------------------------------------
-- 3) Registro/trava das execuções de alertas. A execução agendada
--    insere a linha do dia (scope = ''scheduled'') antes de começar:
--    se o cron disparar duas vezes, a segunda não envia nada.
--    Execuções manuais usam scope próprio e não bloqueiam o cron.
-- ---------------------------------------------------------------------
create table if not exists public.vagacerta_alert_runs (
  run_date date not null,
  scope text not null,
  started_at timestamptz not null default now(),
  finished_at timestamptz,
  stats jsonb,
  primary key (run_date, scope)
);

comment on table public.vagacerta_alert_runs is
  'Uma linha por execução de alertas (agendada ou manual), com as contagens. Só as Edge Functions acessam.';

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

-- ---------------------------------------------------------------------
-- Incremento atômico dos limites diários.
--   p_kind: 'ai' | 'test-key' | 'job-search'
--   p_user_limit: teto do usuário/dia
--   p_global_limit: teto de todos/dia (null = sem teto global)
-- Devolve se pode usar e as contagens depois da reserva. Quando
-- bloqueia, NÃO incrementa. A trava consultiva por dia evita que duas
-- chamadas paralelas furem o teto global ao mesmo tempo.
-- ---------------------------------------------------------------------
create or replace function public.vagacerta_consume_usage(
  p_user_id uuid,
  p_kind text,
  p_user_limit integer,
  p_global_limit integer default null
)
returns table (
  allowed boolean,
  blocked_by text,
  user_calls integer,
  global_calls integer
)
language plpgsql
security definer
set search_path = public
as $$
declare
  v_day date := (now() at time zone 'utc')::date;
  v_user_calls integer;
  v_global_calls integer;
begin
  if p_kind not in ('ai', 'test-key', 'job-search') then
    raise exception 'Tipo de uso desconhecido: %', p_kind;
  end if;

  -- Uma execução por vez para o dia (trava liberada no fim da transação).
  perform pg_advisory_xact_lock(hashtext('vagacerta_usage_' || v_day::text));

  insert into public.vagacerta_ai_usage (user_id, day)
  values (p_user_id, v_day)
  on conflict (user_id, day) do nothing;

  select case p_kind
           when 'ai' then server_key_calls
           when 'test-key' then test_key_calls
           else job_search_calls
         end
    into v_user_calls
    from public.vagacerta_ai_usage
   where user_id = p_user_id and day = v_day
     for update;

  select coalesce(sum(
           case p_kind
             when 'ai' then server_key_calls
             when 'test-key' then test_key_calls
             else job_search_calls
           end
         ), 0)
    into v_global_calls
    from public.vagacerta_ai_usage
   where day = v_day;

  if v_user_calls >= p_user_limit then
    return query select false, 'user'::text, v_user_calls, v_global_calls;
    return;
  end if;

  if p_global_limit is not null and v_global_calls >= p_global_limit then
    return query select false, 'global'::text, v_user_calls, v_global_calls;
    return;
  end if;

  update public.vagacerta_ai_usage
     set server_key_calls = server_key_calls + (case when p_kind = 'ai' then 1 else 0 end),
         test_key_calls = test_key_calls + (case when p_kind = 'test-key' then 1 else 0 end),
         job_search_calls = job_search_calls + (case when p_kind = 'job-search' then 1 else 0 end),
         updated_at = now()
   where user_id = p_user_id and day = v_day;

  return query select true, null::text, v_user_calls + 1, v_global_calls + 1;
end;
$$;

comment on function public.vagacerta_consume_usage(uuid, text, integer, integer) is
  'Reserva 1 uso do limite diário (IA/teste de chave/busca) de forma atômica. Só a secret key executa.';

-- Só a secret key (service_role) pode executar: usuário logado não
-- pode zerar nem inflar o próprio contador chamando a função direto.
revoke all on function public.vagacerta_consume_usage(uuid, text, integer, integer)
  from public, anon, authenticated;
grant execute on function public.vagacerta_consume_usage(uuid, text, integer, integer)
  to service_role;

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
select cron.unschedule('vagacerta-alertas-diarios')
where exists (
  select 1 from cron.job where jobname = 'vagacerta-alertas-diarios'
);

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
-- 4) Se uma execução agendada morrer no meio e você quiser rodar de
--    novo no mesmo dia, apague a trava do dia e chame a função pelo
--    botão do painel (alertas > verificar todos) ou aguarde o dia
--    seguinte:
--      delete from public.vagacerta_alert_runs
--       where scope = 'scheduled' and run_date = current_date;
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

# VagaCerta no Supabase — Edge Functions

As funções que substituem o servidor antigo (Render):

| Função | O que faz | Quem chama |
|---|---|---|
| `ai` | IA automática (currículo, análise, adaptação, carta, testar chave) | usuário logado |
| `jobs` | Busca de vagas nos portais, detalhes e ler link de vaga | usuário logado |
| `admin` | Painel do dono (só metadados e contagens) | só o dono |
| `alerts-check` | Verificar alertas agora (próprios ou todos) | usuário logado / dono |
| `alerts-run` | Verificação diária agendada dos alertas | cron interno |

Sem as funções publicadas, o site continua funcionando no Modo Local /
chave pessoal — elas entram sem quebrar nada. **Nenhum valor de
segredo vai para o repositório nem para o chat**: cada valor é colado
direto no painel indicado abaixo.

Tempo estimado na primeira vez: 30–60 minutos.

## Passo 1 — Secrets das funções

No painel do Supabase: **Edge Functions → Secrets** (ou
**Project Settings → Edge Functions**). Crie:

| Nome | Valor |
|---|---|
| `GEMINI_API_KEY` | Sua chave do Gemini (a que estava no Render, ou uma nova) |
| `GEMINI_MODEL` | Opcional. Sem ele, o padrão é `gemini-4-hydrogen` |
| `SENDGRID_API_KEY` | Chave do SendGrid com permissão só **Mail Send** |
| `ALERTS_FROM_EMAIL` | Remetente verificado no SendGrid (Single Sender) |
| `ADMIN_EMAIL` | Seu e-mail de dono da conta |
| `ALERTS_CRON_SECRET` | Texto aleatório longo (gere no gerenciador de senhas). Guarde: o mesmo valor vai no Vault no Passo 2 |
| `ALERTS_MAX_EMAILS_PER_RUN` | Opcional. Teto de e-mails por execução de alertas (padrão 10) |

Não crie secret para `SUPABASE_URL` nem para as chaves do Supabase:
elas já são injetadas automaticamente no ambiente das funções, e a
secret key nunca sai de lá.

## Passo 2 — Banco: migration + Vault

1. **SQL Editor** do Supabase → cole o conteúdo **inteiro** de
   `supabase/migrations/20261229160913_vagacerta_edge.sql` → **Run**.
   Isso garante a tabela `vagacerta_user_data` (onde mora tudo de
   cada usuário, num JSON por conta — não existem tabelas
   `profiles`/`candidaturas`/`alertas`; se o erro citar uma dessas,
   o SQL colado não é este arquivo), cria as 3 tabelas de apoio, a
   função de limites diários e o agendamento diário (11:17 UTC =
   08:17 em São Paulo).
2. Ainda no SQL Editor, crie os dois segredos do Vault (os comandos
   estão comentados no fim da migration, com placeholders):
   - `vagacerta_project_url` = `https://SEU-PROJETO.supabase.co`
     (a URL do seu projeto, sem barra no fim);
   - `vagacerta_alerts_cron_secret` = o **mesmo** valor do secret
     `ALERTS_CRON_SECRET` do Passo 1.
3. Confira o agendamento:
   ```sql
   select jobname, schedule, active from cron.job;
   ```

Rodar a migration de novo não duplica tabelas nem o agendamento.

## Passo 3 — Publicar as funções

O deploy é pelo **GitHub Actions**, com o workflow
`.github/workflows/deploy-supabase-functions.yml`. As funções
compartilham a pasta `_shared`, que o editor do painel do Supabase
não resolve — por isso nada de colar código função por função no
painel.

1. Gere um token de acesso no Supabase: painel → **Account →
   Access Tokens** → **Generate new token**.
2. No GitHub, no repositório: **Settings → Secrets and variables →
   Actions → New repository secret**. Nome: `SUPABASE_ACCESS_TOKEN`.
   Valor: o token gerado. Ele fica só lá — nunca no código nem no
   chat.
3. Rode o workflow: aba **Actions** → **Deploy Supabase Edge
   Functions** → **Run workflow**.

Daí em diante, todo push na `main` que altere
`supabase/functions/**` republica as cinco funções sozinho; o botão
**Run workflow** serve para republicar sem mudar código.

O `supabase/config.toml` já diz qual função exige JWT
(`alerts-run` é a única sem, porque quem chama é o cron com segredo
próprio), e o deploy respeita isso. Confira no painel, em cada
função, se **Verify JWT** ficou ligado nas quatro primeiras e
desligado na `alerts-run`.

### Via CLI local (alternativa)

Instale a [Supabase CLI](https://supabase.com/docs/guides/cli), depois,
na raiz do projeto:

```bash
supabase login
supabase link --project-ref SEU-PROJETO
supabase functions deploy ai jobs admin alerts-check alerts-run --yes
```

## Passo 4 — Auth: URLs e e-mail

**Authentication → URL Configuration**:

- **Site URL**: `https://morgadoxss.github.io/vagacerta-preview/`
- **Redirect URLs**: inclua
  `https://morgadoxss.github.io/vagacerta-preview/**` e, para
  desenvolvimento, `http://localhost:5173/**`.

**E-mail do Auth**: confira em **Authentication → SMTP Settings** se o
SMTP personalizado está ativo (remetente seu). Sem ele, o Supabase só
manda 2 e-mails/hora e só para membros da organização — cadastro e
reset de senha do público não funcionam. Com SMTP personalizado, o
limite inicial é 30 e-mails/hora (ajustável em
**Authentication → Rate Limits**).

## Passo 5 — Teste de fumaça

1. Entre no site com sua conta, **sem** chave pessoal configurada, e
   adapte um currículo: tem que vir com IA (não Modo Local).
2. Busque vagas logado: os portais brasileiros (Gupy, LinkedIn,
   InfoJobs, Catho, Vagas.com, Empregos.com) aparecem no status das
   fontes.
3. Abra o painel do dono com sua conta: lista usuários e contagens.
   Com outra conta, o painel não abre (403).
4. Crie um alerta para você e toque em verificar: o e-mail chega uma
   vez; verificar de novo não repete as mesmas vagas.
5. No dia seguinte, confira a execução agendada:
   ```sql
   select * from public.vagacerta_alert_runs
    order by started_at desc limit 5;
   select status_code, created from net._http_response
    order by created desc limit 5;
   ```

## Limites que protegem sua chave e seu bolso

- IA com a chave automática: **30 operações/usuário/dia** e teto
  global de **300/dia**. Quem configura a própria chave usa a própria
  cota e não entra nesses tetos.
- Testar a chave automática: 5/usuário/dia. Buscas: 60/usuário/dia.
- Alertas: 5 vagas por alerta, 1 e-mail por usuário por execução,
  teto de e-mails por execução (Passo 1).

## Avisos honestos

- **SendGrid**: não há plano grátis permanente; o trial é de 60 dias
  com 100 e-mails/dia somando tudo (alertas + SMTP do Auth, se usar o
  SendGrid nele). Quando o trial acabar, os alertas param até trocar
  de provedor — a troca é isolada em `functions/_shared/email.ts`.
  Decida o provedor seguinte antes do fim do trial.
- **Pausa por inatividade**: projeto gratuito do Supabase pode pausar
  após ~1 semana de pouca atividade (avisa por e-mail antes; dados
  preservados; restaura com 1 clique no painel). O cron diário de
  alertas lê o banco todo dia e tende a manter o projeto acordado,
  mas não é garantia.
- **Portais de vagas**: HTML de terceiros muda sem aviso e o IP do
  Supabase pode tomar bloqueio de alguns portais. Fonte que morre
  aparece como erro no status da busca; as demais continuam.
- **Execução de alertas travada**: se a execução agendada morrer no
  meio, ela não roda de novo no mesmo dia (trava antiduplicação).
  Para liberar, apague a linha do dia (comando comentado no fim da
  migration) e verifique pelo painel.
- **Logs** das funções ficam retidos por ~1 dia no plano gratuito; o
  resumo de cada execução de alertas fica no banco
  (`vagacerta_alert_runs`).

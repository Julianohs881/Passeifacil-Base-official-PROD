# LOG DE TABELAS - Supabase

**Projeto:** Passei Fácil  
**URL:** https://gshegbecgsalstsebqjq.supabase.co  
**Data:** 11/06/2026  
**Observação:** Apenas leitura — nada foi alterado.

---

## Schema: `public`

### 1. profiles
**Responsável:** Armazenar os perfis dos usuários autenticados (dados de assinatura, plano, áreas de interesse, etc.).
| Coluna | Tipo |
|---|---|
| id | UUID (PK, auth.users) |
| name | VARCHAR |
| plan | VARCHAR |
| has_access | BOOLEAN |
| stripe_customer_id | VARCHAR |
| subscription_id | VARCHAR |
| subscription_status | VARCHAR |
| subscription_end_date | TIMESTAMPTZ |
| interest_areas | UUID[] |
| interest_subareas | UUID[] |
| ai_questions_created | INTEGER |
| avatar_url | TEXT |
| manual_access | BOOLEAN |
| created_at | TIMESTAMPTZ |
| updated_at | TIMESTAMPTZ |
**RLS:** Sim (próprio usuário gerencia seu perfil)  
**Registros:** 747

---

### 2. quizzes
**Responsável:** Armazenar os quizzes/provas criados pelos usuários — título, curso, faculdade, visibilidade, área de interesse.
| Coluna | Tipo |
|---|---|
| id | UUID (PK) |
| user_id | UUID (auth.users) |
| title | VARCHAR |
| color | VARCHAR |
| area_of_interest | UUID (interest_areas) |
| subarea_of_interest | UUID (interest_subareas) |
| description | TEXT |
| share_code | VARCHAR |
| visibility | VARCHAR |
| faculty | VARCHAR |
| course | VARCHAR |
| course_year | VARCHAR |
| access_count | INTEGER |
| created_at | TIMESTAMPTZ |
| updated_at | TIMESTAMPTZ |
**RLS:** Sim  
**Registros:** 41

---

### 3. questions
**Responsável:** Armazenar as questões individuais de cada quiz (enunciado, alternativas, índice correto, explicação, imagem).
| Coluna | Tipo |
|---|---|
| id | UUID (PK) |
| quiz_id | UUID (quizzes) |
| statement | TEXT |
| options | TEXT[] |
| correct_index | INTEGER |
| explanation | TEXT |
| image_url | TEXT |
| share_code | VARCHAR |
| created_at | TIMESTAMPTZ |
**RLS:** Sim  
**Registros:** 0 (sem questões no momento)

---

### 4. quiz_answers
**Responsável:** Registrar as respostas dos usuários às questões para fins de estatísticas (opção selecionada, acerto/erro). Garante uma resposta por usuário por questão.
| Coluna | Tipo |
|---|---|
| id | UUID (PK) |
| question_id | UUID (questions) |
| user_id | UUID (auth.users) |
| selected_option | INTEGER |
| is_correct | BOOLEAN |
| created_at | TIMESTAMPTZ |
| updated_at | TIMESTAMPTZ |
**Índices:** question_id, user_id, created_at  
**Trigger:** Atualiza updated_at automaticamente  
**RLS:** Sim  
**Registros:** 1000+ (limite da consulta)

---

### 5. comments
**Responsável:** Armazenar comentários dos usuários nas questões (discussões, dúvidas).
| Coluna | Tipo |
|---|---|
| id | UUID (PK) |
| question_id | UUID (questions) |
| user_id | UUID (auth.users) |
| content | TEXT |
| user_answer | INTEGER |
| created_at | TIMESTAMPTZ |
**RLS:** Sim  
**Registros:** 77

---

### 6. quiz_access_logs
**Responsável:** Rastrear visualizações/acessos aos quizzes (IP, user-agent) para métricas de popularidade. Atualiza o contador `access_count` na tabela quizzes via trigger.
| Coluna | Tipo |
|---|---|
| id | UUID (PK) |
| quiz_id | UUID (quizzes) |
| user_id | UUID (auth.users, nullable) |
| accessed_at | TIMESTAMPTZ |
| ip_address | INET |
| user_agent | TEXT |
**Trigger:** update_quiz_access_count (após INSERT)  
**RLS:** Sim  
**Registros:** 0

---

### 7. global_settings
**Responsável:** Armazenar configurações globais do aplicativo (chave/valor).
| Coluna | Tipo |
|---|---|
| id | UUID (PK) |
| key | VARCHAR |
| value | JSONB |
| created_at | TIMESTAMPTZ |
| updated_at | TIMESTAMPTZ |
**RLS:** Sim  
**Registros:** 0

---

### 8. interest_areas
**Responsável:** Definir as áreas de interesse/disciplinas disponíveis no sistema (ex: Nutrição, Engenharia, Medicina). Usado para categorizar quizzes e perfis.
| Coluna | Tipo |
|---|---|
| id | UUID (PK) |
| name | VARCHAR (UNIQUE) |
| description | TEXT |
| icon | VARCHAR |
| color | VARCHAR |
| is_custom | BOOLEAN |
| user_id | UUID (auth.users, para áreas customizadas) |
| created_at | TIMESTAMPTZ |
| updated_at | TIMESTAMPTZ |
**RLS:** Sim (qualquer um pode visualizar)  
**Registros:** 22

---

### 9. interest_subareas
**Responsável:** Definir as sub-áreas dentro de cada área de interesse (ex: Nutrição Animal dentro de Nutrição). Usado para categorização mais granular de quizzes e perfis.
| Coluna | Tipo |
|---|---|
| id | UUID (PK) |
| parent_area_id | UUID (interest_areas) |
| name | VARCHAR |
| description | TEXT |
| created_at | TIMESTAMPTZ |
**Índices:** parent_area_id  
**RLS:** Sim (qualquer um pode visualizar)  
**Registros:** 90

---

### 10. profiles_backup
**Responsável:** Tabela de backup dos perfis dos usuários (cópia de segurança para recuperação de dados).
| Coluna | Tipo |
|---|---|
| (mesma estrutura de profiles) |
**Registros:** 0

---

## Tabelas Referenciadas (schemas internos do Supabase)

### 11. auth.users (schema `auth`)
**Responsável:** Tabela nativa do Supabase Auth que armazena os usuários autenticados. Referenciada por chaves estrangeiras em: profiles, quizzes, quiz_answers, comments, quiz_access_logs, interest_areas.

---

## Tabelas que NÃO existem no banco (usadas apenas com dados mock/inexistentes)

As tabelas abaixo são referenciadas no código frontend, mas retornaram 404 ao serem consultadas via REST API — portanto não existem no banco ou não são acessíveis via chave anônima:

- `groups` — Grupos de estudo (apenas mock/demo)
- `group_members` — Membros de grupos (apenas mock/demo)
- `group_questions` — Questões dentro de grupos (apenas mock/demo)
- `question_comments` — Comentários em questões de grupos (apenas mock/demo)
- `deleted_quizzes` — Lixeira de quizzes deletados
- `audit_logs` — Logs de auditoria

---

## Storage Buckets

| Bucket | Finalidade |
|---|---|
| `avatars` | Imagens de avatar dos usuários |
| `question-images` | Imagens associadas às questões |

---

## Funções Edge (supabase/functions/)

| Função | Descrição |
|---|---|
| `generate-question` | Geração de questões via IA |
| `create-checkout` | Criar sessão de checkout (Stripe) |
| `create-pix` | Geração de pagamento PIX |
| `create-pix-payment` | Cria preferência de pagamento PIX no Mercado Pago |
| `customer-portal` | Portal do cliente Stripe |
| `stripe-webhook` | Webhook para eventos Stripe |
| `mercadopago-webhook` | Webhook para notificações de pagamento Mercado Pago |
| `check-expired-subscriptions` | Verifica assinaturas expiradas |
| `check-subscription` | Verifica status de uma assinatura específica |

---

## Resumo

| # | Tabela | Registros | Finalidade |
|---|---|---|---|
| 1 | profiles | 747 | Perfis e assinaturas dos usuários |
| 2 | quizzes | 41 | Quizzes/provas criados |
| 3 | questions | 0 | Questões dos quizzes |
| 4 | quiz_answers | 1000+ | Respostas dos usuários |
| 5 | comments | 77 | Comentários em questões |
| 6 | quiz_access_logs | 0 | Logs de acesso a quizzes |
| 7 | global_settings | 0 | Configurações globais |
| 8 | interest_areas | 22 | Áreas de interesse |
| 9 | interest_subareas | 90 | Sub-áreas de interesse |
| 10 | profiles_backup | 0 | Backup de perfis |

---

*Arquivo gerado em modo somente leitura — nenhuma alteração foi realizada no banco.*

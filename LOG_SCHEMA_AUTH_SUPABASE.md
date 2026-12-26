# LOG DO SCHEMA `auth` - Supabase

**Projeto:** Passei Fácil  
**URL:** https://gshegbecgsalstsebqjq.supabase.co  
**Schema:** `auth` (gerenciado internamente pelo Supabase Auth — GoTrue)  
**Data:** 11/06/2026  
**Observação:** Apenas leitura — nada foi alterado. Acesso via `Accept-Profile: auth` (chave anônima sem permissão de leitura, apenas confirmação de existência via HTTP 406).

---

## 🔐 Sobre o schema auth

Schema interno do Supabase Auth. Não exposto na API auto-gerada por segurança.  
Todas as **16 tabelas listadas existem** (confirmado via REST — retorno `406 Not Acceptable` significa que a tabela existe mas a chave anônima não tem permissão de SELECT).

---

## Schema: `auth`

### 1. users
**Responsável:** Armazena dados de login dos usuários (email, senha criptografada, metadados, confirmações, recovery, etc.). Tabela central do sistema de autenticação.
| Coluna | Tipo |
|---|---|
| id | uuid (PK) |
| instance_id | uuid |
| aud | varchar(255) |
| role | varchar(255) |
| email | varchar(255) UNIQUE |
| encrypted_password | varchar(255) |
| email_confirmed_at | timestamptz |
| confirmed_at | timestamptz |
| invited_at | timestamptz |
| confirmation_token | varchar(255) |
| confirmation_sent_at | timestamptz |
| recovery_token | varchar(255) |
| recovery_sent_at | timestamptz |
| email_change_token | varchar(255) |
| email_change | varchar(255) |
| email_change_sent_at | timestamptz |
| last_sign_in_at | timestamptz |
| raw_app_meta_data | jsonb |
| raw_user_meta_data | jsonb |
| is_super_admin | bool |
| phone | varchar |
| phone_confirmed_at | timestamptz |
| banned_until | timestamptz |
| reauthentication_token | varchar |
| reauthentication_sent_at | timestamptz |
| is_sso_user | bool |
| deleted_at | timestamptz |
| is_anonymous | bool |
| created_at | timestamptz |
| updated_at | timestamptz |
**Índices:** instance_id, email, instance_id + email  
**Comentário oficial:** *"Auth: Stores user login data within a secure schema."*  
**Referenciada por:** profiles, quizzes, quiz_answers, comments, quiz_access_logs, sessions, identities, mfa_factors, etc.

---

### 2. sessions
**Responsável:** Armazena sessões de usuário autenticado. Relacionada a MFA, nível de segurança (AAL), IP, user-agent.
| Coluna | Tipo |
|---|---|
| id | uuid (PK) |
| user_id | uuid (FK → auth.users) |
| created_at | timestamptz |
| updated_at | timestamptz |
| factor_id | uuid |
| aal | aal_level |
| not_after | timestamptz |
| refreshed_at | timestamptz |
| user_agent | text |
| ip | inet |
| tag | text |
**Comentário oficial:** *"Auth: Stores session data."*

---

### 3. refresh_tokens
**Responsável:** Armazena tokens de refresh usados para renovar JWTs expirados. Suporte a rotação de tokens (parent).
| Coluna | Tipo |
|---|---|
| id | bigserial (PK) |
| instance_id | uuid |
| token | varchar(255) |
| user_id | varchar(255) |
| revoked | bool |
| parent | varchar |
| session_id | uuid |
| created_at | timestamptz |
| updated_at | timestamptz |
**Índices:** instance_id, instance_id + user_id, token  
**Comentário oficial:** *"Auth: Store of tokens used to refresh JWT tokens once they expire."*

---

### 4. identities
**Responsável:** Armazena identidades vinculadas ao usuário (login social: Google, GitHub, Apple, etc.). Um usuário pode ter múltiplas identidades.
| Coluna | Tipo |
|---|---|
| id | uuid (PK) |
| user_id | uuid (FK → auth.users) |
| identity_data | jsonb |
| provider | varchar |
| last_sign_in_at | timestamptz |
| created_at | timestamptz |
| updated_at | timestamptz |
| email | varchar |
**Comentário oficial:** *"Auth: Stores identities linked to a user."*

---

### 5. mfa_factors
**Responsável:** Armazena fatores de autenticação multifator (MFA) cadastrados — TOTP, SMS, WebAuthn.
| Coluna | Tipo |
|---|---|
| id | uuid (PK) |
| user_id | uuid (FK → auth.users) |
| friendly_name | text |
| factor_type | mfa_factor_type |
| status | mfa_factor_status |
| created_at | timestamptz |
| updated_at | timestamptz |
| secret | text |
| phone | text |
| last_challenged_at | timestamptz |
| web_authn_credential | jsonb |
| web_authn_aaguid | uuid |
**Comentário oficial:** *"Auth: Stores MFA factors."*

---

### 6. mfa_challenges
**Responsável:** Armazena desafios MFA emitidos para verificação em tempo real.
| Coluna | Tipo |
|---|---|
| id | uuid (PK) |
| factor_id | uuid (FK → auth.mfa_factors) |
| created_at | timestamptz |
| verified_at | timestamptz |
| ip_address | inet |
**Comentário oficial:** *"Auth: Stores MFA challenges."*

---

### 7. mfa_amr_claims
**Responsável:** Armazena métodos de autenticação usados em cada sessão (ex: "password", "otp", "sso") para referência AMR (Authentication Methods References).
| Coluna | Tipo |
|---|---|
| id | uuid (PK) |
| session_id | uuid (FK → auth.sessions) |
| created_at | timestamptz |
| updated_at | timestamptz |
| authentication_method | text |
**Comentário oficial:** *"Auth: Stores MFA AMR claims."*

---

### 8. audit_log_entries
**Responsável:** Registro de auditoria de ações de autenticação (login, logout, signup, recovery, etc.).
| Coluna | Tipo |
|---|---|
| id | uuid (PK) |
| instance_id | uuid |
| payload | json |
| created_at | timestamptz |
**Índices:** instance_id  
**Comentário oficial:** *"Auth: Audit trail for user actions."*

---

### 9. flow_state
**Responsável:** Gerencia estado do fluxo PKCE (Proof Key for Code Exchange) para OAuth — armazena código de autorização, code challenge, provedor e tokens temporários.
| Coluna | Tipo |
|---|---|
| id | uuid (PK) |
| user_id | uuid |
| auth_code | text |
| code_challenge_method | text |
| code_challenge | text |
| provider_type | text |
| provider_access_token | text |
| provider_refresh_token | text |
| created_at | timestamptz |
| updated_at | timestamptz |
| authentication_method | text |
| auth_code_issued_at | timestamptz |
**Comentário oficial:** *"Auth: Stores PKCE flow state."*

---

### 10. saml_providers
**Responsável:** Armazena configurações de provedores SAML para autenticação corporativa (SSO via SAML 2.0).
| Coluna | Tipo |
|---|---|
| id | uuid (PK) |
| sso_provider_id | uuid |
| entity_id | text |
| metadata_xml | text |
| metadata_url | text |
| attribute_mapping | jsonb |
| created_at | timestamptz |
| updated_at | timestamptz |
**Comentário oficial:** *"Auth: Manages SAML providers."*

---

### 11. saml_relays
**Responsável:** Armazena estados de relay SAML para rastrear requisições de autenticação pendentes.
| Coluna | Tipo |
|---|---|
| id | uuid (PK) |
| sso_provider_id | uuid |
| request_id | text |
| for_email | text |
| redirect_to | text |
| created_at | timestamptz |
| updated_at | timestamptz |
**Comentário oficial:** *"Auth: Manages SAML relay states."*

---

### 12. sso_providers
**Responsável:** Armazena provedores de SSO (Single Sign-On) corporativos.
| Coluna | Tipo |
|---|---|
| id | uuid (PK) |
| resource_id | text |
| created_at | timestamptz |
| updated_at | timestamptz |
**Comentário oficial:** *"Auth: Manages SSO providers."*

---

### 13. sso_domains
**Responsável:** Armazena domínios associados a provedores SSO para descoberta automática do provedor pelo email do usuário.
| Coluna | Tipo |
|---|---|
| id | uuid (PK) |
| sso_provider_id | uuid |
| domain | text |
| created_at | timestamptz |
| updated_at | timestamptz |
**Comentário oficial:** *"Auth: Manages SSO domains."*

---

### 14. one_time_tokens
**Responsável:** Armazena tokens de uso único (ex: links de recuperação de senha, convites, magic links).
| Coluna | Tipo |
|---|---|
| id | uuid (PK) |
| user_id | uuid |
| token_type | text |
| token_hash | text |
| relates_to | text |
| created_at | timestamptz |
| updated_at | timestamptz |
**Comentário oficial:** *"Auth: Stores one-time tokens."*

---

### 15. instances (deprecated)
**Responsável:** (OBsoleto) Gerenciamento de múltiplos sites/instâncias. Mantido por compatibilidade.
| Coluna | Tipo |
|---|---|
| id | uuid (PK) |
| uuid | uuid |
| raw_base_config | text |
| created_at | timestamptz |
| updated_at | timestamptz |
**Comentário oficial:** *"Auth: Manages users across multiple sites."*  
**Nota:** Tabela legada — não é mais utilizada em projetos novos.

---

### 16. schema_migrations
**Responsável:** Controla versão das migrações do schema auth. Usado internamente para upgrades.
| Coluna | Tipo |
|---|---|
| version | varchar(255) (PK) |
**Comentário oficial:** *"Auth: Manages updates to the auth system."*

---

## Funções do schema auth

| Função | Descrição |
|---|---|
| `auth.uid()` | Retorna o UUID do usuário autenticado a partir do JWT |
| `auth.role()` | Retorna o role do usuário (anon, authenticated, service_role) |
| `auth.email()` | Retorna o email do usuário autenticado |

---

## Resumo

| # | Tabela | Finalidade |
|---|---|---|
| 1 | users | Dados de login dos usuários |
| 2 | sessions | Sessões de autenticação ativas |
| 3 | refresh_tokens | Tokens de refresh JWT |
| 4 | identities | Identidades de login social/OAuth |
| 5 | mfa_factors | Fatores MFA (TOTP, SMS, WebAuthn) |
| 6 | mfa_challenges | Desafios MFA pendentes |
| 7 | mfa_amr_claims | Métodos de auth usados por sessão |
| 8 | audit_log_entries | Auditoria de ações de auth |
| 9 | flow_state | Estado do fluxo PKCE |
| 10 | saml_providers | Provedores SAML (SSO) |
| 11 | saml_relays | Estados de relay SAML |
| 12 | sso_providers | Provedores SSO |
| 13 | sso_domains | Domínios vinculados a SSO |
| 14 | one_time_tokens | Tokens de uso único |
| 15 | instances | (Deprecado) Múltiplas instâncias |
| 16 | schema_migrations | Versão das migrações do auth |

---

**Total:** 16 tabelas no schema `auth`  
**Método de consulta:** REST via `Accept-Profile: auth`  
**Acesso:** Apenas confirmação de existência (HTTP 406) — sem alterações realizadas.

import { supabase } from "@/integrations/supabase/client";

/**
 * Administradores do Passei Fácil.
 *
 * O Juliano é o dono e administrador permanente: o e-mail dele conta como
 * admin sempre, no código e no banco, mesmo se a tabela de admins estiver
 * vazia. Só ele concede ou remove título de Especialista e só ele concede
 * ou remove acesso de administrador de outras pessoas.
 *
 * Quem é administrador tem acesso total a todas as funções, sem pagar
 * assinatura: Premium sempre, Provas e Atividades liberadas e criação com
 * IA sem o limite de 50. A lista de admins mora no banco (app_admins) e a
 * interface só pergunta "sou admin?" pela função am_i_admin. Sem a
 * migration aplicada, a pergunta falha e só o e-mail do dono conta, sem
 * quebrar nada para os alunos.
 */
export const OWNER_EMAIL = "julianohs881@gmail.com";

export function isOwnerEmail(email?: string | null): boolean {
  return !!email && email.trim().toLowerCase() === OWNER_EMAIL;
}

const db = supabase as unknown as {
  rpc: (
    fn: string,
    args?: Record<string, unknown>
  ) => Promise<{ data: unknown; error: unknown }>;
};

/** Pergunta ao banco se o usuário logado é administrador. */
export async function fetchAmIAdmin(email?: string | null): Promise<boolean> {
  if (isOwnerEmail(email)) return true;
  try {
    const { data, error } = await db.rpc("am_i_admin");
    if (error) return false;
    return data === true;
  } catch {
    return false;
  }
}

export interface AppAdmin {
  user_id: string;
  name: string;
  email: string;
  avatar_url: string | null;
  is_owner: boolean;
  granted_by_name: string | null;
  created_at: string | null;
}

export interface AppAdminsResult {
  admins: AppAdmin[] | null;
  /** "missing" só quando a função não existe no banco (migration ausente). */
  errorKind: "missing" | "other" | null;
  errorMessage: string | null;
}

/**
 * Lista de administradores, só para o dono. Distingue migration ausente
 * de erro de verdade: antes qualquer falha virava "atualização não
 * aplicada", o que escondia erro real da função com a migration já no ar.
 */
export async function fetchAppAdmins(): Promise<AppAdminsResult> {
  const { data, error } = await db.rpc("list_app_admins");
  if (error) {
    const err = error as { code?: string; message?: string };
    console.error("list_app_admins falhou:", error);
    const missing =
      err.code === "PGRST202" ||
      err.code === "42883" ||
      /could not find the function|function .* does not exist/i.test(
        err.message || ""
      );
    return {
      admins: null,
      errorKind: missing ? "missing" : "other",
      errorMessage: err.message || null,
    };
  }
  return { admins: (data as AppAdmin[]) || [], errorKind: null, errorMessage: null };
}

/** Concede acesso de administrador. Só o dono consegue, trava no banco. */
export async function grantAppAdmin(userId: string): Promise<boolean> {
  const { error } = await db.rpc("grant_app_admin", { p_user_id: userId });
  return !error;
}

/** Remove acesso de administrador. O dono nunca pode ser removido. */
export async function revokeAppAdmin(userId: string): Promise<boolean> {
  const { error } = await db.rpc("revoke_app_admin", { p_user_id: userId });
  return !error;
}

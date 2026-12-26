
import { SupabaseClient } from '@supabase/supabase-js';

interface CreateQuestionParams {
  groupId: string;
  question: string;
  options?: string[];
  creatorAnswer?: number | null;
  source?: string;
  explanation?: string;
  context?: string;
}

/**
 * Creates a new question in the specified group
 */
export async function createGroupQuestion(
  supabase: SupabaseClient,
  { groupId, question, options = ["Opção 1", "Opção 2", "Opção 3", "Opção 4"], creatorAnswer = null, source, explanation, context }: CreateQuestionParams
) {
  try {
    // Ensure we have at least 2 options and they're all strings
    if (!options || options.length < 2) {
      throw new Error("A questão precisa ter pelo menos 2 opções de resposta");
    }
    
    // Make sure all options are strings
    const sanitizedOptions = options.map(opt => opt?.toString() || "");
    
    // Validate creator answer is within range or null
    const validCreatorAnswer = (creatorAnswer !== null && creatorAnswer !== undefined && creatorAnswer >= 0 && creatorAnswer < sanitizedOptions.length) 
      ? creatorAnswer 
      : null;

    // Get current user session
    const { data: { session } } = await supabase.auth.getSession();
    if (!session?.user) {
      throw new Error("Usuário não autenticado");
    }

    const { data, error } = await supabase
      .from('group_questions')
      .insert({
        group_id: groupId,
        question: question,
        options: sanitizedOptions,
        creator_answer: validCreatorAnswer,
        source: source || null,
        explanation: explanation || null,
        context: context || null,
        created_by: session.user.id,
        created_at: new Date().toISOString(),
        updated_at: new Date().toISOString(),
      })
      .select('*')
      .single();

    if (error) {
      console.error("Error creating question:", error);
      throw error;
    }

    return data;
  } catch (error: any) {
    throw new Error(`Falha ao criar questão: ${error.message || 'Erro desconhecido'}`);
  }
}

import { useState, useEffect } from 'react';
import { supabase } from '@/integrations/supabase/client';
import { useToast } from './use-toast';

export interface GroupQuestion {
  id: string;
  question: string;
  options: string[];
  answer: number | null;
  comments: {
    id: string;
    text: string;
    user: string;
    timestamp: string;
    selectedAnswer?: number | null;
    isCorrect?: boolean;
  }[];
  source?: string;
  explanation?: string;
  context?: string;
}

export interface GroupMember {
  id: string;
  name: string;
  isAdmin: boolean;
  joinedAt: Date;
}

export interface GroupDetail {
  id: string;
  name: string;
  description: string | null;
  memberCount: number;
  createdAt: Date;
  questions: GroupQuestion[];
  members: GroupMember[];
  isLoading: boolean;
  error: string | null;
  isDemoData?: boolean; // Flag para indicar dados de demonstração
}

// Demo UUIDs - consistent IDs for demo groups - these should match those in use-groups.ts
const DEMO_GROUP_1_ID = "11111111-1111-1111-1111-111111111111";
const DEMO_GROUP_2_ID = "22222222-2222-2222-2222-222222222222";
const DEMO_GROUP_3_ID = "33333333-3333-3333-3333-333333333333";

// Função auxiliar para verificar se uma string é um UUID válido ou um ID de demonstração
const isValidUUID = (uuid: string): boolean => {
  // Primeiro verificar se é um ID de demonstração conhecido
  if ([DEMO_GROUP_1_ID, DEMO_GROUP_2_ID, DEMO_GROUP_3_ID].includes(uuid)) {
    return true;
  }
  
  // Se não for um ID de demonstração, verificar se segue o formato UUID padrão
  const uuidRegex = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
  return uuidRegex.test(uuid);
};

// Dados de demonstração para quando não há dados no banco
const createDemoGroup = (id: string): GroupDetail => {
  const demoQuestions: GroupQuestion[] = [
    {
      id: "q1",
      question: "Esta é uma pergunta de demonstração?",
      options: ["Sim", "Não", "Talvez", "Não sei"],
      answer: 0,
      comments: [
        {
          id: "c1",
          text: "Este é um comentário de demonstração",
          user: "demo_user",
          timestamp: new Date().toISOString()
        }
      ],
      explanation: "Esta é uma explicação de demonstração"
    }
  ];
  
  const demoMembers: GroupMember[] = [
    {
      id: "m1",
      name: "Usuário Demo",
      isAdmin: true,
      joinedAt: new Date()
    },
    {
      id: "m2",
      name: "Participante Demo",
      isAdmin: false,
      joinedAt: new Date()
    }
  ];
  
  return {
    id: id,
    name: `Grupo de Demonstração ${id.substring(0, 8)}`,
    description: "Este é um grupo de demonstração para fins de teste e visualização.",
    memberCount: demoMembers.length,
    createdAt: new Date(),
    questions: demoQuestions,
    members: demoMembers,
    isLoading: false,
    error: null,
    isDemoData: true
  };
};

export const useGroupDetail = (groupId: string): GroupDetail => {
  const [group, setGroup] = useState<any>(null);
  const [questions, setQuestions] = useState<GroupQuestion[]>([]);
  const [members, setMembers] = useState<GroupMember[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [isDemoData, setIsDemoData] = useState(false);
  const { toast } = useToast();

  useEffect(() => {
    const fetchGroupDetails = async () => {
      setIsLoading(true);
      setError(null);
      
      // Verify if the ID is a valid UUID or demo UUID
      if (!isValidUUID(groupId)) {
        setError("ID do grupo inválido. Formato UUID esperado.");
        setIsLoading(false);
        toast({
          title: "Erro ao carregar grupo",
          description: "ID do grupo inválido. Formato UUID esperado.",
          variant: "destructive"
        });
        return;
      }
      
      // Check if ID is a known demo UUID
      const isDemoGroup = [DEMO_GROUP_1_ID, DEMO_GROUP_2_ID, DEMO_GROUP_3_ID].includes(groupId);
      
      try {
        // Get authentication state
        const { data: { session } } = await supabase.auth.getSession();
        
        // If not authenticated or demo group, use demo data
        if (!session?.user || isDemoGroup) {
          const demoGroup = createDemoGroup(groupId);
          setGroup({
            id: demoGroup.id,
            name: demoGroup.name,
            description: demoGroup.description,
            memberCount: demoGroup.memberCount,
            createdAt: demoGroup.createdAt
          });
          setQuestions(demoGroup.questions);
          setMembers(demoGroup.members);
          setIsDemoData(true);
          setIsLoading(false);
          
          if (!session?.user) {
            toast({
              title: "Modo de demonstração",
              description: "Faça login para acessar grupos reais."
            });
          }
          return;
        }
      
        // Fetch group details from Supabase
        const { data: groupData, error: groupError } = await supabase
          .from('groups')
          .select('*')
          .eq('id', groupId)
          .maybeSingle();
          
        if (groupError) throw new Error(groupError.message);
        
        // Se não encontramos o grupo, usamos dados de demonstração
        if (!groupData) {
          const demoGroup = createDemoGroup(groupId);
          setGroup({
            id: demoGroup.id,
            name: demoGroup.name,
            description: demoGroup.description,
            memberCount: demoGroup.memberCount,
            createdAt: demoGroup.createdAt
          });
          setQuestions(demoGroup.questions);
          setMembers(demoGroup.members);
          setIsDemoData(true);
          setIsLoading(false);
          toast({
            title: "Usando dados de demonstração",
            description: "Não encontramos este grupo no banco de dados, então estamos exibindo dados de demonstração.",
          });
          return;
        }
        
        // Fetch group questions
        const { data: questionsData, error: questionsError } = await supabase
          .from('group_questions')
          .select(`
            id,
            question,
            options,
            answer,
            explanation,
            source,
            context,
            question_comments (
              id,
              text,
              user_id,
              selected_answer,
              created_at
            )
          `)
          .eq('group_id', groupId);
          
        if (questionsError) throw new Error(questionsError.message);
        
        // Using our security definer function to check if user is member
        let membersResult;
        
        try {
          // First check if user is a member of this group
          const { data: isMember, error: memberCheckError } = await supabase
            .rpc('is_member_of_group', { group_id_param: groupId });
          
          if (memberCheckError) throw memberCheckError;
          
          // If user is a member, fetch the group members directly
          if (isMember) {
            const { data, error } = await supabase
              .from('group_members')
              .select('*')
              .eq('group_id', groupId);
              
            if (error) throw error;
            membersResult = data;
          } else {
            // If not a member, provide limited or empty data
            console.log("User is not a member of this group");
            membersResult = [];
          }
        } catch (memberError) {
          console.error("Error checking membership:", memberError);
          // Fallback to direct query in case of error
          const { data, error } = await supabase
            .from('group_members')
            .select('*')
            .eq('group_id', groupId);
            
          if (error) throw new Error(error.message);
          membersResult = data;
        }
        
        // Count members
        const { count: memberCount, error: countError } = await supabase
          .from('group_members')
          .select('id', { count: 'exact', head: true })
          .eq('group_id', groupId);
          
        if (countError) throw new Error(countError.message);
        
        // Format questions with null handling
        const formattedQuestions: GroupQuestion[] = questionsData ? questionsData.map((q: any) => ({
          id: q.id,
          question: q.question,
          options: Array.isArray(q.options) ? q.options : [],
          answer: q.answer !== undefined ? q.answer : null, // Ensure null when undefined
          comments: q.question_comments ? q.question_comments.map((c: any) => ({
            id: c.id,
            text: c.text,
            user: c.user_id, // Ideally we'd fetch user names
            timestamp: c.created_at,
            selectedAnswer: c.selected_answer !== undefined ? c.selected_answer : null // Ensure null when undefined
          })) : [],
          source: q.source || null,
          explanation: q.explanation || null,
          context: q.context || null
        })) : [];
        
        // Format members
        const formattedMembers: GroupMember[] = Array.isArray(membersResult) ? membersResult.map((m: any) => ({
          id: m.user_id,
          name: `Usuário ${m.user_id.substring(0, 5)}`, // Placeholder until we fetch user profiles
          isAdmin: m.role === 'admin',
          joinedAt: new Date(m.joined_at)
        })) : [];
        
        setGroup({
          ...groupData,
          memberCount: memberCount || 0,
          createdAt: new Date(groupData.created_at)
        });
        setQuestions(formattedQuestions);
        setMembers(formattedMembers);
        setIsDemoData(false);
        setIsLoading(false);
      } catch (err: any) {
        console.error("Erro ao carregar grupo:", err.message);
        setError(err.message);
        setIsLoading(false);
        toast({
          title: "Erro ao carregar grupo",
          description: err.message,
          variant: "destructive"
        });
      }
    };
    
    if (groupId) {
      fetchGroupDetails();
    }
  }, [groupId, toast]);
  
  return {
    ...group,
    questions,
    members,
    isLoading,
    error,
    isDemoData
  } as GroupDetail;
};

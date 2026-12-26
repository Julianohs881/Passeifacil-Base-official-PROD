import { useState, useEffect } from 'react';
import { supabase } from '@/integrations/supabase/client';
import { useToast } from './use-toast';
import { v4 as uuidv4 } from 'uuid';

interface Group {
  id: string;
  name: string;
  description: string;
  memberCount: number;
  questionCount: number;
  createdBy: string;
  createdAt: Date;
}

// Demo UUIDs - consistent IDs for demo groups
const DEMO_GROUP_1_ID = "11111111-1111-1111-1111-111111111111";
const DEMO_GROUP_2_ID = "22222222-2222-2222-2222-222222222222";
const DEMO_GROUP_3_ID = "33333333-3333-3333-3333-333333333333";

export function useGroups() {
  const [myGroups, setMyGroups] = useState<Group[]>([]);
  const [joinedGroups, setJoinedGroups] = useState<Group[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const { toast } = useToast();

  useEffect(() => {
    const fetchGroups = async () => {
      try {
        // Get current user session
        const { data: { session } } = await supabase.auth.getSession();
        const userId = session?.user?.id;
        
        if (!userId) {
          // Use mock data with valid UUIDs if not authenticated
          const mockMyGroups: Group[] = [
            {
              id: DEMO_GROUP_1_ID,
              name: 'Grupo de Matemática Avançada',
              description: 'Grupo para discussão de questões de matemática de nível superior',
              memberCount: 8,
              questionCount: 24,
              createdBy: 'current-user',
              createdAt: new Date(new Date().setDate(new Date().getDate() - 14))
            },
            {
              id: DEMO_GROUP_2_ID,
              name: 'Vestibular 2024',
              description: 'Preparação colaborativa para vestibulares',
              memberCount: 12,
              questionCount: 56,
              createdBy: 'current-user',
              createdAt: new Date(new Date().setDate(new Date().getDate() - 5))
            }
          ];
          
          const mockJoinedGroups: Group[] = [
            {
              id: DEMO_GROUP_3_ID,
              name: 'Física para ENEM',
              description: 'Resolução de questões de física para o ENEM',
              memberCount: 15,
              questionCount: 42,
              createdBy: 'other-user',
              createdAt: new Date(new Date().setDate(new Date().getDate() - 30))
            }
          ];
          
          setMyGroups(mockMyGroups);
          setJoinedGroups(mockJoinedGroups);
          setIsLoading(false);
          return;
        }
        
        // Fetch groups utilizando a função RPC get_user_groups que criamos para evitar recursão
        // Primeiro busque os grupos que o usuário criou (myGroups)
        const { data: createdGroups, error: createdError } = await supabase
          .from('groups')
          .select('*')
          .eq('created_by', userId);
          
        if (createdError) throw createdError;
        
        // Agora, busque os grupos que o usuário é membro, mas não criou
        const { data: memberships, error: membershipError } = await supabase
          .rpc('get_user_groups');
          
        if (membershipError) throw membershipError;
        
        // Filtre para remover grupos que o usuário criou (já incluídos em createdGroups)
        const joinedGroupsIds = memberships?.filter(
          groupId => !createdGroups?.some(g => g.id === groupId)
        );
        
        // Busque detalhes dos grupos que o usuário participa, mas não criou
        const joinedGroupsDetails = [];
        if (joinedGroupsIds && joinedGroupsIds.length > 0) {
          // Para cada ID de grupo, busque os detalhes
          for (const groupId of joinedGroupsIds) {
            const { data: groupData } = await supabase
              .from('groups')
              .select('*')
              .eq('id', groupId)
              .single();
              
            if (groupData) {
              // Conte membros e questões para este grupo
              const { count: memberCount } = await supabase
                .from('group_members')
                .select('id', { count: 'exact', head: true })
                .eq('group_id', groupId);
                
              const { count: questionCount } = await supabase
                .from('group_questions')
                .select('id', { count: 'exact', head: true })
                .eq('group_id', groupId);
                
              joinedGroupsDetails.push({
                id: groupData.id,
                name: groupData.name,
                description: groupData.description || '',
                memberCount: memberCount || 0,
                questionCount: questionCount || 0,
                createdBy: groupData.created_by,
                createdAt: new Date(groupData.created_at)
              });
            }
          }
        }
        
        // Processe os grupos criados pelo usuário
        const processedCreatedGroups = await Promise.all((createdGroups || []).map(async (group) => {
          // Conte membros e questões para cada grupo
          const { count: memberCount } = await supabase
            .from('group_members')
            .select('id', { count: 'exact', head: true })
            .eq('group_id', group.id);
            
          const { count: questionCount } = await supabase
            .from('group_questions')
            .select('id', { count: 'exact', head: true })
            .eq('group_id', group.id);
            
          return {
            id: group.id,
            name: group.name,
            description: group.description || '',
            memberCount: memberCount || 0,
            questionCount: questionCount || 0,
            createdBy: group.created_by,
            createdAt: new Date(group.created_at)
          };
        }));
        
        setMyGroups(processedCreatedGroups);
        setJoinedGroups(joinedGroupsDetails);
        setIsLoading(false);
      } catch (error: any) {
        console.error('Error fetching groups:', error.message);
        setError(error.message);
        setIsLoading(false);
        toast({
          title: 'Erro ao carregar grupos',
          description: error.message,
          variant: 'destructive'
        });
      }
    };
    
    fetchGroups();
  }, [toast]);

  const createGroup = async (groupData: Partial<Group>) => {
    try {
      // Get current user session
      const { data: { session } } = await supabase.auth.getSession();
      const userId = session?.user?.id;
      
      if (!userId) {
        // Mock creation for non-authenticated users with a valid UUID
        const newGroupId = uuidv4(); // Generate a valid UUID using the proper library
        const newGroup: Group = {
          id: newGroupId,
          name: groupData.name || 'Novo Grupo',
          description: groupData.description || '',
          memberCount: 1,
          questionCount: 0,
          createdBy: 'current-user',
          createdAt: new Date()
        };
        
        setMyGroups(prev => [newGroup, ...prev]);
        return { success: true, group: newGroup };
      }
      
      // Create group in Supabase
      const { data: group, error } = await supabase
        .from('groups')
        .insert({
          name: groupData.name || 'Novo Grupo',
          description: groupData.description || null,
          created_by: userId,
          settings: { correct_answer_method: 'creator' }
        })
        .select('*')
        .single();
        
      if (error) throw error;
      
      // Add creator as a member with admin role
      const { error: memberError } = await supabase
        .from('group_members')
        .insert({
          group_id: group.id,
          user_id: userId,
          role: 'admin'
        });
        
      if (memberError) throw memberError;
      
      // Update local state
      const newGroup: Group = {
        id: group.id,
        name: group.name,
        description: group.description || '',
        memberCount: 1,
        questionCount: 0,
        createdBy: group.created_by,
        createdAt: new Date(group.created_at)
      };
      
      setMyGroups(prev => [newGroup, ...prev]);
      return { success: true, group: newGroup };
    } catch (error: any) {
      console.error('Error creating group:', error.message);
      toast({
        title: 'Erro ao criar grupo',
        description: error.message,
        variant: 'destructive'
      });
      return { success: false, error: error.message };
    }
  };

  const joinGroup = async (groupId: string) => {
    try {
      // Get current user session
      const { data: { session } } = await supabase.auth.getSession();
      const userId = session?.user?.id;
      
      if (!userId) {
        return { success: true }; // Mock success for non-authenticated users
      }
      
      // Check if user is already a member
      const { data: existingMember } = await supabase
        .from('group_members')
        .select('id')
        .eq('group_id', groupId)
        .eq('user_id', userId)
        .maybeSingle();
        
      if (existingMember) {
        return { success: true }; // Already a member
      }
      
      // Add user as a member
      const { error } = await supabase
        .from('group_members')
        .insert({
          group_id: groupId,
          user_id: userId,
          role: 'member'
        });
        
      if (error) throw error;
      
      // Refresh groups
      const { data: group } = await supabase
        .from('groups')
        .select('*')
        .eq('id', groupId)
        .maybeSingle();
        
      if (group && group.created_by !== userId) {
        // If not already in joinedGroups, add it
        const memberCount = await supabase
          .from('group_members')
          .select('id', { count: 'exact', head: true })
          .eq('group_id', groupId);
          
        const questionCount = await supabase
          .from('group_questions')
          .select('id', { count: 'exact', head: true })
          .eq('group_id', groupId);
          
        const newGroup: Group = {
          id: group.id,
          name: group.name,
          description: group.description || '',
          memberCount: memberCount.count || 0,
          questionCount: questionCount.count || 0,
          createdBy: group.created_by,
          createdAt: new Date(group.created_at)
        };
        
        if (!joinedGroups.some(g => g.id === groupId)) {
          setJoinedGroups(prev => [...prev, newGroup]);
        }
      }
      
      return { success: true };
    } catch (error: any) {
      console.error('Error joining group:', error.message);
      toast({
        title: 'Erro ao entrar no grupo',
        description: error.message,
        variant: 'destructive'
      });
      return { success: false, error: error.message };
    }
  };
  
  return {
    myGroups,
    joinedGroups,
    isLoading,
    error,
    createGroup,
    joinGroup
  };
}

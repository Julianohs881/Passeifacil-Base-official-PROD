import React, { useState } from 'react';
import { useToast } from '@/hooks/use-toast';
import { Plus, Users } from 'lucide-react';
import Layout from '@/components/Layout';
import { Button } from '@/components/ui/button';
import { useSubscription } from '@/hooks/use-subscription';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { useGroups } from '@/hooks/use-groups';
import { CreateGroupDialog } from '@/components/CreateGroupDialog';
import GroupCard from '@/components/GroupCard';
import DeleteConfirmDialog from '@/components/DeleteConfirmDialog';
import SubjectFormDialog, { SubjectFormData } from '@/components/SubjectFormDialog';

// Color palette for group cards - similar to the quiz cards
const groupColors = [
  '#9b87f5', // Primary Purple
  '#33C3F0', // Sky Blue
  '#F97316', // Bright Orange
  '#0EA5E9', // Ocean Blue
  '#D946EF', // Magenta Pink
];

const Groups = () => {
  const { toast } = useToast();
  const { isPremium } = useSubscription();
  const [createDialogOpen, setCreateDialogOpen] = useState(false);
  const [editDialogOpen, setEditDialogOpen] = useState(false);
  const [deleteDialogOpen, setDeleteDialogOpen] = useState(false);
  const [colorDialogOpen, setColorDialogOpen] = useState(false);
  const [selectedGroup, setSelectedGroup] = useState<string | null>(null);
  const [selectedGroupData, setSelectedGroupData] = useState<SubjectFormData | null>(null);
  const { myGroups, joinedGroups, isLoading, createGroup } = useGroups();

  const handleCreateGroup = async (formData: any) => {
    if (!isPremium) {
      toast({
        title: 'Recurso Premium',
        description: 'Apenas usuários premium podem criar grupos.',
        variant: 'destructive',
      });
      return;
    }
    
    const result = await createGroup(formData);
    if (result.success) {
      toast({
        title: 'Grupo criado!',
        description: `O grupo "${formData.name}" foi criado com sucesso.`,
      });
      setCreateDialogOpen(false);
    } else {
      toast({
        title: 'Erro',
        description: result.error || 'Ocorreu um erro ao criar o grupo.',
        variant: 'destructive',
      });
    }
  };

  // Get color based on group ID
  const getGroupColor = (groupId: string) => {
    const index = parseInt(groupId, 10) % groupColors.length;
    return groupColors[index >= 0 ? index : 0];
  };
  
  const handleEditGroup = (id: string) => {
    const group = myGroups.find(g => g.id === id);
    if (group) {
      setSelectedGroup(id);
      setSelectedGroupData({
        id: group.id,
        name: group.name,
        color: getGroupColor(group.id),
        slug: id // Using ID as slug for groups
      });
      setEditDialogOpen(true);
    }
  };
  
  const handleDeleteGroup = (id: string) => {
    setSelectedGroup(id);
    setDeleteDialogOpen(true);
  };
  
  const handleColorChange = (id: string) => {
    const group = myGroups.find(g => g.id === id);
    if (group) {
      setSelectedGroup(id);
      setSelectedGroupData({
        id: group.id,
        name: group.name,
        color: getGroupColor(group.id),
        slug: id // Using ID as slug for groups
      });
      setColorDialogOpen(true);
    }
  };
  
  const confirmDelete = async () => {
    if (!selectedGroup) return;
    
    // Mock delete for now
    toast({
      title: 'Grupo excluído',
      description: 'O grupo foi excluído com sucesso.',
    });
    
    setDeleteDialogOpen(false);
    setSelectedGroup(null);
  };
  
  const handleEditSubmit = async (formData: SubjectFormData) => {
    // Mock update for now
    toast({
      title: 'Grupo atualizado',
      description: `O grupo "${formData.name}" foi atualizado com sucesso.`,
    });
    
    setEditDialogOpen(false);
    setSelectedGroup(null);
  };
  
  const handleColorSubmit = async (formData: SubjectFormData) => {
    // Mock color update for now
    toast({
      title: 'Cor atualizada',
      description: 'A cor do grupo foi atualizada com sucesso.',
    });
    
    setColorDialogOpen(false);
    setSelectedGroup(null);
  };

  const resetDialogState = () => {
    setSelectedGroup(null);
    setSelectedGroupData(null);
  };

  return (
    <Layout>
      <div className="max-w-screen-lg mx-auto px-4">
        <header className="text-center mb-10">
          <h1 className="text-3xl font-bold mb-4">Grupos Colaborativos</h1>
          <p className="text-gray-600">
            Crie ou participe de grupos para estudar em conjunto e compartilhar questões.
          </p>
        </header>

        <div className="mb-6 flex justify-end">
          <Button 
            onClick={() => setCreateDialogOpen(true)}
            className="flex items-center gap-2"
          >
            <Plus className="h-4 w-4" />
            Criar Grupo
          </Button>
        </div>

        <Tabs defaultValue="my-groups" className="w-full">
          <TabsList className="grid grid-cols-2 mb-8">
            <TabsTrigger value="my-groups">Meus Grupos</TabsTrigger>
            <TabsTrigger value="joined-groups">Grupos que Participo</TabsTrigger>
          </TabsList>
          
          <TabsContent value="my-groups">
            {isLoading ? (
              <div className="text-center py-10">Carregando grupos...</div>
            ) : myGroups.length > 0 ? (
              <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
                {myGroups.map((group) => (
                  <GroupCard
                    key={group.id}
                    id={group.id}
                    name={group.name}
                    color={getGroupColor(group.id)}
                    memberCount={group.memberCount}
                    questionCount={group.questionCount}
                    isOwner={true}
                    onEdit={handleEditGroup}
                    onDelete={handleDeleteGroup}
                    onColorChange={handleColorChange}
                  />
                ))}
              </div>
            ) : (
              <div className="text-center py-10">
                <Users className="mx-auto h-12 w-12 text-gray-400" />
                <h3 className="mt-4 text-lg font-medium">Nenhum grupo criado</h3>
                <p className="mt-2 text-gray-500">
                  Você ainda não criou nenhum grupo. Clique em "Criar Grupo" para começar.
                </p>
              </div>
            )}
          </TabsContent>
          
          <TabsContent value="joined-groups">
            {isLoading ? (
              <div className="text-center py-10">Carregando grupos...</div>
            ) : joinedGroups.length > 0 ? (
              <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
                {joinedGroups.map((group) => (
                  <GroupCard
                    key={group.id}
                    id={group.id}
                    name={group.name}
                    color={getGroupColor(group.id)}
                    memberCount={group.memberCount}
                    questionCount={group.questionCount}
                    isOwner={false}
                  />
                ))}
              </div>
            ) : (
              <div className="text-center py-10">
                <Users className="mx-auto h-12 w-12 text-gray-400" />
                <h3 className="mt-4 text-lg font-medium">Nenhuma participação em grupos</h3>
                <p className="mt-2 text-gray-500">
                  Você ainda não participa de nenhum grupo. Procure grupos para se juntar.
                </p>
              </div>
            )}
          </TabsContent>
        </Tabs>
      </div>

      <CreateGroupDialog 
        open={createDialogOpen} 
        onClose={() => setCreateDialogOpen(false)} 
        onSubmit={handleCreateGroup}
      />
      
      <SubjectFormDialog
        open={editDialogOpen}
        onClose={() => {
          setEditDialogOpen(false);
          resetDialogState();
        }}
        onSubmit={handleEditSubmit}
        initialData={selectedGroupData || undefined}
        isEditing={true}
      />
      
      <SubjectFormDialog
        open={colorDialogOpen}
        onClose={() => {
          setColorDialogOpen(false);
          resetDialogState();
        }}
        onSubmit={handleColorSubmit}
        initialData={selectedGroupData || undefined}
        isEditing={true}
      />
      
      <DeleteConfirmDialog
        open={deleteDialogOpen}
        onClose={() => {
          setDeleteDialogOpen(false);
          resetDialogState();
        }}
        onConfirm={confirmDelete}
        title="Excluir Grupo"
        description="Tem certeza que deseja excluir este grupo? Esta ação não pode ser desfeita e todas as questões serão removidas."
      />
    </Layout>
  );
};

export default Groups;

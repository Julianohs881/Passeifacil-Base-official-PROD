
import React, { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Card, CardContent, CardDescription, CardFooter, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Button } from '@/components/ui/button';
import { Label } from '@/components/ui/label';
import { useToast } from '@/hooks/use-toast';
import { useAuth } from '@/hooks/use-auth';
import { supabase } from '@/integrations/supabase/client';
import Layout from '@/components/Layout';

interface Profile {
  username: string;
  full_name: string;
  avatar_url: string;
  university: string;
  course: string;
  class_year: string;
  exam_subject: string;
}

const Profile = () => {
  const [profile, setProfile] = useState<Profile>({
    username: '',
    full_name: '',
    avatar_url: '',
    university: '',
    course: '',
    class_year: '',
    exam_subject: ''
  });
  const [loading, setLoading] = useState(false);
  const { user } = useAuth();
  const { toast } = useToast();
  const navigate = useNavigate();

  useEffect(() => {
    if (user) {
      fetchProfile();
    }
  }, [user]);

  const fetchProfile = async () => {
    try {
      setLoading(true);
      
      if (!user) return;
      
      const { data, error } = await supabase
        .from('profiles')
        .select('username, full_name, avatar_url, university, course, class_year, exam_subject')
        .eq('id', user.id)
        .single();
      
      if (error) throw error;
      
      setProfile({
        username: data.username || '',
        full_name: data.full_name || '',
        avatar_url: data.avatar_url || '',
        university: (data as any).university || '',
        course: (data as any).course || '',
        class_year: (data as any).class_year || '',
        exam_subject: (data as any).exam_subject || ''
      });
    } catch (error: any) {
      console.error('Erro ao carregar perfil:', error.message);
      toast({
        title: "Erro",
        description: "Não foi possível carregar os dados do perfil.",
        variant: "destructive",
      });
    } finally {
      setLoading(false);
    }
  };

  const updateProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      setLoading(true);
      
      if (!user) return;
      
      const { error } = await supabase
        .from('profiles')
        .update({
          username: profile.username,
          full_name: profile.full_name,
          avatar_url: profile.avatar_url,
          university: profile.university.trim() || null,
          course: profile.course.trim() || null,
          class_year: profile.class_year.trim() || null,
          exam_subject: profile.exam_subject.trim() || null,
          updated_at: new Date().toISOString(),
        })
        .eq('id', user.id);
      
      if (error) throw error;
      
      toast({
        title: "Perfil atualizado",
        description: "Seus dados foram atualizados com sucesso.",
      });
    } catch (error: any) {
      console.error('Erro ao atualizar perfil:', error.message);
      toast({
        title: "Erro",
        description: error.message,
        variant: "destructive",
      });
    } finally {
      setLoading(false);
    }
  };

  const handleChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    setProfile({ ...profile, [e.target.name]: e.target.value });
  };

  return (
    <Layout>
      <div className="flex justify-center items-center w-full py-12">
        <Card className="w-full max-w-md">
          <CardHeader className="space-y-1">
            <CardTitle className="text-2xl">Seu Perfil</CardTitle>
            <CardDescription>
              Atualize suas informações pessoais
            </CardDescription>
          </CardHeader>
          <CardContent>
            <form onSubmit={updateProfile}>
              <div className="grid gap-4">
                <div className="grid gap-2">
                  <Label htmlFor="username">Nome de usuário</Label>
                  <Input 
                    id="username" 
                    name="username"
                    type="text" 
                    value={profile.username}
                    onChange={handleChange}
                    placeholder="Seu nome de usuário" 
                  />
                </div>
                <div className="grid gap-2">
                  <Label htmlFor="full_name">Nome completo</Label>
                  <Input 
                    id="full_name" 
                    name="full_name"
                    type="text" 
                    value={profile.full_name}
                    onChange={handleChange}
                    placeholder="Seu nome completo" 
                  />
                </div>
                <div className="grid gap-2">
                  <Label htmlFor="avatar_url">URL da foto de perfil</Label>
                  <Input 
                    id="avatar_url" 
                    name="avatar_url"
                    type="text" 
                    value={profile.avatar_url}
                    onChange={handleChange}
                    placeholder="https://exemplo.com/sua-foto.jpg" 
                  />
                </div>
                <div className="grid gap-2">
                  <Label htmlFor="university">Faculdade</Label>
                  <Input id="university" name="university" type="text" value={profile.university} onChange={handleChange} placeholder="Ex.: UniCesumar" list="faculdades-perfil" />
                  <datalist id="faculdades-perfil">{["UniCesumar", "UEM", "PUC", "Unipar", "Fatecie"].map((f) => <option key={f} value={f} />)}</datalist>
                </div>
                <div className="grid gap-2">
                  <Label htmlFor="course">Curso</Label>
                  <Input id="course" name="course" type="text" value={profile.course} onChange={handleChange} placeholder="Ex.: Nutrição" list="cursos-perfil" />
                  <datalist id="cursos-perfil">{["Nutrição", "Direito", "Medicina", "Enfermagem", "Psicologia", "Administração", "Engenharia", "Pedagogia"].map((c) => <option key={c} value={c} />)}</datalist>
                </div>
                <div className="grid grid-cols-2 gap-2">
                  <div className="grid gap-2">
                    <Label htmlFor="class_year">Turma/ano</Label>
                    <Input id="class_year" name="class_year" type="text" value={profile.class_year} onChange={handleChange} placeholder="Ex.: 3º ano" />
                  </div>
                  <div className="grid gap-2">
                    <Label htmlFor="exam_subject">Matéria da prova</Label>
                    <Input id="exam_subject" name="exam_subject" type="text" value={profile.exam_subject} onChange={handleChange} placeholder="Ex.: Dietoterapia" />
                  </div>
                </div>
                <Button 
                  type="submit" 
                  className="w-full mt-4"
                  disabled={loading}
                >
                  {loading ? 'Salvando...' : 'Salvar alterações'}
                </Button>
              </div>
            </form>
          </CardContent>
          <CardFooter>
            <Button
              variant="outline"
              className="w-full"
              onClick={() => navigate('/grupos')}
            >
              Ir para Grupos
            </Button>
          </CardFooter>
        </Card>
      </div>
    </Layout>
  );
};

export default Profile;

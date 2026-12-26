
import React from 'react';
import * as z from 'zod';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { 
  Dialog, 
  DialogContent, 
  DialogHeader, 
  DialogTitle, 
  DialogDescription,
  DialogFooter
} from '@/components/ui/dialog';
import { 
  Form, 
  FormField, 
  FormItem,
  FormLabel,
  FormControl,
  FormMessage,
  FormDescription 
} from '@/components/ui/form';
import { Input } from '@/components/ui/input';
import { Button } from '@/components/ui/button';
import { useSubscription } from '@/hooks/use-subscription';

const formSchema = z.object({
  name: z.string().min(3, {
    message: "O nome do grupo deve ter pelo menos 3 caracteres.",
  }).max(50, {
    message: "O nome do grupo não pode ter mais de 50 caracteres.",
  }),
  description: z.string().max(200, {
    message: "A descrição não pode ter mais de 200 caracteres.",
  }).optional(),
});

interface CreateGroupDialogProps {
  open: boolean;
  onClose: () => void;
  onSubmit: (values: z.infer<typeof formSchema>) => void;
}

export function CreateGroupDialog({ open, onClose, onSubmit }: CreateGroupDialogProps) {
  const { isPremium } = useSubscription();
  
  const form = useForm<z.infer<typeof formSchema>>({
    resolver: zodResolver(formSchema),
    defaultValues: {
      name: "",
      description: "",
    },
  });

  const handleSubmit = (values: z.infer<typeof formSchema>) => {
    onSubmit(values);
    form.reset();
  };

  return (
    <Dialog open={open} onOpenChange={onClose}>
      <DialogContent className="sm:max-w-[425px]">
        <DialogHeader>
          <DialogTitle>Criar novo grupo</DialogTitle>
          <DialogDescription>
            Crie um grupo para colaborar com outros estudantes.
            {!isPremium && (
              <div className="mt-2 text-amber-600 font-medium">
                Nota: Apenas usuários premium podem criar grupos.
              </div>
            )}
          </DialogDescription>
        </DialogHeader>
        
        <Form {...form}>
          <form onSubmit={form.handleSubmit(handleSubmit)} className="space-y-4">
            <FormField
              control={form.control}
              name="name"
              render={({ field }) => (
                <FormItem>
                  <FormLabel>Nome do grupo</FormLabel>
                  <FormControl>
                    <Input placeholder="Ex: Grupo de estudos para o ENEM" {...field} />
                  </FormControl>
                  <FormMessage />
                </FormItem>
              )}
            />
            
            <FormField
              control={form.control}
              name="description"
              render={({ field }) => (
                <FormItem>
                  <FormLabel>Descrição</FormLabel>
                  <FormControl>
                    <Input placeholder="Descreva o propósito do seu grupo" {...field} />
                  </FormControl>
                  <FormDescription>
                    Uma breve descrição para ajudar os membros a entender o objetivo do grupo.
                  </FormDescription>
                  <FormMessage />
                </FormItem>
              )}
            />
            
            <DialogFooter className="mt-4">
              <Button type="button" variant="outline" onClick={onClose}>
                Cancelar
              </Button>
              <Button type="submit" disabled={!isPremium}>
                Criar grupo
              </Button>
            </DialogFooter>
          </form>
        </Form>
      </DialogContent>
    </Dialog>
  );
}

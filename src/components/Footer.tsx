
import React from 'react';
import { Link } from 'react-router-dom';
import { Button } from '@/components/ui/button';
import { useSubscription } from '@/hooks/use-subscription';
import { Sparkles } from 'lucide-react';

const Footer = () => {
  const { isPremium, openPricingPage } = useSubscription();
  
  return (
    <footer className="w-full py-6 bg-white border-t">
      <div className="container mx-auto text-center">
        <div className="flex flex-col md:flex-row items-center justify-center gap-4">
          <Button variant="outline" asChild>
            <Link to="/">Quizzes</Link>
          </Button>
          
          <Button variant="outline" asChild>
            <Link to="/grupos">Grupos</Link>
          </Button>
          
          {!isPremium && (
            <Button className="bg-amber-500 hover:bg-amber-600 text-white" onClick={openPricingPage}>
              <Sparkles className="mr-2 h-4 w-4" />
              Assinar Premium
            </Button>
          )}
        </div>
      </div>
    </footer>
  );
};

export default Footer;


import React from 'react';
import Header from './Header';
import Footer from './Footer';
import { useIsMobile } from '@/hooks/use-mobile';

interface LayoutProps {
  children: React.ReactNode;
  fullWidth?: boolean;
  padding?: boolean;
  sidebar?: React.ReactNode;
}

const Layout = ({ children, fullWidth = false, padding = true, sidebar }: LayoutProps) => {
  const isMobile = useIsMobile();
  
  return (
    <div className="flex flex-col min-h-screen">
      <Header />
      <div className="flex flex-col md:flex-row flex-grow w-full">
        {sidebar && !isMobile && (
          <div className="w-full md:w-72 lg:w-80 shrink-0 overflow-y-auto border-r bg-gray-50 max-h-[300px] md:max-h-none">
            {sidebar}
          </div>
        )}
        <main className={`flex-grow ${fullWidth ? 'w-full' : 'container'} mx-auto ${padding ? 'px-3 py-4 md:py-8 md:px-4' : ''}`}>
          {children}
        </main>
      </div>
      <Footer />
    </div>
  );
};

export default Layout;

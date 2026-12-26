
import { useState } from "react";
import { Link, useLocation } from "react-router-dom";
import { Menu, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { useAuth } from '@/hooks/use-auth';
import UserMenu from "@/components/UserMenu";
import Logo from "@/components/Logo";
import { useIsMobile } from "@/hooks/use-mobile";

const Header = () => {
  const [isMenuOpen, setIsMenuOpen] = useState(false);
  const isMobile = useIsMobile();
  const location = useLocation();
  const { user } = useAuth();

  const toggleMenu = () => {
    setIsMenuOpen(!isMenuOpen);
  };

  const closeMenu = () => {
    setIsMenuOpen(false);
  };

  const isActive = (path: string) => {
    return location.pathname === path;
  };

  return (
    <header className="sticky top-0 z-40 bg-white border-b shadow-sm">
      <div className="container flex items-center justify-between h-16 mx-auto px-4">
        <Logo />

        {/* Botão de Menu Mobile */}
        <div className="md:hidden">
          <Button
            variant="ghost"
            size="icon"
            onClick={toggleMenu}
            aria-label="Toggle menu"
          >
            {isMenuOpen ? (
              <X className="h-6 w-6" />
            ) : (
              <Menu className="h-6 w-6" />
            )}
          </Button>
        </div>

        {/* Links de Navegação Desktop */}
        <nav
          className={`${
            isMobile ? "hidden" : "flex"
          } items-center space-x-4 md:space-x-6`}
        >
          <Link
            to="/"
            className={`text-sm font-medium transition-colors hover:text-primary ${
              isActive("/")
                ? "text-primary"
                : "text-muted-foreground"
            }`}
          >
            Início
          </Link>
          {user && (
            <Link
              to="/grupos"
              className={`text-sm font-medium transition-colors hover:text-primary ${
                isActive("/grupos")
                  ? "text-primary"
                  : "text-muted-foreground"
              }`}
            >
              Grupos
            </Link>
          )}
          <Link
            to="/criar-quiz"
            className={`text-sm font-medium transition-colors hover:text-primary ${
              isActive("/criar-quiz")
                ? "text-primary"
                : "text-muted-foreground"
            }`}
          >
            Criar Quiz
          </Link>
          
          {/* Menu do Usuário */}
          <UserMenu />
        </nav>

        {/* Menu Mobile */}
        {isMenuOpen && (
          <div className="absolute top-16 left-0 right-0 bg-white border-b shadow-md z-50">
            <nav className="flex flex-col p-4 space-y-4">
              <Link
                to="/"
                className={`text-sm font-medium transition-colors hover:text-primary ${
                  isActive("/")
                    ? "text-primary"
                    : "text-muted-foreground"
                }`}
                onClick={closeMenu}
              >
                Início
              </Link>
              {user && (
                <Link
                  to="/grupos"
                  className={`text-sm font-medium transition-colors hover:text-primary ${
                    isActive("/grupos")
                      ? "text-primary"
                      : "text-muted-foreground"
                  }`}
                  onClick={closeMenu}
                >
                  Grupos
                </Link>
              )}
              <Link
                to="/criar-quiz"
                className={`text-sm font-medium transition-colors hover:text-primary ${
                  isActive("/criar-quiz")
                    ? "text-primary"
                    : "text-muted-foreground"
                }`}
                onClick={closeMenu}
              >
                Criar Quiz
              </Link>
              {!user && (
                <Link
                  to="/login"
                  className={`text-sm font-medium transition-colors hover:text-primary ${
                    isActive("/login")
                      ? "text-primary"
                      : "text-muted-foreground"
                  }`}
                  onClick={closeMenu}
                >
                  Entrar
                </Link>
              )}
            </nav>
          </div>
        )}
      </div>
    </header>
  );
};

export default Header;

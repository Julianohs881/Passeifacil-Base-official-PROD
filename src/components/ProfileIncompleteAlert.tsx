
import { useState, useEffect } from "react";
import { Link } from "react-router-dom";
import { AlertCircle } from "lucide-react";
import { useAuth } from "@/context/AuthContext";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";

export function ProfileIncompleteAlert() {
  const { userProfile } = useAuth();
  const [dismissed, setDismissed] = useState(false);
  const [shouldShow, setShouldShow] = useState(false);
  
  useEffect(() => {
    // Check if profile is incomplete (missing name or avatar)
    if (userProfile && (!userProfile.name || !userProfile.avatar_url)) {
      // Check if the alert has been dismissed recently
      const dismissedUntil = localStorage.getItem("profileAlertDismissedUntil");
      if (!dismissedUntil || new Date(dismissedUntil) < new Date()) {
        setShouldShow(true);
      }
    } else {
      setShouldShow(false);
    }
  }, [userProfile]);
  
  const handleDismiss = () => {
    setDismissed(true);
    setShouldShow(false);
    
    // Dismiss for 3 days
    const dismissUntil = new Date();
    dismissUntil.setDate(dismissUntil.getDate() + 3);
    localStorage.setItem("profileAlertDismissedUntil", dismissUntil.toISOString());
  };
  
  if (!shouldShow || dismissed) {
    return null;
  }
  
  return (
    <Alert className="mb-5 flex flex-col gap-3 border-2 border-[#e5e5e5] bg-white px-4 py-3 shadow-[0_3px_0_#e5e5e5] sm:flex-row sm:items-center">
      <AlertCircle className="h-5 w-5 shrink-0 text-[#58cc02]" />
      <div className="flex-1">
        <AlertTitle className="text-[#4b4b4b]">Complete seu perfil quando puder</AlertTitle>
        <AlertDescription className="text-[#777]">
          {!userProfile?.name && !userProfile?.avatar_url ? (
            "Nome e foto ajudam seus colegas a reconhecer você."
          ) : !userProfile?.name ? (
            "Adicione seu nome para seus colegas reconhecerem você."
          ) : (
            "Adicione uma foto ou desenho para seus colegas reconhecerem você."
          )}
        </AlertDescription>
      </div>
      <div className="flex shrink-0 gap-2">
        <Button asChild variant="default" size="sm" className="rounded-full bg-[#58cc02] font-bold shadow-[0_3px_0_#46a302] hover:bg-[#61e002]">
          <Link to="/profile">
            Completar perfil
          </Link>
        </Button>
        <Button variant="ghost" size="sm" onClick={handleDismiss}>
          Depois
        </Button>
      </div>
    </Alert>
  );
}

export default ProfileIncompleteAlert;

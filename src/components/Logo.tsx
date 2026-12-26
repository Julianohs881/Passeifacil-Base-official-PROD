
import React from 'react';
import { Link } from 'react-router-dom';
import { useIsMobile } from '@/hooks/use-mobile';

const Logo = ({ size = "normal" }: { size?: "small" | "normal" | "large" }) => {
  const isMobile = useIsMobile();
  
  // Adjust size based on device
  const mobileSize = size === "small" ? "normal" : "large";
  const effectiveSize = isMobile ? mobileSize : size;
  
  const logoSizes = {
    small: "w-[112px]",
    normal: "w-[132px] md:w-[142px]",
    large: "w-[142px] md:w-[150px]"
  };

  return (
    <Link to="/" aria-label="Passei Fácil - início" className="logo-wrapper flex h-16 shrink-0 items-center justify-center">
      <img 
        src="/logo-nunito.svg" 
        alt="Passei Fácil Logo" 
        className={`${logoSizes[effectiveSize]} h-auto shrink-0 object-contain`}
      />
    </Link>
  );
};

export default Logo;

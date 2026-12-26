/**
 * Moeda do Passei Fácil: redondinha, dourada chapada, borda grossa,
 * brilho e capelo com check no centro, combinando com os personagens
 * e com os botões 3D do site novo. Só desenho, regra e valor iguais.
 */
export default function PasseiCoin({
  className = "h-5 w-5",
  animated = false,
}: {
  className?: string;
  animated?: boolean;
}) {
  return (
    <span
      aria-hidden
      className={`pf-coin ${animated ? "pf-coin-animated" : ""} inline-flex shrink-0 align-[-0.18em] ${className}`}
    >
      <svg viewBox="0 0 64 64" className="h-full w-full" role="img" aria-label="moeda">
        {/* base sólida inferior, igual à base 3D dos botões */}
        <circle cx="32" cy="35" r="27" fill="#e0a800" />
        {/* corpo dourado chapado com borda grossa */}
        <circle cx="32" cy="31" r="27" fill="#ffc800" stroke="#e0a800" strokeWidth="4" />
        {/* anel interno */}
        <circle cx="32" cy="31" r="20.5" fill="#ffd94d" stroke="#f2b705" strokeWidth="2.5" />
        {/* brilho */}
        <ellipse cx="21" cy="18" rx="7" ry="4" fill="#fff3c4" transform="rotate(-32 21 18)" />
        {/* capelo */}
        <path d="M32 20 L47 27 L32 34 L17 27 Z" fill="#1f2a5a" />
        <path d="M24 30.5 V37 C24 40 40 40 40 37 V30.5 L32 34.5 Z" fill="#1f2a5a" />
        <path d="M47 27 V35" stroke="#1f2a5a" strokeWidth="2.6" strokeLinecap="round" />
        <circle cx="47" cy="37" r="2.2" fill="#58cc02" />
        {/* check verde do Passei Fácil */}
        <path
          d="M25.5 42.5 L30 47 L39.5 38.5"
          fill="none"
          stroke="#58cc02"
          strokeWidth="4.4"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      </svg>
    </span>
  );
}

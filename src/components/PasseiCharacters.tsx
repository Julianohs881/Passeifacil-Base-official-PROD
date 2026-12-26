import React from "react";

type Variant = "wave" | "think" | "celebrate" | "box" | "trophy" | "phone" | "plan" | "point" | "scratch" | "community" | "result" | "correct" | "wrong";
type Pose = "round" | "bust";
type Appearance = "cap" | "bun";

interface PasseiCharacterProps {
  variant?: Variant;
  pose?: Pose;
  appearance?: Appearance;
  className?: string;
  label?: string;
  bodyColor?: string;
  hairColor?: string;
  skinColor?: string;
  backgroundColor?: string;
}

/**
 * Personagens próprios do Passei Fácil: pessoas redondinhas, cor chapada,
 * sem fundo, bracinhos/mãozinhas animados em SVG/CSS leve.
 * Sem livro/caderno mascote e sem coruja.
 */
const PasseiCharacter: React.FC<PasseiCharacterProps> = ({
  variant = "wave",
  pose = "round",
  appearance = "cap",
  className = "h-24 w-24",
  label = "Personagem do Passei Fácil",
  bodyColor = "#ff9600",
  hairColor = "#3c3c3c",
  skinColor = "#f2c49b",
  backgroundColor = "#1cb0f6",
}) => {
  const clipId = React.useId().replace(/:/g, "");
  const glove = variant === "box";
  const armsUp = ["celebrate", "trophy", "plan", "result", "correct"].includes(variant);
  const bodyClass =
    variant === "plan" ? "pf-plan-jump" :
    variant === "point" ? "pf-point-lean" :
    variant === "scratch" || variant === "think" ? "pf-think-tilt" :
    variant === "community" || variant === "phone" ? "pf-community-sway" :
    variant === "result" || variant === "trophy" ? "pf-result-bounce" :
    variant === "correct" ? "pf-correct-pop" :
    variant === "wrong" ? "pf-wrong-shake" : "pf-bob";
  const leftArmClass =
    variant === "wave" || variant === "community"
      ? "pf-arm-wave"
      : variant === "plan"
        ? "pf-arm-plan-left"
        : variant === "correct"
          ? "pf-arm-correct-left"
          : armsUp
            ? "pf-arm-up-left"
            : glove
              ? "pf-arm-box-left"
              : "pf-arm-idle";
  const rightArmClass =
    variant === "point"
      ? "pf-arm-point"
      : variant === "scratch" || variant === "think"
        ? "pf-arm-scratch"
        : variant === "community" || variant === "phone"
          ? "pf-arm-phone"
          : variant === "plan"
            ? "pf-arm-plan-right"
            : variant === "correct"
              ? "pf-arm-correct-right"
              : armsUp
                ? "pf-arm-up-right"
                : glove
                  ? "pf-arm-box-right"
                  : "pf-arm-idle-delay";

  if (pose === "bust") {
    return (
      <svg viewBox="0 0 160 160" role="img" aria-label={label} className={className}>
        <defs>
          <clipPath id={clipId}>
            <rect x="4" y="4" width="152" height="152" rx="28" />
          </clipPath>
        </defs>
        <g clipPath={`url(#${clipId})`}>
          <rect x="4" y="4" width="152" height="152" rx="28" fill={backgroundColor} />
          {variant !== "phone" && variant !== "community" && <circle cx="80" cy="18" r="12" fill="#84d8ff" />}
          {(variant === "phone" || variant === "community") && (
            <g fill={hairColor}>
              <ellipse cx="39" cy="92" rx="11" ry="34" />
              <ellipse cx="121" cy="92" rx="11" ry="34" />
              <circle cx="39" cy="70" r="10" /><circle cx="39" cy="92" r="10" /><circle cx="39" cy="114" r="9" />
              <circle cx="121" cy="70" r="10" /><circle cx="121" cy="92" r="10" /><circle cx="121" cy="114" r="9" />
            </g>
          )}
          <path d="M18 160c6-38 30-56 62-56s56 18 62 56Z" fill={bodyColor} />
          <circle cx="38" cy="78" r="11" fill={skinColor} />
          <circle cx="122" cy="78" r="11" fill={skinColor} />
          <rect x="42" y="34" width="76" height="78" rx="34" fill={skinColor} />
          {variant === "phone" || variant === "community" ? (
            <path d="M42 68c0-24 15-38 38-38s38 14 38 38c-13-10-25-14-38-14S55 58 42 68Z" fill={hairColor} />
          ) : (
            <g>
              <path d="M40 66c0-28 17-44 40-44s40 16 40 44c-13-8-26-12-40-12S53 58 40 66Z" fill="#1cb0f6" />
              <rect x="38" y="54" width="84" height="16" rx="8" fill="#1899d6" />
              <path d="M80 31l3.2 6.8 7.3 1-5.3 5.1 1.3 7.2L80 47.7l-6.5 3.4 1.3-7.2-5.3-5.1 7.3-1Z" fill="#84d8ff" />
            </g>
          )}
          <g className="pf-eyes">
            <ellipse cx="65" cy="83" rx="12" ry="14" fill="#fff" />
            <ellipse cx="96" cy="83" rx="12" ry="14" fill="#fff" />
            <ellipse cx="67" cy="85" rx="6" ry="9" fill="#1899d6" />
            <ellipse cx="98" cy="85" rx="6" ry="9" fill="#1899d6" />
            <circle cx="69" cy="81" r="2.2" fill="#fff" />
            <circle cx="100" cy="81" r="2.2" fill="#fff" />
          </g>
          <ellipse cx="52" cy="98" rx="7" ry="4.5" fill="#ff9e9e" opacity=".55" />
          <ellipse cx="109" cy="98" rx="7" ry="4.5" fill="#ff9e9e" opacity=".55" />
          <path d="M68 103c7 6 17 6 24 0" fill="none" stroke="#4b4b4b" strokeWidth="4" strokeLinecap="round" />
          {variant !== "phone" && variant !== "community" && (
            <g>
              <path d="M38 118c24 10 60 10 84 0l-4 18c-22 8-54 8-76 0Z" fill="#ffc800" />
              <path d="M96 130l18 4-5 24-17-5Z" fill="#ff9600" />
              <path d="M100 150l12 3M98 157l12 3" stroke="#ffc800" strokeWidth="3" strokeLinecap="round" />
            </g>
          )}
          {/* braços por último: mão acenando fora da trança e mão do celular visíveis */}
          <g className="pf-arm-wave" style={{ transformOrigin: "48px 132px" }}>
            <path d="M48 132 31 82" stroke={bodyColor} strokeWidth="20" strokeLinecap="round" />
            <circle cx="29" cy="76" r="11" fill={skinColor} />
            <path d="M21 68v-9M29 66l2-9M37 69l6-7" stroke={skinColor} strokeWidth="5" strokeLinecap="round" />
          </g>
          <g className="pf-arm-phone" style={{ transformOrigin: "118px 126px" }}>
            <path d="M116 128l24-18" stroke={bodyColor} strokeWidth="20" strokeLinecap="round" />
            <circle cx="143" cy="107" r="11" fill={skinColor} />
            {variant === "phone" || variant === "community" ? (
              <g transform="rotate(8 143 104)">
                <rect x="132" y="84" width="24" height="40" rx="6" fill="#3c3c3c" />
                <rect x="136" y="90" width="16" height="24" rx="3" fill="#d8f3dc" />
                <path d="M139 98l4 4 7-8" fill="none" stroke="#58cc02" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" />
              </g>
            ) : (
              <path d="M150 101l8-4" stroke={skinColor} strokeWidth="6" strokeLinecap="round" />
            )}
          </g>
        </g>
      </svg>
    );
  }

  if (glove) {
    return (
      <svg viewBox="0 0 200 190" role="img" aria-label={label} className={`${className} overflow-visible`}>
        <ellipse className="pf-box-shadow" cx="100" cy="174" rx="56" ry="11" fill="#e5e5e5" />

        {/* linhas de velocidade e impactos, só nos momentos do soco */}
        <g className="pf-box-speed pf-box-speed-jab" stroke="#84d8ff" strokeWidth="5" strokeLinecap="round">
          <path d="M18 72h28M10 88h34M22 104h24" />
        </g>
        <g className="pf-box-speed pf-box-speed-cross" stroke="#ffc800" strokeWidth="5" strokeLinecap="round">
          <path d="M154 66h30M148 82h38M158 98h26" />
        </g>
        <g className="pf-box-impact pf-box-impact-left" fill="#ffc800">
          <path d="M28 48l4 10 10 1-8 7 3 10-9-6-9 6 3-10-8-7 10-1Z" />
          <circle cx="52" cy="52" r="4" fill="#ff9600" />
        </g>
        <g className="pf-box-impact pf-box-impact-right" fill="#ffc800">
          <path d="M172 42l4 10 10 1-8 7 3 10-9-6-9 6 3-10-8-7 10-1Z" />
          <circle cx="148" cy="48" r="4" fill="#ff9600" />
        </g>

        <g className="pf-box-body">
          {/* pezinhos alternando no pulinho de boxe */}
          <g className="pf-box-foot-left">
            <path d="M76 150c-8 8-14 12-24 13 4 7 22 8 34 2Z" fill="#3c3c3c" />
            <path d="M54 164h34" stroke="#fff" strokeWidth="5" strokeLinecap="round" />
          </g>
          <g className="pf-box-foot-right">
            <path d="M124 150c8 8 14 12 24 13-4 7-22 8-34 2Z" fill="#3c3c3c" />
            <path d="M112 164h34" stroke="#fff" strokeWidth="5" strokeLinecap="round" />
          </g>

          {/* tronco redondinho com faixa de short */}
          <g className="pf-box-torso">
            <circle cx="100" cy="122" r="53" fill={bodyColor} />
            <path d="M52 142c28 14 68 14 96 0-5 18-24 29-48 29s-43-11-48-29Z" fill="#1899d6" />
            <path d="M58 146c26 10 58 10 84 0" fill="none" stroke="#fff" strokeWidth="6" strokeLinecap="round" />
            <circle cx="100" cy="121" r="17" fill="#fff" opacity=".22" />
          </g>

          {/* cabeça acompanha a torção de cada golpe */}
          <g className="pf-box-head">
            <circle cx="100" cy="82" r="44" fill={skinColor} />
            <g fill={hairColor}>
              <circle cx="66" cy="55" r="20" /><circle cx="80" cy="37" r="22" />
              <circle cx="101" cy="31" r="23" /><circle cx="122" cy="39" r="21" />
              <circle cx="134" cy="58" r="19" /><circle cx="100" cy="52" r="25" />
            </g>
            {/* expressão meio-termo: animado e confiante, sem euforia */}
            <path d="M69 75c6-4 13-5 19-2M112 73c6-3 13-2 19 2" fill="none" stroke="#4b4b4b" strokeWidth="4" strokeLinecap="round" />
            <g className="pf-eyes">
              <ellipse cx="79" cy="88" rx="8.5" ry="10" fill="#fff" />
              <ellipse cx="121" cy="88" rx="8.5" ry="10" fill="#fff" />
              <ellipse cx="81.5" cy="89.5" rx="4" ry="5.5" fill="#3c3c3c" />
              <ellipse cx="123.5" cy="89.5" rx="4" ry="5.5" fill="#3c3c3c" />
              <circle cx="83" cy="86.5" r="1.4" fill="#fff" />
              <circle cx="125" cy="86.5" r="1.4" fill="#fff" />
            </g>
            <path d="M100 96l-4 7h8Z" fill="#000" opacity=".14" />
            <ellipse cx="66" cy="103" rx="6" ry="4" fill="#ff7b7b" opacity=".22" />
            <ellipse cx="134" cy="103" rx="6" ry="4" fill="#ff7b7b" opacity=".22" />
            <path d="M88 108c7 6 17 6 24 0" fill="none" stroke="#4b4b4b" strokeWidth="4.5" strokeLinecap="round" />
          </g>

          {/* jab e gancho esquerdo: braço estica e luva vem para frente */}
          <g className="pf-arm-box-left">
            <path d="M62 119C48 113 39 106 31 96" fill="none" stroke={bodyColor} strokeWidth="23" strokeLinecap="round" />
            <path d="M45 108l-9-8" stroke="#fff" strokeWidth="9" strokeLinecap="round" />
            <ellipse cx="28" cy="91" rx="20" ry="25" fill="#ff4b4b" transform="rotate(-18 28 91)" />
            <ellipse cx="15" cy="101" rx="9" ry="14" fill="#e03131" transform="rotate(-28 15 101)" />
            <ellipse cx="21" cy="80" rx="7" ry="11" fill="#ff8a8a" transform="rotate(-18 21 80)" />
            <path d="M20 104c7 5 16 5 23 0" fill="none" stroke="#c92a2a" strokeWidth="4" strokeLinecap="round" />
          </g>

          {/* direto e gancho direito, em outro tempo da sequência */}
          <g className="pf-arm-box-right">
            <path d="M138 119c14-6 23-13 31-23" fill="none" stroke={bodyColor} strokeWidth="23" strokeLinecap="round" />
            <path d="M155 108l9-8" stroke="#fff" strokeWidth="9" strokeLinecap="round" />
            <ellipse cx="172" cy="91" rx="20" ry="25" fill="#ff4b4b" transform="rotate(18 172 91)" />
            <ellipse cx="185" cy="101" rx="9" ry="14" fill="#e03131" transform="rotate(28 185 101)" />
            <ellipse cx="165" cy="80" rx="7" ry="11" fill="#ff8a8a" transform="rotate(18 165 80)" />
            <path d="M157 104c7 5 16 5 23 0" fill="none" stroke="#c92a2a" strokeWidth="4" strokeLinecap="round" />
          </g>
        </g>
      </svg>
    );
  }

  return (
    <svg viewBox="0 0 180 180" role="img" aria-label={label} className={className}>
      <ellipse className={glove ? "pf-box-shadow" : undefined} cx="90" cy="158" rx="52" ry="12" fill="#e5e5e5" />
      <g className={glove ? "pf-box-body" : bodyClass}>
        {!glove && (
          <>
            {/* braço esquerdo */}
            <g className={leftArmClass} style={{ transformOrigin: "48px 104px" }}>
              <path d="M50 104 24 78" stroke={bodyColor} strokeWidth="22" strokeLinecap="round" />
              <circle cx="22" cy="74" r="11" fill={skinColor} />
            </g>
            {/* braço direito */}
            <g className={rightArmClass} style={{ transformOrigin: "132px 104px" }}>
              <path d="M130 104l26-26" stroke={bodyColor} strokeWidth="22" strokeLinecap="round" />
              <circle cx="158" cy="74" r="11" fill={skinColor} />
              {variant === "point" && <path d="M166 68l12-7" stroke={skinColor} strokeWidth="7" strokeLinecap="round" />}
            </g>
          </>
        )}

        {/* corpo redondinho visto levemente de cima */}
        <circle cx="90" cy="112" r="52" fill={bodyColor} />
        <g className={variant === "wrong" ? "pf-head-shake" : variant === "scratch" || variant === "think" ? "pf-head-scratch" : undefined}>
        <circle cx="90" cy="82" r="43" fill={skinColor} />
        {glove ? (
          <g fill={hairColor}>
            <circle cx="58" cy="55" r="19" /><circle cx="72" cy="38" r="21" />
            <circle cx="92" cy="32" r="22" /><circle cx="112" cy="40" r="20" />
            <circle cx="124" cy="58" r="18" /><circle cx="90" cy="52" r="24" />
          </g>
        ) : appearance === "bun" ? (
          <>
            {/* visual anterior mantido só onde pedido, como na missão de 5 */}
            <path d="M47 78c-2-34 18-54 43-54s45 20 43 54c-13-13-27-19-43-19S60 65 47 78Z" fill={hairColor} />
            <circle cx="90" cy="25" r="15" fill={hairColor} />
          </>
        ) : (
          <g>
            {/* boné azul com pompom e estrela, no lugar do coque */}
            <circle cx="90" cy="27" r="12" fill="#84d8ff" />
            <path d="M45 76c-1-31 19-49 45-49s46 18 45 49c-14-9-29-13-45-13S59 67 45 76Z" fill="#1cb0f6" />
            <rect x="42" y="62" width="96" height="17" rx="8.5" fill="#1899d6" />
            <path d="M90 38l3.6 7.6 8.2 1.1-6 5.7 1.5 8.1L90 56.7l-7.3 3.8 1.5-8.1-6-5.7 8.2-1.1Z" fill="#84d8ff" />
          </g>
        )}

        {appearance === "bun" && !glove ? (
          <>
            <path d="M62 76c5-4 12-4 17 0M101 76c5-4 12-4 17 0" fill="none" stroke="#4b4b4b" strokeWidth="5" strokeLinecap="round" />
            <g className="pf-eyes">
              <path d="M60 90c6 5 15 5 21 0-3 8-18 8-21 0Z" fill="#fff" />
              <path d="M99 90c6 5 15 5 21 0-3 8-18 8-21 0Z" fill="#fff" />
              <circle cx="74" cy="92" r="4" fill="#3c3c3c" />
              <circle cx="113" cy="92" r="4" fill="#3c3c3c" />
            </g>
            {variant === "wrong" ? (
              <path d="M82 110c5-4 11-4 16 0" fill="none" stroke="#4b4b4b" strokeWidth="4" strokeLinecap="round" />
            ) : (
              <path d="M84 106c4 3 8 3 12 0" fill="none" stroke="#4b4b4b" strokeWidth="4" strokeLinecap="round" />
            )}
          </>
        ) : (
          <>
            <g className="pf-eyes">
              <ellipse cx="72" cy="94" rx="11" ry="13" fill="#fff" />
              <ellipse cx="108" cy="94" rx="11" ry="13" fill="#fff" />
              <ellipse cx="74" cy="96" rx="5.5" ry="8.5" fill="#1899d6" />
              <ellipse cx="110" cy="96" rx="5.5" ry="8.5" fill="#1899d6" />
              <circle cx="76" cy="92" r="2" fill="#fff" />
              <circle cx="112" cy="92" r="2" fill="#fff" />
            </g>
            <ellipse cx="57" cy="106" rx="7" ry="4.5" fill="#ff9e9e" opacity=".55" />
            <ellipse cx="123" cy="106" rx="7" ry="4.5" fill="#ff9e9e" opacity=".55" />
            {variant === "wrong" ? (
              <path d="M82 112c5-4 11-4 16 0" fill="none" stroke="#4b4b4b" strokeWidth="4" strokeLinecap="round" />
            ) : (
              <path d="M82 110c5 4 11 4 16 0" fill="none" stroke="#4b4b4b" strokeWidth="4" strokeLinecap="round" />
            )}
            {/* cachecol amarelo do avatar */}
            <g>
              <path d="M46 122c26 11 62 11 88 0l-5 19c-24 9-54 9-78 0Z" fill="#ffc800" />
              <path d="M104 134l20 4-6 27-19-6Z" fill="#ff9600" />
              <path d="M108 157l13 4M106 164l13 4" stroke="#ffc800" strokeWidth="3.5" strokeLinecap="round" />
            </g>
          </>
        )}
        </g>

        {glove && (
          <>
            {/* Boxeador da folha aprovada: luvas vermelhas na frente,
                socando alternado para frente e para o lado. */}
            <g className="pf-arm-box-left" style={{ transformOrigin: "54px 112px" }}>
              <path d="M56 112 38 104" stroke={bodyColor} strokeWidth="21" strokeLinecap="round" />
              <ellipse cx="34" cy="102" rx="17" ry="21" fill="#ff4b4b" transform="rotate(-14 34 102)" />
              <ellipse cx="28" cy="94" rx="6" ry="9" fill="#ff7b7b" transform="rotate(-14 28 94)" />
            </g>
            <g className="pf-arm-box-right" style={{ transformOrigin: "126px 112px" }}>
              <path d="M124 112l18-8" stroke={bodyColor} strokeWidth="21" strokeLinecap="round" />
              <ellipse cx="146" cy="102" rx="17" ry="21" fill="#ff4b4b" transform="rotate(14 146 102)" />
              <ellipse cx="140" cy="94" rx="6" ry="9" fill="#ff7b7b" transform="rotate(14 140 94)" />
            </g>
          </>
        )}

        {(variant === "trophy" || variant === "result") && (
          <g className="pf-trophy">
            <path d="M132 38h34l-5 28c-2 10-22 10-24 0Z" fill="#ffc800" />
            <path d="M132 46c-13-8-20 12-4 17M166 46c13-8 20 12 4 17" fill="none" stroke="#ffc800" strokeWidth="7" strokeLinecap="round" />
            <rect x="145" y="66" width="8" height="14" rx="3" fill="#ff9600" />
            <rect x="134" y="80" width="30" height="8" rx="4" fill="#ff9600" />
          </g>
        )}
        {(variant === "phone" || variant === "community") && (
          <g transform="rotate(8 140 95)">
            <rect x="126" y="72" width="28" height="46" rx="7" fill="#3c3c3c" />
            <rect x="131" y="78" width="18" height="30" rx="3" fill="#ddf4ff" />
          </g>
        )}
        {(variant === "plan" || variant === "correct") && (
          <g className="pf-sparkles" fill="#ffc800">
            <path d="M24 34l3 8 8 3-8 3-3 8-3-8-8-3 8-3Z" />
            <circle cx="156" cy="38" r="5" fill="#1cb0f6" />
            <circle cx="146" cy="20" r="4" fill="#ff9600" />
          </g>
        )}
        {variant === "result" && (
          <g className="pf-confetti" aria-hidden="true">
            <rect x="22" y="18" width="7" height="12" rx="2" fill="#58cc02" transform="rotate(18 25 24)" />
            <rect x="48" y="8" width="7" height="12" rx="2" fill="#1cb0f6" transform="rotate(-16 51 14)" />
            <circle cx="126" cy="14" r="5" fill="#ff9600" />
            <rect x="150" y="28" width="7" height="12" rx="2" fill="#a570ff" transform="rotate(24 153 34)" />
          </g>
        )}
      </g>
    </svg>
  );
};

export default PasseiCharacter;

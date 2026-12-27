import React from "react";

export interface PasseiAvatarOption {
  id: string;
  label: string;
  background: string;
  body: string;
  skin: string;
  hair: string;
  hairStyle: "bun" | "braids" | "short" | "curly" | "long" | "cap" | "beanie" | "mohawk";
  eyeColor: string;
  accessory?: "glasses" | "scarf" | "freckles" | "star";
}

export const PASSEI_AVATAR_PREFIX = "passei-avatar:";

export const PASSEI_AVATARS: PasseiAvatarOption[] = [
  { id: "laranja-coque", label: "Laranja de coque", background: "#ffe3b3", body: "#ff9600", skin: "#f2c49b", hair: "#2f2f2f", hairStyle: "bun", eyeColor: "#3c3c3c" },
  { id: "rosa-trancas", label: "Rosa de tranças", background: "#ffd6ec", body: "#ff86c8", skin: "#8d5524", hair: "#241611", hairStyle: "braids", eyeColor: "#3c3c3c" },
  { id: "azul-cachecol", label: "Azul de cachecol", background: "#d8f3ff", body: "#1cb0f6", skin: "#f6cfae", hair: "#315a9e", hairStyle: "beanie", eyeColor: "#315a9e", accessory: "scarf" },
  { id: "verde-crespo", label: "Verde crespo", background: "#dcf7c9", body: "#58cc02", skin: "#6f4423", hair: "#1f1f1f", hairStyle: "curly", eyeColor: "#3c3c3c" },
  { id: "roxo-bone", label: "Roxo de boné", background: "#eadcff", body: "#a570ff", skin: "#f2c49b", hair: "#3c2a4d", hairStyle: "cap", eyeColor: "#6b46c1" },
  { id: "amarelo-oculos", label: "Amarelo de óculos", background: "#fff3bf", body: "#ffc800", skin: "#c68642", hair: "#2f2f2f", hairStyle: "curly", eyeColor: "#3c3c3c", accessory: "glasses" },
  { id: "azul-curto", label: "Azul de cabelo curto", background: "#d3f9d8", body: "#12b5a5", skin: "#f6cfae", hair: "#263238", hairStyle: "short", eyeColor: "#2f9e44", accessory: "freckles" },
  { id: "vermelho-longo", label: "Vermelho de cabelo longo", background: "#ffe0e0", body: "#ff4b4b", skin: "#8d5524", hair: "#3b2314", hairStyle: "long", eyeColor: "#3c3c3c" },
  { id: "turquesa-moicano", label: "Turquesa de moicano", background: "#d0f4ff", body: "#00b8d9", skin: "#a0662c", hair: "#173f5f", hairStyle: "mohawk", eyeColor: "#173f5f" },
  { id: "verde-estrela", label: "Verde estrela", background: "#e6fcf5", body: "#20c997", skin: "#f2c49b", hair: "#5f3dc4", hairStyle: "bun", eyeColor: "#5f3dc4", accessory: "star" },
  { id: "rosa-curto", label: "Rosa de cabelo curto", background: "#fff0f6", body: "#f06595", skin: "#6f4423", hair: "#1f1f1f", hairStyle: "short", eyeColor: "#3c3c3c", accessory: "freckles" },
  { id: "laranja-oculos", label: "Laranja de óculos", background: "#fff4e6", body: "#fd7e14", skin: "#f6cfae", hair: "#7a3b12", hairStyle: "long", eyeColor: "#7a3b12", accessory: "glasses" },
];

export const encodePasseiAvatar = (id: string) => `${PASSEI_AVATAR_PREFIX}${id}`;

export function passeiAvatarFromValue(value?: string | null): PasseiAvatarOption | null {
  if (!value?.startsWith(PASSEI_AVATAR_PREFIX)) return null;
  const id = value.slice(PASSEI_AVATAR_PREFIX.length);
  return PASSEI_AVATARS.find((avatar) => avatar.id === id) || PASSEI_AVATARS[0];
}

export function isPasseiAvatarValue(value?: string | null) {
  return Boolean(passeiAvatarFromValue(value));
}

function Hair({ option }: { option: PasseiAvatarOption }) {
  const { hair, hairStyle } = option;
  if (hairStyle === "braids") {
    return (
      <g fill={hair}>
        <path d="M42 70c0-25 17-42 38-42s38 17 38 42c-12-11-25-16-38-16S54 59 42 70Z" />
        <ellipse cx="39" cy="96" rx="10" ry="32" />
        <ellipse cx="121" cy="96" rx="10" ry="32" />
        <circle cx="39" cy="76" r="10" /><circle cx="39" cy="98" r="10" /><circle cx="39" cy="120" r="9" />
        <circle cx="121" cy="76" r="10" /><circle cx="121" cy="98" r="10" /><circle cx="121" cy="120" r="9" />
      </g>
    );
  }
  if (hairStyle === "long") {
    return <path d="M38 132V72c0-27 18-44 42-44s42 17 42 44v60l-18-10V68c-15-10-33-10-48 0v54Z" fill={hair} />;
  }
  if (hairStyle === "curly") {
    return (
      <g fill={hair}>
        <circle cx="52" cy="55" r="18" /><circle cx="72" cy="42" r="20" /><circle cx="94" cy="42" r="20" />
        <circle cx="110" cy="56" r="18" /><path d="M42 72c2-24 18-38 38-38s36 14 38 38c-12-11-25-16-38-16S54 61 42 72Z" />
      </g>
    );
  }
  if (hairStyle === "cap") {
    return (
      <g>
        <path d="M40 64c3-23 19-36 40-36s37 13 40 36Z" fill={hair} />
        <path d="M28 68c25-9 79-9 104 0-5 10-99 10-104 0Z" fill={option.body} />
        <circle cx="80" cy="28" r="7" fill={option.body} />
      </g>
    );
  }
  if (hairStyle === "beanie") {
    return (
      <g>
        <path d="M38 66c2-26 19-42 42-42s40 16 42 42Z" fill="#2f80ed" />
        <rect x="36" y="58" width="88" height="16" rx="8" fill="#1b5fc1" />
        <circle cx="80" cy="22" r="11" fill="#a9d8ff" />
        <path d="m80 39 3.5 7 7.5 1-5.5 5 1.5 7.5L80 56l-7 3.5L74.5 52 69 47l7.5-1Z" fill="#8ecbff" />
      </g>
    );
  }
  if (hairStyle === "mohawk") {
    return <path d="M66 62c-4-24 4-42 14-50 10 8 18 26 14 50-9-7-19-7-28 0Z" fill={hair} />;
  }
  return (
    <g fill={hair}>
      {hairStyle === "bun" && <circle cx="80" cy="24" r="16" />}
      <path d="M42 70c0-25 17-42 38-42s38 17 38 42c-12-11-25-16-38-16S54 59 42 70Z" />
    </g>
  );
}

export function PasseiAvatarDrawing({
  option,
  className = "h-16 w-16", gesture = false,
  label,
}: {
  option: PasseiAvatarOption;
  className?: string;
  label?: string; gesture?: boolean;
}) {
  const clipId = React.useId().replace(/:/g, "");
  return (
    <svg viewBox="0 0 160 160" role="img" aria-label={label || option.label} className={`${className}${gesture ? ` pf-avatar-gesto pf-gesto-${option.id}` : ""}`}>
      <defs>
        <clipPath id={clipId}><circle cx="80" cy="80" r="78" /></clipPath>
      </defs>
      <g clipPath={`url(#${clipId})`}>
        <circle cx="80" cy="80" r="78" fill={option.background} />         <g className={gesture ? "pf-avatar-corpo" : undefined}>
        <path d="M14 160c7-37 32-55 66-55s59 18 66 55Z" fill={option.body} />
        <circle cx="39" cy="82" r="11" fill={option.skin} />
        <circle cx="121" cy="82" r="11" fill={option.skin} />
        <rect x="42" y="36" width="76" height="82" rx="34" fill={option.skin} />
        <Hair option={option} />
        <g className="pf-eyes">
          <ellipse cx="65" cy="82" rx="13" ry="16" fill="#fff" />
          <ellipse cx="96" cy="82" rx="13" ry="16" fill="#fff" />
          <ellipse cx="69" cy="84" rx="5.5" ry="9" fill={option.eyeColor} />
          <ellipse className="pf-olho-pisca" cx="100" cy="84" rx="5.5" ry="9" fill={option.eyeColor} />
          <circle cx="71" cy="80" r="2" fill="#fff" />
          <circle cx="102" cy="80" r="2" fill="#fff" />
        </g>
        <path d="M80 91l-5 9h10Z" fill="#d98c5f" />
        <path d="M68 107c7 6 17 6 24 0" fill="none" stroke="#4b4b4b" strokeWidth="4" strokeLinecap="round" />
        {option.accessory === "freckles" && (
          <g fill="#c47b4a"><circle cx="53" cy="98" r="2" /><circle cx="60" cy="101" r="2" /><circle cx="101" cy="101" r="2" /><circle cx="108" cy="98" r="2" /></g>
        )}
        {option.accessory === "glasses" && (
          <g fill="none" stroke="#3c3c3c" strokeWidth="5">
            <circle cx="65" cy="82" r="18" /><circle cx="96" cy="82" r="18" /><path d="M83 82h-5M47 78l-8-4M114 78l8-4" />
          </g>
        )}
        {option.accessory === "scarf" && (
          <g>
            <path d="M39 122c24 13 58 13 82 0l-5 24H44Z" fill="#ffe066" />
            <path d="M98 132h24l-4 28H94Z" fill="#ffd43b" />
            <path d="m109 140 2.5 5 5.5.8-4 3.9.9 5.5-4.9-2.6-4.9 2.6.9-5.5-4-3.9 5.5-.8Z" fill="#1cb0f6" />
          </g>
        )}
        {option.accessory === "star" && (
          <path d="m112 42 3.5 7 7.5 1-5.5 5 1.5 7.5-7-3.5-7 3.5 1.5-7.5-5.5-5 7.5-1Z" fill="#ffc800" />
        )}
      </g>
    {gesture && option.id === "laranja-coque" && (<g className="pf-mao-acena"><path d="M112 134c12-6 16-18 14-32" fill="none" stroke={option.body} strokeWidth="13" strokeLinecap="round" /><circle cx="126" cy="96" r="10" fill={option.skin} /></g>)}         {gesture && option.id === "rosa-trancas" && (<g className="pf-joinha"><path d="M112 142c10-4 14-10 14-20" fill="none" stroke={option.body} strokeWidth="13" strokeLinecap="round" /><circle cx="126" cy="116" r="10" fill={option.skin} /><rect x="122" y="96" width="9" height="18" rx="4.5" fill={option.skin} /></g>)}         {gesture && option.id === "amarelo-oculos" && (<g className="pf-sobrancelhas" fill="none" stroke="#4b4b4b" strokeWidth="5" strokeLinecap="round"><path d="M52 58c8-5 18-5 26 0" /><path d="M84 58c8-5 18-5 26 0" /></g>)}         {gesture && option.id === "vermelho-longo" && (<path className="pf-coracao" d="M128 52c-4-10-22-10-22 3 0 10 12 16 22 24 10-8 22-14 22-24 0-13-18-13-22-3Z" fill="#ff5b7f" />)}         {gesture && option.id === "verde-estrela" && (<g className="pf-bracinhos"><path d="M48 134c-12-6-16-18-14-32" fill="none" stroke={option.body} strokeWidth="13" strokeLinecap="round" /><path d="M112 134c12-6 16-18 14-32" fill="none" stroke={option.body} strokeWidth="13" strokeLinecap="round" /><circle cx="34" cy="96" r="10" fill={option.skin} /><circle cx="126" cy="96" r="10" fill={option.skin} /></g>)}         {gesture && option.id === "laranja-oculos" && (<g className="pf-aponta"><path d="M112 140c12-2 20-6 26-14" fill="none" stroke={option.body} strokeWidth="13" strokeLinecap="round" /><circle cx="138" cy="124" r="9" fill={option.skin} /><rect x="138" y="110" width="8" height="16" rx="4" transform="rotate(35 154 112)" fill={option.skin} /></g>)} </g></svg>
  );
}

export default function PasseiAvatar({
  value,
  name = "Aluno",
  className = "h-10 w-10",
  fallbackClassName = "bg-[#0B1F3A] text-white", gesture = false,
}: {
  value?: string | null;
  name?: string;
  className?: string;
  fallbackClassName?: string; gesture?: boolean;
}) {
  const drawing = passeiAvatarFromValue(value);
  if (drawing) {
    return <PasseiAvatarDrawing option={drawing} className={`${className} shrink-0 rounded-full`} label={name} gesture={gesture} />;
  }
  if (value) {
    return <img src={value} alt={name} className={`${className} shrink-0 rounded-full object-cover`} />;
  }
  const initials = (name || "Aluno").trim().split(/\s+/).slice(0, 2).map((part) => part[0]).join("").toUpperCase() || "A";
  return (
    <span className={`${className} ${fallbackClassName} flex shrink-0 items-center justify-center rounded-full font-extrabold`} aria-label={name}>
      {initials}
    </span>
  );
}

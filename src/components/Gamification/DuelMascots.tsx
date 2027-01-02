import type { ReactNode } from "react";

export type MascotMood =
  | "waiting"
  | "countdown"
  | "cheer"
  | "punch"
  | "hurt"
  | "combo"
  | "win"
  | "lose"
  | "bruised"
  | "tie"
  | "ghost";

interface DuelArenaProps {
  leftName: string;
  rightName: string;
  leftMood: MascotMood;
  rightMood: MascotMood;
  leftLabel?: string;
  rightLabel?: string;
  combo?: number;
  countdown?: number | null;
  rightWaiting?: boolean;
  // Placar compacto acima dos mascotes: fica dentro da arena fixa,
  // então continua visível ao rolar até a questão no celular.
  topContent?: ReactNode;
}

export const duelMascotCss = `
@keyframes mascot-bounce { 0%,100%{transform:translateY(0) rotate(-1deg) scale(1.06,.92)} 30%{transform:translateY(-11px) rotate(1deg) scale(.94,1.08)} 55%{transform:translateY(-13px) rotate(1deg) scale(1,1.02)} 80%{transform:translateY(0) rotate(0) scale(1.08,.9)} }
@keyframes mascot-taunt { 0%,100%{transform:translateY(0) rotate(0) scale(1.05,.94)} 25%{transform:translateY(-8px) rotate(-4deg) scale(.95,1.07)} 55%{transform:translateY(-2px) rotate(2deg) scale(1.04,.95)} 75%{transform:translateY(-6px) rotate(4deg) scale(.96,1.06)} }
@keyframes mascot-shadow { 0%,100%{transform:translateY(0) translateX(0) scale(1.05,.94)} 25%{transform:translateY(-7px) translateX(6px) scale(.94,1.08)} 50%{transform:translateY(0) translateX(-4px) scale(1.06,.92)} 75%{transform:translateY(-7px) translateX(6px) scale(.94,1.08)} }
@keyframes mascot-cheer { 0%,100%{transform:translateY(0) scale(1.08,.9)} 35%{transform:translateY(-15px) scale(.93,1.1)} 60%{transform:translateY(-17px) scale(1,1.03)} 85%{transform:translateY(0) scale(1.09,.89)} }
@keyframes mascot-lunge { 0%{transform:translateX(0) rotate(0) scale(1.08,.92)} 18%{transform:translateX(-7px) rotate(-3deg) scale(.92,1.08)} 42%{transform:translateX(28px) rotate(6deg) scale(1.1,.96)} 68%{transform:translateX(20px) rotate(3deg) scale(1.02,1)} 100%{transform:translateX(0) rotate(0) scale(1,1)} }
@keyframes mascot-hurt { 0%,100%{transform:translateX(0) rotate(0) scale(1,1)} 15%{transform:translateX(-13px) rotate(-8deg) scale(.9,1.1)} 38%{transform:translateX(8px) rotate(6deg) scale(1.07,.93)} 62%{transform:translateX(-7px) rotate(-5deg) scale(.95,1.05)} 82%{transform:translateX(4px) rotate(2deg)} }
@keyframes mascot-win { 0%,100%{transform:translateY(0) rotate(-2deg) scale(1.09,.9)} 35%{transform:translateY(-21px) rotate(3deg) scale(.93,1.1)} 60%{transform:translateY(-23px) rotate(2deg) scale(1,1.04)} 85%{transform:translateY(0) rotate(-1deg) scale(1.1,.88)} }
@keyframes dust-puff { 0%{transform:translate(0,0) scale(.5);opacity:.55} 70%{opacity:.28} 100%{transform:translate(var(--dust-x,-16px),-7px) scale(1.5);opacity:0} }
@keyframes pow-pop { 0%{transform:scale(.2) rotate(-18deg);opacity:0} 45%{transform:scale(1.3) rotate(6deg);opacity:1} 70%{transform:scale(1.05) rotate(-3deg)} 100%{transform:scale(1.15) rotate(2deg) translateY(-8px);opacity:0} }
@keyframes arena-shake { 0%,100%{transform:translate(0,0)} 20%{transform:translate(-4px,2px) rotate(-.35deg)} 45%{transform:translate(4px,-2px) rotate(.35deg)} 70%{transform:translate(-3px,-1px)} 88%{transform:translate(2px,1px)} }
@keyframes impact-lines { 0%{transform:scale(.4);opacity:0} 40%{opacity:1} 100%{transform:scale(1.35);opacity:0} }
@keyframes impact-flash { 0%{opacity:.85} 35%{opacity:.35} 100%{opacity:0} }
@keyframes particle-fly { 0%{transform:translate(0,0) scale(1);opacity:1} 100%{transform:translate(var(--px,30px),var(--py,-30px)) scale(.3);opacity:0} }
@keyframes mascot-sad { 0%,100%{transform:translateY(5px) rotate(2deg)} 50%{transform:translateY(8px) rotate(-1deg)} }
@keyframes glove-jab { 0%,100%{transform:translate(0,0)} 50%{transform:translate(13px,-5px) scale(1.12)} }
@keyframes glove-jab-alt { 0%,100%{transform:translate(10px,-4px) scale(1.08)} 50%{transform:translate(0,2px)} }
@keyframes glove-punch { 0%{transform:translate(0,0) scale(1)} 35%{transform:translate(34px,-8px) scale(1.35)} 100%{transform:translate(0,0) scale(1)} }
@keyframes glove-up { 0%,100%{transform:translateY(0) rotate(0)} 50%{transform:translateY(-13px) rotate(-8deg)} }
@keyframes star-burst { 0%{transform:scale(.2) rotate(0);opacity:0} 35%{transform:scale(1.35) rotate(28deg);opacity:1} 100%{transform:scale(.75) rotate(75deg) translateY(-12px);opacity:0} }
@keyframes bubble-pop { 0%{transform:scale(.5) rotate(-6deg) translateY(6px);opacity:0} 60%{transform:scale(1.14) rotate(3deg) translateY(-2px);opacity:1} 82%{transform:scale(.96) rotate(1deg)} 100%{transform:scale(1) rotate(2deg);opacity:1} }
@keyframes fire-flicker { 0%,100%{transform:scale(1) rotate(-5deg)} 35%{transform:scale(1.45) rotate(6deg)} 65%{transform:scale(1.18) rotate(-3deg)} }
@keyframes ring-glow { 0%,100%{opacity:.45} 50%{opacity:1} }
.mascot{transform-origin:50% 90%}
.mascot-waiting{animation:mascot-taunt .72s ease-in-out infinite}
.mascot-countdown{animation:mascot-shadow .38s ease-in-out infinite}
.mascot-cheer{animation:mascot-cheer .62s ease-in-out infinite}
.mascot-punch,.mascot-combo{animation:mascot-lunge .72s ease-in-out both}
.mascot-hurt{animation:mascot-hurt .62s ease-in-out both}
.mascot-win{animation:mascot-win .62s ease-in-out infinite}
.mascot-lose,.mascot-bruised{animation:mascot-sad 1.5s ease-in-out infinite;filter:saturate(.55)}
@keyframes bruise-stars { 0%,100%{transform:rotate(-8deg) translateY(0);opacity:.75} 50%{transform:rotate(10deg) translateY(-4px);opacity:1} }
.bruise-stars{animation:bruise-stars 1.1s ease-in-out infinite;transform-origin:center;transform-box:fill-box}
.mascot-tie{animation:mascot-bounce 1.1s ease-in-out infinite}
.mascot-ghost{opacity:.48;filter:grayscale(.7);animation:mascot-bounce 1.4s ease-in-out infinite}
.glove{transform-box:fill-box;transform-origin:center}
.mascot-waiting .glove-front,.mascot-countdown .glove-front{animation:glove-jab .38s ease-in-out infinite}
.mascot-waiting .glove-back,.mascot-countdown .glove-back{animation:glove-jab-alt .38s ease-in-out infinite}
.mascot-cheer .glove-front,.mascot-cheer .glove-back,.mascot-win .glove-front,.mascot-win .glove-back{animation:glove-up .55s ease-in-out infinite}
.mascot-punch .glove-front,.mascot-combo .glove-front{animation:glove-punch .72s ease-in-out both}
.mascot-lose .glove-front,.mascot-lose .glove-back,.mascot-bruised .glove-front,.mascot-bruised .glove-back{transform:translateY(13px)}
.star-burst{animation:star-burst .72s ease-out both;transform-origin:center}
.speech-bubble{animation:bubble-pop .38s cubic-bezier(.2,1.5,.4,1) both;position:relative}
.combo-fire{animation:fire-flicker .3s ease-in-out infinite;display:inline-block;filter:drop-shadow(0 2px 3px rgba(249,115,22,.55))}
.dust{transform-box:fill-box;transform-origin:center;animation:dust-puff .8s ease-out infinite}
.pow-burst{animation:pow-pop .78s cubic-bezier(.2,1.6,.4,1) both;text-shadow:3px 3px 0 #7c2d12,-1px -1px 0 #7c2d12,1px -1px 0 #7c2d12,-1px 1px 0 #7c2d12}
.arena-impact{animation:arena-shake .42s ease-in-out both}
.impact-lines{animation:impact-lines .6s ease-out both;transform-origin:center}
.impact-flash{animation:impact-flash .38s ease-out both}
.impact-particle{animation:particle-fly .68s cubic-bezier(.2,.8,.4,1) both}
.ring-rope{animation:ring-glow 1.6s ease-in-out infinite}
@keyframes duel-pulse-ring { 0%{box-shadow:0 0 0 0 rgba(34,197,94,.45)} 100%{box-shadow:0 0 0 16px rgba(34,197,94,0)} }
.duel-pulse-ring{animation:duel-pulse-ring 1s ease-out infinite}
@media (prefers-reduced-motion: reduce){
  .mascot,.mascot .glove,.star-burst,.speech-bubble,.combo-fire,.ring-rope,.bruise-stars,.dust,.pow-burst,.arena-impact,.impact-lines,.impact-flash,.impact-particle{animation:none!important}
}
`;

function Star({ x, y, size, color, delay }: { x: number; y: number; size: number; color: string; delay: string }) {
  return (
    <path
      className="star-burst"
      style={{ animationDelay: delay }}
      transform={`translate(${x} ${y}) scale(${size})`}
      fill={color}
      d="M0-14 L4-4 L14-4 L6 3 L9 13 L0 7 L-9 13 L-6 3 L-14-4 L-4-4 Z"
    />
  );
}

/**
 * Mascote original do Passei Fácil: estudante redondinho de mochila,
 * faixa na cabeça e luvas de boxe. Desenho SVG próprio, leve e sem
 * imagem externa. `flip` vira o personagem para encarar o adversário.
 */
function Mascot({ mood, variant, flip }: { mood: MascotMood; variant: "green" | "orange"; flip?: boolean }) {
  const skin = variant === "green" ? "#f2b183" : "#8d5524";
  const shirt = variant === "green" ? "#22c55e" : "#f97316";
  const dark = variant === "green" ? "#14532d" : "#7c2d12";
  const hair = variant === "green" ? "#312e81" : "#111827";
  const glove = variant === "green" ? "#dc2626" : "#2563eb";
  const gloveDark = variant === "green" ? "#991b1b" : "#1e3a8a";
  const bruised = mood === "bruised" || mood === "lose";
  const sad = bruised;
  const hurt = mood === "hurt";
  const happy = mood === "win" || mood === "cheer" || mood === "punch" || mood === "combo";

  return (
    <div style={flip ? { transform: "scaleX(-1)" } : undefined}>
    <div className={`mascot mascot-${mood}`}>
      <svg viewBox="0 0 180 190" className="h-24 w-24 overflow-visible sm:h-32 sm:w-32" role="img" aria-label="Mascote estudante de luvas de boxe">
        {/* sombra / chão */}
        <ellipse cx="90" cy="176" rx="52" ry="9" fill="#0f172a" opacity="0.14" />
        {(mood === "waiting" || mood === "countdown" || mood === "cheer" || mood === "win" || mood === "punch" || mood === "combo") && (
          <g fill="#d6c7a8" aria-hidden>
            <ellipse className="dust" style={{ ["--dust-x" as any]: "-20px" }} cx="52" cy="174" rx="13" ry="6" />
            <ellipse className="dust" style={{ ["--dust-x" as any]: "20px", animationDelay: ".28s" }} cx="128" cy="174" rx="12" ry="5" />
            <ellipse className="dust" style={{ ["--dust-x" as any]: "-10px", animationDelay: ".52s" }} cx="72" cy="178" rx="9" ry="4" />
          </g>
        )}
        {/* mochila */}
        <rect x="34" y="82" width="34" height="58" rx="15" fill={variant === "green" ? "#facc15" : "#a855f7"} />
        <rect x="42" y="98" width="18" height="24" rx="7" fill="#ffffff" opacity="0.45" />
        {/* pernas e tênis */}
        <path d="M72 138 L64 166" stroke="#1e3a8a" strokeWidth="15" strokeLinecap="round" />
        <path d="M108 138 L118 166" stroke="#1e3a8a" strokeWidth="15" strokeLinecap="round" />
        <ellipse cx="58" cy="170" rx="17" ry="8" fill="#ffffff" stroke="#cbd5e1" strokeWidth="2" />
        <ellipse cx="124" cy="170" rx="17" ry="8" fill="#ffffff" stroke="#cbd5e1" strokeWidth="2" />
        {/* corpo / camiseta */}
        <path d="M52 88 Q90 70 128 88 L122 144 Q90 154 58 144 Z" fill={shirt} />
        <path d="M58 128 Q90 138 122 128 L122 144 Q90 154 58 144 Z" fill={dark} opacity="0.28" />
        {/* livro no peito */}
        <path d="M76 105 Q90 98 104 105 L104 126 Q90 119 76 126 Z" fill="#ffffff" />
        <path d="M90 101 L90 122" stroke="#cbd5e1" strokeWidth="3" />
        {/* braço de trás + luva */}
        <path d="M58 98 Q38 104 34 122" fill="none" stroke={skin} strokeWidth="13" strokeLinecap="round" />
        <g className="glove glove-back">
          <circle cx="34" cy="126" r="20" fill={glove} />
          <circle cx="27" cy="119" r="7" fill="#ffffff" opacity="0.35" />
          <rect x="42" y="118" width="10" height="18" rx="4" fill={gloveDark} />
        </g>
        {/* cabeça */}
        <circle cx="90" cy="58" r="38" fill={skin} />
        {/* cabelo */}
        <path d="M53 54 Q56 18 92 20 Q126 22 127 55 Q112 38 94 43 Q70 35 53 54Z" fill={hair} />
        {/* faixa */}
        <path d="M53 48 Q90 34 127 48 L125 60 Q90 47 55 60Z" fill={variant === "green" ? "#facc15" : "#22c55e"} />
        <circle cx="90" cy="49" r="6" fill="#ffffff" opacity="0.9" />
        {bruised && (
          <>
            {/* perdedor machucado: olho roxo, curativo e estrelinhas */}
            <ellipse cx="106" cy="73" rx="13" ry="11" fill="#7e22ce" opacity="0.55" />
            <ellipse cx="106" cy="73" rx="8" ry="7" fill="#581c87" opacity="0.45" />
            <g transform="rotate(-18 70 42)">
              <rect x="52" y="36" width="36" height="13" rx="6" fill="#fde68a" stroke="#f59e0b" strokeWidth="2" />
              <rect x="64" y="38" width="12" height="9" rx="3" fill="#ffffff" opacity="0.85" />
              <circle cx="58" cy="42" r="1.6" fill="#d97706" />
              <circle cx="82" cy="42" r="1.6" fill="#d97706" />
            </g>
            <g className="bruise-stars" fill="#facc15" stroke="#eab308" strokeWidth="1.5">
              <path d="M48 18 l2.5 5 5.5.8 -4 3.9 1 5.5 -5-2.6 -5 2.6 1-5.5 -4-3.9 5.5-.8Z" />
              <path d="M126 12 l2 4 4.5.7 -3.2 3.1.8 4.5 -4.1-2.1 -4.1 2.1.8-4.5 -3.2-3.1 4.5-.7Z" />
              <path d="M138 38 l1.7 3.4 3.8.6 -2.8 2.7.7 3.8 -3.4-1.8 -3.4 1.8.7-3.8 -2.8-2.7 3.8-.6Z" />
            </g>
          </>
        )}
        {/* olhos */}
        {hurt ? (
          <>
            <path d="M68 68 L80 78 M80 68 L68 78" stroke="#111827" strokeWidth="4" strokeLinecap="round" />
            <path d="M100 68 L112 78 M112 68 L100 78" stroke="#111827" strokeWidth="4" strokeLinecap="round" />
          </>
        ) : bruised ? (
          <>
            <path d="M66 73 Q74 78 82 73" fill="none" stroke="#111827" strokeWidth="4" strokeLinecap="round" />
            <path d="M100 67 L112 79 M112 67 L100 79" stroke="#111827" strokeWidth="4" strokeLinecap="round" />
          </>
        ) : (
          <>
            <circle cx="74" cy="72" r="5" fill="#111827" />
            <circle cx="106" cy="72" r="5" fill="#111827" />
            <circle cx="76" cy="70" r="1.7" fill="#ffffff" />
            <circle cx="108" cy="70" r="1.7" fill="#ffffff" />
          </>
        )}
        {/* sobrancelhas de luta / triste */}
        <path d={sad ? "M64 62 L82 66" : "M64 66 L82 61"} stroke="#111827" strokeWidth="4" strokeLinecap="round" />
        <path d={sad ? "M116 62 L98 66" : "M116 66 L98 61"} stroke="#111827" strokeWidth="4" strokeLinecap="round" />
        {/* bochechas e boca */}
        <circle cx="63" cy="84" r="6" fill="#fb7185" opacity="0.55" />
        <circle cx="117" cy="84" r="6" fill="#fb7185" opacity="0.55" />
        {happy ? (
          <path d="M78 86 Q90 98 102 86" fill="none" stroke="#7c2d12" strokeWidth="4" strokeLinecap="round" />
        ) : sad || hurt ? (
          <path d="M79 93 Q90 84 101 93" fill="none" stroke="#7c2d12" strokeWidth="4" strokeLinecap="round" />
        ) : (
          <path d="M80 89 Q90 94 100 89" fill="none" stroke="#7c2d12" strokeWidth="4" strokeLinecap="round" />
        )}
        {bruised && (
          <g transform="rotate(24 118 88)">
            <rect x="106" y="83" width="24" height="10" rx="5" fill="#fde68a" stroke="#f59e0b" strokeWidth="2" />
            <rect x="114" y="85" width="8" height="6" rx="2" fill="#ffffff" opacity="0.85" />
          </g>
        )}
        {/* braço da frente + luva grande */}
        <path d="M122 98 Q142 96 148 82" fill="none" stroke={skin} strokeWidth="14" strokeLinecap="round" />
        <g className="glove glove-front">
          <circle cx="152" cy="78" r="24" fill={glove} />
          <circle cx="143" cy="68" r="8" fill="#ffffff" opacity="0.38" />
          <rect x="128" y="70" width="11" height="20" rx="5" fill={gloveDark} />
        </g>
        {mood === "win" && (
          <g>
            <path d="M132 18 h28 l-4 24 q-10 10-20 0Z" fill="#facc15" stroke="#eab308" strokeWidth="3" />
            <path d="M132 24 q-14-2-10 10 q3 9 14 6 M160 24 q14-2 10 10 q-3 9-14 6" fill="none" stroke="#eab308" strokeWidth="4" />
            <rect x="143" y="44" width="6" height="12" fill="#eab308" />
            <rect x="134" y="56" width="24" height="6" rx="3" fill="#ca8a04" />
          </g>
        )}
      </svg>
    </div>
    </div>
  );
}

const TAUNTS_LEFT = ["Vem pra luta! 🥊", "Tá com medo? 😏", "Eu estudei, hein! 📚", "Bora ver quem sabe! 🔥"];
const TAUNTS_RIGHT = ["Tô pronto! 💪", "Pode vir! 🥊", "Hoje eu ganho! 😤", "Sem moleza! 🔥"];
function speechFor(mood: MascotMood, side: "left" | "right", name = "") {
  // Provocação variada por jogador, sem trocar a cada render.
  const seed = [...name].reduce((acc, ch) => acc + ch.charCodeAt(0), 0);
  if (mood === "waiting") return (side === "left" ? TAUNTS_LEFT : TAUNTS_RIGHT)[seed % 4];
  if (mood === "countdown") return "Aquecendo...";
  if (mood === "punch") return "POW! ⭐";
  if (mood === "hurt") return "Ai! 😵";
  if (mood === "combo") return "Combo! 🔥";
  if (mood === "win") return "Ganhei! 🏆";
  if (mood === "lose" || mood === "bruised") return "Ai... tô machucado 🩹";
  if (mood === "tie") return "Empatou! 🤝";
  if (mood === "ghost") return "Cadê meu rival?";
  return null;
}

/** Ringue do duelo: dois mascotes originais de luva, um de cada lado. */
export default function DuelArena({
  leftName, rightName, leftMood, rightMood, leftLabel, rightLabel,
  combo = 0, countdown, rightWaiting, topContent,
}: DuelArenaProps) {
  const effectiveRightMood: MascotMood = rightWaiting ? "ghost" : rightMood;
  const leftSpeech = speechFor(leftMood, "left", leftName);
  const rightSpeech = speechFor(effectiveRightMood, "right", rightName);
  const firstName = (n: string) => (n || "").trim().split(" ")[0] || n;
  const starSide = leftMood === "punch" || leftMood === "combo" ? "right"
    : rightMood === "punch" || rightMood === "combo" ? "left" : null;

  const impact = starSide !== null;

  return (
    <div className={`relative z-0 mt-4 overflow-hidden rounded-3xl border-2 border-green-200 bg-gradient-to-b from-sky-100 via-emerald-50 to-amber-50 px-2 pb-3 pt-5 shadow-md sm:px-5 ${impact ? "arena-impact" : ""}`}>
      <style>{duelMascotCss}</style>
      {topContent && <div className="relative z-40 -mt-2 mb-1">{topContent}</div>}
      {/* cordas do ringue */}
      <div className="ring-rope pointer-events-none absolute inset-x-0 top-9 h-1.5 bg-red-400/70" aria-hidden />
      <div className="ring-rope pointer-events-none absolute inset-x-0 top-16 h-1.5 bg-blue-400/60" style={{ animationDelay: ".5s" }} aria-hidden />
      <div className="pointer-events-none absolute inset-x-8 bottom-14 h-10 rounded-[50%] bg-green-600/10" aria-hidden />

      {starSide && (
        <>
          <div className="impact-flash pointer-events-none absolute inset-0 z-10 bg-white" aria-hidden />
          <div aria-hidden className={`pointer-events-none absolute top-24 z-20 ${starSide === "right" ? "right-[22%]" : "left-[22%]"}`}>
            {[
              ["#facc15", "-46px", "-38px", "0s"],
              ["#fb7185", "38px", "-48px", ".05s"],
              ["#38bdf8", "54px", "6px", ".1s"],
              ["#a3e635", "-54px", "10px", ".08s"],
              ["#c084fc", "8px", "-62px", ".14s"],
              ["#fb923c", "-24px", "34px", ".12s"],
              ["#facc15", "30px", "36px", ".18s"],
            ].map(([color, px, py, delay], i) => (
              <span key={i} className="impact-particle absolute h-2.5 w-2.5 rounded-full"
                    style={{ background: color, ["--px" as any]: px, ["--py" as any]: py, animationDelay: delay }} />
            ))}
          </div>
          <svg viewBox="0 0 100 100" aria-hidden
               className={`pointer-events-none absolute top-10 z-20 h-28 w-28 ${starSide === "right" ? "right-[13%]" : "left-[13%]"}`}>
            <g className="impact-lines" stroke="#f59e0b" strokeWidth="4" strokeLinecap="round">
              <path d="M50 4 L50 18 M86 18 L76 30 M96 50 L82 50 M84 84 L74 72 M50 96 L50 82 M16 84 L26 72 M4 50 L18 50 M14 18 L24 30" />
            </g>
            <Star x={50} y={48} size={1.7} color="#facc15" delay="0s" />
            <Star x={22} y={26} size={1} color="#fb7185" delay=".08s" />
            <Star x={78} y={24} size={1.1} color="#38bdf8" delay=".14s" />
            <Star x={74} y={74} size={0.9} color="#a3e635" delay=".2s" />
            <Star x={26} y={74} size={0.8} color="#c084fc" delay=".26s" />
          </svg>
          <span aria-hidden
                className={`pow-burst pointer-events-none absolute top-16 z-30 text-4xl font-black italic tracking-tight text-yellow-300 sm:text-5xl ${
                  starSide === "right" ? "right-[10%]" : "left-[10%]"}`}>
            {combo >= 2 && starSide === "right" ? "POW! 🔥" : "POW!"}
          </span>
        </>
      )}

      <div className="relative z-10 grid grid-cols-[1fr_auto_1fr] items-end gap-1 sm:gap-3">
        <div className="flex min-w-0 flex-col items-center">
          <div className="relative z-40 mb-2 flex h-10 items-end">
            {leftSpeech && (
              <span className="speech-bubble rounded-2xl rounded-bl-sm bg-white px-2.5 py-1 shadow-md ring-1 ring-slate-200 text-[11px] font-extrabold text-slate-700 shadow sm:text-xs">
                {leftSpeech}
              </span>
            )}
          </div>
          <Mascot mood={leftMood} variant="green" />
          <p className="relative z-10 mt-3 max-w-full truncate rounded-full bg-green-600 px-3 py-1 text-xs font-extrabold text-white sm:text-sm">
            {leftLabel ? `${leftLabel} · ` : ""}{firstName(leftName)}
          </p>
          {combo >= 2 && (leftMood === "combo" || leftMood === "cheer") && (
            <p className="speech-bubble mt-1 rounded-full bg-orange-100 px-2.5 py-0.5 text-sm font-black text-orange-700 shadow">
              <span className="combo-fire text-lg">🔥</span>
              <span className="combo-fire text-lg" style={{ animationDelay: ".12s" }}>🔥</span>
              {" "}combo x{combo}
            </p>
          )}
        </div>

        <div className="flex flex-col items-center pb-12">
          <span className={`flex h-12 w-12 items-center justify-center rounded-full border-4 border-white text-sm font-black text-white shadow-lg sm:h-14 sm:w-14 ${
            countdown ? "bg-red-500" : "bg-[#0B1F3A]"}`}>
            {countdown ? countdown : "VS"}
          </span>
          <span className="mt-1 text-[10px] font-extrabold uppercase tracking-wide text-slate-500">
            {countdown ? "prepara" : "duelo"}
          </span>
        </div>

        <div className="flex min-w-0 flex-col items-center">
          <div className="relative z-40 mb-2 flex h-10 items-end">
            {rightSpeech && (
              <span className="speech-bubble rounded-2xl rounded-br-sm bg-white px-2.5 py-1 shadow-md ring-1 ring-slate-200 text-[11px] font-extrabold text-slate-700 shadow sm:text-xs">
                {rightSpeech}
              </span>
            )}
          </div>
          <Mascot mood={effectiveRightMood} variant="orange" flip />
          <p className="relative z-10 mt-3 max-w-full truncate rounded-full bg-orange-500 px-3 py-1 text-xs font-extrabold text-white sm:text-sm">
            {rightLabel ? `${rightLabel} · ` : ""}{firstName(rightName)}
          </p>
        </div>
      </div>
    </div>
  );
}

/** Mascote avulso, para o aviso global do desafiado. */
export { Mascot as DuelMascot };

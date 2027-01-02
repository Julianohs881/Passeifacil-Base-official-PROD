import { useRef, useState, type ReactNode } from "react";
import { Camera, FolderOpen, Image as ImageIcon, X } from "lucide-react";

// Telinha nossa no lugar do menu cinza do celular ao enviar arquivo.
export default function EscolherArquivo({ accept, onFile, className, ariaLabel, disabled, children, onDragOver, onDragLeave, onDrop }: {
  accept: string; onFile: (f?: File | null) => void; className?: string; ariaLabel?: string; disabled?: boolean; children: ReactNode;
  onDragOver?: React.DragEventHandler; onDragLeave?: React.DragEventHandler; onDrop?: React.DragEventHandler;
}) {
  const [aberto, setAberto] = useState(false);
  const cameraRef = useRef<HTMLInputElement>(null);
  const fotoRef = useRef<HTMLInputElement>(null);
  const arquivoRef = useRef<HTMLInputElement>(null);
  const soImagem = accept === "image/*";
  const soPdf = accept === "application/pdf";
  const pegar = (e: React.ChangeEvent<HTMLInputElement>) => { onFile(e.target.files?.[0]); e.target.value = ""; };
  const abrir = () => {
    if (disabled) return;
    if (window.matchMedia("(pointer: coarse)").matches || window.innerWidth < 768) setAberto(true);
    else arquivoRef.current?.click();
  };
  const escolher = (ref: React.RefObject<HTMLInputElement>) => { setAberto(false); setTimeout(() => ref.current?.click(), 50); };
  const opcao = "flex w-full items-center gap-3 rounded-2xl border-2 border-[#E5E5E5] bg-white px-4 py-3.5 text-left text-[15px] font-extrabold text-[#3c3c3c] shadow-[0_3px_0_#E5E5E5] active:translate-y-[2px] active:shadow-none";
  const icone = "flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-[#58CC02] text-white";
  return (
    <>
      <button type="button" onClick={abrir} disabled={disabled} aria-label={ariaLabel} className={className}
        onDragOver={onDragOver} onDragLeave={onDragLeave} onDrop={onDrop}>{children}</button>
      <input ref={cameraRef} type="file" accept="image/*" capture="environment" className="hidden" onChange={pegar} disabled={disabled} />
      <input ref={fotoRef} type="file" accept="image/*" className="hidden" onChange={pegar} disabled={disabled} />
      <input ref={arquivoRef} type="file" accept={accept} className="hidden" onChange={pegar} disabled={disabled} />
      {aberto && (
        <div className="fixed inset-0 z-[100] flex items-end justify-center bg-black/40 p-3 sm:items-center" role="dialog" aria-modal="true" aria-label="Enviar arquivo" onClick={() => setAberto(false)}>
          <div className="w-full max-w-sm rounded-[1.75rem] border-2 border-[#E5E5E5] bg-white p-4 shadow-xl" onClick={(e) => e.stopPropagation()}>
            <div className="mb-3 flex items-center justify-between">
              <span className="text-lg font-black text-[#46A302]">Enviar sua prova</span>
              <button type="button" aria-label="Fechar" onClick={() => setAberto(false)} className="rounded-full border-2 border-[#E5E5E5] bg-white p-1.5 text-gray-500"><X className="h-4 w-4" /></button>
            </div>
            <div className="grid gap-2.5">
              {!soPdf && <button type="button" className={opcao} onClick={() => escolher(cameraRef)}><span className={icone}><Camera className="h-5 w-5" /></span>Tirar foto</button>}
              {!soPdf && <button type="button" className={opcao} onClick={() => escolher(fotoRef)}><span className={icone}><ImageIcon className="h-5 w-5" /></span>Escolher foto</button>}
              <button type="button" className={opcao} onClick={() => escolher(arquivoRef)}><span className={icone}><FolderOpen className="h-5 w-5" /></span>{soImagem ? "Escolher arquivo" : soPdf ? "Escolher PDF" : "Escolher arquivo"}</button>
            </div>
          </div>
        </div>
      )}
    </>
  );
}

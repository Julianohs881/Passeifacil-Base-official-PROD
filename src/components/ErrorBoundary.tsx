import React from "react";

type Props = {
  children: React.ReactNode;
  fallback?: React.ReactNode;
};

type State = { hasError: boolean };

// Um erro em componente global (ex.: aviso de duelo) não pode
// derrubar o app inteiro e deixar a tela branca para o aluno.
export default class ErrorBoundary extends React.Component<Props, State> {
  state: State = { hasError: false };

  static getDerivedStateFromError(): State {
    return { hasError: true };
  }

  componentDidCatch(error: unknown) {
    console.error("Erro de tela isolado pelo ErrorBoundary:", error);
  }

  render() {
    if (!this.state.hasError) return this.props.children;
    if (this.props.fallback !== undefined) return this.props.fallback;
    return (
      <div className="mx-auto flex min-h-[60vh] w-full max-w-md flex-col items-center justify-center px-4 text-center">
        <p className="text-xl font-black text-[#4b4b4b]">Algo travou nesta tela</p>
        <p className="mt-2 text-sm font-semibold text-[#777]">
          Recarregue a página para continuar. Se repetir, saia e entre de novo.
        </p>
        <button
          type="button"
          onClick={() => window.location.reload()}
          className="mt-5 rounded-2xl bg-[#58cc02] px-5 py-3 font-black uppercase text-white shadow-[0_4px_0_#46a302]"
        >
          Recarregar
        </button>
      </div>
    );
  }
}

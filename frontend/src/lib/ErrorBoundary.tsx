import { Component, ReactNode } from "react";

/** Si una pantalla falla al dibujarse, se muestra un aviso con salida en vez de dejar la página en blanco. */
export class ErrorBoundary extends Component<{ children: ReactNode }, { error: Error | null }> {
  state = { error: null as Error | null };

  static getDerivedStateFromError(error: Error) {
    return { error };
  }

  componentDidCatch(error: Error) {
    console.error("Error en la pantalla:", error);
  }

  render() {
    if (!this.state.error) return this.props.children;
    return (
      <div role="alert" className="mx-auto my-10 max-w-md rounded-2xl border border-red-200 bg-red-50 p-6 text-center text-red-900">
        <p className="text-lg font-bold">Algo salió mal en esta pantalla</p>
        <p className="mt-1 text-sm">Puedes volver a intentarlo. Si sigue pasando, avísanos para corregirlo.</p>
        <div className="mt-4 flex flex-wrap justify-center gap-2">
          <button type="button" onClick={() => this.setState({ error: null })} className="rounded-xl bg-red-700 px-4 py-2 text-sm font-semibold text-white hover:bg-red-800">Reintentar</button>
          <button type="button" onClick={() => window.location.reload()} className="rounded-xl border border-red-300 bg-white px-4 py-2 text-sm font-semibold text-red-800 hover:bg-red-100">Recargar la página</button>
        </div>
      </div>
    );
  }
}

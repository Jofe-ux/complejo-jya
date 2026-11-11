import React from "react";
import ReactDOM from "react-dom/client";
import { BrowserRouter } from "react-router-dom";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import "@fontsource-variable/plus-jakarta-sans"; // tipografía propia: sin pedir nada a Google
import App from "./App";
import { Toaster } from "./lib/toast";
import { ConfirmHost } from "./lib/confirmar";
import "./index.css";

// Los datos se consideran frescos 30 s: al cambiar de pantalla se muestran al instante desde la caché
// y se actualizan en segundo plano. Sin recargas al volver a la pestaña ni reintentos largos.
const queryClient = new QueryClient({
  defaultOptions: { queries: { staleTime: 30_000, gcTime: 10 * 60_000, refetchOnWindowFocus: false, retry: 1 } },
});

ReactDOM.createRoot(document.getElementById("root")!).render(
  <React.StrictMode>
    <QueryClientProvider client={queryClient}>
      <BrowserRouter>
        <App />
        <Toaster />
        <ConfirmHost />
      </BrowserRouter>
    </QueryClientProvider>
  </React.StrictMode>,
);

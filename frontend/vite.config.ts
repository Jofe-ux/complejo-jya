import { defineConfig, type Plugin } from "vite";
import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";

// Dirección pública del sitio (para las vistas previas al compartir, que deben llevar URL completa).
const SITE_URL = (process.env.VITE_SITE_URL || "http://localhost:5173").replace(/\/$/, "");

function direccionDelSitio(): Plugin {
  return { name: "direccion-del-sitio", transformIndexHtml: (html) => html.replaceAll("__SITE_URL__", SITE_URL) };
}

// Archivos que genera el backend a partir del logo y de los datos del complejo.
const API = process.env.VITE_PROXY_TARGET || "http://api:8000";
const delBackend = ["/favicon.ico", "/icon-192.png", "/icon-512.png", "/apple-touch-icon.png", "/og-image.png", "/site.webmanifest", "/robots.txt", "/sitemap.xml"];

export default defineConfig({
  plugins: [react(), tailwindcss(), direccionDelSitio()],
  build: {
    // Separa las librerías que casi nunca cambian: el navegador las guarda en caché entre versiones.
    rollupOptions: {
      output: {
        manualChunks: {
          react: ["react", "react-dom", "react-router-dom"],
          datos: ["@tanstack/react-query"],
        },
      },
    },
  },
  server: {
    host: "0.0.0.0",
    port: 5173,
    watch: { usePolling: true },
    proxy: Object.fromEntries(delBackend.map((r) => [r, { target: API, changeOrigin: false }])),
  },
});

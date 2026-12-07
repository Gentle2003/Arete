import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";

export default defineConfig({
  plugins: [react()],
  build: {
    rollupOptions: {
      output: {
        // Libraries change far less often than the app, so keep them in their own long cached files.
        manualChunks: {
          react: ["react", "react-dom", "react-dom/client", "react/jsx-runtime"],
          web3: ["wagmi", "viem", "@tanstack/react-query"],
        },
      },
    },
  },
});

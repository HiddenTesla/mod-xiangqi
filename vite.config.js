import { defineConfig } from "vite";

export default defineConfig({
  server: {
    port: 6174,
    strictPort: true,
    open: true,
  },
  preview: {
    port: 6174,
    strictPort: true,
  },
});

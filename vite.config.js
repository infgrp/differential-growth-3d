import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

// GitHub Pages: 빌드 결과를 docs/ 에 두고 상대 경로로 불러온다
export default defineConfig({
  plugins: [react()],
  base: './',
  build: { outDir: 'docs', emptyOutDir: true, chunkSizeWarningLimit: 2000 },
});

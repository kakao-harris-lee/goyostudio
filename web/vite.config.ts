import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';

export default defineConfig({
  plugins: [react()],
  server: {
    // 문자열 축약형은 Host를 바꿔 버려 브라우저의 Origin과 어긋난다
    proxy: { '/api/': { target: 'http://127.0.0.1:8000' } },
  },
});

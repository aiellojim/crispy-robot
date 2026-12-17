import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import { resolve } from 'node:path'

// 首頁改版的假資料檢查頁（dev/home-preview.html）只在 Vercel preview build 打包；
// production（VERCEL_ENV=production）與本機 npm run build 一律只有 index.html。
// 本機 npm run dev 不受影響（dev server 直接提供 dev/ 底下的頁面）。
const withHomePreview = globalThis.process?.env?.VERCEL_ENV === 'preview'

// https://vite.dev/config/
export default defineConfig({
  plugins: [react()],
  build: withHomePreview
    ? { rolldownOptions: { input: { main: resolve(import.meta.dirname, 'index.html'), homePreview: resolve(import.meta.dirname, 'dev/home-preview.html') } } }
    : {},
})

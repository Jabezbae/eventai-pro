import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'

// GitHub Actions(GitHub Pages) 빌드에서만 서브 경로(base)를 붙인다.
// https://jabezbae.github.io/eventai-pro/ 에서 에셋이 열리도록 하며,
// 로컬·Vercel 빌드는 기존처럼 루트('/') 그대로 동작한다.
const isGitHubPages = process.env.GITHUB_ACTIONS === 'true'

export default defineConfig({
  base: isGitHubPages ? '/eventai-pro/' : '/',
  plugins: [react()],
})

import { defineConfig, loadEnv } from 'vite'
import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'

// https://vite.dev/config/
export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, process.cwd(), '')

  return {
    plugins: [react(), tailwindcss()],

    server: {
      // Only needed for the cloud preview sandbox. Safe to delete locally.
      host: '0.0.0.0',
      allowedHosts: true,

      // DEMO ONLY: when VITE_DEMO_PROXY is set, forward Supabase REST calls to
      // a local stub so the UI can be exercised without a real project.
      // Has no effect in normal development or in production builds.
      ...(env.VITE_DEMO_PROXY
        ? {
            proxy: {
              '/rest/v1': {
                target: env.VITE_DEMO_PROXY,
                changeOrigin: true,
              },
            },
          }
        : {}),
    },

    // Repo name for GitHub Pages. Must match your GitHub repository name exactly.
    base: '/poultrycare/',
  }
})

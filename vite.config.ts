import { defineConfig, loadEnv, type ViteDevServer, type PreviewServer } from 'vite'
import { tsImport } from 'tsx/esm/api'
async function setup(server: ViteDevServer | PreviewServer) {
  const { manager } = await tsImport('./server/telegram.ts', import.meta.url)
  const api = manager(loadEnv(server.config.mode, process.cwd(), 'TELEGRAM_'))
  server.middlewares.use('/api/project', (req, res) => {
    void api(req, res)
  })
}
export default defineConfig({
  plugins: [{ name: 'project-handoff', configureServer: setup, configurePreviewServer: setup }],
  build: {
    rolldownOptions: {
      input: { site: 'index.html', configurator: 'configurator/index.html' },
      output: {
        codeSplitting: {
          groups: [
            { name: 'three-core', test: /three\.core\.js/ },
            { name: 'three-renderer', test: /three\.module\.js/ },
            { name: 'react', test: /node_modules[\\/](react|react-dom|scheduler)[\\/]/ },
            { name: 'schema', test: /node_modules[\\/]zod[\\/]/ },
          ],
        },
      },
    },
  },
})

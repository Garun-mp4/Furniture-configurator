import { defineConfig } from 'vite'
export default defineConfig({
  build: {
    rolldownOptions: {
      input: { site: 'index.html', configurator: 'configurator/index.html', platform:'app.html' },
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

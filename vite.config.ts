import { defineConfig } from 'vite'
import sharp from 'sharp'
export default defineConfig({
  plugins: [
    {
      name: 'responsive-business-cover',
      apply: 'build',
      async generateBundle() {
        for (const finish of ['walnut', 'ash', 'sand', 'graphite']) {
          const path = 'interiors/forma-' + finish
          for (const width of [640, 1120]) {
            const source = await sharp('public/' + path + '.webp')
              .resize(width)
              .webp({ quality: 82 })
              .toBuffer()
            this.emitFile({ type: 'asset', fileName: path + '-' + width + '.webp', source })
          }
        }
      },
    },
  ],
  build: {
    rolldownOptions: {
      input: { site: 'index.html', configurator: 'configurator/index.html', platform: 'app.html' },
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

import { defineConfig } from 'vite'
import sharp from 'sharp'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
export default defineConfig({
  plugins: [
    {
      // Share the landing CSS with individual storefront blocks without styling the CRM,
      // neighbouring blocks or the editor controls. Keep it in the main platform stylesheet.
      name: 'scoped-showcase',
      enforce: 'pre',
      transform(css, id) {
        if (!id.endsWith('/src/platform/showcase.css')) return
        const shared = ['site', 'sections', 'dialog']
          .map((name) => {
            const path = resolve('src/landing', name + '.css')
            this.addWatchFile(path)
            return readFileSync(path, 'utf8').replaceAll(':root', '&')
          })
          .join('\n')
        return css.replace('/* landing */', shared)
      },
    },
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

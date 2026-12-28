import { readdirSync, readFileSync } from 'fs'
import { join, resolve } from 'path'
import { defineConfig, type Plugin } from 'vite'
import { defineConfig as defineElectronConfig } from 'electron-vite'
import react from '@vitejs/plugin-react'

// The version in package.json, for the page to show (and to notice updates by).
const { version } = JSON.parse(readFileSync(resolve('package.json'), 'utf8'))

// The MIT licence's standard text, for a package that says it's MIT but ships no
// licence file.
const mitLicense = (holder: string): string => `MIT License

Copyright (c) ${holder}

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.`

// Writes third-party-notices.txt next to the page: every package the build put in
// it, with its licence text, as their licences ask. Settings > About shows it.
function thirdPartyNotices(): Plugin {
  return {
    name: 'third-party-notices',
    apply: 'build',
    generateBundle() {
      const packages = new Set<string>()
      for (const id of this.getModuleIds()) {
        const match = id.replace(/\\/g, '/').match(/^\0?(.*\/node_modules\/(?:@[^/]+\/)?[^/]+)\//)
        if (match) packages.add(match[1])
      }
      const sections = [...packages]
        .map((dir) => {
          const pkg = JSON.parse(readFileSync(join(dir, 'package.json'), 'utf8'))
          const licenseFile = readdirSync(dir).find((name) =>
            /^(licen[cs]e|copying|notice)/i.test(name)
          )
          const author = typeof pkg.author === 'string' ? pkg.author : pkg.author?.name
          // No licence file, but MIT: the MIT licence, with the author as the holder.
          const text = licenseFile
            ? readFileSync(join(dir, licenseFile), 'utf8').trim()
            : pkg.license === 'MIT'
              ? mitLicense(author ?? `the ${pkg.name} authors`)
              : null
          return {
            name: pkg.name as string,
            version: pkg.version as string,
            license: pkg.license,
            text
          }
        })
        .sort((a, b) => a.name.localeCompare(b.name))
        .map(
          ({ name, version, license, text }) =>
            `${name} ${version}\nLicense: ${license ?? 'see below'}\n\n${text ?? `(${name} ships no licence file; its package.json says ${license}.)`}`
        )
      const head =
        'Arbutus includes the following open-source software. Electron and Chromium’s own\n' +
        'licences are in LICENSE.electron.txt and LICENSES.chromium.html, next to the app.\n'
      this.emitFile({
        type: 'asset',
        fileName: 'third-party-notices.txt',
        source: [head, ...sections].join('\n\n' + '-'.repeat(78) + '\n\n') + '\n'
      })
    }
  }
}

export default defineElectronConfig({
  main: {},
  preload: {},
  renderer: defineConfig({
    resolve: {
      alias: {
        '@renderer': resolve('src/renderer/src')
      }
    },
    define: {
      __APP_VERSION__: JSON.stringify(version)
    },
    plugins: [react(), thirdPartyNotices()]
  })
})

import './check-examples.mjs'
import { build } from 'esbuild'
import { chmodSync, writeFileSync, rmSync, renameSync, readFileSync, readdirSync } from 'node:fs'
import { execFileSync } from 'node:child_process'
import { resolve, join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { buildTemplates } from './templates.mjs'

// Build off to the side. A failed typecheck leaves the last working release intact.
const target = 'dist'
const temp = '.build-' + process.pid
const modules = new Set()
const record = result => {
  for (const chunk of Object.values(result.metafile.outputs)) {
    for (const [path, value] of Object.entries(chunk.inputs)) {
      const id = path.match(/^node_modules\/((?:@[^/]+\/)?[^/]+)\//)?.[1]
      if (value.bytesInOutput && id) modules.add(id)
    }
    for (const spec of chunk.imports)
      if (spec.external && !/^(?:node:|\.\.?\/)/.test(spec.path))
        throw Error('Unbundled dependency: ' + spec.path)
  }
}
try {
  execFileSync(process.execPath, ['node_modules/typescript/bin/tsc', '--outDir', temp], {
    stdio: 'inherit',
  })
  const { library } = await import(pathToFileURL(resolve(temp, 'ui/index.js')))
  writeFileSync(join(temp, 'runtime/schema.json'), JSON.stringify(library.toJSONSchema()))
  rmSync(join(temp, 'ui'), { recursive: true })
  rmSync(join(temp, 'web'), { force: true, recursive: true })
  buildTemplates(join(temp, 'runtime/seeds'))
  // Bundle vendor code into the two modules that need it, keeping our other
  // source files separate. Neither npm nor a package tree is needed at runtime.
  for (const name of ['runtime/program', 'studio/pi']) {
    const entry = resolve('packages', name + '.ts')
    record(
      await build({
        entryPoints: [entry],
        outfile: join(temp, name + '.js'),
        platform: 'node',
        format: 'esm',
        target: 'node24',
        bundle: true,
        minify: true,
        metafile: true,
        legalComments: 'eof',
        banner: {
          js: "import{createRequire as createNodeRequire}from'node:module';const require=createNodeRequire(import.meta.url);",
        },
        plugins: [
          {
            name: 'local-imports',
            setup(b) {
              b.onResolve({ filter: /^\./ }, a =>
                a.importer === entry ? { external: true, path: a.path } : undefined,
              )
            },
          },
        ],
      }),
    )
  }
  record(
    await build({
      entryPoints: ['packages/web/client.tsx'],
      outdir: join(temp, 'public'),
      bundle: true,
      platform: 'browser',
      format: 'esm',
      target: 'es2022',
      minify: true,
      legalComments: 'eof',
      metafile: true,
      define: { 'process.env.NODE_ENV': '"production"' },
    }),
  )
  const notices = []
  for (const id of [...modules].sort()) {
    const dir = join('node_modules', id)
    const pkg = JSON.parse(readFileSync(join(dir, 'package.json')))
    const names = readdirSync(dir).filter(name => /^(?:licen[cs]e|notice)(?:\.(?:md|txt))?$/i.test(name))
    const texts = names.map(name => readFileSync(join(dir, name), 'utf8'))
    if (!texts.length && id.startsWith('@earendil-works/'))
      texts.push(readFileSync('scripts/licenses/pi.txt', 'utf8'))
    if (!texts.length) throw Error('Missing license for ' + id)
    notices.push([id + ' ' + pkg.version + ' (' + pkg.license + ')', ...texts].join('\n\n'))
  }
  writeFileSync(join(temp, 'THIRD-PARTY-NOTICES.txt'), notices.join('\n\n-----\n\n'))
  chmodSync(join(temp, 'cli/main.js'), 0o755)
  rmSync(target, { recursive: true, force: true })
  renameSync(temp, target)
  console.log('Built ' + target + ' · ' + modules.size + ' bundled packages, no runtime dependencies')
} finally {
  rmSync(temp, { recursive: true, force: true })
}

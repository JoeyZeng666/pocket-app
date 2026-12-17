import assert from 'node:assert/strict'
import test from 'node:test'
import { readdirSync, readFileSync } from 'node:fs'
import { posix as path } from 'node:path'
import ts from 'typescript'

// The npm facade re-exports multiple layers. Implementation files must import
// the narrow module that owns a behavior rather than going through the facade.
const facade = 'runtime/index.ts'
const entries = [facade, 'cli/main.ts', 'runtime/sql-worker.ts', 'web/client.tsx']
const allowed = {
  runtime: [],
  ui: [],
  studio: ['runtime'],
  runner: ['runtime'],
  server: ['runtime', 'studio', 'runner'],
  cli: ['runtime', 'server', 'runner'],
  web: ['ui'],
}
const files = new Set(
  readdirSync('packages', { recursive: true })
    .filter(f => /\.tsx?$/.test(f))
    .map(f => f.replaceAll('\\', '/')),
)
const graph = new Map()
const typeEdges = new Map()
const declarations = new Set()
const layer = path => path.split('/')[0]
function typeImport(clause) {
  const names = clause?.namedBindings
  return Boolean(
    clause?.isTypeOnly ||
    (!clause?.name &&
      names &&
      ts.isNamedImports(names) &&
      names.elements.length &&
      names.elements.every(el => el.isTypeOnly)),
  )
}
function typeStatement(node) {
  return (
    ts.isTypeAliasDeclaration(node) ||
    ts.isInterfaceDeclaration(node) ||
    (ts.isImportDeclaration(node) && typeImport(node.importClause)) ||
    (ts.isExportDeclaration(node) && node.isTypeOnly)
  )
}
for (const file of files) {
  const ast = ts.createSourceFile(file, readFileSync('packages/' + file, 'utf8'), ts.ScriptTarget.Latest)
  if (ast.statements.every(typeStatement)) declarations.add(file)
  graph.set(file, [])
  typeEdges.set(file, [])
  function visit(node) {
    let spec
    let typeOnly = false
    if (ts.isImportDeclaration(node)) {
      typeOnly = typeImport(node.importClause)
      spec = node.moduleSpecifier
    } else if (ts.isExportDeclaration(node)) {
      typeOnly = node.isTypeOnly
      spec = node.moduleSpecifier
    } else if (ts.isCallExpression(node) && node.expression.kind === ts.SyntaxKind.ImportKeyword)
      spec = node.arguments[0]
    if (spec && ts.isStringLiteral(spec)) {
      const name = spec.text
      if (name.startsWith('.') && !name.endsWith('.css')) {
        const base = path.join(path.dirname(file), name.replace(/\.js$/, ''))
        const target = [base + '.ts', base + '.tsx'].find(key => files.has(key))
        assert.ok(target, file + ' cannot resolve ' + name)
        const edges = typeOnly ? typeEdges : graph
        edges.get(file).push(target)
      } else if (!typeOnly && name.startsWith('node:') && ['ui', 'web'].includes(layer(file))) {
        assert.fail(file + ' imports ' + name + ' in browser code')
      }
    }
    ts.forEachChild(node, visit)
  }
  visit(ast)
}

test('implementation dependencies point inwards, browser code has no server imports', () => {
  for (const [file, edges] of graph)
    for (const dependency of edges) {
      const from = layer(file),
        to = layer(dependency)
      assert.notEqual(dependency, facade, file + ' must not import the public barrel')
      if (file !== facade && from !== to) assert.ok(allowed[from]?.includes(to), file + ' → ' + dependency)
    }
})
test('all production modules are reachable from a real entry point, with no import cycles', () => {
  const reached = new Set()
  function walk(file, trail) {
    assert.ok(!trail.includes(file), [...trail, file].join(' → '))
    if (reached.has(file)) return
    reached.add(file)
    for (const edge of graph.get(file)) walk(edge, [...trail, file])
  }
  for (const root of entries) walk(root, [])
  // Erased imports can reach shared declarations, never otherwise dead implementations.
  for (const file of reached)
    for (const dependency of typeEdges.get(file)) if (declarations.has(dependency)) reached.add(dependency)
  assert.deepEqual(
    [...files].filter(f => !reached.has(f)),
    [],
  )
})

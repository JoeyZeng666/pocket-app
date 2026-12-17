import { readFileSync } from 'node:fs'
import {
  autoClose,
  createParser,
  parseExpression,
  split,
  tokenize,
  walkAST,
  type ASTNode,
} from '@openuidev/lang-core'
export type Diagnostic = { code: string; message: string; line?: number; statement?: string }

type Diagnostics = {
  errors: Diagnostic[]
  warnings: Diagnostic[]
  fields: { label: string; type: string; statement: string }[]
}
type Call = { id: string; kind: 'query' | 'mutation'; tool: string; keys: string[]; states: Set<string> }
const schema = JSON.parse(readFileSync(new URL('./schema.json', import.meta.url), 'utf8'))

/** Expose only authored component definitions, never application data. */
export function componentDefinition(name: string): unknown {
  return Object.hasOwn(schema.properties, name) ? schema.$defs[name] : undefined
}
const binding = new Set(['Input', 'Select', 'Upload', 'Records'])
const reserved = new Set(['__proto__', 'constructor', 'prototype'])

type Fail = (code: string, message: string, id?: string) => void
type Lines = Map<string, number>

function readStatements(source: string, { errors, warnings }: Diagnostics, lines: Lines, fail: Fail) {
  if (autoClose(source).wasIncomplete) fail('INCOMPLETE', 'Finish all strings, brackets and parentheses.')
  const raw = split(tokenize(source))
  const ast = new Map<string, ASTNode>()
  const covered = new Set<number>()
  const text = source.split('\n')
  let offset = 0,
    current = 1
  for (const stmt of raw) {
    const { id, start = 0, end = start } = stmt
    while (offset < start) if (source[offset++] === '\n') current++
    lines.set(id, current)
    if (ast.has(id)) fail('DUPLICATE', 'Duplicate definition of ' + id, id)
    if (reserved.has(id)) fail('RESERVED', 'Choose another statement name.', id)
    for (let i = current; i < current + source.slice(start, end).split('\n').length; i++) covered.add(i)
    ast.set(id, parseExpression(stmt.tokens))
  }
  text.forEach((s, i) => {
    if (!covered.has(i + 1) && s.trim() && !/^\s*(?:#|\/\/)/.test(s)) {
      errors.push({ code: 'SYNTAX', line: i + 1, message: 'Expected name = expression.' })
    }
  })
  if (!ast.has('root')) fail('MISSING_ROOT', 'Define root = App([...]).')
  const parsed = createParser(schema, 'App').parse(source)
  if (!parsed.root && !parsed.rootExpression)
    fail('NO_UI', 'The root statement must render a component.', 'root')
  for (const e of parsed.meta.errors) {
    if (e.severity === 'warning')
      warnings.push({ code: e.code, message: e.message, statement: e.statementId })
    else fail(e.code, e.message, e.statementId)
  }
  for (const name of parsed.meta.unresolved) fail('UNRESOLVED', 'Unknown reference ' + name)
  for (const name of parsed.meta.orphaned)
    warnings.push({
      code: 'UNUSED',
      message: 'Unreachable statement ' + name,
      statement: name,
      line: lines.get(name),
    })
  return { ast, parsed }
}

function fieldType(name: string, type?: ASTNode) {
  switch (name) {
    case 'Input':
      return type?.k === 'Str' ? type.v : 'text'
    case 'Select':
      return 'select'
    case 'Upload':
      return 'file'
  }
  return undefined
}

function viewKeys(name: string, columns?: ASTNode) {
  if (name === 'Records') return ['id', 'title']
  if (name === 'Chart') return ['label', 'value']
  if (name === 'CalendarLink') return ['id', 'title', 'start', 'end']
  return columns?.k === 'Arr' ? columns.els.flatMap(col => (col.k === 'Str' ? [col.v] : [])) : []
}

// Keep action order when checking whether a mutation refreshes dependent views.
// State refs start with "$" and cannot collide with tool identifiers.
function actionTargets(step: ASTNode) {
  if (step.k !== 'Comp') return []
  const [arg] = step.args
  if (step.name === 'Run' && arg?.k === 'Ref') return [arg.n]
  if (step.name === 'Set' && arg?.k === 'StateRef') return [arg.n]
  if (step.name === 'Reset') return step.args.flatMap(v => (v.k === 'StateRef' ? [v.n] : []))
  return []
}

function inspectControls(ast: Map<string, ASTNode>, result: Diagnostics, lines: Lines, fail: Fail) {
  const { warnings } = result
  const ran = new Set<string>()
  const selections = new Map<string, string>()
  const controlSlots = new Map<string, number>()
  const views: { query: string; name: string; id: string; keys: string[] }[] = []
  const actions: string[][] = []
  const rowsName = (node?: ASTNode) =>
    node?.k === 'Member' && node.obj.k === 'Ref' && node.field === 'rows' ? node.obj.n : undefined
  for (const [id, tree] of ast) {
    walkAST(tree, node => {
      if (node.k === 'StateRef' && !ast.has(node.n))
        fail('MISSING_STATE', 'Declare ' + node.n + ' before binding it.', id)
      if (node.k !== 'Comp') return
      const [arg, value] = node.args
      if (binding.has(node.name) && value?.k !== 'StateRef') {
        fail('BAD_BINDING', node.name + ' requires a $variable as its second argument.', id)
      }
      const type = fieldType(node.name, node.args[2])
      if (type && arg?.k === 'Str') result.fields.push({ label: arg.v, type, statement: id })
      if (['App', 'Card', 'Stack', 'Grid'].includes(node.name)) {
        for (const child of arg?.k === 'Arr' ? arg.els : [arg]) {
          if (child?.k === 'Ref') controlSlots.set(child.n, (controlSlots.get(child.n) ?? 0) + 1)
          const name = rowsName(child)
          if (name)
            fail(
              'RAW_ROWS',
              'Render rows with Table(' + name + '.rows), Records or Chart inside ' + node.name + '.',
              id,
            )
        }
      }
      if (['Records', 'Table', 'Chart', 'CalendarLink'].includes(node.name)) {
        const query = rowsName(node.name === 'Chart' ? value : arg)
        if (query) {
          const keys = viewKeys(node.name, value)
          views.push({ query, keys, id, name: node.name })
          if (node.name === 'Records' && value?.k === 'StateRef') selections.set(query, value.n)
        }
      }
      if (node.name === 'Action' && arg?.k === 'Arr') {
        actions.push(arg.els.flatMap(actionTargets))
      }
      if (node.name === 'Run') {
        const target = arg?.k === 'Ref' ? ast.get(arg.n) : undefined
        if (target?.k !== 'Comp' || !['Query', 'Mutation'].includes(target.name))
          fail('BAD_RUN', '@Run expects a Query or Mutation statement name.', id)
        else if (arg?.k === 'Ref') ran.add(arg.n)
      }
      if (node.name === 'Set' && (arg?.k !== 'StateRef' || !value))
        fail('BAD_SET', 'Use @Set($variable, value).', id)
      if (node.name === 'Reset' && node.args.some(a => a.k !== 'StateRef'))
        fail('BAD_RESET', 'Use @Reset($variable).', id)
      if (node.name === 'OpenUrl' || node.name === 'ToAssistant')
        fail('UNSUPPORTED_ACTION', 'Local apps support @Run, @Set and @Reset.', id)
      if (node.name === 'Button' && (!value || value.k === 'Null'))
        fail('NO_ACTION', 'Button needs an action.', id)
    })
  }
  const labels = new Set<string>()
  for (const field of result.fields) {
    if (labels.has(field.label) || (controlSlots.get(field.statement) ?? 0) > 1) {
      warnings.push({
        code: 'REPEATED_FIELD',
        statement: field.statement,
        line: lines.get(field.statement),
        message:
          'The "' +
          field.label +
          '" field can appear more than once. Use one editor and place add and edit actions next to the same input, or give independent controls distinct labels.',
      })
    }
    labels.add(field.label)
  }
  return { views, selections, actions, ran }
}

function readCalls(
  parsed: ReturnType<typeof readStatements>['parsed'],
  controls: ReturnType<typeof inspectControls>,
  warnings: Diagnostic[],
  lines: Lines,
  fail: Fail,
) {
  const { ran, selections } = controls
  const calls: Call[] = []
  for (const s of [...parsed.queryStatements, ...parsed.mutationStatements]) {
    const id = s.statementId
    const kind = 'defaultsAST' in s ? ('query' as const) : ('mutation' as const)
    if (s.toolAST?.k !== 'Str') {
      fail('SQL_LITERAL', 'Use a literal SQL statement or a Scripts/ file name.', id)
      continue
    }
    if (s.argsAST && s.argsAST.k !== 'Obj') {
      fail('SQL_ARGS', 'Supply an object of named parameters.', id)
      continue
    }
    if (kind === 'mutation' && !ran.has(id))
      warnings.push({
        code: 'UNUSED_MUTATION',
        message: 'No @Run(' + id + ') found.',
        statement: id,
        line: lines.get(id),
      })
    const tool = s.toolAST.v
    const selected = selections.get(id)
    if (selected && 'deps' in s && Array.isArray(s.deps) && s.deps.includes(selected)) {
      warnings.push({
        code: 'SELECTION_FEEDBACK',
        line: lines.get(id),
        statement: id,
        message:
          'This list depends on its own selection ' +
          selected +
          '. Keep persisted values visible after deselection. Use the selected ID to restrict writes or a separate detail query.',
      })
    }
    const keys = s.argsAST?.entries.map(([key]) => key) ?? []
    const states = new Set<string>()
    if (s.argsAST)
      walkAST(s.argsAST, node => {
        if (node.k === 'StateRef') states.add(node.n)
      })
    if (new Set(keys).size !== keys.length || keys.some(k => reserved.has(k))) {
      fail('PARAMETER_NAME', 'Use unique parameter names and avoid reserved names.', id)
      continue
    }
    calls.push({ id, kind, tool, keys, states })
  }
  return calls
}

/** Translate the upstream AST into plain declarations and data-flow facts.
 * No SQLite access or filesystem effects depend on the program being parsed. */
export function parseProgram(source: string, result: Diagnostics) {
  const { errors, warnings } = result
  const lines = new Map<string, number>()
  const fail = (code: string, message: string, id?: string) => {
    const diag = { code, message, statement: id, line: id ? lines.get(id) : undefined }
    if (!errors.some(e => e.code === code && e.message === message && e.statement === id)) errors.push(diag)
  }

  const { ast, parsed } = readStatements(source, result, lines, fail)
  const controls = inspectControls(ast, result, lines, fail)
  const calls = readCalls(parsed, controls, warnings, lines, fail)
  const { views, selections, actions } = controls
  return { calls, views, selections, actions, lines, fail }
}

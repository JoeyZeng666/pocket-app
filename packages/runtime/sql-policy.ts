import { constants as C } from 'node:sqlite'

export type Kind = 'query' | 'mutation'
export type Mode = Kind | 'migrate' | 'evolve'

// SQLite supplies statement boundaries. Only tokenize for policy checks and binding.
// Keep quoted identifiers opaque, including doubled delimiters and embedded newlines.
function* tokens(sql: string) {
  const lexer =
    /[\t\n\f\r \uFEFF]+|--[^\n]*|\/\*[\s\S]*?(?:\*\/|$)|'(?:''|[^'])*'|"(?:""|[^"])*"|\x60(?:\x60\x60|[^\x60])*\x60|\[[^\]]*\]|:[\w$\u0080-\uFFFF]*\(?|[a-zA-Z_\u0080-\uFFFF][\w$\u0080-\uFFFF]*|[\s\S]/g
  for (const [token] of sql.matchAll(lexer)) {
    if (!/^(?:[\t\n\f\r \uFEFF]|--|\/\*)/.test(token)) yield token
  }
}

export function firstToken(sql: string) {
  for (const token of tokens(sql)) if (token !== ';') return token
  return undefined
}

export function parameters(sql: string) {
  const names = new Set<string>()
  for (const token of tokens(sql)) {
    if (/^[?@$#]/.test(token) || (token.startsWith(':') && !/^:[a-zA-Z_]\w*$/.test(token))) {
      throw new Error('Only :name SQL parameters are allowed')
    }
    if (token.startsWith(':')) names.add(token.slice(1))
  }
  return [...names]
}

export function checkAdditive(sql: string) {
  const words = [...tokens(sql)].filter(t => t !== ';')
  const keyword = (i: number) => words[i]?.toUpperCase()
  const afterName = (i: number) => (words[i + 1] === '.' ? i + 3 : i + 1)
  if (keyword(0) === 'CREATE') {
    const i = keyword(1) === 'UNIQUE' ? 2 : 1
    if (keyword(i + 1) === 'IF' && keyword(i + 2) === 'NOT' && keyword(i + 3) === 'EXISTS') {
      if (keyword(i) === 'INDEX') return
      // Exclude CREATE TABLE AS SELECT, which also copies data.
      if (keyword(i) === 'TABLE' && words[afterName(i + 4)] === '(') return
    }
  }
  if (keyword(0) === 'ALTER' && keyword(1) === 'TABLE' && keyword(afterName(2)) === 'ADD') return
  throw new Error('Only CREATE TABLE/INDEX IF NOT EXISTS and ALTER TABLE ADD COLUMN are allowed')
}

const forbiddenFunctions = new Set([
  'load_extension',
  'readfile',
  'writefile',
  'edit',
  'shell',
  'eval',
  'fts3_tokenizer',
  'sqlite_log',
  'sqlite_compileoption_get',
  'sqlite_compileoption_used',
])

type Access = { table: string; column: string }
export type Dependencies = { reads: Access[]; updates: Access[]; writes: Set<string> }
export function policy(mode: Mode, dependencies?: Dependencies) {
  const setup = mode === 'migrate' || mode === 'evolve'
  let operation: number | undefined
  function authorize(
    code: number,
    a: string | null,
    b: string | null,
    _db: string | null,
    source: string | null,
  ) {
    switch (code) {
      case C.SQLITE_FUNCTION:
        return forbiddenFunctions.has((b ?? '').toLowerCase()) ? C.SQLITE_DENY : C.SQLITE_OK
      case C.SQLITE_READ:
        if (a && b) dependencies?.reads.push({ table: a, column: b })
        return /^pragma_/i.test(a ?? '') && !(setup && a === 'pragma_quick_check')
          ? C.SQLITE_DENY
          : C.SQLITE_OK
      case C.SQLITE_SELECT:
      case C.SQLITE_RECURSIVE:
        return C.SQLITE_OK
      case C.SQLITE_INSERT:
      case C.SQLITE_UPDATE:
      case C.SQLITE_DELETE:
        if (mode === 'migrate') return C.SQLITE_OK
        if (mode === 'evolve') return a === 'sqlite_master' ? C.SQLITE_OK : C.SQLITE_DENY
        if (mode !== 'mutation' || /^(sqlite_|pragma_)/i.test(a ?? '')) return C.SQLITE_DENY
        if (source === null) {
          operation ??= code
          if (a) dependencies?.writes.add(a)
          if (code === C.SQLITE_UPDATE && a && b) dependencies?.updates.push({ table: a, column: b })
        }
        return C.SQLITE_OK
      case C.SQLITE_CREATE_INDEX:
      case C.SQLITE_CREATE_TABLE:
      case C.SQLITE_ALTER_TABLE:
      case C.SQLITE_REINDEX:
        return setup ? C.SQLITE_OK : C.SQLITE_DENY
      case C.SQLITE_CREATE_VIEW:
      case C.SQLITE_CREATE_TRIGGER:
      case C.SQLITE_DROP_INDEX:
      case C.SQLITE_DROP_TABLE:
      case C.SQLITE_DROP_TRIGGER:
      case C.SQLITE_DROP_VIEW:
        return mode === 'migrate' ? C.SQLITE_OK : C.SQLITE_DENY
      case C.SQLITE_PRAGMA:
        // SQLite internally checks existing rows for ADD COLUMN constraints.
        return setup && a === 'quick_check' && b !== null ? C.SQLITE_OK : C.SQLITE_DENY
      default:
        return C.SQLITE_DENY
    }
  }
  return { authorize, operation: () => operation }
}

import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { init, Store, startServer } from '../dist/runtime/index.js'

export const valid = `root = App([input,addButton,table])
$title = ""
input = Input("Title", $title)
addButton = Button("Add", Action([@Run(add), @Run(list), @Reset($title)]))
list = Query("SELECT id,title FROM items ORDER BY id", {}, {rows:[]})
add = Mutation("INSERT INTO items(title) VALUES (:title)", {title:$title})
table = Table(list.rows)
`
export function temporary(t) {
  const dir = mkdtempSync(join(tmpdir(), 'pocket-test-'))
  t.after(() => rmSync(dir, { recursive: true, force: true, maxRetries: 4 }))
  process.env.POCKET_APP_HOME = join(dir, 'settings')
  return dir
}
export function fixture(t) {
  const dir = temporary(t)
  const app = init(join(dir, 'Demo'))
  const db = new Store(app.db)
  db.migrate(
    "CREATE TABLE items(id INTEGER PRIMARY KEY,title TEXT NOT NULL UNIQUE); INSERT INTO items(title) VALUES ('First');",
  )
  db.close()
  writeFileSync(app.source, valid)
  return app
}
export async function serve(t, dir, options = {}) {
  const workspace = options.workspace ?? join(dir ? join(dir, '..') : temporary(t), 'Workspace')
  const server = await startServer({ dir, workspace, ...options })
  t.after(() => server.close())
  const html = await (await fetch(server.url)).text()
  const token = html.match(/name="pocket-token" content="([^"]+)"/)[1]
  const send = (endpoint, body, headers = {}) =>
    fetch(new URL(endpoint, server.url), {
      method: body === undefined ? 'GET' : 'POST',
      headers: { 'x-pocket-token': token, ...headers },
      body: body instanceof Buffer ? body : JSON.stringify(body),
    })
  return { url: server.url, send, api: async (...args) => (await send(...args)).json() }
}

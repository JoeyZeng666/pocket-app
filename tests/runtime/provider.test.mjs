import { test } from 'node:test'
import assert from 'node:assert/strict'
import { fixture, serve } from '../util.mjs'
import { validateProvider, withTransportRetries } from '../../dist/studio/pi.js'
import { AppError } from '../../dist/runtime/errors.js'

test('retry transient provider errors only before the stream, with a fixed upper bound', async () => {
  const waits = []
  const resumes = []
  let count = 0
  const complete = withTransportRetries(
    async (s, p, emit) => {
      if (count++ < 2) throw new AppError('PROVIDER', '503 unavailable')
      emit('hello')
      return { input: 2, output: 1 }
    },
    [1, 2],
  )
  let text = ''
  await complete(
    '',
    '',
    d => (text += d),
    new AbortController().signal,
    ms => waits.push(ms),
    () => resumes.push(count),
  )
  assert.deepEqual(waits, [1, 2])
  assert.deepEqual(resumes, [1, 2])
  assert.equal(text, 'hello')
  count = 0
  const down = withTransportRetries(async () => {
    count++
    throw new AppError('PROVIDER', '429 busy')
  }, [1, 2])
  await assert.rejects(
    down('', '', () => {}, new AbortController().signal),
    /429/,
  )
  assert.equal(count, 3)
})
test('never restart a partial draft, invalid credential, non-provider failure or aborted request', async () => {
  for (const [code, message, partial] of [
    ['PROVIDER', '503 busy', true],
    ['PROVIDER', '401 invalid key', false],
    ['OTHER', '503', false],
  ]) {
    let count = 0
    const complete = withTransportRetries(
      async (s, p, emit) => {
        count++
        if (partial) emit('one')
        throw new AppError(code, message)
      },
      [1, 1],
    )
    await assert.rejects(complete('', '', () => {}, new AbortController().signal))
    assert.equal(count, 1)
  }
  const cancel = new AbortController()
  const complete = withTransportRetries(async () => {
    throw new AppError('PROVIDER', '503 busy')
  })
  await assert.rejects(
    complete(
      '',
      '',
      () => {},
      cancel.signal,
      () => cancel.abort(),
    ),
    { name: 'AbortError' },
  )
})

const sample = { apiKey: 'transient-test-value', model: 'example', baseUrl: 'https://example.test/v1' }
test('remote plain HTTP and credentials hidden inside a provider URL are rejected before any call', () => {
  for (const baseUrl of [
    'invalid',
    'https://user:pw@example.test/v1',
    'http://example.test/v1',
    'https://example.test/?key=xyz',
    'file:///secret',
    'https://example.test:8000/#frag',
  ]) {
    assert.throws(
      () => validateProvider({ ...sample, baseUrl }),
      e => e.code === 'BAD_PROVIDER',
    )
  }
  for (const baseUrl of [
    sample.baseUrl,
    'http://localhost:11434/v1',
    'http://127.0.0.1:8000/v1',
    'http://[::1]/v1',
  ])
    assert.ok(validateProvider({ ...sample, baseUrl }))
})
test('a fixed provider cannot be redirected or cleared by a browser', async t => {
  const assistant = { name: 'Fixture', greeting: 'Hello', prompt: 'Demo' }
  const { send, api } = await serve(t, fixture(t).root, {
    studio: true,
    assistant: { ...assistant, privateSetting: 'not for the browser' },
    complete: async () => {
      throw Error('unexpected')
    },
  })
  const session = await api('api/session')
  assert.equal(session.fixed, true)
  assert.deepEqual(session.assistant, assistant)
  for (const change of [{ clear: true }, sample])
    assert.equal((await send('api/provider', change)).status, 403)
})

test('an endpoint that rejects the tools field falls back only before a draft or tool started', async () => {
  const signal = new AbortController().signal
  const modes = []
  const turn = { onTextOnly: () => modes.push('text'), onTool: e => modes.push(e.name) }
  const invoke = async fn => withTransportRetries(fn)('', '', () => {}, signal, undefined, undefined, turn)
  const unsupported = new AppError('PROVIDER', '400 This model does not support tools')
  const result = await invoke(async (_s, _p, _d, _signal, _retry, _resume, current) => {
    modes.push(current ? 'tools' : 'plain')
    if (current) throw unsupported
    return { input: 11, output: 3 }
  })
  assert.deepEqual(result, { input: 11, output: 3 })
  assert.deepEqual(modes, ['tools', 'text', 'plain'])
  await assert.rejects(
    invoke(async (_s, _p, _d, _signal, _retry, _resume, current) => {
      current.onTool({ type: 'tool', name: 'inspect_table', id: '1', phase: 'running' })
      throw unsupported
    }),
    /does not support tools/,
  )
  assert.equal(modes.at(-1), 'inspect_table')
  let count = 0
  await assert.rejects(
    invoke(async () => {
      count++
      throw unsupported
    }),
    /does not support tools/,
  )
  assert.equal(count, 2)
})

import type { Model } from '@earendil-works/pi-ai'
import { setTimeout as delay } from 'node:timers/promises'
import { AppError } from '../runtime/errors.js'
import type { TurnContext } from './events.js'
import { lookupTools, toolTrace } from './tools.js'

export type Settings = { baseUrl: string; apiKey: string; model: string }
export type Completion = (
  system: string,
  prompt: string,
  onText: (text: string) => void,
  signal: AbortSignal,
  onRetry?: (waitMs: number) => void,
  onResume?: () => void,
  turn?: TurnContext,
) => Promise<{ input: number; output: number }>
export function settings(): Settings {
  return {
    baseUrl: (process.env.OPENAI_BASE_URL || 'https://api.openai.com/v1').replace(/\/+$/, ''),
    apiKey: process.env.OPENAI_API_KEY || '',
    model: process.env.OPENAI_MODEL || '',
  }
}
export function validateProvider(config: Settings) {
  if (!config.apiKey || !config.model)
    throw new AppError(
      'NO_MODEL',
      'Set up Pi in Studio or provide OPENAI_API_KEY and OPENAI_MODEL on the server.',
    )
  if (
    config.apiKey.length > 8192 ||
    config.model.length > 200 ||
    config.baseUrl.length > 2048 ||
    /[\r\n\0]/.test(config.apiKey + config.model + config.baseUrl)
  ) {
    throw new AppError('BAD_PROVIDER', 'Check the model, API key and provider address.')
  }
  let endpoint
  try {
    endpoint = new URL(config.baseUrl)
  } catch {
    throw new AppError('BAD_PROVIDER', 'Enter a valid API base URL.')
  }
  if (
    endpoint.username ||
    endpoint.password ||
    endpoint.search ||
    endpoint.hash ||
    (endpoint.protocol !== 'https:' &&
      !(endpoint.protocol === 'http:' && ['localhost', '127.0.0.1', '[::1]'].includes(endpoint.hostname)))
  ) {
    throw new AppError(
      'BAD_PROVIDER',
      'Use an HTTPS provider or a loopback HTTP endpoint without credentials or query strings.',
    )
  }
  return config
}

// A transport failure before the first token may be retried. Replaying an
// interrupted stream would merge two drafts, so never retry after a delta.
export function withTransportRetries(complete: Completion, waits = [3000, 10000]): Completion {
  return async (system, prompt, onText, signal, onRetry, onResume, turn) => {
    let retry = 0
    let textOnly = false
    for (;;) {
      let began = false
      signal.throwIfAborted()
      try {
        return await complete(
          system,
          prompt,
          delta => {
            if (delta) began = true
            onText(delta)
          },
          signal,
          onRetry,
          onResume,
          !textOnly && turn
            ? {
                ...turn,
                onTool: event => {
                  began = true
                  turn.onTool(event)
                },
              }
            : undefined,
        )
      } catch (error) {
        signal.throwIfAborted()
        if (began || !(error instanceof AppError && error.code === 'PROVIDER')) throw error
        // Some compatible endpoints explicitly reject the tools field. Retry
        // once without it, only before any tool or draft reached the caller.
        if (
          !textOnly &&
          turn &&
          /^(?:400|422)\b/.test(error.message) &&
          /\btools?\b/i.test(error.message) &&
          /unsupported|not supported|does not support|unknown (?:field|parameter)|unrecognized/i.test(
            error.message,
          )
        ) {
          turn.onTextOnly?.()
          textOnly = true
          continue
        }
        const wait = waits[retry++]
        if (wait === undefined || !/^(?:429|500|502|503|504)\b/.test(error.message)) throw error
        onRetry?.(wait)
        await delay(wait, undefined, { signal })
        signal.throwIfAborted()
        onResume?.()
      }
    }
  }
}

/** Pi is loaded only on demand. It never gets shell, filesystem or network tools. */
export function piCompletion(config = settings()): Completion {
  return withTransportRetries(async (system, prompt, onText, signal, _retry, _resume, turn) => {
    validateProvider(config)
    const [{ Agent }, { streamSimple }] = await Promise.all([
      import('@earendil-works/pi-agent-core'),
      import('@earendil-works/pi-ai/api/openai-completions'),
    ]).catch(() => {
      throw new AppError('NO_PI', 'Install the optional Pi dependencies to use Studio generation.')
    })
    const model: Model<'openai-completions'> = {
      api: 'openai-completions',
      provider: 'pocket',
      id: config.model,
      name: config.model,
      baseUrl: config.baseUrl,
      reasoning: false,
      input: ['text'],
      contextWindow: 64000,
      maxTokens: 8192,
      cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 },
      compat: {
        supportsDeveloperRole: false,
        supportsStore: false,
        supportsReasoningEffort: false,
        maxTokensField: 'max_tokens',
      },
    }
    let requests = 0
    const agent = new Agent({
      initialState: { systemPrompt: system, model, tools: turn ? lookupTools(turn.tables) : [] },
      toolExecution: 'sequential',
      getApiKey: () => config.apiKey,
      streamFn: (_, context, options) => {
        if (++requests > 5)
          throw new AppError('TOOL_LIMIT', 'The model requested too many tool rounds.', 422)
        return streamSimple(model, context, { ...options, maxTokens: 8192, maxRetries: 0 })
      },
    })
    let error = ''
    const tokens = { input: 0, output: 0 }
    const trace = turn && toolTrace(turn.onTool, config.apiKey)
    let prefix = '',
      draftStarted = false
    const unsubscribe = agent.subscribe(event => {
      trace?.(event)
      if (event.type === 'message_start') {
        prefix = ''
        draftStarted = false
      }
      if (event.type === 'message_update' && event.assistantMessageEvent.type === 'text_delta') {
        const { delta } = event.assistantMessageEvent
        // A tool-requesting turn can contain a preamble. Only the authored
        // two-section reply may enter the OpenUI stream.
        if (draftStarted) onText(delta)
        else {
          prefix += delta
          const marker = prefix.indexOf('===SQL===')
          if (marker >= 0) {
            draftStarted = true
            onText(prefix.slice(marker))
            prefix = ''
          }
        }
      }
      if (event.type === 'message_end' && event.message.role === 'assistant') {
        const { usage, stopReason, errorMessage } = event.message
        tokens.input += usage.input
        tokens.output += usage.output
        if (stopReason === 'error' || stopReason === 'aborted')
          error = errorMessage || 'Model response interrupted.'
        if (stopReason === 'length') error = 'Model output limit reached. Try a smaller change.'
      }
    })
    const abort = () => agent.abort()
    signal.throwIfAborted()
    signal.addEventListener('abort', abort, { once: true })
    try {
      await agent.prompt(prompt)
      signal.throwIfAborted()
      if (error) throw new AppError('PROVIDER', error.replaceAll(config.apiKey, '[redacted]'), 502)
      return tokens
    } finally {
      signal.removeEventListener('abort', abort)
      unsubscribe()
    }
  })
}

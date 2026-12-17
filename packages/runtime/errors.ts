/** A short, safe diagnostic for people, CLI clients and coding agents. */
export class AppError extends Error {
  constructor(
    public code: string,
    message: string,
    public status = 400,
  ) {
    super(message)
  }
}

export function describe(error: unknown): string {
  const message = error instanceof Error ? error.message : String(error)
  return message.replace(/\bsk-[\w-]{8,}/gi, '[redacted]').slice(0, 1200)
}
export function required(value: unknown, name: string): string {
  if (typeof value !== 'string' || !value.trim()) {
    throw new AppError('MISSING_ARGUMENT', 'Expected ' + name + '.')
  }
  return value
}

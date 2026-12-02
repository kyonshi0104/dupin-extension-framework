export type FrameworkErrorCode =
  | 'COMMAND_NOT_FOUND'
  | 'INVALID_ARGUMENT'
  | 'MISSING_ARGUMENT'
  | 'DUPLICATE_ACTION'
  | 'INVALID_PAYLOAD'
  | 'PERMISSION_DENIED'
  | 'EXECUTION_FAILED'
  | 'UNSUPPORTED_API'

export interface ErrorDetails {
  readonly id?: string
  readonly hint?: string
}

export class FrameworkError extends Error {
  readonly code: FrameworkErrorCode
  readonly details: ErrorDetails

  constructor(code: FrameworkErrorCode, message: string, details: ErrorDetails = {}, options?: ErrorOptions) {
    super(`[${code}] ${message}`, options)
    this.name = 'FrameworkError'
    this.code = code
    this.details = details
  }

  /** Short message safe to show to the user. */
  get userMessage(): string {
    return this.message.replace(/^\[[A-Z_]+\] /, '')
  }
}

import { HttpException } from '@nestjs/common';

/** The person-facing messages of a thrown error (Nest's validation lists stay a list). */
export function errorMessages(error: unknown): string[] {
  if (error instanceof HttpException) {
    const body = error.getResponse();
    const message =
      typeof body === 'object' && body && 'message' in body
        ? (body as { message: unknown }).message
        : body;
    if (Array.isArray(message)) return message.map(String);
    if (typeof message === 'string') return [message];
  }
  return [error instanceof Error ? error.message : String(error)];
}

/** The same, as one line. */
export function errorMessage(error: unknown): string {
  return errorMessages(error).join(' ');
}

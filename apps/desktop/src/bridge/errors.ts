/**
 * The text of a failure.
 *
 * The core of MCPad answers with an object that carries a kind and a message,
 * a bridge of the browser throws an `Error`. The interface shows the message of
 * both, so it never reads `undefined`.
 */
export function errorMessage(error: unknown): string {
  if (typeof error === "string") return error;
  if (error instanceof Error) return error.message;
  if (error && typeof error === "object") {
    const message = (error as { message?: unknown }).message;
    if (typeof message === "string" && message.length > 0) return message;
  }
  return String(error);
}

/** True only when the server itself said that the session is not valid. No network, a timeout, 429 or 5xx say nothing about it. */
export const sessionOver = (error: unknown): boolean => (error as { status?: number } | null)?.status === 401;

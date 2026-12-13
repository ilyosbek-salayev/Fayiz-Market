import { fail } from './lib';
// Small HTTP helpers shared by the route modules.
/** The request's ExecutionContext, or undefined in tests that call the app without one. */
export const ctxOf = (c: { executionCtx: unknown }) => { try { return c.executionCtx as { waitUntil(p: Promise<unknown>): void }; } catch { return undefined; } };
export const pageFrom = (raw: string | undefined) => Math.min(1000, Math.max(1, Number(raw) || 1));
export const limitFrom = (raw: string | undefined) => Math.min(50, Math.max(1, Number(raw) || 20));
/** Owner-only guard of the routes moved out of index.ts — same 403 message as before the split. */
export const ownerOnly = (c: any) => { if (c.get('admin').role !== 'owner') fail(403, 'FORBIDDEN', 'Faqat egasi ruxsat etilgan'); };

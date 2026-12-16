type Known = { status: string; payment?: { status?: string } };
/**
 * Does the app still have to ask about an order while it is simply open? Not about one that is delivered or cancelled: nothing
 * the customer is waiting for can change there, and «Buyurtmalar» reads every order again when it is opened. `lastStage` is
 * what this phone saw before the app was closed.
 */
export const stillOpen = (order: Known | undefined, lastStage?: string) => (order ? !['delivered', 'cancelled'].includes(order.status) || order.payment?.status === 'verifying' : !['delivered', 'cancelled'].includes(lastStage || ''));

/** A missing guest order must not hide successful guest or account requests. Never delete stored tokens. */
export async function loadOrderHistory<T>(guestRequests: (() => Promise<T>)[] | ((account: T[]) => (() => Promise<T>)[]), accountRequest: () => Promise<T[]>) {
  const asked = Promise.resolve().then(accountRequest).then(
    orders => ({ ok: true as const, orders }),
    error => ({ ok: false as const, error }),
  );
  const ask = (list: (() => Promise<T>)[]) => Promise.allSettled(list.map(request => Promise.resolve().then(request)));
  // As a function the list is made after the account has answered: an order it already sent is not asked for a second time.
  const [guests, account] = await Promise.all([Array.isArray(guestRequests) ? ask(guestRequests) : asked.then(a => ask(guestRequests(a.ok ? a.orders : []))), asked]);
  return {
    guests: guests.flatMap(result => result.status === 'fulfilled' ? [result.value] : []),
    failedGuests: guests.filter(result => result.status === 'rejected').length,
    account,
  };
}

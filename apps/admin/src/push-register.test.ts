import { afterEach, expect, it, vi } from 'vitest';
import { registerNativePush, nativePushSignedIn, pendingNativeOrder, acknowledgeNativeOrder } from './push-register';

function device(token = 'phone-token') {
  const events = new EventTarget();
  const native = { pushToken: vi.fn(() => token), pushSignedIn: vi.fn(), pendingOrder: vi.fn(() => '42'), acknowledgeOrder: vi.fn() };
  vi.stubGlobal('window', Object.assign(events, { FayzNative: native, setInterval, clearInterval }));
  return { events, native };
}
afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); });
it('retries an offline registration on network return and suppresses duplicate successful registration', async () => {
  const { events, native } = device();
  const request = vi.fn().mockRejectedValueOnce(new Error('offline')).mockResolvedValue({});
  const stop = registerNativePush(request);
  await Promise.resolve(); events.dispatchEvent(new Event('online')); await Promise.resolve();
  events.dispatchEvent(new Event('focus'));
  expect(request).toHaveBeenCalledTimes(2);
  expect(native.pushSignedIn).toHaveBeenCalledWith(true);
  stop();
});
it('registers token rotation, stops page retries on lock, and suppresses native push only at explicit logout', async () => {
  vi.useFakeTimers(); const { native, events } = device(); const request = vi.fn().mockResolvedValue({});
  const stop = registerNativePush(request); await Promise.resolve();
  native.pushToken.mockReturnValue('rotated-token'); events.dispatchEvent(new Event('online'));
  expect(JSON.parse(request.mock.calls[1][1].body).token).toBe('rotated-token');
  stop(); await vi.advanceTimersByTimeAsync(60_000); events.dispatchEvent(new Event('focus'));
  expect(request).toHaveBeenCalledTimes(2);
  expect(native.pushSignedIn).not.toHaveBeenCalledWith(false);
  nativePushSignedIn(false); expect(native.pushSignedIn).toHaveBeenCalledWith(false);
});
it('retains cold-start order intent until the signed-in page acknowledges it', () => {
  const { native } = device(); expect(pendingNativeOrder()).toBe(42);
  expect(native.acknowledgeOrder).not.toHaveBeenCalled(); acknowledgeNativeOrder(42);
  expect(native.acknowledgeOrder).toHaveBeenCalledWith('42');
});
it('unconfigured builds do not register an empty device token', () => {
  device(''); const request = vi.fn(); const stop = registerNativePush(request);
  expect(request).not.toHaveBeenCalled(); stop();
});
it('retires the previous native token only after authenticated registration succeeds', async () => {
  const { native } = device('new-device-token');
  Object.assign(native, { pushPreviousToken: () => 'previous-device-token', pushRegistered: vi.fn() });
  const request = vi.fn().mockResolvedValue({});
  const stop = registerNativePush(request);
  expect(JSON.parse(request.mock.calls[0][1].body).previousToken).toBe('previous-device-token');
  await Promise.resolve();
  expect((native as any).pushRegistered).toHaveBeenCalledWith('new-device-token');
  stop();
});

it('acknowledges only the active customer registration and never enables a retired session', async () => {
  const { native } = device();
  const pushBinding = vi.fn(), pushRegistered = vi.fn();
  Object.assign(native, { pushBinding, pushRegistered });
  let resolve!: (value: unknown) => void;
  const request = vi.fn().mockImplementationOnce(() => new Promise(done => { resolve = done; })).mockResolvedValue({binding:'B'});
  const stop = registerNativePush(request, 'customer');
  expect(request.mock.calls[0][0]).toBe('/customer/push-token');
  stop();
  const end = registerNativePush(request, 'customer');
  await Promise.resolve();
  resolve({binding:'A'});
  await Promise.resolve();
  expect(pushBinding.mock.calls).toEqual([['B']]);
  expect(pushRegistered).toHaveBeenCalledTimes(1);
  end();
});

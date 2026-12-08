// Web Push encryption checked against an independent RFC 8291 decoder written with node:crypto.
import { createDecipheriv, createECDH, hkdfSync, randomBytes } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { allowedEndpoint, b64u, encryptPayload, fromB64u, vapidPublicKey } from './src/webpush';

function decrypt(body: Uint8Array, uaPrivate: Buffer, uaPublic: Buffer, auth: Buffer): string {
  const buf = Buffer.from(body);
  const salt = buf.subarray(0, 16), rs = buf.readUInt32BE(16), idlen = buf[20], asPublic = buf.subarray(21, 21 + idlen), cipher = buf.subarray(21 + idlen);
  expect(rs).toBe(4096);
  const ecdh = createECDH('prime256v1'); ecdh.setPrivateKey(uaPrivate);
  const secret = ecdh.computeSecret(asPublic);
  const ikm = Buffer.from(hkdfSync('sha256', secret, auth, Buffer.concat([Buffer.from('WebPush: info\0'), uaPublic, asPublic]), 32));
  const cek = Buffer.from(hkdfSync('sha256', ikm, salt, Buffer.from('Content-Encoding: aes128gcm\0'), 16));
  const nonce = Buffer.from(hkdfSync('sha256', ikm, salt, Buffer.from('Content-Encoding: nonce\0'), 12));
  const d = createDecipheriv('aes-128-gcm', cek, nonce); d.setAuthTag(cipher.subarray(cipher.length - 16));
  const plain = Buffer.concat([d.update(cipher.subarray(0, cipher.length - 16)), d.final()]);
  expect(plain[plain.length - 1]).toBe(2); // last-record delimiter
  return plain.subarray(0, plain.length - 1).toString('utf8');
}

describe('web push', () => {
  it('aes128gcm payload decrypts with the subscriber keys (RFC 8291)', async () => {
    const ua = createECDH('prime256v1'); ua.generateKeys();
    const auth = randomBytes(16);
    const text = JSON.stringify({ title: 'Yangi buyurtma #12', body: 'Doʻkondan olib ketish', orderId: 12 });
    const body = await encryptPayload(new TextEncoder().encode(text) as Uint8Array<ArrayBuffer>, b64u(new Uint8Array(ua.getPublicKey())), b64u(new Uint8Array(auth)));
    expect(decrypt(body, ua.getPrivateKey(), ua.getPublicKey(), auth)).toBe(text);
  });
  it('only known push services are accepted as endpoints', () => {
    const env = { ENVIRONMENT: 'production' } as never;
    expect(allowedEndpoint(env, 'https://web.push.apple.com/QGx1')).toBe(true);
    expect(allowedEndpoint(env, 'https://fcm.googleapis.com/fcm/send/abc')).toBe(true);
    for (const bad of ['http://web.push.apple.com/x', 'https://evil.example/push', 'https://web.push.apple.com.evil.io/x', 'https://user:pw@fcm.googleapis.com/x', 'https://127.0.0.1/x'])
      expect(allowedEndpoint(env, bad), bad).toBe(false);
    expect(allowedEndpoint({ ENVIRONMENT: 'production', DEV_MOCK_PROVIDERS: 'http://127.0.0.1:9' } as never, 'http://127.0.0.1:9/push/x')).toBe(false);
  });
  it('public VAPID key is the uncompressed P-256 point of the secret JWK; no key → null', async () => {
    const pair = await crypto.subtle.generateKey({ name: 'ECDSA', namedCurve: 'P-256' }, true, ['sign']) as CryptoKeyPair;
    const jwk = await crypto.subtle.exportKey('jwk', pair.privateKey);
    const pub = fromB64u(vapidPublicKey({ WEB_PUSH_VAPID_JWK: JSON.stringify(jwk) } as never)!);
    expect(pub.length).toBe(65); expect(pub[0]).toBe(4);
    expect(vapidPublicKey({} as never)).toBeNull();
  });
});

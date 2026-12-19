import { describe, expect, it } from 'vitest';
import {
  buildAuthorizationUrl,
  deriveCodeChallenge,
  generateCodeVerifier,
  generateState,
  timingSafeEqualStr,
} from './oauth.js';
import { decryptJson, encryptJson } from './tokenStore.js';
import crypto from 'node:crypto';

describe('Google OAuth 2.0 + PKCE helpers', () => {
  it('generates RFC 7636 compliant PKCE verifier and S256 challenge', () => {
    const verifier = generateCodeVerifier();
    expect(verifier.length).toBeGreaterThanOrEqual(43);
    expect(verifier.length).toBeLessThanOrEqual(128);
    expect(verifier).toMatch(/^[A-Za-z0-9_-]+$/);

    const challenge = deriveCodeChallenge(verifier);
    const expected = crypto
      .createHash('sha256')
      .update(verifier, 'ascii')
      .digest('base64')
      .replace(/\+/g, '-')
      .replace(/\//g, '_')
      .replace(/=+$/, '');
    expect(challenge).toBe(expected);
  });

  it('builds Google OAuth authorization URL with PKCE S256 and youtube.readonly scope', () => {
    const state = generateState();
    const challenge = deriveCodeChallenge(generateCodeVerifier());
    const url = new URL(
      buildAuthorizationUrl(
        {
          clientId: 'test-client.apps.googleusercontent.com',
          redirectUri: 'http://127.0.0.1:4174/api/auth/callback',
        },
        state,
        challenge
      )
    );
    expect(url.origin).toBe('https://accounts.google.com');
    expect(url.searchParams.get('response_type')).toBe('code');
    expect(url.searchParams.get('code_challenge')).toBe(challenge);
    expect(url.searchParams.get('code_challenge_method')).toBe('S256');
    expect(url.searchParams.get('state')).toBe(state);
    expect(url.searchParams.get('scope')).toContain('youtube.readonly');
  });

  it('performs constant-time equality checks accurately', () => {
    expect(timingSafeEqualStr('abc123', 'abc123')).toBe(true);
    expect(timingSafeEqualStr('abc123', 'abc124')).toBe(false);
    expect(timingSafeEqualStr('abc', 'abcd')).toBe(false);
  });

  it('encrypts and decrypts token payloads with AES-256-GCM and rejects tampering', () => {
    const key = crypto.randomBytes(32);
    const payload = { accessToken: 'tok_123', refreshToken: 'ref_456', expiresAt: 123456 };
    const env = encryptJson(payload, key);
    expect(decryptJson<typeof payload>(env, key)).toEqual(payload);

    // Tampering with ciphertext must fail GCM authentication
    const tampered = { ...env, ciphertext: Buffer.from('tampered').toString('base64') };
    expect(() => decryptJson(tampered, key)).toThrow();
  });
});

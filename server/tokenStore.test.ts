import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { EncryptedSessionStore, encryptJson } from './tokenStore.js';

describe('EncryptedSessionStore (multi-provider)', () => {
  it('stores and independently disconnects YouTube Music and Spotify under one session', () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'tvos-store-'));
    try {
      const store = new EncryptedSessionStore(dir);
      const ytmSession = store.setProvider(undefined, 'ytmusic', {
        tokens: { accessToken: 'yt_a', refreshToken: 'yt_r', expiresAt: Date.now() + 3600_000 },
        user: { name: 'Rohan YTM' },
      });

      const merged = store.setProvider(ytmSession.id, 'spotify', {
        tokens: { accessToken: 'sp_a', refreshToken: 'sp_r', expiresAt: Date.now() + 3600_000 },
        user: { name: 'Rohan Spotify', product: 'premium' },
      });

      expect(merged.id).toBe(ytmSession.id);

      // Reload from encrypted disk store
      const reloaded = new EncryptedSessionStore(dir);
      const loaded = reloaded.get(ytmSession.id);
      expect(loaded?.ytmusic?.user.name).toBe('Rohan YTM');
      expect(loaded?.spotify?.user.name).toBe('Rohan Spotify');
      expect(loaded?.spotify?.user.product).toBe('premium');

      // Disconnect Spotify only; YouTube Music stays signed in
      reloaded.clearProvider(ytmSession.id, 'spotify');
      expect(reloaded.get(ytmSession.id)?.spotify).toBeUndefined();
      expect(reloaded.get(ytmSession.id)?.ytmusic?.user.name).toBe('Rohan YTM');

      // Disconnect last provider removes session entry completely
      reloaded.clearProvider(ytmSession.id, 'ytmusic');
      expect(reloaded.get(ytmSession.id)).toBeUndefined();
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });

  it('transparently migrates legacy v1 YouTube Music sessions on load', () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'tvos-legacy-'));
    try {
      const keyHex = 'a'.repeat(64);
      const legacyEntries = [
        [
          'legacy_sid',
          {
            id: 'legacy_sid',
            tokens: { accessToken: 'old_tok', expiresAt: Date.now() + 3600_000 },
            user: { name: 'Legacy User' },
            createdAt: 1700000000000,
          },
        ],
      ];
      fs.writeFileSync(
        path.join(dir, 'sessions.enc'),
        JSON.stringify(encryptJson(legacyEntries, Buffer.from(keyHex, 'hex')))
      );

      const store = new EncryptedSessionStore(dir, keyHex);
      const sess = store.get('legacy_sid');
      expect(sess?.ytmusic?.user.name).toBe('Legacy User');
      expect(sess?.ytmusic?.tokens.accessToken).toBe('old_tok');
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });
});

import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { EncryptedSessionStore, encryptJson } from './tokenStore.js';

describe('EncryptedSessionStore', () => {
  it('persists, reloads, updates, and deletes encrypted YouTube Music sessions', () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'tvos-store-'));
    try {
      const store = new EncryptedSessionStore(dir);
      const session = store.create(
        { accessToken: 'yt_a', refreshToken: 'yt_r', expiresAt: Date.now() + 3600_000 },
        { name: 'Rohan YTM' }
      );

      // Reload from encrypted disk store
      const reloaded = new EncryptedSessionStore(dir);
      const loaded = reloaded.get(session.id);
      expect(loaded?.user.name).toBe('Rohan YTM');
      expect(loaded?.tokens.accessToken).toBe('yt_a');

      reloaded.updateTokens(session.id, {
        accessToken: 'yt_b',
        refreshToken: 'yt_r',
        expiresAt: Date.now() + 7200_000,
      });
      expect(new EncryptedSessionStore(dir).get(session.id)?.tokens.accessToken).toBe('yt_b');

      reloaded.delete(session.id);
      expect(reloaded.get(session.id)).toBeUndefined();
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });

  it('transparently migrates prior nested ytmusic sessions on load', () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'tvos-legacy-'));
    try {
      const keyHex = 'a'.repeat(64);
      const priorEntries = [
        [
          'nested_sid',
          {
            id: 'nested_sid',
            ytmusic: {
              tokens: { accessToken: 'old_tok', expiresAt: Date.now() + 3600_000 },
              user: { name: 'Legacy User' },
            },
            createdAt: 1700000000000,
          },
        ],
      ];
      fs.writeFileSync(
        path.join(dir, 'sessions.enc'),
        JSON.stringify(encryptJson(priorEntries, Buffer.from(keyHex, 'hex')))
      );

      const store = new EncryptedSessionStore(dir, keyHex);
      const sess = store.get('nested_sid');
      expect(sess?.user.name).toBe('Legacy User');
      expect(sess?.tokens.accessToken).toBe('old_tok');
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });
});

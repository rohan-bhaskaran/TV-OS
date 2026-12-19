import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import type { TokenSet } from './oauth.js';

export interface UserSession {
  id: string;
  tokens: TokenSet;
  user: {
    name: string;
    picture?: string;
  };
  createdAt: number;
}

interface EncryptedEnvelope {
  v: 1;
  iv: string;
  tag: string;
  ciphertext: string;
}

export function encryptJson(payload: unknown, key: Buffer): EncryptedEnvelope {
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', key, iv);
  const plaintext = Buffer.from(JSON.stringify(payload), 'utf8');
  const ciphertext = Buffer.concat([cipher.update(plaintext), cipher.final()]);
  const tag = cipher.getAuthTag();
  return {
    v: 1,
    iv: iv.toString('base64'),
    tag: tag.toString('base64'),
    ciphertext: ciphertext.toString('base64'),
  };
}

export function decryptJson<T>(envelope: EncryptedEnvelope, key: Buffer): T {
  const iv = Buffer.from(envelope.iv, 'base64');
  const tag = Buffer.from(envelope.tag, 'base64');
  const ciphertext = Buffer.from(envelope.ciphertext, 'base64');
  const decipher = crypto.createDecipheriv('aes-256-gcm', key, iv);
  decipher.setAuthTag(tag);
  const plaintext = Buffer.concat([decipher.update(ciphertext), decipher.final()]);
  return JSON.parse(plaintext.toString('utf8')) as T;
}

export class EncryptedSessionStore {
  private sessions = new Map<string, UserSession>();
  private key: Buffer;
  private filePath: string;

  constructor(dataDir: string, envKeyHex?: string) {
    fs.mkdirSync(dataDir, { recursive: true });
    this.filePath = path.join(dataDir, 'sessions.enc');
    this.key = this.resolveKey(dataDir, envKeyHex);
    this.load();
  }

  private resolveKey(dataDir: string, envKeyHex?: string): Buffer {
    if (envKeyHex && /^[0-9a-fA-F]{64}$/.test(envKeyHex.trim())) {
      return Buffer.from(envKeyHex.trim(), 'hex');
    }
    const keyPath = path.join(dataDir, 'master.key');
    if (fs.existsSync(keyPath)) {
      const hex = fs.readFileSync(keyPath, 'utf8').trim();
      if (/^[0-9a-fA-F]{64}$/.test(hex)) {
        return Buffer.from(hex, 'hex');
      }
    }
    const generated = crypto.randomBytes(32);
    fs.writeFileSync(keyPath, generated.toString('hex'), { mode: 0o600 });
    return generated;
  }

  private load(): void {
    if (!fs.existsSync(this.filePath)) return;
    try {
      const raw = fs.readFileSync(this.filePath, 'utf8');
      const envelope = JSON.parse(raw) as EncryptedEnvelope;
      const entries = decryptJson<Array<[string, UserSession]>>(envelope, this.key);
      this.sessions = new Map(entries);
    } catch {
      // Corrupted or key-rotated store starts clean instead of leaking error details
      this.sessions = new Map();
    }
  }

  private persist(): void {
    const envelope = encryptJson(Array.from(this.sessions.entries()), this.key);
    const tmp = `${this.filePath}.tmp`;
    fs.writeFileSync(tmp, JSON.stringify(envelope), { mode: 0o600 });
    fs.renameSync(tmp, this.filePath);
  }

  create(tokens: TokenSet, user: UserSession['user']): UserSession {
    const id = crypto.randomBytes(32).toString('base64url');
    const session: UserSession = {
      id,
      tokens,
      user,
      createdAt: Date.now(),
    };
    this.sessions.set(id, session);
    this.persist();
    return session;
  }

  get(id: string | undefined): UserSession | undefined {
    if (!id) return undefined;
    return this.sessions.get(id);
  }

  updateTokens(id: string, tokens: TokenSet): void {
    const existing = this.sessions.get(id);
    if (!existing) return;
    existing.tokens = tokens;
    this.persist();
  }

  delete(id: string | undefined): void {
    if (!id) return;
    if (this.sessions.delete(id)) {
      this.persist();
    }
  }
}

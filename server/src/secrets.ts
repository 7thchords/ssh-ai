import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

/**
 * Secrets (SSH passwords / private keys / LLM API keys) are stored outside the
 * database, encrypted with AES-256-GCM. The master key lives next to the data
 * with owner-only permissions. This is obfuscation-grade protection for a
 * single-user local tool, not a hardware-backed vault: the upgrade path is to
 * swap this class for Electron safeStorage / the OS keychain later.
 */
export class SecretStore {
  private readonly file: string;
  private readonly keyFile: string;
  private readonly key: Buffer;
  private data: Record<string, string> = {};

  constructor(dir: string) {
    fs.mkdirSync(dir, { recursive: true });
    this.keyFile = path.join(dir, 'secrets.key');
    this.file = path.join(dir, 'secrets.json');
    if (fs.existsSync(this.keyFile)) {
      this.key = Buffer.from(fs.readFileSync(this.keyFile, 'utf8').trim(), 'base64');
    } else {
      this.key = crypto.randomBytes(32);
      fs.writeFileSync(this.keyFile, this.key.toString('base64'), { mode: 0o600 });
    }
    if (fs.existsSync(this.file)) {
      try {
        this.data = JSON.parse(fs.readFileSync(this.file, 'utf8')) as Record<string, string>;
      } catch {
        this.data = {};
      }
    }
  }

  set(id: string, plain: string): void {
    const iv = crypto.randomBytes(12);
    const cipher = crypto.createCipheriv('aes-256-gcm', this.key, iv);
    const enc = Buffer.concat([cipher.update(plain, 'utf8'), cipher.final()]);
    const tag = cipher.getAuthTag();
    this.data[id] = Buffer.concat([iv, tag, enc]).toString('base64');
    this.save();
  }

  get(id: string): string | undefined {
    const payload = this.data[id];
    if (!payload) return undefined;
    try {
      const buf = Buffer.from(payload, 'base64');
      const iv = buf.subarray(0, 12);
      const tag = buf.subarray(12, 28);
      const enc = buf.subarray(28);
      const decipher = crypto.createDecipheriv('aes-256-gcm', this.key, iv);
      decipher.setAuthTag(tag);
      return Buffer.concat([decipher.update(enc), decipher.final()]).toString('utf8');
    } catch {
      return undefined;
    }
  }

  has(id: string): boolean {
    return Boolean(this.data[id]);
  }

  delete(id: string): void {
    delete this.data[id];
    this.save();
  }

  private save(): void {
    const tmp = `${this.file}.tmp`;
    fs.writeFileSync(tmp, JSON.stringify(this.data, null, 2), { mode: 0o600 });
    fs.renameSync(tmp, this.file);
  }
}

import crypto from 'node:crypto';
import { Client } from 'ssh2';
import type { SFTPWrapper } from 'ssh2';
import type { Credential, Machine, Mode } from '../types.js';

export interface ExecResult {
  stdout: string;
  stderr: string;
  code: number | null;
  truncated: boolean;
  timedOut: boolean;
  durationMs: number;
}

export interface HostProfile {
  host: string;
  port: number;
  username: string;
  password?: string;
  privateKey?: string;
}

interface PoolEntry {
  client: Client;
  timer: NodeJS.Timeout;
  fingerprint: string;
}

const IDLE_MS = 45_000;
const DEFAULT_TIMEOUT = 60_000;
const MAX_OUTPUT = 64_000;

function fingerprintOf(key: Buffer): string {
  return `SHA256:${crypto.createHash('sha256').update(key).digest('base64').replace(/=+$/, '')}`;
}

export class SshManager {
  private pool = new Map<string, PoolEntry>();

  constructor(private hooks: { onFingerprint?: (machineId: string, fingerprint: string) => void } = {}) {}

  private poolKey(machineId: string, mode: Mode): string {
    return `${machineId}:${mode}`;
  }

  async connect(machine: Machine, mode: Mode, credential: Credential, secret: string): Promise<Client> {
    const key = this.poolKey(machine.id, mode);
    const existing = this.pool.get(key);
    if (existing) {
      existing.timer.refresh();
      return existing.client;
    }

    const client = new Client();
    const profile: HostProfile =
      credential.authType === 'password'
        ? { host: machine.host, port: machine.port, username: credential.username, password: secret }
        : { host: machine.host, port: machine.port, username: credential.username, privateKey: secret };

    let fingerprint = '';
    await new Promise<void>((resolve, reject) => {
      const timer = setTimeout(() => {
        client.end();
        reject(new Error('SSH 连接超时（15 秒）'));
      }, 15_000);
      client.once('ready', () => {
        clearTimeout(timer);
        resolve();
      });
      client.once('error', (err: Error) => {
        clearTimeout(timer);
        if (machine.hostFingerprint && /verification failed|Host denied/i.test(err.message)) {
          reject(new Error(`主机指纹不匹配：期望 ${machine.hostFingerprint}，实际 ${fingerprint || '未知'}。如确认无误请清空该机器指纹后重试。`));
        } else {
          reject(err);
        }
      });
      client.connect({
        host: profile.host,
        port: profile.port,
        username: profile.username,
        password: profile.password,
        privateKey: profile.privateKey,
        readyTimeout: 15_000,
        keepaliveInterval: 15_000,
        hostVerifier: (key: Buffer) => {
          fingerprint = fingerprintOf(key);
          if (machine.hostFingerprint && machine.hostFingerprint !== fingerprint) return false;
          this.hooks.onFingerprint?.(machine.id, fingerprint);
          return true;
        },
      });
    });

    client.on('close', () => {
      const entry = this.pool.get(key);
      if (entry?.client === client) {
        clearTimeout(entry.timer);
        this.pool.delete(key);
      }
    });

    const timer = setTimeout(() => this.close(machine.id, mode), IDLE_MS);
    timer.unref?.();
    this.pool.set(key, { client, timer, fingerprint });
    return client;
  }

  async exec(client: Client, command: string, timeoutMs = DEFAULT_TIMEOUT): Promise<ExecResult> {
    const start = Date.now();
    let stdout = '';
    let stderr = '';
    let truncated = false;
    let timedOut = false;

    return new Promise<ExecResult>((resolve) => {
      let settled = false;
      const finish = (code: number | null) => {
        if (settled) return;
        settled = true;
        resolve({ stdout, stderr, code, truncated, timedOut, durationMs: Date.now() - start });
      };

      client.exec(command, (err, stream) => {
        if (err) {
          stderr = err.message;
          finish(-1);
          return;
        }
        const timer = setTimeout(() => {
          timedOut = true;
          try {
            stream.close();
          } catch {
            /* noop */
          }
          setTimeout(() => finish(null), 500);
        }, timeoutMs);

        stream.on('data', (data: Buffer) => {
          if (stdout.length < MAX_OUTPUT) stdout += data.toString('utf8');
          else truncated = true;
        });
        stream.stderr?.on('data', (data: Buffer) => {
          if (stderr.length < MAX_OUTPUT) stderr += data.toString('utf8');
          else truncated = true;
        });
        stream.on('close', (code: number | null) => {
          clearTimeout(timer);
          finish(code);
        });
        stream.on('error', (streamErr: Error) => {
          clearTimeout(timer);
          stderr += `\n${streamErr.message}`;
          finish(-1);
        });
      });
    });
  }

  async run(machine: Machine, mode: Mode, credential: Credential, secret: string, command: string, timeoutMs = DEFAULT_TIMEOUT): Promise<ExecResult> {
    const client = await this.connect(machine, mode, credential, secret);
    return this.exec(client, command, timeoutMs);
  }

  async readFile(machine: Machine, mode: Mode, credential: Credential, secret: string, remotePath: string, maxBytes = 20_000): Promise<string> {
    const client = await this.connect(machine, mode, credential, secret);
    const sftp = await this.sftp(client);
    try {
      return await new Promise<string>((resolve, reject) => {
        const chunks: Buffer[] = [];
        let total = 0;
        const stream = sftp.createReadStream(remotePath);
        stream.on('data', (data: Buffer) => {
          if (total < maxBytes) {
            chunks.push(data);
            total += data.length;
          }
        });
        stream.on('error', reject);
        stream.on('end', () => resolve(Buffer.concat(chunks).subarray(0, maxBytes).toString('utf8')));
      });
    } finally {
      sftp.end();
    }
  }

  async writeFile(machine: Machine, mode: Mode, credential: Credential, secret: string, remotePath: string, content: string): Promise<void> {
    const client = await this.connect(machine, mode, credential, secret);
    const sftp = await this.sftp(client);
    try {
      await new Promise<void>((resolve, reject) => {
        sftp.writeFile(remotePath, content, (err) => (err ? reject(err) : resolve()));
      });
    } finally {
      sftp.end();
    }
  }

  private sftp(client: Client): Promise<SFTPWrapper> {
    return new Promise((resolve, reject) => {
      client.sftp((err, sftp) => (err ? reject(err) : resolve(sftp)));
    });
  }

  close(machineId: string, mode: Mode): void {
    const key = this.poolKey(machineId, mode);
    const entry = this.pool.get(key);
    if (!entry) return;
    clearTimeout(entry.timer);
    this.pool.delete(key);
    try {
      entry.client.end();
    } catch {
      /* noop */
    }
  }

  closeAll(): void {
    for (const [key, entry] of this.pool) {
      clearTimeout(entry.timer);
      try {
        entry.client.end();
      } catch {
        /* noop */
      }
      this.pool.delete(key);
    }
  }
}

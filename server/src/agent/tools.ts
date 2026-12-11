import type { Mode } from '../types.js';
import type { LlmToolDefinition } from './llm.js';

const SSH_RUN: LlmToolDefinition = {
  type: 'function',
  function: {
    name: 'ssh_run',
    description:
      '在目标服务器上执行一条 shell 命令，返回退出码、stdout 和 stderr。只读模式只允许诊断类命令，写操作会被拒绝。',
    parameters: {
      type: 'object',
      properties: {
        command: { type: 'string', description: '要执行的完整命令，例如 systemctl status nginx --no-pager -l' },
        purpose: { type: 'string', description: '一句话说明这条命令的目的，便于审计' },
      },
      required: ['command'],
    },
  },
};

const READ_FILE: LlmToolDefinition = {
  type: 'function',
  function: {
    name: 'read_file',
    description: '通过 SFTP 读取目标服务器上的文本文件，最多返回前 20000 字节。',
    parameters: {
      type: 'object',
      properties: {
        path: { type: 'string', description: '远程文件的绝对路径，例如 /etc/nginx/nginx.conf' },
      },
      required: ['path'],
    },
  },
};

const WRITE_FILE: LlmToolDefinition = {
  type: 'function',
  function: {
    name: 'write_file',
    description:
      '通过 SFTP 覆盖写入目标服务器上的文件。仅读写模式可用，每次写入都需要用户审批，写入前会尝试备份原文件。',
    parameters: {
      type: 'object',
      properties: {
        path: { type: 'string', description: '远程文件的绝对路径' },
        content: { type: 'string', description: '完整的新文件内容' },
        purpose: { type: 'string', description: '为什么要改这个文件，改了什么' },
      },
      required: ['path', 'content'],
    },
  },
};

export function buildTools(mode: Mode): LlmToolDefinition[] {
  return mode === 'rw' ? [SSH_RUN, READ_FILE, WRITE_FILE] : [SSH_RUN, READ_FILE];
}

export const TOOL_NAMES = new Set(['ssh_run', 'read_file', 'write_file']);

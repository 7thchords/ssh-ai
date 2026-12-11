import type { Mode } from '../types.js';

export type Risk = 'L0' | 'L1' | 'L2' | 'L3';

export interface PolicyDecision {
  action: 'allow' | 'approve' | 'deny';
  risk: Risk;
  reason: string;
}

/**
 * Commands that are safe to run on a read-only account. Anything not in this
 * list is rejected before it ever reaches SSH.
 */
const READ_ONLY_HEADS = new Set([
  'ls', 'cat', 'head', 'tail', 'grep', 'egrep', 'fgrep', 'zgrep', 'zcat', 'bzcat',
  'df', 'du', 'free', 'uptime', 'uname', 'hostname', 'whoami', 'id', 'groups',
  'date', 'cal', 'ps', 'pgrep', 'ss', 'netstat', 'ip', 'ifconfig', 'route', 'arp',
  'ping', 'traceroute', 'dig', 'nslookup',
  'systemctl', 'journalctl', 'dmesg', 'getenforce', 'sestatus', 'ausearch',
  'docker', 'podman', 'kubectl', 'crictl',
  'lsblk', 'blkid', 'findmnt', 'mount', 'lsof', 'fuser', 'stat', 'file', 'wc',
  'sort', 'uniq', 'cut', 'tr', 'find', 'readlink', 'realpath', 'dirname', 'basename',
  'which', 'whereis', 'type', 'rpm', 'dpkg', 'apt', 'yum', 'dnf',
  'systemd-analyze', 'hostnamectl', 'timedatectl', 'localectl',
  'vmstat', 'iostat', 'mpstat', 'sar', 'pidstat', 'nproc', 'lscpu', 'lsmem',
  'lsusb', 'lspci', 'nginx', 'httpd', 'apachectl', 'crontab',
]);

const FOLLOW_FLAGS = new Set(['-f', '-F', '--follow', '--follow=name']);

const CATASTROPHIC: Array<[RegExp, string]> = [
  [/\brm\s+(-[a-zA-Z]*[rf][a-zA-Z]*\s+)+(\/|\/\*|~|\$HOME)(\s|$)/, '递归删除根目录或家目录'],
  [/\bmkfs(\.\w+)?\s/, '格式化文件系统'],
  [/\bdd\b[^\n]*\bof=\/dev\//, '直接写块设备'],
  [/\b(shutdown|reboot|poweroff|halt)\b/, '关机或重启'],
  [/\binit\s+[06]\b/, '切换运行级别'],
  [/>\s*\/dev\/(sd|nvme|vd|hd|mmcblk)/, '写裸设备'],
  [/\bchmod\s+-R\s+777\s+\//, '根目录权限全开'],
  [/:\s*\(\s*\)\s*\{.*\};?\s*:/, 'fork bomb'],
  [/\buserdel\s+-r\s+root\b/, '删除 root 用户'],
];

interface ScanResult {
  segments: string[];
  badMeta?: string;
}

/** Split a command respecting quotes, reject unquoted shell metacharacters. */
function scanCommand(command: string): ScanResult {
  const segments: string[] = [];
  let current = '';
  let quote: '"' | "'" | null = null;

  for (let i = 0; i < command.length; i++) {
    const ch = command[i];
    if (quote) {
      current += ch;
      if (ch === quote) quote = null;
      continue;
    }
    if (ch === '"' || ch === "'") {
      quote = ch;
      current += ch;
      continue;
    }
    if (ch === '|') {
      if (command[i + 1] === '|') return { segments: [], badMeta: '||' };
      segments.push(current);
      current = '';
      continue;
    }
    if (ch === ';' || ch === '&' || ch === '<' || ch === '>' || ch === '`' || ch === '\n' || ch === '\r') {
      return { segments: [], badMeta: ch };
    }
    if (ch === '$' && (command[i + 1] === '(' || command[i + 1] === '{')) {
      return { segments: [], badMeta: '$(' };
    }
    if (ch === '$') return { segments: [], badMeta: '$' };
    current += ch;
  }
  if (quote) return { segments: [], badMeta: '引号未闭合' };
  segments.push(current);
  return { segments };
}

function tokenize(segment: string): string[] {
  const out: string[] = [];
  let current = '';
  let quote: '"' | "'" | null = null;
  let started = false;

  for (let i = 0; i < segment.length; i++) {
    const ch = segment[i];
    if (quote) {
      if (ch === quote) quote = null;
      else current += ch;
      continue;
    }
    if (ch === '"' || ch === "'") {
      quote = ch;
      started = true;
      continue;
    }
    if (/\s/.test(ch)) {
      if (started || current) {
        out.push(current);
        current = '';
        started = false;
      }
      continue;
    }
    current += ch;
    started = true;
  }
  if (started || current) out.push(current);
  return out;
}

function hasAny(tokens: string[], needles: string[]): boolean {
  return tokens.some((t) => needles.includes(t));
}

function sub(tokens: string[], index = 1): string | undefined {
  return tokens[index];
}

/**
 * Validate a single segment against read-only semantics.
 * Returns null when allowed, or a human readable denial reason.
 */
function validateReadOnlySegment(tokens: string[]): string | null {
  if (tokens.length === 0) return '空命令';
  const head = tokens[0];
  if (tokens.length > 400) return '命令过长';
  if (!READ_ONLY_HEADS.has(head)) return `只读模式不允许命令：${head}`;

  if (hasAny(tokens, ['sudo', 'su'])) return '只读模式不允许提权';

  switch (head) {
    case 'systemctl': {
      const allowed = new Set([
        'status', 'is-active', 'is-enabled', 'is-failed', 'list-units', 'list-unit-files',
        'list-timers', 'list-sockets', 'list-dependencies', 'cat', 'show', 'get-default',
        'is-system-running', 'help',
      ]);
      if (!allowed.has(sub(tokens) ?? '')) return 'systemctl 只允许查询类子命令';
      return null;
    }
    case 'journalctl': {
      if (hasAny(tokens, ['--vacuum-size', '--vacuum-time', '--vacuum-files', '--rotate', '--flush', '--sync', '--setup-keys'])) {
        return 'journalctl 该参数会修改日志';
      }
      if (hasAny(tokens, [...FOLLOW_FLAGS])) return 'journalctl 不允许跟随模式';
      return null;
    }
    case 'docker':
    case 'podman': {
      const allowed = new Set(['ps', 'logs', 'images', 'inspect', 'stats', 'version', 'info', 'port', 'top', 'diff']);
      if (!allowed.has(sub(tokens) ?? '')) return `${head} 只允许查询类子命令`;
      if (hasAny(tokens, [...FOLLOW_FLAGS])) return `${head} 不允许跟随模式`;
      return null;
    }
    case 'kubectl': {
      const allowed = new Set(['get', 'describe', 'logs', 'top', 'explain', 'api-resources', 'version']);
      if (!allowed.has(sub(tokens) ?? '')) return 'kubectl 只允许查询类子命令';
      if (hasAny(tokens, [...FOLLOW_FLAGS])) return 'kubectl 不允许跟随模式';
      return null;
    }
    case 'crictl': {
      const allowed = new Set(['ps', 'logs', 'images', 'inspect', 'info', 'version']);
      if (!allowed.has(sub(tokens) ?? '')) return 'crictl 只允许查询类子命令';
      if (hasAny(tokens, [...FOLLOW_FLAGS])) return 'crictl 不允许跟随模式';
      return null;
    }
    case 'ip': {
      const objects = new Set(['addr', 'a', 'route', 'r', 'link', 'l', 'neigh', 'n', 'rule', 'tunnel']);
      if (!objects.has(sub(tokens) ?? '')) return 'ip 只允许查询网络信息';
      const verbs = tokens.slice(2);
      const mutating = new Set(['add', 'del', 'delete', 'set', 'flush', 'replace', 'change', 'append']);
      if (verbs.some((v) => mutating.has(v))) return 'ip 不允许修改网络配置';
      return null;
    }
    case 'find': {
      if (hasAny(tokens, ['-exec', '-execdir', '-ok', '-okdir', '-delete', '-fprint', '-fprint0', '-fprintf', '-fls'])) {
        return 'find 不允许执行或写入类动作';
      }
      return null;
    }
    case 'tail': {
      if (hasAny(tokens, [...FOLLOW_FLAGS])) return 'tail 不允许跟随模式';
      return null;
    }
    case 'top': {
      if (!tokens.includes('-b')) return 'top 必须使用批处理模式（-b）';
      return null;
    }
    case 'ping': {
      if (!tokens.includes('-c')) return 'ping 必须指定次数（-c）';
      return null;
    }
    case 'apt': {
      const allowed = new Set(['list', 'search', 'show', 'policy']);
      if (!allowed.has(sub(tokens) ?? '')) return 'apt 只允许查询类子命令';
      return null;
    }
    case 'yum':
    case 'dnf': {
      const allowed = new Set(['list', 'info', 'search', 'repolist', 'check-update']);
      if (!allowed.has(sub(tokens) ?? '')) return `${head} 只允许查询类子命令`;
      return null;
    }
    case 'rpm': {
      const arg = sub(tokens) ?? '';
      if (!(arg.startsWith('-q') || arg === '--query')) return 'rpm 只允许查询';
      return null;
    }
    case 'dpkg': {
      const arg = sub(tokens) ?? '';
      if (!['-l', '-L', '-s', '--list', '--status'].includes(arg)) return 'dpkg 只允许查询';
      return null;
    }
    case 'mount': {
      if (tokens.length === 1 || sub(tokens) === '-l') return null;
      return 'mount 只允许列出挂载点';
    }
    case 'crontab': {
      if (sub(tokens) === '-l' && tokens.length === 2) return null;
      return 'crontab 只允许 -l 查询';
    }
    case 'nginx': {
      if (hasAny(tokens, ['-t', '-T', '-v', '-V'])) return null;
      return 'nginx 只允许配置检查';
    }
    case 'httpd':
    case 'apachectl': {
      if (hasAny(tokens, ['-t', '-S', '-v', '-V'])) return null;
      return `${head} 只允许配置检查`;
    }
    case 'hostnamectl':
    case 'timedatectl':
    case 'localectl': {
      if (tokens.length === 1 || sub(tokens) === 'status') return null;
      return `${head} 只允许查询状态`;
    }
    case 'hostname': {
      if (tokens.length === 1 || hasAny(tokens, ['-f', '--fqdn', '-i', '-I', '-s', '--short'])) return null;
      return 'hostname 只允许查询';
    }
    case 'date': {
      if (hasAny(tokens, ['-s', '--set'])) return 'date 不允许设置时间';
      return null;
    }
    case 'sort': {
      if (hasAny(tokens, ['-o', '--output'])) return 'sort 不允许写文件';
      return null;
    }
    case 'fuser': {
      if (hasAny(tokens, ['-k', '-K', '--kill'])) return 'fuser 不允许终止进程';
      return null;
    }
    default:
      return null;
  }
}

export function evaluateReadOnly(command: string): PolicyDecision {
  const trimmed = command.trim();
  if (!trimmed) return { action: 'deny', risk: 'L0', reason: '空命令' };
  if (trimmed.length > 2000) return { action: 'deny', risk: 'L2', reason: '命令过长' };

  const scan = scanCommand(trimmed);
  if (scan.badMeta) {
    return { action: 'deny', risk: 'L2', reason: `只读模式不允许 shell 元字符：${scan.badMeta}` };
  }
  for (const segment of scan.segments) {
    const tokens = tokenize(segment);
    const reason = validateReadOnlySegment(tokens);
    if (reason) return { action: 'deny', risk: 'L2', reason };
  }
  return { action: 'allow', risk: 'L0', reason: '只读命令' };
}

export function evaluateReadWrite(command: string): PolicyDecision {
  const trimmed = command.trim();
  if (!trimmed) return { action: 'deny', risk: 'L0', reason: '空命令' };
  if (trimmed.length > 8000) return { action: 'deny', risk: 'L3', reason: '命令过长' };

  for (const [pattern, why] of CATASTROPHIC) {
    if (pattern.test(trimmed)) {
      return { action: 'deny', risk: 'L3', reason: `禁止执行：${why}` };
    }
  }

  const interactiveHeads = new Set(['vim', 'vi', 'nano', 'emacs', 'less', 'more', 'watch', 'htop']);
  const heads = trimmed.split('|').map((part) => part.trim().split(/\s+/)[0] ?? '');
  if (heads.some((head) => interactiveHeads.has(head)) || /\bsudo\s+(vim|vi|nano|emacs|less|more|watch|htop)\b/.test(trimmed)) {
    return { action: 'deny', risk: 'L2', reason: '交互式命令无法在无人值守会话中执行' };
  }
  if (/\btail\b[^\n]*\s(-f|-F|--follow)\b/.test(trimmed) || /\bjournalctl\b[^\n]*\s(-f|--follow)\b/.test(trimmed)) {
    return { action: 'deny', risk: 'L2', reason: '不允许跟随模式（-f），会阻塞会话' };
  }
  if (/\bcrontab\s+-e\b/.test(trimmed)) {
    return { action: 'deny', risk: 'L2', reason: '不允许 crontab -e，请使用 crontab 文件或 /etc/cron.d' };
  }
  if (heads.includes('top') && !/\s-b(\s|$)/.test(trimmed)) {
    return { action: 'deny', risk: 'L2', reason: 'top 必须使用批处理模式（-b）' };
  }

  const readOnly = evaluateReadOnly(trimmed);
  if (readOnly.action === 'allow') {
    return { action: 'allow', risk: 'L0', reason: '只读命令' };
  }
  return { action: 'approve', risk: 'L2', reason: '写操作需要确认' };
}

export function evaluate(command: string, mode: Mode): PolicyDecision {
  return mode === 'ro' ? evaluateReadOnly(command) : evaluateReadWrite(command);
}

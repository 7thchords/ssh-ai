import { useEffect, useState } from 'react';
import { api } from '../api';
import { Modal } from '../components/Modal';
import type { Credential, Machine } from '../types';

interface FormState {
  id?: string;
  name: string;
  host: string;
  port: string;
  notes: string;
  credentialRoId: string;
  credentialRwId: string;
}

const EMPTY: FormState = {
  name: '',
  host: '',
  port: '22',
  notes: '',
  credentialRoId: '',
  credentialRwId: '',
};

export default function MachinesPage() {
  const [machines, setMachines] = useState<Machine[]>([]);
  const [credentials, setCredentials] = useState<Credential[]>([]);
  const [form, setForm] = useState<FormState | null>(null);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [testing, setTesting] = useState('');
  const [saving, setSaving] = useState(false);

  const load = async () => {
    try {
      const [machineList, credentialList] = await Promise.all([
        api<Machine[]>('/api/machines'),
        api<Credential[]>('/api/credentials'),
      ]);
      setMachines(machineList);
      setCredentials(credentialList);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    }
  };

  useEffect(() => {
    void load();
  }, []);

  useEffect(() => {
    if (!notice) return;
    const timer = setTimeout(() => setNotice(''), 6000);
    return () => clearTimeout(timer);
  }, [notice]);

  const openAdd = () => setForm({ ...EMPTY });
  const openEdit = (machine: Machine) =>
    setForm({
      id: machine.id,
      name: machine.name,
      host: machine.host,
      port: String(machine.port),
      notes: machine.notes || '',
      credentialRoId: machine.credentialRoId || '',
      credentialRwId: machine.credentialRwId || '',
    });

  const save = async () => {
    if (!form) return;
    setSaving(true);
    setError('');
    try {
      const payload = {
        name: form.name,
        host: form.host,
        port: Number(form.port),
        notes: form.notes,
        credentialRoId: form.credentialRoId || null,
        credentialRwId: form.credentialRwId || null,
      };
      if (form.id) {
        await api(`/api/machines/${form.id}`, { method: 'PUT', body: JSON.stringify(payload) });
      } else {
        await api('/api/machines', { method: 'POST', body: JSON.stringify(payload) });
      }
      setForm(null);
      setNotice('已保存');
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setSaving(false);
    }
  };

  const remove = async (machine: Machine) => {
    if (!window.confirm(`删除机器「${machine.name}」？历史会话会保留，但不会再显示。`)) return;
    try {
      await api(`/api/machines/${machine.id}`, { method: 'DELETE' });
      setNotice('已删除');
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    }
  };

  const test = async (machine: Machine, mode: 'ro' | 'rw') => {
    setTesting(`${machine.id}:${mode}`);
    setError('');
    try {
      const result = await api<{ osPretty: string; latencyMs: number }>(`/api/machines/${machine.id}/test`, {
        method: 'POST',
        body: JSON.stringify({ mode }),
      });
      setNotice(`${machine.name} · ${mode === 'ro' ? '只读' : '读写'}账号连接成功：${result.osPretty}（${result.latencyMs}ms）`);
      await load();
    } catch (err) {
      setError(`${machine.name} · ${mode === 'ro' ? '只读' : '读写'}账号连接失败：${err instanceof Error ? err.message : String(err)}`);
    } finally {
      setTesting('');
    }
  };

  return (
    <div className="page">
      <header className="page-head">
        <div>
          <h1>机器</h1>
          <p className="muted">每台机器可以绑定两个账号：只读账号和读写账号。</p>
        </div>
        <button className="btn primary" onClick={openAdd}>
          + 添加机器
        </button>
      </header>

      {error ? (
        <div className="banner error">
          <span>{error}</span>
          <button className="icon-btn" onClick={() => setError('')}>
            ×
          </button>
        </div>
      ) : null}
      {notice ? <div className="banner ok">{notice}</div> : null}

      {machines.length === 0 ? (
        <div className="empty-state">
          <div className="empty-mark">▤</div>
          <h2>还没有机器</h2>
          <p className="muted">先添加一台服务器，再到「凭据」里创建登录账号。</p>
          <button className="btn primary" onClick={openAdd}>
            添加第一台机器
          </button>
        </div>
      ) : (
        <div className="table-card">
          <table>
            <thead>
              <tr>
                <th>机器</th>
                <th>系统</th>
                <th>只读账号</th>
                <th>读写账号</th>
                <th>最近连接</th>
                <th className="right">操作</th>
              </tr>
            </thead>
            <tbody>
              {machines.map((machine) => (
                <tr key={machine.id}>
                  <td>
                    <div className="strong">{machine.name}</div>
                    <div className="muted mono">
                      {machine.host}:{machine.port}
                    </div>
                  </td>
                  <td>
                    <span className="badge neutral">{machine.osPretty || machine.osFamily || '未探测'}</span>
                  </td>
                  <td>
                    {machine.roAccount ? (
                      <span className="badge ok-soft">{machine.roAccount}</span>
                    ) : (
                      <span className="muted">未配置</span>
                    )}
                  </td>
                  <td>
                    {machine.rwAccount ? (
                      <span className="badge warn-soft">{machine.rwAccount}</span>
                    ) : (
                      <span className="muted">未配置</span>
                    )}
                  </td>
                  <td className="muted small-text">
                    {machine.lastConnectedAt ? new Date(machine.lastConnectedAt).toLocaleString() : '—'}
                  </td>
                  <td>
                    <div className="row actions">
                      <button
                        className="btn ghost small"
                        onClick={() => test(machine, 'ro')}
                        disabled={!machine.roAccount || testing === `${machine.id}:ro`}
                      >
                        {testing === `${machine.id}:ro` ? '测试中…' : '测只读'}
                      </button>
                      <button
                        className="btn ghost small"
                        onClick={() => test(machine, 'rw')}
                        disabled={!machine.rwAccount || testing === `${machine.id}:rw`}
                      >
                        {testing === `${machine.id}:rw` ? '测试中…' : '测读写'}
                      </button>
                      <button className="btn ghost small" onClick={() => openEdit(machine)}>
                        编辑
                      </button>
                      <button className="btn danger small" onClick={() => remove(machine)}>
                        删除
                      </button>
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {form ? (
        <Modal
          title={form.id ? '编辑机器' : '添加机器'}
          onClose={() => setForm(null)}
          footer={
            <>
              <button className="btn ghost" onClick={() => setForm(null)}>
                取消
              </button>
              <button className="btn primary" onClick={save} disabled={saving}>
                {saving ? '保存中…' : '保存'}
              </button>
            </>
          }
        >
          <div className="form-grid">
            <label className="field">
              <span>名称</span>
              <input
                value={form.name}
                onChange={(event) => setForm({ ...form, name: event.target.value })}
                placeholder="web-01"
              />
            </label>
            <label className="field">
              <span>主机地址</span>
              <input
                value={form.host}
                onChange={(event) => setForm({ ...form, host: event.target.value })}
                placeholder="192.168.1.10 或 example.com"
              />
            </label>
            <label className="field">
              <span>端口</span>
              <input
                value={form.port}
                onChange={(event) => setForm({ ...form, port: event.target.value })}
                placeholder="22"
              />
            </label>
            <label className="field">
              <span>只读账号</span>
              <select
                value={form.credentialRoId}
                onChange={(event) => setForm({ ...form, credentialRoId: event.target.value })}
              >
                <option value="">不配置（只读模式将不可用）</option>
                {credentials.map((credential) => (
                  <option key={credential.id} value={credential.id}>
                    {credential.username}
                  </option>
                ))}
              </select>
            </label>
            <label className="field">
              <span>读写账号</span>
              <select
                value={form.credentialRwId}
                onChange={(event) => setForm({ ...form, credentialRwId: event.target.value })}
              >
                <option value="">不配置（读写模式将不可用）</option>
                {credentials.map((credential) => (
                  <option key={credential.id} value={credential.id}>
                    {credential.username}
                  </option>
                ))}
              </select>
            </label>
            <label className="field span-2">
              <span>备注</span>
              <input
                value={form.notes}
                onChange={(event) => setForm({ ...form, notes: event.target.value })}
                placeholder="可选，例如：生产环境 / 测试机"
              />
            </label>
          </div>
          <p className="hint-box">
            建议在被管机器上单独创建一个无 sudo 的 <code>ai_ro</code> 账号作为只读账号，读写账号使用你自己的运维账号。
          </p>
        </Modal>
      ) : null}
    </div>
  );
}

import { useEffect, useState } from 'react';
import { api } from '../api';
import { Modal } from '../components/Modal';
import type { AuthType, Credential } from '../types';

interface FormState {
  id?: string;
  username: string;
  authType: AuthType;
  secret: string;
}

const EMPTY: FormState = { username: '', authType: 'password', secret: '' };

export default function CredentialsPage() {
  const [credentials, setCredentials] = useState<Credential[]>([]);
  const [form, setForm] = useState<FormState | null>(null);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [saving, setSaving] = useState(false);

  const load = async () => {
    try {
      setCredentials(await api<Credential[]>('/api/credentials'));
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    }
  };

  useEffect(() => {
    void load();
  }, []);

  useEffect(() => {
    if (!notice) return;
    const timer = setTimeout(() => setNotice(''), 5000);
    return () => clearTimeout(timer);
  }, [notice]);

  const openEdit = (credential: Credential) =>
    setForm({
      id: credential.id,
      username: credential.username,
      authType: credential.authType,
      secret: '',
    });

  const save = async () => {
    if (!form) return;
    setSaving(true);
    setError('');
    try {
      const payload: Record<string, unknown> = {
        username: form.username,
        authType: form.authType,
      };
      if (form.secret) payload.secret = form.secret;
      if (form.id) {
        await api(`/api/credentials/${form.id}`, { method: 'PUT', body: JSON.stringify(payload) });
      } else {
        await api('/api/credentials', { method: 'POST', body: JSON.stringify(payload) });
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

  const remove = async (credential: Credential) => {
    if (!window.confirm(`删除凭据「${credential.username}」？引用它的机器会失去对应账号。`)) return;
    try {
      await api(`/api/credentials/${credential.id}`, { method: 'DELETE' });
      setNotice('已删除');
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    }
  };

  return (
    <div className="page">
      <header className="page-head">
        <div>
          <h1>凭据</h1>
          <p className="muted">密码和私钥加密保存在本机，接口不会回显明文。</p>
        </div>
        <button className="btn primary" onClick={() => setForm({ ...EMPTY })}>
          + 添加凭据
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

      {credentials.length === 0 ? (
        <div className="empty-state">
          <div className="empty-mark">⚿</div>
          <h2>还没有凭据</h2>
          <p className="muted">至少创建两个：一个只读账号，一个读写账号。</p>
          <button className="btn primary" onClick={() => setForm({ ...EMPTY })}>
            添加第一组凭据
          </button>
        </div>
      ) : (
        <div className="table-card">
          <table>
            <thead>
              <tr>
                <th>用户名</th>
                <th>认证方式</th>
                <th>密钥状态</th>
                <th className="right">操作</th>
              </tr>
            </thead>
            <tbody>
              {credentials.map((credential) => (
                <tr key={credential.id}>
                  <td className="strong mono">{credential.username}</td>
                  <td>
                    <span className="badge neutral">{credential.authType === 'password' ? '密码' : '私钥'}</span>
                  </td>
                  <td>
                    {credential.hasSecret ? (
                      <span className="badge ok-soft">已保存</span>
                    ) : (
                      <span className="badge warn-soft">缺失</span>
                    )}
                  </td>
                  <td>
                    <div className="row actions">
                      <button className="btn ghost small" onClick={() => openEdit(credential)}>
                        编辑
                      </button>
                      <button className="btn danger small" onClick={() => remove(credential)}>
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
          title={form.id ? '编辑凭据' : '添加凭据'}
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
              <span>用户名</span>
              <input
                value={form.username}
                onChange={(event) => setForm({ ...form, username: event.target.value })}
                placeholder="ai_ro"
              />
            </label>
            <label className="field">
              <span>认证方式</span>
              <select
                value={form.authType}
                onChange={(event) => setForm({ ...form, authType: event.target.value as AuthType })}
              >
                <option value="password">密码</option>
                <option value="key">私钥</option>
              </select>
            </label>
            <label className="field span-2">
              <span>{form.authType === 'password' ? '密码' : '私钥内容'}</span>
              {form.authType === 'password' ? (
                <input
                  type="password"
                  value={form.secret}
                  onChange={(event) => setForm({ ...form, secret: event.target.value })}
                  placeholder={form.id ? '留空表示不修改' : '登录密码'}
                />
              ) : (
                <textarea
                  rows={8}
                  value={form.secret}
                  onChange={(event) => setForm({ ...form, secret: event.target.value })}
                  placeholder={form.id ? '留空表示不修改' : '-----BEGIN OPENSSH PRIVATE KEY-----'}
                  className="mono"
                />
              )}
            </label>
          </div>
          <p className="hint-box">私钥目前要求未加密（无 passphrase）。填写后不会回显，只能覆盖更新。</p>
        </Modal>
      ) : null}
    </div>
  );
}

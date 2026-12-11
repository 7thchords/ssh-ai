import { useEffect, useState } from 'react';
import { api } from '../api';
import { Modal } from '../components/Modal';
import type { Provider } from '../types';

interface FormState {
  id?: string;
  name: string;
  kind: 'deepseek' | 'vllm' | 'custom';
  baseUrl: string;
  model: string;
  temperature: string;
  supportsTools: boolean;
  isDefault: boolean;
  apiKey: string;
}

const EMPTY: FormState = {
  name: '本地 vLLM',
  kind: 'vllm',
  baseUrl: 'http://127.0.0.1:8000/v1',
  model: 'qwen-local',
  temperature: '0.2',
  supportsTools: true,
  isDefault: false,
  apiKey: '',
};

export default function SettingsPage() {
  const [providers, setProviders] = useState<Provider[]>([]);
  const [form, setForm] = useState<FormState | null>(null);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [saving, setSaving] = useState(false);
  const [testing, setTesting] = useState('');

  const load = async () => {
    try {
      setProviders(await api<Provider[]>('/api/providers'));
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

  const openEdit = (provider: Provider) =>
    setForm({
      id: provider.id,
      name: provider.name,
      kind: provider.kind,
      baseUrl: provider.baseUrl,
      model: provider.model,
      temperature: String(provider.temperature),
      supportsTools: provider.supportsTools,
      isDefault: provider.isDefault,
      apiKey: '',
    });

  const save = async () => {
    if (!form) return;
    setSaving(true);
    setError('');
    try {
      const payload = {
        name: form.name,
        kind: form.kind,
        baseUrl: form.baseUrl,
        model: form.model,
        temperature: Number(form.temperature),
        supportsTools: form.supportsTools,
        isDefault: form.isDefault,
        apiKey: form.apiKey || undefined,
      };
      if (form.id) {
        await api(`/api/providers/${form.id}`, { method: 'PUT', body: JSON.stringify(payload) });
      } else {
        await api('/api/providers', { method: 'POST', body: JSON.stringify(payload) });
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

  const test = async (provider: Provider) => {
    setTesting(provider.id);
    setError('');
    try {
      const result = await api<{ reply: string }>(`/api/providers/${provider.id}/test`, { method: 'POST' });
      setNotice(`${provider.name} 连接成功，模型回复：${result.reply || '(空)'}`);
    } catch (err) {
      setError(`${provider.name} 连接失败：${err instanceof Error ? err.message : String(err)}`);
    } finally {
      setTesting('');
    }
  };

  const setDefault = async (provider: Provider) => {
    try {
      await api(`/api/providers/${provider.id}`, {
        method: 'PUT',
        body: JSON.stringify({ isDefault: true }),
      });
      await load();
      setNotice(`已将 ${provider.name} 设为默认`);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    }
  };

  const remove = async (provider: Provider) => {
    if (!window.confirm(`删除模型配置「${provider.name}」？`)) return;
    try {
      await api(`/api/providers/${provider.id}`, { method: 'DELETE' });
      await load();
      setNotice('已删除');
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    }
  };

  return (
    <div className="page">
      <header className="page-head">
        <div>
          <h1>模型设置</h1>
          <p className="muted">DeepSeek 和本地 vLLM 都走 OpenAI 兼容协议，配好地址和模型名即可。</p>
        </div>
        <button className="btn primary" onClick={() => setForm({ ...EMPTY })}>
          + 添加接口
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

      <div className="provider-list">
        {providers.map((provider) => (
          <div key={provider.id} className="provider-card">
            <div className="provider-head">
              <div>
                <div className="row">
                  <h3>{provider.name}</h3>
                  {provider.isDefault ? <span className="badge accent">默认</span> : null}
                  <span className="badge neutral">{provider.kind}</span>
                </div>
                <div className="muted mono small-text">{provider.baseUrl}</div>
              </div>
              <div className="row">
                <button className="btn ghost small" onClick={() => test(provider)} disabled={testing === provider.id}>
                  {testing === provider.id ? '测试中…' : '测试连接'}
                </button>
                <button className="btn ghost small" onClick={() => openEdit(provider)}>
                  编辑
                </button>
                {!provider.isDefault ? (
                  <button className="btn ghost small" onClick={() => setDefault(provider)}>
                    设为默认
                  </button>
                ) : null}
                <button className="btn danger small" onClick={() => remove(provider)}>
                  删除
                </button>
              </div>
            </div>
            <div className="provider-meta">
              <span>
                模型 <strong>{provider.model}</strong>
              </span>
              <span>
                温度 <strong>{provider.temperature}</strong>
              </span>
              <span>
                工具调用 <strong>{provider.supportsTools ? '开启' : '关闭'}</strong>
              </span>
              <span>
                API Key{' '}
                {provider.apiKeySet ? (
                  <span className="badge ok-soft">已保存</span>
                ) : (
                  <span className="badge warn-soft">未填写</span>
                )}
              </span>
            </div>
          </div>
        ))}
      </div>

      <div className="info-card">
        <h3>怎么填</h3>
        <ul>
          <li>
            <strong>DeepSeek</strong>：Base URL 填 <code>https://api.deepseek.com/v1</code>，模型{' '}
            <code>deepseek-chat</code>，API Key 填你在官网创建的 key。
          </li>
          <li>
            <strong>本地 vLLM</strong>：Base URL 填 <code>http://机器IP:8000/v1</code>，模型填启动时{' '}
            <code>--served-model-name</code> 的名字，API Key 可留空。
          </li>
          <li>
            vLLM 需要加 <code>--enable-auto-tool-choice --tool-call-parser hermes</code> 才能被本工具调用工具；
            如果暂时没开，把「工具调用」关掉，模型只会聊天，不会操作服务器。
          </li>
        </ul>
      </div>

      {form ? (
        <Modal
          title={form.id ? '编辑模型接口' : '添加模型接口'}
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
              <input value={form.name} onChange={(event) => setForm({ ...form, name: event.target.value })} />
            </label>
            <label className="field">
              <span>类型</span>
              <select
                value={form.kind}
                onChange={(event) => setForm({ ...form, kind: event.target.value as FormState['kind'] })}
              >
                <option value="deepseek">DeepSeek</option>
                <option value="vllm">本地 vLLM</option>
                <option value="custom">其他 OpenAI 兼容</option>
              </select>
            </label>
            <label className="field span-2">
              <span>Base URL</span>
              <input
                value={form.baseUrl}
                onChange={(event) => setForm({ ...form, baseUrl: event.target.value })}
                placeholder="https://api.deepseek.com/v1"
              />
            </label>
            <label className="field">
              <span>模型名</span>
              <input value={form.model} onChange={(event) => setForm({ ...form, model: event.target.value })} />
            </label>
            <label className="field">
              <span>温度</span>
              <input
                value={form.temperature}
                onChange={(event) => setForm({ ...form, temperature: event.target.value })}
                placeholder="0.2"
              />
            </label>
            <label className="field span-2">
              <span>API Key</span>
              <input
                type="password"
                value={form.apiKey}
                onChange={(event) => setForm({ ...form, apiKey: event.target.value })}
                placeholder={form.id ? '留空表示不修改' : 'sk-...'}
              />
            </label>
            <label className="check">
              <input
                type="checkbox"
                checked={form.supportsTools}
                onChange={(event) => setForm({ ...form, supportsTools: event.target.checked })}
              />
              该接口支持原生工具调用
            </label>
            <label className="check">
              <input
                type="checkbox"
                checked={form.isDefault}
                onChange={(event) => setForm({ ...form, isDefault: event.target.checked })}
              />
              设为默认接口
            </label>
          </div>
        </Modal>
      ) : null}
    </div>
  );
}

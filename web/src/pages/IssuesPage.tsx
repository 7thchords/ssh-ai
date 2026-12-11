import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { api } from '../api';
import { Modal } from '../components/Modal';
import type { IssueSummary, Machine } from '../types';

function ClampedSummary({ text }: { text: string }) {
  const ref = useRef<HTMLDivElement>(null);
  const [expanded, setExpanded] = useState(false);
  const [overflow, setOverflow] = useState(false);

  useLayoutEffect(() => {
    if (expanded) return;
    const element = ref.current;
    if (!element) return;
    setOverflow(element.scrollHeight > element.clientHeight + 1);
  }, [text, expanded]);

  return (
    <div>
      <div ref={ref} className={`issue-summary ${expanded ? 'expanded' : ''}`}>
        {text}
      </div>
      {overflow ? (
        <button className="link-btn" onClick={() => setExpanded((value) => !value)}>
          {expanded ? '收起' : '展开'}
        </button>
      ) : null}
    </div>
  );
}

export default function IssuesPage({
  focusId,
  onOpenRecord,
}: {
  focusId?: string | null;
  onOpenRecord: (issueId: string) => void;
}) {
  const [issues, setIssues] = useState<IssueSummary[]>([]);
  const [machines, setMachines] = useState<Machine[]>([]);
  const [error, setError] = useState('');
  const [deleting, setDeleting] = useState<IssueSummary | null>(null);
  const [focus, setFocus] = useState<string | null>(null);
  const focusRef = useRef<HTMLTableRowElement | null>(null);

  const load = async () => {
    const [issueList, machineList] = await Promise.all([
      api<IssueSummary[]>('/api/issues'),
      api<Machine[]>('/api/machines'),
    ]);
    setIssues(issueList);
    setMachines(machineList);
  };

  useEffect(() => {
    void load().catch((err) => setError(err instanceof Error ? err.message : String(err)));
  }, []);

  useEffect(() => {
    if (!focusId) return;
    setFocus(focusId);
    requestAnimationFrame(() => focusRef.current?.scrollIntoView({ block: 'center', behavior: 'smooth' }));
  }, [focusId]);

  const machineNames = useMemo(
    () => new Map(machines.map((machine) => [machine.id, machine.name])),
    [machines],
  );

  const remove = async () => {
    if (!deleting) return;
    try {
      await api(`/api/issues/${deleting.id}`, { method: 'DELETE' });
      setDeleting(null);
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    }
  };

  return (
    <div className="page issues-page">
      <header className="page-head">
        <div>
          <h1>问题汇总</h1>
          <p className="muted">从对话记录中勾选连续对话后生成，一条汇总对应一个问题。</p>
        </div>
        <div className="page-head-actions">
          <span className="muted">{issues.length} 条</span>
        </div>
      </header>

      {error ? (
        <div className="banner error">
          <span>{error}</span>
          <button className="icon-btn" onClick={() => setError('')}>
            ×
          </button>
        </div>
      ) : null}

      {issues.length === 0 ? (
        <div className="empty-card">
          <h3>还没有问题汇总</h3>
          <p className="muted">到“对话”或“对话记录”里勾选连续的 AI 回答，然后点“总结问题”。</p>
        </div>
      ) : (
        <div className="table-wrap">
          <table className="issues-table">
            <thead>
              <tr>
                <th className="col-date">日期</th>
                <th className="col-summary">问题总结</th>
                <th className="col-action">操作</th>
              </tr>
            </thead>
            <tbody>
              {issues.map((issue) => (
                <tr
                  key={issue.id}
                  ref={focus === issue.id ? focusRef : undefined}
                  className={focus === issue.id ? 'focus-row' : ''}
                >
                  <td className="col-date">
                    <strong>{issue.date}</strong>
                    <div className="muted small-text">{machineNames.get(issue.machineId) || issue.machineId.slice(0, 8)}</div>
                  </td>
                  <td className="col-summary">
                    <ClampedSummary text={issue.summary} />
                  </td>
                  <td className="col-action">
                    <button className="btn small" onClick={() => onOpenRecord(issue.id)}>
                      详情
                    </button>
                    <button className="btn ghost danger-text small" onClick={() => setDeleting(issue)}>
                      删除
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {deleting ? (
        <Modal
          title="删除问题汇总"
          onClose={() => setDeleting(null)}
          footer={
            <>
              <button className="btn ghost" onClick={() => setDeleting(null)}>
                取消
              </button>
              <button className="btn danger" onClick={remove}>
                删除
              </button>
            </>
          }
        >
          <p>删除后，这条汇总关联的对话可以重新勾选并再次总结。</p>
          <p className="muted">{deleting.summary}</p>
        </Modal>
      ) : null}
    </div>
  );
}

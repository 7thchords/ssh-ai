import { useEffect, useMemo, useState } from 'react';
import { api, ApiError } from '../api';
import { Modal } from '../components/Modal';
import { TurnTranscript } from '../components/TurnTranscript';
import { orderedSelectedIds, toggleTurnSelection } from '../selection';
import type { ArchivedTurn, IssueSummary, RecordTreeMachine, Turn } from '../types';

interface DayDoc {
  date: string;
  machine: { id: string; name: string };
  turns: ArchivedTurn[];
}

function hasAnswer(turn: Turn): boolean {
  return turn.events.some((event) => event.type === 'assistant' && event.content.trim().length > 0);
}

export default function RecordsPage({
  focusIssueId,
  onBack,
  onOpenIssue,
}: {
  focusIssueId?: string | null;
  onBack?: () => void;
  onOpenIssue: (issueId: string) => void;
}) {
  const [tree, setTree] = useState<RecordTreeMachine[]>([]);
  const [machineId, setMachineId] = useState('');
  const [date, setDate] = useState('');
  const [day, setDay] = useState<DayDoc | null>(null);
  const [focusTurns, setFocusTurns] = useState<ArchivedTurn[] | null>(null);
  const [focusIssue, setFocusIssue] = useState<IssueSummary | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [selected, setSelected] = useState<string[]>([]);
  const [summarizing, setSummarizing] = useState(false);
  const [shake, setShake] = useState(false);
  const [alreadyIssues, setAlreadyIssues] = useState<IssueSummary[]>([]);
  const [notice, setNotice] = useState<string>('');

  const focusMode = Boolean(focusIssueId);

  useEffect(() => {
    void (async () => {
      try {
        const list = await api<RecordTreeMachine[]>('/api/records/tree');
        setTree(list);
        if (!focusIssueId) {
          const first = list[0];
          setMachineId((current) => current || first?.machineId || '');
          setDate((current) => current || first?.dates[0]?.date || '');
        }
      } catch (err) {
        setError(err instanceof Error ? err.message : String(err));
      }
    })();
  }, [focusIssueId]);

  useEffect(() => {
    if (focusIssueId) return;
    if (!machineId || !date) return;
    setLoading(true);
    setError('');
    void (async () => {
      try {
        const doc = await api<DayDoc>(
          `/api/records/day?machineId=${encodeURIComponent(machineId)}&date=${encodeURIComponent(date)}`,
        );
        setDay(doc);
        setSelected([]);
      } catch (err) {
        setError(err instanceof Error ? err.message : String(err));
        setDay(null);
      } finally {
        setLoading(false);
      }
    })();
  }, [machineId, date, focusIssueId]);

  useEffect(() => {
    if (!focusIssueId) {
      setFocusTurns(null);
      setFocusIssue(null);
      return;
    }
    setLoading(true);
    setError('');
    void (async () => {
      try {
        const issue = await api<IssueSummary>(`/api/issues/${encodeURIComponent(focusIssueId)}`);
        const turns = await api<ArchivedTurn[]>(
          `/api/records/turns?runIds=${encodeURIComponent(issue.runIds.join(','))}`,
        );
        setFocusIssue(issue);
        setFocusTurns(turns);
        setSelected([]);
      } catch (err) {
        setError(err instanceof Error ? err.message : String(err));
      } finally {
        setLoading(false);
      }
    })();
  }, [focusIssueId]);

  const turns = focusMode ? focusTurns ?? [] : day?.turns ?? [];
  const selectableTurns = useMemo(
    () => turns.filter((turn) => hasAnswer(turn)).map((turn) => ({ id: turn.id, sessionId: turn.sessionId })),
    [turns],
  );
  const selectableIds = useMemo(() => new Set(selectableTurns.map((turn) => turn.id)), [selectableTurns]);
  const selectedSet = useMemo(() => new Set(selected), [selected]);

  const toggleTurn = (runId: string) => {
    const target = selectableTurns.find((turn) => turn.id === runId);
    if (!target) return;
    const result = toggleTurnSelection(selected, selectableTurns, target);
    if (result.error) setError(result.error);
    else setError('');
    setSelected(result.selected);
  };

  const summarizeSelection = async () => {
    const ids = orderedSelectedIds(selected, selectableTurns);
    if (ids.length === 0) return;
    setSummarizing(true);
    setError('');
    setNotice('');
    try {
      const issue = await api<IssueSummary>('/api/issues/summarize', {
        method: 'POST',
        body: JSON.stringify({ runIds: ids }),
      });
      setSelected([]);
      setNotice(`已生成问题汇总：${issue.summary.slice(0, 60)}${issue.summary.length > 60 ? '…' : ''}`);
    } catch (err) {
      if (err instanceof ApiError && err.status === 409) {
        setShake(true);
        window.setTimeout(() => setShake(false), 800);
        setAlreadyIssues(Array.isArray(err.data?.issues) ? err.data.issues : []);
      } else {
        setError(err instanceof Error ? err.message : String(err));
      }
    } finally {
      setSummarizing(false);
    }
  };

  const activeMachine = tree.find((item) => item.machineId === machineId);

  return (
    <div className="page records-page">
      <header className="page-head">
        <div>
          <h1>对话记录</h1>
          <p className="muted">按机器和日期归档，可勾选连续对话生成问题汇总。</p>
        </div>
        <div className="page-head-actions">
          {onBack ? (
            <button className="btn ghost" onClick={onBack}>
              ← 返回问题汇总
            </button>
          ) : null}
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

      {notice ? (
        <div className="banner ok">
          <span>{notice}</span>
          <button className="icon-btn" onClick={() => setNotice('')}>
            ×
          </button>
        </div>
      ) : null}

      {focusMode ? (
        <div className="banner hint">
          {focusIssue ? `问题汇总详情：${focusIssue.summary}` : '正在加载问题汇总…'}
        </div>
      ) : null}

      <div className={`records-layout ${focusMode ? 'focus' : ''}`}>
        {!focusMode ? (
          <aside className="records-tree">
            {tree.length === 0 ? <div className="muted empty-note">还没有归档对话</div> : null}
            {tree.map((item) => (
              <div key={item.machineId} className="records-machine">
                <div className="records-machine-name">{item.machineName}</div>
                {item.dates.map((entry) => (
                  <button
                    key={entry.date}
                    className={`records-date ${item.machineId === machineId && entry.date === date ? 'active' : ''}`}
                    onClick={() => {
                      setMachineId(item.machineId);
                      setDate(entry.date);
                    }}
                  >
                    <span>{entry.date}</span>
                    <span className="muted">{entry.turns} 条</span>
                  </button>
                ))}
              </div>
            ))}
          </aside>
        ) : null}

        <section className="records-main">
          {!focusMode && activeMachine ? (
            <div className="records-day-head">
              <strong>{activeMachine.machineName}</strong>
              <span className="muted">{date}</span>
            </div>
          ) : null}

          {loading ? <div className="muted empty-note">加载中…</div> : null}
          {!loading && turns.length === 0 ? <div className="muted empty-note">这一天还没有归档对话</div> : null}

          <div className="turn-list">
            {turns.map((turn) => (
              <TurnTranscript
                key={`${turn.id}-${turn.date ?? ''}`}
                turn={turn}
                selected={selectedSet.has(turn.id)}
                selectable={selectableIds.has(turn.id)}
                onToggle={() => toggleTurn(turn.id)}
                highlight={focusMode}
              />
            ))}
          </div>
        </section>
      </div>

      {selected.length > 0 ? (
        <div className={`selection-bar ${shake ? 'shake' : ''}`}>
          <span>
            已选 <strong>{selected.length}</strong> 条对话
          </span>
          <button className="btn primary small" onClick={summarizeSelection} disabled={summarizing}>
            {summarizing ? '总结中…' : '总结问题'}
          </button>
          <button className="btn ghost small" onClick={() => setSelected([])} disabled={summarizing}>
            清空
          </button>
        </div>
      ) : null}

      {alreadyIssues.length > 0 ? (
        <Modal
          title="所选对话已有汇总"
          onClose={() => setAlreadyIssues([])}
          footer={
            <button className="btn ghost" onClick={() => setAlreadyIssues([])}>
              关闭
            </button>
          }
        >
          <p>选中的对话里已经有汇总过的问题，本次不会重复生成。</p>
          <div className="already-list">
            {alreadyIssues.map((issue) => (
              <button
                key={issue.id}
                className="already-item"
                onClick={() => {
                  setAlreadyIssues([]);
                  onOpenIssue(issue.id);
                }}
              >
                <span className="already-date">{issue.date}</span>
                <span>{issue.summary}</span>
              </button>
            ))}
          </div>
        </Modal>
      ) : null}
    </div>
  );
}

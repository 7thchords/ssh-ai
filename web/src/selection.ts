export interface SelectableTurn {
  id: string;
  sessionId: string;
}

export interface ToggleResult {
  selected: string[];
  error?: string;
}

/**
 * Enforces a single contiguous block inside one session.
 * Clicking outside the current block fills the gap; clicking a middle item
 * clears the selection so the user can start a new block.
 */
export function toggleTurnSelection(
  selected: string[],
  ordered: SelectableTurn[],
  target: SelectableTurn,
): ToggleResult {
  if (!target.sessionId) return { selected, error: '这条对话缺少会话信息' };

  if (selected.length === 0) return { selected: [target.id] };

  const selectedSet = new Set(selected);
  const selectedTurns = ordered.filter((turn) => selectedSet.has(turn.id));
  if (selectedTurns.some((turn) => turn.sessionId !== target.sessionId)) {
    return { selected, error: '只能选择同一个会话内的连续对话' };
  }

  const targetIndex = ordered.findIndex((turn) => turn.id === target.id);
  if (targetIndex < 0) return { selected, error: '这条对话当前不可选' };

  if (selectedSet.has(target.id)) {
    const indices = selectedTurns
      .map((turn) => ordered.findIndex((item) => item.id === turn.id))
      .sort((a, b) => a - b);
    const first = indices[0];
    const last = indices[indices.length - 1];
    if (targetIndex === first || targetIndex === last) {
      return { selected: selected.filter((id) => id !== target.id) };
    }
    return { selected: [], error: '已清空选择，请重新选择连续区间' };
  }

  const indices = selectedTurns
    .map((turn) => ordered.findIndex((item) => item.id === turn.id))
    .sort((a, b) => a - b);
  const min = Math.min(indices[0], targetIndex);
  const max = Math.max(indices[indices.length - 1], targetIndex);
  const range = ordered.slice(min, max + 1);
  if (range.some((turn) => turn.sessionId !== target.sessionId)) {
    return { selected, error: '只能选择同一个会话内的连续对话' };
  }
  return { selected: range.map((turn) => turn.id) };
}

export function orderedSelectedIds(selected: string[], ordered: SelectableTurn[]): string[] {
  const set = new Set(selected);
  return ordered.filter((turn) => set.has(turn.id)).map((turn) => turn.id);
}

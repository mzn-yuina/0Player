// ============================================================
// 移行処理（v1 → v2）— 本体とは分離してある。
//
// v1 のメモ形式: { items: [{ id, text, refs: [操作ID, ...] }], nextId }
// v2 のメモ形式: { items: [{ id, text, boardId: 操作ID | null }], nextId }
//   - id はメモ側の ID（メモの粒度）。操作 ID とは一致しない。
//   - boardId は「紐づく盤面」を指す履歴内部の ID で、画面には出さない。
//   - v1 で複数参照があった項目は、先頭の参照を boardId とする。
//
// 呼び出し箇所は2つだけ:
//   1. sidebar.js の init()        — 保存済みメモの読み込み時
//   2. game.js の importSaveFile() — Export ファイルの Import 時
// 移行が不要になったら、このファイルと上記2箇所の呼び出し、
// index.html の <script src="js/migration.js"> を消すだけでよい。
// 本体のコード（save.js / sidebar.js の通常処理）は移行に依存しない。
// ============================================================

class Migration {
  // メモデータが v1 形式かどうか。
  static isV1Memo(memo) {
    if (!memo || !Array.isArray(memo.items)) return false;
    return memo.items.some(i => i && Array.isArray(i.refs));
  }

  // v1 メモ → v2 メモ。v2 形式ならそのまま返す。
  static migrateMemoData(memo) {
    if (!memo || !Array.isArray(memo.items)) return { items: [], nextId: 1 };
    if (!Migration.isV1Memo(memo)) return memo;
    const items = memo.items
      .filter(i => i && typeof i.text === 'string')
      .map(i => {
        const refs = Array.isArray(i.refs) ? i.refs.filter(r => typeof r === 'number') : [];
        return { id: i.id, text: i.text, boardId: refs.length ? refs[0] : null };
      });
    const nextId = memo.nextId || (items.reduce((m, i) => Math.max(m, i.id || 0), 0) + 1);
    return { items, nextId };
  }

  // Export ファイル全体（v1）→ v2。v2 ならそのまま返す。
  static migrateSaveData(data) {
    if (!data || typeof data !== 'object') return data;
    if (data.version === 2) return data;
    const out = { ...data, version: 2 };
    if (data.memo) out.memo = Migration.migrateMemoData(data.memo);
    return out;
  }
}

// Right sidebar: item-type memo (System 2, format B) with a MEMO tree.
//
// Granularity (design spec, decided 2026-11-29):
// - The per-operation history is internal. Its ids are never shown.
// - Memos have their own ids (creation order), independent of operation ids.
// - The tree shows MEMOS with a board attached, structured by how their
//   boards derive from each other in the history. Memos without a board
//   are plain memos and stay outside the tree.
// - What matters is the process: the operations between a parent memo's
//   board and a child memo's board can be stepped through.
//
// Memo model (v2): { id, text, boardId | null }

class SidebarUI {
  constructor({ history, store, onLayoutChange, onExport, onImportFile, onReset }) {
    this.history = history;
    this.store = store;
    this.onLayoutChange = onLayoutChange || (() => {});
    this.onExport = onExport || (() => {});
    this.onImportFile = onImportFile || (() => {});
    this.onReset = onReset || (() => {});

    this.memoItems = []; // [{id, text, boardId}]
    this.memoNextId = 1;
    this._expandedSteps = new Set(); // memo ids whose process is shown

    this.ui = { width: 320, collapsed: false };
    this._memoSaveTimer = null;

    this.els = {
      sidebar: document.getElementById('sidebar'),
      resizer: document.getElementById('sidebar-resizer'),
      expandBtn: document.getElementById('sidebar-expand'),
      collapseBtn: document.getElementById('sidebar-collapse'),
      undoBtn: document.getElementById('undo-btn'),
      redoBtn: document.getElementById('redo-btn'),
      exportBtn: document.getElementById('export-btn'),
      importBtn: document.getElementById('import-btn'),
      importFile: document.getElementById('import-file'),
      resetBtn: document.getElementById('reset-btn'),
      memoAddBtn: document.getElementById('memo-add-btn'),
      memoTree: document.getElementById('memo-tree'),
      memoPlain: document.getElementById('memo-plain'),
      usageLabel: document.getElementById('history-usage')
    };
  }

  async init() {
    const [memoRaw, ui] = await Promise.all([this.store.get('memo'), this.store.get('ui')]);
    if (memoRaw) {
      // Migration call site 1 of 2 (stored memo). See migration.js.
      const memo = Migration.migrateMemoData(memoRaw);
      if (Array.isArray(memo.items)) {
        this.memoItems = memo.items.filter(i => i && typeof i.text === 'string')
          .map(i => ({ id: i.id, text: i.text, boardId: (typeof i.boardId === 'number') ? i.boardId : null }));
        this.memoNextId = memo.nextId || (this.memoItems.reduce((m, i) => Math.max(m, i.id || 0), 0) + 1);
      }
    }
    if (ui) this.ui = { ...this.ui, ...ui };
    this._bind();
    this._applyUi();
    this.renderAll();
    this.history.onChange(() => this.renderAll());
  }

  _bind() {
    const e = this.els;
    e.undoBtn.addEventListener('click', () => this.history.undo());
    e.redoBtn.addEventListener('click', () => this.history.redo());
    e.exportBtn.addEventListener('click', () => this.onExport());
    e.importBtn.addEventListener('click', () => e.importFile.click());
    e.importFile.addEventListener('change', () => {
      const f = e.importFile.files[0];
      if (f) this.onImportFile(f);
      e.importFile.value = '';
    });
    e.resetBtn.addEventListener('click', () => this.onReset());
    e.memoAddBtn.addEventListener('click', () => this.addMemoItem());
    e.collapseBtn.addEventListener('click', () => { this.ui.collapsed = true; this._saveUi(); this._applyUi(); });
    e.expandBtn.addEventListener('click', () => { this.ui.collapsed = false; this._saveUi(); this._applyUi(); });

    // Resizer drag
    let dragging = false;
    e.resizer.addEventListener('mousedown', (ev) => { dragging = true; ev.preventDefault(); });
    window.addEventListener('mousemove', (ev) => {
      if (!dragging) return;
      const w = Math.max(200, Math.min(600, window.innerWidth - ev.clientX));
      this.ui.width = w;
      this.els.sidebar.style.width = w + 'px';
      this.onLayoutChange();
    });
    window.addEventListener('mouseup', () => {
      if (!dragging) return;
      dragging = false;
      this._saveUi();
      this.onLayoutChange();
    });
  }

  _applyUi() {
    const e = this.els;
    e.sidebar.style.width = this.ui.width + 'px';
    e.sidebar.classList.toggle('hidden', this.ui.collapsed);
    e.resizer.classList.toggle('hidden', this.ui.collapsed);
    e.expandBtn.classList.toggle('hidden', !this.ui.collapsed);
    this.onLayoutChange();
  }

  _saveUi() { this.store.put('ui', this.ui); }
  _saveMemo() {
    clearTimeout(this._memoSaveTimer);
    this._memoSaveTimer = setTimeout(() => {
      this.store.put('memo', { items: this.memoItems, nextId: this.memoNextId });
    }, 200);
  }

  exportMemo() { return { items: this.memoItems, nextId: this.memoNextId }; }

  importMemo(data) {
    if (!data || !Array.isArray(data.items)) return false;
    this.memoItems = data.items.filter(i => i && typeof i.text === 'string')
      .map(i => ({ id: i.id, text: i.text, boardId: (typeof i.boardId === 'number') ? i.boardId : null }));
    this.memoNextId = data.nextId || (this.memoItems.reduce((m, i) => Math.max(m, i.id || 0), 0) + 1);
    this._saveMemo();
    this.renderMemo();
    return true;
  }

  renderAll() { this.renderBar(); this.renderMemo(); this.renderHistoryInfo(); }

  renderBar() {
    this.els.undoBtn.disabled = !this.history.canUndo();
    this.els.redoBtn.disabled = !this.history.canRedo();
  }

  // Storage info only. The history itself is never listed on screen.
  renderHistoryInfo() {
    try {
      const bytes = JSON.stringify(this.history.exportData()).length;
      this.els.usageLabel.textContent = `履歴 ${this.history.snapshots.size}件・約${Math.max(1, Math.round(bytes / 1024))}KB（自動削除はしません）`;
    } catch (e) { this.els.usageLabel.textContent = ''; }
  }

  // ---- Memo tree construction ----

  // Parent of a board-attached memo: the memo whose board is the nearest
  // ancestor of this memo's board. Memos on the same board are siblings.
  _memoParent(item, attached) {
    let best = null, bestDepth = -1;
    for (const other of attached) {
      if (other.id === item.id || other.boardId === item.boardId) continue;
      if (!this.history.isAncestor(other.boardId, item.boardId)) continue;
      const depth = this.history.ancestorChain(other.boardId).length;
      if (depth > bestDepth || (depth === bestDepth && best && other.id < best.id)) {
        best = other; bestDepth = depth;
      }
    }
    return best;
  }

  _buildMemoTree(attached) {
    const nodes = new Map();
    for (const item of attached) nodes.set(item.id, { item, parent: null, children: [] });
    for (const node of nodes.values()) {
      const parent = this._memoParent(node.item, attached);
      if (parent) {
        node.parent = nodes.get(parent.id) || null;
        if (node.parent) node.parent.children.push(node);
      }
    }
    const byId = (a, b) => a.item.id - b.item.id;
    for (const node of nodes.values()) node.children.sort(byId);
    return [...nodes.values()].filter(n => !n.parent).sort(byId);
  }

  // ---- Memo rendering ----

  addMemoItem() {
    const item = { id: this.memoNextId++, text: '', boardId: this.history.currentId };
    this.memoItems.push(item);
    this._saveMemo();
    this.renderMemo();
    const ta = this.els.sidebar.querySelector(`textarea[data-memo-id="${item.id}"]`);
    if (ta) ta.focus();
  }

  renderMemo() {
    const active = document.activeElement;
    const activeId = active && active.dataset ? active.dataset.memoId : null;
    const activePos = active && active.selectionStart !== undefined ? active.selectionStart : null;

    const attached = this.memoItems.filter(i => i.boardId !== null && this.history.snapshots.has(i.boardId));
    const plain = this.memoItems.filter(i => !(i.boardId !== null && this.history.snapshots.has(i.boardId)));

    const treeEl = this.els.memoTree;
    treeEl.innerHTML = '';
    if (attached.length === 0) {
      const p = document.createElement('p');
      p.className = 'memo-empty';
      p.textContent = '盤面に紐づいたメモはまだありません。';
      treeEl.appendChild(p);
    } else {
      treeEl.appendChild(this._renderTreeNodes(this._buildMemoTree(attached)));
    }

    const plainEl = this.els.memoPlain;
    plainEl.innerHTML = '';
    if (plain.length > 0) {
      const h = document.createElement('h4');
      h.className = 'memo-plain-head';
      h.textContent = '盤面なしメモ';
      plainEl.appendChild(h);
      for (const item of plain) plainEl.appendChild(this._buildMemoItem(item, null));
    }

    if (activeId !== null) {
      const ta = this.els.sidebar.querySelector(`textarea[data-memo-id="${activeId}"]`);
      if (ta) {
        ta.focus();
        if (activePos !== null) { try { ta.setSelectionRange(activePos, activePos); } catch (e) {} }
      }
    }
  }

  _renderTreeNodes(nodes) {
    const ul = document.createElement('ul');
    ul.className = 'memo-tree-list';
    for (const node of nodes) {
      const li = document.createElement('li');
      li.appendChild(this._buildMemoItem(node.item, node.parent ? node.parent.item : null));
      if (node.children.length) li.appendChild(this._renderTreeNodes(node.children));
      ul.appendChild(li);
    }
    return ul;
  }

  _buildMemoItem(item, parentItem) {
    const wrap = document.createElement('div');
    wrap.className = 'memo-item';

    const head = document.createElement('div');
    head.className = 'memo-item-head';

    const idLabel = document.createElement('span');
    idLabel.className = 'memo-id';
    idLabel.textContent = `メモ${item.id}`;
    head.appendChild(idLabel);

    const hasBoard = item.boardId !== null && this.history.snapshots.has(item.boardId);
    let baseBoardId = null;
    if (hasBoard) {
      baseBoardId = parentItem ? parentItem.boardId : 0;
      const steps = this.history.pathFromTo(baseBoardId, item.boardId);
      const info = document.createElement('span');
      info.className = 'memo-board-info';
      const baseLabel = parentItem ? `メモ${parentItem.id}から` : '初期状態から';
      info.textContent = steps
        ? `${baseLabel}：${this.history.diffBetweenIds(baseBoardId, item.boardId)}（${steps.length}手）`
        : `${baseLabel}：辿れません`;
      head.appendChild(info);
    }
    wrap.appendChild(head);

    const actions = document.createElement('div');
    actions.className = 'memo-actions';
    if (hasBoard) {
      const go = document.createElement('button');
      go.type = 'button';
      go.textContent = 'この盤面へ移動';
      go.addEventListener('click', () => this.history.jump(item.boardId));
      actions.appendChild(go);

      const proc = document.createElement('button');
      proc.type = 'button';
      proc.textContent = this._expandedSteps.has(item.id) ? '過程を隠す' : '過程を表示';
      proc.addEventListener('click', () => {
        if (this._expandedSteps.has(item.id)) this._expandedSteps.delete(item.id);
        else this._expandedSteps.add(item.id);
        this.renderMemo();
      });
      actions.appendChild(proc);

      const detach = document.createElement('button');
      detach.type = 'button';
      detach.textContent = '盤面を外す';
      detach.addEventListener('click', () => {
        item.boardId = null;
        this._saveMemo(); this.renderMemo();
      });
      actions.appendChild(detach);
    } else {
      const attach = document.createElement('button');
      attach.type = 'button';
      attach.textContent = '現在の盤面を付ける';
      attach.addEventListener('click', () => {
        item.boardId = this.history.currentId;
        this._saveMemo(); this.renderMemo();
      });
      actions.appendChild(attach);
    }

    const del = document.createElement('button');
    del.type = 'button';
    del.className = 'memo-delete';
    del.textContent = '削除';
    del.addEventListener('click', () => {
      if (confirm('このメモ項目を削除しますか？')) {
        this.memoItems = this.memoItems.filter(i => i.id !== item.id);
        this._expandedSteps.delete(item.id);
        this._saveMemo(); this.renderMemo();
      }
    });
    actions.appendChild(del);
    wrap.appendChild(actions);

    if (hasBoard && this._expandedSteps.has(item.id) && baseBoardId !== null) {
      const steps = this.history.stepsBetween(baseBoardId, item.boardId);
      const box = document.createElement('ol');
      box.className = 'memo-steps';
      if (steps) {
        for (const st of steps) {
          const li = document.createElement('li');
          li.textContent = st.summary;
          box.appendChild(li);
        }
      }
      wrap.appendChild(box);
    }

    const ta = document.createElement('textarea');
    ta.className = 'memo-text';
    ta.dataset.memoId = item.id;
    ta.value = item.text;
    ta.placeholder = '推察したルールを書く';
    ta.rows = 3;
    ta.addEventListener('input', () => {
      item.text = ta.value;
      this._saveMemo();
    });
    wrap.appendChild(ta);
    return wrap;
  }
}

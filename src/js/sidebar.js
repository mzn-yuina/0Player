// Right sidebar: item-type memo (System 2, format B) + history tree.
// Memo format B: one inferred rule = one memo item. Inside an item the text
// is free-form multi-line. References to snapshots belong to the item, are
// shown as chips at the item head, and are clickable to jump.

class SidebarUI {
  constructor({ history, store, onLayoutChange, onExport, onImportFile, onReset }) {
    this.history = history;
    this.store = store;
    this.onLayoutChange = onLayoutChange || (() => {});
    this.onExport = onExport || (() => {});
    this.onImportFile = onImportFile || (() => {});
    this.onReset = onReset || (() => {});

    this.memoItems = []; // [{id, text, refs:[snapshotId]}]
    this.memoNextId = 1;

    this.ui = { width: 320, collapsed: false, historyCollapsed: false };
    this._memoSaveTimer = null;

    this.els = {
      sidebar: document.getElementById('sidebar'),
      resizer: document.getElementById('sidebar-resizer'),
      expandBtn: document.getElementById('sidebar-expand'),
      collapseBtn: document.getElementById('sidebar-collapse'),
      currentLabel: document.getElementById('current-snapshot'),
      undoBtn: document.getElementById('undo-btn'),
      redoBtn: document.getElementById('redo-btn'),
      exportBtn: document.getElementById('export-btn'),
      importBtn: document.getElementById('import-btn'),
      importFile: document.getElementById('import-file'),
      resetBtn: document.getElementById('reset-btn'),
      memoAddBtn: document.getElementById('memo-add-btn'),
      memoList: document.getElementById('memo-list'),
      historyToggle: document.getElementById('history-toggle'),
      historyTree: document.getElementById('history-tree'),
      historyCount: document.getElementById('history-count'),
      usageLabel: document.getElementById('history-usage')
    };
  }

  async init() {
    const [memo, ui] = await Promise.all([this.store.get('memo'), this.store.get('ui')]);
    if (memo && Array.isArray(memo.items)) {
      this.memoItems = memo.items.filter(i => i && typeof i.text === 'string')
        .map(i => ({ id: i.id, text: i.text, refs: Array.isArray(i.refs) ? i.refs.filter(r => typeof r === 'number') : [] }));
      this.memoNextId = memo.nextId || (this.memoItems.reduce((m, i) => Math.max(m, i.id || 0), 0) + 1);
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
    e.historyToggle.addEventListener('click', () => {
      this.ui.historyCollapsed = !this.ui.historyCollapsed;
      this._saveUi(); this._applyUi();
    });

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
    e.historyTree.classList.toggle('hidden', this.ui.historyCollapsed);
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
      .map(i => ({ id: i.id, text: i.text, refs: Array.isArray(i.refs) ? i.refs.filter(r => typeof r === 'number') : [] }));
    this.memoNextId = data.nextId || (this.memoItems.reduce((m, i) => Math.max(m, i.id || 0), 0) + 1);
    this._saveMemo();
    this.renderMemo();
    return true;
  }

  renderAll() { this.renderBar(); this.renderMemo(); this.renderHistory(); }

  renderBar() {
    const e = this.els;
    e.currentLabel.textContent = `現在 #${this.history.currentId}`;
    e.undoBtn.disabled = !this.history.canUndo();
    e.redoBtn.disabled = !this.history.canRedo();
  }

  // ---- Memo (format B) ----

  addMemoItem() {
    const item = { id: this.memoNextId++, text: '', refs: [this.history.currentId] };
    this.memoItems.push(item);
    this._saveMemo();
    this.renderMemo();
    const ta = this.els.memoList.querySelector(`textarea[data-memo-id="${item.id}"]`);
    if (ta) ta.focus();
  }

  renderMemo() {
    const list = this.els.memoList;
    // Preserve focus/caret of the textarea being edited, if any.
    const active = document.activeElement;
    const activeId = active && active.dataset ? active.dataset.memoId : null;
    const activePos = active && active.selectionStart !== undefined ? active.selectionStart : null;

    list.innerHTML = '';
    if (this.memoItems.length === 0) {
      const p = document.createElement('p');
      p.className = 'memo-empty';
      p.textContent = 'メモはまだありません。「＋ 項目を追加」で、推察したルールを1件ずつ追加できます。';
      list.appendChild(p);
      return;
    }
    for (const item of this.memoItems) {
      list.appendChild(this._buildMemoItem(item));
    }
    if (activeId !== null) {
      const ta = list.querySelector(`textarea[data-memo-id="${activeId}"]`);
      if (ta) {
        ta.focus();
        if (activePos !== null) { try { ta.setSelectionRange(activePos, activePos); } catch (e) {} }
      }
    }
  }

  _buildMemoItem(item) {
    const wrap = document.createElement('div');
    wrap.className = 'memo-item';

    const head = document.createElement('div');
    head.className = 'memo-item-head';

    const refs = document.createElement('span');
    refs.className = 'memo-refs';
    for (const refId of item.refs) {
      const chip = document.createElement('button');
      chip.type = 'button';
      chip.className = 'ref-chip';
      chip.textContent = `#${refId}`;
      const summary = this.history.snapshots.has(refId)
        ? `${this.history.diffSummary(refId)}${this.history.relationToCurrent(refId) ? '・' + this.history.relationToCurrent(refId) : ''}`
        : '見つかりません（削除された可能性があります）';
      chip.title = summary;
      chip.addEventListener('click', () => this.history.jump(refId));
      refs.appendChild(chip);

      const rm = document.createElement('button');
      rm.type = 'button';
      rm.className = 'ref-remove';
      rm.textContent = '×';
      rm.title = `#${refId} の参照を外す`;
      rm.addEventListener('click', () => {
        item.refs = item.refs.filter(r => r !== refId);
        this._saveMemo(); this.renderMemo();
      });
      refs.appendChild(rm);
    }
    head.appendChild(refs);

    if (!item.refs.includes(this.history.currentId)) {
      const add = document.createElement('button');
      add.type = 'button';
      add.className = 'ref-add-current';
      add.textContent = `＋ 現在 #${this.history.currentId}`;
      add.title = '現在のスナップショットをこの項目の参照に追加';
      add.addEventListener('click', () => {
        item.refs.push(this.history.currentId);
        this._saveMemo(); this.renderMemo();
      });
      head.appendChild(add);
    }

    const del = document.createElement('button');
    del.type = 'button';
    del.className = 'memo-delete';
    del.textContent = '削除';
    del.addEventListener('click', () => {
      if (confirm('このメモ項目を削除しますか？')) {
        this.memoItems = this.memoItems.filter(i => i.id !== item.id);
        this._saveMemo(); this.renderMemo();
      }
    });
    head.appendChild(del);
    wrap.appendChild(head);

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

  // ---- History tree ----

  renderHistory() {
    const tree = this.els.historyTree;
    this.els.historyCount.textContent = `（${this.history.snapshots.size}件）`;
    // Rough usage display: serialized history size. Nothing is auto-deleted;
    // this is informational only.
    try {
      const bytes = JSON.stringify(this.history.exportData()).length;
      this.els.usageLabel.textContent = `履歴データ量 約${Math.max(1, Math.round(bytes / 1024))}KB（自動削除はしません）`;
    } catch (e) { this.els.usageLabel.textContent = ''; }

    tree.innerHTML = '';
    const children = new Map();
    for (const snap of this.history.snapshots.values()) {
      const key = snap.parent === null ? 'root' : snap.parent;
      if (!children.has(key)) children.set(key, []);
      children.get(key).push(snap.id);
    }
    for (const arr of children.values()) arr.sort((a, b) => a - b);

    const build = (parentKey) => {
      const ul = document.createElement('ul');
      ul.className = 'history-tree-list';
      for (const id of children.get(parentKey) || []) {
        const li = document.createElement('li');
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = 'history-node' + (id === this.history.currentId ? ' current' : '');
        const rel = this.history.relationToCurrent(id);
        btn.textContent = `#${id} ${this.history.diffSummary(id)}${rel && id !== this.history.currentId ? '（' + rel + '）' : ''}${id === this.history.currentId ? ' ← 現在' : ''}`;
        btn.title = `クリックで #${id} へ移動`;
        btn.addEventListener('click', () => this.history.jump(id));
        li.appendChild(btn);
        const sub = build(id);
        if (sub) li.appendChild(sub);
        ul.appendChild(li);
      }
      return ul.children.length ? ul : null;
    };
    const root = build('root');
    if (root) tree.appendChild(root);
  }
}

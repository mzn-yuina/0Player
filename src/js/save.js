// Persistence (IndexedDB) and snapshot history for 0Player.
// History model (see design spec):
// - Each snapshot has an immutable, never-reused numeric id, assigned only at creation.
// - Each snapshot (except #0) has exactly one parent. Undo follows the parent.
// - Redo follows the path just undone (a redo stack), never "the child".
// - Nothing is ever deleted automatically.

class SaveStore {
  constructor() {
    this.dbPromise = null;
    this.fallbackPrefix = '0player-fallback:';
  }

  _open() {
    if (!this.dbPromise) {
      this.dbPromise = new Promise((resolve, reject) => {
        const req = indexedDB.open('0player-db', 1);
        req.onupgradeneeded = () => {
          req.result.createObjectStore('kv');
        };
        req.onsuccess = () => resolve(req.result);
        req.onerror = () => reject(req.error);
      });
    }
    return this.dbPromise;
  }

  async get(key) {
    try {
      const db = await this._open();
      return await new Promise((resolve, reject) => {
        const req = db.transaction('kv', 'readonly').objectStore('kv').get(key);
        req.onsuccess = () => resolve(req.result ?? null);
        req.onerror = () => reject(req.error);
      });
    } catch (e) {
      try {
        const raw = localStorage.getItem(this.fallbackPrefix + key);
        return raw ? JSON.parse(raw) : null;
      } catch (e2) { return null; }
    }
  }

  async put(key, value) {
    try {
      const db = await this._open();
      await new Promise((resolve, reject) => {
        const req = db.transaction('kv', 'readwrite').objectStore('kv').put(value, key);
        req.onsuccess = () => resolve();
        req.onerror = () => reject(req.error);
      });
    } catch (e) {
      try { localStorage.setItem(this.fallbackPrefix + key, JSON.stringify(value)); } catch (e2) { /* quota: keep in-memory only */ }
    }
  }

  async clearAll() {
    try {
      const db = await this._open();
      await new Promise((resolve, reject) => {
        const req = db.transaction('kv', 'readwrite').objectStore('kv').clear();
        req.onsuccess = () => resolve();
        req.onerror = () => reject(req.error);
      });
    } catch (e) { /* ignore */ }
    try {
      for (const k of Object.keys(localStorage)) {
        if (k.startsWith(this.fallbackPrefix)) localStorage.removeItem(k);
      }
    } catch (e) { /* ignore */ }
  }
}

class History {
  constructor(stage, store) {
    this.stage = stage;
    this.store = store;
    this.snapshots = new Map(); // id -> {id, parent, state}
    this.currentId = null;
    this.nextId = 0;
    this.redoStack = []; // ids, last element is the next redo target
    this.listeners = [];
  }

  onChange(fn) { this.listeners.push(fn); }
  _emit() { for (const fn of this.listeners) fn(this); }

  initNew() {
    const state = this.stage.serializeState();
    this.snapshots = new Map([[0, { id: 0, parent: null, state }]]);
    this.currentId = 0;
    this.nextId = 1;
    this.redoStack = [];
    this.persist();
    this._emit();
  }

  async load() {
    const data = await this.store.get('history');
    if (!data || !Array.isArray(data.snapshots) || data.snapshots.length === 0) return false;
    if (!this._restore(data)) return false;
    this.applyCurrent();
    this._emit();
    return true;
  }

  _restore(data) {
    try {
      const map = new Map();
      for (const s of data.snapshots) {
        if (typeof s.id !== 'number' || !s.state) return false;
        map.set(s.id, { id: s.id, parent: (s.parent ?? null), state: s.state });
      }
      if (!map.has(data.currentId)) return false;
      this.snapshots = map;
      this.currentId = data.currentId;
      this.nextId = (typeof data.nextId === 'number') ? data.nextId : (Math.max(...map.keys()) + 1);
      this.redoStack = Array.isArray(data.redoStack) ? data.redoStack.filter(id => map.has(id)) : [];
      return true;
    } catch (e) { return false; }
  }

  persist() {
    this.store.put('history', {
      snapshots: [...this.snapshots.values()],
      currentId: this.currentId,
      nextId: this.nextId,
      redoStack: this.redoStack
    });
  }

  applyCurrent() {
    const snap = this.snapshots.get(this.currentId);
    if (snap) this.stage.applyState(snap.state);
  }

  // Called by Stage after a user operation finished and changed the state.
  commitFromStage() {
    const state = this.stage.serializeState();
    const cur = this.snapshots.get(this.currentId);
    if (cur && JSON.stringify(cur.state) === JSON.stringify(state)) return;
    const id = this.nextId++;
    this.snapshots.set(id, { id, parent: this.currentId, state });
    this.currentId = id;
    this.redoStack = [];
    this.persist();
    this._emit();
  }

  canUndo() {
    const cur = this.snapshots.get(this.currentId);
    return !!cur && cur.parent !== null && this.snapshots.has(cur.parent);
  }

  canRedo() { return this.redoStack.length > 0; }

  undo() {
    if (!this.canUndo()) return;
    this.redoStack.push(this.currentId);
    this.currentId = this.snapshots.get(this.currentId).parent;
    this.applyCurrent();
    this.persist();
    this._emit();
  }

  redo() {
    if (!this.canRedo()) return;
    const next = this.redoStack.pop();
    this.currentId = next;
    this.applyCurrent();
    this.persist();
    this._emit();
  }

  jump(id) {
    if (!this.snapshots.has(id) || id === this.currentId) return;
    this.currentId = id;
    this.redoStack = [];
    this.applyCurrent();
    this.persist();
    this._emit();
  }

  // Human-readable summary of the difference between two states,
  // computed on display. Nothing extra is recorded.
  static diffBetween(a, b) {
    const parts = [];
    const aBlocks = {}; for (const e of a.blocks || []) aBlocks[e.id] = e;
    let moved = 0;
    for (const e of b.blocks || []) {
      const p = aBlocks[e.id];
      if (p && (p.x !== e.x || p.y !== e.y)) moved++;
    }
    if (moved) parts.push(`ブロック${moved}件移動`);
    let wires = 0;
    for (const [wid, idx] of Object.entries(b.wires || {})) {
      if ((a.wires || {})[wid] !== idx) wires++;
    }
    if (wires) parts.push(`ワイヤ${wires}件切替`);
    const aGates = {}; for (const e of a.gates || []) aGates[e.id] = e.up;
    let gates = 0;
    for (const e of b.gates || []) if (aGates[e.id] !== e.up) gates++;
    if (gates) parts.push(`ゲート${gates}件切替`);
    if (JSON.stringify((a.groups || {}).groupToBlocks) !== JSON.stringify((b.groups || {}).groupToBlocks)) {
      parts.push('グループ変更');
    }
    return parts.length ? parts.join('・') : '変更なし';
  }

  // Summary of what changed vs the parent snapshot.
  diffSummary(id) {
    const snap = this.snapshots.get(id);
    if (!snap) return '';
    if (snap.parent === null) return '初期状態';
    const parent = this.snapshots.get(snap.parent);
    if (!parent) return '';
    let label = History.diffBetween(parent.state, snap.state);
    if (snap.parent !== snap.id - 1) label += '・分岐';
    return label;
  }

  // Summary of the difference between two arbitrary snapshots.
  diffBetweenIds(fromId, toId) {
    const a = this.snapshots.get(fromId), b = this.snapshots.get(toId);
    if (!a || !b) return '';
    return History.diffBetween(a.state, b.state);
  }

  // Ordered list of ancestor ids of `id`, from the root down to `id` itself.
  ancestorChain(id) {
    const chain = [];
    const seen = new Set();
    let cur = id;
    while (cur !== null && cur !== undefined && this.snapshots.has(cur) && !seen.has(cur)) {
      chain.unshift(cur);
      seen.add(cur);
      cur = this.snapshots.get(cur).parent;
    }
    return chain;
  }

  isAncestor(a, b) {
    if (a === b) return false;
    return this.ancestorChain(b).includes(a);
  }

  // Ids on the path from `fromId` (exclusive) down to `toId` (inclusive),
  // in order, when `toId` descends from `fromId`; otherwise null.
  pathFromTo(fromId, toId) {
    if (fromId === toId) return [];
    const chain = this.ancestorChain(toId);
    const idx = chain.indexOf(fromId);
    if (idx === -1) return null;
    return chain.slice(idx + 1);
  }

  // The operations between two snapshots, as [{id, summary}], in order.
  stepsBetween(fromId, toId) {
    const path = this.pathFromTo(fromId, toId);
    if (!path) return null;
    return path.map(id => ({ id, summary: this.diffSummary(id) }));
  }

  // Branch relation of a snapshot to the current one, for display.
  relationToCurrent(id) {
    if (id === this.currentId) return '現在';
    const ancestorsOf = (start) => {
      const set = new Set();
      let cur = start;
      while (cur !== null && cur !== undefined && this.snapshots.has(cur) && !set.has(cur)) {
        set.add(cur);
        cur = this.snapshots.get(cur).parent;
      }
      return set;
    };
    const mine = ancestorsOf(id);
    if (mine.has(this.currentId)) return '現在の子孫';
    const currentAncestors = ancestorsOf(this.currentId);
    if (currentAncestors.has(id)) return '現在の祖先';
    // find common ancestor
    let cur = id;
    const seen = new Set();
    while (cur !== null && cur !== undefined && this.snapshots.has(cur) && !seen.has(cur)) {
      if (currentAncestors.has(cur)) return '別の系統で分岐';
      seen.add(cur);
      cur = this.snapshots.get(cur).parent;
    }
    return '';
  }

  referencedIds(memoItems) {
    const set = new Set();
    for (const item of memoItems || []) {
      if (item && typeof item.boardId === 'number') set.add(item.boardId);
    }
    return set;
  }

  exportData() {
    return {
      snapshots: [...this.snapshots.values()],
      currentId: this.currentId,
      nextId: this.nextId,
      redoStack: this.redoStack
    };
  }

  importData(data) {
    if (!data || !Array.isArray(data.snapshots) || data.snapshots.length === 0) return false;
    const saved = this.exportData();
    if (!this._restore(data)) { this._restore(saved); return false; }
    this.applyCurrent();
    this.persist();
    this._emit();
    return true;
  }
}

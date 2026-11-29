// Main JavaScript file for the 0player game
// This manages events and the cameraX, cameraY and zoomLevel of the stage

const canvas = document.getElementById('game-canvas');
const ctx = canvas.getContext('2d');

// Set canvas size (to the game container, which shrinks when the sidebar opens)
function resizeCanvas() {
  const container = document.getElementById('game-container');
  canvas.width = container.clientWidth;
  canvas.height = container.clientHeight;
  canvas.style.background = "black";
}
resizeCanvas();
window.addEventListener('resize', resizeCanvas);

// Camera position
let cameraX = 0;
let cameraY = 0;
let zoomLevel = .8; // 1 = 100%, 2 = 200%, etc.
const minZoom = 0.5;
const maxZoom = 1;
const zoomSpeed = 0.1;

// Movement settings
const moveSpeed = 600; // pixels per second
const zoomSpeedPerSec = 1.0; // zoom units per second when holding Q/E

// Mouse tracking for panning
let isMouseDown = false;
let lastMouseX = 0;
let lastMouseY = 0;
let hasMousePos = false;
let mouseButton = null; // Track which button is pressed

// Stage instance (contains background and wires)
let stage = null;

// Persistence (System 1/2)
let saveStore = null;
let history = null;
let sidebar = null;
let lastViewCheck = 0;
let lastViewJson = '';

function currentView() {
  return { cameraX, cameraY, zoomLevel, snapToGrid: stage ? !!stage.snapToGrid : true };
}
function applyView(v) {
  if (!v) return;
  if (typeof v.cameraX === 'number') cameraX = v.cameraX;
  if (typeof v.cameraY === 'number') cameraY = v.cameraY;
  if (typeof v.zoomLevel === 'number') zoomLevel = Math.max(minZoom, Math.min(maxZoom, v.zoomLevel));
  if (typeof v.snapToGrid === 'boolean' && stage) {
    stage.snapToGrid = v.snapToGrid;
    const cb = document.getElementById('snap-checkbox');
    if (cb) cb.checked = v.snapToGrid;
  }
  clampCamera();
}

// background cache needs to be rerendered (if switching back from other tab)
let cacheIsDirty = false;

// Track keyboard state
const keys = {
  w: false,
  a: false,
  s: false,
  d: false,
  q: false,
  e: false,
  g: false
};

// Helper: convert mouse event to map coordinates (handles canvas position/scale and zoom)
function getMapCoordsFromEvent(e) {
  const rect = canvas.getBoundingClientRect();
  const canvasX = e.clientX - rect.left;
  const canvasY = e.clientY - rect.top;
  
  // Account for zoom level
  const mapX = cameraX + canvasX / zoomLevel;
  const mapY = cameraY + canvasY / zoomLevel;
  
  return {
    x: mapX,
    y: mapY
  };
}

// Helper: convert clientX/clientY to map coords (used when updating drag while keyboard moves camera)
function getMapCoordsFromClient(clientX, clientY) {
  const rect = canvas.getBoundingClientRect();
  const canvasX = clientX - rect.left;
  const canvasY = clientY - rect.top;
  return {
    x: cameraX + canvasX / zoomLevel,
    y: cameraY + canvasY / zoomLevel
  };
}

// Prevent default context menu so right-click can be used
canvas.addEventListener('contextmenu', (e) => e.preventDefault());

// wheel → zoom
canvas.addEventListener('wheel', (e) => {
  e.preventDefault();
  const oldZoom = zoomLevel;
  // scroll up = negative deltaY → zoom in
  if (e.deltaY < 0) {
    zoomLevel = Math.min(maxZoom, zoomLevel + zoomSpeed);
  } else {
    zoomLevel = Math.max(minZoom, zoomLevel - zoomSpeed);
  }

  if (oldZoom !== zoomLevel) {
    // keep the map point under the cursor fixed
    const rect = canvas.getBoundingClientRect();
    const canvasX = e.clientX - rect.left;
    const canvasY = e.clientY - rect.top;
    const mapX = cameraX + canvasX / oldZoom;
    const mapY = cameraY + canvasY / oldZoom;
    cameraX = mapX - canvasX / zoomLevel;
    cameraY = mapY - canvasY / zoomLevel;
    clampCamera();
  }
});

// Hook checkbox to update snapToGrid
document.addEventListener('DOMContentLoaded', () => {
  const snapCheckbox = document.getElementById('snap-checkbox');
  if (snapCheckbox) {
    snapToGrid = !!snapCheckbox.checked;
    snapCheckbox.addEventListener('change', (e) => {
      if(stage) {
        stage.snapToGrid = !!e.target.checked;
      }
    });
  }
});

// Mouse events for interactions
canvas.addEventListener('mousedown', (e) => {
  isMouseDown = true;
  lastMouseX = e.clientX;
  lastMouseY = e.clientY;
  hasMousePos = true;
  mouseButton = e.button; // 0 = left, 1 = middle, 2 = right

  const pos = getMapCoordsFromEvent(e);
  if (mouseButton === 0) {
    // Left click – either add to the temporary group (if G is held) or start a drag.
    if (keys.g) {
      if (stage) {
        stage.addBlockToTempAt(pos.x, pos.y);
      }
      return;
    }

    // normal left‑click behaviour: try to begin dragging a block
    if (stage) {
      const started = stage.startBlockDrag(pos.x, pos.y);
      if (started) return;
    }
    return;
  }

  // Middle button
  if( mouseButton === 1) {
    // Stop any block dragging
    stage.endBlockDrag();
  }

  if (mouseButton === 2) {
    // If G held, remove groups
    if (keys.g) {
      if (stage) {
        stage.removeBlockFromGroup(pos.x, pos.y);
      }
      return;
    }

    // Right click – toggle wire only
    if (stage) {
      stage.startRightDrag();
      const toggled = stage.handleRightDragAt(pos.x, pos.y);
      if (toggled) {
        return;
      }
    }
    return;
  }
});

canvas.addEventListener('mousemove', (e) => {
  // compute delta before updating last positions
  const dx = e.clientX - lastMouseX;
  const dy = e.clientY - lastMouseY;
  lastMouseX = e.clientX;
  lastMouseY = e.clientY;
  hasMousePos = true;

  const pos = getMapCoordsFromEvent(e);

  // Hover highlighting (always)
  if (stage) stage.hoverAt(pos.x, pos.y);

  if (isMouseDown) {
    if (mouseButton === 0 && stage && stage.draggingBlock) {
      // normal block drag
      stage.updateBlockDrag(pos.x, pos.y);
    } else if (mouseButton === 0 && keys.g && stage) {
      stage.addBlockToTempAt(pos.x, pos.y);
    }
    else if (mouseButton === 1) {
      // middle‑button pan: move camera opposite to mouse movement,
      // taking zoom level into account
      cameraX -= dx / zoomLevel;
      cameraY -= dy / zoomLevel;
      clampCamera();
    } else if (mouseButton === 2 && !keys.g && stage) {
      // right‑button drag – toggle wires exactly once per object
      const toggled = stage.handleRightDragAt(pos.x, pos.y);
    }
  }
});

canvas.addEventListener('mouseup', (e) => {
  // End drag on left mouse up
  if (stage && stage.draggingBlock && e.button === 0) {
    stage.endBlockDrag();
  }
  if (e.button === 2 && stage) {
    stage.endRightDrag();
  }
  isMouseDown = false;
  mouseButton = null;
});

canvas.addEventListener('mouseleave', () => {
  if (stage) stage.endBlockDrag();
  if (stage) stage.endRightDrag();
  isMouseDown = false;
  mouseButton = null;
  hasMousePos = false;
});

// Keyboard handlers for WASD + Q/E + G
window.addEventListener('keydown', (e) => {
  const k = e.key.toLowerCase();
  if (k in keys) {
    const was = keys[k];
    keys[k] = true;
    e.preventDefault();
    // start grouping mode when g is pressed
    if (k === 'g' && !was && stage) {
      stage.startGroupingMode();
    }
  }
});

window.addEventListener('keyup', (e) => {
  const k = e.key.toLowerCase();
  if (k in keys) {
    const was = keys[k];
    keys[k] = false;
    e.preventDefault();
    // finalize grouping when g released only if it was pressed
    if (k === 'g' && was && stage) {
      stage.finalizeGrouping();
    }
  }
});

// Undo/Redo shortcuts (not while typing in memo/inputs)
window.addEventListener('keydown', (e) => {
  if (!(e.ctrlKey || e.metaKey) || !history) return;
  const a = document.activeElement;
  if (a && (a.tagName === 'TEXTAREA' || a.tagName === 'INPUT' || a.isContentEditable)) return;
  const k = e.key.toLowerCase();
  if (k === 'z' && !e.shiftKey) { e.preventDefault(); history.undo(); }
  else if ((k === 'z' && e.shiftKey) || k === 'y') { e.preventDefault(); history.redo(); }
});

window.addEventListener('blur', () => {
  // Reset all keys to false so the camera doesn't drift
  for (let key in keys) {
    keys[key] = false;
  }
  isMouseDown = false;
  if (stage) {
    stage.endBlockDrag();
    stage.endRightDrag();
  }
});

// When switching back to tab, mark cache as dirty (otherwise cause lots of lag)
document.addEventListener("visibilitychange", () => {
  if (!document.hidden) {
    cacheIsDirty = true;
    lastTime = performance.now();
  }
});

// Function to render the game
function render() {
  // Clear canvas
  ctx.fillStyle = '#F0F0F0';
  ctx.fillRect(0, 0, canvas.width, canvas.height);

  // Draw stage (background + wires)
  if (stage) {
    stage.draw(ctx, cameraX, cameraY, canvas.width, canvas.height, zoomLevel);
  }
}

// Game loop (uses delta time for smooth keyboard movement)
let lastTime = performance.now();
function gameLoop(timestamp = performance.now()) {
  const now = timestamp;
  const dt = Math.min(0.033, (now - lastTime) / 1000); // clamp dt to avoid huge jumps
  lastTime = now;

  // Camera movement (WASD)
  let movedX = 0;
  let movedY = 0;
  if (keys.w) { movedY -= moveSpeed * (1/zoomLevel) * dt; }
  if (keys.s) { movedY += moveSpeed * (1/zoomLevel) * dt; }
  if (keys.a) { movedX -= moveSpeed * (1/zoomLevel) * dt; }
  if (keys.d) { movedX += moveSpeed * (1/zoomLevel) * dt; }
  if (movedX !== 0 || movedY !== 0) {
    cameraX += movedX;
    cameraY += movedY;
  }

  // Zoom via Q (out) / E (in)
  if (keys.q || keys.e) {
    const oldZoom = zoomLevel;
    const dir = keys.e ? -1 : (keys.q ? 1 : 0); // e = zoom in (decrease negative), q = zoom out
    zoomLevel -= dir * zoomSpeedPerSec * dt;
    zoomLevel = Math.max(minZoom, Math.min(zoomLevel, maxZoom));

    // Keep view centered on same point when zoom changes (use screen center)
    if (oldZoom !== zoomLevel) {
      const centerCanvasX = canvas.width / 2;
      const centerCanvasY = canvas.height / 2;
      const centerMapX = cameraX + centerCanvasX / oldZoom;
      const centerMapY = cameraY + centerCanvasY / oldZoom;
      cameraX = centerMapX - (centerCanvasX / zoomLevel);
      cameraY = centerMapY - (centerCanvasY / zoomLevel);
    }
  }

  clampCamera();

  // Persist camera/zoom/snap (throttled, only when changed)
  if (saveStore && now - lastViewCheck > 1000) {
    lastViewCheck = now;
    const v = JSON.stringify(currentView());
    if (v !== lastViewJson) { lastViewJson = v; saveStore.put('view', currentView()); }
  }

  // If user is dragging a block and holding WASD (camera moved), keep the dragged block under the cursor
  if (stage && stage.draggingBlock && hasMousePos) {
    const pos = getMapCoordsFromClient(lastMouseX, lastMouseY);
    stage.updateBlockDrag(pos.x, pos.y);
  }
  
  const startRender = performance.now();
  if (cacheIsDirty && stage && stage.background) {
    stage.background.renderCache();
    cacheIsDirty = false;
  }
  render();
  const endRender = performance.now();
  
  requestAnimationFrame(gameLoop);

  const done = performance.now();
  const frameTime = (done - now);
  // console.log("Total time: ", frameTime, "Render time: ", endRender - startRender);
}

// Clamp camera into stage bounds
function clampCamera() {
  if (!stage || !stage.background) return;
  const mapWidth = stage.background.width * stage.background.tileSize - 16;
  const mapHeight = stage.background.height * stage.background.tileSize - 16;
  const viewWidth = canvas.width / zoomLevel;
  const viewHeight = canvas.height / zoomLevel;
  // If map is wider than view, clamp. Otherwise, center it.
  if (mapWidth > viewWidth) {
    cameraX = Math.max(0, Math.min(cameraX, mapWidth - viewWidth));
  } else {
    cameraX = (mapWidth - viewWidth) / 2; 
  }
  if (mapHeight > viewHeight) {
    cameraY = Math.max(0, Math.min(cameraY, mapHeight - viewHeight));
  } else {
    cameraY = (mapHeight - viewHeight) / 2;
  }
}


// Load data and initialize stage

function exportSave() {
  const data = {
    format: '0player-save',
    version: 2,
    history: history.exportData(),
    memo: sidebar ? sidebar.exportMemo() : { items: [], nextId: 1 },
    view: currentView(),
    ui: sidebar ? sidebar.ui : undefined
  };
  const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = '0player-save.json';
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}

async function importSaveFile(file) {
  try {
    const data = JSON.parse(await file.text());
    if (!data || data.format !== '0player-save') throw new Error('format');
    // Migration call site 2 of 2 (imported save file). See migration.js.
    data = Migration.migrateSaveData(data);
    if (!data.history || !Array.isArray(data.history.snapshots) || data.history.snapshots.length === 0) throw new Error('history');
    for (const snap of data.history.snapshots) {
      if (typeof snap.id !== 'number' || !snap.state) throw new Error('snapshot');
    }
    if (data.memo && !Array.isArray(data.memo.items)) throw new Error('memo');
    // All validation passed before anything is mutated.
    if (!history.importData(data.history)) throw new Error('history-restore');
    if (data.memo && sidebar) sidebar.importMemo(data.memo);
    if (data.view) { applyView(data.view); lastViewJson = JSON.stringify(currentView()); saveStore.put('view', currentView()); }
    if (data.ui && sidebar) { sidebar.ui = { ...sidebar.ui, ...data.ui }; sidebar._saveUi(); sidebar._applyUi(); }
    if (sidebar) sidebar.renderAll();
    alert('Importしました');
  } catch (err) {
    alert('Importに失敗しました。ファイルが不正なため、現在の状態は変更していません。');
  }
}

async function initializeGame() {
  try {
    stage = new Stage(64);
    await stage.load('data/data.json');

    // --- Persistence setup ---
    saveStore = new SaveStore();
    history = new History(stage, saveStore);
    stage.onStateCommitted = () => history.commitFromStage();
    const loadedHistory = await history.load();
    if (!loadedHistory) history.initNew();

    const savedView = await saveStore.get('view');
    if (savedView) {
      applyView(savedView);
    } else {
      // start the view in the lower-left corner of the map
      cameraX = 0;
      if (stage && stage.background) {
        const mapPxH = stage.background.height * stage.background.tileSize;
        cameraY = mapPxH - (canvas.height / zoomLevel);
        clampCamera();
      }
    }
    lastViewJson = JSON.stringify(currentView());

    sidebar = new SidebarUI({
      history,
      store: saveStore,
      onLayoutChange: () => { resizeCanvas(); clampCamera(); },
      onExport: exportSave,
      onImportFile: importSaveFile,
      onReset: async () => {
        if (confirm('保存された状態・履歴・メモをすべて消して、初期状態に戻しますか？')) {
          await saveStore.clearAll();
          location.reload();
        }
      }
    });
    await sidebar.init();
    resizeCanvas();
    clampCamera();

    lastTime = performance.now();
    gameLoop();
  } catch (error) {
    console.log(error)
    console.error('Failed to initialize game:', error);
  }
}

// Initial render
initializeGame();

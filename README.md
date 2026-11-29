# 0Player Game

This is a semi-interactive recreation of the static image [0PLAYER](https://plus.cerisetalis.com/0PLAYER/) game. I would highly recommend checking it out!

[Click Here](https://raymondliu777.github.io/0Player/) for my recreation.

## What does semi-interactive mean?
The original game was just a static image and meant to be played in a image editor. This is just a browser based recreation that minics many of the features you'd want in a image editor.

This recreation of the game has:
- Draggable tiles
- Toggleable wires
- Snap to Grid (can be disabled)
- Tile grouping

This recreation of the does NOT have:
- Any implementation of game mechanics
- Some late game discoveries that would be too easy to stumble across if implemented
- The original art* (some details my be missing)

*With an exception of the instructions panel at the bottom left

## Controls for the image editor (not for the game)
- WASD/Drag Scroll Wheel: Move camera
- QE/Scroll Wheel: Zoom in and zoom out
- Left Click + Drag: Move blocks
- Right Click/Hold: Toggle sprite
- Hold G + Left Click: Group blocks
- Hold G + Right Click: Ungroup blocks

## Added in this fork

- **Persistence**: the board state is saved automatically (IndexedDB) and restored on reload.
- **Snapshot history / operation log**: every operation (block move, wire toggle, gate toggle, grouping) records one snapshot internally. History is never deleted automatically. Undo (`Ctrl+Z`) / Redo (`Ctrl+Shift+Z` / `Ctrl+Y`) move between states; undoing never erases the log, and a new operation after undoing branches from that point. Operation ids are internal and are not shown in the UI.
- **Export / Import**: the sidebar can export and import the full state + history + memos as one JSON file, and reset to the initial state.
- **Memo sidebar**: a resizable (drag the border) and collapsible sidebar on the right. Memos are item-based: one inferred rule per item, written as free-form multi-line text, with their own memo ids (independent of operation ids). Adding an item attaches the current board; board-attached memos form a **memo tree** structured by how their boards derive from each other, and the operations between a parent memo's board and a child memo's board can be stepped through ("process"). Memos without a board are kept in a separate plain list outside the tree.

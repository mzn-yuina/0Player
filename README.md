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
- **Snapshot history / operation log**: every operation (block move, wire toggle, gate toggle, grouping) records one snapshot with a permanent number (`#0`, `#1`, ...). History is never deleted automatically. Undo (`Ctrl+Z`) / Redo (`Ctrl+Shift+Z` / `Ctrl+Y`) and clicking a snapshot in the sidebar history tree jump between states; jumping or undoing never erases the log, and a new operation after undoing branches from that point.
- **Export / Import**: the sidebar can export and import the full state + history + memos as one JSON file, and reset to the initial state.
- **Memo sidebar**: a resizable (drag the border) and collapsible sidebar on the right. Memos are item-based: one inferred rule per item, written as free-form multi-line text. Adding an item automatically attaches the current snapshot as a reference chip; chips are clickable to jump to that board state, and more references can be added or removed per item.

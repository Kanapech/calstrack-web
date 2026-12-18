import { Modal } from './ui';

/** The shortcut groups the help overlay lists — one row per key. The diary's
 * page shortcuts, the picker's search walk and the editors' Enter/Esc all
 * live here; the command palette carries its own foot hints. */
const GROUPS: { title: string; rows: [string, string][] }[] = [
  {
    title: 'Anywhere',
    rows: [
      ['Ctrl/⌘ K', 'Open the command palette'],
      ['?', 'Show this help'],
    ],
  },
  {
    title: 'Diary',
    rows: [
      ['← →', 'Previous / next day'],
      ['T', 'Jump to today'],
      ['N', 'Log a new intake'],
    ],
  },
  {
    title: 'Food search',
    rows: [
      ['/', 'Focus the search box'],
      ['↑ ↓', 'Walk the results'],
      ['↵', 'Pick the highlighted food — or save when it is already picked'],
    ],
  },
  {
    title: 'Editors',
    rows: [
      ['← →', 'Switch between the search and picked foods panes'],
      ['↑ ↓', 'Walk the picked foods (amounts)'],
      ['↵', 'Save / validate'],
      ['Ctrl/⌘ ↵', 'Save from anywhere in the dialog'],
      ['Esc', 'Close the topmost dialog'],
    ],
  },
];

/** The keyboard-shortcuts help overlay, opened with `?` from anywhere. */
export function ShortcutsDialog({ onClose }: { onClose: () => void }) {
  return (
    <Modal title="Keyboard shortcuts" onClose={onClose}>
      {GROUPS.map((g) => (
        <div className="shortcuts-group" key={g.title}>
          <div className="shortcuts-group-title">{g.title}</div>
          {g.rows.map(([keys, what]) => (
            <div className="shortcuts-row" key={keys}>
              <kbd className="shortcuts-keys">{keys}</kbd>
              <span className="shortcuts-what">{what}</span>
            </div>
          ))}
        </div>
      ))}
    </Modal>
  );
}

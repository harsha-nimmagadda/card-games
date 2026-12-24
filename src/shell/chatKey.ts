/** The parts of a key press that decide whether it opens the chat. */
export interface KeyPress {
  key: string;
  defaultPrevented: boolean;
  repeat: boolean;
  ctrlKey: boolean;
  metaKey: boolean;
  altKey: boolean;
}

/** Things that use Enter themselves when they have the focus. */
const USES_ENTER = ['INPUT', 'TEXTAREA', 'SELECT', 'BUTTON', 'A', 'SUMMARY'];

/**
 * Enter opens the chat only when nothing else wants it: not a game that has just played a card with it (games call
 * `preventDefault` on keys they use), not a focused button or field, not an open dialog, not a key held down.
 */
export function opensChat(e: KeyPress, focusedTag: string | undefined, dialogOpen: boolean): boolean {
  if (e.key !== 'Enter' || e.defaultPrevented || e.repeat || e.ctrlKey || e.metaKey || e.altKey) return false;
  return !dialogOpen && !USES_ENTER.includes(focusedTag ?? '');
}

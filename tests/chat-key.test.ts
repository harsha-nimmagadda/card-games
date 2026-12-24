import { describe, expect, it } from 'vitest';
import { opensChat, type KeyPress } from '../src/shell/chatKey';

const press = (p: Partial<KeyPress> = {}): KeyPress => ({ key: 'Enter', defaultPrevented: false, repeat: false, ctrlKey: false, metaKey: false, altKey: false, ...p });

describe('Enter and the chat', () => {
  it('opens the chat when nothing else uses the key', () => {
    expect(opensChat(press(), 'BODY', false)).toBe(true);
    expect(opensChat(press(), undefined, false)).toBe(true);
  });
  it('stays closed when the game has used the key', () => {
    expect(opensChat(press({ defaultPrevented: true }), 'BODY', false)).toBe(false);
  });
  it('leaves Enter to focused buttons and fields, and to dialogs', () => {
    for (const tag of ['BUTTON', 'INPUT', 'TEXTAREA', 'SELECT', 'A']) expect(opensChat(press(), tag, false)).toBe(false);
    expect(opensChat(press(), 'BODY', true)).toBe(false);
  });
  it('ignores other keys, held keys and shortcuts', () => {
    expect(opensChat(press({ key: ' ' }), 'BODY', false)).toBe(false);
    expect(opensChat(press({ repeat: true }), 'BODY', false)).toBe(false);
    expect(opensChat(press({ ctrlKey: true }), 'BODY', false)).toBe(false);
  });
});

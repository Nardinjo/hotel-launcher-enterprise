import { describe, expect, it } from 'vitest';
import { ASSIST_KEYS } from '@hle/shared';
import { KEYBOARD_KEYS, formatBytes, keyFromKeyboard, reachNotes, sessionDuration, sessionStatusLabel } from '../src/utils/assist';

const key = (k: string, mods: Partial<{ ctrlKey: boolean; metaKey: boolean; altKey: boolean }> = {}) =>
  keyFromKeyboard({ key: k, ctrlKey: false, metaKey: false, altKey: false, ...mods });

describe('remote assistance', () => {
  it('maps the keyboard to remote keys', () => {
    expect(key('ArrowUp')).toBe('up');
    expect(key('Enter')).toBe('ok');
    expect(key('Escape')).toBe('back');
    expect(key('H')).toBe('home');
    expect(key('7')).toBe('7');
    expect(key(' ')).toBe('play_pause');
    expect(key('r', { ctrlKey: true })).toBeNull();
    expect(key('q')).toBeNull();
    // Every shortcut is a key the TV understands.
    for (const k of Object.values(KEYBOARD_KEYS)) expect(ASSIST_KEYS).toContain(k);
  });

  it('describes sessions', () => {
    expect(sessionStatusLabel({ status: 'waiting_consent', endReason: null })).toBe('Waiting for the guest');
    expect(sessionStatusLabel({ status: 'active', endReason: null })).toBe('Live');
    expect(sessionStatusLabel({ status: 'ended', endReason: 'declined' })).toBe('The guest declined');
    const startedAt = '2026-11-28T10:00:00.000Z';
    expect(sessionDuration({ startedAt, endedAt: '2026-11-28T10:03:07.000Z' })).toBe('3:07');
    expect(sessionDuration({ startedAt, endedAt: null }, Date.parse('2026-11-28T11:00:05.000Z'))).toBe('1:00:05');
    expect(formatBytes(900)).toBe('900 B');
    expect(formatBytes(20_480)).toBe('20 KB');
    expect(formatBytes(3 * 1024 * 1024)).toBe('3.0 MB');
  });

  it('explains what a TV without the assistance service can share', () => {
    expect(reachNotes(null)).toEqual([]);
    expect(reachNotes({ screen: 'full', keys: 'full', foregroundApp: 'com.example' })).toEqual([]);
    const notes = reachNotes({ screen: 'launcher', keys: 'full', foregroundApp: null });
    expect(notes).toHaveLength(2);
    expect(notes[0]).toMatch(/hotel's own screens only/);
    expect(notes[1]).toMatch(/assistance service/);
  });
});

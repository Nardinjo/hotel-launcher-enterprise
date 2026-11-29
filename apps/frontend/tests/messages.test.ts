import { describe, expect, it } from 'vitest';
import { z } from 'zod';
import { contentFields, toContent, toContentValues } from '../src/pages/messages/messageForm';
import { deliveryText, fromLocalInput, toLocalInput } from '../src/utils/messages';

const counts = (tvs: number, delivered: number, read: number) => ({ tvs, delivered, read, roomsWithoutTv: 0 });

describe('guest messages', () => {
  it('summarises delivery', () => {
    expect(deliveryText('scheduled', counts(0, 0, 0))).toBe('Not sent yet');
    expect(deliveryText('sent', counts(0, 0, 0))).toBe('No TVs');
    expect(deliveryText('sent', counts(3, 1, 0))).toBe('Delivered to 1 of 3 TVs');
    expect(deliveryText('expired', counts(3, 3, 2))).toBe('Read on 2 of 3 TVs');
    expect(deliveryText('sent', counts(1, 1, 1))).toBe('Read on 1 of 1 TV');
  });

  it('converts schedule times from the browser clock', () => {
    const d = new Date(2026, 10, 29, 21, 5);
    expect(toLocalInput(d)).toBe('2026-11-29T21:05');
    expect(fromLocalInput('2026-11-29T21:05')).toBe(d.toISOString());
    expect(fromLocalInput('')).toBeNull();
    expect(fromLocalInput('tomorrow')).toBeNull();
  });

  it('turns form values into message content and back', () => {
    const content = { kind: 'message' as const, title: 'Late checkout', body: 'Until 14:00, {guest}.', translations: { it: { title: 'Partenza', body: 'Fino alle 14:00.' } } };
    const values = toContentValues(content);
    expect(values.translations).toEqual([{ language: 'it', title: 'Partenza', body: 'Fino alle 14:00.' }]);
    expect(toContent({ ...values, title: '  Late checkout ' })).toEqual(content);
    expect(toContentValues(null, 'emergency')).toEqual({ kind: 'emergency', title: '', body: '', translations: [] });
  });

  it('checks the text and its translations', () => {
    const schema = z.object(contentFields);
    const ok = { kind: 'message', title: 'Hi', body: 'Text', translations: [{ language: 'it', title: 'Ciao', body: 'Testo' }] };
    expect(schema.safeParse(ok).success).toBe(true);
    expect(schema.safeParse({ ...ok, title: ' ' }).success).toBe(false);
    expect(schema.safeParse({ ...ok, body: 'x'.repeat(1001) }).success).toBe(false);
    expect(schema.safeParse({ ...ok, translations: [...ok.translations, ...ok.translations] }).success).toBe(false);
    expect(schema.safeParse({ ...ok, translations: [{ language: 'Italian', title: 'a', body: 'b' }] }).success).toBe(false);
  });
});

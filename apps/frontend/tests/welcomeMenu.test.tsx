import { fireEvent, render, screen } from '@testing-library/react';
import { useState } from 'react';
import { describe, expect, it } from 'vitest';
import { DEFAULT_WELCOME_SETTINGS, type StreamingSettings } from '@hle/shared';
import { StreamingEditor } from '../src/pages/hotels/welcome/StreamingEditor';
import { alarmDay } from '../src/pages/hotels/welcome/WakeUpAlarmsCard';

let latest: StreamingSettings | null = null;
function Harness({ initial }: { initial: StreamingSettings }) {
  const [value, setValue] = useState(initial);
  latest = value;
  return <StreamingEditor value={value} disabled={false} onChange={setValue} />;
}

describe('StreamingEditor', () => {
  it('adds popular and custom apps, orders them and hides others', () => {
    render(<Harness initial={{ ...DEFAULT_WELCOME_SETTINGS.streaming, apps: [] }} />);
    fireEvent.click(screen.getByRole('button', { name: 'Netflix' }));
    fireEvent.click(screen.getByRole('button', { name: 'Klani Im' }));
    fireEvent.change(screen.getByLabelText('Other app (package name)'), { target: { value: 'com.iptv.player' } });
    fireEvent.click(screen.getByRole('button', { name: 'Add' }));
    expect(latest!.apps.map((a) => a.packageName)).toEqual(['com.netflix.ninja', 'antik.sk.tvklan', 'com.iptv.player']);

    fireEvent.click(screen.getByRole('button', { name: 'Move Klani Im up' }));
    expect(latest!.apps[0]!.label).toBe('Klani Im');

    fireEvent.change(screen.getByLabelText('Other app (package name)'), { target: { value: 'not a package' } });
    expect(screen.getByText('Looks like com.company.app')).toBeTruthy();

    fireEvent.change(screen.getByLabelText('Package name to hide'), { target: { value: 'com.vendor.service' } });
    fireEvent.click(screen.getByRole('button', { name: 'Hide' }));
    expect(latest!.hiddenPackages).toEqual(['com.vendor.service']);
  });
});

describe('alarmDay', () => {
  it('says today, tomorrow, every day or the date', () => {
    expect(alarmDay({ date: '2026-11-29', repeatDaily: false }, '2026-11-29')).toBe('Today');
    expect(alarmDay({ date: '2026-11-30', repeatDaily: false }, '2026-11-29')).toBe('Tomorrow');
    expect(alarmDay({ date: '2026-12-01', repeatDaily: true }, '2026-11-29')).toBe('Every day');
    expect(alarmDay({ date: '2026-12-02', repeatDaily: false }, '2026-11-29')).toBe('2026-12-02');
  });
});

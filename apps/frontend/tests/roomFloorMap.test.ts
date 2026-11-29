import { describe, expect, it } from 'vitest';
import type { Room } from '@hle/shared';
import { groupByFloor } from '../src/pages/hotels/RoomFloorMap';

const room = (number: string, floor: string): Room => ({
  id: `${floor}-${number}`,
  hotelId: 'h',
  number,
  floor,
  roomType: '',
  status: 'available',
  occupied: false,
  notes: '',
  deviceCount: 0,
  onlineDeviceCount: 0,
  currentStay: null,
  createdAt: '',
  updatedAt: '',
});

describe('groupByFloor', () => {
  it('orders floors and rooms naturally and puts rooms without a floor last', () => {
    const groups = groupByFloor([room('1002', '10'), room('L1', ''), room('210', '2'), room('29', '2'), room('1001', '10'), room('G1', 'G')]);
    expect(groups.map((g) => g.floor)).toEqual(['2', '10', 'G', '']);
    expect(groups[0]!.rooms.map((r) => r.number)).toEqual(['29', '210']);
    expect(groups[1]!.rooms.map((r) => r.number)).toEqual(['1001', '1002']);
  });
});

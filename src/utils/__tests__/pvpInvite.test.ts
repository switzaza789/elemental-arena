import { describe, expect, it } from 'vitest';
import {
  buildInviteUrl,
  formatPvpErrorThai,
  parseRoomCodeInput,
  readRoomCodeFromSearch,
} from '../pvpInvite';

describe('pvpInvite helpers', () => {
  it('normalizes spaces and lowercase room codes', () => {
    expect(parseRoomCodeInput('  ab12  ')).toBe('AB12');
    expect(parseRoomCodeInput(' 4829 ')).toBe('4829');
  });

  it('extracts room code when pasting a full invite URL', () => {
    expect(parseRoomCodeInput('https://elemental-arena-psi.vercel.app/?room=7391')).toBe('7391');
    expect(parseRoomCodeInput('http://localhost:5173/?foo=1&room=xy99#top')).toBe('XY99');
  });

  it('reads valid room code from window search string', () => {
    expect(readRoomCodeFromSearch('?room= 5021 ')).toBe('5021');
    expect(readRoomCodeFromSearch('?room=ab')).toBeNull();
    expect(readRoomCodeFromSearch('')).toBeNull();
  });

  it('builds clean origin/?room=CODE invite URL', () => {
    expect(buildInviteUrl('https://elemental-arena-psi.vercel.app/', '4829')).toBe(
      'https://elemental-arena-psi.vercel.app/?room=4829'
    );
  });

  it('formats common PvP errors into clear Thai messages', () => {
    expect(formatPvpErrorThai('ห้อง 1234 เต็มแล้ว')).toContain('เต็มแล้ว');
    expect(formatPvpErrorThai('ห้องหมดอายุแล้ว')).toContain('หมดอายุ');
    expect(formatPvpErrorThai('attempt_timeout')).toContain('เชื่อมต่อเซิร์ฟเวอร์');
  });
});

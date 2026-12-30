/**
 * Extracts and normalizes a PvP room code from either raw user input
 * or a pasted full invite URL (e.g. `https://.../ ?room=1234`).
 */
export function parseRoomCodeInput(raw: string): string {
  const trimmed = raw.trim();
  if (!trimmed) return '';

  let candidate = trimmed;
  const match = /[?&]room=([^&#\s]+)/i.exec(trimmed);
  if (match && match[1]) {
    try {
      candidate = decodeURIComponent(match[1]);
    } catch {
      candidate = match[1];
    }
  }

  return candidate
    .trim()
    .toUpperCase()
    .replace(/[^A-Z0-9]/g, '')
    .slice(0, 8);
}

/**
 * Reads `?room=CODE` from a URL search string (returns normalized code if >= 4 chars).
 */
export function readRoomCodeFromSearch(search: string): string | null {
  const raw = new URLSearchParams(search).get('room');
  if (!raw) return null;
  const code = parseRoomCodeInput(raw);
  return code.length >= 4 ? code : null;
}

/**
 * Builds a clean shareable invite URL: `${origin}/?room=${roomCode}`.
 */
export function buildInviteUrl(origin: string, roomCode: string): string {
  return `${origin.replace(/\/+$/, '')}/?room=${encodeURIComponent(roomCode.trim().toUpperCase())}`;
}

/**
 * Copies text to clipboard using Clipboard API with a `<textarea>` + `execCommand('copy')`
 * fallback for in-app mobile browsers (LINE, Messenger, etc.).
 */
export async function copyTextWithFallback(text: string): Promise<boolean> {
  try {
    if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(text);
      return true;
    }
  } catch {
    // Fall through to legacy textarea copy for restricted in-app browsers
  }

  if (typeof document === 'undefined') return false;
  try {
    const ta = document.createElement('textarea');
    ta.value = text;
    ta.setAttribute('readonly', '');
    ta.style.position = 'fixed';
    ta.style.top = '-9999px';
    ta.style.opacity = '0';
    document.body.appendChild(ta);
    ta.focus();
    ta.select();
    ta.setSelectionRange(0, text.length);
    const ok = document.execCommand('copy');
    document.body.removeChild(ta);
    return ok;
  } catch {
    return false;
  }
}

/**
 * Normalizes server or network error strings into clear Thai messages for PvP UI.
 */
export function formatPvpErrorThai(raw: string): string {
  const msg = raw.trim();
  if (!msg) return 'เชื่อมต่อเซิร์ฟเวอร์ PvP ไม่ได้ กรุณาลองใหม่';
  if (/เต็มแล้ว/i.test(msg)) return 'ห้องนี้เต็มแล้ว (มีผู้เล่นครบ 2 คน)';
  if (/หมดอายุ/i.test(msg)) return 'ห้องหมดอายุแล้ว กรุณาสร้างห้องใหม่';
  if (/ไม่พบห้อง/i.test(msg)) return `${msg} — ห้องอาจหมดเวลาหรือรหัสไม่ถูกต้อง`;
  if (/timeout|websocket|failed|network|เชื่อมต่อ|หมดเวลารอ/i.test(msg)) {
    return 'เชื่อมต่อเซิร์ฟเวอร์ PvP ไม่ได้ กรุณาตรวจสอบอินเทอร์เน็ตแล้วลองใหม่';
  }
  return msg;
}

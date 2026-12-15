// 학생이 마지막으로 참여한 방 (새로고침·브라우저 재시작 후 복귀용)
const KEY = 'hm:lastRoom';
export interface LastRoom {
  roomId: string;
  code: string;
  name: string;
  number: number;
  at: number;
}
export function saveLastRoom(r: Omit<LastRoom, 'at'>) {
  try {
    localStorage.setItem(KEY, JSON.stringify({ ...r, at: Date.now() }));
  } catch {
    /* 저장 불가 */
  }
}
export function loadLastRoom(): LastRoom | null {
  try {
    const r = JSON.parse(localStorage.getItem(KEY) || 'null') as LastRoom | null;
    if (r && Date.now() - r.at < 24 * 3600 * 1000) return r;
  } catch {
    /* 무시 */
  }
  return null;
}
export function clearLastRoom() {
  try {
    localStorage.removeItem(KEY);
  } catch {
    /* 무시 */
  }
}

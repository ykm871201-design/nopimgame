import { useState } from 'react';
import { Link } from 'react-router-dom';
import { QRCodeSVG } from 'qrcode.react';
import { AnimatePresence, motion } from 'framer-motion';
import { ArrowLeft, Copy, Maximize2, QrCode, Users, X } from 'lucide-react';
import { GAMES, gameTypeOf } from '../../../shared/games';
import type { Room } from '../../../shared/types';
import { Badge, Button, useToast } from '../ui';

export const joinUrl = (code: string) => `${window.location.origin}/j/${code}`;

const STATUS: Record<Room['status'], { label: string; tone: 'neutral' | 'blue' | 'green' }> = {
  lobby: { label: '대기 중', tone: 'neutral' },
  playing: { label: '게임 진행 중', tone: 'blue' },
  results: { label: '결과 발표', tone: 'green' },
};

export function RoomHeader({ room, online, joined }: { room: Room; online: number; joined: number }) {
  const toast = useToast();
  const [qr, setQr] = useState(false);
  const url = joinUrl(room.code);
  const gameType = gameTypeOf(room.gameType);
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(url);
      toast('참여 링크를 복사했어요.', 'success');
    } catch {
      toast(url);
    }
  };
  return (
    <>
      <header className="flex flex-wrap items-center gap-x-5 gap-y-2 border-b border-line bg-paper px-4 py-3">
        <Link to="/teacher" className="rounded-lg p-1.5 text-muted hover:bg-sand" aria-label="내 방 목록">
          <ArrowLeft className="size-5" />
        </Link>
        <div className="min-w-0">
          <div className="flex items-center gap-2">
            <h1 className="truncate text-lg font-extrabold">{room.title}</h1>
            <Badge tone={gameType === 'base' ? 'plum' : 'orange'} className="shrink-0">{GAMES[gameType].label}</Badge>
            <Badge tone={STATUS[room.status].tone}>{STATUS[room.status].label}</Badge>
            {room.paused && <Badge tone="dark">일시 정지</Badge>}
          </div>
          <p className="text-xs text-muted">{room.round > 0 ? `${room.round}번째 판` : '아직 시작 전'}</p>
        </div>
        <div className="ml-auto flex flex-wrap items-center gap-2">
          <button onClick={() => setQr(true)} className="flex items-center gap-3 rounded-xl border border-sky-200 bg-sky-50 px-3 py-1.5 text-sky-700 hover:bg-sky-100" title="QR코드 크게 보기">
            <QRCodeSVG value={url} size={48} marginSize={3} />
            <div className="text-left leading-tight">
              <div className="text-[11px] font-semibold text-muted">참여 코드</div>
              <div className="text-2xl font-extrabold tracking-[0.15em] tabular-nums">{room.code}</div>
            </div>
          </button>
          <Button size="sm" onClick={() => setQr(true)}>
            <QrCode className="size-4" /> QR 크게
          </Button>
          <Button size="sm" onClick={copy}>
            <Copy className="size-4" /> 링크 복사
          </Button>
          <div className="flex items-center gap-1.5 rounded-xl bg-sand px-3 py-2 text-sm font-semibold">
            <Users className="size-4" /> 접속 <b className="tabular-nums">{online}</b>
            <span className="text-muted">/ 참여 {joined}</span>
          </div>
        </div>
      </header>
      <AnimatePresence>
        {qr && (
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            className="fixed inset-0 z-50 flex flex-col items-center justify-center gap-3 overflow-auto bg-ivory p-4 sm:gap-5"
            onClick={() => setQr(false)}
          >
            <button className="absolute right-5 top-5 rounded-xl p-2 text-muted hover:bg-sand" aria-label="닫기">
              <X className="size-7" />
            </button>
            <h2 className="text-3xl font-extrabold">{room.title}</h2>
            <div className="rounded-3xl border border-line bg-white p-6 shadow-lift">
              <QRCodeSVG value={url} size={Math.min(window.innerHeight * 0.48, window.innerWidth * 0.7)} marginSize={4} />
            </div>
            <div className="text-center">
              <div className="text-lg font-semibold text-muted">참여 코드</div>
              <div className="text-[clamp(2rem,10vw,4.5rem)] font-extrabold tracking-[0.14em] tabular-nums">{room.code}</div>
              <div className="mt-2 text-lg text-ink-soft">{url}</div>
            </div>
            <p className="flex items-center gap-2 text-muted">
              <Maximize2 className="size-4" /> 태블릿 카메라로 QR코드를 찍어 참여해요 · 화면을 누르면 닫혀요 · 접속 {online}명
            </p>
          </motion.div>
        )}
      </AnimatePresence>
    </>
  );
}

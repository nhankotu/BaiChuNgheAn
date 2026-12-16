import { useEffect, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import { MessageSquare, Send, X } from 'lucide-react';
import type { ChatMessage } from '../types/multiplayer';

interface RoomChatDrawerProps {
  open: boolean;
  messages: ChatMessage[];
  myPlayerId: string;
  onClose: () => void;
  onSend: (text: string) => void;
}

const QUICK_PHRASES = [
  'Chào cả bàn!',
  'Nhanh lên bạn ơi!',
  'Chặt heo nè!',
  'Bài đẹp quá!',
  'Xin nhường lượt',
];

export function RoomChatDrawer({
  open,
  messages,
  myPlayerId,
  onClose,
  onSend,
}: RoomChatDrawerProps) {
  const [draft, setDraft] = useState('');
  const listRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!open || !listRef.current) return;
    listRef.current.scrollTop = listRef.current.scrollHeight;
  }, [open, messages.length]);

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, onClose]);

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!draft.trim()) return;
    onSend(draft.trim());
    setDraft('');
  };

  return (
    <AnimatePresence>
      {open && (
        <>
          {/* Click-outside backdrop so mobile/desktop users can always close chat */}
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            onClick={onClose}
            aria-hidden="true"
            className="fixed inset-0 z-40 bg-black/45 backdrop-blur-[1px]"
          />

          <motion.aside
            role="dialog"
            aria-label="Trò chuyện trong phòng"
            initial={{ opacity: 0, x: 24, scale: 0.97 }}
            animate={{ opacity: 1, x: 0, scale: 1 }}
            exit={{ opacity: 0, x: 24, scale: 0.97 }}
            transition={{ type: 'spring', stiffness: 360, damping: 28 }}
            className="fixed bottom-16 right-2.5 z-50 flex h-[min(420px,calc(100dvh-84px))] max-h-[calc(100dvh-16px)] w-[min(340px,calc(100vw-20px))] flex-col overflow-hidden rounded-3xl border border-amber-300/35 bg-[#0a131c]/95 shadow-2xl backdrop-blur-xl sm:bottom-20 sm:right-5 mland:top-2 mland:bottom-2 mland:right-2 mland:h-auto mland:max-h-[calc(100dvh-16px)] mland:w-[min(340px,calc(100vw-16px))] mland:rounded-2xl"
          >
            <div className="flex shrink-0 items-center justify-between border-b border-white/10 px-4 py-2.5 mland:px-3 mland:py-1.5">
              <div className="flex items-center gap-2 text-xs font-bold text-amber-200 mland:text-[11px]">
                <MessageSquare className="h-4 w-4 mland:h-3.5 mland:w-3.5" />
                <span>Trò chuyện trong phòng</span>
              </div>
              <button
                type="button"
                onClick={onClose}
                aria-label="Đóng chat"
                className="interactive-btn flex min-h-[30px] items-center gap-1 rounded-full bg-white/15 px-2.5 py-1 text-[11px] font-bold text-stone-100 hover:bg-white/25 mland:min-h-[26px]"
              >
                <X className="h-3.5 w-3.5" />
                <span>Đóng</span>
              </button>
            </div>

            <div ref={listRef} className="min-h-0 flex-1 space-y-2 overflow-y-auto overscroll-contain px-3 py-2.5 mland:space-y-1.5 mland:px-2.5 mland:py-1.5">
            {messages.map((msg) => {
              if (msg.isSystem) {
                return (
                  <p
                    key={msg.id}
                    className="text-center text-[10px] font-medium italic text-stone-400"
                  >
                    {msg.text}
                  </p>
                );
              }
              const isMe = msg.senderId === myPlayerId;
              return (
                <div
                  key={msg.id}
                  className={`flex flex-col ${isMe ? 'items-end' : 'items-start'}`}
                >
                  <span className="mb-0.5 text-[10px] font-semibold text-stone-400">
                    {isMe ? 'Bạn' : msg.senderName}
                  </span>
                  <div
                    className={`max-w-[82%] rounded-2xl px-3 py-1.5 text-xs ${
                      isMe
                        ? 'bg-amber-400 font-semibold text-stone-950'
                        : 'bg-white/10 text-stone-100'
                    }`}
                  >
                    {msg.text}
                  </div>
                </div>
              );
            })}
          </div>

            {/* Quick phrases */}
            <div className="flex shrink-0 gap-1.5 overflow-x-auto border-t border-white/10 px-2.5 py-1.5 mland:py-1">
              {QUICK_PHRASES.map((phrase) => (
                <button
                  key={phrase}
                  type="button"
                  onClick={() => onSend(phrase)}
                  className="interactive-btn shrink-0 rounded-full border border-white/15 bg-white/5 px-2.5 py-1 text-[10px] font-semibold text-stone-200 mland:py-0.5"
                >
                  {phrase}
                </button>
              ))}
            </div>

            <form
              onSubmit={handleSubmit}
              className="flex shrink-0 items-center gap-1.5 border-t border-white/10 p-2 mland:p-1.5"
            >
              <input
                type="text"
                value={draft}
                onChange={(e) => setDraft(e.target.value)}
                placeholder="Nhắn gì đó..."
                enterKeyHint="send"
                className="min-h-[40px] flex-1 rounded-full border border-white/15 bg-black/50 px-3.5 py-1.5 text-base text-white placeholder:text-stone-500 focus:border-amber-400/70 focus:outline-none mland:min-h-[34px] mland:py-1 mland:text-sm"
              />
              <button
                type="submit"
                disabled={!draft.trim()}
                aria-label="Gửi tin nhắn"
                className="interactive-btn flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-amber-400 text-stone-950 disabled:opacity-40 mland:h-9 mland:w-9"
              >
                <Send className="h-4 w-4" />
              </button>
            </form>
          </motion.aside>
        </>
      )}
    </AnimatePresence>
  );
}

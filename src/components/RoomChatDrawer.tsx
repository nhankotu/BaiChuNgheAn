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

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!draft.trim()) return;
    onSend(draft.trim());
    setDraft('');
  };

  return (
    <AnimatePresence>
      {open && (
        <motion.aside
          initial={{ opacity: 0, x: 24, scale: 0.97 }}
          animate={{ opacity: 1, x: 0, scale: 1 }}
          exit={{ opacity: 0, x: 24, scale: 0.97 }}
          transition={{ type: 'spring', stiffness: 360, damping: 28 }}
          className="fixed bottom-16 right-2.5 z-50 flex h-[390px] w-[min(330px,calc(100vw-20px))] flex-col overflow-hidden rounded-3xl border border-amber-300/35 bg-[#0a131c]/95 shadow-2xl backdrop-blur-xl sm:bottom-20 sm:right-5"
        >
          <div className="flex items-center justify-between border-b border-white/10 px-4 py-2.5">
            <div className="flex items-center gap-2 text-xs font-bold text-amber-200">
              <MessageSquare className="h-4 w-4" />
              <span>Trò chuyện trong phòng</span>
            </div>
            <button
              type="button"
              onClick={onClose}
              aria-label="Đóng chat"
              className="interactive-btn flex h-8 w-8 items-center justify-center rounded-full bg-white/10 text-stone-300"
            >
              <X className="h-4 w-4" />
            </button>
          </div>

          <div ref={listRef} className="flex-1 space-y-2 overflow-y-auto px-3 py-2.5">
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
          <div className="flex gap-1.5 overflow-x-auto border-t border-white/10 px-2.5 py-1.5">
            {QUICK_PHRASES.map((phrase) => (
              <button
                key={phrase}
                type="button"
                onClick={() => onSend(phrase)}
                className="interactive-btn shrink-0 rounded-full border border-white/15 bg-white/5 px-2.5 py-1 text-[10px] font-semibold text-stone-200"
              >
                {phrase}
              </button>
            ))}
          </div>

          <form
            onSubmit={handleSubmit}
            className="flex items-center gap-1.5 border-t border-white/10 p-2"
          >
            <input
              type="text"
              value={draft}
              onChange={(e) => setDraft(e.target.value)}
              placeholder="Nhắn gì đó..."
              enterKeyHint="send"
              className="min-h-[40px] flex-1 rounded-full border border-white/15 bg-black/50 px-3.5 py-1.5 text-base text-white placeholder:text-stone-500 focus:border-amber-400/70 focus:outline-none"
            />
            <button
              type="submit"
              disabled={!draft.trim()}
              aria-label="Gửi tin nhắn"
              className="interactive-btn flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-amber-400 text-stone-950 disabled:opacity-40"
            >
              <Send className="h-4 w-4" />
            </button>
          </form>
        </motion.aside>
      )}
    </AnimatePresence>
  );
}

import { CheckCircle2, Info, XCircle } from 'lucide-react';
import {
  createContext,
  type ReactNode,
  useCallback,
  useContext,
  useMemo,
  useRef,
  useState,
} from 'react';
import { cn } from '@/lib/format';

type Kind = 'success' | 'error' | 'info';
interface ToastItem {
  id: number;
  kind: Kind;
  message: string;
  action?: { label: string; run: () => void };
}
interface Api {
  success(message: string): void;
  error(message: string): void;
  info(message: string, action?: { label: string; run: () => void }): void;
}
const Ctx = createContext<Api>({ success() {}, error() {}, info() {} });
export const useToast = () => useContext(Ctx);

export function ToastProvider({ children }: { children: ReactNode }) {
  const [items, setItems] = useState<ToastItem[]>([]);
  const seq = useRef(0);
  const push = useCallback((kind: Kind, message: string, action?: ToastItem['action']) => {
    const id = ++seq.current;
    setItems((prev) => [...prev.slice(-2), { id, kind, message, action }]);
    if (!action)
      setTimeout(
        () => setItems((prev) => prev.filter((t) => t.id !== id)),
        kind === 'error' ? 6500 : 3800,
      );
  }, []);
  const api = useMemo<Api>(
    () => ({
      success: (m) => push('success', m),
      error: (m) => push('error', m),
      info: (m, a) => push('info', m, a),
    }),
    [push],
  );
  const icon = {
    success: <CheckCircle2 size={20} className="text-leaf-500" />,
    error: <XCircle size={20} className="text-pen-500" />,
    info: <Info size={20} className="text-marigold-300" />,
  };
  return (
    <Ctx value={api}>
      {children}
      <div
        aria-live="polite"
        className="pointer-events-none fixed inset-x-0 bottom-[calc(5.2rem+env(safe-area-inset-bottom))] z-[60] flex flex-col items-center gap-2 px-4 md:bottom-6"
      >
        {items.map((t) => (
          <div
            key={t.id}
            role="status"
            className={cn(
              'rise pointer-events-auto flex max-w-md items-center gap-3 rounded-2xl bg-navy-900 px-4 py-3 text-[0.92rem] font-semibold text-white shadow-(--shadow-pop)',
            )}
          >
            {icon[t.kind]}
            <span className="min-w-0 flex-1">{t.message}</span>
            {t.action ? (
              <button
                type="button"
                className="rounded-lg bg-marigold-500 px-3 py-1.5 text-sm font-extrabold text-navy-900"
                onClick={() => {
                  t.action?.run();
                  setItems((p) => p.filter((x) => x.id !== t.id));
                }}
              >
                {t.action.label}
              </button>
            ) : (
              <button
                type="button"
                className="text-white/70 hover:text-white"
                aria-label="Dismiss"
                onClick={() => setItems((p) => p.filter((x) => x.id !== t.id))}
              >
                ×
              </button>
            )}
          </div>
        ))}
      </div>
    </Ctx>
  );
}

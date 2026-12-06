import { useEffect, useRef } from "react";

/** Slide-over panel from the right. Closes on Esc or backdrop click; the page underneath keeps its place. */
export default function Drawer({ open, onClose, title, subtitle, children, footer }) {
  const panel = useRef(null);

  useEffect(() => {
    if (!open) return;
    const onKey = (e) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", onKey);
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    panel.current?.focus();
    return () => {
      window.removeEventListener("keydown", onKey);
      document.body.style.overflow = prevOverflow;
    };
  }, [open, onClose]);

  if (!open) return null;

  return (
    <div className="fixed inset-0 z-50" role="dialog" aria-modal="true" aria-label={title}>
      <div className="animate-fade-in absolute inset-0 bg-ink-950/70 backdrop-blur-sm" onClick={onClose} />
      <aside
        ref={panel}
        tabIndex={-1}
        className="animate-slide-in absolute inset-y-0 right-0 flex w-full max-w-lg flex-col border-l border-line bg-ink-900 shadow-2xl shadow-black/60 focus:outline-none"
      >
        <div className="glow-bar h-px w-full" />
        <header className="flex items-start gap-3 border-b border-line px-5 py-4">
          <div className="min-w-0 flex-1">
            <h2 className="truncate text-lg font-semibold text-white">{title}</h2>
            {subtitle && <div className="mt-0.5 text-sm text-slate-400">{subtitle}</div>}
          </div>
          <button onClick={onClose} className="btn-ghost px-2.5 py-1" aria-label="Close panel">
            ✕
          </button>
        </header>
        <div className="flex-1 space-y-6 overflow-y-auto px-5 py-5">{children}</div>
        {footer && <footer className="border-t border-line px-5 py-3">{footer}</footer>}
      </aside>
    </div>
  );
}

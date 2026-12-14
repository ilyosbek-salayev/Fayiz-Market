// Icon hints (V2.0 Phase 04, mockups admin 22/23). One behaviour for every icon-only control:
//  • mouse: resting 2 s on the control shows a short hint next to it; leaving hides it;
//  • touch: press and hold (≈0.5 s) shows the hint; the click that follows the long press is swallowed, so holding
//    never triggers the action by accident; a normal tap runs the action as before;
//  • keyboard: focusing the control (Tab) shows the hint after a short delay; Escape or blur hides it.
// The hint is linked with aria-describedby, so screen readers read it too. No dependency, no portal.
import { useCallback, useEffect, useId, useRef, useState, type ButtonHTMLAttributes, type ReactNode } from 'react';

export const HINT_MOUSE_MS = 2000, HINT_TOUCH_MS = 500, HINT_FOCUS_MS = 600;

type Place = { left: number; top: number; side: 'right' | 'above' | 'below' };
function place(el: HTMLElement, bubbleW = 260, bubbleH = 84): Place {
  const r = el.getBoundingClientRect(), vw = window.innerWidth, vh = window.innerHeight;
  if (r.right + 12 + bubbleW < vw && r.left < vw / 3) return { side: 'right', left: r.right + 12, top: Math.max(8, Math.min(vh - bubbleH - 8, r.top + r.height / 2 - bubbleH / 2)) };
  const left = Math.max(8, Math.min(vw - bubbleW - 8, r.left + r.width / 2 - bubbleW / 2));
  return r.top > bubbleH + 16 ? { side: 'above', left, top: r.top - bubbleH - 10 } : { side: 'below', left, top: r.bottom + 10 };
}

export function useHint() {
  const [pos, setPos] = useState<Place | null>(null);
  const timer = useRef(0), swallow = useRef(false), el = useRef<HTMLElement | null>(null);
  const clear = () => { window.clearTimeout(timer.current); timer.current = 0; };
  const show = useCallback(() => { if (el.current) setPos(place(el.current)); }, []);
  const hide = useCallback(() => { clear(); setPos(null); }, []);
  const later = (ms: number) => { clear(); timer.current = window.setTimeout(show, ms); };
  useEffect(() => {
    if (!pos) return;
    const key = (e: KeyboardEvent) => { if (e.key === 'Escape') hide(); };
    const away = () => hide();
    window.addEventListener('keydown', key); window.addEventListener('scroll', away, true); window.addEventListener('resize', away);
    return () => { window.removeEventListener('keydown', key); window.removeEventListener('scroll', away, true); window.removeEventListener('resize', away); };
  }, [pos, hide]);
  useEffect(() => () => clear(), []);
  const bind = {
    ref: (node: HTMLElement | null) => { el.current = node; },
    onPointerEnter: (e: React.PointerEvent) => { if (e.pointerType === 'mouse') later(HINT_MOUSE_MS); },
    onPointerLeave: (e: React.PointerEvent) => { if (e.pointerType === 'mouse') hide(); },
    onPointerDown: (e: React.PointerEvent) => {
      if (e.pointerType === 'mouse') { hide(); return; }
      swallow.current = false; clear();
      timer.current = window.setTimeout(() => { swallow.current = true; show(); }, HINT_TOUCH_MS);
    },
    onPointerUp: (e: React.PointerEvent) => { if (e.pointerType !== 'mouse' && !swallow.current) clear(); },
    onPointerCancel: () => clear(),
    onContextMenu: (e: React.MouseEvent) => { if (swallow.current || timer.current) e.preventDefault(); },
    onFocus: (e: React.FocusEvent<HTMLElement>) => { try { if (e.currentTarget.matches(':focus-visible')) later(HINT_FOCUS_MS); } catch { /* old engine */ } },
    onBlur: () => hide(),
    /** Returns true when the click must be ignored (it ends a long press that showed the hint). */
    swallowClick: () => { if (!swallow.current) return false; swallow.current = false; window.setTimeout(hide, 1800); return true; },
  };
  return { pos, hide, bind };
}

export function HintBubble({ id, pos, title, text, icon }: { id: string; pos: Place | null; title: string; text?: string; icon?: ReactNode }) {
  return <span id={id} role="tooltip" className={`hint-bubble${pos ? ' show' : ''}${pos ? ' ' + pos.side : ''}`} style={pos ? { left: pos.left, top: pos.top } : undefined} aria-hidden={!pos}>
    {icon && <span className="hint-icon" aria-hidden="true">{icon}</span>}<span className="hint-body"><strong>{title}</strong>{text && <span>{text}</span>}</span>
  </span>;
}

/**
 * A button with the shared hint behaviour. `hint` is the short name (also the accessible label when the button has
 * no visible text); `hintText` is the one-line explanation from the mockups.
 */
export function HintButton({ hint, hintText, hintIcon, onClick, children, ...rest }: ButtonHTMLAttributes<HTMLButtonElement> & { hint: string; hintText?: string; hintIcon?: ReactNode }) {
  const id = useId(); const { pos, bind } = useHint();
  const { swallowClick, ref, ...handlers } = bind;
  return <>
    <button type="button" {...rest} {...handlers} ref={ref} aria-describedby={hintText ? id : undefined} aria-label={rest['aria-label'] ?? hint}
      onClick={e => { if (swallowClick()) { e.preventDefault(); e.stopPropagation(); return; } onClick?.(e); }}>{children}</button>
    <HintBubble id={id} pos={pos} title={hint} text={hintText} icon={hintIcon} />
  </>;
}

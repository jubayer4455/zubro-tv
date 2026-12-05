/**
 * Focus-aware building blocks. Every interactive element works with:
 * touch, mouse, keyboard and TV remote (arrow keys + OK) via Norigin spatial navigation.
 */
import { FocusContext, useFocusable } from '@noriginmedia/norigin-spatial-navigation';
import { Loader2 } from 'lucide-react';
import React, { useEffect, type ReactNode } from 'react';

function scrollIntoViewSoft(el: HTMLElement | null) {
  if (!el || el.closest('nav')) return; // the side menu is fixed, never scroll the page for it
  // keep the focused row in the middle of the screen (Netflix-on-TV style); the card's
  // focus zoom then never pushes it off the bottom edge
  el.scrollIntoView({ behavior: document.documentElement.classList.contains('lite') ? 'auto' : 'smooth', block: 'center', inline: 'nearest' });
}

export function F({
  onPress,
  children,
  className = '',
  focusKey,
  autoFocus,
  title,
  disabled,
  onFocused,
  style,
}: {
  style?: React.CSSProperties;
  onPress?: () => void;
  children: ReactNode;
  className?: string;
  focusKey?: string;
  autoFocus?: boolean;
  title?: string;
  disabled?: boolean;
  onFocused?: () => void;
}) {
  const { ref, focused, focusSelf } = useFocusable({
    focusKey,
    focusable: !disabled,
    onEnterPress: () => onPress?.(),
    onFocus: () => {
      scrollIntoViewSoft(ref.current);
      onFocused?.();
    },
  });
  useEffect(() => {
    // the remote is browsing the side menu (pages open as you move over it): don't pull it away
    if (autoFocus && !(document.activeElement as HTMLElement | null)?.closest?.('nav')) focusSelf();
  }, [autoFocus, focusSelf]);
  return (
    <button
      ref={ref}
      type="button"
      title={title}
      aria-label={title}
      disabled={disabled}
      data-focused={focused || undefined}
      style={style}
      onClick={() => onPress?.()}
      className={`outline-none transition duration-200 ${focused ? 'is-focused' : ''} ${className}`}
    >
      {children}
    </button>
  );
}

/**
 * A text box the remote can reach: ← → ↑ ↓ land on it (white ring), OK opens the keyboard.
 * A bare <input> is invisible to the remote's navigation, so it was skipped over.
 */
export function FocusWrap({ children, className = '' }: { children: ReactNode; className?: string }) {
  const { ref, focused } = useFocusable({
    onEnterPress: () => {
      const el = (ref.current as HTMLElement | null)?.querySelector('input');
      el?.focus();
    },
    onFocus: () => scrollIntoViewSoft(ref.current),
  });
  return (
    <div ref={ref} className={`${className} ${focused ? 'is-focused ring-4 ring-white' : ''}`}>
      {children}
    </div>
  );
}

/** Groups children so the remote remembers where you were inside a row. */
export function Zone({
  children,
  className = '',
  focusKey,
  as = 'div',
  trapVertical = false,
  trap = false,
}: {
  children: ReactNode;
  className?: string;
  focusKey?: string;
  as?: 'div' | 'section' | 'nav';
  /** keep ↑/↓ inside this zone (side menu) */
  trapVertical?: boolean;
  /** keep the remote inside this zone in every direction (full-screen overlays) */
  trap?: boolean;
}) {
  const { ref, focusKey: key } = useFocusable({
    focusKey,
    trackChildren: true,
    saveLastFocusedChild: true,
    isFocusBoundary: trap || trapVertical,
    focusBoundaryDirections: trap ? undefined : trapVertical ? ['up', 'down'] : undefined,
  });
  const Tag = as as 'div';
  return (
    <FocusContext.Provider value={key}>
      <Tag ref={ref} className={className}>
        {children}
      </Tag>
    </FocusContext.Provider>
  );
}

export function Button({
  children,
  onPress,
  variant = 'primary',
  icon,
  autoFocus,
  className = '',
  focusKey,
  disabled,
}: {
  children?: ReactNode;
  onPress?: () => void;
  variant?: 'primary' | 'glass' | 'ghost' | 'danger';
  icon?: ReactNode;
  autoFocus?: boolean;
  className?: string;
  focusKey?: string;
  disabled?: boolean;
}) {
  const styles = {
    primary: 'bg-white text-black hover:bg-white/90 [&.is-focused]:bg-white [&.is-focused]:shadow-focus',
    glass: 'bg-white/15 text-white backdrop-blur hover:bg-white/25 [&.is-focused]:bg-white [&.is-focused]:text-black',
    ghost: 'text-white/80 hover:bg-white/10 [&.is-focused]:bg-white/15 [&.is-focused]:text-white',
    danger: 'bg-brand text-white hover:bg-brand-400 [&.is-focused]:shadow-focus',
  }[variant];
  return (
    <F
      onPress={onPress}
      autoFocus={autoFocus}
      focusKey={focusKey}
      disabled={disabled}
      className={`inline-flex items-center justify-center gap-2 rounded-xl px-5 py-3 text-[15px] font-semibold disabled:opacity-40 [&.is-focused]:scale-105 ${styles} ${className}`}
    >
      {icon}
      {children}
    </F>
  );
}

export function Spinner({ className = 'h-6 w-6' }: { className?: string }) {
  // a colour passed in (text-black on the white pairing card) replaces the default one
  return <Loader2 className={`animate-spin ${/\btext-/.test(className) ? '' : 'text-white/70'} ${className}`} />;
}

export function Chip({ active, children, onPress, big }: { active?: boolean; children: ReactNode; onPress: () => void; /** TV: large, bold, high contrast (read from the sofa) */ big?: boolean }) {
  return (
    <F
      onPress={onPress}
      className={`whitespace-nowrap rounded-full ${big ? 'px-6 py-2.5 text-xl font-bold' : 'px-4 py-2 text-sm font-medium'} ${
        active ? 'bg-white text-black' : big ? 'bg-black/70 text-white ring-1 ring-white/30' : 'bg-white/10 text-white/80 hover:bg-white/20'
      } [&.is-focused]:scale-105 [&.is-focused]:ring-2 [&.is-focused]:ring-white`}
    >
      {children}
    </F>
  );
}

export function Empty({ icon, title, sub, action }: { icon: ReactNode; title: string; sub?: string; action?: ReactNode }) {
  return (
    <div className="mx-auto flex max-w-md flex-col items-center gap-3 px-6 py-24 text-center animate-fadeUp">
      <div className="grid h-16 w-16 animate-float place-items-center rounded-2xl bg-white/5 text-white/70">{icon}</div>
      <h2 className="text-xl font-semibold">{title}</h2>
      {sub && <p className="text-white/60">{sub}</p>}
      {action}
    </div>
  );
}

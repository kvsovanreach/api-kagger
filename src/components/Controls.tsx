import { frameOf } from '../lib/scroll';
import { useCallback, useEffect, useId, useLayoutEffect, useRef, useState, type CSSProperties, type ReactNode, type RefObject } from 'react';
import { CheckIcon, ChevronIcon, CloseIcon } from './Icons';

/**
 * Kagger's own form controls. Native selects, file inputs and date inputs look
 * different in every browser and cannot be styled to match, so these replace
 * them while keeping the same keyboard behaviour and screen-reader semantics.
 */

/* ───────── Popover positioning ───────── */

/**
 * Places a popover under (or, when there is no room, above) its anchor using
 * fixed positioning, so it is never clipped by a scrolling panel. It closes
 * on an outside click and when the page behind it scrolls.
 */
function usePopover(anchor: RefObject<HTMLElement>, popover: RefObject<HTMLElement>, open: boolean, close: () => void, wanted = 280) {
  // Out of the layout from the first frame, so measuring it never moves its own anchor.
  const hidden: CSSProperties = { position: 'fixed', top: 0, left: 0, visibility: 'hidden' };
  const [style, setStyle] = useState<CSSProperties>(hidden);

  useLayoutEffect(() => {
    if (!open || !anchor.current) {
      setStyle(hidden);
      return;
    }
    const place = () => {
      // Embedded, fixed positions are measured from Kagger's root rather than the window.
      const frame = frameOf(anchor.current);
      const real = anchor.current!.getBoundingClientRect();
      const rect = { top: real.top - frame.top, bottom: real.bottom - frame.top, left: real.left - frame.left, width: real.width };
      const below = frame.height - rect.bottom - 12;
      const above = rect.top - 12;
      const height = popover.current?.offsetHeight ?? wanted;
      const up = below < Math.min(height, wanted) && above > below;
      const width = Math.max(rect.width, popover.current?.offsetWidth ?? 0);
      setStyle({
        position: 'fixed',
        left: Math.max(8, Math.min(rect.left, frame.width - width - 8)),
        minWidth: rect.width,
        maxHeight: Math.max(120, up ? above : below),
        ...(up ? { bottom: frame.height - rect.top + 4 } : { top: rect.bottom + 4 }),
      });
    };
    place();
    // Measure again once the popover has rendered at its real size.
    const frame = requestAnimationFrame(place);
    window.addEventListener('resize', place);
    return () => {
      cancelAnimationFrame(frame);
      window.removeEventListener('resize', place);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, anchor, popover, wanted]);

  useEffect(() => {
    if (!open) return;
    const onPointer = (e: MouseEvent) => {
      const target = e.target as Node;
      if (!anchor.current?.contains(target) && !popover.current?.contains(target)) close();
    };
    const onScroll = (e: Event) => {
      if (!popover.current?.contains(e.target as Node)) close();
    };
    document.addEventListener('mousedown', onPointer);
    window.addEventListener('scroll', onScroll, true);
    return () => {
      document.removeEventListener('mousedown', onPointer);
      window.removeEventListener('scroll', onScroll, true);
    };
  }, [open, anchor, popover, close]);

  return style;
}

/* ───────── Select ───────── */

export interface SelectOption {
  value: string;
  label: string;
  /** Secondary text shown after the label. */
  hint?: string;
  /** Draws a rule above this option, to set an action apart from the choices. */
  separated?: boolean;
}

interface SelectProps {
  value: string;
  options: SelectOption[];
  onChange: (value: string) => void;
  /** Accessible name. Not needed when a visible <label htmlFor> points at `id`. */
  label?: string;
  /** Shown when `value` matches no option. */
  placeholder?: string;
  id?: string;
  testId?: string;
  /** `code` matches the code panels; `bare` has no border of its own. */
  variant?: 'default' | 'code' | 'bare';
  size?: 'md' | 'sm';
  className?: string;
}

export function Select({ value, options, onChange, label, placeholder = 'Select…', id, testId, variant = 'default', size = 'md', className = '' }: SelectProps) {
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(0);
  const button = useRef<HTMLButtonElement>(null);
  const list = useRef<HTMLUListElement>(null);
  const listId = useId();
  const typed = useRef({ text: '', at: 0 });
  const close = useCallback(() => setOpen(false), []);
  const style = usePopover(button, list, open, close);
  const selected = options.findIndex((o) => o.value === value);

  const show = () => {
    setActive(Math.max(0, selected));
    setOpen(true);
  };
  const choose = (index: number) => {
    const option = options[index];
    if (!option) return;
    setOpen(false);
    if (option.value !== value) onChange(option.value);
  };

  useEffect(() => {
    // Scroll the list itself. `scrollIntoView` would also scroll the page behind it,
    // which counts as scrolling away and closes the menu.
    const menu = list.current;
    const item = open ? menu?.querySelector<HTMLElement>(`[data-index="${active}"]`) : null;
    if (!menu || !item) return;
    if (item.offsetTop < menu.scrollTop) menu.scrollTop = item.offsetTop;
    else if (item.offsetTop + item.offsetHeight > menu.scrollTop + menu.clientHeight) {
      menu.scrollTop = item.offsetTop + item.offsetHeight - menu.clientHeight;
    }
  }, [open, active]);

  const onKeyDown = (e: React.KeyboardEvent) => {
    if (!open) {
      if (['ArrowDown', 'ArrowUp', 'Enter', ' '].includes(e.key)) {
        e.preventDefault();
        show();
      }
      return;
    }
    if (e.key === 'Escape') {
      // Close only the list, not the dialog it may sit in.
      e.preventDefault();
      e.stopPropagation();
      e.nativeEvent.stopImmediatePropagation();
      setOpen(false);
    } else if (e.key === 'ArrowDown') {
      e.preventDefault();
      setActive((i) => Math.min(i + 1, options.length - 1));
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      setActive((i) => Math.max(i - 1, 0));
    } else if (e.key === 'Home') {
      e.preventDefault();
      setActive(0);
    } else if (e.key === 'End') {
      e.preventDefault();
      setActive(options.length - 1);
    } else if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault();
      choose(active);
    } else if (e.key === 'Tab') {
      setOpen(false);
    } else if (e.key.length === 1) {
      // Type to jump: letters typed in quick succession form a prefix.
      const now = Date.now();
      typed.current = { text: now - typed.current.at < 600 ? typed.current.text + e.key : e.key, at: now };
      const prefix = typed.current.text.toLowerCase();
      const hit = options.findIndex((o) => o.label.toLowerCase().startsWith(prefix));
      if (hit >= 0) setActive(hit);
    }
  };

  return (
    <>
      <button
        type="button"
        ref={button}
        id={id}
        data-testid={testId}
        className={`select select-${variant} select-${size} ${open ? 'is-open' : ''} ${className}`}
        role="combobox"
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-controls={listId}
        aria-label={label}
        aria-activedescendant={open ? `${listId}-${active}` : undefined}
        onClick={() => (open ? setOpen(false) : show())}
        onKeyDown={onKeyDown}
      >
        <span className={`select-value ${selected < 0 ? 'is-placeholder' : ''}`}>{selected < 0 ? placeholder : options[selected].label}</span>
        <ChevronIcon />
      </button>
      {open && (
        <ul className="select-menu" id={listId} ref={list} role="listbox" aria-label={label} style={style}>
          {options.map((option, i) => (
            <li
              key={option.value}
              id={`${listId}-${i}`}
              role="option"
              data-index={i}
              data-value={option.value}
              aria-selected={i === selected}
              className={`select-option ${i === active ? 'is-active' : ''} ${option.separated ? 'is-separated' : ''}`}
              onMouseEnter={() => setActive(i)}
              // Keep focus on the button so the keyboard keeps working after a click.
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => choose(i)}
            >
              <span className="select-check">{i === selected && <CheckIcon />}</span>
              <span className="select-label">{option.label}</span>
              {option.hint && <span className="select-hint">{option.hint}</span>}
            </li>
          ))}
        </ul>
      )}
    </>
  );
}

/* ───────── File picker ───────── */

const formatBytes = (bytes: number) =>
  bytes < 1000 ? `${bytes} B` : bytes < 1e6 ? `${(bytes / 1000).toFixed(1)} kB` : `${(bytes / 1e6).toFixed(1)} MB`;

interface FilePickerProps {
  /** Id of the underlying input, for a <label htmlFor>. */
  id: string;
  files: File[];
  onChange: (files: File[]) => void;
  multiple?: boolean;
  accept?: string;
  /** What is being chosen, for the accessible name: "photo", "request body". */
  name: string;
  /** `zone` is a large drop target; `row` fits beside a field label. */
  variant?: 'row' | 'zone';
  children?: ReactNode;
}

export function FilePicker({ id, files, onChange, multiple, accept, name, variant = 'row', children }: FilePickerProps) {
  const input = useRef<HTMLInputElement>(null);
  const [over, setOver] = useState(false);
  const take = (list: FileList | null) => {
    const picked = [...(list ?? [])];
    if (picked.length) onChange(multiple ? picked : picked.slice(0, 1));
  };
  const clear = () => onChange([]);
  // When the selection is emptied (here or by a form reset), forget the input's own
  // copy too, or choosing the same file again would not register as a change.
  useEffect(() => {
    if (!files.length && input.current) input.current.value = '';
  }, [files.length]);

  return (
    <div
      className={`file-picker file-picker-${variant} ${over ? 'is-over' : ''} ${files.length ? 'has-files' : ''}`}
      onDragOver={(e) => {
        e.preventDefault();
        setOver(true);
      }}
      onDragLeave={() => setOver(false)}
      onDrop={(e) => {
        e.preventDefault();
        setOver(false);
        take(e.dataTransfer.files);
      }}
    >
      {/* The real input stays in the page (visually hidden) so labels and assistive tech still reach it. */}
      <input
        ref={input}
        id={id}
        className="file-input"
        type="file"
        tabIndex={-1}
        multiple={multiple}
        accept={accept}
        aria-label={`File for ${name}`}
        onChange={(e) => take(e.target.files)}
      />
      {files.length === 0 ? (
        <>
          <button type="button" className="file-choose" onClick={() => input.current?.click()}>
            {children ?? (multiple ? 'Choose files' : 'Choose file')}
          </button>
          {variant === 'row' && <span className="file-hint">or drop {multiple ? 'them' : 'it'} here</span>}
        </>
      ) : (
        <ul className="file-list">
          {files.map((file) => (
            <li key={`${file.name}-${file.size}`}>
              <span className="file-name" title={file.name}>
                {file.name}
              </span>
              <span className="file-size">{formatBytes(file.size)}</span>
            </li>
          ))}
          <li className="file-actions">
            <button type="button" className="link" onClick={() => input.current?.click()}>
              Change
            </button>
            <button type="button" className="icon-btn file-clear" onClick={clear} aria-label={`Remove ${files.length > 1 ? 'files' : files[0].name}`}>
              <CloseIcon />
            </button>
          </li>
        </ul>
      )}
    </div>
  );
}

/* ───────── Date picker ───────── */

const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
const WEEKDAYS = ['Mo', 'Tu', 'We', 'Th', 'Fr', 'Sa', 'Su'];
const pad = (n: number) => String(n).padStart(2, '0');
const isoDate = (y: number, m: number, d: number) => `${y}-${pad(m + 1)}-${pad(d)}`;

interface Parts {
  year: number;
  month: number;
  day: number;
  hour: number;
  minute: number;
}

function parseValue(value: string): Parts | null {
  const m = /^(\d{4})-(\d{2})-(\d{2})(?:[T ](\d{2}):(\d{2}))?/.exec(value.trim());
  if (!m) return null;
  const parts = { year: +m[1], month: +m[2] - 1, day: +m[3], hour: +(m[4] ?? 0), minute: +(m[5] ?? 0) };
  const check = new Date(Date.UTC(parts.year, parts.month, parts.day));
  return check.getUTCMonth() === parts.month && parts.hour < 24 && parts.minute < 60 ? parts : null;
}

interface DatePickerProps {
  id: string;
  value: string;
  onChange: (value: string) => void;
  /** Also pick a time; the value is then an ISO date-time in UTC. */
  withTime?: boolean;
  /** Accessible name of the field, e.g. the parameter name. */
  name: string;
}

/** A text field (so any value can still be typed) with a calendar to pick from. */
export function DatePicker({ id, value, onChange, withTime = false, name }: DatePickerProps) {
  const [open, setOpen] = useState(false);
  const wrap = useRef<HTMLDivElement>(null);
  const panel = useRef<HTMLDivElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const close = useCallback(() => setOpen(false), []);
  const style = usePopover(wrap, panel, open, close, 340);

  const parsed = parseValue(value);
  const now = new Date();
  const today = { year: now.getFullYear(), month: now.getMonth(), day: now.getDate() };
  const [view, setView] = useState({ year: today.year, month: today.month });
  const [focusDay, setFocusDay] = useState(today.day);
  const time = { hour: parsed?.hour ?? 9, minute: parsed?.minute ?? 0 };

  const show = () => {
    const start = parsed ?? today;
    setView({ year: start.year, month: start.month });
    setFocusDay(start.day);
    setOpen(true);
  };
  // Move keyboard focus onto the grid when it opens and as the focused day changes.
  useEffect(() => {
    if (open) panel.current?.querySelector<HTMLElement>('[tabindex="0"]')?.focus({ preventScroll: true });
  }, [open, focusDay, view]);

  const emit = (y: number, m: number, d: number, hour = time.hour, minute = time.minute) =>
    onChange(withTime ? `${isoDate(y, m, d)}T${pad(hour)}:${pad(minute)}:00Z` : isoDate(y, m, d));
  const pick = (day: number) => {
    emit(view.year, view.month, day);
    if (!withTime) {
      setOpen(false);
      trigger.current?.focus();
    } else setFocusDay(day);
  };
  const setTime = (hour: number, minute: number) => {
    const base = parsed ?? { ...view, day: focusDay };
    emit(base.year, base.month, base.day, Math.min(23, Math.max(0, hour || 0)), Math.min(59, Math.max(0, minute || 0)));
  };

  const daysIn = new Date(view.year, view.month + 1, 0).getDate();
  const offset = (new Date(view.year, view.month, 1).getDay() + 6) % 7; // weeks start on Monday
  const moveTo = (date: Date) => {
    setView({ year: date.getFullYear(), month: date.getMonth() });
    setFocusDay(date.getDate());
  };
  const shiftMonth = (by: number) => {
    const target = new Date(view.year, view.month + by, 1);
    const last = new Date(target.getFullYear(), target.getMonth() + 1, 0).getDate();
    moveTo(new Date(target.getFullYear(), target.getMonth(), Math.min(focusDay, last)));
  };

  const onGridKey = (e: React.KeyboardEvent) => {
    const step = { ArrowLeft: -1, ArrowRight: 1, ArrowUp: -7, ArrowDown: 7 }[e.key];
    if (step) {
      e.preventDefault();
      moveTo(new Date(view.year, view.month, focusDay + step));
    } else if (e.key === 'PageUp' || e.key === 'PageDown') {
      e.preventDefault();
      shiftMonth(e.key === 'PageUp' ? -1 : 1);
    } else if (e.key === 'Home' || e.key === 'End') {
      e.preventDefault();
      setFocusDay(e.key === 'Home' ? 1 : daysIn);
    }
  };

  return (
    <div className="date-picker" ref={wrap}>
      <input
        id={id}
        type="text"
        spellCheck={false}
        autoComplete="off"
        placeholder={withTime ? 'YYYY-MM-DDTHH:MM:SSZ' : 'YYYY-MM-DD'}
        value={value}
        onChange={(e) => onChange(e.target.value)}
      />
      <button
        type="button"
        ref={trigger}
        className="date-trigger"
        aria-label={`Choose ${withTime ? 'date and time' : 'date'} for ${name}`}
        aria-haspopup="dialog"
        aria-expanded={open}
        onClick={() => (open ? setOpen(false) : show())}
      >
        <CalendarIcon />
      </button>
      {open && (
        <div
          className="date-panel"
          ref={panel}
          role="dialog"
          aria-label={`Choose ${withTime ? 'date and time' : 'date'} for ${name}`}
          style={style}
          onKeyDown={(e) => {
            if (e.key !== 'Escape') return;
            // Close only the calendar, not the dialog or console behind it.
            e.preventDefault();
            e.stopPropagation();
            e.nativeEvent.stopImmediatePropagation();
            setOpen(false);
            trigger.current?.focus();
          }}
        >
          <div className="date-head">
            <button type="button" className="icon-btn date-nav date-prev" onClick={() => shiftMonth(-1)} aria-label="Previous month">
              <ChevronIcon />
            </button>
            <span className="date-title" aria-live="polite">
              {MONTHS[view.month]} {view.year}
            </span>
            <button type="button" className="icon-btn date-nav" onClick={() => shiftMonth(1)} aria-label="Next month">
              <ChevronIcon />
            </button>
          </div>
          <div className="date-grid" role="grid" aria-label={`${MONTHS[view.month]} ${view.year}`} onKeyDown={onGridKey}>
            <div className="date-week" role="row">
              {WEEKDAYS.map((d) => (
                <span key={d} className="date-weekday" role="columnheader">
                  {d}
                </span>
              ))}
            </div>
            {Array.from({ length: Math.ceil((offset + daysIn) / 7) }, (_, week) => (
              <div className="date-week" role="row" key={week}>
                {Array.from({ length: 7 }, (_, col) => {
                  const day = week * 7 + col - offset + 1;
                  if (day < 1 || day > daysIn) return <span key={col} role="gridcell" />;
                  const isSelected = parsed?.year === view.year && parsed.month === view.month && parsed.day === day;
                  const isToday = today.year === view.year && today.month === view.month && today.day === day;
                  return (
                    <span key={col} role="gridcell" aria-selected={isSelected}>
                      <button
                        type="button"
                        className={`date-day ${isSelected ? 'is-selected' : ''} ${isToday ? 'is-today' : ''}`}
                        tabIndex={day === Math.min(focusDay, daysIn) ? 0 : -1}
                        aria-label={`${day} ${MONTHS[view.month]} ${view.year}${isToday ? ', today' : ''}`}
                        aria-pressed={isSelected}
                        data-date={isoDate(view.year, view.month, day)}
                        onClick={() => pick(day)}
                      >
                        {day}
                      </button>
                    </span>
                  );
                })}
              </div>
            ))}
          </div>
          {withTime && (
            <div className="date-time">
              <label htmlFor={`${id}-hour`}>Time (UTC)</label>
              <input id={`${id}-hour`} type="text" inputMode="numeric" aria-label="Hour" value={pad(time.hour)} onChange={(e) => setTime(parseInt(e.target.value.slice(-2), 10), time.minute)} />
              <span aria-hidden="true">:</span>
              <input type="text" inputMode="numeric" aria-label="Minute" value={pad(time.minute)} onChange={(e) => setTime(time.hour, parseInt(e.target.value.slice(-2), 10))} />
            </div>
          )}
          <div className="date-foot">
            <button
              type="button"
              className="link"
              onClick={() => {
                emit(today.year, today.month, today.day, now.getUTCHours(), now.getUTCMinutes());
                moveTo(now);
                if (!withTime) setOpen(false);
              }}
            >
              {withTime ? 'Now' : 'Today'}
            </button>
            <button
              type="button"
              className="link"
              onClick={() => {
                onChange('');
                setOpen(false);
              }}
            >
              Clear
            </button>
            {withTime && (
              <button type="button" className="btn btn-primary btn-sm date-done" onClick={() => (setOpen(false), trigger.current?.focus())}>
                Done
              </button>
            )}
          </div>
        </div>
      )}
    </div>
  );
}

function CalendarIcon() {
  return (
    <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <rect x="3.5" y="5" width="17" height="15.5" rx="1.5" />
      <path d="M3.5 10h17M8 3v4M16 3v4" />
    </svg>
  );
}

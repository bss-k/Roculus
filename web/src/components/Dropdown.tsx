/*
  Our own drop-down, in place of the browser's <select>: a button that opens a list.

  Follows the ARIA "select-only combobox" pattern. Focus stays on the button the whole time, and
  aria-activedescendant tells screen readers which option the arrow keys are on. Up/Down, Home/End
  and typing the start of a name move; Enter, Space or Tab picks; Esc closes without picking.
*/
import { useEffect, useId, useRef, useState, type KeyboardEvent } from "react";

interface Option<T> {
  value: T;
  label: string;
}

interface DropdownProps<T> {
  label: string; // for screen readers
  options: Option<T>[];
  value: T;
  onChange: (value: T) => void;
  disabled?: boolean;
}

const TYPING_PAUSE_MS = 600;

export function Dropdown<T extends string | number>({ label, options, value, onChange, disabled }: DropdownProps<T>) {
  const id = useId();
  const root = useRef<HTMLDivElement>(null);
  const button = useRef<HTMLButtonElement>(null);
  const list = useRef<HTMLUListElement>(null);
  const typed = useRef({ text: "", at: 0 });
  const [open, setOpen] = useState(false);
  const [align, setAlign] = useState<"left" | "right">("left");
  const [active, setActive] = useState(0);
  const selected = options.findIndex((o) => o.value === value);

  // Keep the highlighted option in view in a long list.
  useEffect(() => {
    if (open) list.current?.children[active]?.scrollIntoView({ block: "nearest" });
  }, [open, active]);

  function show() {
    const { left, right } = button.current!.getBoundingClientRect();
    setAlign(left + right < window.innerWidth ? "left" : "right"); // grow towards the middle, never off the screen
    button.current!.focus(); // Safari doesn't focus a clicked button, and losing focus is what closes the list
    setActive(Math.max(selected, 0));
    setOpen(true);
  }

  function pick(index: number) {
    setOpen(false);
    const option = options[index];
    if (option && option.value !== value) onChange(option.value);
  }

  function findTyped(key: string) {
    const now = Date.now();
    const text = (now - typed.current.at < TYPING_PAUSE_MS ? typed.current.text : "") + key.toLowerCase();
    typed.current = { text, at: now };
    const match = options.findIndex((o) => o.label.toLowerCase().startsWith(text));
    if (match >= 0) setActive(match);
  }

  function onKeyDown(event: KeyboardEvent) {
    if (event.ctrlKey || event.metaKey || event.altKey) return;
    const { key } = event;
    const last = options.length - 1;
    const letter = key.length === 1 && key !== " ";
    if (!open) {
      if (!letter && !["ArrowDown", "ArrowUp", "Enter", " "].includes(key)) return;
      event.preventDefault();
      show();
      if (letter) findTyped(key);
      return;
    }
    if (key === "Tab") return pick(active); // and let focus move on
    if (key === "ArrowDown") setActive(Math.min(active + 1, last));
    else if (key === "ArrowUp") setActive(Math.max(active - 1, 0));
    else if (key === "Home") setActive(0);
    else if (key === "End") setActive(last);
    else if (key === "Enter" || key === " ") pick(active);
    else if (key === "Escape") setOpen(false);
    else if (letter) findTyped(key);
    else return;
    event.preventDefault();
  }

  return (
    <div className="dropdown" ref={root} onBlur={(e) => !root.current?.contains(e.relatedTarget) && setOpen(false)}>
      <button
        ref={button}
        type="button"
        role="combobox"
        className="dropdown-button"
        aria-label={label}
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-controls={`${id}-list`}
        aria-activedescendant={open ? `${id}-${active}` : undefined}
        disabled={disabled}
        onClick={() => (open ? setOpen(false) : show())}
        onKeyDown={onKeyDown}
      >
        <span className="dropdown-value">{options[selected]?.label}</span>
        <svg className="dropdown-arrow" width="12" height="12" viewBox="0 0 12 12" aria-hidden>
          <path d="M2.5 4.5 6 8l3.5-3.5" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
        </svg>
      </button>
      {open && (
        // mousedown would move focus off the button, which closes the list before the click lands.
        <ul ref={list} id={`${id}-list`} role="listbox" aria-label={label} className="dropdown-list" style={{ [align]: 0 }} onMouseDown={(e) => e.preventDefault()}>
          {options.map((o, i) => (
            <li
              key={o.value}
              id={`${id}-${i}`}
              role="option"
              aria-selected={i === selected}
              className={i === active ? "dropdown-option is-active" : "dropdown-option"}
              onMouseMove={() => i !== active && setActive(i)}
              onClick={() => pick(i)}
            >
              <span className="dropdown-value">{o.label}</span>
              {i === selected && (
                <svg width="14" height="14" viewBox="0 0 14 14" aria-hidden>
                  <path d="m2.5 7.5 3 3 6-7" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
                </svg>
              )}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

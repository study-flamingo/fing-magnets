import { useEffect, useState } from 'react';
import type { ReactNode } from 'react';

export function SectionTitle({ children, aside }: { children: ReactNode; aside?: ReactNode }) {
  return (
    <div className="section-title">
      <span>{children}</span>
      {aside ? <span className="section-aside">{aside}</span> : null}
    </div>
  );
}

export function SliderField(props: {
  label: string;
  value: number;
  min: number;
  max: number;
  step: number;
  onChange: (value: number) => void;
  format?: (value: number) => string;
  disabled?: boolean;
}) {
  const { label, value, min, max, step, onChange, format, disabled } = props;
  return (
    <label className={`field slider-field${disabled ? ' disabled' : ''}`}>
      <span className="field-head">
        <span>{label}</span>
        <span className="field-value">{format ? format(value) : value}</span>
      </span>
      <input
        type="range"
        min={min}
        max={max}
        step={step}
        value={Number.isFinite(value) ? value : min}
        disabled={disabled}
        onChange={(e) => onChange(parseFloat(e.target.value))}
      />
    </label>
  );
}

export function NumberField(props: {
  value: number;
  onChange: (value: number) => void;
  step?: number;
  min?: number;
  max?: number;
  suffix?: string;
  ariaLabel?: string;
  digits?: number;
}) {
  const { value, onChange, step = 0.5, min, max, suffix, ariaLabel, digits = 2 } = props;
  const display = Number.isFinite(value) ? String(Number(value.toFixed(digits))) : '';
  const [text, setText] = useState(display);
  useEffect(() => {
    setText(display);
  }, [display]);

  const commit = (raw: string): void => {
    setText(raw);
    const parsed = parseFloat(raw.replace(',', '.'));
    if (!Number.isFinite(parsed)) return;
    let v = parsed;
    if (min !== undefined) v = Math.max(min, v);
    if (max !== undefined) v = Math.min(max, v);
    onChange(v);
  };

  return (
    <span className="number-field">
      <input
        type="number"
        inputMode="decimal"
        value={text}
        step={step}
        aria-label={ariaLabel}
        onFocus={(e) => e.currentTarget.select()}
        onChange={(e) => commit(e.target.value)}
        onBlur={() => setText(display)}
      />
      {suffix ? <span className="number-suffix">{suffix}</span> : null}
    </span>
  );
}

export function Segmented<T extends string>(props: {
  options: readonly { id: T; label: ReactNode; title?: string }[];
  value: T;
  onChange: (value: T) => void;
  small?: boolean;
}) {
  return (
    <div className={`segmented${props.small ? ' small' : ''}`} role="tablist">
      {props.options.map((o) => (
        <button
          key={o.id}
          type="button"
          role="tab"
          aria-selected={props.value === o.id}
          title={o.title}
          className={props.value === o.id ? 'active' : ''}
          onClick={() => props.onChange(o.id)}
        >
          {o.label}
        </button>
      ))}
    </div>
  );
}

export function ToggleChip(props: { active: boolean; onClick: () => void; children: ReactNode; title?: string }) {
  return (
    <button type="button" className={`chip toggle${props.active ? ' active' : ''}`} onClick={props.onClick} title={props.title}>
      {props.children}
    </button>
  );
}

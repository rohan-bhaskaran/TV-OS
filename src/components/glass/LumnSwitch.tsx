interface LumnSwitchProps {
  checked: boolean;
  onChange: (checked: boolean) => void;
  ariaLabel: string;
  disabled?: boolean;
}

/**
 * Liquid-glass toggle switch modeled after Lumn.UI's LumnSwitch.
 */
export function LumnSwitch({ checked, onChange, ariaLabel, disabled = false }: LumnSwitchProps) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={ariaLabel}
      disabled={disabled}
      className={`lumn-switch ${checked ? 'is-on' : ''}`}
      onClick={() => onChange(!checked)}
    >
      <span className="lumn-switch-knob" />
    </button>
  );
}

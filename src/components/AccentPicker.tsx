import { useState } from 'react';
import {
  ACCENT_PRESETS,
  DEFAULT_ACCENT_DARK,
  DEFAULT_ACCENT_LIGHT,
  onColorFor,
  useAccent,
} from '../lib/accent';
import { Modal } from './ui';
import { CheckIcon, PaletteIcon } from './icons';

/**
 * Accent-colour picker, mirroring the app's Settings → Accent colour screen:
 * one seed colour that carries through both the light and the dark theme.
 * "Default" restores the app's brand greens.
 */
export function AccentPicker() {
  const { accent, setAccent } = useAccent();
  const [open, setOpen] = useState(false);

  return (
    <>
      <button
        type="button"
        className="btn btn-sm btn-icon btn-flyout"
        onClick={() => setOpen(true)}
        data-label="Accent colour"
        aria-label="Choose accent colour"
      >
        <PaletteIcon />
      </button>
      {open ? (
        <Modal title="Accent colour" onClose={() => setOpen(false)}>
          <p className="muted small" style={{ marginTop: 0 }}>
            One colour, both themes — the same as in the CalsTrack app. The
            neutral background stays as it is; only the accent follows.
          </p>
          <div className="swatch-grid" role="group" aria-label="Accent colours">
            <button
              type="button"
              className={`swatch${accent == null ? ' selected' : ''}`}
              style={{
                background: `linear-gradient(135deg, ${DEFAULT_ACCENT_LIGHT} 50%, ${DEFAULT_ACCENT_DARK} 50%)`,
              }}
              onClick={() => setAccent(null)}
              title="Default — brand green"
              aria-label="Default, brand green"
              aria-pressed={accent == null}
            >
              {accent == null ? (
                <CheckIcon style={{ color: onColorFor(DEFAULT_ACCENT_LIGHT) }} />
              ) : null}
            </button>
            {ACCENT_PRESETS.map((p) => (
              <button
                key={p.hex}
                type="button"
                className={`swatch${accent === p.hex ? ' selected' : ''}`}
                style={{ background: p.hex }}
                onClick={() => setAccent(p.hex)}
                title={p.name}
                aria-label={p.name}
                aria-pressed={accent === p.hex}
              >
                {accent === p.hex ? (
                  <CheckIcon style={{ color: onColorFor(p.hex) }} />
                ) : null}
              </button>
            ))}
          </div>
        </Modal>
      ) : null}
    </>
  );
}
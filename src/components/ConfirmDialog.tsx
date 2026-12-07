import { useCallback, useState, type ReactNode } from 'react';
import { Modal } from './ui';

/**
 * Themed stand-in for window.confirm: a small dialog whose safe option
 * (Cancel) takes focus, so Enter never confirms a destructive action by
 * accident. Escape and clicking the scrim cancel.
 */
export function ConfirmDialog({
  title,
  message,
  confirmLabel = 'Delete',
  cancelLabel = 'Cancel',
  onConfirm,
  onCancel,
}: {
  title: string;
  message?: string;
  confirmLabel?: string;
  cancelLabel?: string;
  onConfirm: () => void;
  onCancel: () => void;
}) {
  return (
    <Modal title={title} onClose={onCancel}>
      {message ? <p className="confirm-message">{message}</p> : null}
      <div className="modal-actions">
        <button type="button" className="btn" onClick={onCancel} autoFocus>
          {cancelLabel}
        </button>
        <button type="button" className="btn btn-danger" onClick={onConfirm}>
          {confirmLabel}
        </button>
      </div>
    </Modal>
  );
}

/**
 * Promise-based confirmation. `confirm(title, message?)` resolves true
 * when the user confirms and false when they cancel or dismiss. Render
 * the returned `confirmDialog` element wherever the hook is used — it is
 * portalled to <body>, so its position in the tree does not matter.
 */
export function useConfirm(): [
  ask: (title: string, message?: string) => Promise<boolean>,
  confirmDialog: ReactNode,
] {
  const [pending, setPending] = useState<{
    title: string;
    message?: string;
    resolve: (ok: boolean) => void;
  } | null>(null);

  const ask = useCallback(
    (title: string, message?: string) =>
      new Promise<boolean>((resolve) =>
        setPending({ title, message, resolve }),
      ),
    [],
  );

  function settle(ok: boolean) {
    pending?.resolve(ok);
    setPending(null);
  }

  const confirmDialog = pending ? (
    <ConfirmDialog
      title={pending.title}
      message={pending.message}
      onConfirm={() => settle(true)}
      onCancel={() => settle(false)}
    />
  ) : null;

  return [ask, confirmDialog];
}
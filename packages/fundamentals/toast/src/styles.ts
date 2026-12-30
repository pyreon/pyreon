/**
 * Minimal CSS for the toast container and items.
 * Injected into the DOM once when the Toaster component mounts.
 *
 * It has no comments, because an app would load them:
 * - The stack is as wide as its widest toast, and never wider than the screen without
 *   the two offsets. `:where()` lets every rule of the app win, wherever it stands.
 * - A toast is never higher than the screen: a longer one scrolls. `margin-block:
 *   auto` centers the text, and lets it begin at the top when it scrolls.
 * - `max-height` is far above the height of most toasts, so its way to 0 starts fast.
 * - The buttons have the size of a target. Their negative margins keep the toast small.
 */
export const toastStyles = /* css */ `
.pyreon-toast-container {
  position: fixed;
  z-index: 9999;
  pointer-events: none;
  display: flex;
  flex-direction: column;
}

:where(.pyreon-toast-container) {
  width: max-content;
  max-width: calc(100% - 2 * max(var(--pyreon-toast-offset, 16px), env(safe-area-inset-left, 0px), env(safe-area-inset-right, 0px)));
}

.pyreon-toast {
  pointer-events: auto;
  background: var(--pyreon-toast-bg, var(--pyreon-bg, #fff));
  color: var(--pyreon-toast-fg, var(--pyreon-fg, #1a1a1a));
  padding: 12px 16px;
  border-radius: var(--pyreon-toast-radius, var(--pyreon-radius, 8px));
  box-shadow: 0 4px 12px rgba(0, 0, 0, 0.15);
  display: flex;
  align-items: center;
  gap: 8px;
  font-size: 14px;
  line-height: 1.4;
  overflow-wrap: anywhere;
  opacity: 1;
  transform: translateY(0);
  transition: opacity 200ms ease, transform 200ms ease, max-height 200ms cubic-bezier(0, 1, 0, 1);
  box-sizing: border-box;
  max-height: calc(100dvh - 2 * var(--pyreon-toast-offset, 16px) - env(safe-area-inset-top, 0px) - env(safe-area-inset-bottom, 0px));
  overflow: hidden auto;
}

.pyreon-toast--entering {
  opacity: 0;
  transform: translateY(-8px);
}

.pyreon-toast--exiting {
  opacity: 0;
  max-height: 0;
  padding-top: 0;
  padding-bottom: 0;
  overflow: hidden;
}

.pyreon-toast--info { border-left: 4px solid #3b82f6; }
.pyreon-toast--success { border-left: 4px solid #22c55e; }
.pyreon-toast--warning { border-left: 4px solid #f59e0b; }
.pyreon-toast--error { border-left: 4px solid #ef4444; }

.pyreon-toast__icon {
  flex-shrink: 0;
  display: inline-flex;
  align-items: center;
  width: 18px;
  height: 18px;
}

.pyreon-toast__content {
  flex: 1;
  min-width: 0;
  margin-block: auto;
  display: flex;
  flex-direction: column;
  gap: 2px;
}

.pyreon-toast__message { font-weight: 500; }

.pyreon-toast__description {
  font-size: 13px;
  line-height: 1.3;
  color: var(--pyreon-toast-muted, var(--pyreon-muted, #6b7280));
}

.pyreon-toast__action {
  background: none;
  border: 1px solid var(--pyreon-toast-border, var(--pyreon-border, #e5e7eb));
  border-radius: 4px;
  min-width: 24px;
  min-height: 24px;
  padding: 4px 8px;
  font-size: 13px;
  cursor: pointer;
  color: var(--pyreon-toast-accent, var(--pyreon-accent, #3b82f6));
  white-space: nowrap;
}

.pyreon-toast__action:hover {
  background: color-mix(in srgb, var(--pyreon-toast-fg, var(--pyreon-fg, #1a1a1a)) 6%, transparent);
}

.pyreon-toast__dismiss {
  background: none;
  border: none;
  cursor: pointer;
  min-width: 24px;
  min-height: 24px;
  margin: -2px -4px -2px 0;
  padding: 2px 4px;
  font-size: 16px;
  color: var(--pyreon-toast-muted, var(--pyreon-muted, #9ca3af));
  line-height: 1;
}

.pyreon-toast__dismiss:hover {
  color: var(--pyreon-toast-fg, var(--pyreon-fg, #4b5563));
}

@media (pointer: coarse) {
  .pyreon-toast__action,
  .pyreon-toast__dismiss {
    min-width: 44px;
    min-height: 44px;
    margin-block: -8px;
  }
  .pyreon-toast__dismiss {
    margin-right: -12px;
  }
}

@media (prefers-reduced-motion: reduce) {
  .pyreon-toast {
    transition: none;
  }
  .pyreon-toast--entering {
    transform: none;
  }
}
`

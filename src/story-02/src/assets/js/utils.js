const FOCUSABLE_SELECTOR = 'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';

export function trapFocusKeydown(event, containerEl) {
    if (!containerEl) return;
    const focusable = containerEl.querySelectorAll(FOCUSABLE_SELECTOR);
    if (!focusable.length) return;
    const first = focusable[0];
    const last = focusable[focusable.length - 1];
    if (event.shiftKey && containerEl.ownerDocument.activeElement === first) {
        event.preventDefault();
        last.focus();
    } else if (!event.shiftKey && containerEl.ownerDocument.activeElement === last) {
        event.preventDefault();
        first.focus();
    }
}

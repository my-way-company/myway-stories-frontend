const TONES = new Set([ "info", "success", "error" ]);

const MAX_VISIBLE = 5;

const LEAVE_MS = 250;

const DURATION_MS = 5e3;

export function createToastStore({setTimeoutImpl = setTimeout, clearTimeoutImpl = clearTimeout} = {}) {
    let nextId = 0;
    const timers = new Map;
    const state = {
        items: [],
        show(message, {tone = "info", durationMs = DURATION_MS} = {}) {
            const id = ++nextId;
            this.items.push({
                id,
                message: String(message),
                tone: TONES.has(tone) ? tone : "info",
                leaving: false
            });
            const visible = this.items.filter((item => !item.leaving));
            if (visible.length > MAX_VISIBLE) this.dismiss(visible[0].id);
            timers.set(id, setTimeoutImpl((() => this.dismiss(id)), durationMs));
            return id;
        },
        dismiss(id) {
            const item = this.items.find((entry => entry.id === id));
            if (!item || item.leaving) return;
            clearTimeoutImpl(timers.get(id));
            item.leaving = true;
            timers.set(id, setTimeoutImpl((() => this.remove(id)), LEAVE_MS));
        },
        remove(id) {
            clearTimeoutImpl(timers.get(id));
            timers.delete(id);
            this.items = this.items.filter((item => item.id !== id));
        },
        clear() {
            for (const timer of timers.values()) clearTimeoutImpl(timer);
            timers.clear();
            this.items = [];
        }
    };
    return state;
}

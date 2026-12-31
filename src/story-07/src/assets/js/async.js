export const DEFAULT_TIMEOUT_MS = 15e3;

export function createAbortError() {
    const error = new Error("Operation aborted.");
    error.name = "AbortError";
    return error;
}

export function validateTimeout(value) {
    if (!Number.isInteger(value) || value < 1 || value > 2147483647) {
        throw new TypeError("Timeout must be a positive timer interval.");
    }
    return value;
}

export function createAsyncScope(options = {}) {
    const externalSignal = options.signal;
    const timeoutMs = options.timeoutMs ?? DEFAULT_TIMEOUT_MS;
    const setTimeoutImpl = options.setTimeoutImpl ?? setTimeout;
    const clearTimeoutImpl = options.clearTimeoutImpl ?? clearTimeout;
    const controller = new AbortController;
    let timedOut = false;
    let closed = false;
    const interrupted = new Promise(((_, reject) => {
        controller.signal.addEventListener("abort", (() => reject(createAbortError())), {
            once: true
        });
    }));
    void interrupted.catch((() => {}));
    const onExternalAbort = () => {
        if (!controller.signal.aborted) controller.abort();
    };
    if (externalSignal?.aborted) {
        onExternalAbort();
    } else {
        externalSignal?.addEventListener("abort", onExternalAbort, {
            once: true
        });
    }
    const timer = setTimeoutImpl((() => {
        if (controller.signal.aborted || closed) return;
        timedOut = true;
        controller.abort();
    }), timeoutMs);
    function cleanup() {
        if (closed) return;
        closed = true;
        clearTimeoutImpl(timer);
        externalSignal?.removeEventListener("abort", onExternalAbort);
    }
    function isTimeout() {
        return timedOut;
    }
    async function run(operation, onLateResult = (() => {})) {
        if (controller.signal.aborted || closed) throw createAbortError();
        const work = Promise.resolve(operation());
        function handleLateResult(value) {
            if (!controller.signal.aborted) return;
            return onLateResult(value);
        }
        function ignoreError() {}
        void work.then(handleLateResult, ignoreError).catch(ignoreError);
        return Promise.race([ work, interrupted ]);
    }
    function abort() {
        controller.abort();
    }
    return {
        signal: controller.signal,
        isTimeout,
        run,
        abort,
        cleanup
    };
}

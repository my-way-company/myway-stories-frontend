const AUTH_REASONS = new Set([ "session_missing", "session_expired", "token_rejected" ]);

export function readUnauthorizedHeader(response) {
    try {
        const reason = response.headers.get("x-auth-reason");
        return AUTH_REASONS.has(reason) ? reason : "";
    } catch {
        return "";
    }
}

export function cancelResponseBody(response) {
    try {
        const cancellation = response?.body?.cancel?.();
        if (cancellation) void Promise.resolve(cancellation).catch((() => {}));
    } catch {}
}

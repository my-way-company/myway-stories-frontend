import { createAsyncScope } from "./async.js";

import { reportSafely } from "./diagnostics.js";

import { cancelResponseBody, readUnauthorizedHeader } from "./http.js";

const CSRF_COOKIE_NAME = "__Host-myway_csrf";

const SAFE_METHODS = new Set([ "GET", "HEAD", "OPTIONS" ]);

const SESSION_EXPIRED_EVENT = "myway:session-expired";

const RETRYABLE_REASONS = new Set([ "session_missing", "session_expired" ]);

const AUTO_RELOAD_KEY = "myway:auth-auto-reload-at";

const AUTO_RELOAD_GUARD_MS = 3e4;

export function readCookie(cookieString, name) {
    for (const item of cookieString.split(";")) {
        const separator = item.indexOf("=");
        if (separator > 0 && item.slice(0, separator).trim() === name) return item.slice(separator + 1).trim();
    }
    return "";
}

export function readCsrfToken(cookieString) {
    return readCookie(cookieString, CSRF_COOKIE_NAME);
}

export function csrfHeaders(method, cookieString) {
    if (SAFE_METHODS.has(method)) return {};
    const token = readCsrfToken(cookieString);
    return token ? {
        "X-CSRF-Token": token
    } : {};
}

export function shouldReloadForSignIn(reason, lastReloadAt, now) {
    return RETRYABLE_REASONS.has(reason) && now - lastReloadAt >= AUTO_RELOAD_GUARD_MS;
}

export function notifySessionExpired(reason = "", eventTarget) {
    eventTarget.dispatchEvent(new eventTarget.CustomEvent(SESSION_EXPIRED_EVENT, {
        detail: {
            reason
        }
    }));
}

export function onSessionExpired(handler, eventTarget) {
    const listener = event => handler(event.detail?.reason ?? "");
    eventTarget.addEventListener(SESSION_EXPIRED_EVENT, listener);
    return () => eventTarget.removeEventListener(SESSION_EXPIRED_EVENT, listener);
}

export function createReloadForSignIn({getStorage, now, reload}) {
    let autoReloadStarted = false;
    return function reloadForSignIn(reason) {
        if (autoReloadStarted) return true;
        if (!RETRYABLE_REASONS.has(reason)) return false;
        try {
            const storage = getStorage();
            const lastReloadAt = Number(storage.getItem(AUTO_RELOAD_KEY)) || 0;
            const timestamp = now();
            if (!shouldReloadForSignIn(reason, lastReloadAt, timestamp)) return false;
            storage.setItem(AUTO_RELOAD_KEY, String(timestamp));
        } catch {
            return false;
        }
        autoReloadStarted = true;
        try {
            reload();
            return true;
        } catch {
            autoReloadStarted = false;
            return false;
        }
    };
}

export function createSessionGuard({fetchImpl, checkUrl, eventTarget, documentRef, onExpired, reportError = () => {}, timeoutMs = 5e3, setTimeoutImpl = setTimeout, clearTimeoutImpl = clearTimeout}) {
    let stopped = false;
    let started = false;
    let expired = false;
    let failed = false;
    let checking = false;
    let pending = null;
    let activeScope = null;
    let publish = () => {};
    function publishState(state) {
        try {
            void Promise.resolve(publish(state)).catch((error => reportSafely(reportError, {
                operation: "session",
                stage: "ui_update",
                status: null,
                code: "session_callback_failed"
            }, error)));
        } catch (error) {
            reportSafely(reportError, {
                operation: "session",
                stage: "ui_update",
                status: null,
                code: "session_callback_failed"
            }, error);
        }
    }
    async function check() {
        if (stopped || expired) return false;
        if (pending) return pending;
        checking = true;
        publishState("checking");
        pending = Promise.resolve().then((async () => {
            if (stopped) {
                checking = false;
                pending = null;
                return false;
            }
            let scope;
            let status = null;
            let stage = "fetch";
            let response;
            try {
                scope = createAsyncScope({
                    timeoutMs,
                    setTimeoutImpl,
                    clearTimeoutImpl
                });
                activeScope = scope;
                response = await scope.run((() => fetchImpl(checkUrl, {
                    method: "HEAD",
                    credentials: "same-origin",
                    cache: "no-store",
                    redirect: "error",
                    signal: scope.signal
                })), cancelResponseBody);
                if (stopped) return false;
                stage = "headers";
                status = response.status;
                if (!Number.isInteger(status) || status < 100 || status > 599) throw new Error("Invalid session response.");
                if (status === 401) {
                    expired = true;
                    stage = "notify";
                    await scope.run((() => onExpired(readUnauthorizedHeader(response))));
                    return false;
                }
                if (response.ok !== true) throw new Error("Session could not be verified.");
                failed = false;
                return true;
            } catch (error) {
                if (!stopped && !expired) failed = true;
                if (!(stopped && error?.name === "AbortError")) {
                    reportSafely(reportError, {
                        operation: "session",
                        stage,
                        status,
                        code: scope?.isTimeout() ? "timeout" : "session_check_failed"
                    }, error);
                }
                return false;
            } finally {
                cancelResponseBody(response);
                scope?.cleanup();
                activeScope = null;
                checking = false;
                pending = null;
                if (!stopped && !expired) publishState(failed ? "error" : "ready");
            }
        }));
        return pending;
    }
    const onVisible = () => {
        if (documentRef.visibilityState === "visible") void check();
    };
    const onPageShow = event => {
        if (event.persisted) void check();
    };
    return {
        check,
        canMutate: () => !stopped && !expired && !failed && !checking,
        start(handler) {
            if (started || stopped) return;
            started = true;
            publish = handler;
            try {
                documentRef.addEventListener("visibilitychange", onVisible);
                eventTarget.addEventListener("pageshow", onPageShow);
            } catch (error) {
                try {
                    documentRef.removeEventListener("visibilitychange", onVisible);
                } catch {}
                try {
                    eventTarget.removeEventListener("pageshow", onPageShow);
                } catch {}
                publish = () => {};
                started = false;
                throw error;
            }
        },
        destroy() {
            if (stopped) return;
            stopped = true;
            publish = () => {};
            try {
                activeScope?.abort();
            } catch {}
            try {
                activeScope?.cleanup();
            } catch {}
            try {
                documentRef.removeEventListener("visibilitychange", onVisible);
            } catch {}
            try {
                eventTarget.removeEventListener("pageshow", onPageShow);
            } catch {}
        }
    };
}

export function createSignOut({fetchImpl, getCookieString, baseUrl, navigate, onUnauthorized, onSignedOut = () => {}, trustedHostGroups = [], timeoutMs = 5e3, setTimeoutImpl = setTimeout, clearTimeoutImpl = clearTimeout}) {
    const base = new URL(baseUrl);
    const group = trustedHostGroups.find((item => item.hostnames.includes(base.hostname)));
    const trustedHosts = new Set(group?.hostnames ?? []);
    const extraPorts = new Set(group?.extraPorts ?? []);
    const allowedPort = port => port === base.port || port === "" || extraPorts.has(port);
    const allowedDestination = url => url.origin === base.origin || url.protocol === "https:" && trustedHosts.has(url.hostname) && allowedPort(url.port);
    return async function signOut(isActive = (() => true)) {
        let scope;
        let response;
        let status = null;
        let stage = "prepare";
        try {
            scope = createAsyncScope({
                timeoutMs,
                setTimeoutImpl,
                clearTimeoutImpl
            });
            stage = "fetch";
            response = await scope.run((() => fetchImpl(new URL("/auth/logout", base).href, {
                method: "POST",
                credentials: "same-origin",
                redirect: "error",
                cache: "no-store",
                headers: csrfHeaders("POST", getCookieString()),
                signal: scope.signal
            })), cancelResponseBody);
            if (!isActive()) return;
            stage = "headers";
            status = response.status;
            if (!Number.isInteger(status) || status < 100 || status > 599) throw new Error("Invalid sign-out response.");
            stage = "notify";
            if (status === 401) {
                await scope.run((() => onUnauthorized()));
                return;
            }
            if (status === 200) await scope.run((() => onSignedOut()));
            stage = "headers";
            if (!response.ok || !/^application\/json(?:\s*;|$)/i.test(response.headers.get("content-type") ?? "")) {
                throw new Error("Sign-out was not confirmed.");
            }
            stage = "body";
            const body = await scope.run((() => response.json()));
            if (typeof body?.redirect !== "string") throw new Error("Invalid sign-out destination.");
            const destination = new URL(body.redirect, base);
            if (!allowedDestination(destination) || destination.username || destination.password || destination.hash || !/^\/auth\/realms\/[^/]+\/protocol\/openid-connect\/logout$/.test(destination.pathname)) {
                throw new Error("Invalid sign-out destination.");
            }
            stage = "navigate";
            if (isActive()) await scope.run((() => navigate(destination.href)));
        } catch {
            const error = new Error("Sign-out could not be confirmed.");
            Object.assign(error, {
                operation: "logout",
                stage,
                status,
                code: scope?.isTimeout() ? "timeout" : "logout_failed"
            });
            throw error;
        } finally {
            cancelResponseBody(response);
            scope?.cleanup();
        }
    };
}

const USERNAME_PATTERN = /^[^\u0000-\u001f\u007f]{1,128}$/;

export function createUserDetail({fetchImpl, baseUrl, reportError = () => {}, timeoutMs = 5e3, setTimeoutImpl = setTimeout, clearTimeoutImpl = clearTimeout}) {
    const url = new URL("/auth/user-detail", baseUrl).href;
    return async function loadUserDetail() {
        let scope;
        let response;
        let status = null;
        let stage = "prepare";
        try {
            scope = createAsyncScope({
                timeoutMs,
                setTimeoutImpl,
                clearTimeoutImpl
            });
            stage = "fetch";
            response = await scope.run((() => fetchImpl(url, {
                method: "GET",
                credentials: "same-origin",
                redirect: "error",
                cache: "no-store",
                signal: scope.signal
            })), cancelResponseBody);
            stage = "headers";
            status = response.status;
            if (!response.ok || !/^application\/json(?:\s*;|$)/i.test(response.headers.get("content-type") ?? "")) {
                throw new Error("User detail is unavailable.");
            }
            stage = "body";
            const body = await scope.run((() => response.json()));
            const username = typeof body?.username === "string" ? body.username.trim() : "";
            return USERNAME_PATTERN.test(username) ? username : "";
        } catch (error) {
            reportSafely(reportError, {
                operation: "session",
                stage: `user_detail_${stage}`,
                status,
                code: scope?.isTimeout() ? "timeout" : "user_detail_failed"
            }, error);
            return "";
        } finally {
            cancelResponseBody(response);
            scope?.cleanup();
        }
    };
}

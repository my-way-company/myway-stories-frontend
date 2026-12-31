import { createAsyncScope, createAbortError, DEFAULT_TIMEOUT_MS, validateTimeout } from "./async.js";

import { reportSafely } from "./diagnostics.js";

import { cancelResponseBody, readUnauthorizedHeader } from "./http.js";

const MESSAGE_WRITE_UNCERTAIN = "The result is uncertain. Check the data before trying again.";

const MESSAGE_TIMEOUT = "The service took too long to respond. Try again shortly.";

const MESSAGE_SERVICE_UNAVAILABLE = "The service is unavailable. Try again shortly.";

const MESSAGE_UNEXPECTED_RESPONSE = "The service returned an unexpected response.";

const MESSAGE_REQUEST_PREPARATION = "The service request could not be prepared. Reload and try again.";

const MESSAGE_SESSION_EXPIRED = "Your session has expired. Sign in again and retry.";

const MESSAGE_DENIED = "The service request was denied. Refresh and try again.";

const MESSAGE_NOT_FOUND = "The service is unavailable. Reload and try again.";

const MESSAGE_LIMIT_REACHED = "The service limit has been reached. Delete an item before adding a new one.";

const MESSAGE_TOO_MANY_REQUESTS = "Too many service requests. Try again shortly.";

const MESSAGE_VALIDATION = "Check the fields and try again.";

const PAGE_REQUEST_ID_PATTERN = /^[0-9a-f]{32}$/;

export function createPageRequestId({performanceApi, cryptoApi}) {
    const navigation = performanceApi?.getEntriesByType?.("navigation")?.[0];
    const serverId = navigation?.serverTiming?.find((entry => entry.name === "rid"))?.description;
    if (PAGE_REQUEST_ID_PATTERN.test(serverId ?? "")) return serverId;
    const bytes = cryptoApi.getRandomValues(new Uint8Array(16));
    return Array.from(bytes, (byte => byte.toString(16).padStart(2, "0"))).join("");
}

export class RequestError extends Error {
    constructor(message, {code, stage, status = null, cause} = {}) {
        super(message, cause === undefined ? undefined : {
            cause
        });
        this.name = "RequestError";
        this.code = code;
        this.operation = "request";
        this.stage = stage;
        this.status = status;
    }
}

export class RequestPreparationError extends RequestError {
    constructor(cause) {
        super("The request could not be prepared.", {
            code: "request_preparation",
            stage: "prepare",
            cause
        });
        this.name = "RequestPreparationError";
    }
}

export class RequestTimeoutError extends RequestError {
    constructor(cause, {status = null, stage = "fetch"} = {}) {
        super("Request timed out.", {
            code: "timeout",
            stage,
            status,
            cause
        });
        this.name = "RequestTimeoutError";
    }
}

export class HttpError extends RequestError {
    constructor(status, details = null) {
        super("Request failed.", {
            code: "http",
            stage: "http",
            status
        });
        this.name = "HttpError";
        this.details = details;
    }
}

export class UnauthorizedError extends HttpError {
    constructor() {
        super(401);
        this.name = "UnauthorizedError";
        this.code = "unauthorized";
    }
}

export class ResponseFormatError extends RequestError {
    constructor(status = null, cause) {
        super("The server returned an unexpected response.", {
            code: "response_format",
            stage: "response",
            status,
            cause
        });
        this.name = "ResponseFormatError";
    }
}

export class ResponseBodyError extends ResponseFormatError {
    constructor(status, cause) {
        super(status, cause);
        this.name = "ResponseBodyError";
        this.stage = "body";
    }
}

export class NetworkError extends RequestError {
    constructor(cause) {
        super("The request could not reach the server.", {
            code: "network",
            stage: "network",
            cause
        });
        this.name = "NetworkError";
    }
}

export function createApiUrlPolicy({baseUrl, apiPrefix}) {
    const base = new URL(baseUrl);
    if (![ "http:", "https:" ].includes(base.protocol)) throw new TypeError("An HTTP origin is required.");
    if (!apiPrefix.startsWith("/") || !apiPrefix.endsWith("/")) throw new TypeError("Invalid API prefix.");
    return function validateUrl(value) {
        const url = new URL(value, base);
        const taskPath = url.pathname.slice(apiPrefix.length);
        if (url.origin !== base.origin || url.username || url.password || url.search || url.hash || !url.pathname.startsWith(apiPrefix) || !/^tasks(?:\/[a-zA-Z0-9_-]{1,128})?$/.test(taskPath)) {
            throw new TypeError("The request destination is not allowed.");
        }
        return url.href;
    };
}

const JSON_CONTENT_TYPE = /\bapplication\/(?:[\w.+-]*\+)?json\b/i;

const ERROR_MESSAGE_MAX_LENGTH = 200;

const ERROR_UUID_PATTERN = /^[0-9a-f]{32}$/;

function parseErrorDetails(body) {
    const message = typeof body?.message === "string" ? body.message.trim() : "";
    const uuid = typeof body?.uuid === "string" ? body.uuid : "";
    return {
        message: message.length <= ERROR_MESSAGE_MAX_LENGTH ? message : "",
        uuid: ERROR_UUID_PATTERN.test(uuid) ? uuid : ""
    };
}

function detailsMessage(error, text, {keepText = false} = {}) {
    const serverMessage = error.details?.message || "";
    const message = !serverMessage ? text : keepText ? `${serverMessage} — ${text}` : serverMessage;
    return error.details?.uuid ? `${message} (reference: ${error.details.uuid})` : message;
}

export function errorMessage(error, fallback, {write = false} = {}) {
    if (error?.code === "timeout" || error?.code === "network") {
        return write ? MESSAGE_WRITE_UNCERTAIN : error.code === "timeout" ? MESSAGE_TIMEOUT : MESSAGE_SERVICE_UNAVAILABLE;
    }
    if (error?.code === "response_format") return write ? MESSAGE_WRITE_UNCERTAIN : MESSAGE_UNEXPECTED_RESPONSE;
    if (error?.code === "service_contract") return MESSAGE_UNEXPECTED_RESPONSE;
    if (error?.code === "request_preparation") return MESSAGE_REQUEST_PREPARATION;
    if (error?.code === "unauthorized" || error?.status === 401) return MESSAGE_SESSION_EXPIRED;
    if (error?.status === 403) return detailsMessage(error, MESSAGE_DENIED);
    if (error?.status === 404) return MESSAGE_NOT_FOUND;
    if (error?.status === 409) return detailsMessage(error, MESSAGE_LIMIT_REACHED, {
        keepText: true
    });
    if (error?.status === 429) return detailsMessage(error, MESSAGE_TOO_MANY_REQUESTS);
    if (typeof error?.status === "number" && error.status >= 500) {
        return detailsMessage(error, write ? MESSAGE_WRITE_UNCERTAIN : MESSAGE_SERVICE_UNAVAILABLE, {
            keepText: true
        });
    }
    if (error?.code === "validation") return MESSAGE_VALIDATION;
    return fallback;
}

const REQUEST_METHODS = new Set([ "GET", "HEAD", "OPTIONS", "POST", "PATCH", "DELETE" ]);

const RESERVED_HEADERS = new Set([ "x-csrf-token", "x-page-request-id", "cookie", "authorization" ]);

function prepareCallerHeaders(value) {
    const headers = new Headers(value);
    for (const name of RESERVED_HEADERS) {
        if (headers.has(name)) throw new TypeError("A reserved header cannot be supplied by the caller.");
    }
    return headers;
}

function reportFailure(reportError, pageRequestId, error) {
    reportSafely(reportError, {
        operation: "request",
        stage: error?.stage ?? "unexpected",
        status: error?.status ?? null,
        code: error?.code ?? "unexpected",
        pageRequestId
    }, error);
}

export function createRequester({fetchImpl, resolveUrl, pageRequestId, validateUrl, canMutate = () => true, getHeaders = () => ({}), onUnauthorized = () => {}, reportError = () => {}, defaultTimeoutMs = DEFAULT_TIMEOUT_MS, setTimeoutImpl = setTimeout, clearTimeoutImpl = clearTimeout}) {
    if (typeof resolveUrl !== "function" || typeof validateUrl !== "function") {
        throw new TypeError("A URL resolver and destination policy are required.");
    }
    function prepareRequest(path, options) {
        try {
            if (!options || typeof options !== "object" || Array.isArray(options)) throw new TypeError("Request options must be an object.");
            const {timeoutMs = defaultTimeoutMs, ...fetchOptions} = options;
            validateTimeout(timeoutMs);
            if (typeof fetchImpl !== "function" || typeof getHeaders !== "function" || typeof canMutate !== "function" || typeof onUnauthorized !== "function") throw new TypeError("Invalid request adapter.");
            const method = (options.method ?? "GET").toUpperCase();
            if (!REQUEST_METHODS.has(method)) throw new TypeError("The request method is not allowed.");
            if (![ "GET", "HEAD", "OPTIONS" ].includes(method) && !canMutate()) throw new TypeError("The session must be checked before a write.");
            const url = validateUrl(resolveUrl(path));
            const callerHeaders = prepareCallerHeaders(options.headers);
            for (const [name, value] of new Headers(getHeaders(method))) callerHeaders.set(name, value);
            callerHeaders.set("Content-Type", "application/json");
            callerHeaders.set("X-Page-Request-ID", pageRequestId);
            const headers = Object.fromEntries(callerHeaders);
            fetchOptions.method = method;
            const scope = createAsyncScope({
                signal: options.signal,
                timeoutMs,
                setTimeoutImpl,
                clearTimeoutImpl
            });
            return {
                url,
                headers,
                fetchOptions,
                scope
            };
        } catch (error) {
            throw new RequestPreparationError(error);
        }
    }
    return async function requester(path, options = {}) {
        let scope;
        let response;
        let status = null;
        let stage = "prepare";
        let bodyRead = false;
        try {
            const {url, headers, fetchOptions, scope: requestScope} = prepareRequest(path, options);
            scope = requestScope;
            stage = "fetch";
            try {
                response = await scope.run((() => fetchImpl(url, {
                    ...fetchOptions,
                    credentials: "same-origin",
                    redirect: "error",
                    headers,
                    signal: scope.signal
                })), cancelResponseBody);
            } catch (error) {
                if (scope.signal.aborted) throw createAbortError();
                throw new NetworkError(error);
            }
            stage = "headers";
            try {
                const receivedStatus = response?.status;
                if (!Number.isInteger(receivedStatus) || receivedStatus < 100 || receivedStatus > 599) {
                    throw new TypeError("Invalid response status.");
                }
                status = receivedStatus;
            } catch (error) {
                throw new ResponseFormatError(status, error);
            }
            if (status === 401) {
                stage = "session";
                const reason = readUnauthorizedHeader(response);
                try {
                    await scope.run((() => onUnauthorized(reason)));
                } catch (error) {
                    if (error?.name !== "AbortError" || scope.isTimeout()) {
                        reportSafely(reportError, {
                            operation: "session",
                            stage: "notify",
                            status: 401,
                            code: "unauthorized_handler",
                            pageRequestId
                        }, error);
                    }
                }
                throw new UnauthorizedError;
            }
            try {
                if (typeof response.ok !== "boolean" || typeof response.headers?.get !== "function") {
                    throw new TypeError("Invalid response adapter.");
                }
            } catch (error) {
                throw new ResponseFormatError(status, error);
            }
            if (!response.ok) {
                let details = null;
                try {
                    if (JSON_CONTENT_TYPE.test(response.headers.get("content-type") || "")) {
                        details = parseErrorDetails(await scope.run((() => response.json())));
                        bodyRead = true;
                    }
                } catch {
                    if (scope.signal.aborted && !scope.isTimeout()) throw createAbortError();
                }
                throw new HttpError(status, details);
            }
            if (status === 204 || fetchOptions.method === "HEAD") return null;
            let type;
            try {
                type = response.headers.get("content-type") || "";
            } catch (error) {
                throw new ResponseFormatError(status, error);
            }
            if (!JSON_CONTENT_TYPE.test(type)) throw new ResponseFormatError(status);
            stage = "body";
            try {
                const data = await scope.run((() => response.json()));
                bodyRead = true;
                return data;
            } catch (error) {
                if (scope.signal.aborted) throw createAbortError();
                if (error?.name === "AbortError") throw error;
                throw new ResponseBodyError(status, error);
            }
        } catch (error) {
            const finalError = error?.name === "AbortError" && scope?.isTimeout() ? new RequestTimeoutError(error, {
                status,
                stage
            }) : error;
            if (finalError?.name !== "AbortError") reportFailure(reportError, pageRequestId, finalError);
            throw finalError;
        } finally {
            if (!bodyRead) cancelResponseBody(response);
            scope?.cleanup();
        }
    };
}

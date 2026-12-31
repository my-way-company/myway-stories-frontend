import cryptoModule from "crypto";

const STATE_COOKIE_NAME = "__Host-myway_auth_state";

const SESSION_COOKIE_NAME = "__Host-myway_auth_session";

const CSRF_COOKIE_NAME = "__Host-myway_csrf";

const KEYCLOAK_PATH = "/auth";

const ACCESS_REFRESH_SKEW_SECONDS = 30;

const MAX_SESSION_SECONDS = 36e3;

const DEFAULT_INTROSPECTION_CACHE_SECONDS = 30;

const BEARER_ENABLED = false;

const MAX_RETURN_URI_LENGTH = 2048;

function getConfig(r) {
    const host = r.variables.host;
    if (host !== "example.my-way.company" && host !== "example.my-way.local") {
        return null;
    }
    const hostname = process.env.KEYCLOAK_HOSTNAME;
    const realm = process.env.KEYCLOAK_REALM;
    const site = "example";
    const clientId = "nginx-example";
    const clientSecret = process.env.KEYCLOAK_EXAMPLE_CLIENT_SECRET;
    const introspectionCacheSeconds = Number(process.env.KEYCLOAK_INTROSPECTION_CACHE_SECONDS || DEFAULT_INTROSPECTION_CACHE_SECONDS);
    if (!hostname || !realm || !clientSecret) {
        return null;
    }
    return {
        hostname,
        realm,
        site,
        clientId,
        clientSecret,
        introspectionCacheSeconds
    };
}

function parseBearerAccessToken(r) {
    if (!BEARER_ENABLED) {
        return "";
    }
    const authorization = r.headersIn.Authorization || r.headersIn.authorization || "";
    if (authorization.startsWith("Bearer ")) {
        return authorization.slice(7);
    }
    return "";
}

function parseCookies(r) {
    const raw = r.headersIn.Cookie || r.headersIn.cookie || "";
    const cookies = {};
    const items = raw.split(";");
    for (let i = 0; i < items.length; i++) {
        const item = items[i];
        const separator = item.indexOf("=");
        if (separator <= 0) {
            continue;
        }
        const name = item.slice(0, separator).trim();
        const value = item.slice(separator + 1).trim();
        cookies[name] = value;
    }
    return cookies;
}

function calculateTokenCacheKey(config, token) {
    return `${config.site}:${cryptoModule.createHash("sha256").update(token).digest("base64url")}`;
}

async function requestTokensFromKeycloak(r, config, grant) {
    const body = formEncode(Object.assign({
        client_id: config.clientId,
        client_secret: config.clientSecret
    }, grant));
    const response = await r.subrequest("/__auth/token", {
        args: `realm=${encodeURIComponent(config.realm)}`,
        body,
        method: "POST"
    });
    if (response.status >= 500) {
        throw new Error(`Keycloak token endpoint returned ${response.status}`);
    }
    const json = readJson(response) || {};
    return {
        tokens: response.status === 200 && json.access_token ? json : null,
        status: response.status,
        error: json.error || ""
    };
}

async function requestIntrospectFromKeycloak(r, config, token) {
    const body = formEncode({
        token,
        client_id: config.clientId,
        client_secret: config.clientSecret
    });
    const response = await r.subrequest("/__auth/introspect", {
        args: `realm=${encodeURIComponent(config.realm)}`,
        body,
        method: "POST"
    });
    if (response.status !== 200) {
        throw new Error(`Keycloak introspection endpoint returned ${response.status}`);
    }
    const tokenInfo = readJson(response);
    if (!tokenInfo || typeof tokenInfo.active !== "boolean") {
        throw new Error("Keycloak introspection endpoint returned an invalid body");
    }
    return tokenInfo;
}

function sessionStore() {
    return ngx.shared.auth_sessions;
}

function buildSessionKey(config, sessionId) {
    return `${config.site}:${sessionId}`;
}

function loadSession(config, sessionId) {
    if (!validSessionId(sessionId)) {
        return null;
    }
    const raw = sessionStore().get(buildSessionKey(config, sessionId));
    try {
        return raw ? JSON.parse(raw) : null;
    } catch (_) {
        return null;
    }
}

async function renewSession(r, config, sessionId, session) {
    if (!session.refreshToken || session.refreshExpiresAt <= nowSeconds()) {
        sessionStore().delete(buildSessionKey(config, sessionId));
        return null;
    }
    const result = await requestTokensFromKeycloak(r, config, {
        grant_type: "refresh_token",
        refresh_token: session.refreshToken
    });
    const tokens = result.tokens;
    if (tokens) {
        return saveSession(config, sessionId, tokens, session);
    }
    if (result.status !== 400 || result.error !== "invalid_grant") {
        throw new Error(`Keycloak token endpoint rejected refresh: status=${result.status} error=${result.error}`);
    }
    const current = loadSession(config, sessionId);
    if (current && current.accessToken !== session.accessToken) {
        return current;
    }
    sessionStore().delete(buildSessionKey(config, sessionId));
    return null;
}

function saveSession(config, sessionId, tokens, previous) {
    const now = nowSeconds();
    const accessLifetime = Math.max(60, Math.min(Number(tokens.expires_in) || 300, 3600));
    const refreshLifetime = Math.min(Number(tokens.refresh_expires_in) || 0, MAX_SESSION_SECONDS);
    const session = {
        accessToken: tokens.access_token,
        refreshToken: tokens.refresh_token || (previous ? previous.refreshToken : ""),
        accessExpiresAt: now + accessLifetime,
        refreshExpiresAt: refreshLifetime > 0 ? now + refreshLifetime : previous ? previous.refreshExpiresAt : now + accessLifetime,
        csrfToken: previous ? previous.csrfToken : randomHex64()
    };
    const key = buildSessionKey(config, sessionId);
    const value = JSON.stringify(session);
    if (previous) {
        return sessionStore().replace(key, value) ? session : null;
    }
    sessionStore().set(key, value);
    return session;
}

function introspectionCache() {
    return ngx.shared.auth_introspection;
}

function readCachedIntrospection(key) {
    const raw = introspectionCache().get(key);
    if (!raw) {
        return null;
    }
    try {
        const cached = JSON.parse(raw);
        return cached.cachedUntil > nowSeconds() ? cached : null;
    } catch (_) {
        return null;
    }
}

function saveCacheIntrospection(key, tokenInfo, ttlSeconds) {
    const tokenExpiresAt = Number(tokenInfo.exp) || Infinity;
    const cachedUntil = Math.min(nowSeconds() + ttlSeconds, tokenExpiresAt);
    if (!(cachedUntil > nowSeconds())) {
        return;
    }
    introspectionCache().set(key, JSON.stringify({
        sub: tokenInfo.sub || "",
        email: tokenInfo.email || "",
        username: tokenInfo.preferred_username || tokenInfo.username || "",
        cachedUntil
    }));
}

function responseForCheckIsAllow(r, subject, email, username) {
    r.headersOut["X-Auth-Subject"] = subject || "";
    r.headersOut["X-Auth-Email"] = email || "";
    r.headersOut["X-Auth-User"] = username || "";
    r.return(204);
}

function responseForCheckIsDeny(r, reason) {
    r.headersOut["X-Auth-Reason"] = reason;
    r.return(401);
}

function isNavigationRequest(r) {
    const fetchMode = r.headersIn["Sec-Fetch-Mode"];
    if (fetchMode) {
        return fetchMode === "navigate";
    }
    return (r.headersIn.Accept || "").indexOf("text/html") !== -1;
}

function validSessionId(value) {
    return /^[0-9a-f]{64}$/.test(value || "");
}

function validReturnUri(value) {
    if (!value || !value.startsWith("/") || value.startsWith("//") || value.indexOf("\r") !== -1 || value.indexOf("\n") !== -1) {
        return "/";
    }
    return value;
}

function generateSecureCookie(name, value, maxAge) {
    return `${name}=${value}; Path=/; Max-Age=${maxAge}; Secure; HttpOnly; SameSite=Lax`;
}

function generateCsrfCookie(value, maxAge) {
    return `${CSRF_COOKIE_NAME}=${value}; Path=/; Max-Age=${maxAge}; Secure; SameSite=Lax`;
}

function generateClearCookie(name) {
    return `${name}=; Path=/; Max-Age=0; Secure; HttpOnly; SameSite=Lax`;
}

function formEncode(values) {
    return Object.keys(values).map((key => `${encodeURIComponent(key)}=${encodeURIComponent(values[key])}`)).join("&");
}

function decodeReturnUri(value) {
    try {
        return validReturnUri(decodeURIComponent(value));
    } catch (_) {
        return "/";
    }
}

function keycloakRealmUrl(config, endpoint) {
    return `https://${config.hostname}${KEYCLOAK_PATH}/realms/${encodeURIComponent(config.realm)}/protocol/openid-connect/${endpoint}`;
}

function readJson(response) {
    try {
        return JSON.parse(response.responseText || response.body || "{}");
    } catch (_) {
        return null;
    }
}

function nowSeconds() {
    return Math.floor(Date.now() / 1e3);
}

function randomHex64() {
    return `${crypto.randomUUID()}${crypto.randomUUID()}`.split("-").join("");
}

async function callback(r) {
    const redirectUri = `https://${r.variables.host}/auth/callback`;
    const config = getConfig(r);
    const state = r.args.state;
    const code = r.args.code;
    const stateValue = parseCookies(r)[STATE_COOKIE_NAME] || "";
    const separator = stateValue.indexOf(".");
    if (!config) {
        r.return(503, "Authentication is not configured.");
        return;
    }
    if (!code || !state || separator <= 0) {
        r.return(400, "Invalid authentication response.");
        return;
    }
    const storedState = stateValue.slice(0, separator);
    const returnUri = decodeReturnUri(stateValue.slice(separator + 1));
    if (storedState !== state) {
        r.return(400, "Invalid authentication state.");
        return;
    }
    try {
        const result = await requestTokensFromKeycloak(r, config, {
            grant_type: "authorization_code",
            code,
            redirect_uri: redirectUri
        });
        const tokens = result.tokens;
        if (!tokens) {
            r.warn(`Keycloak authorization-code exchange failed. request_id=${r.variables.request_id} status=${result.status} error=${result.error}`);
            r.return(502, "Authentication failed.");
            return;
        }
        const previousSessionId = parseCookies(r)[SESSION_COOKIE_NAME];
        if (validSessionId(previousSessionId)) {
            sessionStore().delete(buildSessionKey(config, previousSessionId));
        }
        const sessionId = randomHex64();
        const session = saveSession(config, sessionId, tokens, null);
        r.headersOut["Set-Cookie"] = [ generateSecureCookie(SESSION_COOKIE_NAME, sessionId, MAX_SESSION_SECONDS), generateCsrfCookie(session.csrfToken, MAX_SESSION_SECONDS), generateClearCookie(STATE_COOKIE_NAME) ];
        r.headersOut["Cache-Control"] = "no-store";
        r.return(302, returnUri);
    } catch (e) {
        r.warn(`Keycloak authorization-code exchange is unavailable. request_id=${r.variables.request_id} error=${e}`);
        r.return(503, "Authentication is temporarily unavailable.");
    }
}

async function check(r) {
    const config = getConfig(r);
    const bearerToken = parseBearerAccessToken(r);
    const sessionId = bearerToken ? "" : parseCookies(r)[SESSION_COOKIE_NAME] || "";
    let session = config && sessionId ? loadSession(config, sessionId) : null;
    if (!config) {
        r.return(503);
        return;
    }
    if (!bearerToken && !session) {
        responseForCheckIsDeny(r, "session_missing");
        return;
    }
    try {
        let renewed = false;
        if (session && session.accessExpiresAt - ACCESS_REFRESH_SKEW_SECONDS <= nowSeconds()) {
            session = await renewSession(r, config, sessionId, session);
            renewed = true;
        }
        if (!bearerToken && !session) {
            responseForCheckIsDeny(r, "session_expired");
            return;
        }
        let checkedToken = bearerToken || session.accessToken;
        const cached = readCachedIntrospection(calculateTokenCacheKey(config, checkedToken));
        if (cached) {
            responseForCheckIsAllow(r, cached.sub, cached.email, cached.username);
            return;
        }
        let tokenInfo = await requestIntrospectFromKeycloak(r, config, checkedToken);
        if ((!tokenInfo || tokenInfo.active !== true) && session && !renewed) {
            session = await renewSession(r, config, sessionId, session);
            checkedToken = session ? session.accessToken : "";
            tokenInfo = session ? await requestIntrospectFromKeycloak(r, config, checkedToken) : null;
        }
        if (!tokenInfo || tokenInfo.active !== true) {
            responseForCheckIsDeny(r, !bearerToken && !session ? "session_expired" : "token_rejected");
            return;
        }
        if (tokenInfo.azp !== config.clientId) {
            r.warn(`Access token rejected: not issued for the configured client (azp). request_id=${r.variables.request_id}`);
            responseForCheckIsDeny(r, "token_rejected");
            return;
        }
        saveCacheIntrospection(calculateTokenCacheKey(config, checkedToken), tokenInfo, config.introspectionCacheSeconds);
        responseForCheckIsAllow(r, tokenInfo.sub, tokenInfo.email, tokenInfo.preferred_username || tokenInfo.username);
    } catch (e) {
        r.warn(`Keycloak introspection or token refresh is unavailable. request_id=${r.variables.request_id} error=${e}`);
        r.return(503);
    }
}

function login(r) {
    const config = getConfig(r);
    if (!config) {
        r.return(503, "Authentication is not configured.");
        return;
    }
    if (!isNavigationRequest(r)) {
        responseForUnauthorized(r);
        return;
    }
    const state = crypto.randomUUID();
    const returnUri = validReturnUri(r.variables.request_uri);
    const encodedReturnUri = encodeURIComponent(returnUri);
    const stateValue = `${state}.${encodedReturnUri.length <= MAX_RETURN_URI_LENGTH ? encodedReturnUri : encodeURIComponent("/")}`;
    const redirectUri = `https://${r.variables.host}/auth/callback`;
    const query = formEncode({
        response_type: "code",
        client_id: config.clientId,
        redirect_uri: redirectUri,
        scope: "openid profile email",
        state
    });
    r.headersOut["Set-Cookie"] = generateSecureCookie(STATE_COOKIE_NAME, stateValue, 300);
    r.return(302, `${keycloakRealmUrl(config, "auth")}?${query}`);
}

function logout(r) {
    r.headersOut["Cache-Control"] = "no-store";
    r.headersOut["Content-Type"] = "application/json";
    if (r.method !== "POST") {
        r.headersOut.Allow = "POST";
        r.return(405, '{"error":"method_not_allowed"}');
        return;
    }
    const config = getConfig(r);
    if (!config) {
        r.return(503, '{"error":"unavailable"}');
        return;
    }
    const session = loadSession(config, parseCookies(r)[SESSION_COOKIE_NAME]);
    if (!session) {
        r.return(401, '{"error":"unauthorized"}');
        return;
    }
    if (validateCsrf(r) !== "1") {
        r.return(403, '{"error":"forbidden"}');
        return;
    }
    const sessionId = parseCookies(r)[SESSION_COOKIE_NAME];
    if (config && validSessionId(sessionId)) {
        sessionStore().delete(buildSessionKey(config, sessionId));
    }
    r.headersOut["Set-Cookie"] = [ generateClearCookie(STATE_COOKIE_NAME), generateClearCookie(SESSION_COOKIE_NAME), generateClearCookie(CSRF_COOKIE_NAME) ];
    r.headersOut["Cache-Control"] = "no-store";
    const postLogoutUri = `https://${r.variables.host}/stories/story-02/`;
    const query = formEncode({
        client_id: config.clientId,
        post_logout_redirect_uri: postLogoutUri
    });
    r.return(200, JSON.stringify({
        redirect: `${keycloakRealmUrl(config, "logout")}?${query}`
    }));
}

function userDetail(r) {
    r.headersOut["Cache-Control"] = "no-store";
    r.headersOut["Content-Type"] = "application/json";
    if (r.method !== "GET") {
        r.headersOut.Allow = "GET";
        r.return(405, '{"error":"method_not_allowed"}');
        return;
    }
    r.return(200, JSON.stringify({
        username: r.variables.auth_user || ""
    }));
}

function responseForUnauthorized(r) {
    r.headersOut["WWW-Authenticate"] = 'Bearer realm="myway"';
    r.headersOut["Cache-Control"] = "no-store";
    r.headersOut["Content-Type"] = "application/json";
    const reason = r.variables.auth_reason || "";
    if ([ "session_missing", "session_expired", "token_rejected" ].indexOf(reason) !== -1) {
        r.headersOut["X-Auth-Reason"] = reason;
    }
    r.return(401, JSON.stringify(reason ? {
        error: "unauthorized",
        reason
    } : {
        error: "unauthorized"
    }));
}

function validateCsrf(r) {
    if (r.method === "GET" || r.method === "HEAD" || r.method === "OPTIONS") {
        return "1";
    }
    const origin = r.headersIn.Origin || "";
    const expectedOrigin = `https://${(r.variables.http_host || r.variables.host).toLowerCase().replace(/:443$/, "")}`;
    if (r.headersIn["Sec-Fetch-Site"] === "cross-site" || origin && origin !== expectedOrigin) {
        return "0";
    }
    if (parseBearerAccessToken(r)) {
        return "1";
    }
    const config = getConfig(r);
    const session = config ? loadSession(config, parseCookies(r)[SESSION_COOKIE_NAME]) : null;
    if (!session) {
        return "1";
    }
    const headerToken = r.headersIn["X-CSRF-Token"] || "";
    return headerToken !== "" && headerToken === session.csrfToken ? "1" : "0";
}

function protectedHeaders(r) {
    r.headersOut["Cache-Control"] = "no-store";
    r.headersOut.Pragma = "no-cache";
    delete r.headersOut.Expires;
}

export default {
    callback,
    check,
    login,
    logout,
    responseForUnauthorized,
    validateCsrf,
    protectedHeaders,
    userDetail
};

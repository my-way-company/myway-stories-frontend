import { test, expect, openTasks, navigate } from "../fixtures.js";

test("the requester releases its timer and abort listener on every outcome", (async ({page}) => {
    await page.goto("./#/home");
    const result = await page.evaluate((async () => {
        const {createRequester} = await import("./assets/js/requester.js");
        const timers = [];
        const setTimeoutImpl = callback => {
            const timer = {
                callback,
                cleared: false
            };
            timers.push(timer);
            return timer;
        };
        const clearTimeoutImpl = timer => {
            if (timer) timer.cleared = true;
        };
        const listeners = new Set;
        const signal = {
            aborted: false,
            addEventListener: (_type, listener) => listeners.add(listener),
            removeEventListener: (_type, listener) => listeners.delete(listener)
        };
        const json = (status, body) => ({
            status,
            ok: status >= 200 && status < 300,
            headers: {
                get: () => "application/json"
            },
            json: async () => body,
            body: {
                cancel: async () => {}
            }
        });
        const hanging = (_url, options) => new Promise(((_resolve, reject) => {
            options.signal.addEventListener("abort", (() => reject(new DOMException("Aborted", "AbortError"))));
        }));
        const outcomes = {};
        async function run(name, fetchImpl, interrupt) {
            const request = createRequester({
                fetchImpl,
                resolveUrl: path => path,
                validateUrl: url => url,
                pageRequestId: "0123456789abcdef0123456789abcdef",
                setTimeoutImpl,
                clearTimeoutImpl
            });
            const pending = request("/tasks", {
                signal
            });
            interrupt?.();
            try {
                await pending;
                outcomes[name] = "ok";
            } catch (error) {
                outcomes[name] = error.code ?? error.name;
            }
        }
        await run("success", (async () => json(200, [])));
        await run("http", (async () => json(503, {})));
        await run("network", (async () => {
            throw new TypeError("Failed to fetch");
        }));
        await run("timeout", hanging, (() => timers.at(-1).callback()));
        await run("abort", hanging, (() => [ ...listeners ].forEach((listener => listener()))));
        return {
            outcomes,
            activeTimers: timers.filter((timer => !timer.cleared)).length,
            listeners: listeners.size
        };
    }));
    expect(result).toEqual({
        outcomes: {
            success: "ok",
            http: "http",
            network: "network",
            timeout: "timeout",
            abort: "AbortError"
        },
        activeTimers: 0,
        listeners: 0
    });
}));

test("navigating back and forth keeps exactly one page mounted", (async ({page, api}) => {
    await openTasks(page);
    for (let round = 0; round < 10; round++) {
        await navigate(page, "home");
        await navigate(page, "tasks");
    }
    await expect(page.locator("#page-root > [x-data]")).toHaveCount(1);
}));

test("the Alpine registry does not keep the last page instance", (async ({page, api}) => {
    await openTasks(page);
    await navigate(page, "home");
    const keys = await page.evaluate((async () => {
        const {default: Alpine} = await import("./assets/js/vendor/alpinejs@3.x.x/dist/module.esm.min.js");
        const probe = document.createElement("div");
        probe.setAttribute("x-data", "tasksPage");
        Alpine.mutateDom((() => document.body.append(probe)));
        try {
            Alpine.initTree(probe);
            return Object.keys(Alpine.$data(probe));
        } finally {
            Alpine.destroyTree(probe);
            Alpine.mutateDom((() => probe.remove()));
        }
    }));
    expect(keys).toEqual([]);
}));

test("a destroyed shell no longer reacts to navigation", (async ({page, api}) => {
    await openTasks(page);
    const childCount = await page.evaluate((async () => {
        const {default: Alpine} = await import("./assets/js/vendor/alpinejs@3.x.x/dist/module.esm.min.js");
        const app = Alpine.$data(document.querySelector('[x-data="app"]'));
        app.destroy();
        app.destroy();
        window.location.hash = "#/home";
        await new Promise(requestAnimationFrame);
        return document.getElementById("page-root").childElementCount;
    }));
    expect(childCount).toBe(0);
}));

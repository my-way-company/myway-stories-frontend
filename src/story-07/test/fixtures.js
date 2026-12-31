import { test as base, expect } from "@playwright/test";

export { expect };

export const TASK_API = /\/api\/v1\/tasks(?:\/[^/?#]+)?(?:\?.*)?$/;

export function backendError(status, message, uuid) {
    return {
        status,
        json: {
            timestamp: (new Date).toISOString(),
            message,
            uuid,
            data: null
        }
    };
}

export function createTasks(count = 6) {
    return Array.from({
        length: count
    }, ((_, index) => ({
        id: index + 1,
        title: index === 0 ? "Write the first browser test" : `Task ${index + 1}`,
        description: "Served by the mocked task API.",
        area: "General",
        areaTone: "violet",
        nextStep: `Step ${index + 1}`,
        completed: false
    })));
}

function createTaskApi() {
    return {
        tasks: createTasks(),
        reads: 0,
        writes: [],
        nextRead: null,
        nextWrite: null,
        writeGate: null,
        holdWrites() {
            let release;
            this.writeGate = new Promise((resolve => {
                release = resolve;
            }));
            return () => {
                this.writeGate = null;
                release();
            };
        },
        async handle(route) {
            const request = route.request();
            const method = request.method();
            const {pathname} = new URL(request.url());
            if (method === "GET") {
                this.reads++;
                const override = this.nextRead;
                this.nextRead = null;
                if (override === "abort") return route.abort("failed");
                return route.fulfill(override ?? {
                    json: {
                        items: this.tasks,
                        nextCursor: null
                    }
                });
            }
            this.writes.push(`${method} ${pathname}`);
            if (this.writeGate) await this.writeGate;
            const override = this.nextWrite;
            this.nextWrite = null;
            if (override === "abort") return route.abort("failed");
            if (override) return route.fulfill(override);
            const id = Number(pathname.split("/").pop());
            if (method === "POST") {
                const created = {
                    ...request.postDataJSON(),
                    id: Math.max(0, ...this.tasks.map((task => task.id))) + 1
                };
                this.tasks = [ ...this.tasks, created ];
                return route.fulfill({
                    status: 201,
                    json: {
                        id: created.id
                    }
                });
            }
            if (method === "PATCH") {
                this.tasks = this.tasks.map((task => task.id === id ? {
                    ...task,
                    ...request.postDataJSON()
                } : task));
                return route.fulfill({
                    json: {
                        id
                    }
                });
            }
            if (method === "DELETE") {
                this.tasks = this.tasks.filter((task => task.id !== id));
                return route.fulfill({
                    json: {
                        id
                    }
                });
            }
            return route.fulfill({
                status: 405,
                json: {
                    message: "Method not allowed."
                }
            });
        }
    };
}

export const test = base.extend({
    api: async ({page}, use) => {
        const api = createTaskApi();
        await page.route(TASK_API, (route => api.handle(route)));
        await use(api);
    },
    pageErrors: [ async ({page}, use) => {
        const errors = [];
        page.on("pageerror", (error => errors.push(error.message)));
        await use(errors);
        expect(errors, "uncaught errors in the page").toEqual([]);
    }, {
        auto: true
    } ]
});

export async function openTasks(page) {
    await page.goto("./#/tasks");
    await expect(page.locator(".task-card").first()).toBeVisible();
}

export async function navigate(page, route) {
    await page.evaluate((name => {
        window.location.hash = `#/${name}`;
    }), route);
    await expect(page.locator(`#page-root > [x-data="${route}Page"]`)).toBeAttached();
}

export function firstCard(page) {
    return page.locator(".task-card").first();
}

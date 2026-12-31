import { test, expect, openTasks, firstCard, backendError } from "../fixtures.js";

const REFERENCE = "0123456789abcdef0123456789abcdef";

test("an unexpected API response becomes a load error with a retry", (async ({page, api}) => {
    api.nextRead = {
        json: {
            unexpected: true
        }
    };
    await page.goto("./#/tasks");
    const panel = page.locator('#page-root [role="alert"]');
    await expect(panel).toContainText("Load error");
    await expect(panel).toContainText("The service returned an unexpected response.");
    await panel.getByRole("button", {
        name: "Try again"
    }).click();
    await expect(page.locator(".task-card")).toHaveCount(6);
    expect(api.reads).toBe(2);
}));

test("a failed update shows the server message and unlocks the page", (async ({page, api}) => {
    await openTasks(page);
    api.nextWrite = backendError(503, "Service temporarily unavailable", REFERENCE);
    await firstCard(page).getByRole("button", {
        name: "Mark complete"
    }).click();
    const panel = page.locator('#page-root [role="alert"]');
    await expect(panel).toContainText("Task change");
    await expect(panel).toContainText(`Service temporarily unavailable — The result is uncertain. Check the data before trying again. (reference: ${REFERENCE})`);
    await expect(firstCard(page).getByRole("button", {
        name: "Mark complete"
    })).toBeEnabled();
    await expect(firstCard(page).locator(".task-card__status")).toHaveText("In progress");
}));

test("a save that may or may not have reached the server says so", (async ({page, api}) => {
    await openTasks(page);
    await page.getByRole("button", {
        name: /^New task/
    }).click();
    const dialog = page.getByRole("dialog");
    await dialog.getByLabel("Title").fill("Offline task");
    api.nextWrite = "abort";
    await dialog.getByRole("button", {
        name: "Save task"
    }).click();
    await expect(dialog.getByRole("alert")).toHaveText("The result is uncertain. Check the data before trying again.");
    await expect(dialog.getByRole("button", {
        name: "Save task"
    })).toBeEnabled();
}));

test("a full task list asks the user to delete a task first", (async ({page, api}) => {
    await openTasks(page);
    await page.getByRole("button", {
        name: /^New task/
    }).click();
    const dialog = page.getByRole("dialog");
    await dialog.getByLabel("Title").fill("One task too many");
    api.nextWrite = backendError(409, "Request conflicts with a limit or the current data", REFERENCE);
    await dialog.getByRole("button", {
        name: "Save task"
    }).click();
    await expect(dialog.getByRole("alert")).toHaveText("Request conflicts with a limit or the current data — The service limit has been reached. Delete an item before adding a new one. " + `(reference: ${REFERENCE})`);
}));

const startupFailures = [ [ "the application module throws", "**/assets/js/app.js", 'throw new Error("Simulated module failure");' ], [ "the shell throws while starting", "**/assets/js/router.js", 'export * from "./router.js?original=1"; export function parseRoute() { throw new Error("Simulated shell failure"); }' ] ];

for (const [name, url, body] of startupFailures) {
    test(`a fallback panel appears when ${name}`, (async ({page}) => {
        await page.route(url, (route => route.fulfill({
            contentType: "text/javascript",
            body
        })));
        await page.goto("./");
        await expect(page.locator("#app-bootstrap-error")).toBeVisible();
        await expect(page.locator("[data-bootstrap-message]")).toContainText("could not be started");
        await expect(page.locator(".app-shell")).toBeHidden();
        await expect(page.locator("#page-root")).toBeEmpty();
    }));
}

import { test, expect } from "@playwright/test";

test("a task is created, completed, edited and deleted through the real API", (async ({page}) => {
    const title = `End-to-end task ${Date.now()}`;
    const card = page.locator(".task-card").filter({
        has: page.getByRole("heading", {
            name: title,
            exact: true
        })
    });
    const dialog = page.getByRole("dialog");
    await page.goto("./#/tasks");
    await expect(page.locator(".task-summary")).toBeVisible();
    await page.getByRole("button", {
        name: /^New task/
    }).click();
    await expect(dialog.getByLabel("Title")).toBeFocused();
    await dialog.getByLabel("Title").fill(title);
    await dialog.getByLabel("Next step").fill("Check it in the browser");
    await dialog.getByRole("button", {
        name: "Save task"
    }).click();
    await expect(dialog).toBeHidden();
    await expect(card).toBeVisible();
    await page.reload();
    await expect(card, "the task must survive a reload").toBeVisible();
    await card.getByRole("button", {
        name: "Mark complete"
    }).click();
    await expect(card.locator(".task-card__status")).toHaveText("Complete");
    await card.getByRole("button", {
        name: "Edit"
    }).click();
    await expect(dialog.getByLabel("Title")).toBeFocused();
    await dialog.getByLabel("Next step").fill("Checked end to end");
    await dialog.getByRole("button", {
        name: "Save task"
    }).click();
    await expect(dialog).toBeHidden();
    await expect(card).toContainText("Checked end to end");
    await card.getByRole("button", {
        name: "Edit"
    }).click();
    page.once("dialog", (confirmation => confirmation.accept()));
    await dialog.getByRole("button", {
        name: "Delete"
    }).click();
    await expect(card).toHaveCount(0);
}));

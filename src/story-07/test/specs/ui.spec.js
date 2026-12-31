import { test, expect, openTasks } from "../fixtures.js";

test("tasks come from the API and render as cards and as a paginated table", (async ({page, api}) => {
    await openTasks(page);
    await expect(page.locator(".task-card")).toHaveCount(6);
    await expect(page.locator(".task-summary article").filter({
        hasText: "Persisted records"
    })).toContainText("6");
    await page.getByRole("button", {
        name: "Table",
        exact: true
    }).click();
    await expect(page.locator(".task-table tbody tr")).toHaveCount(5);
    await expect(page.locator(".table-pagination__controls")).toContainText("Page 1 / 2");
    expect(api.reads).toBe(1);
}));

test("changing the sort goes back to the first page", (async ({page, api}) => {
    await openTasks(page);
    await page.getByRole("button", {
        name: "Table",
        exact: true
    }).click();
    await page.getByRole("button", {
        name: "Next page"
    }).click();
    await expect(page.locator(".table-pagination__controls")).toContainText("Page 2 / 2");
    await page.getByRole("button", {
        name: /^Sort by task/
    }).click();
    await expect(page.locator(".table-pagination__controls")).toContainText("Page 1 / 2");
}));

test("search filters the list and marks the match", (async ({page, api}) => {
    await openTasks(page);
    const search = page.getByRole("searchbox", {
        name: "Search tasks"
    });
    await search.fill("first browser");
    await expect(page.locator(".task-card")).toHaveCount(1);
    await expect(page.locator(".task-card mark.highlight")).toHaveText("first browser");
    await page.getByRole("button", {
        name: "Clear task search"
    }).click();
    await expect(page.locator(".task-card")).toHaveCount(6);
}));

test("an empty result explains itself and can be reset", (async ({page, api}) => {
    await openTasks(page);
    await page.getByRole("searchbox", {
        name: "Search tasks"
    }).fill("no such task");
    await expect(page.getByText("No tasks match the current filters.")).toBeVisible();
    await page.getByRole("button", {
        name: "Reset filters"
    }).click();
    await expect(page.locator(".task-card")).toHaveCount(6);
}));

test("task text is rendered as text, never as HTML", (async ({page, api}) => {
    const title = '<img src="x" onerror="window.injected = true">';
    api.tasks[0] = {
        ...api.tasks[0],
        title
    };
    await openTasks(page);
    await expect(page.locator(".task-card h3").first()).toHaveText(title);
    await expect(page.locator(".task-card img")).toHaveCount(0);
    expect(await page.evaluate((() => window.injected))).toBeUndefined();
}));

for (const route of [ "no-such-page", "constructor" ]) {
    test(`#/${route} shows the not-found panel`, (async ({page}) => {
        await page.goto(`./#/${route}`);
        await expect(page.getByText("This story page does not exist.")).toBeVisible();
    }));
}

test("the derived-data cache recomputes only the step whose input changed", (async ({page, api}) => {
    await openTasks(page);
    await page.getByRole("button", {
        name: "Table",
        exact: true
    }).click();
    const recomputes = () => page.locator(".cache-panel__value").evaluateAll((values => values.map((value => Number(value.querySelector("span").textContent)))));
    const afterReset = async action => {
        await page.getByRole("button", {
            name: "Reset counters"
        }).click();
        await expect.poll(recomputes).toEqual([ 0, 0, 0 ]);
        await action();
    };
    await afterReset((() => page.getByRole("button", {
        name: "Next page"
    }).click()));
    await expect.poll(recomputes).toEqual([ 0, 0, 1 ]);
    await afterReset((() => page.getByRole("button", {
        name: /^Sort by task/
    }).click()));
    await expect.poll(recomputes).toEqual([ 0, 1, 1 ]);
    await afterReset((() => page.getByRole("searchbox", {
        name: "Search tasks"
    }).fill("Step 3")));
    await expect.poll(recomputes).toEqual([ 1, 1, 1 ]);
}));

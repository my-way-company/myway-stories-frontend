import { test, expect, openTasks, navigate, firstCard } from "../fixtures.js";

test('a double click on "Mark complete" sends one update', (async ({page, api}) => {
    await openTasks(page);
    const release = api.holdWrites();
    await firstCard(page).getByRole("button", {
        name: "Mark complete"
    }).evaluate((button => {
        button.click();
        button.click();
    }));
    await expect.poll((() => api.writes.length)).toBe(1);
    release();
    await expect(firstCard(page).locator(".task-card__status")).toHaveText("Complete");
    expect(api.writes).toEqual([ "PATCH /api/v1/tasks/1" ]);
}));

test("leaving the page during an update keeps writes and reads in order", (async ({page, api}) => {
    await openTasks(page);
    const release = api.holdWrites();
    await firstCard(page).getByRole("button", {
        name: "Mark complete"
    }).click();
    await expect.poll((() => api.writes.length)).toBe(1);
    const readsBeforeReturn = api.reads;
    await navigate(page, "home");
    await navigate(page, "tasks");
    await expect(page.getByText("Loading tasks")).toBeVisible();
    expect(api.reads, "the list must wait for the pending update").toBe(readsBeforeReturn);
    release();
    await expect(firstCard(page).locator(".task-card__status")).toHaveText("Complete");
    expect(api.reads).toBe(readsBeforeReturn + 1);
    expect(api.writes).toHaveLength(1);
}));

test("a slow first page does not block navigation", (async ({page}) => {
    let releaseFragment;
    const fragmentGate = new Promise((resolve => {
        releaseFragment = resolve;
    }));
    await page.route("**/pages/tasks/tasks.html", (async route => {
        await fragmentGate;
        await route.continue().catch((() => {}));
    }), {
        times: 1
    });
    await page.goto("./#/tasks", {
        waitUntil: "domcontentloaded"
    });
    await expect(page.locator(".page-loading").getByText("Loading page")).toBeVisible();
    await navigate(page, "home");
    releaseFragment();
    await page.evaluate((() => new Promise((resolve => requestAnimationFrame((() => requestAnimationFrame(resolve)))))));
    await expect(page.locator("#page-root > [x-data]")).toHaveAttribute("x-data", "homePage");
    await expect(page.locator("#page-root > [x-data]")).toHaveCount(1);
}));

test("an old save does not close the dialog the user opened after it", (async ({page}) => {
    await page.goto("./#/home");
    const result = await page.evaluate((async () => {
        const {createTasksPage} = await import("./pages/tasks/tasks.js");
        let releaseCreate;
        let notifyCreateStarted;
        const createStarted = new Promise((resolve => {
            notifyCreateStarted = resolve;
        }));
        const tasksPage = createTasksPage({
            request: async (_path, {method = "GET"} = {}) => {
                if (method === "GET") return [];
                notifyCreateStarted();
                await new Promise((resolve => {
                    releaseCreate = resolve;
                }));
                return {
                    id: 1
                };
            }
        });
        tasksPage.taskDialog.open();
        tasksPage.taskDialog.data.title = "First task";
        const save = tasksPage.onBtnSaveTask();
        await createStarted;
        tasksPage.taskDialog.onBtnClose();
        tasksPage.taskDialog.open();
        tasksPage.taskDialog.data.title = "Second task";
        releaseCreate();
        await save;
        return {
            dialogOpen: tasksPage.taskDialog.isOpen,
            formTitle: tasksPage.taskDialog.data.title,
            mutationPending: tasksPage.mutationPending,
            saving: tasksPage.taskDialog.saving
        };
    }));
    expect(result).toEqual({
        dialogOpen: true,
        formTitle: "Second task",
        mutationPending: false,
        saving: false
    });
}));

test("an update that finishes after the page is gone changes nothing", (async ({page}) => {
    await page.goto("./#/home");
    const result = await page.evaluate((async () => {
        const {createTasksPage} = await import("./pages/tasks/tasks.js");
        let releaseWrite;
        let notifyWriteStarted;
        let reads = 0;
        const writeStarted = new Promise((resolve => {
            notifyWriteStarted = resolve;
        }));
        const tasksPage = createTasksPage({
            request: async (_path, {method = "GET"} = {}) => {
                if (method === "GET") {
                    reads++;
                    return [];
                }
                notifyWriteStarted();
                await new Promise((resolve => {
                    releaseWrite = resolve;
                }));
                return {
                    id: 1
                };
            }
        });
        tasksPage.data = [ {
            id: 1,
            title: "Task",
            description: "",
            area: "General",
            areaTone: "violet",
            nextStep: "",
            completed: false
        } ];
        const update = tasksPage.onBtnToggleTask(1);
        await writeStarted;
        tasksPage.destroy();
        releaseWrite();
        return {
            outcome: await update,
            reads
        };
    }));
    expect(result).toEqual({
        outcome: {
            kind: "stale"
        },
        reads: 0
    });
}));

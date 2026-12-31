import { test, expect } from "../fixtures.js";

test.beforeEach((async ({page}) => {
    await page.goto("./#/home");
    await expect(page.locator('#page-root > [x-data="homePage"]')).toBeAttached();
}));

test("filter, sort and paginate are pure functions with safe edges", (async ({page}) => {
    const result = await page.evaluate((async () => {
        const {matchFilter, sortData, paginateData} = await import("./assets/js/data-state.js");
        const tasks = [ {
            id: 2,
            title: "beta",
            completed: true
        }, {
            id: 1,
            title: "Alpha",
            completed: false
        }, {
            id: 3,
            title: "Task 10",
            completed: false
        }, {
            id: 4,
            title: "Task 9",
            completed: false
        } ];
        return {
            active: tasks.filter((task => matchFilter(task, {
                name: "completed",
                type: "boolean",
                value: false
            }))).map((task => task.id)),
            contains: tasks.filter((task => matchFilter(task, {
                name: "title",
                type: "string",
                operator: "contains",
                value: "TASK"
            }))).map((task => task.id)),
            emptyValueKeepsAll: tasks.every((task => matchFilter(task, {
                name: "title",
                type: "string",
                operator: "contains",
                value: ""
            }))),
            sorted: sortData(tasks, "title", "asc").map((task => task.title)),
            lastPage: paginateData(tasks, 99, 3).map((task => task.id)),
            invalidPage: paginateData(tasks, "x", 3).map((task => task.id)),
            inputUnchanged: tasks.map((task => task.id))
        };
    }));
    expect(result).toEqual({
        active: [ 1, 3, 4 ],
        contains: [ 3, 4 ],
        emptyValueKeepsAll: true,
        sorted: [ "Alpha", "beta", "Task 9", "Task 10" ],
        lastPage: [ 4 ],
        invalidPage: [ 2, 1, 3 ],
        inputUnchanged: [ 2, 1, 3, 4 ]
    });
}));

test("the task form and the API response share one validated shape", (async ({page}) => {
    const result = await page.evaluate((async () => {
        const {emptyForm, formToPayload, parseTasks} = await import("./pages/tasks/tasks.logic.js");
        const codeOf = action => {
            try {
                action();
                return "accepted";
            } catch (error) {
                return error.code;
            }
        };
        const task = (overrides = {}) => ({
            id: 1,
            title: "Task",
            description: "",
            area: "General",
            areaTone: "violet",
            nextStep: "",
            completed: false,
            ...overrides
        });
        return {
            payload: formToPayload({
                ...emptyForm(),
                title: "  Ship it  ",
                area: ""
            }),
            emptyTitle: codeOf((() => formToPayload(emptyForm()))),
            notAnObject: codeOf((() => formToPayload(null))),
            freshForms: emptyForm() !== emptyForm(),
            longestFields: codeOf((() => parseTasks([ task({
                title: "a".repeat(120),
                description: "b".repeat(500),
                area: "c".repeat(40),
                nextStep: "d".repeat(120)
            }) ]))),
            titleTooLong: codeOf((() => parseTasks([ task({
                title: "a".repeat(121)
            }) ]))),
            duplicateId: codeOf((() => parseTasks([ task(), task() ]))),
            unknownTone: codeOf((() => parseTasks([ task({
                areaTone: "black"
            }) ]))),
            itemsEnvelope: parseTasks({
                items: [ task({
                    id: "abc"
                }) ]
            }).map((item => item.id)),
            wrongShape: codeOf((() => parseTasks({
                invalid: true
            })))
        };
    }));
    expect(result).toEqual({
        payload: {
            title: "Ship it",
            description: "",
            area: "General",
            areaTone: "violet",
            nextStep: "",
            completed: false
        },
        emptyTitle: "validation",
        notAnObject: "validation",
        freshForms: true,
        longestFields: "accepted",
        titleTooLong: "service_contract",
        duplicateId: "service_contract",
        unknownTone: "service_contract",
        itemsEnvelope: [ "abc" ],
        wrongShape: "service_contract"
    });
}));

test("the area colour combobox works from the keyboard", (async ({page}) => {
    const result = await page.evaluate((async () => {
        const {createComboboxState} = await import("./assets/js/combobox-state.js");
        const combo = createComboboxState("tone", "label", "asc", true, {
            data: [ {
                id: "b",
                label: "Beta"
            }, {
                id: "a",
                label: "Alpha"
            } ],
            value: "b"
        });
        const initialText = combo.inputText;
        combo.onKeydownArrowDown();
        const opened = {
            isOpen: combo.isOpen,
            activeOptionId: combo.activeOptionId
        };
        combo.onKeydownEnter();
        const keyboardValue = combo.value;
        combo.onInputQuery("beta");
        combo.onBtnClose();
        const typedValue = combo.value;
        combo.onInputQuery("unknown");
        const menuVisibleWithoutMatches = combo.isMenuVisible;
        combo.onBtnClose();
        const valueAfterUnknown = combo.value;
        let stoppedEvents = 0;
        combo.onBtnOpen();
        combo.onKeydownEscape({
            stopPropagation: () => {
                stoppedEvents++;
            }
        });
        combo.onKeydownEscape({
            stopPropagation: () => {
                stoppedEvents++;
            }
        });
        return {
            initialText,
            opened,
            keyboardValue,
            typedValue,
            menuVisibleWithoutMatches,
            valueAfterUnknown,
            stoppedEvents,
            isOpen: combo.isOpen
        };
    }));
    expect(result).toEqual({
        initialText: "Beta",
        opened: {
            isOpen: true,
            activeOptionId: "tone-opt-a"
        },
        keyboardValue: "a",
        typedValue: "b",
        menuVisibleWithoutMatches: false,
        valueAfterUnknown: "b",
        stoppedEvents: 1,
        isOpen: false
    });
}));

test("notifications close after five seconds unless told otherwise", (async ({page}) => {
    const delays = await page.evaluate((async () => {
        const {createToastStore} = await import("./assets/js/toast.js");
        const scheduled = [];
        const store = createToastStore({
            setTimeoutImpl: (_callback, delay) => scheduled.push(delay),
            clearTimeoutImpl: () => {}
        });
        store.show("Saved.");
        store.show("Saved quickly.", {
            durationMs: 1e3
        });
        return scheduled;
    }));
    expect(delays).toEqual([ 5e3, 1e3 ]);
}));

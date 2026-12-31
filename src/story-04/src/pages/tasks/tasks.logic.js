export const AREA_TONE_OPTIONS = [ {
    id: "violet",
    label: "Violet"
}, {
    id: "blue",
    label: "Blue"
}, {
    id: "orange",
    label: "Orange"
}, {
    id: "green",
    label: "Green"
}, {
    id: "rose",
    label: "Rose"
} ];

const areaTones = new Set(AREA_TONE_OPTIONS.map((option => option.id)));

export function emptyForm() {
    return {
        title: "",
        description: "",
        area: "",
        areaTone: "violet",
        nextStep: "",
        completed: false
    };
}

export function taskToForm(task) {
    return {
        title: task.title,
        description: task.description,
        area: task.area,
        areaTone: task.areaTone,
        nextStep: task.nextStep,
        completed: task.completed
    };
}

function validationError() {
    const error = new Error("Check the task fields and try again.");
    error.name = "ValidationError";
    error.code = "validation";
    error.operation = "task_validation";
    return error;
}

export function formToPayload(form) {
    if (!form || typeof form !== "object" || Array.isArray(form)) throw validationError();
    const title = typeof form.title === "string" ? form.title.trim() : "";
    const description = typeof form.description === "string" ? form.description.trim() : "";
    const area = typeof form.area === "string" ? form.area.trim() : "";
    const nextStep = typeof form.nextStep === "string" ? form.nextStep.trim() : "";
    if (!title || title.length > 120 || description.length > 500 || area.length > 40 || nextStep.length > 120 || !areaTones.has(form.areaTone) || typeof form.completed !== "boolean") {
        throw validationError();
    }
    return {
        title,
        description,
        area: area || "General",
        areaTone: form.areaTone,
        nextStep,
        completed: form.completed
    };
}

export function isValidTaskId(id) {
    return Number.isSafeInteger(id) && id > 0 || typeof id === "string" && /^[a-zA-Z0-9_-]{1,128}$/.test(id);
}

function taskContractError() {
    const error = new Error("The task API returned an unexpected response.");
    error.name = "TaskContractError";
    error.code = "service_contract";
    error.operation = "task_parse";
    return error;
}

export function parseWriteResult(payload, {allowMissing = false} = {}) {
    if (allowMissing && payload === null || isValidTaskId(payload?.id)) return payload;
    const error = taskContractError();
    error.code = "response_format";
    error.operation = "task_write";
    throw error;
}

export function parseTasks(payload) {
    const tasks = Array.isArray(payload) ? payload : payload?.items;
    if (!Array.isArray(tasks)) throw taskContractError();
    const ids = new Set;
    return tasks.map((task => {
        if (!task || typeof task !== "object" || Array.isArray(task) || !isValidTaskId(task.id) || typeof task.title !== "string" || !task.title.trim() || typeof task.completed !== "boolean") {
            throw taskContractError();
        }
        const description = task.description ?? "";
        const area = task.area ?? "General";
        const nextStep = task.nextStep ?? "";
        const areaTone = task.areaTone ?? "violet";
        if (typeof description !== "string" || typeof area !== "string" || typeof nextStep !== "string" || task.title.length > 120 || description.length > 500 || area.length > 40 || nextStep.length > 120 || [ task.title, description, area, nextStep ].some((value => value.includes("\0"))) || !areaTones.has(areaTone) || ids.has(String(task.id))) {
            throw taskContractError();
        }
        ids.add(String(task.id));
        return {
            id: task.id,
            title: task.title,
            description,
            area,
            areaTone,
            nextStep,
            completed: task.completed
        };
    }));
}

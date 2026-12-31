import { isValidTaskId, parseTasks, parseWriteResult } from "./tasks.logic.js";

const tasksPath = "tasks";

function taskPath(id, basePath) {
    if (!isValidTaskId(id)) throw new TypeError("Invalid task ID.");
    return `${basePath}/${encodeURIComponent(String(id))}`;
}

export function createTasksApi(request, {basePath = tasksPath} = {}) {
    const pendingWrites = new Set;
    function trackWrite(promise) {
        const settled = promise.then((() => {}), (() => {}));
        pendingWrites.add(settled);
        void settled.then((() => pendingWrites.delete(settled)));
        return promise;
    }
    async function write(path, options, expected) {
        return parseWriteResult(await request(path, options), expected);
    }
    function abortError() {
        const error = new Error("Task load aborted.");
        error.name = "AbortError";
        return error;
    }
    async function waitForWrites(signal) {
        while (pendingWrites.size) {
            if (signal?.aborted) throw abortError();
            const settled = Promise.all([ ...pendingWrites ]);
            if (!signal) {
                await settled;
                continue;
            }
            let rejectAbort;
            const aborted = new Promise(((_, reject) => {
                rejectAbort = reject;
            }));
            const onAbort = () => rejectAbort(abortError());
            signal.addEventListener("abort", onAbort, {
                once: true
            });
            if (signal.aborted) onAbort();
            try {
                await Promise.race([ settled, aborted ]);
            } finally {
                signal.removeEventListener("abort", onAbort);
            }
        }
        if (signal?.aborted) throw abortError();
    }
    return {
        async list(options = {}) {
            await waitForWrites(options.signal);
            return parseTasks(await request(basePath, {
                signal: options.signal
            }));
        },
        create(data, options = {}) {
            return trackWrite(write(basePath, {
                method: "POST",
                body: JSON.stringify(data),
                signal: options.signal
            }));
        },
        update(id, data, options = {}) {
            return trackWrite(write(taskPath(id, basePath), {
                method: "PATCH",
                body: JSON.stringify(data),
                signal: options.signal
            }, {
                allowMissing: true
            }));
        },
        remove(id, options = {}) {
            return trackWrite(write(taskPath(id, basePath), {
                method: "DELETE",
                signal: options.signal
            }, {
                allowMissing: true
            }));
        }
    };
}

import { trapFocusKeydown } from "./utils.js";

export function createDialogState(createBlankModel, overrides = {}) {
    const state = {
        isOpen: false,
        data: createBlankModel(),
        error: "",
        saving: false,
        version: 0,
        trapFocusKeydown,
        open(item = null) {
            this.version++;
            this.data = item ? {
                ...item
            } : createBlankModel();
            this.error = "";
            this.saving = false;
            this.isOpen = true;
        },
        onBtnClose() {
            this.version++;
            this.isOpen = false;
            this.error = "";
        }
    };
    Object.defineProperties(state, Object.getOwnPropertyDescriptors(overrides));
    return state;
}

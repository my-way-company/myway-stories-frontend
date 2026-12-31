export function createHomePage() {
    return {
        showArchitecture: false,
        onBtnToggleArchitecture() {
            this.showArchitecture = !this.showArchitecture;
        }
    };
}

export const page = Object.freeze({
    component: "homePage",
    create: createHomePage
});

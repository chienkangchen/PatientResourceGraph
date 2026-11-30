/*
 * 主畫面切換：Overview / Graph（Timeline 於 P1 加入）
 */

const APP_VIEWS = ["overview", "graph"];
let activeView = "overview";

function switchView(viewId) {
    if (!APP_VIEWS.includes(viewId)) {
        return;
    }
    activeView = viewId;

    document.querySelectorAll("[data-view-tab]").forEach((tab) => {
        const isActive = tab.dataset.viewTab === viewId;
        tab.classList.toggle("active", isActive);
        tab.setAttribute("aria-selected", String(isActive));
        tab.tabIndex = isActive ? 0 : -1;
    });
    document.querySelectorAll("[data-view-panel]").forEach((panel) => {
        panel.hidden = panel.dataset.viewPanel !== viewId;
    });

    // vis-network 在隱藏容器中建立時尺寸為 0，切回 Graph 時需重新計算
    if (viewId === "graph" && typeof network !== "undefined" && network) {
        requestAnimationFrame(() => {
            network.setSize("100%", "100%");
            network.redraw();
            network.fit({ animation: false });
        });
    }
}

function renderLoadStatusChip() {
    const chip = document.getElementById("load-status-chip");
    if (!chip) {
        return;
    }
    if (!loadStatus || !loadStatus.finishedAt) {
        chip.hidden = true;
        return;
    }
    const complete = loadStatus.isComplete;
    chip.hidden = false;
    chip.className = `load-status-chip ${complete ? "ok" : "warn"}`;
    chip.innerHTML = complete
        ? `<i class="fas fa-circle-check" aria-hidden="true"></i> 已載入 ${resourceStore.size} 筆`
        : `<i class="fas fa-triangle-exclamation" aria-hidden="true"></i> 資料可能不完整`;
    chip.title = complete ? "資料已完整載入" : loadStatus.warnings.join("\n");
}

function initViewTabs() {
    const tabs = Array.from(document.querySelectorAll("[data-view-tab]"));
    tabs.forEach((tab, index) => {
        tab.addEventListener("click", () => switchView(tab.dataset.viewTab));
        tab.addEventListener("keydown", (event) => {
            if (event.key !== "ArrowRight" && event.key !== "ArrowLeft") {
                return;
            }
            const next = tabs[(index + (event.key === "ArrowRight" ? 1 : -1) + tabs.length) % tabs.length];
            switchView(next.dataset.viewTab);
            next.focus();
        });
    });

    const chip = document.getElementById("load-status-chip");
    if (chip) {
        chip.addEventListener("click", () => {
            switchView("overview");
            const status = document.getElementById("overview-load-status");
            status && status.scrollIntoView({ behavior: "smooth", block: "nearest" });
        });
    }
    switchView(activeView);
}

initViewTabs();

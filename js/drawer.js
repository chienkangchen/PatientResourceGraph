/*
 * 統一 Resource Detail Drawer
 * 所有畫面請呼叫 openResourceDrawer(key)；References / History 頁籤於後續階段補上
 */

const DRAWER_TABS = [
    { id: "summary", label: "Summary" },
    { id: "json", label: "JSON" }
];

const drawerState = {
    key: null,
    tab: "summary",
    returnFocus: null
};

function getDrawerElements() {
    return {
        drawer: document.getElementById("detail-drawer"),
        kicker: document.getElementById("drawer-kicker"),
        title: document.getElementById("drawer-title"),
        meta: document.getElementById("drawer-meta"),
        actions: document.getElementById("drawer-actions"),
        tabs: document.getElementById("drawer-tabs"),
        body: document.getElementById("drawer-body"),
        close: document.getElementById("drawer-close")
    };
}

function getResourceTitle(resource) {
    if (!resource) {
        return "";
    }
    const cardTitle = typeof getResourceCardTitle === "function" ? getResourceCardTitle(resource) : "";
    if (cardTitle && cardTitle !== resource.id && cardTitle !== resource.resourceType) {
        return cardTitle;
    }
    const display = typeof getResourceDisplay === "function" ? getResourceDisplay(resource) : "";
    return display || resource.id || resource.resourceType;
}

function getResourceTypeLabel(resourceType) {
    const label = typeof RESOURCE_LABELS !== "undefined" ? RESOURCE_LABELS[resourceType] : "";
    return label ? `${label} · ${resourceType}` : resourceType;
}

function openResourceDrawer(key, options = {}) {
    const resource = resourceStore.get(key) || (typeof resourceMap !== "undefined" ? resourceMap.get(key) : null);
    const elements = getDrawerElements();
    if (!resource || !elements.drawer) {
        showToast(`找不到 Resource：${key}`);
        return;
    }

    if (elements.drawer.hidden) {
        drawerState.returnFocus = document.activeElement;
    }
    drawerState.key = key;
    drawerState.tab = options.tab || drawerState.tab || "summary";

    elements.drawer.hidden = false;
    document.body.classList.add("drawer-open");
    renderDrawer();
    elements.close && elements.close.focus({ preventScroll: true });
}

function closeResourceDrawer() {
    const { drawer } = getDrawerElements();
    if (!drawer || drawer.hidden) {
        return;
    }
    drawer.hidden = true;
    document.body.classList.remove("drawer-open");
    drawerState.key = null;
    if (drawerState.returnFocus && document.body.contains(drawerState.returnFocus)) {
        drawerState.returnFocus.focus({ preventScroll: true });
    }
    drawerState.returnFocus = null;
}

function renderDrawer() {
    const elements = getDrawerElements();
    const key = drawerState.key;
    const resource = key ? (resourceStore.get(key) || (typeof resourceMap !== "undefined" ? resourceMap.get(key) : null)) : null;
    if (!resource) {
        return;
    }

    const isContained = key.includes("#");
    const reference = isContained ? `#${resource.id}` : key;
    const date = getClinicalDate(resource);
    const status = typeof getResourceStatus === "function" ? getResourceStatus(resource) : (resource.status || "");
    const category = getCategoryForType(resource.resourceType);

    elements.kicker.innerHTML = `
        <span class="drawer-category" style="--category-color:${category.color}">
            <i class="fas ${category.icon}" aria-hidden="true"></i> ${htmlEscape(category.label)}
        </span>
        <span>${htmlEscape(getResourceTypeLabel(resource.resourceType))}</span>
        ${isContained ? '<span class="drawer-badge">contained</span>' : ""}
    `;
    elements.title.textContent = getResourceTitle(resource);
    elements.meta.innerHTML = [
        date ? `<span><i class="far fa-clock" aria-hidden="true"></i> ${htmlEscape(formatDate(date))}</span>` : "",
        status ? `<span class="drawer-status">${htmlEscape(status)}</span>` : ""
    ].join("");

    const canShowInGraph = !isContained && typeof focusResourceNodeInGraph === "function" && typeof network !== "undefined" && network;
    elements.actions.innerHTML = `
        <button type="button" class="drawer-action" data-copy="${htmlEscape(resource.id || "")}" data-copy-label="Resource ID">
            <i class="far fa-copy" aria-hidden="true"></i> ID：<code>${htmlEscape(resource.id || "-")}</code>
        </button>
        <button type="button" class="drawer-action" data-copy="${htmlEscape(reference)}" data-copy-label="Reference">
            <i class="fas fa-link" aria-hidden="true"></i> <code>${htmlEscape(reference)}</code>
        </button>
        ${canShowInGraph ? `
            <button type="button" class="drawer-action" data-drawer-graph="${htmlEscape(key)}">
                <i class="fas fa-diagram-project" aria-hidden="true"></i> 在關聯圖中查看
            </button>` : ""}
    `;

    elements.tabs.innerHTML = DRAWER_TABS.map((tab) => `
        <button type="button" role="tab" class="drawer-tab${tab.id === drawerState.tab ? " active" : ""}"
            id="drawer-tab-${tab.id}" aria-selected="${tab.id === drawerState.tab}" aria-controls="drawer-body"
            data-drawer-tab="${tab.id}">${tab.label}</button>
    `).join("");

    elements.body.setAttribute("aria-labelledby", `drawer-tab-${drawerState.tab}`);
    elements.body.innerHTML = drawerState.tab === "json"
        ? buildDrawerJson(resource)
        : buildDrawerSummary(resource);
    elements.body.scrollTop = 0;
}

function buildDrawerSummary(resource) {
    let rowsHtml = "";
    try {
        rowsHtml = buildResourceSummary(resource);
    } catch (error) {
        console.error("buildResourceSummary 失敗:", error);
    }
    return `<div class="detail-summary drawer-summary">${rowsHtml || '<div class="empty-state">沒有可顯示的摘要欄位</div>'}</div>`;
}

function buildDrawerJson(resource) {
    return `
        <div class="drawer-json-toolbar">
            <button type="button" class="drawer-action" data-copy-json="true">
                <i class="far fa-copy" aria-hidden="true"></i> 複製 JSON
            </button>
        </div>
        <pre class="drawer-json"><code>${htmlEscape(JSON.stringify(resource, null, 2))}</code></pre>
    `;
}

function handleDrawerClick(event) {
    const tabButton = event.target.closest("[data-drawer-tab]");
    if (tabButton) {
        drawerState.tab = tabButton.dataset.drawerTab;
        renderDrawer();
        const activeTab = document.getElementById(`drawer-tab-${drawerState.tab}`);
        activeTab && activeTab.focus();
        return;
    }

    const copyButton = event.target.closest("[data-copy]");
    if (copyButton) {
        const label = copyButton.dataset.copyLabel || "內容";
        copyTextToClipboard(copyButton.dataset.copy)
            .then(() => showToast(`已複製 ${label}`))
            .catch(() => showToast("複製失敗"));
        return;
    }

    if (event.target.closest("[data-copy-json]")) {
        const resource = resourceStore.get(drawerState.key);
        copyTextToClipboard(JSON.stringify(resource, null, 2))
            .then(() => showToast("已複製 JSON"))
            .catch(() => showToast("複製失敗"));
        return;
    }

    const graphButton = event.target.closest("[data-drawer-graph]");
    if (graphButton) {
        const key = graphButton.dataset.drawerGraph;
        closeResourceDrawer();
        switchView("graph");
        focusResourceNodeInGraph(key);
    }
}

function initResourceDrawer() {
    const elements = getDrawerElements();
    if (!elements.drawer) {
        return;
    }
    // Drawer 從 Header 下方開始，避免遮住 Header 的切換病人與重新載入按鈕
    const header = document.querySelector(".app-header");
    if (header && typeof ResizeObserver !== "undefined") {
        new ResizeObserver(() => {
            document.documentElement.style.setProperty("--app-header-height", `${header.offsetHeight}px`);
        }).observe(header);
    }
    elements.close && elements.close.addEventListener("click", closeResourceDrawer);
    elements.drawer.addEventListener("click", handleDrawerClick);
    elements.tabs.addEventListener("keydown", (event) => {
        if (event.key !== "ArrowRight" && event.key !== "ArrowLeft") {
            return;
        }
        const index = DRAWER_TABS.findIndex((tab) => tab.id === drawerState.tab);
        const offset = event.key === "ArrowRight" ? 1 : -1;
        drawerState.tab = DRAWER_TABS[(index + offset + DRAWER_TABS.length) % DRAWER_TABS.length].id;
        renderDrawer();
        document.getElementById(`drawer-tab-${drawerState.tab}`).focus();
    });
    document.addEventListener("keydown", (event) => {
        const groupModalOpen = document.getElementById("group-modal") && !document.getElementById("group-modal").hidden;
        const patientDialogOpen = document.getElementById("patient-dialog") && !document.getElementById("patient-dialog").hidden;
        if (event.key === "Escape" && !groupModalOpen && !patientDialogOpen) {
            closeResourceDrawer();
        }
    });
}

initResourceDrawer();

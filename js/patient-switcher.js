/*
 * 病人切換：Header 按鈕 + 搜尋對話框（ID / 姓名 / Identifier）+ 最近查看的病人
 * 需要 user/ 或 system/ 層級 scope 才能搜尋；只有 patient/ scope 時改提供重新授權
 */

const PATIENT_SEARCH_LIMIT = 20;
const RECENT_PATIENT_LIMIT = 8;
const PATIENT_SEARCH_MODES = [
    { id: "auto", label: "自動（ID + 姓名 + Identifier）", placeholder: "輸入病人 ID、姓名或身分證/病歷號" },
    { id: "id", label: "Patient ID", placeholder: "例如 patient-7b9515d78493" },
    { id: "name", label: "姓名", placeholder: "例如 陳加玲（可只輸入部分姓名）" },
    { id: "identifier", label: "Identifier", placeholder: "例如 A123456789，或 system|value" }
];

const patientSwitcherState = {
    required: false,
    mode: "auto",
    query: "",
    results: null,
    searching: false,
    searchSeq: 0,
    message: "",
    loadingPatient: false,
    returnFocus: null
};

function getServerKey() {
    return (client && client.state && client.state.serverUrl) || "unknown";
}

function getTokenScope() {
    return (client && client.state && client.state.tokenResponse && client.state.tokenResponse.scope) || "";
}

/**
 * 只有 patient/ scope 的 token 無法讀取其他病人；沒有 scope 資訊（如開放伺服器）時仍嘗試搜尋
 */
function canSearchPatients() {
    const scope = getTokenScope();
    return !scope || /(^|\s)(user|system)\//.test(scope);
}

function getRelaunchUrl() {
    const launchUrl = new URL("launch.html", window.location.href);
    if (client && client.state && client.state.serverUrl) {
        launchUrl.searchParams.set("iss", client.state.serverUrl);
    }
    return launchUrl.toString();
}

function getSelectionStorageKey() {
    return `prg.selectedPatient:${getServerKey()}`;
}

/**
 * 重新整理頁面時沿用使用者切換過的病人；但若是重新授權取得新的病人 context，以新 context 為準
 */
function getInitialPatientId() {
    const contextPatientId = client && client.patient && client.patient.id ? client.patient.id : null;
    try {
        const saved = JSON.parse(sessionStorage.getItem(getSelectionStorageKey()) || "null");
        if (saved && saved.patientId && saved.contextPatientId === contextPatientId) {
            return saved.patientId;
        }
    } catch (error) {
        // sessionStorage 內容損毀時忽略
    }
    return contextPatientId;
}

function rememberSelectedPatient(patient) {
    const contextPatientId = client && client.patient && client.patient.id ? client.patient.id : null;
    try {
        sessionStorage.setItem(getSelectionStorageKey(), JSON.stringify({ patientId: patient.id, contextPatientId }));

        const recentKey = `prg.recentPatients:${getServerKey()}`;
        const recent = JSON.parse(localStorage.getItem(recentKey) || "[]").filter((item) => item.id !== patient.id);
        recent.unshift({
            id: patient.id,
            name: pickPatientName(patient),
            gender: patient.gender || "",
            birthDate: patient.birthDate || "",
            identifier: (patient.identifier || []).filter((item) => item && item.value).slice(0, 2).map((item) => item.value)
        });
        localStorage.setItem(recentKey, JSON.stringify(recent.slice(0, RECENT_PATIENT_LIMIT)));
    } catch (error) {
        console.warn("無法儲存病人選擇紀錄:", error);
    }
}

function getRecentPatients() {
    try {
        return JSON.parse(localStorage.getItem(`prg.recentPatients:${getServerKey()}`) || "[]");
    } catch (error) {
        return [];
    }
}

function getPatientSwitcherElements() {
    return {
        button: document.getElementById("patient-switcher-btn"),
        buttonLabel: document.getElementById("patient-switcher-label"),
        dialog: document.getElementById("patient-dialog"),
        close: document.getElementById("patient-dialog-close"),
        backdrop: document.getElementById("patient-dialog-backdrop"),
        body: document.getElementById("patient-dialog-body")
    };
}

function updatePatientSwitcherButton(patient) {
    const { button, buttonLabel } = getPatientSwitcherElements();
    if (!button || !buttonLabel) {
        return;
    }
    button.hidden = false;
    buttonLabel.innerHTML = patient
        ? `<strong>${htmlEscape(pickPatientName(patient))}</strong><small>${htmlEscape(patient.id)}</small>`
        : "<strong>選擇病人</strong><small>尚未選擇</small>";
}

function setPatientLoading(isLoading) {
    patientSwitcherState.loadingPatient = isLoading;
    const { button } = getPatientSwitcherElements();
    if (button) {
        button.disabled = isLoading;
    }
}

function openPatientSwitcher(options = {}) {
    const elements = getPatientSwitcherElements();
    if (!elements.dialog || patientSwitcherState.loadingPatient) {
        return;
    }
    patientSwitcherState.required = Boolean(options.required);
    patientSwitcherState.message = options.message || "";
    if (elements.dialog.hidden) {
        patientSwitcherState.returnFocus = document.activeElement;
    }
    elements.dialog.hidden = false;
    elements.close.hidden = patientSwitcherState.required;
    document.body.classList.add("modal-open");
    renderPatientSwitcher();
    const input = document.getElementById("patient-search-input");
    input && input.focus();
}

function closePatientSwitcher() {
    const elements = getPatientSwitcherElements();
    if (!elements.dialog || elements.dialog.hidden || patientSwitcherState.required) {
        return;
    }
    elements.dialog.hidden = true;
    document.body.classList.remove("modal-open");
    const focusTarget = patientSwitcherState.returnFocus;
    if (focusTarget && document.body.contains(focusTarget)) {
        focusTarget.focus({ preventScroll: true });
    }
}

function isPatientSwitcherOpen() {
    const { dialog } = getPatientSwitcherElements();
    return Boolean(dialog && !dialog.hidden);
}

function formatPatientMeta(patient) {
    const gender = GENDER_LABELS[patient.gender] || patient.gender || "";
    const age = calculateAge(patient.birthDate);
    return [gender, patient.birthDate ? `${patient.birthDate}${age ? `（${age}）` : ""}` : ""].filter(Boolean).join(" · ");
}

function buildPatientResultItem(patient, matchedBy) {
    const isCurrent = patientResource && patientResource.id === patient.id;
    const identifiers = (patient.identifier || [])
        .filter((item) => item && item.value)
        .slice(0, 3)
        .map((item) => {
            const formatted = formatIdentifier(item);
            return `<span class="patient-identifier" title="${htmlEscape(item.system || "")}">${htmlEscape(formatted.label)}：${htmlEscape(formatted.value)}</span>`;
        }).join("");
    return `
        <li>
            <button type="button" class="patient-result${isCurrent ? " current" : ""}" data-select-patient="${htmlEscape(patient.id)}">
                <span class="patient-result-main">
                    <strong>${htmlEscape(pickPatientName(patient))}</strong>
                    ${isCurrent ? '<span class="patient-result-badge">目前</span>' : ""}
                    <span class="patient-result-meta">${htmlEscape(formatPatientMeta(patient))}</span>
                </span>
                <span class="patient-result-ids">
                    <span class="patient-identifier id">ID：${htmlEscape(patient.id)}</span>
                    ${identifiers}
                </span>
                ${matchedBy && matchedBy.length ? `<span class="patient-result-match">符合：${htmlEscape(matchedBy.join("、"))}</span>` : ""}
            </button>
        </li>
    `;
}

function buildRecentPatientItem(item) {
    const isCurrent = patientResource && patientResource.id === item.id;
    const meta = [GENDER_LABELS[item.gender] || item.gender, item.birthDate].filter(Boolean).join(" · ");
    return `
        <li>
            <button type="button" class="patient-result${isCurrent ? " current" : ""}" data-select-patient="${htmlEscape(item.id)}">
                <span class="patient-result-main">
                    <strong>${htmlEscape(item.name || item.id)}</strong>
                    ${isCurrent ? '<span class="patient-result-badge">目前</span>' : ""}
                    <span class="patient-result-meta">${htmlEscape(meta)}</span>
                </span>
                <span class="patient-result-ids">
                    <span class="patient-identifier id">ID：${htmlEscape(item.id)}</span>
                    ${(item.identifier || []).map((value) => `<span class="patient-identifier">${htmlEscape(value)}</span>`).join("")}
                </span>
            </button>
        </li>
    `;
}

function buildPatientResultsHtml() {
    const state = patientSwitcherState;
    if (state.searching) {
        return '<div class="patient-search-status"><i class="fas fa-spinner fa-spin" aria-hidden="true"></i> 搜尋中...</div>';
    }
    if (state.results) {
        const { patients, errors, truncated } = state.results;
        const errorHtml = errors.length
            ? `<div class="patient-search-error">${errors.map((item) => htmlEscape(item)).join("<br>")}</div>`
            : "";
        if (!patients.length) {
            return `${errorHtml}<div class="patient-search-status">找不到符合「${htmlEscape(state.query)}」的病人</div>`;
        }
        return `
            ${errorHtml}
            <div class="patient-search-summary">找到 ${patients.length} 位病人${truncated ? `（每種條件最多顯示 ${PATIENT_SEARCH_LIMIT} 筆，請輸入更精確的條件）` : ""}</div>
            <ul class="patient-result-list">${patients.map((item) => buildPatientResultItem(item.patient, item.matchedBy)).join("")}</ul>
        `;
    }

    const recent = getRecentPatients();
    return recent.length
        ? `
            <div class="patient-search-summary">最近查看的病人</div>
            <ul class="patient-result-list">${recent.map(buildRecentPatientItem).join("")}</ul>
        `
        : '<div class="patient-search-status">輸入條件後按 Enter 搜尋</div>';
}

function renderPatientSwitcher() {
    const { body } = getPatientSwitcherElements();
    if (!body) {
        return;
    }
    const state = patientSwitcherState;
    const mode = PATIENT_SEARCH_MODES.find((item) => item.id === state.mode) || PATIENT_SEARCH_MODES[0];
    const searchable = canSearchPatients();

    body.innerHTML = `
        ${state.message ? `<div class="patient-dialog-message">${htmlEscape(state.message)}</div>` : ""}
        ${state.loadingPatient ? '<div class="patient-search-status"><i class="fas fa-spinner fa-spin" aria-hidden="true"></i> 正在載入病人資料...</div>' : ""}
        ${searchable ? `
            <form class="patient-search-form" id="patient-search-form" role="search">
                <label class="visually-hidden" for="patient-search-mode">搜尋方式</label>
                <select id="patient-search-mode" class="patient-search-mode">
                    ${PATIENT_SEARCH_MODES.map((item) => `<option value="${item.id}"${item.id === state.mode ? " selected" : ""}>${htmlEscape(item.label)}</option>`).join("")}
                </select>
                <label class="visually-hidden" for="patient-search-input">搜尋條件</label>
                <input id="patient-search-input" class="patient-search-input" type="search" autocomplete="off"
                    placeholder="${htmlEscape(mode.placeholder)}" value="${htmlEscape(state.query)}">
                <button type="submit" class="primary-btn patient-search-submit"${state.searching ? " disabled" : ""}>
                    <i class="fas fa-magnifying-glass" aria-hidden="true"></i> 搜尋
                </button>
            </form>
            <div class="patient-results" aria-live="polite">${buildPatientResultsHtml()}</div>
        ` : `
            <div class="patient-dialog-message warn">
                目前的授權只能讀取單一病人（scope：${htmlEscape(getTokenScope())}），無法在 App 內搜尋其他病人。
                請使用下方「重新選擇病人」，在授權頁面重新挑選病人。
            </div>
        `}
        <div class="patient-dialog-footer">
            <span>伺服器：${htmlEscape(getServerKey())}</span>
            <a class="patient-relaunch-link" href="${htmlEscape(getRelaunchUrl())}">
                <i class="fas fa-right-to-bracket" aria-hidden="true"></i> 重新選擇病人（重新授權）
            </a>
        </div>
    `;
}

function bundleToPatients(bundle) {
    if (Array.isArray(bundle)) {
        return bundle.filter((item) => item && item.resourceType === "Patient");
    }
    if (bundle && bundle.resourceType === "Patient") {
        return [bundle];
    }
    return (bundle && Array.isArray(bundle.entry) ? bundle.entry : [])
        .map((entry) => entry.resource)
        .filter((item) => item && item.resourceType === "Patient");
}

async function searchPatients(query, mode) {
    const value = encodeURIComponent(query);
    const tasks = [];
    if (mode === "auto" || mode === "id") {
        tasks.push({ label: "ID", url: `Patient?_id=${value}&_count=${PATIENT_SEARCH_LIMIT}` });
    }
    if (mode === "auto" || mode === "name") {
        tasks.push({ label: "姓名", url: `Patient?name=${value}&_count=${PATIENT_SEARCH_LIMIT}` });
    }
    if (mode === "auto" || mode === "identifier") {
        tasks.push({ label: "Identifier", url: `Patient?identifier=${value}&_count=${PATIENT_SEARCH_LIMIT}` });
    }

    const settled = await Promise.allSettled(tasks.map((task) => client.request(task.url)));
    const merged = new Map();
    const errors = [];
    let truncated = false;

    settled.forEach((outcome, index) => {
        const task = tasks[index];
        if (outcome.status === "rejected") {
            const { status, message } = describeHttpError(outcome.reason);
            if (status === 401 || status === 403) {
                errors.push(`${task.label} 搜尋：無權限（${status}）`);
            } else if (!(mode === "auto" && status === 400)) {
                // 自動模式下，輸入值不符合某種格式（例如 ID 含空白）時伺服器回 400，屬正常情況不提示
                errors.push(`${task.label} 搜尋失敗${status ? `（${status}）` : ""}：${message.split("\n")[0]}`);
            }
            return;
        }
        if (getNextLink(outcome.value)) {
            truncated = true;
        }
        bundleToPatients(outcome.value).forEach((patient) => {
            if (!merged.has(patient.id)) {
                merged.set(patient.id, { patient, matchedBy: [] });
            }
            merged.get(patient.id).matchedBy.push(task.label);
        });
    });

    return { patients: Array.from(merged.values()), errors, truncated };
}

/**
 * 搜尋進行中只更新結果區，不重繪輸入框，避免覆蓋使用者正在輸入的文字
 */
function renderPatientResults() {
    const results = document.querySelector("#patient-dialog-body .patient-results");
    const submit = document.querySelector("#patient-dialog-body .patient-search-submit");
    if (!results) {
        renderPatientSwitcher();
        return;
    }
    results.innerHTML = buildPatientResultsHtml();
    if (submit) {
        submit.disabled = patientSwitcherState.searching;
    }
}

async function runPatientSearch() {
    const state = patientSwitcherState;
    const query = state.query.trim();
    if (!query) {
        state.searchSeq += 1;
        state.searching = false;
        state.results = null;
        renderPatientResults();
        return;
    }
    const seq = ++state.searchSeq;
    state.searching = true;
    renderPatientResults();
    try {
        const results = await searchPatients(query, state.mode);
        if (seq !== state.searchSeq) {
            return;
        }
        state.results = results;
    } catch (error) {
        if (seq !== state.searchSeq) {
            return;
        }
        state.results = { patients: [], errors: [`搜尋失敗：${error.message}`], truncated: false };
    } finally {
        if (seq === state.searchSeq) {
            state.searching = false;
            renderPatientResults();
        }
    }
}

async function selectPatient(patientId) {
    if (!patientId || patientSwitcherState.loadingPatient) {
        return;
    }
    patientSwitcherState.required = false;
    patientSwitcherState.message = "";
    closePatientSwitcher();
    await loadPatient(patientId);
}

function initPatientSwitcher() {
    const elements = getPatientSwitcherElements();
    if (!elements.dialog) {
        return;
    }

    elements.button && elements.button.addEventListener("click", () => openPatientSwitcher());
    elements.close && elements.close.addEventListener("click", closePatientSwitcher);
    elements.backdrop && elements.backdrop.addEventListener("click", closePatientSwitcher);

    elements.body.addEventListener("submit", (event) => {
        if (event.target.id !== "patient-search-form") {
            return;
        }
        event.preventDefault();
        const input = document.getElementById("patient-search-input");
        patientSwitcherState.query = input ? input.value : "";
        runPatientSearch();
    });

    elements.body.addEventListener("change", (event) => {
        if (event.target.id !== "patient-search-mode") {
            return;
        }
        const input = document.getElementById("patient-search-input");
        const mode = PATIENT_SEARCH_MODES.find((item) => item.id === event.target.value) || PATIENT_SEARCH_MODES[0];
        patientSwitcherState.mode = mode.id;
        if (input) {
            input.placeholder = mode.placeholder;
            patientSwitcherState.query = input.value;
        }
        if (patientSwitcherState.query.trim()) {
            runPatientSearch();
        }
    });

    // 輸入框清空時回到「最近查看的病人」
    elements.body.addEventListener("input", (event) => {
        if (event.target.id === "patient-search-input" && !event.target.value.trim() && patientSwitcherState.query) {
            patientSwitcherState.query = "";
            runPatientSearch();
        }
    });

    elements.body.addEventListener("click", (event) => {
        const item = event.target.closest("[data-select-patient]");
        if (item) {
            selectPatient(item.dataset.selectPatient);
        }
    });

    elements.dialog.addEventListener("keydown", (event) => {
        if (event.key === "Escape") {
            event.stopPropagation();
            closePatientSwitcher();
        }
    });
}

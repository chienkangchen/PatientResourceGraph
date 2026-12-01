/*
 * P0 Patient Overview：病人資訊、資料完整度、五大類統計、最近臨床事件、資源清單
 */

const OVERVIEW_RECENT_LIMIT = 12;
const OVERVIEW_LIST_PAGE_SIZE = 100;
const GENDER_LABELS = { male: "男", female: "女", other: "其他", unknown: "未知" };
const INACTIVE_CLINICAL_STATUS = new Set(["inactive", "resolved", "remission", "refuted", "entered-in-error"]);

const overviewState = {
    categoryId: null,
    type: null,
    listLimit: OVERVIEW_LIST_PAGE_SIZE,
    typeSummaryOpen: false,
    queryBreakdownOpen: false
};

function getOverviewContainer() {
    return document.getElementById("overview-content");
}

function renderOverviewLoading(message = "正在載入病人資料...") {
    const container = getOverviewContainer();
    if (!container) {
        return;
    }
    container.innerHTML = `
        <div class="overview-loading" role="status" aria-live="polite">
            <i class="fas fa-spinner fa-spin" aria-hidden="true"></i> ${htmlEscape(message)}
        </div>
    `;
}

function renderPatientPrompt(message) {
    const container = getOverviewContainer();
    if (!container) {
        return;
    }
    container.innerHTML = `
        <div class="overview-loading overview-patient-prompt">
            <i class="fas fa-users fa-2x" aria-hidden="true"></i>
            <p>${htmlEscape(message)}</p>
            <button type="button" class="primary-btn" data-open-patient-switcher="true">
                <i class="fas fa-magnifying-glass" aria-hidden="true"></i> 搜尋病人
            </button>
        </div>
    `;
}

function resetOverviewState() {
    overviewState.categoryId = null;
    overviewState.type = null;
    overviewState.listLimit = OVERVIEW_LIST_PAGE_SIZE;
}

function getCategoryResources(category) {
    const types = category.id === OTHER_CATEGORY.id
        ? resourceStore.getTypes().filter((type) => getCategoryForType(type) === OTHER_CATEGORY && type !== "Patient")
        : category.types;
    return types
        .map((type) => ({ type, count: resourceStore.countByType(type) }))
        .filter((item) => item.count > 0)
        .sort((a, b) => b.count - a.count);
}

function getCodeFromConcept(concept) {
    return concept && Array.isArray(concept.coding) && concept.coding[0] ? concept.coding[0].code : "";
}

function getPatientContextCounts() {
    const conditions = resourceStore.getByType("Condition")
        .filter((item) => !INACTIVE_CLINICAL_STATUS.has(getCodeFromConcept(item.clinicalStatus)));
    const allergies = resourceStore.getByType("AllergyIntolerance")
        .filter((item) => !INACTIVE_CLINICAL_STATUS.has(getCodeFromConcept(item.clinicalStatus)));
    const medications = [
        ...resourceStore.getByType("MedicationRequest"),
        ...resourceStore.getByType("MedicationStatement")
    ].filter((item) => item.status === "active");
    const encounters = resourceStore.getByType("Encounter").sort(compareByClinicalDateDesc);

    return {
        conditions: conditions.length,
        allergies: allergies.length,
        medications: medications.length,
        encounters: encounters.length,
        lastEncounterDate: encounters.length ? getClinicalDate(encounters[0]) : null
    };
}

function pickPatientName(patient) {
    const names = Array.isArray(patient.name) ? patient.name : [];
    const preferred = names.find((name) => name.use === "official") || names.find((name) => name.use === "usual") || names[0];
    return formatHumanName(preferred);
}

function formatIdentifier(identifier) {
    const label = (identifier.type && (identifier.type.text || getCodingDisplay(identifier.type.coding)))
        || (identifier.system ? identifier.system.split(/[/:]/).filter(Boolean).pop() : "ID");
    return { label, value: identifier.value || "" };
}

function buildPatientHeader(patient) {
    const name = pickPatientName(patient);
    const genderLabel = GENDER_LABELS[patient.gender] || patient.gender || "未知";
    const genderIcon = patient.gender === "male" ? "fa-mars" : patient.gender === "female" ? "fa-venus" : "fa-user";
    const age = calculateAge(patient.birthDate);
    const deceased = patient.deceasedBoolean === true || Boolean(patient.deceasedDateTime);
    const identifiers = (patient.identifier || []).filter((item) => item && item.value).slice(0, 3).map(formatIdentifier);
    const phone = getTelecomValue(patient, "phone");
    const address = formatAddress(patient.address && patient.address[0]);
    const organization = getReferenceTitle(patient.managingOrganization);
    const counts = getPatientContextCounts();

    const facts = [
        { label: "性別", value: genderLabel },
        { label: "生日", value: patient.birthDate ? `${patient.birthDate}${age ? `（${age}）` : ""}` : "未知" },
        phone ? { label: "電話", value: phone } : null,
        address ? { label: "地址", value: address } : null,
        organization ? { label: "管理機構", value: organization } : null,
        ...identifiers.map((item) => ({ label: item.label, value: item.value }))
    ].filter(Boolean);

    const contextChips = [
        { label: "活動中診斷", value: counts.conditions, icon: "fa-heart-pulse", type: "Condition", category: "problems" },
        { label: "過敏", value: counts.allergies, icon: "fa-triangle-exclamation", type: "AllergyIntolerance", category: "problems" },
        { label: "使用中藥物", value: counts.medications, icon: "fa-pills", type: "MedicationRequest", category: "treatments" },
        {
            label: "就醫次數",
            value: counts.encounters,
            icon: "fa-hospital",
            type: "Encounter",
            category: "encounters",
            hint: counts.lastEncounterDate ? `最近 ${formatDate(counts.lastEncounterDate)}` : ""
        }
    ];

    return `
        <section class="overview-patient" aria-label="病人基本資訊">
            <div class="overview-patient-main">
                <div class="overview-avatar" aria-hidden="true"><i class="fas ${genderIcon}"></i></div>
                <div>
                    <h2 class="overview-patient-name">
                        ${htmlEscape(name)}
                        ${deceased ? '<span class="overview-badge danger">已歿</span>' : ""}
                        ${patient.active === false ? '<span class="overview-badge">非啟用</span>' : ""}
                    </h2>
                    <dl class="overview-patient-facts">
                        ${facts.map((fact) => `
                            <div><dt>${htmlEscape(fact.label)}</dt><dd>${htmlEscape(fact.value)}</dd></div>
                        `).join("")}
                    </dl>
                </div>
                <button type="button" class="overview-link-btn" data-open-resource="${htmlEscape(getResourceKey(patient))}">
                    <i class="fas fa-id-card" aria-hidden="true"></i> 病人詳細資料
                </button>
            </div>
            <div class="overview-context-chips">
                ${contextChips.map((chip) => `
                    <button type="button" class="overview-context-chip" data-select-category="${chip.category}" data-select-type="${chip.type}">
                        <i class="fas ${chip.icon}" aria-hidden="true"></i>
                        <span class="chip-value">${chip.value}</span>
                        <span class="chip-label">${chip.label}${chip.hint ? `<small>${htmlEscape(chip.hint)}</small>` : ""}</span>
                    </button>
                `).join("")}
            </div>
        </section>
    `;
}

function buildLoadStatusSection() {
    const status = loadStatus;
    const complete = status.isComplete;
    const typeCount = resourceStore.getTypes().length;
    const refStats = resourceStore.getReferenceStats();
    const durationSec = status.finishedAt ? ((status.finishedAt - status.startedAt) / 1000).toFixed(1) : null;

    let scope = "";
    if (status.strategy === "everything" && status.everything) {
        scope = `Patient/$everything · ${status.everything.pages} 頁（每頁要求 ${status.everything.pageSize} 筆，上限 ${status.everything.maxPages} 頁）`;
    } else if (status.strategy === "per-type") {
        const queried = status.typeResults.filter((item) => item.outcome !== "skipped");
        const withData = queried.filter((item) => item.outcome === "ok" && item.count > 0).length;
        scope = `逐一查詢 ${queried.length} 種 Resource Type（${withData} 種有資料，${status.unsupportedTypes.length} 種伺服器不支援）`;
    }
    const followUp = status.referenceFollowUp;
    const followUpText = followUp && followUp.requested
        ? `依 Reference 補抓 ${followUp.attempted} 筆（成功 ${followUp.fetched}、不存在 ${followUp.notFound}${followUp.forbidden ? `、無權存取 ${followUp.forbidden}` : ""}${followUp.failed ? `、失敗 ${followUp.failed}` : ""}）`
        : "";

    const refParts = [
        `${refStats.resolved} 已解析`,
        refStats.contained ? `${refStats.contained} contained` : "",
        refStats.missing ? `${refStats.missing} 未載入或不存在` : "",
        refStats.forbidden ? `${refStats.forbidden} 無權存取` : "",
        refStats.external ? `${refStats.external} 外部` : "",
        refStats.identifier ? `${refStats.identifier} 僅 identifier` : ""
    ].filter(Boolean).join(" · ");

    return `
        <section id="overview-load-status" class="overview-load ${complete ? "ok" : "warn"}" aria-label="資料載入範圍">
            <div class="overview-load-title">
                <i class="fas ${complete ? "fa-circle-check" : "fa-triangle-exclamation"}" aria-hidden="true"></i>
                <strong>${complete ? "資料已完整載入" : "資料可能不完整"}</strong>
                <span>${resourceStore.size} 筆 Resource · ${typeCount} 種類型${durationSec ? ` · ${durationSec} 秒` : ""}</span>
            </div>
            <div class="overview-load-detail">
                <span><i class="fas fa-database" aria-hidden="true"></i> 載入範圍：${htmlEscape(scope)}</span>
                ${followUpText ? `<span><i class="fas fa-share-nodes" aria-hidden="true"></i> ${htmlEscape(followUpText)}</span>` : ""}
                <span><i class="fas fa-link" aria-hidden="true"></i> Reference：${refStats.total} 筆（${htmlEscape(refParts)}）</span>
            </div>
            ${complete ? "" : `
                <ul class="overview-load-warnings">
                    ${status.warnings.map((warning) => `<li>${htmlEscape(warning)}</li>`).join("")}
                </ul>
            `}
            ${buildQueryBreakdown(status)}
        </section>
    `;
}

function formatTypeName(type) {
    const label = RESOURCE_LABELS[type];
    return label ? `${label}（${type}）` : type;
}

/**
 * 逐一列出每個 Resource Type 的查詢結果，回答「哪幾種有資料、哪幾種不支援」
 */
function buildQueryBreakdown(status) {
    const groups = [];
    const typeChip = (text, title = "") => `<span class="query-type-chip"${title ? ` title="${htmlEscape(title)}"` : ""}>${htmlEscape(text)}</span>`;

    if (status.strategy === "per-type") {
        const byOutcome = (predicate) => status.typeResults.filter(predicate).sort((a, b) => a.type.localeCompare(b.type));
        groups.push(
            { label: "有資料", tone: "ok", items: byOutcome((item) => item.outcome === "ok" && item.count > 0).map((item) => typeChip(`${formatTypeName(item.type)} ${item.count}`)) },
            { label: "查無資料", tone: "muted", items: byOutcome((item) => item.outcome === "ok" && item.count === 0).map((item) => typeChip(formatTypeName(item.type))) },
            { label: "伺服器不支援", tone: "muted", hint: "伺服器回應 400/404/405/422，通常是不支援此 Resource Type 或搜尋參數", items: byOutcome((item) => item.outcome === "unsupported").map((item) => typeChip(`${formatTypeName(item.type)}${item.status ? ` · ${item.status}` : ""}`, item.message)) },
            { label: "無權存取", tone: "warn", items: byOutcome((item) => item.outcome === "forbidden").map((item) => typeChip(`${formatTypeName(item.type)} · ${item.status}`, item.message)) },
            { label: "載入失敗", tone: "warn", items: byOutcome((item) => item.outcome === "failed").map((item) => typeChip(`${formatTypeName(item.type)}${item.status ? ` · ${item.status}` : ""}`, item.message)) },
            { label: "不以病人查詢", tone: "muted", hint: "此類型沒有病人搜尋參數，改由其他 Resource 的 Reference 補抓", items: byOutcome((item) => item.outcome === "skipped").map((item) => typeChip(formatTypeName(item.type))) }
        );
    } else if (status.strategy === "everything") {
        const followUpByType = status.referenceFollowUp ? status.referenceFollowUp.byType : new Map();
        const loadedTypes = resourceStore.getTypes()
            .map((type) => ({ type, count: resourceStore.countByType(type) - (followUpByType.get(type) || 0) }))
            .filter((item) => item.count > 0);
        groups.push({ label: "$everything 回傳", tone: "ok", items: loadedTypes.map((item) => typeChip(`${formatTypeName(item.type)} ${item.count}`)) });
    }

    const followUp = status.referenceFollowUp;
    if (followUp && followUp.byType.size) {
        groups.push({
            label: "依 Reference 補抓",
            tone: "ok",
            items: Array.from(followUp.byType.entries()).sort((a, b) => a[0].localeCompare(b[0])).map(([type, count]) => typeChip(`${formatTypeName(type)} ${count}`))
        });
    }

    const rows = groups.filter((group) => group.items.length).map((group) => `
        <div class="query-group ${group.tone}">
            <dt>${htmlEscape(group.label)} <b>${group.items.length}</b>${group.hint ? ` <i class="fas fa-circle-info" title="${htmlEscape(group.hint)}" aria-label="${htmlEscape(group.hint)}"></i>` : ""}</dt>
            <dd>${group.items.join("")}</dd>
        </div>
    `).join("");

    return rows ? `
        <details class="overview-query-breakdown" data-persist-open="queryBreakdownOpen"${overviewState.queryBreakdownOpen ? " open" : ""}>
            <summary>查看各 Resource Type 查詢結果</summary>
            <dl>${rows}</dl>
        </details>
    ` : "";
}

/**
 * 病人擁有的 Resource Type 一覽（含 Patient 本身），列出 Reference 關聯與 meta.profile 分布
 */
const RELATION_CHIP_LIMIT = 4;

function getTypeSelectAttrs(type) {
    if (type === "Patient") {
        return `data-open-resource="${htmlEscape(getResourceKey(patientResource))}"`;
    }
    if (!resourceStore.countByType(type)) {
        return "disabled";
    }
    return `data-select-category="${getCategoryForType(type).id}" data-select-type="${htmlEscape(type)}"`;
}

function buildRelationChips(entries, direction) {
    const sorted = entries.sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]));
    const chips = sorted.slice(0, RELATION_CHIP_LIMIT).map(([key, count]) => {
        // 被參照：key 為欄位路徑（Encounter.location.location），點擊跳到來源 type；參照：key 為目標 type
        const linkType = direction === "in" ? key.split(".")[0] : key;
        const text = direction === "in" ? key : `${RESOURCE_LABELS[key] ? `${RESOURCE_LABELS[key]} ` : ""}${key}`;
        return `
            <button type="button" class="relation-chip ${direction}" ${getTypeSelectAttrs(linkType)} title="${htmlEscape(`${key}：${count} 筆 Reference`)}">
                ${htmlEscape(text)} <b>${count}</b>
            </button>
        `;
    }).join("");
    const more = sorted.length > RELATION_CHIP_LIMIT
        ? `<span class="relation-chip more" title="${htmlEscape(sorted.slice(RELATION_CHIP_LIMIT).map(([key, count]) => `${key} ${count}`).join("\n"))}">+${sorted.length - RELATION_CHIP_LIMIT}</span>`
        : "";
    return chips + more;
}

function buildRelationCell(item, followUpCount) {
    const parts = [];
    if (followUpCount) {
        parts.push(`<span class="relation-badge followup"><i class="fas fa-share-nodes" aria-hidden="true"></i> 經 Reference 補抓 ${followUpCount} 筆</span>`);
    }
    if (item.unresolved.missing.size) {
        parts.push(`<span class="relation-badge warn" title="${htmlEscape(Array.from(item.unresolved.missing).join("\n"))}"><i class="fas fa-circle-exclamation" aria-hidden="true"></i> ${item.unresolved.missing.size} 筆被參照但未載入或不存在</span>`);
    }
    if (item.unresolved.forbidden.size) {
        parts.push(`<span class="relation-badge warn" title="${htmlEscape(Array.from(item.unresolved.forbidden).join("\n"))}"><i class="fas fa-lock" aria-hidden="true"></i> ${item.unresolved.forbidden.size} 筆無權存取</span>`);
    }
    if (item.referencedBy.size) {
        parts.push(`<div class="relation-line"><span class="relation-label">← 被參照</span>${buildRelationChips(Array.from(item.referencedBy.entries()), "in")}</div>`);
    }
    if (item.references.size) {
        parts.push(`<div class="relation-line"><span class="relation-label">→ 參照</span>${buildRelationChips(Array.from(item.references.entries()), "out")}</div>`);
    }
    return parts.length ? parts.join("") : '<span class="relation-empty">無 Reference 關聯</span>';
}

function buildTypeSummarySection() {
    const summaries = resourceStore.getTypeSummaries();
    const loaded = summaries.filter((item) => item.count > 0);
    const unloaded = summaries.filter((item) => item.count === 0);
    const total = loaded.reduce((sum, item) => sum + item.count, 0);
    const followUpByType = loadStatus.referenceFollowUp ? loadStatus.referenceFollowUp.byType : new Map();
    const categoryOrder = getAllCategories().map((category) => category.id);
    const sorted = summaries.sort((a, b) => {
        const categoryA = a.type === "Patient" ? -1 : categoryOrder.indexOf(getCategoryForType(a.type).id);
        const categoryB = b.type === "Patient" ? -1 : categoryOrder.indexOf(getCategoryForType(b.type).id);
        return categoryA - categoryB || b.count - a.count || a.type.localeCompare(b.type);
    });
    const profileTotal = new Set(loaded.flatMap((item) => Array.from(item.profiles.keys()).filter((profile) => !profile.startsWith("(")))).size;

    const rows = sorted.map((item) => {
        const category = item.type === "Patient" ? { label: "病人", color: "#1d4ed8" } : getCategoryForType(item.type);
        const profiles = Array.from(item.profiles.entries()).sort((a, b) => b[1] - a[1]);
        const profileHtml = profiles.map(([profile, count]) => `
            <span class="profile-chip${profile.startsWith("(") ? " muted" : ""}" title="${htmlEscape(profile)}">
                ${htmlEscape(profile.split("/").pop())}${profiles.length > 1 ? ` <b>${count}</b>` : ""}
            </span>
        `).join("");
        return `
            <tr class="${item.count ? "" : "type-row-unloaded"}">
                <td><span class="type-category-dot" style="--category-color:${category.color}"></span>${htmlEscape(category.label)}</td>
                <td>
                    <button type="button" class="type-summary-link" ${getTypeSelectAttrs(item.type)}>
                        <strong>${htmlEscape(item.type)}</strong>
                        <span>${htmlEscape(RESOURCE_LABELS[item.type] || "")}</span>
                    </button>
                </td>
                <td class="type-summary-count">${item.count}</td>
                <td class="type-summary-relations">${buildRelationCell(item, followUpByType.get(item.type) || 0)}</td>
                <td><div class="profile-chip-list">${profileHtml || '<span class="relation-empty">—</span>'}</div></td>
            </tr>
        `;
    }).join("");

    return `
        <section class="overview-panel overview-type-summary" aria-labelledby="overview-type-heading">
            <details data-persist-open="typeSummaryOpen"${overviewState.typeSummaryOpen ? " open" : ""}>
                <summary>
                    <h3 id="overview-type-heading">
                        <i class="fas fa-layer-group" aria-hidden="true"></i> Resource Type 一覽
                        <span class="overview-type-total">
                            共 <b>${loaded.length}</b> 種 Resource Type · <b>${total}</b> 筆${profileTotal ? ` · <b>${profileTotal}</b> 種 Profile` : ""}
                            ${unloaded.length ? `<span class="overview-type-unloaded">另有 ${unloaded.length} 種被參照但未載入</span>` : ""}
                        </span>
                    </h3>
                </summary>
                <div class="type-summary-table-wrap">
                    <table class="type-summary-table">
                        <thead><tr><th scope="col">分類</th><th scope="col">Resource Type</th><th scope="col">筆數</th><th scope="col">關聯（Reference）</th><th scope="col">Profile（meta.profile）</th></tr></thead>
                        <tbody>${rows}</tbody>
                    </table>
                </div>
            </details>
        </section>
    `;
}

function buildCategoryCards() {
    const cards = getAllCategories().map((category) => {
        const typeCounts = getCategoryResources(category);
        const total = typeCounts.reduce((sum, item) => sum + item.count, 0);
        if (category.id === OTHER_CATEGORY.id && total === 0) {
            return "";
        }
        const latest = typeCounts
            .flatMap((item) => resourceStore.getByType(item.type))
            .map(getClinicalDate)
            .filter(Boolean)
            .sort()
            .pop();
        const isActive = overviewState.categoryId === category.id;
        const typeChips = typeCounts.slice(0, 4).map((item) => `
            <span class="category-type-chip">${htmlEscape(RESOURCE_LABELS[item.type] || item.type)} <b>${item.count}</b></span>
        `).join("");
        const more = typeCounts.length > 4 ? `<span class="category-type-chip muted">+${typeCounts.length - 4} 類</span>` : "";

        return `
            <button type="button" class="category-card${isActive ? " active" : ""}${total ? "" : " empty"}"
                data-select-category="${category.id}" aria-pressed="${isActive}" style="--category-color:${category.color}">
                <span class="category-card-head">
                    <span class="category-icon" aria-hidden="true"><i class="fas ${category.icon}"></i></span>
                    <span class="category-label">${htmlEscape(category.label)}</span>
                    <span class="category-total">${total}</span>
                </span>
                <span class="category-latest">${latest ? `最近：${htmlEscape(formatDate(latest))}` : "無日期資訊"}</span>
                <span class="category-types">${typeChips || '<span class="category-type-chip muted">尚無資料</span>'}${more}</span>
            </button>
        `;
    }).join("");

    return `<section class="overview-categories" aria-label="資源分類統計">${cards}</section>`;
}

function buildResourceListItem(resource) {
    const key = resourceStore.has(getResourceKey(resource)) ? getResourceKey(resource) : null;
    if (!key) {
        return "";
    }
    const date = getClinicalDate(resource);
    const status = getResourceStatus(resource);
    const category = getCategoryForType(resource.resourceType);
    return `
        <li>
            <button type="button" class="overview-resource-item" data-open-resource="${htmlEscape(key)}" style="--category-color:${category.color}">
                <span class="overview-resource-date">${date ? htmlEscape(formatDate(date)) : "無日期"}</span>
                <span class="overview-resource-main">
                    <span class="overview-resource-title">${htmlEscape(getResourceTitle(resource))}</span>
                    <span class="overview-resource-meta">
                        ${htmlEscape(RESOURCE_LABELS[resource.resourceType] || resource.resourceType)}
                        ${status ? `· ${htmlEscape(status)}` : ""}
                    </span>
                </span>
                <i class="fas fa-chevron-right" aria-hidden="true"></i>
            </button>
        </li>
    `;
}

function buildRecentEvents() {
    const clinicalTypes = CLINICAL_CATEGORIES.filter((category) => category.clinical).flatMap((category) => category.types);
    const recent = clinicalTypes
        .flatMap((type) => resourceStore.getByType(type))
        .filter((resource) => getClinicalDate(resource))
        .sort(compareByClinicalDateDesc)
        .slice(0, OVERVIEW_RECENT_LIMIT);

    return `
        <section class="overview-panel" aria-labelledby="overview-recent-heading">
            <h3 id="overview-recent-heading"><i class="fas fa-clock-rotate-left" aria-hidden="true"></i> 最近臨床事件</h3>
            ${recent.length
                ? `<ul class="overview-resource-list">${recent.map(buildResourceListItem).join("")}</ul>`
                : '<div class="empty-state">沒有含日期的臨床資料</div>'}
        </section>
    `;
}

function buildCategoryList() {
    const category = getAllCategories().find((item) => item.id === overviewState.categoryId);
    if (!category) {
        return `
            <section class="overview-panel" aria-labelledby="overview-list-heading">
                <h3 id="overview-list-heading"><i class="fas fa-list" aria-hidden="true"></i> 資源清單</h3>
                <div class="empty-state"><i class="fas fa-hand-pointer"></i>點選上方分類以檢視資源</div>
            </section>
        `;
    }

    const typeCounts = getCategoryResources(category);
    const activeType = typeCounts.some((item) => item.type === overviewState.type) ? overviewState.type : null;
    const resources = (activeType ? [activeType] : typeCounts.map((item) => item.type))
        .flatMap((type) => resourceStore.getByType(type))
        .sort(compareByClinicalDateDesc);
    const visible = resources.slice(0, overviewState.listLimit);
    const remaining = resources.length - visible.length;

    return `
        <section class="overview-panel" aria-labelledby="overview-list-heading">
            <h3 id="overview-list-heading">
                <i class="fas ${category.icon}" aria-hidden="true"></i> ${htmlEscape(category.label)}
                <span class="overview-panel-count">${resources.length} 筆</span>
            </h3>
            <div class="overview-type-filter" role="group" aria-label="Resource Type 篩選">
                <button type="button" class="type-filter-chip${activeType ? "" : " active"}" data-select-type="" aria-pressed="${!activeType}">全部</button>
                ${typeCounts.map((item) => `
                    <button type="button" class="type-filter-chip${item.type === activeType ? " active" : ""}"
                        data-select-type="${htmlEscape(item.type)}" aria-pressed="${item.type === activeType}">
                        ${htmlEscape(RESOURCE_LABELS[item.type] || item.type)} <b>${item.count}</b>
                    </button>
                `).join("")}
            </div>
            ${visible.length
                ? `<ul class="overview-resource-list">${visible.map(buildResourceListItem).join("")}</ul>`
                : '<div class="empty-state">此分類沒有資源</div>'}
            ${remaining > 0 ? `
                <button type="button" class="overview-more-btn" data-list-more="true">
                    顯示更多（尚有 ${remaining} 筆）
                </button>` : ""}
        </section>
    `;
}

function renderOverview() {
    const container = getOverviewContainer();
    if (!container || !patientResource) {
        return;
    }
    container.innerHTML = `
        ${buildPatientHeader(patientResource)}
        ${buildLoadStatusSection()}
        ${buildTypeSummarySection()}
        ${buildCategoryCards()}
        <div class="overview-columns">
            ${buildRecentEvents()}
            ${buildCategoryList()}
        </div>
    `;
}

function rerenderOverviewPreservingFocus(selector) {
    renderOverview();
    const target = selector ? getOverviewContainer().querySelector(selector) : null;
    target && target.focus({ preventScroll: true });
}

function handleOverviewClick(event) {
    if (event.target.closest("[data-open-patient-switcher]")) {
        openPatientSwitcher({ required: !patientResource });
        return;
    }

    const openButton = event.target.closest("[data-open-resource]");
    if (openButton) {
        openResourceDrawer(openButton.dataset.openResource);
        return;
    }

    if (event.target.closest("[data-list-more]")) {
        overviewState.listLimit += OVERVIEW_LIST_PAGE_SIZE;
        rerenderOverviewPreservingFocus("[data-list-more]");
        return;
    }

    const categoryButton = event.target.closest("[data-select-category]");
    if (categoryButton) {
        const categoryId = categoryButton.dataset.selectCategory;
        const type = categoryButton.dataset.selectType || null;
        const toggledOff = !type && overviewState.categoryId === categoryId;
        overviewState.categoryId = toggledOff ? null : categoryId;
        overviewState.type = type;
        overviewState.listLimit = OVERVIEW_LIST_PAGE_SIZE;
        rerenderOverviewPreservingFocus(type ? null : `[data-select-category="${categoryId}"].category-card`);
        if (type) {
            const list = document.getElementById("overview-list-heading");
            list && list.scrollIntoView({ behavior: "smooth", block: "start" });
        }
        return;
    }

    const typeButton = event.target.closest("[data-select-type]");
    if (typeButton) {
        overviewState.type = typeButton.dataset.selectType || null;
        overviewState.listLimit = OVERVIEW_LIST_PAGE_SIZE;
        rerenderOverviewPreservingFocus(`.type-filter-chip[data-select-type="${typeButton.dataset.selectType}"]`);
    }
}

function initOverview() {
    const container = getOverviewContainer();
    if (container) {
        container.addEventListener("click", handleOverviewClick);
        // toggle 事件不會冒泡，需在 capture 階段監聽
        container.addEventListener("toggle", (event) => {
            const key = event.target && event.target.dataset ? event.target.dataset.persistOpen : null;
            if (key) {
                overviewState[key] = event.target.open;
            }
        }, true);
    }
}

initOverview();

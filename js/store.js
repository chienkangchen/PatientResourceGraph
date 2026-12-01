/*
 * 資料層：ResourceStore、LoadStatus、臨床五大類對照
 */

const CLINICAL_CATEGORIES = [
    {
        id: "encounters",
        label: "就醫事件",
        icon: "fa-hospital",
        color: "#0ea5e9",
        clinical: true,
        types: ["Encounter", "EpisodeOfCare", "Appointment", "AppointmentResponse"]
    },
    {
        id: "problems",
        label: "臨床問題",
        icon: "fa-heart-pulse",
        color: "#ef4444",
        clinical: true,
        types: ["Condition", "AllergyIntolerance", "FamilyMemberHistory", "ClinicalImpression", "DetectedIssue", "RiskAssessment", "Flag"]
    },
    {
        id: "results",
        label: "檢查結果",
        icon: "fa-flask",
        color: "#14b8a6",
        clinical: true,
        types: ["Observation", "DiagnosticReport", "ImagingStudy", "Specimen", "Media", "BodyStructure", "MolecularSequence"]
    },
    {
        id: "treatments",
        label: "治療及照護",
        icon: "fa-pills",
        color: "#f97316",
        clinical: true,
        types: [
            "MedicationRequest", "MedicationStatement", "MedicationAdministration", "MedicationDispense",
            "Immunization", "ImmunizationRecommendation", "Procedure", "CarePlan", "CareTeam", "Goal",
            "ServiceRequest", "DeviceRequest", "DeviceUseStatement", "NutritionOrder", "VisionPrescription"
        ]
    },
    {
        id: "documents",
        label: "文件及行政",
        icon: "fa-folder-open",
        color: "#64748b",
        clinical: false,
        types: [
            "DocumentReference", "Composition", "DocumentManifest", "QuestionnaireResponse", "Consent", "Provenance",
            "Claim", "ClaimResponse", "ExplanationOfBenefit", "Coverage", "CoverageEligibilityRequest",
            "CoverageEligibilityResponse", "EnrollmentRequest", "EnrollmentResponse", "Account", "ChargeItem",
            "Invoice", "PaymentNotice", "PaymentReconciliation", "Communication", "CommunicationRequest", "Task",
            "SupplyDelivery", "SupplyRequest", "Organization", "Practitioner", "PractitionerRole",
            "RelatedPerson", "Location", "Device", "Medication"
        ]
    }
];

// 未列入五大類的 Resource Type 一律歸到此類，避免動態 type 遺漏
const OTHER_CATEGORY = {
    id: "other",
    label: "其他",
    icon: "fa-cubes",
    color: "#94a3b8",
    clinical: false,
    types: []
};

const CATEGORY_BY_TYPE = CLINICAL_CATEGORIES.reduce((map, category) => {
    category.types.forEach((type) => map.set(type, category));
    return map;
}, new Map());

function getCategoryForType(resourceType) {
    return CATEGORY_BY_TYPE.get(resourceType) || OTHER_CATEGORY;
}

function getAllCategories() {
    return [...CLINICAL_CATEGORIES, OTHER_CATEGORY];
}

/**
 * 取得 Resource 的臨床發生時間（盡量涵蓋各 type 常見欄位）
 */
function getClinicalDate(resource) {
    if (!resource) {
        return null;
    }
    const candidates = [
        resource.effectiveDateTime,
        resource.effectivePeriod && resource.effectivePeriod.start,
        resource.effectiveInstant,
        resource.occurrenceDateTime,
        resource.occurrencePeriod && resource.occurrencePeriod.start,
        resource.performedDateTime,
        resource.performedPeriod && resource.performedPeriod.start,
        resource.onsetDateTime,
        resource.onsetPeriod && resource.onsetPeriod.start,
        resource.period && resource.period.start,
        resource.actualPeriod && resource.actualPeriod.start,
        resource.billablePeriod && resource.billablePeriod.start,
        resource.authoredOn,
        resource.recordedDate,
        resource.started,
        resource.start,
        resource.issued,
        resource.dateAsserted,
        resource.whenHandedOver,
        resource.date,
        resource.created,
        resource.authored
    ];
    for (const value of candidates) {
        if (typeof value === "string" && value) {
            return value;
        }
    }
    return null;
}

function compareByClinicalDateDesc(a, b) {
    const dateA = getClinicalDate(a);
    const dateB = getClinicalDate(b);
    if (!dateA && !dateB) {
        return 0;
    }
    if (!dateA) {
        return 1;
    }
    if (!dateB) {
        return -1;
    }
    return new Date(dateB) - new Date(dateA);
}

class ResourceStore {
    constructor() {
        this.clear();
    }

    clear() {
        this.byKey = new Map();
        this.byType = new Map();
        this.fullUrlIndex = new Map();
        this.containedIndex = new Map();
        this.outgoing = new Map();
        this.incoming = new Map();
        this.unavailable = new Map();
        this.serverBase = "";
    }

    markUnavailable(key, reason) {
        this.unavailable.set(key, reason);
    }

    get size() {
        return this.byKey.size;
    }

    setServerBase(url) {
        this.serverBase = (url || "").replace(/\/+$/, "");
    }

    add(resource, fullUrl) {
        if (!resource || !resource.resourceType) {
            return null;
        }
        if (resource.resourceType === "OperationOutcome") {
            return null;
        }
        const key = getResourceKey(resource) || fullUrl || null;
        if (!key) {
            return null;
        }

        this.byKey.set(key, resource);
        if (!this.byType.has(resource.resourceType)) {
            this.byType.set(resource.resourceType, new Map());
        }
        this.byType.get(resource.resourceType).set(key, resource);

        if (fullUrl) {
            this.fullUrlIndex.set(fullUrl, key);
        }
        if (this.serverBase && getResourceKey(resource)) {
            this.fullUrlIndex.set(`${this.serverBase}/${key}`, key);
        }

        if (Array.isArray(resource.contained)) {
            resource.contained.forEach((child) => {
                if (child && child.id) {
                    this.containedIndex.set(`${key}#${child.id}`, child);
                }
            });
        }
        return key;
    }

    addBundle(bundle) {
        const entries = (bundle && Array.isArray(bundle.entry)) ? bundle.entry : [];
        let added = 0;
        entries.forEach((entry) => {
            if (entry && entry.search && entry.search.mode === "outcome") {
                return;
            }
            if (this.add(entry && entry.resource, entry && entry.fullUrl)) {
                added += 1;
            }
        });
        return added;
    }

    get(key) {
        return this.byKey.get(key) || this.containedIndex.get(key) || null;
    }

    has(key) {
        return this.byKey.has(key);
    }

    getTypes() {
        return Array.from(this.byType.keys()).filter((type) => this.byType.get(type).size > 0).sort();
    }

    getByType(type) {
        const bucket = this.byType.get(type);
        return bucket ? Array.from(bucket.values()) : [];
    }

    countByType(type) {
        const bucket = this.byType.get(type);
        return bucket ? bucket.size : 0;
    }

    getAll() {
        return Array.from(this.byKey.values());
    }

    /**
     * 相容舊程式的 resourcesByType 結構；baseTypes 會預先建立空陣列
     */
    toTypeMap(baseTypes = []) {
        const map = {};
        baseTypes.forEach((type) => {
            map[type] = [];
        });
        this.byType.forEach((bucket, type) => {
            map[type] = Array.from(bucket.values());
        });
        return map;
    }

    buildReferenceIndex() {
        this.outgoing = new Map();
        this.incoming = new Map();
        this.byKey.forEach((resource, sourceKey) => {
            const refs = extractReferencePaths(resource).map((ref) => {
                const resolved = resolveReference(this, ref.reference, sourceKey);
                return { ...ref, ...resolved, sourceKey };
            });
            this.outgoing.set(sourceKey, refs);
            refs.forEach((ref) => {
                if (ref.targetKey && (ref.status === "resolved" || ref.status === "contained")) {
                    if (!this.incoming.has(ref.targetKey)) {
                        this.incoming.set(ref.targetKey, []);
                    }
                    this.incoming.get(ref.targetKey).push(ref);
                }
            });
        });
    }

    getOutgoing(key) {
        return this.outgoing.get(key) || [];
    }

    getIncoming(key) {
        return this.incoming.get(key) || [];
    }

    getReferenceStats() {
        const stats = { total: 0, resolved: 0, contained: 0, missing: 0, forbidden: 0, external: 0, identifier: 0, invalid: 0 };
        this.outgoing.forEach((refs) => {
            refs.forEach((ref) => {
                stats.total += 1;
                stats[ref.status] = (stats[ref.status] || 0) + 1;
            });
        });
        return stats;
    }

    /**
     * 每個 Resource Type 的筆數、meta.profile 分布與 Reference 關聯
     * 也包含「被參照但未載入」的類型（count = 0），避免它們在畫面上消失
     */
    getTypeSummaries() {
        const summaries = new Map();
        const ensure = (type) => {
            if (!summaries.has(type)) {
                summaries.set(type, {
                    type,
                    count: this.countByType(type),
                    profiles: new Map(),
                    referencedBy: new Map(),
                    references: new Map(),
                    unresolved: { missing: new Set(), forbidden: new Set() }
                });
            }
            return summaries.get(type);
        };
        const increment = (map, key) => map.set(key, (map.get(key) || 0) + 1);

        this.getTypes().forEach((type) => {
            const summary = ensure(type);
            this.getByType(type).forEach((resource) => {
                const list = resource.meta && Array.isArray(resource.meta.profile) && resource.meta.profile.length
                    ? resource.meta.profile
                    : ["(未宣告 profile)"];
                list.forEach((profile) => increment(summary.profiles, profile));
            });
        });

        this.outgoing.forEach((refs, sourceKey) => {
            const sourceType = sourceKey.split("/")[0];
            refs.forEach((ref) => {
                const targetType = ref.targetType || (ref.targetKey && ref.targetKey.includes("/") ? ref.targetKey.split("/")[0] : null);
                if (!targetType || ref.status === "external" || ref.status === "contained") {
                    return;
                }
                const fieldPath = ref.path.replace(/\[\d+\]/g, "");
                increment(ensure(sourceType).references, targetType);
                const target = ensure(targetType);
                increment(target.referencedBy, fieldPath);
                if ((ref.status === "missing" || ref.status === "forbidden") && ref.targetKey) {
                    target.unresolved[ref.status].add(ref.targetKey);
                }
            });
        });

        return Array.from(summaries.values());
    }
}

/**
 * 記錄本次載入的來源、頁數、上限與失敗情形，供 UI 判斷資料是否完整
 */
class LoadStatus {
    constructor() {
        this.strategy = null;
        this.startedAt = new Date();
        this.finishedAt = null;
        this.everything = null;
        this.typeResults = [];
        this.referenceFollowUp = null;
    }

    beginReferenceFollowUp(requested, limit) {
        this.referenceFollowUp = {
            requested,
            limit,
            attempted: Math.min(requested, limit),
            fetched: 0,
            notFound: 0,
            forbidden: 0,
            failed: 0,
            byType: new Map(),
            recordFetched(type) {
                this.fetched += 1;
                this.byType.set(type, (this.byType.get(type) || 0) + 1);
            }
        };
        return this.referenceFollowUp;
    }

    beginEverything(pageSize, maxPages) {
        this.strategy = "everything";
        this.everything = {
            pageSize,
            maxPages,
            pages: 0,
            received: 0,
            serverTotal: null,
            hitLimit: false,
            truncatedByError: false,
            error: null,
            status: "loading"
        };
        return this.everything;
    }

    beginPerType() {
        this.strategy = "per-type";
        this.typeResults = [];
    }

    recordType(result) {
        this.typeResults.push(result);
    }

    finish() {
        this.finishedAt = new Date();
    }

    get failedTypes() {
        return this.typeResults.filter((item) => item.outcome === "failed");
    }

    get forbiddenTypes() {
        return this.typeResults.filter((item) => item.outcome === "forbidden");
    }

    get unsupportedTypes() {
        return this.typeResults.filter((item) => item.outcome === "unsupported");
    }

    get limitedTypes() {
        return this.typeResults.filter((item) => item.hitLimit);
    }

    get warnings() {
        const warnings = [];
        const everything = this.everything;
        if (this.strategy === "everything" && everything) {
            if (everything.hitLimit) {
                warnings.push(`已達 $everything 分頁上限（${everything.maxPages} 頁，已載入 ${everything.received} 筆），仍有後續資料未載入。`);
            }
            if (everything.truncatedByError) {
                warnings.push(`$everything 第 ${everything.pages + 1} 頁載入失敗，只取得前 ${everything.pages} 頁${everything.error ? `（${everything.error.message}）` : ""}。`);
            }
            if (typeof everything.serverTotal === "number" && everything.serverTotal > everything.received) {
                warnings.push(`伺服器回報共 ${everything.serverTotal} 筆，實際載入 ${everything.received} 筆。`);
            }
        }
        if (this.strategy === "per-type") {
            if (this.everything && this.everything.status === "failed") {
                warnings.push("伺服器不支援或拒絕 $everything，已改為逐一查詢 Resource Type，可能遺漏未列出的類型。");
            }
            if (this.forbiddenTypes.length) {
                warnings.push(`無權存取：${this.forbiddenTypes.map((item) => item.type).join("、")}`);
            }
            if (this.failedTypes.length) {
                warnings.push(`載入失敗：${this.failedTypes.map((item) => `${item.type}${item.status ? `(${item.status})` : ""}`).join("、")}`);
            }
            if (this.limitedTypes.length) {
                warnings.push(`已達分頁上限：${this.limitedTypes.map((item) => item.type).join("、")}`);
            }
        }
        const followUp = this.referenceFollowUp;
        if (followUp) {
            if (followUp.requested > followUp.limit) {
                warnings.push(`被參照但未載入的 Resource 有 ${followUp.requested} 筆，只補抓前 ${followUp.limit} 筆。`);
            }
            if (followUp.forbidden) {
                warnings.push(`有 ${followUp.forbidden} 筆被參照的 Resource 無權存取。`);
            }
            if (followUp.failed) {
                warnings.push(`有 ${followUp.failed} 筆被參照的 Resource 補抓失敗。`);
            }
        }
        return warnings;
    }

    get isComplete() {
        return this.warnings.length === 0;
    }
}

let resourceStore = new ResourceStore();
let loadStatus = new LoadStatus();

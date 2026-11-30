/*
 * Reference 解析：擷取欄位路徑並將 reference 分類
 *
 * status:
 *   resolved   - 指向已載入的 Resource
 *   contained  - 指向來源 Resource 內的 contained Resource
 *   missing    - 指向本伺服器（或 Bundle 內）但未載入或不存在的 Resource
 *   forbidden  - 補抓時伺服器回應 401/403（無權存取）
 *   external   - 指向其他伺服器的絕對 URL
 *   identifier - 只有 identifier 的 logical reference
 *   invalid    - 無法解析的格式
 */

const REFERENCE_SKIP_FIELDS = new Set(["resourceType", "id", "meta", "text", "contained"]);
const RELATIVE_REFERENCE_PATTERN = /^([A-Z][A-Za-z]+)\/([A-Za-z0-9\-.]{1,64})(\/_history\/[A-Za-z0-9\-.]{1,64})?$/;
const ABSOLUTE_REFERENCE_PATTERN = /^(https?:\/\/.+?)\/([A-Z][A-Za-z]+)\/([A-Za-z0-9\-.]{1,64})(\/_history\/[A-Za-z0-9\-.]{1,64})?$/;

function isReferenceObject(value) {
    return Boolean(value)
        && typeof value === "object"
        && !Array.isArray(value)
        && (typeof value.reference === "string" || (value.identifier && typeof value.identifier === "object" && ("display" in value || "type" in value)));
}

/**
 * 走訪 Resource，回傳每個 Reference 的欄位路徑，例如 Encounter.diagnosis[0].condition
 */
function extractReferencePaths(resource) {
    const results = [];
    if (!resource || typeof resource !== "object") {
        return results;
    }
    const rootType = resource.resourceType || "Resource";

    const walk = (value, path, field) => {
        if (!value || typeof value !== "object") {
            return;
        }
        if (Array.isArray(value)) {
            value.forEach((item, index) => walk(item, `${path}[${index}]`, field));
            return;
        }
        if (isReferenceObject(value)) {
            results.push({
                path,
                field,
                reference: typeof value.reference === "string" ? value.reference : null,
                identifier: value.identifier || null,
                display: value.display || "",
                declaredType: value.type || ""
            });
            return;
        }
        Object.entries(value).forEach(([key, child]) => {
            walk(child, `${path}.${key}`, key);
        });
    };

    Object.entries(resource).forEach(([key, value]) => {
        if (REFERENCE_SKIP_FIELDS.has(key)) {
            return;
        }
        walk(value, `${rootType}.${key}`, key);
    });
    return results;
}

function getUnavailableStatus(store, targetKey) {
    return store && store.unavailable && store.unavailable.get(targetKey) === "forbidden" ? "forbidden" : "missing";
}

function resolveReference(store, reference, sourceKey) {
    if (!reference) {
        return { status: "identifier", targetKey: null, targetType: null };
    }

    if (reference.startsWith("#")) {
        if (reference === "#") {
            return { status: "contained", targetKey: sourceKey || null, targetType: sourceKey ? sourceKey.split("/")[0] : null };
        }
        const containedKey = sourceKey ? `${sourceKey}${reference}` : null;
        const contained = containedKey && store ? store.get(containedKey) : null;
        return contained
            ? { status: "contained", targetKey: containedKey, targetType: contained.resourceType }
            : { status: "missing", targetKey: containedKey, targetType: null };
    }

    if (store && store.fullUrlIndex.has(reference)) {
        const targetKey = store.fullUrlIndex.get(reference);
        return { status: "resolved", targetKey, targetType: targetKey.split("/")[0] };
    }

    if (/^urn:(uuid|oid):/i.test(reference)) {
        return { status: "missing", targetKey: null, targetType: null };
    }

    const relative = reference.match(RELATIVE_REFERENCE_PATTERN);
    if (relative) {
        const targetKey = `${relative[1]}/${relative[2]}`;
        return {
            status: store && store.has(targetKey) ? "resolved" : getUnavailableStatus(store, targetKey),
            targetKey,
            targetType: relative[1]
        };
    }

    const absolute = reference.match(ABSOLUTE_REFERENCE_PATTERN);
    if (absolute) {
        const base = absolute[1].replace(/\/+$/, "");
        const targetKey = `${absolute[2]}/${absolute[3]}`;
        const isLocalServer = Boolean(store && store.serverBase) && base.toLowerCase() === store.serverBase.toLowerCase();
        if (store && store.has(targetKey)) {
            return { status: "resolved", targetKey, targetType: absolute[2] };
        }
        return {
            status: isLocalServer ? getUnavailableStatus(store, targetKey) : "external",
            targetKey: isLocalServer ? targetKey : reference,
            targetType: absolute[2]
        };
    }

    if (/^https?:\/\//i.test(reference)) {
        return { status: "external", targetKey: reference, targetType: null };
    }

    return { status: "invalid", targetKey: null, targetType: null };
}

/**
 * 給舊程式使用：只有解析成功才回傳 key
 */
function resolveReferenceKey(reference, sourceKey) {
    if (!reference || !resourceStore || !resourceStore.size) {
        return null;
    }
    const result = resolveReference(resourceStore, reference, sourceKey);
    return result.status === "resolved" ? result.targetKey : null;
}

export function matchesMonthlySOP(record) {
    return String(record && record.sopName || "")
        .trim()
        .toLocaleLowerCase() === "month sop";
}

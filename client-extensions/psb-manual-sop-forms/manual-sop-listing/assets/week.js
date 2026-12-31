export function matchesWeekSOP(record) {
    return String(record && record.sopName || "")
        .trim()
        .toLocaleLowerCase() === "week sop";
}

export function matchesWeekPolicy(record) {
    return String(record && record.policyName || "")
        .trim()
        .toLocaleLowerCase() === "week policy";
}

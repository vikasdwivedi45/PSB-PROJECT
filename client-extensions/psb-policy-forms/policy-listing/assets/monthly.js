export function matchesMonthlyPolicy(record) {
    return String(record && record.policyName || "")
        .trim()
        .toLocaleLowerCase() === "month policy";
}

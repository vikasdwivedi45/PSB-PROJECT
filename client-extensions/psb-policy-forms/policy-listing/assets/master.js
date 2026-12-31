export function matchesMasterPolicy(record) {
    return String(record && record.policyName || "")
        .trim()
        .toLocaleLowerCase() === "master policy";
}

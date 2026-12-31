export function matchesMasterSOP(record) {
    return String(record && record.sopName || "")
        .trim()
        .toLocaleLowerCase() === "master sop";
}

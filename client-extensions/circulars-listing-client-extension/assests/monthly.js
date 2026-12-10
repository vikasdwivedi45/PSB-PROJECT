export function matchesMonthlyCircular(record) {
    return String(record && record.circularName || "")
        .trim()
        .toLocaleLowerCase() === "month circular";
}

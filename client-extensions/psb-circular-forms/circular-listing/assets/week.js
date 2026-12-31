export function matchesWeekCircular(record) {
    return String(record && record.circularName || "")
        .trim()
        .toLocaleLowerCase() === "week circular";
}

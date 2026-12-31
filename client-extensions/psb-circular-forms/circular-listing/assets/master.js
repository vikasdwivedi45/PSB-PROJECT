export function matchesMasterCircular(record) {
    return String(record && record.circularName || "")
        .trim()
        .toLocaleLowerCase() === "master circular";
}

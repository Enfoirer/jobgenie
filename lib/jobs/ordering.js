// Both groups retain the existing newest-created order, including legacy rows.
export function sortApplications(jobs) {
  return [...jobs].sort((a, b) => Number(b.pinned === true) - Number(a.pinned === true)
    || (new Date(b.createdAt || 0).getTime() - new Date(a.createdAt || 0).getTime())
    || String(b._id).localeCompare(String(a._id)));
}

export const TAG_LIMIT = 10;
export const TAG_LENGTH = 30;
export const TAG_ERROR = 'Use up to 10 tags, each with 1–30 characters and no control characters.';
export const tagKey = (value) => value.normalize('NFC').toLowerCase();
export function normalizeTags(value) {
  if (!Array.isArray(value) || value.length > TAG_LIMIT) throw new Error(TAG_ERROR);
  const result = [], seen = new Set();
  for (const raw of value) {
    if (typeof raw !== 'string') throw new Error(TAG_ERROR);
    const tag = raw.normalize('NFC').trim().replace(/ +/g, ' ');
    if (!tag || tag.length > TAG_LENGTH || /[\u0000-\u001f\u007f-\u009f\u2028\u2029]/u.test(tag)) throw new Error(TAG_ERROR);
    const key = tagKey(tag);
    if (!seen.has(key)) { result.push(tag); seen.add(key); }
  }
  return result;
}
export function appendTag(tags, input) {
  if (!input.trim()) return normalizeTags(tags);
  const [tag] = normalizeTags([input]);
  return tags.some((existing) => tagKey(existing) === tagKey(tag)) ? normalizeTags(tags) : normalizeTags([...tags, tag]);
}
export function applicationTags(jobs) {
  const tags = new Map();
  for (const job of jobs) for (const tag of job.tags || []) if (!tags.has(tagKey(tag))) tags.set(tagKey(tag), tag);
  return [...tags.values()].sort((a, b) => a.localeCompare(b));
}
export const matchesTag = (job, selected) => !selected || (job.tags || []).some((tag) => tagKey(tag) === tagKey(selected));

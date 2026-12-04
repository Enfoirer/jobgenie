export const MAX_EXPORT_BYTES = 4 * 1024 * 1024;
export const MAX_EXPORT_ROWS = 5000;
export const EXPORT_KINDS = ['applications', 'history', 'tasks'];

export function exportError(message, status = 400) { throw Object.assign(new Error(message), { status }); }

export function exportOptions(params) {
  if ([...params.keys()].some(key => !['kind', 'timeZone', 'jobId'].includes(key))
    || ['kind', 'timeZone', 'jobId'].some(key => params.getAll(key).length > 1)) exportError('Invalid export options');
  const kind = params.get('kind'), requested = params.get('timeZone') ?? 'UTC', jobId = params.get('jobId');
  if (!EXPORT_KINDS.includes(kind)) exportError('Choose an export type');
  if (!requested || requested.length > 100) exportError('Choose a valid time zone');
  let timeZone;
  try { timeZone = new Intl.DateTimeFormat('en-US', { timeZone: requested }).resolvedOptions().timeZone; }
  catch { exportError('Choose a valid time zone'); }
  if (jobId !== null && !/^[a-f\d]{24}$/i.test(jobId)) exportError('Application not found', 404);
  return { kind, timeZone, jobId };
}

// Quoting protects CSV structure. The in-field tab protects formula-leading text
// in Excel; it is intentional data, including for IDs Excel could round.
export function csvCell(value, forceText = false) {
  let text = value === undefined || value === null ? '' : String(value);
  const significant = text.replace(/^[\s\p{Cc}\p{Cf}]*/u, '');
  if (text && (forceText || /^[=+\-@＝＋－＠]/u.test(significant) || /^[\t\r\n]/.test(text)
    || /^(?:0\d+|\d{15,})$/.test(text))) text = `\t${text}`;
  return `"${text.replaceAll('"', '""')}"`;
}

export function dateFormatter(timeZone) {
  const formatter = new Intl.DateTimeFormat('en-US', { timeZone, year: 'numeric', month: '2-digit', day: '2-digit',
    hour: '2-digit', minute: '2-digit', second: '2-digit', fractionalSecondDigits: 3, hourCycle: 'h23', timeZoneName: 'longOffset' });
  return value => {
    if (!value) return ['', ''];
    const date = new Date(value); if (!Number.isFinite(date.getTime())) return ['', ''];
    const parts = Object.fromEntries(formatter.formatToParts(date).map(part => [part.type, part.value]));
    const offset = parts.timeZoneName === 'GMT' ? '+00:00' : parts.timeZoneName.replace(/^GMT/, '');
    return [date.toISOString(), `${parts.year}-${parts.month}-${parts.day} ${parts.hour}:${parts.minute}:${parts.second}.${parts.fractionalSecond} ${offset}`];
  };
}

const text = (name, read = row => row[name]) => ({ name, read });
const id = (name, read) => ({ name, read, forceText: true });
const dates = (name, read) => [text(`${name}_utc`, (row, format) => format(read(row))[0]), text(`${name}_local`, (row, format) => format(read(row))[1])];
const shared = [id('application_id', row => row.application?._id ?? row._id), text('company', row => row.application?.company ?? row.company), text('position', row => row.application?.position ?? row.position)];
export const COLUMNS = {
  applications: [...shared, text('location'), text('status'), text('application_source', row => row.applicationSource), text('job_url', row => row.jobUrl), text('notes'),
    ...dates('date_applied', row => row.dateApplied), ...dates('created_at', row => row.createdAt), ...dates('archived_at', row => row.archivedAt)],
  history: [id('history_id', row => row._id), ...shared, text('status'), text('interview_stage', row => row.interviewStage), text('notes'),
    text('affects_current_status', row => row.statusApplied !== false), ...dates('event_at', row => row.date),
    ...dates('scheduled_at', row => row.scheduledTime), ...dates('deadline', row => row.deadline), ...dates('created_at', row => row.createdAt),
    text('source_provider', row => row.source?.provider), text('source_event_type', row => row.source?.eventType), ...dates('source_received_at', row => row.source?.receivedAt)],
  tasks: [id('task_id', row => row._id), ...shared, text('title'), text('notes'), text('completed', row => !!row.completedAt), text('reminder_enabled', row => row.reminderEnabled !== false),
    ...dates('deadline', row => row.dueAt), ...dates('completed_at', row => row.completedAt), ...dates('created_at', row => row.createdAt), ...dates('updated_at', row => row.updatedAt)],
};

export function csvBuilder(kind, timeZone, { maxBytes = MAX_EXPORT_BYTES, maxRows = MAX_EXPORT_ROWS } = {}) {
  const columns = [...COLUMNS[kind], text('export_time_zone', () => timeZone)];
  const chunks = [Buffer.from('\uFEFF' + columns.map(column => csvCell(column.name)).join(',') + '\r\n', 'utf8')];
  const format = dateFormatter(timeZone); let bytes = chunks[0].length, count = 0;
  return {
    append(row) {
      if (count >= maxRows) exportError('This export is too large. Choose a single application and retry (maximum 5,000 rows and 4 MB per file).', 413);
      const chunk = Buffer.from(columns.map(column => csvCell(column.read(row, format), column.forceText)).join(',') + '\r\n', 'utf8');
      if (bytes + chunk.length > maxBytes) exportError('This export is too large. Choose a single application and retry (maximum 5,000 rows and 4 MB per file).', 413);
      chunks.push(chunk); bytes += chunk.length; count++;
    },
    finish: () => ({ data: Buffer.concat(chunks, bytes), count }),
  };
}

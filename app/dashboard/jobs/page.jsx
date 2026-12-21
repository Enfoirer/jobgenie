// app/dashboard/jobs/page.jsx
'use client';

import { useState, useEffect } from 'react';
import Link from 'next/link';
import { DragDropContext, Droppable, Draggable } from '@hello-pangea/dnd';
import { COLUMNS, COLUMN_NAMES } from '@/lib/mockData';
import StatusChangeModal from '@/components/StatusChangeModal';
import JobTimeline from '@/components/JobTimeline';
import EditJobModal from '@/components/EditJobModal';
import BulkActions from '@/components/BulkActions';
import { sortApplications } from '@/lib/jobs/ordering';
import { applicationTags, matchesTag, tagKey } from '@/lib/jobs/tags';

export default function JobsPage() {
  const [jobsData, setJobsData] = useState({ jobs: [] });
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const [selectedJob, setSelectedJob] = useState(null);
  const [showStatusModal, setShowStatusModal] = useState(false);
  const [showTimeline, setShowTimeline] = useState(false);
  const [showEditModal, setShowEditModal] = useState(false);
  const [suggestedStatus, setSuggestedStatus] = useState(null);
  const [hideRejected, setHideRejected] = useState(false);
  const [archived, setArchived] = useState(false);
  const [selected, setSelected] = useState([]);
  const [bulkBusy, setBulkBusy] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [pinBusy, setPinBusy] = useState(false);
  const [pinError, setPinError] = useState(null);
  const [tagFilter, setTagFilter] = useState('');
  const viewJobs = sortApplications(jobsData.jobs.filter((job) => Boolean(job.archivedAt) === archived));
  const filteredJobs = viewJobs.filter((job) => matchesTag(job, tagFilter));
  const tagOptions = applicationTags(jobsData.jobs);
  if (tagFilter) {
    const index = tagOptions.findIndex((tag) => tagKey(tag) === tagKey(tagFilter));
    if (index < 0) tagOptions.push(tagFilter); else tagOptions[index] = tagFilter;
  }
  const selectable = filteredJobs.filter((job) => !hideRejected || job.status !== 'rejected');
  const toggle = (id) => setSelected((ids) => ids.includes(id) ? ids.filter((value) => value !== id) : ids.length < 50 ? [...ids, id] : ids);


  useEffect(() => {
    // Fetch jobs from API
    const fetchJobs = async () => {
      try {
        console.log('Fetching jobs from API');
        setLoading(true);
        
        const response = await fetch('/api/jobs?includeArchived=true');
        
        if (!response.ok) {
          throw new Error('Failed to fetch jobs');
        }
        
        const data = await response.json();
        setJobsData(data);
      } catch (error) {
        console.error('Error fetching jobs:', error);
        setError('Failed to load your job applications. Please try again later.');
      } finally {
        setLoading(false);
      }
    };

    fetchJobs();
  }, []);

  const handleDragEnd = async (result) => {
    if (bulkBusy || pinBusy || selected.length) return;
    const { destination, source, draggableId } = result;

    // If dropped outside a droppable area
    if (!destination) return;

    // If dropped in the same position
    if (
      destination.droppableId === source.droppableId
    ) return;

    console.log(`Moving job ${draggableId} from ${source.droppableId} to ${destination.droppableId}`);

    // Find the job being dragged
    const job = jobsData.jobs.find(job => job._id === draggableId);
    
    if (!job) {
      console.error(`Job with ID ${draggableId} not found`);
      return;
    }
    
    // Show the status change modal
    setSelectedJob(job);
    setSuggestedStatus(destination.droppableId);
    setShowStatusModal(true);
  };

  const handleJobUpdate = (job) => {
    setJobsData((previous) => ({ ...previous, jobs: previous.jobs.map((entry) => entry._id === job._id ? job : entry) }));
    setSelectedJob(job);
  };
  const handlePin = async (job) => {
    if (pinBusy || bulkBusy || deleting) return;
    setPinBusy(true); setPinError(null);
    try {
      const response = await fetch(`/api/jobs/${job._id}`, {
        method: 'PATCH', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ pinned: job.pinned !== true }),
      });
      if (!response.ok) throw new Error('Unable to update pin');
      const data = await response.json();
      setJobsData((previous) => ({ ...previous, jobs: previous.jobs.map((entry) => entry._id === job._id ? data.job : entry) }));
    } catch { setPinError('Unable to update the pin. Please try again.'); }
    finally { setPinBusy(false); }
  };

  if (loading) {
    return (
      <div className="flex items-center justify-center h-64">
        <div className="text-center">
          <div className="w-12 h-12 border-4 border-blue-400 border-t-transparent rounded-full animate-spin mx-auto"></div>
          <p className="mt-4 text-gray-600">Loading your job applications...</p>
        </div>
      </div>
    );
  }

  if (error) {
    return (
      <div className="flex items-center justify-center h-64">
        <div className="text-center">
          <div className="text-red-500 mb-2">
            <svg className="w-12 h-12 mx-auto" fill="none" stroke="currentColor" viewBox="0 0 24 24" xmlns="http://www.w3.org/2000/svg">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M12 8v4m0 4h.01M21 12a9 9 0 11-18 0 9 9 0 0118 0z"></path>
            </svg>
          </div>
          <p className="text-gray-800 font-medium">{error}</p>
          <button 
            onClick={() => window.location.reload()} 
            className="mt-4 px-4 py-2 bg-blue-500 text-white rounded hover:bg-blue-600"
          >
            Try Again
          </button>
        </div>
      </div>
    );
  }

  // Group jobs by status
  const columns = {
    [COLUMNS.APPLIED]: filteredJobs.filter(job => job.status === COLUMNS.APPLIED),
    [COLUMNS.INTERVIEWING]: filteredJobs.filter(job => job.status === COLUMNS.INTERVIEWING),
    [COLUMNS.OFFER]: filteredJobs.filter(job => job.status === COLUMNS.OFFER),
    [COLUMNS.REJECTED]: filteredJobs.filter(job => job.status === COLUMNS.REJECTED),
  };

  // Filter out rejected column if hideRejected is true
  const displayedColumns = hideRejected 
    ? Object.keys(columns).filter(columnId => columnId !== COLUMNS.REJECTED)
    : Object.keys(columns);

  // Count total applications
  const totalApplications = viewJobs.length;
  const visibleApplications = hideRejected 
    ? filteredJobs.filter(job => job.status !== COLUMNS.REJECTED).length
    : filteredJobs.length;

  let emptyState;
  if (jobsData.jobs.length === 0) {
    emptyState = {
      title: 'No applications yet',
      description: 'Add the company and role you applied for. You can then track progress, save interview times and link the documents you used.',
      action: 'Create your first application',
    };
  } else if (tagFilter) {
    emptyState = { title: 'No applications match this filter', description: 'Clear the tag filter or show rejected applications to see more results.', action: 'Clear filters' };
  } else if (viewJobs.length > 0) {
    emptyState = {
      title: 'No applications match this filter',
      description: 'Rejected applications are hidden. Show them to see the applications in this view.',
      action: 'Show rejected applications',
    };
  } else if (archived) {
    emptyState = {
      title: 'No archived applications',
      description: 'Applications you archive will appear here. You can restore them to your active board at any time.',
      action: 'View active applications',
    };
  } else {
    emptyState = {
      title: 'Your applications are archived',
      description: 'Open the archived view to find your applications and restore any you want to keep tracking.',
      action: 'View archived applications',
    };
  }

  return (
    <div className="space-y-6" data-feedback-busy={Boolean(selected.length || bulkBusy || deleting || pinBusy)}>
      {pinError && <p role="alert" className="text-sm text-red-700">{pinError}</p>}
      <div className="border-b border-gray-200 pb-3">
        <div className="flex flex-wrap justify-between items-center gap-3">
          <div>
            <h1 className="text-2xl font-semibold text-gray-800">Job Applications</h1>
            <p className="mt-1 text-sm text-gray-500">
              Track your applications across different stages
            </p>
          </div>
          {jobsData.jobs.length > 0 && <div className="flex items-center">
            <label className="flex items-center space-x-2 text-sm text-gray-700">
              <input 
                type="checkbox" 
                checked={hideRejected} 
                disabled={bulkBusy} onChange={() => { setHideRejected(!hideRejected); setSelected([]); }}
                className="rounded border-gray-300 text-blue-600 focus:ring-blue-500"
              />
              <span>Hide rejected applications</span>
            </label>
          </div>}
        </div>
        <div className="mt-2">
          <span className="text-sm text-gray-500">
            Showing {visibleApplications} of {totalApplications} applications
            {hideRejected && !tagFilter && totalApplications !== visibleApplications &&
              ` (${totalApplications - visibleApplications} rejected hidden)`
            }
          </span>
        </div>
      </div>
      {jobsData.jobs.length > 0 && <div className="flex flex-wrap items-center gap-3">
        <label className="flex min-w-0 max-w-full flex-wrap items-center gap-2 text-sm text-gray-700">Filter by tag
          <select aria-label="Filter by tag" value={tagFilter} disabled={bulkBusy} className="ml-2 max-w-full rounded border-gray-300" onChange={(event) => { setTagFilter(event.target.value); setSelected([]); }}>
            <option value="">All tags</option>{tagOptions.map((tag) => <option key={tagKey(tag)} value={tag}>{tag}</option>)}
          </select>
        </label>
        {tagFilter && <button type="button" disabled={bulkBusy} onClick={() => { setTagFilter(''); setSelected([]); }} className="min-h-11 text-sm text-blue-700">Clear tag filter</button>}
      </div>}
      
      {jobsData.jobs.length > 0 && <div className="flex flex-wrap items-center gap-3">
        <label><input type="checkbox" checked={archived} disabled={bulkBusy} onChange={(event) => { setArchived(event.target.checked); setSelected([]); }} /> Show archived applications</label>
        <span className="text-sm text-gray-500">Archive preserves history and analytics, and hides schedules and reminders until restored.</span>
      </div>}
      {visibleApplications === 0 ? <section aria-labelledby="applications-empty-title" data-empty-state="applications" className="rounded-lg border bg-white px-6 py-10 sm:p-12">
        <h2 id="applications-empty-title" className="text-xl font-semibold text-gray-900">{emptyState.title}</h2>
        <p className="mt-3 max-w-xl text-sm leading-relaxed text-gray-600">{emptyState.description}</p>
        {jobsData.jobs.length === 0 ? <Link href="/dashboard/add" className="mt-6 inline-flex min-h-11 items-center rounded bg-blue-600 px-4 py-2 text-sm font-medium text-white hover:bg-blue-700">{emptyState.action}</Link>
          : <button type="button" className="mt-6 min-h-11 rounded border px-4 py-2 text-sm font-medium text-blue-700 hover:bg-blue-50" onClick={() => {
            if (viewJobs.length === 0 && !tagFilter) setArchived(!archived);
            setHideRejected(false); setTagFilter(''); setSelected([]);
          }}>{emptyState.action}</button>}
      </section> : <>
      <BulkActions records={selectable} selected={selected} onSelect={setSelected} busy={bulkBusy || pinBusy} onBusy={setBulkBusy}
        endpoint="/api/jobs/bulk" actions={[
          { value: archived ? 'restore' : 'archive', label: archived ? 'Restore applications' : 'Archive applications' },
          ...Object.keys(COLUMN_NAMES).map((status) => ({ value: status, action: 'status', status, label: `Set status: ${COLUMN_NAMES[status]}`, description: 'A history entry is added only when the status changes.' })),
        ]} onComplete={async (data) => {
          const changed = new Map(data.results.filter((item) => item.success).map((item) => [item.id, item.job]));
          setJobsData((previous) => ({ jobs: previous.jobs.map((job) => changed.get(job._id) || job) }));
          window.dispatchEvent(new Event('jobgenie:schedule-changed'));
        }} />
      <DragDropContext onDragEnd={handleDragEnd}>
        <div className={`grid grid-cols-1 ${displayedColumns.length === 4 ? 'md:grid-cols-4' : 'md:grid-cols-3'} gap-6`}>
          {displayedColumns.map(columnId => (
            <div key={columnId} className="bg-white rounded-lg shadow">
              <div className={`px-4 py-3 border-b border-gray-200 ${
                columnId === COLUMNS.OFFER 
                  ? 'bg-green-50' 
                  : columnId === COLUMNS.REJECTED 
                    ? 'bg-red-50' 
                    : columnId === COLUMNS.INTERVIEWING 
                      ? 'bg-yellow-50' 
                      : 'bg-blue-50'
              }`}>
                <h2 className="text-lg font-medium text-gray-800">{COLUMN_NAMES[columnId]}</h2>
                <p className="text-sm text-gray-500">{columns[columnId].length} applications</p>
              </div>
              
              <Droppable droppableId={columnId}>
                {(provided, snapshot) => (
                  <div
                    ref={provided.innerRef}
                    {...provided.droppableProps}
                    className={`p-4 min-h-80 ${
                      snapshot.isDraggingOver ? 'bg-blue-50' : ''
                    }`}
                  >
                    {columns[columnId].length === 0 && (
                      <div className="text-center py-4 text-gray-500 text-sm">
                        No jobs in this column
                      </div>
                    )}
                    
                    {columns[columnId].map((job, index) => (
                      <Draggable isDragDisabled={bulkBusy || pinBusy || selected.length > 0} key={job._id} draggableId={job._id} index={index}>
                        {(provided, snapshot) => (
                          <div
                            ref={provided.innerRef}
                            {...provided.draggableProps}
                            {...provided.dragHandleProps}
                            className={`bg-white rounded-lg border ${
                              snapshot.isDragging ? 'shadow-lg border-blue-300' : 'border-gray-200'
                            } p-4 mb-3 cursor-pointer hover:border-blue-300 hover:shadow-md transition-all duration-200`}
                            onClick={() => {
                              if (bulkBusy) return;
                              setSelectedJob(job);
                              setShowTimeline(true);
                            }}
                          >
                            <label onClick={(event) => event.stopPropagation()} className="mb-2 flex items-center gap-2 text-xs text-gray-600">
                              <input aria-label={`Select ${job.company}`} type="checkbox" checked={selected.includes(job._id)} disabled={bulkBusy || (!selected.includes(job._id) && selected.length >= 50)} onChange={() => toggle(job._id)} /> Select
                            </label>
                            <div className="flex justify-between items-start">
                              <div className="min-w-0 flex-1">
                                <h3 className="font-medium text-gray-800">{job.company}</h3>
                                {job.pinned === true && <span className="text-xs font-medium text-blue-700">Pinned</span>}
                                {!!job.tags?.length && <div aria-label="Tags" className="mt-2 flex flex-wrap gap-1">{job.tags.map((tag) => <span key={tag} className="max-w-full break-words rounded bg-blue-50 px-2 py-1 text-xs text-blue-800">{tag}</span>)}</div>}
                                <p className="text-sm text-gray-600">{job.position}</p>
                                <p className="text-xs text-gray-500 mt-1">{job.location}</p>
                                {/^https?:\/\//i.test(job.jobUrl || '') && <a href={job.jobUrl} target="_blank" rel="noopener noreferrer"
                                  onClick={(event) => event.stopPropagation()} className="mt-1 inline-block text-xs text-blue-600 hover:underline">Job Posting ↗</a>}
                              </div>
                              <div>
                                <span className="inline-flex items-center px-2.5 py-0.5 rounded-full text-xs font-medium bg-blue-100 text-blue-800">
                                  {job.applicationSource}
                                </span>
                              </div>
                            </div>
                            
                            <div className="mt-3 pt-3 border-t border-gray-100 flex justify-between items-center">
                              <p className="text-xs text-gray-500">Applied: {new Date(job.dateApplied).toLocaleDateString()}</p>
                              <div className="flex flex-wrap justify-end gap-2">
                                <button type="button" aria-label={`${job.pinned === true ? 'Unpin' : 'Pin'} ${job.company}`} aria-pressed={job.pinned === true}
                                  disabled={bulkBusy || deleting || pinBusy} onClick={(event) => { event.stopPropagation(); handlePin(job); }}
                                  className="min-h-11 px-1 text-xs text-blue-600 hover:text-blue-800">{job.pinned === true ? 'Unpin' : 'Pin'}</button>
                                <button disabled={bulkBusy || pinBusy} onClick={(event) => { event.stopPropagation(); setSelectedJob(job); setShowEditModal(true); }}
                                  className="text-xs text-blue-600 hover:text-blue-800">Edit Job</button>
                                <button disabled={bulkBusy || pinBusy}
                                  onClick={(e) => {
                                    e.stopPropagation(); // Prevent opening timeline
                                    setSelectedJob(job);
                                    setSuggestedStatus(null);
                                    setShowStatusModal(true);
                                  }}
                                  className="text-xs text-blue-600 hover:text-blue-800"
                                >
                                  Update Status
                                </button>
                                <button disabled={bulkBusy || pinBusy}
                                  onClick={(e) => {
                                    e.stopPropagation(); // Prevent opening timeline
                                    if (confirm('Are you sure you want to delete this job application?')) {
                                      handleDeleteJob(job._id);
                                    }
                                  }}
                                  className="text-xs text-red-600 hover:text-red-800"
                                >
                                  Delete
                                </button>
                              </div>
                            </div>
                            
                            {job.notes && (
                              <div className="mt-2 text-xs text-gray-600 bg-gray-50 p-2 rounded">
                                {job.notes}
                              </div>
                            )}
                          </div>
                        )}
                      </Draggable>
                    ))}
                    {provided.placeholder}
                  </div>
                )}
              </Droppable>
            </div>
          ))}
        </div>
      </DragDropContext>
      </>}

      {/* Status Change Modal */}
      {showStatusModal && selectedJob && (
        <StatusChangeModal 
          job={selectedJob} 
          suggestedStatus={suggestedStatus}
          onClose={() => setShowStatusModal(false)} 
          onStatusChange={handleJobUpdate}
        />
      )}

      {showEditModal && selectedJob && <EditJobModal key={selectedJob._id} job={selectedJob}
        onClose={() => setShowEditModal(false)} onUpdate={handleJobUpdate} />}

      {/* Timeline Modal */}
      {showTimeline && selectedJob && (
        <JobTimeline 
          jobId={selectedJob._id} 
          onJobUpdate={handleJobUpdate}
          onClose={() => setShowTimeline(false)} 
        />
      )}
    </div>
  );

  // Helper function to delete a job
  async function handleDeleteJob(jobId) {
    setDeleting(true);
    try {
      const response = await fetch(`/api/jobs/${jobId}`, {
        method: 'DELETE'
      });
      
      if (response.ok) {
        window.dispatchEvent(new Event('jobgenie:schedule-changed'));
        // Remove the job from state
        setJobsData({ 
          jobs: jobsData.jobs.filter(j => j._id !== jobId) 
        });
        alert('Job deleted successfully');
      } else {
        throw new Error('Failed to delete job');
      }
    } catch (error) {
      console.error('Error deleting job:', error);
      alert('Failed to delete job. Please try again.');
    } finally { setDeleting(false); }
  }
}

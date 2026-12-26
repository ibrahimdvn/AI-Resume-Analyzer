import { matchJob } from './analyzer.js'

const SOURCES = [
  { name: 'Jobicy', url: 'https://jobicy.com/api/jobs?count=100' },
  { name: 'Arbeitnow', url: 'https://www.arbeitnow.com/api/job-board-api' },
]
const CACHE_MS = 15 * 60 * 1000
let cache = null

function validListingUrl(value, host) {
  try {
    const url = new URL(value)
    return url.protocol === 'https:' && url.hostname === host && url.pathname.startsWith('/jobs/') &&
      !url.username && !url.password && !url.port
  } catch {
    return false
  }
}

function normalizeJob(job, source) {
  if (!job || typeof job !== 'object') return null
  const isJobicy = source === 'Jobicy'
  const id = isJobicy ? job.id : job.slug
  const title = isJobicy ? job.jobTitle : job.title
  const company = isJobicy ? job.companyName : job.company_name
  const description = isJobicy ? job.jobDescription : job.description
  const host = isJobicy ? 'jobicy.com' : 'www.arbeitnow.com'
  if ((typeof id !== 'string' && typeof id !== 'number') ||
      typeof title !== 'string' || !title.trim() ||
      typeof company !== 'string' || !company.trim() ||
      typeof description !== 'string' || !validListingUrl(job.url, host)) return null
  const location = isJobicy ? job.jobGeo : job.location
  const types = isJobicy ? job.jobType : job.job_types
  const timestamp = new Date(typeof job.created_at === 'number' ? job.created_at * 1000 : NaN)
  const date = isJobicy ? job.pubDate : (Number.isFinite(timestamp.getTime()) ? timestamp.toISOString() : '')
  return {
    id: `${source.toLowerCase()}:${String(id).slice(0, 180)}`,
    url: job.url,
    jobTitle: title.trim().slice(0, 300),
    companyName: company.trim().slice(0, 300),
    jobDescription: description,
    jobGeo: typeof location === 'string' ? location.slice(0, 300) : '',
    jobType: Array.isArray(types) ? types.filter((item) => typeof item === 'string').slice(0, 10).map((item) => item.slice(0, 100)) : [],
    pubDate: typeof date === 'string' ? date.slice(0, 40) : '',
    remote: isJobicy || job.remote === true,
  }
}

async function fetchSource(source, signal) {
  const controller = new AbortController()
  const cancel = () => controller.abort()
  if (signal?.aborted) cancel()
  else signal?.addEventListener('abort', cancel, { once: true })
  const timeout = setTimeout(cancel, 15000)
  try {
    const response = await fetch(source.url, { signal: controller.signal, referrerPolicy: 'no-referrer' })
    if (!response.ok) throw new Error(`${source.name}: HTTP ${response.status}`)
    const payload = await response.json()
    const items = source.name === 'Jobicy' ? payload?.jobs : payload?.data
    if (!Array.isArray(items)) throw new Error(`${source.name}: geçersiz yanıt`)
    const jobs = items.map((item) => normalizeJob(item, source.name)).filter(Boolean)
    if (jobs.length !== items.length) console.warn(`${source.name}: geçersiz ilanlar gösterilmedi.`)
    return jobs
  } finally {
    clearTimeout(timeout)
    signal?.removeEventListener('abort', cancel)
  }
}

export async function getJobListings(signal) {
  if (cache && Date.now() - cache.fetchedAt < CACHE_MS) return cache.value
  const outcomes = await Promise.allSettled(SOURCES.map((source) => fetchSource(source, signal)))
  if (signal?.aborted) throw new DOMException('İstek iptal edildi.', 'AbortError')
  const failures = outcomes.filter((outcome) => outcome.status === 'rejected')
  for (const failure of failures) console.error('İlan kaynağı alınamadı:', failure.reason)
  if (failures.length === SOURCES.length) throw new Error('İş ilanları alınamadı. Bağlantınızı kontrol edip tekrar deneyin.')
  const jobs = outcomes.flatMap((outcome) => outcome.status === 'fulfilled' ? outcome.value : [])
  const value = { jobs: [...new Map(jobs.map((job) => [job.url, job])).values()], partial: failures.length > 0 }
  if (!value.partial) cache = { value, fetchedAt: Date.now() }
  return value
}

export function rankJobListings(jobs, resumeText) {
  return jobs.map((job) => {
    const jobText = `${job.jobTitle} ${job.jobDescription.replace(/<[^>]*>/g, ' ')}`
    return { job, match: matchJob(resumeText, jobText) }
  }).filter(({ match }) => match.matched.length > 0)
    .sort((a, b) => b.match.matched.length - a.match.matched.length ||
      (Date.parse(b.job.pubDate) || 0) - (Date.parse(a.job.pubDate) || 0))
}

export function summarizeMatches(results) {
  return results.slice(0, 100).map(({ job, match }) => ({
    job: {
      id: job.id, url: job.url, jobTitle: job.jobTitle, companyName: job.companyName,
      jobGeo: job.jobGeo, jobType: job.jobType, pubDate: job.pubDate, remote: job.remote,
    },
    matched: match.matched,
  }))
}

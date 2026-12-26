import { test } from 'node:test'
import assert from 'node:assert/strict'
import { getJobListings, rankJobListings, summarizeMatches } from './jobListings.js'

test('ilanlar yalnızca ortak beceri varsa sayıya ve tarihe göre sıralanır', () => {
  const jobs = [
    { id: 1, jobTitle: 'Developer', jobDescription: '<p>Python</p>', pubDate: '2026-01-03' },
    { id: 2, jobTitle: 'Developer', jobDescription: '<p>Python and SQL</p>', pubDate: '2026-01-01' },
    { id: 3, jobTitle: 'Developer', jobDescription: '<p>Docker</p>', pubDate: '2026-01-04' },
    { id: 4, jobTitle: 'Developer', jobDescription: '<p>Python</p>', pubDate: '2026-01-02' },
  ]
  const ranked = rankJobListings(jobs, 'Python ve SQL kullandım.')
  assert.deepEqual(ranked.map(({ job }) => job.id), [2, 1, 4])
  assert.deepEqual(ranked[0].match.matched, ['python', 'sql'])
  assert.deepEqual(rankJobListings(jobs, 'Beceri belirtilmedi.'), [])
})

test('kaynak hataları bildirilir, iki kaynak birleştirilir ve CV metni kaydedilmez', async () => {
  const originalFetch = globalThis.fetch
  const originalWarn = console.warn
  const originalError = console.error
  try {
    console.error = () => {}
    globalThis.fetch = async () => ({ ok: false, status: 503 })
    await assert.rejects(getJobListings(), /İş ilanları alınamadı/)
    globalThis.fetch = async (url, options) => {
      assert.equal(options.referrerPolicy, 'no-referrer')
      if (url.includes('jobicy.com')) return { ok: true, json: async () => ({ jobs: [
        { id: 1, jobTitle: 'Developer', companyName: 'Test', jobDescription: 'Python', url: 'https://jobicy.com/jobs/1-test' },
        { id: 2, jobTitle: 'Developer', companyName: 'Test', jobDescription: 'Python', url: 'https://example.test/jobs/2' },
      ] }) }
      assert.equal(url, 'https://www.arbeitnow.com/api/job-board-api')
      return { ok: true, json: async () => ({ data: [
        { slug: 'test', title: 'Engineer', company_name: 'Other', description: 'Python and SQL', url: 'https://www.arbeitnow.com/jobs/companies/test/role' },
      ] }) }
    }
    console.warn = () => {}
    const { jobs, partial } = await getJobListings()
    assert.equal(partial, false)
    assert.deepEqual(jobs.map((job) => job.id), ['jobicy:1', 'arbeitnow:test'])
    const summary = summarizeMatches(rankJobListings(jobs, 'Python ve SQL kullandım.'))
    assert.deepEqual(summary.map((entry) => entry.job.id), ['arbeitnow:test', 'jobicy:1'])
    assert.equal(JSON.stringify(summary).includes('Python ve SQL kullandım.'), false)
    assert.equal('jobDescription' in summary[0].job, false)
  } finally {
    globalThis.fetch = originalFetch
    console.warn = originalWarn
    console.error = originalError
  }
})

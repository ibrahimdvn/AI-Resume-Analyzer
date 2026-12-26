import { test } from 'node:test'
import assert from 'node:assert/strict'
import { historyKey, readRecords, readUserHistory } from './historyStorage.js'

test('analiz kayıtları hesap kimliğiyle ayrılır ve eski kayıtlar otomatik atanmaz', () => {
  const entries = new Map([
    ['resume-history', JSON.stringify([{ id: 'legacy' }])],
    [historyKey(1), JSON.stringify([{ id: 'first' }])],
  ])
  const storage = { getItem: (key) => entries.get(key) ?? null }
  assert.deepEqual(readUserHistory(storage, 1), [{ id: 'first' }])
  assert.deepEqual(readUserHistory(storage, 2), [])
  assert.deepEqual(readRecords(storage, 'resume-history'), [{ id: 'legacy' }])
  assert.throws(() => historyKey(null))
})

test('geçersiz analiz geçmişi reddedilir', () => {
  assert.throws(() => readRecords({ getItem: () => '{"broken": true}' }, historyKey(1)))
})

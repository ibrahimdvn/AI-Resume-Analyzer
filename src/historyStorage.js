export function historyKey(userId) {
  if (!Number.isSafeInteger(userId) || userId < 1) throw new Error('Geçersiz kullanıcı kimliği.')
  return `resume-history:${userId}`
}

export function readRecords(storage, key) {
  const raw = storage.getItem(key)
  if (raw === null) return []
  const records = JSON.parse(raw)
  if (!Array.isArray(records) || records.some((item) => !item || typeof item.id !== 'string')) {
    throw new Error('Analiz geçmişi geçersiz biçimde saklanmış.')
  }
  return records
}

export function readUserHistory(storage, userId) {
  return userId == null ? [] : readRecords(storage, historyKey(userId))
}


import { test } from 'node:test'
import assert from 'node:assert/strict'
import { matchJob } from './analyzer.js'

test('yüklenen CV hedef ilandaki becerilerle karşılaştırılır', () => {
  const result = matchJob('Python ve SQL ile veri analizi yaptım.', 'Python ve Docker deneyimi aranıyor.')
  assert.deepEqual(result.matched, ['python'])
  assert.deepEqual(result.missing, ['docker'])
  assert.equal(result.score, 50)
})

test('kısmi sözcükler beceri olarak eşleşmez; İngilizce büyük harfler tanınır', () => {
  const result = matchJob('JAVASCRIPT ve CI/CD tecrübem var.', 'Java, SQL ve CI/CD aranıyor.')
  assert.deepEqual(result.matched, ['ci/cd'])
  assert.deepEqual(result.missing, ['sql', 'java'])
})

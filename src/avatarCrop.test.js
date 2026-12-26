import { test } from 'node:test'
import assert from 'node:assert/strict'
import { cropGeometry } from './avatarCrop.js'

test('kırpma yakınlaştırma ve konuma göre kare alanı tamamen doldurur', () => {
  assert.deepEqual(cropGeometry(400, 200, 1, 0, 0), { x: -140, y: 0, width: 560, height: 280 })
  assert.deepEqual(cropGeometry(400, 200, 1, 100, 0), { x: 0, y: 0, width: 560, height: 280 })
  assert.deepEqual(cropGeometry(200, 400, 2, 0, -100), { x: -140, y: -840, width: 560, height: 1120 })
})

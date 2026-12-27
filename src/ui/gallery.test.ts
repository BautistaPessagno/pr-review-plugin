import { assert, test } from 'orca/testing'
import { applyAction, clampIndex, counterText, galleryKeyAction, neighbours, stepIndex } from './gallery.ts'

test('indexes stay inside the gallery', () => {
  assert.equal(clampIndex(3, 5), 3)
  assert.equal(clampIndex(-2, 5), 0)
  assert.equal(clampIndex(9, 5), 4)
  assert.equal(clampIndex(2.7, 5), 2)
  assert.equal(clampIndex(Number.NaN, 5), 0)
  assert.equal(clampIndex(4, 0), 0)
})

test('← / → step through the pictures and wrap around at both ends', () => {
  assert.equal(stepIndex(1, 1, 5), 2)
  assert.equal(stepIndex(4, 1, 5), 0, 'past the last comes the first')
  assert.equal(stepIndex(0, -1, 5), 4, 'before the first comes the last')
  assert.equal(stepIndex(2, -7, 5), 0)
  assert.equal(stepIndex(0, 1, 1), 0, 'one picture stays put')
  assert.equal(stepIndex(3, 1, 0), 0)
  assert.equal(applyAction('next', 4, 5), 0)
  assert.equal(applyAction('prev', 0, 5), 4)
  assert.equal(applyAction('first', 3, 5), 0)
  assert.equal(applyAction('last', 0, 5), 4)
  assert.equal(applyAction('close', 2, 5), 2)
})

test('keys: Esc always closes; arrows, Home and End move only with 2+ pictures and no modifier', () => {
  assert.equal(galleryKeyAction({ key: 'Escape' }, 1), 'close')
  assert.equal(galleryKeyAction({ key: 'Escape' }, 5), 'close')
  assert.equal(galleryKeyAction({ key: 'ArrowLeft' }, 5), 'prev')
  assert.equal(galleryKeyAction({ key: 'ArrowRight' }, 5), 'next')
  assert.equal(galleryKeyAction({ key: 'Home' }, 5), 'first')
  assert.equal(galleryKeyAction({ key: 'End' }, 5), 'last')
  assert.equal(galleryKeyAction({ key: 'ArrowRight' }, 1), null, 'nowhere to go')
  assert.equal(galleryKeyAction({ key: 'ArrowRight', metaKey: true }, 5), null)
  assert.equal(galleryKeyAction({ key: 'ArrowLeft', altKey: true }, 5), null)
  assert.equal(galleryKeyAction({ key: 'ArrowLeft', ctrlKey: true }, 5), null)
  assert.equal(galleryKeyAction({ key: 'ArrowUp' }, 5), null)
  assert.equal(galleryKeyAction({ key: 'a' }, 5), null)
})

test('the counter reads 2 / 5, and nothing for a single picture', () => {
  assert.equal(counterText(1, 5), '2 / 5')
  assert.equal(counterText(4, 5), '5 / 5')
  assert.equal(counterText(0, 1), '')
  assert.equal(counterText(0, 0), '')
})

test('neighbours to load early: next then previous, wrapping, no duplicates', () => {
  assert.deepEqual(neighbours(2, 5), [3, 1])
  assert.deepEqual(neighbours(0, 5), [1, 4])
  assert.deepEqual(neighbours(4, 5), [0, 3])
  assert.deepEqual(neighbours(0, 2), [1])
  assert.deepEqual(neighbours(0, 1), [])
})

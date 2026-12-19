const test = require('node:test');
const assert = require('node:assert/strict');
const { winningPattern } = require('../public/rules');
const tabla = Array.from({ length: 16 }, (_, i) => 54 - i);
const cases = [
  ['fila', [4, 5, 6, 7]],
  ['columna', [2, 6, 10, 14]],
  ['diagonal', [0, 5, 10, 15]],
  ['diagonal', [3, 6, 9, 12]],
  ['centro', [5, 6, 9, 10]],
  ['esquinas', [0, 3, 12, 15]]
];
for (const [mode, pattern] of cases) {
  test(mode + ' ' + pattern.join(', '), () => {
    const marks = new Set(pattern.map(i => tabla[i]));
    for (const other of ['fila', 'columna', 'diagonal', 'centro', 'esquinas', 'llena']) {
      assert.deepEqual(winningPattern(other, tabla, marks), other === mode ? pattern : null);
    }
    const line = ['fila', 'columna', 'diagonal'].includes(mode);
    assert.deepEqual(winningPattern('linea', tabla, marks), line ? pattern : null);
    assert.deepEqual(winningPattern('cualquiera', tabla, marks), pattern);
    marks.delete(tabla[pattern[0]]);
    assert.equal(winningPattern(mode, tabla, marks), null);
  });
}
test('tabla llena', () => {
  assert.equal(winningPattern('llena', tabla, new Set(tabla.slice(1))), null);
  assert.equal(winningPattern('llena', tabla, new Set(tabla)).length, 16);
});

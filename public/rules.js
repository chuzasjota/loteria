// Posiciones de la tabla de 4 × 4, de izquierda a derecha y de arriba abajo.
(function (root) {
  const fila = [0, 4, 8, 12].map(i => [i, i+1, i+2, i+3]);
  const columna = [0, 1, 2, 3].map(i => [i, i+4, i+8, i+12]);
  const diagonal = [[0, 5, 10, 15], [3, 6, 9, 12]];
  const linea = [...fila, ...columna, ...diagonal];
  const esquinas = [[0, 3, 12, 15]];
  const centro = [[5, 6, 9, 10]];
  const patterns = {
    llena: [[...Array(16).keys()]], fila, columna, diagonal, linea, esquinas, centro,
    cualquiera: [...linea, ...esquinas, ...centro]
  };
  const names = {
    llena: 'Tabla llena', fila: 'Fila horizontal', columna: 'Columna vertical',
    diagonal: 'Diagonal', linea: 'Cualquier línea', esquinas: '4 esquinas',
    centro: '4 del centro', cualquiera: 'Línea, esquinas o centro'
  };
  function winningPattern(mode, tabla, marks) {
    return patterns[mode].find(pattern => pattern.every(i => marks.has(tabla[i]))) || null;
  }
  const rules = { names, winningPattern };
  if (typeof module === 'object' && module.exports) module.exports = rules;
  else root.LOTERIA_RULES = rules;
})(globalThis);

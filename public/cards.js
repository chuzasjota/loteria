// Baraja de 54 cartas con sus versos tradicionales (gritos populares del cantor).
// Se usa tanto en el servidor (Node) como en el navegador.
(function (root) {
  const RAW = [
    ['El Gallo', '🐓', 'El que le cantó a San Pedro no le volverá a cantar'],
    ['El Diablito', '😈', 'Pórtate bien cuatito, si no te lleva el coloradito'],
    ['La Dama', '💃', 'Puliendo el paso, por toda la calle real'],
    ['El Catrín', '🎩', 'Don Ferruco en la alameda, su bastón quería tirar'],
    ['El Paraguas', '☂️', 'Para el sol y para el agua'],
    ['La Sirena', '🧜‍♀️', 'Con los cantos de sirena, no te vayas a marear'],
    ['La Escalera', '🪜', 'Súbeme paso a pasito, no quieras pegar brinquitos'],
    ['La Botella', '🍾', 'La herramienta del borracho'],
    ['El Barril', '🛢️', 'Tanto bebió el albañil, que quedó como barril'],
    ['El Árbol', '🌳', 'El que a buen árbol se arrima, buena sombra le cobija'],
    ['El Melón', '🍈', 'Me lo das o me lo quitas'],
    ['El Valiente', '🗡️', '¿Por qué le corres cobarde, trayendo tan buen puñal?'],
    ['El Gorrito', '🧢', 'Ponle su gorrito al nene, no se nos vaya a resfriar'],
    ['La Muerte', '⚰️', 'La muerte tilica y flaca'],
    ['La Pera', '🍐', 'El que espera, desespera'],
    ['La Bandera', '🇲🇽', 'Verde, blanco y colorado, la bandera del soldado'],
    ['El Bandolón', '🪕', 'Tocando su bandolón, está el mariachi Simón'],
    ['El Violoncello', '🎻', 'Creciendo se fue hasta el cielo, y como no fue violín, tuvo que ser violoncello'],
    ['La Garza', '🦩', 'Al otro lado del río tengo mi banco de arena'],
    ['El Pájaro', '🐦', 'Tú me traes a puros brincos, como pájaro en la rama'],
    ['La Mano', '✋', 'La mano de un criminal'],
    ['La Bota', '👢', 'Una bota igual que la otra'],
    ['La Luna', '🌙', 'El farol de los enamorados'],
    ['El Cotorro', '🦜', 'Cotorro cotorro, saca la pata, y empiézame a platicar'],
    ['El Borracho', '🥴', '¡Qué borracho tan necio, ya no lo puedo aguantar!'],
    ['El Negrito', '🕺', 'El que se comió el azúcar'],
    ['El Corazón', '❤️', 'No me extrañes corazón, que regreso en el camión'],
    ['La Sandía', '🍉', 'La barriga que Juan tenía, era empacho de sandía'],
    ['El Tambor', '🥁', 'No te arrugues, cuero viejo, que te quiero pa\' tambor'],
    ['El Camarón', '🦐', 'Camarón que se duerme, se lo lleva la corriente'],
    ['Las Jaras', '🏹', 'Las jaras del indio Adán, donde pegan, dan'],
    ['El Músico', '🎺', 'El músico trompas de hule, ya no me quiere tocar'],
    ['La Araña', '🕷️', 'Atarántamela a palos, no me la dejes llegar'],
    ['El Soldado', '💂', 'Uno, dos y tres, el soldado pa\'l cuartel'],
    ['La Estrella', '⭐', 'La guía de los marineros'],
    ['El Cazo', '🍲', 'El caso que te hago es poco'],
    ['El Mundo', '🌎', 'Este mundo es una bola, y nosotros un bolón'],
    ['El Apache', '🪶', '¡Ah, Chihuahua! Cuánto apache con pantalón y huarache'],
    ['El Nopal', '🌵', 'Al nopal lo van a ver, nomás cuando tiene tunas'],
    ['El Alacrán', '🦂', 'El que con la cola pica, le dan una paliza'],
    ['La Rosa', '🌹', 'Rosita, Rosaura, ven que te quiero ahora'],
    ['La Calavera', '💀', 'Al pasar por el panteón, me encontré un calaverón'],
    ['La Campana', '🔔', 'Tú con la campana y yo con tu hermana'],
    ['El Cantarito', '🏺', 'Tanto va el cántaro al agua, que se quiebra y te moja las enaguas'],
    ['El Venado', '🦌', 'Saltando va buscando, pero no ve nada'],
    ['El Sol', '☀️', 'La cobija de los pobres'],
    ['La Corona', '👑', 'El sombrero de los reyes'],
    ['La Chalupa', '🛶', 'Rema que rema Lupita, sentada en su chalupita'],
    ['El Pino', '🌲', 'Fresco y oloroso, en todo tiempo hermoso'],
    ['El Pescado', '🐟', 'El que por la boca muere, aunque mudo fuera'],
    ['La Palma', '🌴', 'Palmero, sube a la palma y bájame un coco real'],
    ['La Maceta', '🪴', 'El que nace pa\' maceta, no sale del corredor'],
    ['El Arpa', '🎼', 'Arpa vieja de mi suegra, ya no sirves pa\' tocar'],
    ['La Rana', '🐸', 'Al ver a la verde rana, qué susto se llevó'],
  ];

  const COLORS = ['#e8453c', '#ff8a1f', '#f4bf1d', '#2fae66', '#13a8a0', '#3a78d4', '#8a56d6', '#e8458f'];

  const CARDS = RAW.map(([name, emoji, verse], i) => ({
    id: i + 1,
    name,
    emoji,
    verse,
    color: COLORS[(i * 3) % COLORS.length],
  }));

  if (typeof module === 'object' && module.exports) module.exports = { CARDS };
  else root.LOTERIA_CARDS = CARDS;
})(typeof self !== 'undefined' ? self : this);

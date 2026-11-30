/* ====== GDO — Preparaciones (cómo quiere el cliente el corte) ======
   Hay productos donde la mitad del pedido es CÓMO se prepara: la suprema puede
   ir entera, fileteada para milanesa, en churrasquitos o en cubos; el cuarto
   trasero entero, trozado en dos o sin piel. Si eso viaja como texto libre,
   producción recibe un párrafo que alguien tiene que interpretar. Como opción
   elegible, en cambio, la comanda del día lo puede SUMAR:
       SUPREMAS — 10 kg
         · fileteada para milanesa … 3 kg
         · en cubos ……………… 3 kg
         · entera ………………… 4 kg

   Solo llevan opciones los productos donde el corte cambia de verdad. El resto
   se resuelve con la aclaración libre, que va aparte y también llega a la
   comanda.

   OJO: este archivo está DUPLICADO en gdo-reparto/js/lista.js (el panel arma
   pedidos por teléfono y tiene que ofrecer exactamente las mismas opciones).
   Si se toca acá, hay que tocarlo allá. */
window.GDO = window.GDO || {};
(function () {
  var PREPS = [
    {
      id: 'suprema',
      // La SUPREMA FRESCA se corta. La congelada viene en caja cerrada de 12 kg
      // (no se toca), y "hamburguesa 100% suprema" o una milanesa ya elaborada
      // tampoco: por eso las exclusiones.
      re: /SUPREMA/i,
      // BURG: la "LUIGI BURGUER ... (100% SUPREMA)" es hamburguesa aunque no diga HAMBURG.
      no: /CONGELAD|BURG|MEDALL|MILANES|NUGGET|ARROLL|MATAMBRE/i,
      titulo: '¿Cómo la querés?',
      opciones: ['Entera', 'Fileteada para milanesa', 'Para churrasquitos', 'En cubos'],
    },
    {
      id: 'cuarto',
      // En la lista mayorista se llama CUARTO TRASERO; en la minorista, "Pata y Muslo".
      re: /CUARTO\s*TRASERO|PATA\s*Y\s*MUSLO/i,
      no: /CONGELAD|DESHUES|MILANES/i,
      titulo: '¿Cómo lo querés?',
      opciones: ['Entero', 'Trozado en dos (pata y muslo)', 'Sin piel', 'Trozado y sin piel'],
    },
  ];

  /* RECARGO POR PREPARACIÓN (lista MAYORISTA).
     Filetear, cubetear o trozar es trabajo de gente: cuesta $500 por kilo, en
     todas las versiones. El producto TAL CUAL —la primera opción, "Entera" /
     "Entero"— no lleva recargo: es el producto sin tocar. */
  var RECARGO_KG = 500;

  /* Devuelve la definición de preparaciones de un producto, o null si ese
     producto no lleva. Se mira SOLO el nombre: la descripción puede nombrar
     otro producto (un combo que dice "3 kg de cuarto trasero" no es un cuarto
     trasero). */
  function de(nombre) {
    var n = String(nombre == null ? '' : nombre);
    for (var i = 0; i < PREPS.length; i++) {
      var p = PREPS[i];
      if (p.re.test(n) && !(p.no && p.no.test(n))) return p;
    }
    return null;
  }
  // La opción por defecto es la primera: el producto tal cual, sin trabajo extra.
  function porDefecto(nombre) { var p = de(nombre); return p ? p.opciones[0] : ''; }
  // ¿Ese corte lleva trabajo (y por lo tanto recargo)? Todo menos el tal cual.
  function conTrabajo(nombre, corte) {
    var d = de(nombre);
    return !!(d && corte && corte !== d.opciones[0]);
  }
  // Recargo por kilo de ese corte. 0 si el producto va tal cual.
  function recargo(nombre, corte) { return conTrabajo(nombre, corte) ? RECARGO_KG : 0; }

  /* ELECCIONES DE UN COMBO: el cliente las elige antes de sumarlo, y salen escritas en
     el pedido (WhatsApp y panel), para que nadie tenga que preguntarlas después. */
  var ELECCIONES = [
    {
      re: /COMBO\s*AHORRO/i,
      grupos: [
        { titulo: '¿Hamburguesas o albóndigas? (1 kg)', opciones: ['Hamburguesas de pollo clásicas', 'Albóndigas clásicas'] },
        { titulo: '¿Patitas o medallones? (1 kg)', opciones: ['Patitas de pollo', 'Medallones de pollo'] },
        { titulo: '¿De qué sabor los canelones? (12 unidades)', opciones: ['Canelones de ricota y verdura', 'Canelones de ricota y jamón', 'Canelones de pollo con salsa blanca', 'Canelones de jamón y queso'] },
      ],
    },
  ];
  function elecciones(nombre) {
    var n = String(nombre == null ? '' : nombre);
    for (var i = 0; i < ELECCIONES.length; i++) if (ELECCIONES[i].re.test(n)) return ELECCIONES[i].grupos;
    return null;
  }

  /* DETALLE DE UN COMBO: la descripción de la lista ("2 Kg Mila de pollo, 1 Maple de
     Huevos") abierta en productos, ya con las elecciones del cliente y multiplicada por
     la cantidad de combos. Va sin precio: el precio es el del combo.
     OJO: está duplicado en el bot (src/pedidos.js, detalleCombo). */
  function sinTildes(t) { return String(t).normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase(); }
  function detalleCombo(desc, elegidas, cantCombos) {
    var n = cantCombos || 1;
    return String(desc || '').replace(/\.\s*$/, '').split(/,(?![^(]*\))/).map(function (x) { return x.trim(); }).filter(Boolean).map(function (parte) {
      var m = /^(\d+(?:[.,]\d+)?)\s*(kg|kilos?)?\s+(.*)$/i.exec(parte);
      var cant = m ? parseFloat(m[1].replace(',', '.')) : 1, esKg = !!(m && m[2]), nombre = m ? m[3] : parte;
      var eleccion = /\so\s|a elecci[oó]n/i.test(nombre) && (elegidas || []).filter(function (e) {
        return sinTildes(nombre).indexOf(sinTildes(e).split(' ')[0]) >= 0;
      })[0];
      if (eleccion) nombre = eleccion;
      var total = cant * n;
      return { cantidad: total, unidad: esKg ? 'kg' : 'unidad', nombre: nombre, texto: total + (esKg ? ' kg ' : ' ') + nombre };
    });
  }

  GDO.Prep = { de: de, elecciones: elecciones, detalleCombo: detalleCombo, porDefecto: porDefecto, conTrabajo: conTrabajo, recargo: recargo,
               RECARGO_KG: RECARGO_KG, lista: PREPS };
})();

/* ====== GDO — REGLAS COMPARTIDAS DE LA TIENDA ======
   UNA sola copia de las reglas que usan todas las páginas de pedido (index, vista-minorista,
   combo, suprema). Regla de Matias (6-dic-2026): una página nueva NO escribe su propia versión
   de nada de esto; carga este archivo. Si algo anda mal, se corrige ACÁ.

   Antes cada página traía su copia de los feriados, los días sin envío, el corte de las 21,
   el nombre del producto, el timbre y las localidades: para cargar un feriado había que tocar 4 archivos.

   EL BOT DE WHATSAPP LEE ESTE ARCHIVO (cada 10 min) y ya no tiene copia propia de: FERIADOS, SIN_ENVIO,
   SUPREMA_DESDE, ENTREGA_DESDE y conRubro. Un feriado, un día de reparto completo o la falta de suprema se cargan solo acá.
   No cambiarles el nombre ni el formato ('AAAA-MM-DD': 'motivo'; conRubro(nombre, rubro) → texto) sin tocar
   src/tienda.js del bot. Rutas (gdo-reparto/js/lista.js) tiene copia de conRubro: el bot avisa si da distinto. */
window.GDO = window.GDO || {};
(function () {
  // ---------- La lista (una sola: la hoja, por el Apps Script) ----------
  var API = 'https://script.google.com/macros/s/AKfycbwH6JW35BRYcBk958OEr4sEvfVIfzgqzQeGwvz63xZYgukwxik8EsIego4d9O456bHURg/exec';

  // Primero la lista en vivo (con un reintento si falla de una, sin esperar nunca más de 8 s por intento).
  function pedirLista(quedan) {
    var espera = new Promise(function (_, no) { setTimeout(function () { no(new Error('tiempo')); }, 8000); });
    return Promise.race([fetch(API + '?lista=minorista&t=' + Date.now()).then(function (r) { return r.json(); }), espera]).catch(function (e) {
      if (quedan <= 0 || e.message === 'tiempo') throw e;
      return new Promise(function (r) { setTimeout(r, 1000); }).then(function () { return pedirLista(quedan - 1); });
    });
  }
  // Si no llega (la vista previa de los anuncios de Instagram no la deja traer), la copia del propio sitio:
  // la renueva una tarea cada 30 min (.github/workflows/copia-lista.yml) y vencida (24 h) no se usa: sin ella no hay precios.
  function pedirCopia(e) {
    return fetch('lista-minorista.json?t=' + Date.now()).then(function (r) { return r.json(); }).then(function (d) {
      if (!(Date.now() - d.generado < 24 * 3600e3)) throw e;
      return d;
    });
  }
  // { productos:[...], config:{...} } de la lista minorista: en vivo y, si no, la copia del sitio.
  function listaMinorista() { return pedirLista(1).catch(pedirCopia); }

  // Regla de Matias (15-nov-2026): milanesas crunch, patitas artesanales y albondigas se venden a 1 kg o desde 2 kg; el escalon de 5 kg no va.
  function sinCincoKg(ps) { return ps.filter(function (p) { return !(/MILANES.*CRUN?CH|PATITAS ARTESANALES|ALB[OÓ]NDIGA/i.test(p.nombre || '') && /^5\s*kg$/i.test(String(p.variedad).trim())); }); }

  /* El nombre tiene que decir QUÉ es el producto aunque se lea suelto (pedido, comanda, WhatsApp): en la lista,
     las milanesas de soja, las hamburguesas veganas y los canelones traen el rubro solo en el título de la
     sección ('RELLENA QUESO AZUL...'), y en el local se confundió con una milanesa de pollo rellena (20-nov-2026).
     Misma regla en el bot (src/precios.js) y en Rutas (js/lista.js). */
  function conRubro(n, rubro){ n=String(n||''); var R=String(rubro||'').toUpperCase(), N=n.toUpperCase(); if(/SOJA/.test(R) && !/SOJA/.test(N)) return 'MILANESA DE SOJA '+n; if(/VEGAN/.test(R) && !/HAMBURGUESA/.test(N)) return 'HAMBURGUESA VEGANA '+n.replace(/^\s*VEGANA\s+/i,''); if(/CANELON/.test(R) && !/CANELON/.test(N)) return 'CANELONES '+n; return n; }

  /* NOMBRE AL PÚBLICO (lista minorista). La hoja trae el nombre mayorista, con el armado de la caja
     ("X 6 KG (6X1KG)", "X 5 KG", "X 15 KG (6 X 2,5 KG)"). Regla de Matias (7-dic-2026): el nombre es SOLO el
     producto; la presentación va únicamente cuando lo que se vende ES la caja o la bolsa. Si se vende por kg
     no puede decir "X 5 KG" al lado del precio de 1 kg.
     Estaba solo en vista-minorista.html: el bot y la página de la suprema mostraban el nombre crudo.
     Ahora es esta y la usan las páginas y el bot (src/tienda.js → nombresMinorista). */
  function nombreMin(n, variedad) {
    n = String(n || '').replace(/\s+/g, ' ').trim();
    if (/caja|bolsa/i.test(variedad || '')) return n;
    n = n.replace(/\s*(?:X\s*)?[\d.,]+\s*(?:KG|UNIDADES|UNI)?\s*\(\s*\d+\s*X\s*[\d.,]+\s*(?:KG|UNI\w*)?\s*\)/i, '')
         .replace(/\s*\(\s*\d+\s*PAQUETES\s*\)/i, '');
    // Si se vende por kg, el tamaño ya lo dice la variedad (1 kg, 5 kg): no va en el nombre.
    if (/^\s*[\d.,]+\s*kg/i.test(variedad || '')) n = n.replace(/\s*X\s*[\d.,]+\s*KG\b/i, '');
    // RETAIL y GRANEL son términos del mayorista: al público no le dicen nada.
    n = n.replace(/\s*\b(?:RETAIL|GRANEL)\b/gi, '');
    return n.replace(/\s+/g, ' ').trim();
  }
  /* EL PAQUETE SUELTO DICE CUÁNTO TRAE (pedido de Matias, 9-dic-2026). La hoja dice "1 Paquete" y el tamaño
     está solo en el armado de la caja del nombre mayorista ("X 15 KG (6 X 2,5 KG)"), que al público se le saca:
     quedaba "Papa bastón · 1 u." y nadie sabía de cuánto era. Ahora la variedad es "Paquete de 2,5 kg".
     La llaman las PÁGINAS después de limpiarNombres, que deja el tamaño del paquete en p.paq ("2,5"). */
  function paqueteConPeso(ps) {
    ps.forEach(function (p) {
      if (p.paq && /^\s*(?:1\s*)?paquete\s*$/i.test(p.variedad || '')) p.variedad = 'Paquete de ' + p.paq + ' kg';
    });
    return ps;
  }
  /* Limpia los nombres de toda la lista minorista (y les pone el rubro). El nombre es la clave del carrito y
     del pedido: si al limpiarlo dos productos distintos quedan iguales, se les agrega la marca del rubro
     (el medallón con jamón y queso de Bas Frost y el de Grangys); y si son del MISMO rubro (el batter de
     5 kg y el de 1 kg) vuelven al nombre de la hoja, que es lo único que los distingue. */
  function limpiarNombres(ps) {
    var orig = {};
    ps.forEach(function (p) { p._o = String(p.nombre || '').replace(/\s+/g, ' ').trim(); p._r = p.cat + ' ' + (p.sub || ''); var mq = /\(\s*\d+\s*X\s*([\d.,]+)\s*KG\s*\)/i.exec(p._o); if (mq) p.paq = mq[1].replace('.', ','); p.nombre = conRubro(nombreMin(p.nombre, p.variedad), p._r); (orig[p.nombre] = orig[p.nombre] || {})[p._o] = p.cat; });
    ps.forEach(function (p) {
      var o = orig[p.nombre], ks = Object.keys(o);
      if (ks.length > 1) {
        var cats = {}; ks.forEach(function (k) { cats[o[k]] = 1; });
        if (Object.keys(cats).length < ks.length) p.nombre = conRubro(p._o, p._r);
        else { var m = String(p.cat || '').replace(/^CONGELADOS\s+/i, '').trim(); if (m && p.nombre.toUpperCase().indexOf(m.toUpperCase()) < 0) p.nombre += ' ' + m; }
      }
      delete p._o; delete p._r;
    });
    return ps;
  }

  // ---------- Fechas ----------
  // Feriados: el local está CERRADO (no hay retiro ni envíos).
  var FERIADOS = { '2026-11-09': 'visita del Papa', '2026-11-23': 'Día de la Soberanía', '2026-12-08': 'Inmaculada Concepción', '2026-12-25': 'Navidad',
    '2027-01-01': 'Año Nuevo', '2027-02-08': 'Carnaval', '2027-02-09': 'Carnaval', '2027-03-24': 'Día de la Memoria', '2027-03-26': 'Viernes Santo', '2027-04-02': 'Malvinas',
    '2027-05-01': 'Día del Trabajador', '2027-05-25': '25 de Mayo', '2027-06-20': 'Día de la Bandera', '2027-07-09': '9 de Julio', '2027-12-08': 'Inmaculada Concepción', '2027-12-25': 'Navidad' };
  // Días SIN ENVÍOS: el local abre, pero el reparto de ese día ya está completo.
  var SIN_ENVIO = { '2026-11-10': 'reparto completo', '2026-11-11': 'reparto completo', '2026-11-12': 'reparto completo', '2026-11-13': 'reparto completo', '2026-11-21': 'reparto completo', '2026-12-01': 'reparto completo', '2026-12-02': 'reparto completo', '2026-12-03': 'reparto completo', '2026-12-04': 'reparto completo', '2026-12-05': 'reparto completo', '2026-12-09': 'reparto completo', '2026-12-11': 'reparto completo', '2026-12-22': 'reparto completo',
    '2027-01-04': 'envíos completos' }; // lunes 4/1: solo retiro (Matías, 30-dic-2026)
  function isoFer(d) { return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0'); }
  // ¿Cerrado por feriado? (vale para el retiro en el local)
  function esFeriado(d) { return !!FERIADOS[isoFer(d)]; }
  // Días SIN ENVÍOS SOLO PARA ALGUNAS LOCALIDADES: ese día el reparto no va para ahí; el resto entrega normal.
  // 'AAAA-MM-DD' → lista de localidades, escritas como en la hoja (da igual mayúsculas y tildes). El bot también la lee.
  var SIN_ENVIO_LOC = { '2026-12-10': ['Ramos Mejía', 'Ciudadela'] };
  function sinEnvioLoc(d, loc) { var l = SIN_ENVIO_LOC[isoFer(d)], n = sinTilde(loc); return !!(n && l && l.some(function (x) { return sinTilde(x) === n; })); }
  // ¿Ese día no hay envío? (feriado, reparto completo o, si se pasa la localidad, sin reparto para esa localidad)
  function sinEnvio(d, loc) { return !!(FERIADOS[isoFer(d)] || SIN_ENVIO[isoFer(d)] || sinEnvioLoc(d, loc)); }
  // DÍAS CERRADOS DESDE EL PANEL (21-dic-2026): en Rutas → Pedidos → "Cerrar envíos" el admin marca días como
  // "Completo" sin tocar código. Se guardan en Firestore, doc club_config/envios { dias: { 'AAAA-MM-DD': 'reparto completo' } }
  // (lo lee cualquiera logueado —la página entra como anónimo— y lo escribe solo un admin). Se suman a SIN_ENVIO
  // al abrir la página; el bot lee el mismo doc. Los días de esta tabla de arriba siguen valiendo igual.
  var CERRADOS_PANEL = {};
  function cargarCerrados(db) {
    if (!db || !db.collection) return Promise.resolve(false);
    return db.collection('club_config').doc('envios').get().then(function (s) {
      var dias = (s && s.exists && s.data() && s.data().dias) || {};
      Object.keys(CERRADOS_PANEL).forEach(function (k) { delete SIN_ENVIO[k]; });
      CERRADOS_PANEL = {};
      Object.keys(dias).forEach(function (k) {
        if (/^\d{4}-\d{2}-\d{2}$/.test(k) && dias[k] && !SIN_ENVIO[k]) { SIN_ENVIO[k] = String(dias[k]); CERRADOS_PANEL[k] = SIN_ENVIO[k]; }
      });
      return true;
    }).catch(function () { return false; });
  }
  // Apenas la página tiene Firebase listo, trae los días cerrados (sin Firebase queda la tabla de arriba).
  try { if (window.GDO && GDO.FB && GDO.FB.ready) GDO.FB.ready.then(function (en) { if (en && GDO.FB.db) cargarCerrados(GDO.FB.db); }); } catch (e) {}
  // SUPREMA SIN STOCK: si falta, la fecha ('AAAA-MM-DD') desde la que se vuelve a entregar; '' = hay, todo normal.
  // Se siguen tomando pedidos de suprema, pero para ese día o después (página de la suprema y bot). Se apaga sola al llegar la fecha.
  // (18-nov-2026 se usó con '2026-11-20'.)
  var SUPREMA_DESDE = '';
  // ¿Ese día todavía no hay suprema para entregar?
  function sinSuprema(d) { return !!SUPREMA_DESDE && isoFer(d) < SUPREMA_DESDE; }
  // OTROS PRODUCTOS QUE SE ENTREGAN RECIÉN DESDE UNA FECHA (retiro y envío). Se siguen tomando pedidos, para ese día o
  // después: un pedido que lo lleva no deja elegir un día anterior, y el bot lo avisa. Se apaga solo al llegar la fecha.
  //   clave = parte del nombre en la lista, sin tildes y en minúscula · nombre = cómo se le dice al cliente (en plural)
  var ENTREGA_DESDE = [
    { clave: 'arrollado', nombre: 'arrollados de pollo', desde: '2026-12-28' } // Matías, 24-dic-2026
  ];
  // El producto del pedido que todavía no se entrega ese día ({ clave, nombre, desde }), o null.
  function faltaEseDia(d, nombres) {
    return ENTREGA_DESDE.filter(function (x) { return isoFer(d) < x.desde && (nombres || []).some(function (n) { return sinTilde(n).indexOf(x.clave) >= 0; }); })
      .sort(function (a, b) { return a.desde < b.desde ? 1 : -1; })[0] || null;
  }
  // "Los arrollados de pollo se entregan a partir del lunes 28/12."
  function avisoDesde(x) {
    var N = ['domingo', 'lunes', 'martes', 'miércoles', 'jueves', 'viernes', 'sábado'], d = new Date(x.desde + 'T12:00:00');
    return 'Los ' + x.nombre + ' se entregan a partir del ' + N[d.getDay()] + ' ' + d.getDate() + '/' + (d.getMonth() + 1) + '.';
  }
  // "Cerramos por feriado el lunes 9/11 (visita del Papa)." si hay alguno en los próximos 14 días.
  function avisoFeriado() {
    var N = ['domingo', 'lunes', 'martes', 'miércoles', 'jueves', 'viernes', 'sábado'], d = new Date(), out = []; d.setHours(0, 0, 0, 0);
    for (var i = 0; i < 14; i++) { var m = FERIADOS[isoFer(d)]; if (m) out.push('el ' + N[d.getDay()] + ' ' + d.getDate() + '/' + (d.getMonth() + 1) + ' (' + m + ')'); d.setDate(d.getDate() + 1); }
    return out.length ? 'Cerramos por feriado ' + out.join(', ') + '.' : '';
  }
  var DIA_IDX = { domingo: 0, lunes: 1, martes: 2, miercoles: 3, jueves: 4, viernes: 5, sabado: 6 };
  function sinTilde(s) { return String(s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').trim().toLowerCase(); }
  /* Próxima fecha (a las 00:00) de ese día de la semana, NUNCA hoy (24 hs de anticipación).
     Corte de las 21 hs (regla de Matias, 19-nov-2026): hasta las 21 se pide para mañana; después, mañana ya no
     se puede y ese día pasa a la semana siguiente. Hora de Argentina, no la del celular.
     Si ese día no se entrega (feriado o reparto completo) va la semana siguiente, salvo `conFeriado`.
     `noSeEntrega(fecha)` deja sumar otro motivo propio de la página (p. ej. suprema sin stock). */
  function proxFechaDia(nombre, conFeriado, noSeEntrega) {
    var di = DIA_IDX[sinTilde(nombre)]; if (di == null) return null;
    var no = noSeEntrega || sinEnvio;
    var b = new Date(new Date().toLocaleString('en-US', { timeZone: 'America/Argentina/Buenos_Aires' }));
    var tarde = b.getHours() >= 21; b.setHours(0, 0, 0, 0);
    var d = (di - b.getDay() + 7) % 7; if (d === 0) d = 7; else if (d === 1 && tarde) d = 8;
    b.setDate(b.getDate() + d);
    while (!conFeriado && no(b)) b.setDate(b.getDate() + 7);
    return b;
  }

  // ---------- Dirección ----------
  // El timbre/depto va en su campo y se suma al final de la dirección ("Calle 123 - Timbre/Dto 2").
  function dirTimbre(d,t){ d=String(d||'').trim(); t=String(t||'').trim().replace(/^[-\s]+/,''); if(!d||!t) return d; if(!/^(timbre|tbre|dto|dpto|depto|departamento|piso|casa|ph|fondo|local|lote|uf)(?![a-z])/i.test(t)) t='Timbre/Dto '+t; return d+' - '+t; }
  // El cliente elige su LOCALIDAD (no la zona): cada zona de la hoja es una lista de localidades
  // separadas por coma ("HURLINGHAM, MORRIS, ..."). La zona se deduce de la localidad elegida.
  var ACENTOS = { 'moron': 'Morón', 'ituzaingo': 'Ituzaingó', 'ramos mejia': 'Ramos Mejía', 'ciudad jardin': 'Ciudad Jardín', 'barrio altos de podesta': 'Barrio Altos de Podestá', 'podesta': 'Podestá', 'villa tesei': 'Villa Tesei' };
  function nombreLoc(t) { var k = String(t || '').trim().toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '');
    return ACENTOS[k] || k.replace(/[a-zñ]+/g, function (w) { return /^(de|del|y)$/.test(w) ? w : w.charAt(0).toUpperCase() + w.slice(1); }); }
  function localidadesReparto(zonas) { var out = [];
    (zonas || []).forEach(function (z, zi) { String(z.nombre || '').split(/\s*,\s*/).filter(Boolean).forEach(function (l) { out.push({ nombre: nombreLoc(l), zi: zi }); }); });
    return out.sort(function (a, b) { return a.nombre.localeCompare(b.nombre, 'es'); }); }

  // Qué dirección tiene que cargar el cliente (Matías, 24-dic-2026): la ubicación de Google Maps que lleva a la puerta,
  // porque con ese punto se arma el reparto en la app. El número o nombre distinto de la casa va en el otro campo.
  var DIR_AYUDA = '📍 Poné la dirección que en <b>Google Maps</b> nos lleva a la puerta de tu casa: escribila y <b>tocá la sugerencia</b> que aparece. Con esa ubicación organizamos el reparto. Si tu casa tiene otro número o nombre, aclaralo acá abajo, en <b>Timbre o aclaraciones</b>.';
  var TIMBRE_LABEL = 'Timbre o aclaraciones', TIMBRE_EJ = 'Ej: dto B · en la puerta dice 1215';

  // ---------- Pedido ----------
  // Identificador del pedido: imposible de adivinar (crypto); si el navegador no lo tiene, uno largo al azar.
  function nid() {
    try {
      if (window.crypto && crypto.getRandomValues) {
        var a = new Uint8Array(16); crypto.getRandomValues(a);
        var s = ''; for (var i = 0; i < a.length; i++) { s += ('0' + a[i].toString(36)).slice(-2); }
        return 'p_' + s;
      }
    } catch (e) {}
    return 'p_' + Date.now().toString(36) + Math.random().toString(36).slice(2, 12) + Math.random().toString(36).slice(2, 12);
  }

  // ---------- Teléfono ----------
  // Regla de Matías (17-dic-2026, caso real: escribió 150001099 sin el 11): el teléfono va con la
  // característica SIN el 0 y SIN el 15 → 10 números (11 5000 1099). Se aceptan +54, 9, 0 y "11 15…" y se limpian.
  // 30-dic-2026 (Matías): puede pedir cualquiera (11, 0220, el interior, otro país con +). Tiene que ser el del
  // WhatsApp desde el que manda el pedido: cuando llega el mensaje, el bot deja en Rutas el número de ese chat.
  // Misma regla que limpiar() del bot y normalizar() de Rutas; acá al que le falta la característica se le pide.
  var TEL_AYUDA = 'Revisalo bien: por ahí te avisamos de tu pedido. Poné el WhatsApp desde el que lo mandás, con la característica (ej: 11 5000 1099). Si es de otro país, con + adelante';
  function telefono(t) {
    var s = String(t || '').trim(), conMas = /^(\+|00)/.test(s);
    var d = s.replace(/\D/g, '').replace(/^00/, '');
    if (/^54\d{10,}$/.test(d)) d = d.slice(2);
    else if ((conMas && !/^(54|1[15]\d{8}$)/.test(d) && /^[1-9]\d{7,14}$/.test(d)) || /^5[0-35-9]\d{9,11}$/.test(d)) return { ok: true, tel: '+' + d, msg: '' };
    if (/^9(\d{10}|\d{12})$/.test(d)) d = d.slice(1);
    d = d.replace(/^0/, '');
    if (d.length === 12) d = d.replace(/^(11|[23]\d\d|[23]\d{3})15/, '$1');
    d = d.replace(/^15(\d{8})$/, '11$1');
    if (/^(11|[23]\d)\d{8}$/.test(d)) return { ok: true, tel: d, msg: '' };
    var msg = d.length === 8
      ? 'Al teléfono le falta la característica: si es de Buenos Aires, agregale el 11 adelante (ej: 11 5000 1099).'
      : 'Revisá el teléfono: va la característica y el número, sin el 15 (ej: 11 5000 1099). Si es de otro país, empezá con + y el código del país.';
    return { ok: false, tel: d, msg: msg };
  }

  /* FORMAS DE PAGO (regla de Matías, 29-dic-2026): en el reparto solo efectivo o transferencia; el QR es del local. */
  function formasPago(fs, envio) { return (fs || ['Efectivo', 'Transferencia']).filter(function (f) { return !(envio && /\bqr\b/i.test(f)); }); }

  GDO.Reglas = {
    formasPago: formasPago,
    telefono: telefono, TEL_AYUDA: TEL_AYUDA,
    API: API, listaMinorista: listaMinorista, sinCincoKg: sinCincoKg, conRubro: conRubro, nombreMin: nombreMin, limpiarNombres: limpiarNombres, paqueteConPeso: paqueteConPeso,
    FERIADOS: FERIADOS, SIN_ENVIO: SIN_ENVIO, SIN_ENVIO_LOC: SIN_ENVIO_LOC, sinEnvioLoc: sinEnvioLoc, SUPREMA_DESDE: SUPREMA_DESDE, sinSuprema: sinSuprema, ENTREGA_DESDE: ENTREGA_DESDE, faltaEseDia: faltaEseDia, avisoDesde: avisoDesde, isoFer: isoFer, esFeriado: esFeriado, sinEnvio: sinEnvio, cargarCerrados: cargarCerrados, avisoFeriado: avisoFeriado,
    DIA_IDX: DIA_IDX, sinTilde: sinTilde, proxFechaDia: proxFechaDia,
    DIR_AYUDA: DIR_AYUDA, TIMBRE_LABEL: TIMBRE_LABEL, TIMBRE_EJ: TIMBRE_EJ, dirTimbre: dirTimbre, nombreLoc: nombreLoc, localidadesReparto: localidadesReparto, nid: nid,
  };
})();

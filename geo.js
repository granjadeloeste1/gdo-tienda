/* GDO Geo — módulo de geocodificación/autocompletado COMPARTIDO.
   UNA sola copia para toda la tienda: la cargan index.html (mayorista), vista-minorista, combo y suprema.
   Google Maps + Georef AR. Ninguna página trae su propia versión (regla de Matias, 6-dic-2026). */
/* ===== Google Maps Platform (geocodificación precisa) =====
   Mismo motor que la app de reparto. La clave está restringida por dominio
   (HTTP referrer) en la consola de Google: solo funciona desde
   rutas.granjadeloeste.com y lista.granjadeloeste.com. Si la clave falla o no
   carga, la tienda sigue funcionando con Georef + OSM (gratis). Google se
   consulta UNA sola vez por pedido (al confirmar), no en cada tecla. */
window.GDO = window.GDO || {};
GDO.CONFIG = GDO.CONFIG || { googleKey: 'AIzaSyCPwMUNJjtukzrFC2C2saOV49HPESfr3Jk' };
(function () {
  GDO.Google = { ready: Promise.resolve(false), disponible: false };
  var key = (GDO.CONFIG.googleKey || '').trim();
  if (!key) return; // sin clave: seguimos con Georef/OSM
  GDO.Google.ready = new Promise(function (resolve) {
    window.__gdoGmapsReady = function () { GDO.Google.disponible = true; resolve(true); };
    var s = document.createElement('script');
    s.src = 'https://maps.googleapis.com/maps/api/js?key=' + encodeURIComponent(key) +
      '&libraries=geometry,places&loading=async&callback=__gdoGmapsReady';
    s.async = true; s.defer = true;
    s.onerror = function () { resolve(false); };
    document.head.appendChild(s);
  });
})();

/* ====== GDO Reparto — geocodificación (dirección → coordenadas) ======
   Usa Nominatim (OpenStreetMap): gratis, sin API key ni tarjeta. Cachea los
   resultados en localStorage para no repetir consultas. Política de uso de
   Nominatim: máx ~1 consulta por segundo (por eso locatePending va con pausa).
   En producción se puede cambiar por OpenRouteService/Google con la misma firma. */
window.GDO = window.GDO || {};
(function () {
  const CACHE = 'gdo_geo_cache';
  // Georef: normalizador oficial de direcciones de Argentina (apis.datos.gob.ar).
  // Gratis, sin API key ni tarjeta, CORS habilitado, coordenadas a nivel de casa
  // y mucha mejor cobertura que OSM en Hurlingham/Villa Tesei.
  const GEOREF = 'https://apis.datos.gob.ar/georef/api';
  const norm = (s) => String(s || '').trim().toLowerCase().replace(/\s+/g, ' ');

  // ---- Zona de reparto de GDO ---------------------------------------------
  // Una misma calle (p. ej. "Jauretche 410") existe en decenas de pueblos de
  // la provincia; sin acotar, Georef devuelve cualquiera (¡Olavarría, a 350 km!).
  // Por eso restringimos TODO a los partidos donde realmente reparte GDO.
  // Hurlingham es la base (Villa Tesei). Editá esta lista si cambia la zona.
  const ZONA = {
    provincia: 'Buenos Aires',
    // Orden = prioridad para MOSTRAR primero (no es filtro). Las más habituales.
    partidos: ['Hurlingham', 'Ituzaingó', 'Morón', 'Tres de Febrero',
      'La Matanza', 'General San Martín', 'San Miguel', 'Malvinas Argentinas',
      'José C. Paz'],
    // Caja geográfica: toda la provincia de Buenos Aires + CABA. Solo se usa
    // para sesgar sugerencias y acotar el respaldo OSM/Nominatim; Google no se
    // limita a esto (ubica en cualquier lado).
    box: { minLng: -63.5, minLat: -41.1, maxLng: -56.6, maxLat: -33.2 },
  };
  const _sinAcento = (s) => String(s || '').toLowerCase()
    .replace(/[áàä]/g, 'a').replace(/[éèë]/g, 'e').replace(/[íìï]/g, 'i')
    .replace(/[óòö]/g, 'o').replace(/[úùü]/g, 'u').trim();
  const _zonaSet = ZONA.partidos.map(_sinAcento);
  // Posición en el orden de cercanía (0 = más habitual). -1 = no listado.
  const zonaRank = (partido) => _zonaSet.indexOf(_sinAcento(partido));
  // Ya no filtramos por zona: aceptamos toda la provincia (la lista solo ordena).
  const inZona = (partido) => true;

  // ---- Localidades de la zona (para separar calle de localidad) -----------
  // Georef necesita SOLO la calle (y la altura) en el campo "direccion". Si el
  // texto trae la localidad pegada (p. ej. "Valentín Alsina William Morris"),
  // la interpreta como nombre de calle y NO encuentra nada. Por eso detectamos
  // la localidad al final de la dirección, la separamos y la mandamos aparte.
  const LOCALIDADES = [
    'hurlingham', 'william morris', 'villa tesei', 'villa club',
    'moron', 'castelar', 'el palomar', 'haedo', 'villa sarmiento',
    'ituzaingo', 'villa udaondo', 'parque leloir', 'villa gobernador udaondo',
    'caseros', 'santos lugares', 'saenz pena', 'jose ingenieros', 'ciudadela',
    'el libertador', 'churruca', 'martin coronado', 'pablo podesta',
    'loma hermosa', 'ciudad jardin', 'tres de febrero',
    'san andres', 'villa ballester', 'jose leon suarez', 'billinghurst',
    'general san martin', 'san martin',
    'san miguel', 'bella vista', 'munro', 'los polvorines', 'pablo nogues',
    'grand bourg', 'tortuguitas', 'del viso', 'jose c paz',
    'merlo', 'san antonio de padua', 'padua', 'libertad', 'parque san martin',
    'moreno', 'paso del rey', 'francisco alvarez',
  ].sort((a, b) => b.length - a.length); // más larga primero (matchea antes)

  // "Calle [altura] [, ] Localidad" -> { calle, localidad }. Trabaja sobre el
  // texto sin acentos y normalizado (Georef es insensible a acentos).
  function partirDireccion(base) {
    const limpio = _sinAcento(base).replace(/[.,]/g, ' ').replace(/\s+/g, ' ').trim();
    for (const loc of LOCALIDADES) {
      if (limpio === loc) return { calle: '', localidad: loc };
      if (limpio.endsWith(' ' + loc)) return { calle: limpio.slice(0, limpio.length - loc.length).trim(), localidad: loc };
    }
    return { calle: limpio, localidad: '' };
  }

  // Saca la altura (número) del final de una calle: "valentin alsina 1200" -> "valentin alsina".
  const _soloCalle = (s) => String(s || '').replace(/\s*\d+\s*$/, '').trim();

  // De un campo "entre calles" saca hasta 2 nombres de calle de cruce. Acepta
  // "Calle A y Calle B", "entre A y B", "A esquina B", "A / B", "A esq. B".
  function crucesDe(entrecalles) {
    let s = _sinAcento(entrecalles).replace(/[.,]/g, ' ').replace(/\s+/g, ' ').trim();
    if (!s) return [];
    s = s.replace(/^entre\s+/, '').replace(/\besquina\b|\besq\b/g, ' y ');
    return s.split(/\s+y\s+|\s*\/\s*/).map((x) => x.trim()).filter(Boolean).slice(0, 2);
  }

  // Geolocaliza por intersección (esquina): "calle y cruce". Si hay dos cruces,
  // promedia las dos esquinas para caer a mitad de cuadra (lo más cercano a la
  // casa). Devuelve {lat,lng,...} o null. Es lo más PRECISO y además distingue
  // calles homónimas (p. ej. Valentín Alsina de Hurlingham vs. la de W. Morris):
  // un cruce dado existe en una sola de las dos.
  async function geocodeInterseccion(calle, cruces, localidad) {
    const pts = [];
    for (const cr of cruces) {
      const q = calle + ' y ' + cr;
      let inter = (await _georefQuery(q, ZONA.provincia, null, 3, localidad))
        .filter((it) => it.lat != null && inZona(it.partido))
        .sort((a, b) => zonaRank(a.partido) - zonaRank(b.partido));
      if (!inter.length && localidad) {
        inter = (await _georefQuery(q, ZONA.provincia, null, 5))
          .filter((it) => it.lat != null && inZona(it.partido))
          .sort((a, b) => zonaRank(a.partido) - zonaRank(b.partido));
      }
      if (inter.length) pts.push(inter[0]);
    }
    if (!pts.length) return null;
    const lat = pts.reduce((s, p) => s + p.lat, 0) / pts.length;
    const lng = pts.reduce((s, p) => s + p.lng, 0) / pts.length;
    return { lat, lng, display: pts[0].label, localidad: pts[0].localidad || '', partido: pts[0].partido || '', aprox: pts.length < 2 };
  }
  function loadCache() { try { return JSON.parse(localStorage.getItem(CACHE) || '{}'); } catch (e) { return {}; } }
  function saveCache(c) { try { localStorage.setItem(CACHE, JSON.stringify(c)); } catch (e) {} }

  // Una consulta a Georef /direcciones. Devuelve [{label,direccion,lat,lng,...}].
  async function _georefQuery(q, provincia, departamento, max, localidad) {
    const params = { direccion: q, provincia: provincia || 'Buenos Aires', max: String(max || 6), campos: 'estandar' };
    if (departamento) params.departamento = departamento;
    if (localidad) params.localidad = localidad;
    const r = await fetch(GEOREF + '/direcciones?' + new URLSearchParams(params), { headers: { Accept: 'application/json' } });
    if (!r.ok) return [];
    const data = await r.json();
    const arr = (data && data.direcciones) || [];
    const out = [];
    for (const d of arr) {
      const u = d.ubicacion || {};
      const calle = (d.calle && d.calle.nombre) || '';
      if (!calle) continue;
      const altura = (d.altura && d.altura.valor) ? (' ' + d.altura.valor) : '';
      const loc = (d.localidad_censal && d.localidad_censal.nombre) || '';
      const part = (d.departamento && d.departamento.nombre) || '';
      const direccion = (calle + altura).trim() + (loc ? ', ' + loc : '');
      out.push({
        label: d.nomenclatura || direccion, direccion,
        lat: (u.lat != null ? +u.lat : null), lng: (u.lon != null ? +u.lon : null),
        localidad: loc, partido: part,
      });
    }
    return out;
  }

  // Sugerencias de direcciones mientras se escribe (autocompletado). Consulta
  // Georef /direcciones y devuelve [{label, direccion, lat, lng, localidad, partido}].
  // SIEMPRE acota a la zona de reparto (ZONA.partidos): primero Hurlingham y
  // luego el resto de la provincia filtrado a esos partidos, así nunca se ofrece
  // una calle homónima de un pueblo lejano. opts: { max } (provincia/departamento
  // se mantienen por compatibilidad pero ya no cambian el resultado).
  // ===== Google Places (autocompletado "pro", SDK nuevo) =====
  // Sugerencias mientras se escribe usando Places (AutocompleteSuggestion). Es
  // el motor más confiable en Argentina. Devuelve items SIN coordenadas (solo
  // el texto + el placePrediction): las coords se resuelven al ELEGIR (1 sola
  // consulta de detalle), para no gastar de más. Si Google no está disponible o
  // falla, devuelve null y se usa Georef. _gDisabled corta reintentos si la API
  // está denegada (clave sin permiso / API no habilitada).
  let _gToken = null, _gDisabled = false;
  async function suggestGoogle(text) {
    try {
      if (_gDisabled) return null;
      if (!(GDO.Google && GDO.Google.disponible)) return null;
      if (!(window.google && google.maps && google.maps.places)) return null;
      const P = google.maps.places;
      if (!P.AutocompleteSuggestion || !P.AutocompleteSuggestion.fetchAutocompleteSuggestions) return null;
      if (!_gToken && P.AutocompleteSessionToken) _gToken = new P.AutocompleteSessionToken();
      const b = ZONA.box;
      const req = {
        input: text,
        includedRegionCodes: ['ar'],
        language: 'es',
        locationBias: { west: b.minLng, south: b.minLat, east: b.maxLng, north: b.maxLat },
      };
      if (_gToken) req.sessionToken = _gToken;
      const res = await P.AutocompleteSuggestion.fetchAutocompleteSuggestions(req);
      const sugg = (res && res.suggestions) || [];
      const out = [];
      for (const s of sugg) {
        const pp = s.placePrediction;
        if (!pp) continue;
        const label = (pp.text && (pp.text.text || pp.text)) || '';
        if (!label) continue;
        out.push({ label: String(label), _pp: pp, _placeId: pp.placeId || null, lat: null, lng: null, localidad: '' });
      }
      return out;
    } catch (e) { _gDisabled = true; return null; }
  }

  // Resuelve coords + localidad de una sugerencia de Google al elegirla.
  async function placeCoords(item) {
    try {
      if (!(window.google && google.maps && google.maps.places)) return null;
      let place = null;
      if (item._pp && item._pp.toPlace) place = item._pp.toPlace();
      else if (item._placeId && google.maps.places.Place) place = new google.maps.places.Place({ id: item._placeId });
      if (!place) return null;
      await place.fetchFields({ fields: ['location', 'addressComponents', 'formattedAddress'] });
      _gToken = null; // cerrada la sesión: la próxima búsqueda abre una nueva
      const loc = place.location;
      const lat = loc && (typeof loc.lat === 'function' ? loc.lat() : loc.lat);
      const lng = loc && (typeof loc.lng === 'function' ? loc.lng() : loc.lng);
      if (lat == null || lng == null) return null;
      let localidad = '', calle = '', num = '';
      (place.addressComponents || []).forEach((c) => {
        const t = c.types || [];
        const txt = c.longText || c.long_name || '';
        if (!localidad && (t.indexOf('locality') >= 0 || t.indexOf('sublocality') >= 0 || t.indexOf('administrative_area_level_2') >= 0)) localidad = txt;
        if (t.indexOf('route') >= 0) calle = txt;
        if (t.indexOf('street_number') >= 0) num = txt;
      });
      const direccion = calle ? (calle + (num ? ' ' + num : '')) : (place.formattedAddress || item.label);
      return { lat: +lat, lng: +lng, localidad: localidad, direccion: direccion };
    } catch (e) { return null; }
  }

  async function suggest(text, opts) {
    const q = String(text || '').trim();
    if (q.length < 4) return [];
    opts = opts || {};
    const max = opts.max || 6;
    // 1) Google primero (lo más confiable en Argentina). Si no está disponible o
    //    falla, caemos a Georef (gratis) sin romper la experiencia.
    try { const g = await suggestGoogle(q); if (g && g.length) return g.slice(0, max); } catch (e) {}
    try {
      const out = [], seen = {};
      const push = (list) => {
        for (const it of list) {
          const key = norm(it.label);
          if (seen[key]) continue;
          seen[key] = 1; out.push(it);
          if (out.length >= max) break;
        }
      };
      // Separamos la localidad si el usuario la escribió pegada a la calle.
      const { calle, localidad } = partirDireccion(q);
      const qCalle = calle || q;
      // 0) Si hay localidad detectada, buscamos la calle filtrando por ella.
      if (localidad) push((await _georefQuery(qCalle, ZONA.provincia, null, max, localidad)).filter((it) => inZona(it.partido)));
      // 1) Base: Hurlingham (zona principal de GDO) — match exacto y rápido.
      if (out.length < max) push(await _georefQuery(qCalle, ZONA.provincia, 'Hurlingham', max));
      // 2) Completar con el resto de la PROVINCIA pero filtrando SOLO a los
      //    partidos de la zona de reparto (Morón, Ituzaingó, etc.). Así nunca
      //    aparece una calle homónima de un pueblo lejano.
      if (out.length < max) {
        const prov = await _georefQuery(qCalle, ZONA.provincia, null, 30);
        push(prov.filter((it) => inZona(it.partido)));
      }
      // Ordenar por cercanía de zona (Hurlingham primero).
      out.sort((a, b) => {
        const ra = zonaRank(a.partido), rb = zonaRank(b.partido);
        return (ra < 0 ? 99 : ra) - (rb < 0 ? 99 : rb);
      });
      return out.slice(0, max);
    } catch (e) { return []; }
  }

  // Una consulta a Nominatim ACOTADA a la caja de la zona de reparto (bounded=1)
  // y validada contra esa caja: si el único resultado cae fuera del GBA oeste lo
  // descartamos (mejor "sin ubicar" que mandar al chofer a otra ciudad).
  async function _queryBounded(direccion, aprox) {
    try {
      const q = /argentina/i.test(direccion) ? direccion : direccion + ', Buenos Aires, Argentina';
      const b = ZONA.box;
      const url = 'https://nominatim.openstreetmap.org/search?' + new URLSearchParams({
        q, format: 'jsonv2', limit: '1', countrycodes: 'ar',
        viewbox: [b.minLng, b.minLat, b.maxLng, b.maxLat].join(','), bounded: '1',
      });
      const r = await fetch(url, { headers: { Accept: 'application/json' } });
      if (!r.ok) return null;
      const arr = await r.json();
      if (!arr || !arr.length) return null;
      const lat = parseFloat(arr[0].lat), lng = parseFloat(arr[0].lon);
      if (lat < b.minLat || lat > b.maxLat || lng < b.minLng || lng > b.maxLng) return null;
      return { lat, lng, display: arr[0].display_name, aprox: !!aprox };
    } catch (e) { return null; }
  }

  // Quita la altura (número de calle) para un fallback a nivel de calle:
  // "Jauretche 410, Villa Tesei" -> "Jauretche, Villa Tesei".
  function sinAltura(base) {
    const partes = base.split(',');
    partes[0] = partes[0].replace(/\s*\d+\s*$/, '').trim();
    return partes.map((s) => s.trim()).filter(Boolean).join(', ');
  }

  // Geocodificación con Google (Maps JavaScript API). Solo se usa si hay clave
  // cargada (GDO.CONFIG.googleKey). Es el motor MÁS preciso en Argentina: ubica
  // a nivel de puerta. Igual validamos que el punto caiga dentro de la zona de
  // reparto; si no, devolvemos null para que sigan Georef/OSM. No requiere
  // separar localidad ni calle: Google entiende la dirección completa.
  async function _googleGeocode(direccion) {
    try {
      if (!GDO.Google) return null;
      if (!GDO.Google.disponible) { const ok = await GDO.Google.ready; if (!ok) return null; }
      if (typeof google === 'undefined' || !google.maps || !google.maps.Geocoder) return null;
      const b = ZONA.box;
      const bounds = new google.maps.LatLngBounds(
        new google.maps.LatLng(b.minLat, b.minLng),
        new google.maps.LatLng(b.maxLat, b.maxLng));
      const q = /argentina/i.test(direccion) ? direccion : direccion + ', Buenos Aires, Argentina';
      const geocoder = new google.maps.Geocoder();
      const dentro = (lat, lng) => lat >= b.minLat && lat <= b.maxLat && lng >= b.minLng && lng <= b.maxLng;
      return await new Promise((resolve) => {
        geocoder.geocode({ address: q, bounds, region: 'ar', componentRestrictions: { country: 'AR' } }, (results, status) => {
          if (status !== 'OK' || !results || !results.length) { resolve(null); return; }
          // Preferimos un resultado dentro de la zona de reparto, pero si la
          // dirección cae AFUERA igual la aceptamos: Google ya está restringido a
          // Argentina y es preciso en todo el AMBA. (Antes la rechazábamos y la
          // dirección quedaba sin ubicar / sin mapa; ahora SIEMPRE ubica.)
          let r = results.find((x) => { const l = x.geometry.location; return dentro(l.lat(), l.lng()); }) || results[0];
          const lat = r.geometry.location.lat(), lng = r.geometry.location.lng();
          const lt = r.geometry.location_type; // ROOFTOP > RANGE_INTERPOLATED > GEOMETRIC_CENTER > APPROXIMATE
          const aprox = !(lt === 'ROOFTOP' || lt === 'RANGE_INTERPOLATED');
          let loc = '';
          (r.address_components || []).forEach((c) => {
            if (!loc && (c.types.indexOf('locality') >= 0 || c.types.indexOf('sublocality') >= 0)) loc = c.long_name;
          });
          resolve({ lat, lng, display: r.formatted_address, localidad: loc, partido: '', aprox });
        });
      });
    } catch (e) { return null; }
  }

  // Devuelve una Promesa con {lat,lng,display,aprox} o null si no se encontró.
  // Orden de motores: Google (si hay clave, lo más preciso) → Georef (oficial AR)
  // → OSM/Nominatim. OSM en esta zona muchas veces no tiene la altura exacta; si
  // la dirección completa falla, reintenta sin el número para caer al menos a
  // nivel de calle (marca aprox:true) en vez de no ubicar nada.
  async function geocode(direccion, entrecalles) {
    const base = String(direccion || '').trim();
    if (!base) return null;
    const ec = String(entrecalles || '').trim();
    // Clave de caché versionada ('z6'): invalida lo guardado por versiones
    // anteriores (limpia los "no encontrada" cacheados cuando la zona estaba
    // restringida, p. ej. Ramos Mejía) y fuerza re-geocodificar con Google.
    const key = 'z6|' + norm(base) + '|' + norm(ec);
    const cache = loadCache();
    if (Object.prototype.hasOwnProperty.call(cache, key)) return cache[key];
    let res = null;
    // 0) Google primero (si hay clave): es el más preciso en Argentina.
    res = await _googleGeocode(base);
    // Separamos la localidad (si viene pegada) para no romper el parser de Georef.
    const { calle, localidad } = partirDireccion(base);
    const qCalle = calle || base;
    if (!res) try {
      // 0) Si hay entre-calles, intentamos la ESQUINA primero: es lo más preciso
      //    y distingue calles homónimas (la Valentín Alsina de Hurlingham de la
      //    de William Morris) sin depender de la localidad escrita.
      const cruces = crucesDe(ec);
      if (cruces.length) res = await geocodeInterseccion(_soloCalle(qCalle), cruces, localidad);
      // Si la esquina no resolvió, ubicamos por calle (a nivel de cuadra/altura).
      if (!res) {
        let list = [];
        // 1) Si detectamos localidad, la usamos como filtro (lo más preciso).
        if (localidad) {
          list = (await _georefQuery(qCalle, ZONA.provincia, null, 5, localidad))
            .filter((it) => it.lat != null && inZona(it.partido))
            .sort((a, b) => zonaRank(a.partido) - zonaRank(b.partido));
        }
        // 2) Georef en Hurlingham (base de GDO) con la calle sola.
        if (!list.length) list = (await _georefQuery(qCalle, ZONA.provincia, 'Hurlingham', 3)).filter((it) => it.lat != null);
        // 3) Si no está en Hurlingham, buscar en el resto de la zona de reparto.
        if (!list.length) {
          const prov = await _georefQuery(qCalle, ZONA.provincia, null, 30);
          list = prov.filter((it) => inZona(it.partido) && it.lat != null)
            .sort((a, b) => zonaRank(a.partido) - zonaRank(b.partido));
        }
        if (list.length) {
          const s = list[0];
          res = { lat: s.lat, lng: s.lng, display: s.label, localidad: s.localidad || '', partido: s.partido || '', aprox: false };
        }
      }
    } catch (e) {}
    // 4) Fallback a OSM/Nominatim, SIEMPRE acotado a la zona; reintento sin altura.
    if (!res) res = await _queryBounded(base, false);
    if (!res) {
      const b2 = sinAltura(base);
      if (norm(b2) !== norm(base)) res = await _queryBounded(b2, true);
    }
    // Solo cacheamos resultados POSITIVOS: si no se encontró (null), NO lo
    // guardamos, así la próxima vez se reintenta.
    if (res) { cache[key] = res; saveCache(cache); }
    return res;
  }

  // Geolocaliza en segundo plano los pedidos pendientes que no tienen coords.
  // Llama onUpdate() cada vez que ubica uno. Va de a uno con pausa (Nominatim).
  let _running = false;
  async function locatePending(onUpdate) {
    if (_running || !GDO.Store) return;
    _running = true;
    try {
      const pend = GDO.Store.pedidos().filter((p) => p.estado === 'pendiente' && p.lat == null && p.direccion);
      for (const p of pend) {
        const g = await geocode(p.direccion);
        if (g) { p.lat = g.lat; p.lng = g.lng; if (g.localidad && !p.localidad) p.localidad = g.localidad; GDO.Store.save(); if (onUpdate) try { onUpdate(p); } catch (e) {} }
        await new Promise((res) => setTimeout(res, 1100));
      }
    } finally { _running = false; }
  }

  // Autocompletado de direcciones sobre un <input>. Sin dependencias. El
  // dropdown se cuelga del <body> con position:fixed anclado al campo, así
  // NINGÚN contenedor con overflow (modales, drawers) lo puede recortar. Muestra
  // sugerencias de Georef mientras se escribe (debounce). Al elegir una, completa
  // el input y llama onPick({ direccion, lat, lng, localidad, partido }).
  function attachAutocomplete(input, onPick, opts) {
    if (!input || input._gdoAuto) return;
    input._gdoAuto = true;
    opts = opts || {};
    input.setAttribute('autocomplete', 'off');

    const box = document.createElement('div');
    box.className = 'gdo-ac';
    box.style.cssText = 'position:fixed;z-index:99999;background:#fff;color:#1a1a1a;border:1px solid #ddd;border-radius:8px;box-shadow:0 8px 24px rgba(0,0,0,.18);max-height:240px;overflow:auto;display:none';
    document.body.appendChild(box);

    let timer = null, lastQ = '', items = [];
    const place = () => {
      const r = input.getBoundingClientRect();
      box.style.left = r.left + 'px';
      box.style.top = (r.bottom + 2) + 'px';
      box.style.width = r.width + 'px';
    };
    const hide = () => { box.style.display = 'none'; box.innerHTML = ''; items = []; };
    const render = (list) => {
      items = list;
      if (!list.length) { hide(); return; }
      input._gdoVio = true; // a este cliente le aparecieron sugerencias: tiene que elegir una
      box.innerHTML = list.map((it, i) =>
        `<div class="gdo-ac-item" data-i="${i}" style="padding:9px 11px;cursor:pointer;font-size:14px;border-top:${i ? '1px solid #f0f0f0' : '0'}">${
          String(it.label).replace(/[<>&]/g, (c) => ({ '<': '&lt;', '>': '&gt;', '&': '&amp;' }[c]))
        }</div>`).join('');
      place();
      box.style.display = 'block';
    };
    const pick = async (it) => {
      hide();
      let enriched = it;
      // Sugerencia de Google: trae solo el texto; resolvemos coords al elegir.
      if (it && it.lat == null && (it._pp || it._placeId) && typeof placeCoords === 'function') {
        const d = await placeCoords(it).catch(() => null);
        if (d) enriched = Object.assign({}, it, d);
      }
      input.value = (enriched && (enriched.direccion || enriched.label)) || input.value;
      if (onPick) try { onPick(enriched); } catch (e) {}
    };

    box.addEventListener('mousedown', (e) => {
      const el = e.target.closest('.gdo-ac-item');
      if (!el) return;
      e.preventDefault();
      const it = items[+el.dataset.i];
      if (it) pick(it);
    });
    box.addEventListener('mouseover', (e) => {
      const el = e.target.closest('.gdo-ac-item');
      [...box.children].forEach((c) => { c.style.background = ''; });
      if (el) el.style.background = '#fff4ea';
    });

    input.addEventListener('input', () => {
      const q = input.value.trim();
      if (timer) clearTimeout(timer);
      if (q.length < 4) { hide(); return; }
      timer = setTimeout(async () => {
        if (q === lastQ) return;
        lastQ = q;
        const list = await suggest(q, opts);
        if (input.value.trim() === q) render(list);
      }, 350);
    });
    // reubicar mientras está abierto (scroll del modal / resize)
    const onMove = () => { if (box.style.display === 'block') place(); };
    window.addEventListener('scroll', onMove, true);
    window.addEventListener('resize', onMove);
    input.addEventListener('blur', () => setTimeout(hide, 150));
  }

  /* Castelar Sur e Ituzaingó Sur: por ahora NO se entrega (decisión de Matías, 16-nov-2026). Morón se entrega entero.
     El código postal no los separa (Castelar entero es 1712, Ituzaingó entero 1714): el límite son
     las vías del tren Sarmiento. Tendido tomado de OpenStreetMap, [lng, lat] de oeste a este. */
  const VIAS = [[-58.7000, -34.66575], [-58.6900, -34.66445], [-58.6775, -34.66286], [-58.6725, -34.66168], [-58.6650, -34.65921], [-58.6575, -34.65686], [-58.6500, -34.65429], [-58.6425, -34.65233], [-58.6375, -34.65071], [-58.6300, -34.64912], [-58.6250, -34.64841], [-58.6225, -34.64824], [-58.6175, -34.64818], [-58.6125, -34.64731], [-58.5950, -34.64490], [-58.5655, -34.64060]];
  function latVias(lng) {
    let i = 0;
    while (i < VIAS.length - 2 && lng > VIAS[i + 1][0]) i++;
    const a = VIAS[i], b = VIAS[i + 1];
    return a[1] + (b[1] - a[1]) * (lng - a[0]) / (b[0] - a[0]);
  }
  // Ciudadela (Matías, 3-dic-2026): se entrega desde la Autopista del Oeste hacia las vías del Sarmiento
  // y también cruzándolas. Del otro lado de la autopista (hacia Caseros) NO se entrega.
  // Tendido del Acceso Oeste tomado de OpenStreetMap, [lng, lat] de oeste a este.
  const AUTOPISTA = [[-58.5950, -34.63220], [-58.5850, -34.63129], [-58.5750, -34.63123], [-58.5650, -34.63062], [-58.5550, -34.62958], [-58.5500, -34.63025], [-58.5400, -34.63391], [-58.5350, -34.63485], [-58.5290, -34.63465]];
  function latAutopista(lng) {
    let i = 0;
    while (i < AUTOPISTA.length - 2 && lng > AUTOPISTA[i + 1][0]) i++;
    const a = AUTOPISTA[i], b = AUTOPISTA[i + 1];
    return a[1] + (b[1] - a[1]) * (lng - a[0]) / (b[0] - a[0]);
  }
  const SIN_CIUDADELA = 'Ciudadela (pasando la Autopista del Oeste)';
  function sinEntregaCiudadela(lat, lng) { return +lng > -58.60 && +lng < -58.52 && +lat > latAutopista(+lng) ? SIN_CIUDADELA : ''; }
  const sinTilde = (s) => String(s || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
  // ¿En esa localidad hay un lado al que no vamos?
  const conVias = (localidad) => { const l = sinTilde(localidad); return /castelar/.test(l) ? 'Castelar' : /ituzaingo/.test(l) ? 'Ituzaingó' : /ciudadela/.test(l) ? 'Ciudadela' : ''; };
  // 'Castelar Sur' / 'Ituzaingó Sur' / 'Morón Sur' si el punto cae al sur de las vías; '' si se entrega.
  function sinEntrega(lat, lng, localidad) {
    const m = conVias(localidad);
    if (!m || lat == null || lng == null || isNaN(+lat) || isNaN(+lng)) return '';
    if (m === 'Ciudadela') return sinEntregaCiudadela(lat, lng);
    if (+lng < -58.72 || +lng > -58.5655) return '';   // lejos de ese tramo: lo resuelve el control de partido
    return +lat < latVias(+lng) ? m + ' Sur' : '';
  }

  // El aviso para el cliente si ese punto cae donde no vamos; '' si se entrega.
  function avisoSinEntrega(lat, lng, localidad) {
    const sur = sinEntrega(lat, lng, localidad);
    if (!sur) return '';
    return sur === SIN_CIUDADELA ? 'Por ahora no entregamos en esa parte de Ciudadela (pasando la Autopista del Oeste) 🙏' : 'Por ahora no entregamos en ' + sur + ' (al sur de las vías del tren) 🙏';
  }

  /* Vigila la dirección mientras el cliente la carga. Si eligió Castelar o Ituzaingó se le avisa que
     solo vamos al norte de las vías y, si la dirección cae al sur, no se deja enviar el pedido.
     La dirección se ubica ANTES de tocar "Enviar" (al elegirla o al salir del campo), porque el
     envío abre WhatsApp y no puede esperar. Si no se puede ubicar, pasa: lo marca el panel.
     o = { dir: <input>, entre: <input>, loc: () => 'Castelar' }  →  { revisar(sugerencia), msg() } */
  function vigilarEntrega(o) {
    let msg = '', turno = 0, pick = null;
    const caja = document.createElement('div');
    caja.style.cssText = 'display:none;margin:6px 0 2px;padding:8px 10px;border-radius:8px;font-size:13px;line-height:1.35';
    try { o.dir.insertAdjacentElement('afterend', caja); } catch (e) { /* sin lugar: igual se controla al enviar */ }
    const mostrar = (texto, mal) => {
      caja.textContent = texto; caja.style.display = texto ? 'block' : 'none';
      caja.style.background = mal ? '#fdecea' : '#f4f4f4'; caja.style.color = mal ? '#b3261e' : '#555'; caja.style.fontWeight = mal ? '700' : '400';
    };
    async function revisar(it) {
      if (it !== undefined) pick = it;
      const loc = (o.loc && o.loc()) || '', m = conVias(loc), dir = String(o.dir.value || '').trim();
      const n = ++turno;
      msg = '';
      if (!m) return mostrar('');
      const info = m === 'Ciudadela' ? 'En Ciudadela por ahora entregamos solo hasta la Autopista del Oeste (del lado de Caseros no).' : 'En ' + m + ' por ahora entregamos solo del lado norte de las vías del tren.';
      mostrar(info);
      if (!dir) return;
      let p = pick && pick.lat != null && pick.direccion && String(pick.direccion).toLowerCase() === dir.toLowerCase() ? pick : null;
      // Con tope de 8 s: si el mapa no contesta, el pedido pasa igual (lo marca el panel).
      if (!p) { try { p = await Promise.race([geocode(dir + ' ' + loc, o.entre ? o.entre.value : ''), new Promise((ok) => setTimeout(() => ok(null), 8000))]); } catch (e) { p = null; } }
      if (n !== turno) return;
      const aviso = p && p.lat != null ? avisoSinEntrega(p.lat, p.lng != null ? p.lng : p.lon, loc) : '';
      if (aviso) { msg = aviso; mostrar(msg, true); }
      else mostrar(info);
    }
    o.dir.addEventListener('change', () => revisar());
    if (o.entre) o.entre.addEventListener('change', () => revisar());
    return { revisar, msg: () => msg };
  }

  /* Dirección ELEGIDA de las sugerencias (pedido de Matías 30-nov-2026: no quiere ubicar a mano los
     pedidos de la pauta). '' si está bien; si no, el mensaje para el cliente. Vale solo si el texto del
     campo es el de la sugerencia elegida, con coordenadas y con altura. Si el buscador no cargó, o al
     cliente nunca le apareció ninguna sugerencia (Google caído, barrio cerrado), al segundo intento
     pasa igual: no se pierde la venta y el pedido se ubica en el panel. */
  function dirElegida(input, it) {
    if (!input || !input._gdoAuto) return '';
    const v = String(input.value || '').trim().toLowerCase();
    const elegida = it && it.lat != null && String(it.direccion || it.label || '').trim().toLowerCase() === v;
    if (elegida && /\d/.test(v)) return '';
    if (elegida) return 'Escribí también la altura (el número) y elegí la sugerencia que aparece abajo.';
    if (!input._gdoVio && input._gdoIntento) return '';
    input._gdoIntento = true;
    return 'Escribí tu dirección (calle y altura), esperá que aparezca la sugerencia abajo y tocala para elegirla.';
  }

  GDO.Geo = { sinEntrega, avisoSinEntrega, vigilarEntrega, geocode, suggest, attachAutocomplete, locatePending, dirElegida };
})();

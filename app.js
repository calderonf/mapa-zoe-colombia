'use strict';

const $ = (id) => document.getElementById(id);
const storageKey = 'mapa-zoe-colombia-v1';
const colombiaBounds = [[-4.3, -79.1], [13.7, -66.8]];
const statusLabels = { compatible: 'Compatible', pending: 'Por verificar', issue: 'Con fallas', incompatible: 'Incompatible' };
const phaseLabels = { three: 'Trifásica', single: 'Monofásica', split: 'Bifásica / split-phase', unknown: 'Por confirmar' };
const connectorLabels = { type2: 'Tipo 2 AC', ccs2: 'CCS2 DC', portable: 'Cargador portátil', other: 'Otro conector', unknown: 'Por confirmar' };
const statusOrder = { compatible: 0, issue: 1, pending: 2, incompatible: 3 };
const tileUrl = 'https://tile.openstreetmap.org/{z}/{x}/{y}.png';
const tileAttribution = '&copy; <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener">OpenStreetMap contributors</a>';
let stations = [];
let seedStations = [];
let selectedId = null;
let statusFilter = 'all';
let mapMode = 'ac';
let editingId = null;
let map;
let markerLayer;
let pickerMap;
let pickerMarker;
let locationMarker;
let markers = new Map();
let toastTimer;
let db;
let firestore;
let sharedEvents = [];
let sharedReady = false;
let legacyStations = null;

function updateConnection(message) {
  document.querySelectorAll('.connection-status').forEach((element) => { element.textContent = message; });
}

function applySharedEvents() {
  const result = new Map(seedStations.map((station) => [station.id, { ...station, comments: [...(station.comments || [])] }]));
  const events = sharedEvents.slice().sort((a, b) => (a.createdAt?.seconds || 0) - (b.createdAt?.seconds || 0) || (a.createdAt?.nanoseconds || 0) - (b.createdAt?.nanoseconds || 0) || a.id.localeCompare(b.id));
  for (const event of events) {
    if (event.kind === 'station') {
      const old = result.get(event.stationId);
      result.set(event.stationId, { ...(old || { id: event.stationId, source: 'Aporte de la comunidad', sourceUrl: '', sourceLicense: '', comments: [] }), ...event.data, id: event.stationId, comments: old?.comments || [] });
    } else if (event.kind === 'comment') {
      const station = result.get(event.stationId);
      if (!station) continue;
      station.comments.push({ id: event.id, ...event.data });
      if (event.data.status) {
        station.status = event.data.status;
        station.reportDate = event.data.date.slice(0, 10);
        station.reportLabel = 'Actualizado por la comunidad';
      }
    }
  }
  stations = [...result.values()].map(normalizeStation);
}

async function writeEvent(kind, stationId, data) {
  if (!sharedReady) { toast('Sin conexión con Firebase. Intenta de nuevo cuando vuelva la conexión.'); return false; }
  try {
    await firestore.addDoc(firestore.collection(db, 'contributions'), { kind, stationId, data, createdAt: firestore.serverTimestamp() });
    return true;
  } catch (error) {
    console.error('No se pudo guardar el aporte', error);
    toast('No se pudo publicar. Revisa tu conexión y vuelve a intentarlo.');
    return false;
  }
}

async function countVisit(api) {
  const ref = api.doc(db, 'stats', 'visits');
  try {
    let counted = false;
    try { counted = sessionStorage.getItem('zoe-visit') === '1'; } catch {}
    if (!counted) {
      await api.setDoc(ref, { count: api.increment(1) }, { merge: true });
      try { sessionStorage.setItem('zoe-visit', '1'); } catch {}
    }
    const snapshot = await api.getDoc(ref);
    if (snapshot.exists()) $('visits').textContent = 'Visitas: ' + snapshot.data().count.toLocaleString('es-CO');
  } catch (error) {
    console.warn('Contador de visitas no disponible', error.code);
  }
}

async function connectSharedData() {
  try {
    const [{ initializeApp }, api] = await Promise.all([
      import('https://www.gstatic.com/firebasejs/11.10.0/firebase-app.js'),
      import('https://www.gstatic.com/firebasejs/11.10.0/firebase-firestore.js')
    ]);
    firestore = api;
    db = api.getFirestore(initializeApp({
      apiKey: 'AIzaSyDh3yP6NwZquSgnG0CXdtfoqtCafFBYwCQ',
      authDomain: 'mapa-zoe-colombia.firebaseapp.com',
      projectId: 'mapa-zoe-colombia',
      appId: '1:418860592214:web:b73ab258cc08e63335dff7'
    }));
    countVisit(api);
    api.onSnapshot(api.collection(db, 'contributions'), { includeMetadataChanges: true }, (snapshot) => {
      sharedEvents = snapshot.docs.map((doc) => ({ ...doc.data(), id: doc.id }));
      sharedReady = !snapshot.metadata.fromCache;
      updateConnection(sharedReady ? 'Comunidad en línea' : 'Sin conexión');
      applySharedEvents();
      render();
      if (selectedId && !document.activeElement?.closest('#comment-form') && !$('station-dialog').open) {
        const selected = stations.find((station) => station.id === selectedId);
        if (selected) renderDetail(selected);
      }
    }, (error) => {
      console.error('Error al leer Firebase', error);
      sharedReady = false;
      updateConnection('Sin conexión');
      toast('No se pudo conectar con los datos compartidos.');
    });
  } catch (error) {
    console.error('No se pudo iniciar Firebase', error);
    updateConnection('Sin conexión');
    toast('No se pudo conectar con los datos compartidos.');
  }
}


function escapeHtml(value) {
  return String(value ?? '').replace(/[&<>"']/g, (char) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[char]);
}

function normalize(value) {
  return String(value ?? '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().trim();
}

function hasLocation(station) {
  return Number.isFinite(station.lat) && Number.isFinite(station.lng) && Math.abs(station.lat) <= 90 && Math.abs(station.lng) <= 180;
}

function chargingMode(station) {
  if (station.connector === 'ccs2' || station.status === 'dc_only') return 'dc';
  if (station.connector === 'type2' || station.connector === 'portable') return 'ac';
  return station.chargingMode === 'dc' ? 'dc' : 'ac';
}

function normalizeStation(station) {
  const mode = chargingMode(station);
  return { ...station, chargingMode: mode, status: station.status === 'dc_only' ? 'pending' : station.status };
}

function formatDate(value) {
  if (!value) return 'Sin fecha de prueba';
  const date = new Date(value.length === 10 ? value + 'T12:00:00' : value);
  return Number.isNaN(date.getTime()) ? 'Sin fecha de prueba' : new Intl.DateTimeFormat('es-CO', { dateStyle: 'medium' }).format(date);
}

function today() {
  const date = new Date();
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
}

function newId() {
  return typeof crypto.randomUUID === 'function' ? crypto.randomUUID() : `${Date.now()}-${Math.random().toString(36).slice(2)}`;
}

function toast(message) {
  clearTimeout(toastTimer);
  $('toast').textContent = message;
  $('toast').hidden = false;
  toastTimer = setTimeout(() => { $('toast').hidden = true; }, 4200);
}

function localChanges(baseStations, editedStations) {
  const baseById = new Map(baseStations.map((station) => [station.id, station]));
  const overrides = {};
  const additions = [];
  for (const station of editedStations) {
    const original = baseById.get(station.id);
    if (!original) {
      additions.push(station);
      continue;
    }
    const changes = Object.fromEntries(Object.entries(station).filter(([key, value]) =>
      key !== 'id' && JSON.stringify(value) !== JSON.stringify(original[key])
    ));
    if (Object.keys(changes).length) overrides[station.id] = changes;
  }
  return { version: 2, overrides, additions };
}

function applyLocalChanges(seed, saved) {
  const seedIds = new Set(seed.map((station) => station.id));
  const overrides = { ...(saved.overrides || {}) };
  const additions = saved.additions || [];
  // Paralelo 106 was a provisional reference to Paralelo 108. Transfer local contributions.
  const previous = overrides['grupo-32'];
  const legacy = additions.find((station) => station.id === 'grupo-32');
  if (previous || legacy) {
    const canonical = overrides['grupo-09'] || {};
    const combined = { ...(previous || {}), ...canonical };
    const comments = [...(legacy?.comments || []), ...(previous?.comments || []), ...(canonical.comments || [])];
    if (comments.length) combined.comments = [...new Map(comments.map((comment) => [comment.id, comment])).values()];
    overrides['grupo-09'] = combined;
  }
  return [
    ...seed.map((station) => {
      const local = overrides[station.id] || {};
      const publishedComments = station.comments || [];
      const publishedIds = new Set(publishedComments.map((comment) => comment.id));
      const localComments = (local.comments || []).filter((comment) => !publishedIds.has(comment.id));
      return { ...station, ...local, id: station.id, comments: [...publishedComments, ...localComments] };
    }),
    ...additions.filter((station) => station.id !== 'grupo-32' && !seedIds.has(station.id))
  ];
}

async function loadStations() {
  const response = await fetch('data/stations.json');
  if (!response.ok) throw new Error('Datos iniciales no disponibles');
  seedStations = await response.json();
  try {
    const local = JSON.parse(localStorage.getItem(storageKey) || 'null');
    if (Array.isArray(local)) {
      const oldResponse = await fetch('data/stations-iniciales-v1.json');
      if (oldResponse.ok) legacyStations = applyLocalChanges(seedStations, localChanges(await oldResponse.json(), local));
    } else if (local?.version === 2 && (local.additions?.length || Object.keys(local.overrides || {}).length)) {
      legacyStations = applyLocalChanges(seedStations, local);
    }
    if (legacyStations) $('export-local').hidden = false;
  } catch (error) { console.warn('No se pudo leer la copia local anterior', error); }
  return seedStations;
}

function addTiles(target, showAlert = false) {
  const layer = L.tileLayer(tileUrl, { maxZoom: 19, attribution: tileAttribution });
  if (showAlert) {
    let failures = 0;
    layer.on('tileerror', () => {
      if (++failures >= 4) {
        $('map-alert').textContent = 'No se pudo cargar parte del mapa base. Los puntos y el listado siguen disponibles.';
        $('map-alert').hidden = false;
      }
    });
    layer.on('tileload', () => { failures = 0; $('map-alert').hidden = true; });
  }
  layer.addTo(target);
}

function fitColombia() {
  map.fitBounds(colombiaBounds, { padding: [25, 25], animate: false });
}

function fitMappedStations() {
  const locations = visibleStations().filter(hasLocation).map((station) => [station.lat, station.lng]);
  if (locations.length) map.fitBounds(locations, { padding: [56, 70], maxZoom: 8, animate: false });
}

function initMap() {
  map = L.map('map', { zoomControl: false, minZoom: 3, maxZoom: 19, worldCopyJump: true });
  L.control.zoom({ position: 'bottomright' }).addTo(map);
  addTiles(map, true);
  markerLayer = L.markerClusterGroup({
    maxClusterRadius: 48,
    showCoverageOnHover: false,
    iconCreateFunction: (cluster) => L.divIcon({
      html: `<span title="${cluster.getChildCount()} ubicaciones agrupadas">${cluster.getChildCount()}</span>`,
      className: 'zoe-cluster',
      iconSize: [42, 42]
    })
  }).addTo(map);
  fitColombia();
  if (typeof ResizeObserver !== 'undefined') {
    new ResizeObserver(() => map.invalidateSize({ pan: false })).observe($('map'));
  }
}

function visibleStations() {
  const query = normalize($('search').value);
  const phase = $('phase-filter').value;
  return stations.filter((station) => {
    const matchesStatus = statusFilter === 'all' || station.status === statusFilter;
    const matchesPhase = mapMode === 'dc' || phase === 'all' || station.phase === phase;
    const searchable = normalize([station.name, station.city, station.operator, station.address].join(' '));
    return chargingMode(station) === mapMode && matchesStatus && matchesPhase && query.split(/\s+/).every((word) => searchable.includes(word));
  }).sort((a, b) => statusOrder[a.status] - statusOrder[b.status] || (a.source === 'Grupo Renault EV' ? 0 : 1) - (b.source === 'Grupo Renault EV' ? 0 : 1) || b.reportDate.localeCompare(a.reportDate) || a.name.localeCompare(b.name, 'es'));
}

function badge(status) {
  const value = statusLabels[status] ? status : 'pending';
  return `<span class="status ${value}"><i class="dot ${value}"></i>${statusLabels[value]}</span>`;
}

function connectorIcon(connector) {
  if (connector !== 'type2' && connector !== 'ccs2') return '';
  return `<span class="connector-icon connector-${connector}" aria-hidden="true"></span>`;
}

function pinIcon(status, selected = false, connector = 'unknown') {
  const value = statusLabels[status] ? status : 'pending';
  return L.divIcon({ className: `zoe-marker${selected ? ' is-selected' : ''}`, html: `<div class="pin ${value}">${connectorIcon(connector) || '<span>ϟ</span>'}</div>`, iconSize: [33, 33], iconAnchor: [15, 30] });
}

function stationCard(station) {
  const button = document.createElement('button');
  button.type = 'button';
  button.className = `station-card${station.id === selectedId ? ' selected' : ''}`;
  button.dataset.id = station.id;
  const meta = [station.city, station.operator].filter(Boolean).join(' · ');
  const extra = station.power ? `${station.power} kW` : connectorLabels[station.connector];
  button.innerHTML = `<span class="station-icon ${escapeHtml(station.status)}" aria-hidden="true">${connectorIcon(station.connector) || 'ϟ'}</span><div><h3>${escapeHtml(station.name)}</h3><p>${escapeHtml(meta)}</p><div class="station-meta">${badge(station.status)}<span class="station-power">${escapeHtml(extra)}${hasLocation(station) ? '' : ' · Sin ubicar'}</span></div></div><span class="station-arrow" aria-hidden="true">›</span>`;
  button.addEventListener('click', () => selectStation(station.id, true));
  return button;
}

function render() {
  const visible = visibleStations();
  const currentMode = stations.filter((station) => chargingMode(station) === mapMode);
  $('stat-all').textContent = currentMode.length;
  $('stat-confirmed').textContent = currentMode.filter((station) => station.status === 'compatible').length;
  $('stat-pending').textContent = currentMode.filter((station) => station.status === 'pending').length;
  $('result-count').textContent = `${visible.length} ${visible.length === 1 ? 'ubicación' : 'ubicaciones'}`;
  const withLocation = visible.filter(hasLocation);
  $('map-count').textContent = `${withLocation.length} puntos ${mapMode === 'ac' ? 'AC' : 'CCS2'}`;
  $('reset-filters').hidden = statusFilter === 'all' && $('search').value === '' && $('phase-filter').value === 'all';
  const list = $('station-list');
  list.replaceChildren(...visible.map(stationCard));
  if (!visible.length) list.innerHTML = '<div class="empty"><strong>No encontramos cargadores</strong>Prueba otra ciudad o cambia los filtros.</div>';
  markerLayer.clearLayers();
  markers = new Map();
  withLocation.forEach((station) => {
    const marker = L.marker([station.lat, station.lng], { icon: pinIcon(station.status, station.id === selectedId, station.connector), title: station.name, alt: station.name });
    const label = document.createElement('span');
    label.textContent = station.name;
    marker.bindTooltip(label, { direction: 'top', offset: [0, -24] });
    marker.on('click', () => selectStation(station.id, false));
    marker.addTo(markerLayer);
    markers.set(station.id, marker);
  });
  if (selectedId && !visible.some((station) => station.id === selectedId)) closeDetail();
}

function selectStation(id, center) {
  const station = stations.find((entry) => entry.id === id);
  if (!station) return;
  const old = stations.find((entry) => entry.id === selectedId);
  if (old && markers.has(old.id)) markers.get(old.id).setIcon(pinIcon(old.status, false, old.connector));
  selectedId = id;
  document.querySelectorAll('.station-card').forEach((card) => card.classList.toggle('selected', card.dataset.id === id));
  if (markers.has(id)) markers.get(id).setIcon(pinIcon(station.status, true, station.connector));
  renderDetail(station);
  if (center && hasLocation(station)) {
    map.setView([station.lat, station.lng], Math.max(map.getZoom(), 14), { animate: false });
    if (markers.has(id)) markerLayer.zoomToShowLayer(markers.get(id), () => {
      if (selectedId === id && window.innerWidth > 780 && $('map').clientWidth > 650) {
        map.panBy([$('detail').offsetWidth / 2, 0], { animate: false });
      }
    });
  }
}

function closeDetail() {
  const station = stations.find((entry) => entry.id === selectedId);
  if (station && markers.has(station.id)) markers.get(station.id).setIcon(pinIcon(station.status, false, station.connector));
  selectedId = null;
  $('detail').hidden = true;
  document.querySelectorAll('.station-card.selected').forEach((card) => card.classList.remove('selected'));
}

function safeLink(url) {
  try {
    const result = new URL(url);
    return result.protocol === 'https:' ? escapeHtml(result.href) : '';
  } catch { return ''; }
}

function lastCharge(comments) {
  const dates = comments.filter(c => c.status === 'compatible')
    .map(c => Date.parse(c.date.length === 10 ? c.date + 'T12:00:00-05:00' : c.date))
    .filter(Number.isFinite);
  return dates.length ? new Date(Math.max(...dates)).toLocaleDateString('es-CO', {
    timeZone: 'America/Bogota', dateStyle: 'medium'
  }) : 'Sin confirmaciones';
}

let publishingCharge = false;
async function reportCharge(station, success) {
  if (publishingCharge) return;
  if (success && chargingMode(station) === 'ac' && station.phase === 'split') {
    toast('Revisa primero la alimentación bifásica del punto.');
    return;
  }
  publishingCharge = true;
  const controls = document.querySelectorAll('.charge-actions button');
  controls.forEach(button => button.disabled = true);
  const saved = await writeEvent('comment', station.id, {
    author: 'Comunidad ZOE', text: success ? 'Pude cargar mi ZOE' : 'No pude cargar mi ZOE',
    status: success ? 'compatible' : '', date: new Date().toISOString()
  });
  publishingCharge = false;
  controls.forEach(button => button.disabled = false);
  if (saved) toast('Gracias por compartir tu experiencia.');
}

function renderDetail(station) {
  const location = hasLocation(station);
  const precision = station.precision;
  const locationNote = !location ? 'Este reporte todavía no tiene coordenadas. Puedes ubicar el punto en el mapa.' : precision === 'approximate' ? 'Ubicación aproximada del establecimiento. Falta confirmar el cargador exacto.' : precision === 'source' ? 'Coordenadas publicadas por el proveedor de datos.' : 'Ubicación reportada.';
  const directions = location ? `https://www.google.com/maps/dir/?api=1&destination=${station.lat},${station.lng}` : '';
  const comments = Array.isArray(station.comments) ? station.comments : [];
  const sourceLink = safeLink(station.sourceUrl);
  const locationLink = safeLink(station.locationSource);
  const technicalLink = safeLink(station.technicalSourceUrl);
  const detail = $('detail');
  detail.innerHTML = `
    <div class="detail-header"><div>${badge(station.status)}<h2>${escapeHtml(station.name)}</h2><p>${escapeHtml([station.city, station.operator].filter(Boolean).join(' · '))}</p></div><button type="button" class="icon-button" id="close-detail" aria-label="Cerrar detalle">×</button></div>
    <div class="detail-body">
      <div class="charge-summary">
        <strong>Última carga exitosa reportada con un ZOE</strong>
        <p>${lastCharge(comments)} · ${escapeHtml(connectorLabels[station.connector])}</p>
        <div class="charge-actions">
          <button type="button" class="button primary" id="charged">Pude cargar mi ZOE</button>
          <button type="button" class="button secondary" id="failed-charge">No pude cargar mi ZOE</button>
        </div>
      </div>
      <div class="detail-grid">
        <div class="detail-fact"><small>Conector</small><strong class="connector-fact">${connectorIcon(station.connector)}${escapeHtml(connectorLabels[station.connector])}</strong></div>
        <div class="detail-fact"><small>Potencia reportada</small><strong>${station.power ? escapeHtml(station.power) + ' kW' : 'Por confirmar'}</strong></div>
        <div class="detail-fact"><small>Alimentación</small><strong>${chargingMode(station) === 'dc' ? 'Corriente continua (DC)' : escapeHtml(phaseLabels[station.phase])}</strong></div>
        <div class="detail-fact"><small>Último reporte</small><strong>${escapeHtml(formatDate(station.reportDate))}</strong></div>
      </div>
      <div class="detail-section"><h3>Información del punto</h3><p>${escapeHtml(station.notes || 'Sin observaciones todavía.')}</p>${station.connectorDetail && station.connectorDetail !== connectorLabels[station.connector] ? `<p><strong>Conectores reportados:</strong> ${escapeHtml(station.connectorDetail)}</p>` : ''}${station.address ? `<p>${escapeHtml(station.address)}</p>` : ''}<p class="location-note">${locationNote}${locationLink ? ` <a href="${locationLink}" target="_blank" rel="noopener">Origen</a>` : ''}</p></div>
      <div class="detail-section"><h3>Fuente</h3><p>${sourceLink ? `<a href="${sourceLink}" target="_blank" rel="noopener">${escapeHtml(station.source)}</a>` : escapeHtml(station.source)}${station.reportLabel ? ` · ${escapeHtml(station.reportLabel)}` : ''}${station.sourceLicense ? `<br>${escapeHtml(station.sourceLicense)}` : ''}</p>${technicalLink ? `<p>Información adicional: <a href="${technicalLink}" target="_blank" rel="noopener">${escapeHtml(station.technicalSource || 'Ficha técnica')}</a></p>` : ''}</div>
      <div class="detail-actions">${directions ? `<a class="button primary" href="${directions}" target="_blank" rel="noopener">↗ Cómo llegar</a>` : ''}${location ? '<button type="button" id="estimate-trip" class="button secondary">Estimar batería</button>' : ''}<button type="button" id="edit-station" class="button secondary">${location ? 'Editar punto' : 'Ubicar punto'}</button></div>
      <div class="comments"><h3>Comentarios y verificaciones (${comments.length})</h3><div class="comment-list">${comments.length ? comments.slice().reverse().map((comment) => `<article class="comment"><div class="comment-top"><strong>${escapeHtml(comment.author)}</strong><span>${escapeHtml(formatDate(comment.date))}</span></div>${comment.status ? badge(comment.status) : ''}<p>${escapeHtml(comment.text)}</p></article>`).join('') : '<p class="hint">Comparte tu experiencia de carga con la comunidad.</p>'}</div>
        <p class="hint">¿Conduces otro vehículo? Elige «Solo comentar» e indica el modelo y el conector que usaste.</p>
        <form id="comment-form" class="comment-form"><input name="author" aria-label="Tu nombre o alias" placeholder="Tu nombre o alias" required maxlength="60" value="${escapeHtml(readAuthor())}"><select name="status" aria-label="Resultado de la prueba"><option value="">Solo comentar</option><option value="compatible">Pude cargar mi ZOE</option><option value="issue">Reporto un inconveniente</option><option value="incompatible">Incompatible con el ZOE</option><option value="pending">Requiere nueva verificación</option></select><textarea name="text" aria-label="Comentario" placeholder="¿Cómo te fue?" rows="2" required maxlength="1000"></textarea><button type="submit" class="button primary">Publicar reporte</button></form>
      </div>
    </div>`;
  if (location) $('estimate-trip').onclick = () => openTrip(station);
  $('charged').onclick = () => reportCharge(station, true);
  $('failed-charge').onclick = () => reportCharge(station, false);
  detail.hidden = false;
  detail.scrollTop = 0;
  $('close-detail').addEventListener('click', closeDetail);
  $('edit-station').addEventListener('click', () => openForm(station));
  $('comment-form').addEventListener('submit', (event) => addComment(event, station.id));
}

function readAuthor() {
  try { return localStorage.getItem('mapa-zoe-alias') || ''; } catch { return ''; }
}

async function addComment(event, id) {
  event.preventDefault();
  const data = new FormData(event.currentTarget);
  const author = String(data.get('author')).trim();
  const message = String(data.get('text')).trim();
  const status = String(data.get('status'));
  const station = stations.find((entry) => entry.id === id);
  if (!author || !message || !station) { toast('Escribe un alias y un comentario.'); return; }
  if (status === 'compatible' && chargingMode(station) === 'ac' && station.phase === 'split') {
    toast('Revisa primero la alimentación del punto. Está marcado como split-phase.');
    return;
  }
  const report = { id: newId(), author, text: message, date: new Date().toISOString(), status: statusLabels[status] ? status : '' };
  const submit = event.currentTarget.querySelector('button[type=submit]');
  submit.disabled = true;
  const { id: reportId, ...dataToSave } = report;
  const saved = await writeEvent('comment', id, dataToSave);
  submit.disabled = false;
  if (!saved) return;
  try { localStorage.setItem('mapa-zoe-alias', author); } catch { /* Alias is optional. */ }
  if (statusFilter !== 'all' && status && statusFilter !== status) setStatusFilter('all');
  render();
  selectStation(id, false);
  $('detail').scrollTop = $('detail').scrollHeight;
  toast('Reporte publicado para toda la comunidad.');
}

function setStatusFilter(status) {
  statusFilter = status;
  document.querySelectorAll('#filters .filter').forEach((button) => {
    const selected = button.dataset.status === status;
    button.classList.toggle('active', selected);
    button.setAttribute('aria-pressed', String(selected));
  });
}

function clearFilters() {
  $('search').value = '';
  $('phase-filter').value = 'all';
  setStatusFilter('all');
  render();
}

function setMapMode(mode) {
  mapMode = mode === 'dc' ? 'dc' : 'ac';
  const url = new URL(window.location.href);
  if (mapMode === 'dc') url.searchParams.set('mapa', 'ccs2');
  else url.searchParams.delete('mapa');
  if (url.href !== window.location.href) window.history.replaceState(null, '', url);
  closeDetail();
  document.querySelectorAll('#map-mode [data-mode]').forEach((button) => {
    const selected = button.dataset.mode === mapMode;
    button.classList.toggle('active', selected);
    button.setAttribute('aria-pressed', String(selected));
  });
  $('phase-filters').hidden = mapMode === 'dc';
  $('mode-description').textContent = mapMode === 'dc'
    ? 'Carga rápida para el ZOE 50 equipado con CCS2'
    : 'Conectores Tipo 2 AC para tu ZOE 40 o 50';
  $('mode-hint').textContent = mapMode === 'dc'
    ? 'CCS2 · Dos contactos grandes adicionales en la parte inferior'
    : 'Tipo 2 · Siete contactos, carga monofásica o trifásica';
  clearFilters();
  fitMappedStations();
}

function locateUser(onSuccess, onFailure) {
  if (!navigator.geolocation) { onFailure('Tu navegador no permite obtener la ubicación.'); return; }
  navigator.geolocation.getCurrentPosition((position) => onSuccess(position.coords.latitude, position.coords.longitude), (error) => {
    const message = error.code === 1 ? 'Permite el acceso a la ubicación en tu navegador.' : 'No se pudo obtener tu ubicación. Puedes seleccionar un punto en el mapa.';
    onFailure(message);
  }, { enableHighAccuracy: true, timeout: 12000, maximumAge: 60000 });
}

function showUserLocation() {
  $('locate').disabled = true;
  locateUser((lat, lng) => {
    $('locate').disabled = false;
    if (locationMarker) locationMarker.remove();
    locationMarker = L.circleMarker([lat, lng], { radius: 9, color: '#fff', weight: 3, fillColor: '#1478d1', fillOpacity: 1 }).addTo(map);
    locationMarker.bindTooltip('Tu ubicación');
    closeDetail();
    map.setView([lat, lng], 15);
  }, (message) => { $('locate').disabled = false; toast(message); });
}

function updatePicker(lat, lng, center = false, writeInputs = true) {
  if (!Number.isFinite(lat) || !Number.isFinite(lng) || Math.abs(lat) > 90 || Math.abs(lng) > 180) return;
  const form = $('station-form');
  if (writeInputs) { form.elements.lat.value = lat.toFixed(7); form.elements.lng.value = lng.toFixed(7); }
  if (pickerMarker) pickerMarker.setLatLng([lat, lng]);
  else pickerMarker = L.marker([lat, lng], { icon: pinIcon('compatible'), draggable: true }).addTo(pickerMap).on('dragend', (event) => { const point = event.target.getLatLng(); updatePicker(point.lat, point.lng); });
  if (center) pickerMap.setView([lat, lng], 15);
}

function openForm(station = null) {
  editingId = station?.id || null;
  const form = $('station-form');
  form.reset();
  form.dataset.mode = station ? chargingMode(station) : mapMode;
  $('form-error').hidden = true;
  $('form-title').textContent = station ? 'Editar un punto' : 'Agregar un punto';
  if (station) {
    for (const key of ['name', 'city', 'operator', 'address', 'connector', 'phase', 'power', 'status', 'notes', 'lat', 'lng']) form.elements[key].value = station[key] ?? '';
  } else if (mapMode === 'dc') form.elements.connector.value = 'ccs2';
  updateFormConnector();
  $('station-dialog').showModal();
  if (!pickerMap) {
    pickerMap = L.map('picker-map', { zoomControl: true, minZoom: 3, maxZoom: 19, scrollWheelZoom: false });
    addTiles(pickerMap);
    pickerMap.on('click', (event) => updatePicker(event.latlng.lat, event.latlng.lng));
  }
  if (pickerMarker) { pickerMarker.remove(); pickerMarker = null; }
  requestAnimationFrame(() => {
    pickerMap.invalidateSize();
    if (station && hasLocation(station)) updatePicker(station.lat, station.lng, true, false);
    else pickerMap.setView(map.getCenter(), Math.max(map.getZoom(), 6), { animate: false });
  });
}

function updateFormConnector() {
  const form = $('station-form');
  const connector = form.elements.connector.value;
  const icon = $('form-connector-icon');
  icon.hidden = connector !== 'type2' && connector !== 'ccs2';
  icon.className = `connector-icon connector-${connector}`;
  const mode = chargingMode({ connector: form.elements.connector.value, chargingMode: mapMode });
  if (form.dataset.mode && form.dataset.mode !== mode) form.elements.status.value = 'pending';
  form.dataset.mode = mode;
  $('phase-field').hidden = mode === 'dc';
  if (mode === 'dc') form.elements.phase.value = 'unknown';
}

async function saveStation(event) {
  event.preventDefault();
  const data = new FormData(event.currentTarget);
  const existing = stations.find((station) => station.id === editingId);
  const text = (key) => String(data.get(key) || '').trim();
  const latText = text('lat');
  const lngText = text('lng');
  const lat = latText ? Number(latText) : null;
  const lng = lngText ? Number(lngText) : null;
  const location = hasLocation({ lat, lng });
  const showError = (message) => { $('form-error').textContent = message; $('form-error').hidden = false; $('form-error').scrollIntoView({ block: 'nearest' }); };
  if (!text('name') || !text('city')) { showError('Escribe el nombre y municipio del punto.'); return; }
  if ((!existing || latText || lngText) && !location) { showError('Selecciona una ubicación válida en el mapa o escribe las dos coordenadas.'); return; }
  const mode = chargingMode({ connector: text('connector'), chargingMode: mapMode });
  if (mode === 'ac' && text('phase') === 'split' && text('status') === 'compatible') { showError('Un conector split-phase se debe marcar como incompatible o pendiente de revisión.'); return; }
  const coordinateChanged = !existing || existing.lat !== lat || existing.lng !== lng;
  const compatibilityChanged = !existing || existing.status !== text('status');
  const station = {
    ...(existing || { id: newId(), source: 'Aporte de la comunidad', sourceUrl: '', sourceLicense: '', comments: [] }),
    name: text('name'), city: text('city'), operator: text('operator'), address: text('address'), lat, lng,
    precision: coordinateChanged ? (location ? 'reported' : 'missing') : existing.precision,
    locationSource: coordinateChanged ? '' : existing.locationSource,
    connector: text('connector'), connectorDetail: existing && existing.connector === text('connector') ? existing.connectorDetail : connectorLabels[text('connector')],
    chargingMode: mode, phase: mode === 'dc' ? 'unknown' : text('phase'), power: text('power') ? Number(text('power')) : null, status: text('status'), notes: text('notes'),
    reportDate: compatibilityChanged ? today() : existing.reportDate,
    reportLabel: compatibilityChanged ? 'Actualizado en la comunidad' : existing.reportLabel,
    updatedAt: new Date().toISOString()
  };
  const fields = ['name', 'city', 'operator', 'address', 'lat', 'lng', 'precision', 'locationSource', 'connector', 'connectorDetail', 'chargingMode', 'phase', 'power', 'status', 'notes', 'reportDate', 'reportLabel', 'updatedAt'];
  const dataToSave = Object.fromEntries(fields.map((key) => [key, station[key] ?? (key === 'lat' || key === 'lng' || key === 'power' ? null : '')]));
  const submit = event.currentTarget.querySelector('button[type=submit]');
  submit.disabled = true;
  const saved = await writeEvent('station', station.id, dataToSave);
  submit.disabled = false;
  if (!saved) return;
  $('station-dialog').close();
  if (mapMode === mode) clearFilters();
  else setMapMode(mode);
  selectStation(station.id, true);
  toast(existing ? 'Punto actualizado para la comunidad.' : '¡Punto publicado para la comunidad!');
}

function downloadData(dataStations = stations, filename = `mapa-zoe-colombia-${today()}.geojson`) {
  const features = dataStations.map((station) => {
    const { lat, lng, ...properties } = station;
    return { type: 'Feature', geometry: hasLocation(station) ? { type: 'Point', coordinates: [lng, lat] } : null, properties };
  });
  const data = { type: 'FeatureCollection', features };
  const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/geo+json' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
  toast('Copia de los puntos y comentarios exportada.');
}

function connectUI() {
  $('search').addEventListener('input', render);
  $('phase-filter').addEventListener('change', render);
  $('filters').addEventListener('click', (event) => {
    const filter = event.target.closest('button[data-status]');
    if (filter) { setStatusFilter(filter.dataset.status); render(); }
  });
  $('map-mode').addEventListener('click', (event) => {
    const option = event.target.closest('button[data-mode]');
    if (option && option.dataset.mode !== mapMode) setMapMode(option.dataset.mode);
  });
  $('reset-filters').addEventListener('click', clearFilters);
  $('fit-map').addEventListener('click', () => { closeDetail(); fitColombia(); });
  $('locate').addEventListener('click', showUserLocation);
  $('add').addEventListener('click', () => openForm());
  $('export').addEventListener('click', () => downloadData());
  $('export-local').addEventListener('click', () => downloadData(legacyStations, `mapa-zoe-copia-local-${today()}.geojson`));
  $('sources').addEventListener('click', () => $('source-dialog').showModal());
  $('close-sources').addEventListener('click', () => $('source-dialog').close());
  $('close-form').addEventListener('click', () => $('station-dialog').close());
  $('cancel-form').addEventListener('click', () => $('station-dialog').close());
  $('station-form').addEventListener('submit', saveStation);
  for (const key of ['lat', 'lng']) $('station-form').elements[key].addEventListener('change', () => {
    const lat = $('station-form').elements.lat.value;
    const lng = $('station-form').elements.lng.value;
    if (lat && lng) updatePicker(Number(lat), Number(lng), true, false);
  });
  $('station-form').elements.phase.addEventListener('change', (event) => {
    if (event.target.value === 'split') $('form-status').value = 'incompatible';
  });
  $('station-form').elements.connector.addEventListener('change', updateFormConnector);
  $('picker-gps').addEventListener('click', () => {
    $('picker-gps').disabled = true;
    locateUser((lat, lng) => { $('picker-gps').disabled = false; if ($('station-dialog').open) updatePicker(lat, lng, true); }, (message) => { $('picker-gps').disabled = false; toast(message); });
  });
}

(async function start() {
  try {
    initMap();
    stations = (await loadStations()).map(normalizeStation);
    connectUI();
    setMapMode(new URLSearchParams(window.location.search).get('mapa') === 'ccs2' ? 'dc' : 'ac');
    connectSharedData();
    if (legacyStations) toast('Encontramos aportes locales anteriores. Descarga una copia en Fuentes y uso.');
  } catch (error) {
    console.error('Error al iniciar Mapa ZOE', error);
    $('result-count').textContent = 'No se pudo cargar el mapa';
    $('station-list').textContent = 'Comprueba la conexión y recarga la página.';
  }
})();

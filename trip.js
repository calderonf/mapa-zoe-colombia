'use strict';

function simulateTrip(profile, capacity, initial) {

  let energy = capacity * initial / 100;
  const battery = [initial];
  for (let i = 1; i < profile.length; i++) {
    const [distance, height] = profile[i];
    const [previous, elevation] = profile[i - 1];
    const meters = distance - previous;
    const speed = profile[i][2];
    const drag = 0.5 * 1.05 * 0.75 * (speed / 3.6) ** 2;
    const work = (1700 * 9.81 * (0.01 * meters + height - elevation) + drag * meters) / 3600000;
    const auxiliary = 0.6 * meters / (1000 * speed);
    energy = Math.min(capacity, energy - (work > 0 ? work / 0.9 : work * 0.65) - auxiliary);
    battery.push(Math.max(0, energy * 100 / capacity));
    if (energy <= 0) break;
  }
  return battery;
}

(() => {
  const field = id => document.getElementById(id);
  let profile;
  function draw() {
    const output = field('estimate');
    if (!profile) return;
    if (!field('soc').checkValidity()) {
      output.textContent = 'Ingresa un porcentaje entre 0 y 100.';
      return;
    }
    const distance = profile.at(-1)[0];
    const battery = simulateTrip(profile, Number(field('car').value), field('soc').valueAsNumber);
    const heights = profile.map(point => point[1]);
    const peak = Math.max(...heights);
    let climb = 0;
    for (let i = 1; i < heights.length; i++) {
      climb += Math.max(0, heights[i] - heights[i - 1]);
    }
    const line = (values, max, color) => {
      const points = values.map((value, i) => [400 * profile[i][0] / distance, 105 - 100 * value / max].join(',')).join(' ');
      return '<polyline fill="none" stroke="'+color+'" stroke-width="2" points="'+points+'"/>';
    };
    const low = Math.min(...battery);
    const result = low === 0 ? 'Carga insuficiente · recarga en ruta' : 'Llegada ≈ '+Math.round(battery.at(-1))+' %';
    output.innerHTML = `<strong>${result}</strong><br>${Math.round(distance/1000)} km · Ascenso acumulado ${climb} m
      <svg viewBox="0 0 400 110" aria-label="Altitud en verde y batería en azul por distancia">${line(heights,peak,'#158054')}${line(battery,100,'#215ac2')}</svg>
      <span style="color:#158054">Altura máxima ${peak} m</span> · <span style="color:#215ac2">Batería mínima ${Math.floor(low)} % en el km ${Math.round(profile[battery.indexOf(low)][0]/1000)}</span>`;
  }
  function validateTrip() {
    button.disabled = !field('car').checkValidity() || !field('soc').checkValidity();
  }
  field('planner').addEventListener('input', () => {
    controller?.abort();
    profile = null;
    output.textContent = '';
    field('roadmap').hidden = true;
    validateTrip();
  });
  const dialog = field('planner');
  const button = field('calculate');
  const output = field('estimate');
  let preview, line, controller;
  dialog.onclose = () => controller?.abort();
  window.openTrip = station => {
    profile = null;
    output.textContent = '';
    field('roadmap').hidden = true;
    field('destination').textContent = 'Mi ubicación → ' + station.name + ' · ' + station.city +
      (station.precision === 'reported' ? '' : ' · Ubicación aproximada');
    dialog.showModal();
    field('car').value = '';
    field('soc').value = '';
    validateTrip();
    button.onclick = () => {
      controller?.abort();
      controller = new AbortController();
      const signal = controller.signal;
      profile = null;
      button.disabled = true;
      field('roadmap').hidden = true;
      output.textContent = 'Buscando tu ubicación…';
      locateUser(async (lat, lng) => {
        if (signal.aborted) return;
        try {
          output.textContent = 'Calculando carretera y alturas…';
          const endpoints = [lng.toFixed(5),lat.toFixed(5)].join(',') + ';' + station.lng + ',' + station.lat;
          const response = await fetch('https://router.project-osrm.org/route/v1/driving/'+endpoints+'?overview=full&geometries=geojson&steps=true',{signal});
          const route = (await response.json()).routes?.[0];
          if (!route || route.distance < 50) throw Error('Ruta demasiado corta o sin acceso vial.');
          field('roadmap').hidden = false;
          if (!preview) {
            preview = L.map('roadmap',{scrollWheelZoom:false});
            addTiles(preview);
          }
          preview.invalidateSize();
          if (line) line.remove();
          line = L.geoJSON(route.geometry).addTo(preview);
          preview.fitBounds(line.getBounds(),{padding:[10,10],animate:false});
          profile = await roadProfile(route, signal);
          draw();
        } catch (error) {
          if (!signal.aborted) output.textContent = 'No se pudo calcular el recorrido. '+error.message;
        } finally {
          if (!signal.aborted) validateTrip();
        }
      }, message => {
        if (!signal.aborted) { output.textContent = message; button.disabled = false; }
      });
    };
  };
})();

async function roadProfile(route, signal) {
  const points = route.geometry.coordinates;
  const distances = [0];
  for (let i=1;i<points.length;i++) {
    distances.push(distances[i-1]+L.latLng(...points[i].slice().reverse()).distanceTo(points[i-1].slice().reverse()));
  }
  const steps = route.legs[0].steps;
  let step = 0, end = steps[0].distance, index = 1;
  const tiles = new Map();
  const samples = [];
  const count = Math.ceil(route.distance / 500);
  for (let i=0;i<=count;i++) {
    const meters = i * route.distance / count;
    const target = meters * distances.at(-1) / route.distance;
    while (index < points.length-1 && distances[index] < target) index++;
    while (step < steps.length-1 && end < meters-route.distance/count/2) end += steps[++step].distance;
    const speed = Math.max(10,Math.min(110,steps[step].distance/(steps[step].duration || 1)*3.6));
    const fraction = (target-distances[index-1])/(distances[index]-distances[index-1] || 1);
    const [lng,lat] = points[index].map((n,k)=>points[index-1][k]+fraction*(n-points[index-1][k]));
    const pixel = L.CRS.EPSG3857.latLngToPoint(L.latLng(lat,lng),11).floor();
    const key = Math.floor(pixel.x/256)+'/'+Math.floor(pixel.y/256);
    tiles.set(key,null);
    samples.push({meters,speed,key,offset:4*((pixel.y%256)*256+pixel.x%256)});
  }
  const queue = [...tiles.keys()];
  async function load() {
    while (queue.length) {
      const key = queue.pop();
      const response = await fetch('https://s3.amazonaws.com/elevation-tiles-prod/terrarium/11/'+key+'.png',{signal});
      if (!response.ok) throw Error('Altitud no disponible.');
      const image = await createImageBitmap(await response.blob());
      const canvas = document.createElement('canvas');
      canvas.width = canvas.height = 256;
      const ctx = canvas.getContext('2d');
      ctx.drawImage(image,0,0);
      image.close();
      tiles.set(key,ctx.getImageData(0,0,256,256).data);
    }
  }
  await Promise.all(Array.from({length:4},load));
  return samples.map(({meters,speed,key,offset})=>{
    const pixels = tiles.get(key);
    const height = pixels[offset]*256+pixels[offset+1]+pixels[offset+2]/256-32768;
    if (!pixels[offset+3] || height < -500) throw Error('Perfil incompleto.');
    return [meters,Math.round(height),speed];
  });
}

'use strict';

function simulateTrip(profile, capacity, initial, returning) {
  const length = profile.at(-1)[0];
  let energy = capacity * initial / 100;
  const battery = [initial];
  for (let i = 1; i < profile.length; i++) {
    const [distance, height] = profile[i];
    const [previous, elevation] = profile[i - 1];
    const meters = distance - previous;
    const speed = (returning ? length - distance : previous) < 25000 ? 35 : 70;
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
  let routes;
  function draw() {
    const output = field('estimate');
    if (!routes) return;
    if (!field('soc').checkValidity()) {
      output.textContent = 'Ingresa un porcentaje entre 0 y 100.';
      return;
    }
    const direction = field('way').selectedIndex;
    const profile = routes[field('road').selectedIndex * 2 + direction];
    const distance = profile.at(-1)[0];
    const battery = simulateTrip(profile, field('car').selectedIndex ? 41 : 52, field('soc').valueAsNumber, direction);
    const heights = profile.map(point => point[1]);
    const peak = Math.max(...heights);
    const climb = heights.reduce((sum, h, i) => sum + Math.max(0, h - heights[i - 1]), 0);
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
  field('planner').addEventListener('input', draw);
  field('trip').onclick = async () => {
    field('planner').showModal();
    if (!routes) {
      field('estimate').textContent = 'Cargando perfil…';
      try {
        const response = await fetch('data/profiles.json');
        if (!response.ok) throw Error();
        routes = await response.json();
      } catch {
        field('estimate').textContent = 'No se pudo cargar el perfil. Cierra y vuelve a abrir Ruta.';
        return;
      }
    }
    draw();
  };
})();

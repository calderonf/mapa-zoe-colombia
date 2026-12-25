# Mapa ZOE Colombia

[**Abrir Mapa ZOE Colombia**](https://calderonf.github.io/mapa-zoe-colombia/)

Mapa colaborativo de cargadores para Renault ZOE en Colombia, con Leaflet, OpenStreetMap y Firestore.

## Uso y publicación

La página se publica desde la raíz de la rama `main` mediante GitHub Pages. Los puntos iniciales están en `data/stations.json`; los aportes nuevos, ediciones y comentarios se almacenan en la colección `contributions` de Firestore. La aplicación requiere conexión a Internet y confirma cada publicación con el servidor. Las versiones locales anteriores pueden exportarse desde «Fuentes y uso» en el navegador original; no se suben automáticamente.

Para probar localmente, ejecuta `python3 -m http.server 8765 --bind 127.0.0.1` y abre <http://127.0.0.1:8765/>. Esta configuración utiliza el mismo proyecto de Firebase que la web pública: cualquier aporte publicado también aparecerá para los demás.

Las reglas propuestas están en `firestore.rules`: permiten la lectura pública y la creación pública de aportes con campos validados; no permiten modificar ni borrar documentos existentes desde el cliente. Las correcciones crean un nuevo aporte. Al ser una wiki abierta, cualquier persona que conozca el proyecto puede enviar datos o contenido abusivo; las reglas no sustituyen la moderación, limitación de tráfico ni protección contra abuso. Los administradores pueden moderar desde Firebase. El catálogo y los comentarios publicados son públicos.

Los mapas distinguen Tipo 2 AC y CCS2. La compatibilidad es un reporte de la comunidad, no una garantía de disponibilidad. No se deduce la alimentación solo por la potencia.

## Datos y atribución

- `data/stations.json` contiene los datos seleccionados y resumidos. Los estados reflejan reportes históricos y no implican disponibilidad en tiempo real. Las coordenadas aproximadas deben verificarse antes de publicarlas como ubicaciones exactas.
- Extracto del [listado abierto de EPM](https://www.datos.gov.co/Minas-y-Energ-a/Estaciones-de-Gas-Natural-Vehicular-y-Carga-El-ctr/qqm3-dw2u/data), E.S.P. Empresas Públicas de Medellín – EPM, Antioquia, CC BY-SA 4.0, consultado el 23/12/2026.
- Cartografía y coordenadas de establecimientos consultadas en [OpenStreetMap](https://www.openstreetmap.org/copyright), ODbL. Consulta puntual de ubicaciones; la página no hace geocodificación automática. Se incluye la atribución y el mapa respeta las condiciones de uso del [servicio de teselas](https://operations.osmfoundation.org/policies/tiles/).
- El mapa CCS2 incluye 25 candidatos de [Open Charge Map Contributors](https://github.com/openchargemap/ocm-export) (CC BY 4.0, instantánea de abril de 2026). Solo se importaron registros de proveedores con licencia identificada y con conector CCS2 sin una clasificación explícita de corriente AC. Se incluye además Q-Volt Barranquilla del registro abierto de OpenStreetMap (ODbL). Los candidatos conservan sus fuentes y deben verificarse con un ZOE equipado con CCS2.
- Leaflet 1.9.4 y Leaflet.markercluster 1.5.3 se distribuyen con sus licencias en `vendor/`.
- Los iconos de las caras de los conectores Tipo 2 y CCS2 provienen de [EVicons](https://evicons.dev/) 0.12.0 (Landolsi Digital, licencia MIT, incluida en `vendor/evicons/`).

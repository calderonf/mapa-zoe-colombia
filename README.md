# Mapa ZOE Colombia

Prototipo local del mapa colaborativo de cargadores para Renault ZOE. La interfaz se sirve desde `web/` y utiliza Leaflet, OpenStreetMap y almacenamiento local en el navegador.

## Probar localmente

Desde la carpeta del proyecto, ejecutar:

```sh
python3 -m http.server 8765 --bind 127.0.0.1 --directory web
```

Abrir <http://127.0.0.1:8765/>. No requiere instalar paquetes ni crear una cuenta. El mapa base necesita conexión a Internet.

- Consultar los puntos por ciudad, estado, operador o alimentación.
- Agregar o editar una ubicación seleccionando un punto del mapa, arrastrando el marcador o usando el GPS del dispositivo.
- Comentar y registrar una carga exitosa, un inconveniente o una incompatibilidad.
- Exportar los datos locales, incluidos los comentarios, a GeoJSON. Las referencias sin coordenadas se exportan con geometría nula.

Los puntos agregados durante la prueba quedan guardados en el navegador y se pueden eliminar desde su ficha. Se conservan las ediciones y comentarios locales cuando se actualiza el catálogo. La vista principal Tipo 2 AC contiene 56 registros, 47 con coordenadas. La vista de carga rápida CCS2 contiene 33 puntos georreferenciados para el ZOE 50 equipado con ese puerto. Las estaciones mixtas pueden tener una ficha en cada vista con su propia compatibilidad. Los datos de los dos mapas se incluyen en la exportación. Nunca se deduce el tipo de alimentación únicamente de la potencia indicada.

## Publicación posterior

La carpeta `web/` contiene exclusivamente los recursos necesarios para publicar la página. El archivo original del chat se mantiene fuera de ella; debe permanecer local.

Para habilitar la colaboración compartida, crear un proyecto gratuito Spark en la [consola de Firebase](https://console.firebase.google.com/), activar Firestore y registrar una aplicación web. Antes de publicar hay que integrar la persistencia compartida, configurar las reglas de seguridad y el mecanismo de acceso al grupo, y cargar los registros iniciales. La versión local actual usa `localStorage`.

GitHub Pages puede servir el contenido de `web/` con un flujo de publicación propio o copiándolo a la raíz del repositorio que se vaya a publicar.

## Datos y atribución

- `web/data/stations.json` contiene los datos seleccionados y resumidos. Los estados reflejan reportes históricos y no implican disponibilidad en tiempo real. Las coordenadas aproximadas deben verificarse antes de publicarlas como ubicaciones exactas.
- Extracto del [listado abierto de EPM](https://www.datos.gov.co/Minas-y-Energ-a/Estaciones-de-Gas-Natural-Vehicular-y-Carga-El-ctr/qqm3-dw2u/data), E.S.P. Empresas Públicas de Medellín – EPM, Antioquia, CC BY-SA 4.0, consultado el 23/12/2026.
- Cartografía y coordenadas de establecimientos consultadas en [OpenStreetMap](https://www.openstreetmap.org/copyright), ODbL. Consulta puntual de ubicaciones; la página no hace geocodificación automática. Se incluye la atribución y el mapa respeta las condiciones de uso del [servicio de teselas](https://operations.osmfoundation.org/policies/tiles/).
- El mapa CCS2 incluye 25 candidatos de [Open Charge Map Contributors](https://github.com/openchargemap/ocm-export) (CC BY 4.0, instantánea de abril de 2026). Solo se importaron registros de proveedores con licencia identificada y con conector CCS2 sin una clasificación explícita de corriente AC. Se incluye además Q-Volt Barranquilla del registro abierto de OpenStreetMap (ODbL). Los candidatos conservan sus fuentes y deben verificarse con un ZOE equipado con CCS2.
- Leaflet 1.9.4 y Leaflet.markercluster 1.5.3 se distribuyen con sus licencias en `web/vendor/`.
- Los iconos de las caras de los conectores Tipo 2 y CCS2 provienen de [EVicons](https://evicons.dev/) 0.12.0 (Landolsi Digital, licencia MIT, incluida en `web/vendor/evicons/`).

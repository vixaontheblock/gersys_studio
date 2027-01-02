# Gersys Hair Studio

Web estática en Astro para el salón de Brisas del Golf. Dominio de producción confirmado: https://gersys-studio.vercel.app/.

## Trabajar en el proyecto

Se requiere Node.js 22.12 o posterior, compatible con Astro 6.

```sh
npm ci
npm run dev
npm run build
```

El resultado de producción se genera en `.vercel/output/`. Las páginas son estáticas; solo `/api/` usa funciones de Vercel. No colocar reglas que envíen todas las rutas a index.html: las páginas de servicios tienen su propio HTML y existe una página 404.

## Publicar en el proyecto existente de Vercel

Reemplazar los archivos del repositorio conectado con esta versión y publicar en el mismo proyecto de Vercel. Preset: Astro. Comando de compilación: `npm run build`. La carpeta de salida la define el adaptador.

No es necesario comprar un dominio ni recuperar el .com para utilizar esta versión. Si existe una variable `SITE_URL` en Vercel, eliminar su antiguo valor o cambiarla a `https://gersys-studio.vercel.app`. El valor predeterminado del código ya es ese dominio. La variable solo se necesita para una futura migración intencional.

Esta entrega no cambia el despliegue público por sí sola.

## Reservas

La sección `#reservar` tiene dos modos:

1. **WhatsApp** (por defecto): arma un mensaje con servicio, día, hora y nombre. No guarda nada.
2. **Agenda en línea**: muestra servicios con precio y duración, profesionales y horas libres, y aparta la cita. Se activa desde `/panel/`. Si la base de datos no responde o la agenda está apagada, la web vuelve sola al modo WhatsApp.

El salón administra todo en `/panel/`: citas, bloqueos, servicios, equipo y horarios propios.

### Puesta en marcha en Vercel

1. Conectar una base Neon Postgres al proyecto. Vercel agrega `DATABASE_URL`. Las tablas y el catálogo inicial se crean solos en la primera visita a `/panel/`.
2. Crear la variable `ADMIN_PASSWORD`, de 12 caracteres o más, y volver a desplegar.
3. Entrar a `/panel/`, pasar las citas que ya existan en la agenda anterior y tocar **Activar**.

### Código

- `src/scripts/booking.ts`: horario del salón, fechas y textos. Si cambia el horario, actualizarlo aquí, en `Location.astro`, `FAQ.astro` y `BaseLayout.astro`.
- `src/scripts/agenda.ts` y `src/components/Booking.astro`: reserva de la clienta. `src/scripts/panel.ts`: panel.
- `src/server/`: base de datos, catálogo inicial y cálculo de horas. `src/pages/api/`: rutas del servidor.

La base de datos impide dos citas a la vez con la misma persona, aunque dos clientas confirmen en el mismo instante. Para probar en local: `DATABASE_URL=… ADMIN_PASSWORD=… npm run dev`.

## Contenido

- `src/data/site.ts`: contacto, reservas, catálogo y textos de las páginas de servicios.
- `src/components/`: portada, servicios, fotografías, salón, preguntas, ubicación y pie.
- `src/styles/global.css`: diseño y adaptaciones móviles.
- `src/layouts/BaseLayout.astro`: títulos, descripciones, canonical, datos estructurados y Analytics.
- `src/pages/servicios/[slug].astro`: genera las tres páginas específicas.
- `src/pages/sitemap.xml.ts` y `robots.txt.ts`: se generan con el mismo dominio que las páginas.

Se mantiene el identificador de Analytics original y su archivo de verificación de Google. Analytics solo se carga en compilaciones de producción. No se enviaron reservas ni mensajes durante la revisión.

## Después de publicar

En la propiedad de Search Console correspondiente a `https://gersys-studio.vercel.app/`, enviar `sitemap.xml` e inspeccionar la portada y las tres páginas de servicios. Solicitar la indexación después de verificar la versión desplegada. Mantener esta misma URL en el perfil de Google Business y en las redes del salón.

Para el nombre de sitio se declara `WebSite.name = Gersys Hair Studio` y `alternateName = Gersys`, además de unificar canonical y Open Graph. Google elige el nombre automáticamente: el cambio requiere un nuevo rastreo y no tiene fecha ni resultado garantizados.

No se han inventado reseñas, puntuaciones, tarifas, disponibilidad ni certificaciones adicionales. Dirección, horarios y formación se conservaron de los datos del proyecto: el negocio debe mantenerlos actualizados.

Documentación oficial: https://developers.google.com/search/docs/appearance/site-names y https://developers.google.com/search/docs/appearance/structured-data/local-business.


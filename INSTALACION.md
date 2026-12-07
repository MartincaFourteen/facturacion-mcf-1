# Facturación MCF: instalación

La aplicación es una web-app (PWA): se publica una vez en una dirección web (https) y desde ahí se instala en el iPhone y en el PC. Los datos (clientes, facturas, programadas y numeración) se guardan en un archivo `datos.json` dentro de una carpeta de tu OneDrive. Cada factura emitida también se guarda en Word y en PDF en `Facturas/<año>/`.

## 1. Publicar la aplicación (una sola vez, gratis)

Con GitHub Pages:

1. Crea una cuenta en github.com, si no la tienes.
2. Crea un repositorio nuevo (por ejemplo `facturacion-mcf`). Puede ser privado si tienes un plan de pago; si es público, solo se ve el código de la app, nunca tus datos (los datos están en tu OneDrive).
3. Pulsa **Add file › Upload files** y arrastra **todo el contenido** de esta carpeta: `index.html`, `sw.js`, `css/`, `js/`, etc.
4. Ve a **Settings › Pages**, elige **Deploy from a branch**, la rama `main` y la carpeta `/ (root)`, y guarda.
5. En un minuto tendrás la dirección: `https://TU-USUARIO.github.io/facturacion-mcf/`

Netlify u otro alojamiento estático también sirven. El único requisito es que la dirección empiece por https.

## 2. Registrar la app en Microsoft para poder usar OneDrive (una sola vez, unos 5 minutos)

1. Entra en https://portal.azure.com con la cuenta Microsoft del OneDrive que vas a usar. Si es una cuenta personal y nunca has usado Azure, te pedirá crear un directorio gratuito.
2. Busca **Microsoft Entra ID › Registros de aplicaciones › Nuevo registro**.
   - Nombre: `Facturación MCF`
   - Tipos de cuenta: **Cuentas de cualquier directorio organizativo y cuentas Microsoft personales**
   - URI de redirección: plataforma **Aplicación de página única (SPA)** y la dirección del paso 1, exactamente igual y con la barra final (por ejemplo `https://TU-USUARIO.github.io/facturacion-mcf/`)
3. Pulsa **Registrar** y copia el **Id. de aplicación (cliente)**.
4. Pega ese Id. en el archivo `config.js` (`clientId: '...'`) y vuelve a subir ese archivo a GitHub. Si prefieres no tocar el archivo, puedes escribirlo en la app, en **Ajustes › Conexión con Microsoft**, en cada dispositivo.

Permisos: la app pide `Files.ReadWrite` (leer y escribir en tu OneDrive) y `User.Read`. No hace falta ningún secreto ni servidor.

Si usas el OneDrive de una organización, el administrador del tenant puede tener bloqueado que los usuarios autoricen apps. Con un OneDrive personal no hay ese problema.

## 3. Instalar

**PC (Windows)**: abre la dirección en Edge o Chrome y pulsa el icono **Instalar** de la barra de direcciones (o en el menú: *Aplicaciones › Instalar este sitio como aplicación*). Quedará en el menú Inicio y podrás anclarla a la barra de tareas.

**iPhone**: abre la dirección en **Safari**, pulsa **Compartir › Añadir a pantalla de inicio**. Inicia sesión con Microsoft **desde el icono ya instalado**: en el iPhone, la app instalada y Safari no comparten la sesión.

La primera vez elige **Carpeta de OneDrive** e inicia sesión. Por defecto se usa la carpeta `OneDrive › Facturacion MCF`; puedes cambiarla en Ajustes. Tiene que ser la misma en todos los dispositivos.

## Cómo funciona

- **Numeración**: serie `MCF-número/año`, correlativa y con reinicio anual. Parte de `MCF-18/2026` como última emitida, así que la siguiente es `MCF-19/2026`. Se puede corregir en Ajustes. Antes de asignar un número, la app vuelve a leer OneDrive; si dos dispositivos emiten a la vez, el segundo se reintenta automáticamente, así que no se duplican números. Para emitir hace falta conexión; sin conexión, la app se abre en modo de solo lectura.
- **Fechas**: no deja emitir una factura con fecha anterior a la última de la serie.
- **Integridad**: las facturas emitidas no se editan. Solo se puede eliminar la última de la serie, y en ese caso el contador retrocede.
- **Programadas**: de fecha única o periódicas (semanal, mensual, trimestral, semestral o anual, cada N periodos, con fecha final opcional). Al abrir la app, las que ya han vencido aparecen en Inicio para **Revisar y emitir** u **Omitir**. Con **Añadir aviso al calendario** se crea un recordatorio (.ics) en el calendario del iPhone o de Outlook. En el concepto puedes usar `{MES}`, `{MES_ANTERIOR}`, `{AÑO}` y `{TRIMESTRE}`.
- **Descargas**: Word, PDF o ambos. En el iPhone se abre el menú Compartir (Guardar en Archivos, Mail, etc.). El Word se genera sobre tu plantilla original, así que el formato es idéntico.
- **Cobros**: puedes marcar cada factura como cobrada. El resumen trimestral muestra el IVA repercutido por fecha de factura y el IVA cobrado (criterio de caja). Se puede exportar a CSV para el libro registro.
- **Copia de seguridad**: en Ajustes puedes exportar e importar un JSON. Además, `datos.json` está en OneDrive y tiene su historial de versiones.

## Para cambiar datos fijos del emisor

Los datos de Martinca Fourteen, S.L. (domicilio, IBAN, Registro Mercantil) están en `assets/plantilla.docx` (para el Word) y en la constante `EMISOR` de `js/docgen.js` (para el PDF). Si cambian, hay que modificarlos en ambos sitios. Al subir una versión nueva, cambia también `mcf-v1` por `mcf-v2` en `sw.js` para que los dispositivos se actualicen.

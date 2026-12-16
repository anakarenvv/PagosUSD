# USD PAYMENTS — PRUEBA EN WINDOWS

## Alcance de esta entrega

Versión para prueba supervisada con datos ficticios. Consultar, crear, editar y eliminar están conectados a PostgreSQL. Se agregó fecha de solicitud y control de versión para detectar ediciones simultáneas. La eliminación es definitiva después de confirmar.

No tiene autenticación, roles, historial de cambios ni notificaciones. No publicar en Internet. Para acceso a otros equipos, TI debe restringir la red a los equipos de prueba. Antes del uso operativo hacen falta autenticación, autorización, HTTPS, servicio de arranque y respaldos verificados.

Los estatus conservan su significado actual: PENDIENTE (amarillo), PAGADO (azul), PAGADO POR ADELANTADO (verde). COMPLETADO no se agregó porque falta confirmar su significado. Las mayúsculas son presentación CSS, los valores originales se conservan. Las fechas históricas desconocidas quedan vacías; al editar un registro anterior, hay que indicar su fecha de solicitud real.

## 1. Preparar y probar primero en tu laptop

Haz una copia de tu proyecto anterior. Descomprime esta entrega en otra carpeta. Conserva tu .env en privado y cópialo a la carpeta nueva. No lo adjuntes a mensajes ni lo subas a Git.

Antes de migrar una base que tenga datos, crea un respaldo. En PowerShell usa pg_dump de PostgreSQL 18. Ajusta la ruta si tu instalación está en otra carpeta:

```powershell
& 'C:\Program Files\PostgreSQL\18\bin\pg_dump.exe' -h localhost -p 5433 -U postgres -d usd_payments -Fc -f usd_payments_before_test.dump
```

Pedirá tu contraseña. Un respaldo contiene información de la empresa; mantenlo en una carpeta privada. Debe verificarse restaurándolo en una base de pruebas separada antes de confiar en el procedimiento.

Abre SQL Shell en usd_payments como postgres. Ejecuta la migración usando la ruta real a la carpeta extraída, por ejemplo:

```text
\i 'C:/Users/valen/Downloads/usd-payments-test/database/001_schema.sql'
\i 'C:/Users/valen/Downloads/usd-payments-test/database/002_permissions.sql'
```

La migración amplía la tabla existente y no borra pagos. Mantiene vacías las fechas históricas que no conocemos. Si hay un error, detente y conserva el mensaje para revisarlo.

En PowerShell, desde la carpeta que contiene package.json:

```powershell
npm ci --include=dev
npm run build
npm start
```

Abre http://127.0.0.1:3001 en el navegador. Para esta prueba no necesitas arrancar Vite: Express entrega dist y atiende /api. Cada cambio posterior de React requiere volver a ejecutar npm run build.

## 2. Acceso al servidor

TI debe confirmar Windows y su versión, espacio disponible, cuenta autorizada, carpeta para la app y posibles servicios existentes. No supongas que el servidor está vacío.

Si TI ofrece Escritorio remoto: abre Win+R, ejecuta mstsc e introduce la dirección y cuenta que TI te proporcione. Si se requiere VPN, conéctala primero. La cuenta del servidor, la de PostgreSQL y las futuras cuentas de empleados son distintas. No publiques Escritorio remoto ni PostgreSQL directamente en Internet.

Instala con apoyo de TI Node.js LTS compatible con el package.json de Vite y PostgreSQL. Comprueba node -v y npm -v. Esta entrega compiló con Node 24.24.0. Si ya existe PostgreSQL compatible, TI puede crear una base separada ahí. El puerto del servidor puede ser distinto a 5433: usa el puerto real que acuerden.

Copia el proyecto a una carpeta autorizada, por ejemplo C:\Apps\usd-payments-test. Evita carpetas sincronizadas con OneDrive para el despliegue.

## 3. Base nueva en el servidor

En SQL Shell, conectado como administrador a postgres, ejecuta una sola vez:

```sql
CREATE ROLE payments_app LOGIN;
```

Asigna una contraseña privada mediante:

```text
\password payments_app
```

Después:

```sql
CREATE DATABASE usd_payments;
```

```text
\c usd_payments
\i 'C:/Apps/usd-payments-test/database/001_schema.sql'
\i 'C:/Apps/usd-payments-test/database/002_permissions.sql'
```

Si la base o la cuenta ya existen, revisa su propietario y propósito con TI antes de cambiar nada. La primera prueba puede empezar con la base vacía y pagos ficticios.

## 4. Configurar y arrancar

Copia .env.example como .env y completa contraseña, puerto y host reales de PostgreSQL. Protege el archivo con permisos de Windows para que solo la cuenta de servicio y administradores autorizados puedan leerlo.

```powershell
Copy-Item .env.example .env
npm ci --include=dev
npm run build
npm start
```

HOST=127.0.0.1 permite abrir la app solo desde el mismo servidor. Confirma primero http://127.0.0.1:3001 y http://127.0.0.1:3001/api/payments. El arranque falla si PostgreSQL no está disponible o falta la migración; revisa el mensaje de terminal.

## 5. Probar desde otra computadora de la oficina

Después de verificarlo localmente, TI puede configurar HOST con la IP de red local del servidor (o 0.0.0.0) en .env, reiniciar la app y permitir TCP 3001 únicamente desde la IP del equipo de prueba en el firewall. No crees una regla abierta a Internet ni a redes públicas.

Desde el equipo de prueba abre http://IP-DEL-SERVIDOR:3001. IP-DEL-SERVIDOR debe ser la dirección real proporcionada por TI. Para producción se debe configurar una URL HTTPS y autenticación; el puerto 3001 puede quedar detrás del servidor web/reverse proxy administrado por TI.

PostgreSQL puede conservar su escucha local porque Express está en el mismo equipo. Los navegadores de empleados nunca necesitan conectarse al puerto de la base.

La persona que está en otro país necesita el acceso acordado con TI, preferiblemente VPN hacia la red interna para este escenario. VPN no sustituye el login de la app. No habilitar su uso operativo hasta cerrar esos controles.

## 6. Pruebas de aceptación

1. Crear pago ficticio con fecha de solicitud y recargar: debe permanecer.
2. Editar importe, descripción y estatus, guardar y recargar: cambios persistentes y color correcto.
3. Eliminar un pago ficticio, confirmar y recargar: no debe regresar.
4. Abrir el mismo pago en dos pestañas. Guardar en una y luego intentar guardar en la otra: debe avisar conflicto. Recargar antes de reintentar.
5. Repetir creación desde otra computadora autorizada y recargar en el servidor.
6. Detener Express con Ctrl+C y volver a arrancarlo: datos persistentes.
7. Verificar fechas en SQL, especialmente vencimientos y fecha de solicitud.

Los totales visuales siguen calculándose con Number de JavaScript; antes de reportes contables definitivos hay que fijar el redondeo con la empresa y calcular los totales exactos en PostgreSQL. No hay actualización en tiempo real: recargar consulta cambios de otros usuarios.

## 7. Qué falta para dejarlo operando

El proceso de esta guía se ejecuta en primer plano: al cerrar la terminal se detiene. Para operación permanente, TI debe configurar un servicio Windows con cuenta de permisos limitados, reinicio automático, directorio de trabajo correcto y logs. Hay que probar un reinicio real del servidor.

Pendientes: login individual, roles para eliminar, auditoría, HTTPS, respaldos automáticos con restauración ensayada, revisión de dependencias y acceso remoto. WhatsApp y correo requieren definir destinatarios, evento disparador, proveedor y reintentos. No se envían avisos en esta versión.

## Verificación realizada en la entrega

Se ejecutaron build de React/Vite, análisis estático y comprobación sintáctica del backend. No había PostgreSQL disponible en el entorno de revisión para ejecutar la migración ni verificar CRUD real. Las pruebas anteriores deben realizarse en tu laptop y en el servidor con datos ficticios antes de declarar la instalación validada.

# Mi Tienda — Guía de uso e instalación

Punto de venta y administración para tienda de abarrotes: **caja, corte, compras, inventario, productos, gastos y reportes**.
Funciona en **Windows** (como app instalada), y se puede revisar en **Mac** y en el **celular**.

---

## 1. Resumen rápido

| Pregunta | Respuesta |
|---|---|
| ¿Necesita internet para vender? | **No.** Todo se guarda primero en el equipo. |
| ¿Dónde se guardan los datos? | En el equipo. Si conectas la sincronización (paso 4), también en tu cuenta gratuita de Supabase. |
| ¿Puedo verla en mi celular? | Sí, después de hacer el paso 4 (una sola vez). |
| ¿Cuesta algo? | No. GitHub Pages y Supabase tienen planes gratuitos suficientes para una tienda. |
| ¿Funciona con lector de código de barras? | Sí, cualquier lector USB (funcionan como teclado). En Android también con la cámara. |
| ¿Imprime tickets? | Sí, en impresora térmica de 58 mm u 80 mm (se elige en Ajustes). |

---

## 2. Instalar en la computadora Windows de la tienda

1. Abre **Microsoft Edge** o **Google Chrome**.
2. Entra a la dirección de la app (la de GitHub Pages, por ejemplo **https://cristobalro.github.io/mi-tienda/**).
3. Arriba a la derecha aparece el botón amarillo **Instalar app** (o en el menú `···` → *Aplicaciones* → *Instalar este sitio como aplicación*).
4. Listo: queda un ícono en el escritorio y en el menú Inicio. Se abre en su propia ventana, como cualquier programa.

> Consejo: en Windows, clic derecho en el ícono de la barra de tareas → *Anclar a la barra de tareas*.

## 3. Abrir en Mac o celular

- **Mac:** abre la misma dirección en Safari, Chrome o Edge. En Chrome/Edge también puedes instalarla.
- **iPhone:** abre la dirección en **Safari** → botón *Compartir* → **Agregar a pantalla de inicio**.
- **Android:** abre la dirección en **Chrome** → menú `⋮` → **Instalar app**.

Sin el paso 4, cada equipo tiene sus propios datos (no se ven entre sí).

---

## 4. Sincronizar entre equipos (una sola vez, ~10 minutos)

Esto hace que lo que se vende en la tienda se vea en tu Mac y en tu celular.

1. Entra a **https://supabase.com** → **Start your project** → entra con tu cuenta de **GitHub**.
2. **New project** → ponle nombre (ej. `mi-tienda`), escribe una contraseña de base de datos (guárdala), región **East US** o la más cercana → **Create new project**. Espera 1–2 minutos.
3. En el menú izquierdo abre **SQL Editor** → **New query** → pega **todo** el contenido del archivo `supabase/esquema.sql` → **Run**. Debe decir *Success*.
4. (Recomendado) **Authentication** → **Sign In / Providers** → **Email** → desactiva **Confirm email** → *Save*. Así no tienes que confirmar el correo.
5. Ve a **Project Settings** (engrane) → **API Keys** / **Data API**. Copia:
   - **Project URL** (empieza con `https://` y termina en `.supabase.co`)
   - **Publishable key** (empieza con `sb_publishable_`) — o la **anon public key** si es un proyecto antiguo.
   > ⚠️ Nunca uses la llave **secret** / **service_role**.
6. En la app (computadora de la tienda): **Ajustes** → *Ver la tienda desde otros equipos* → pega URL y llave → **Conectar**.
7. Escribe un correo y una contraseña para **la tienda** → **Crear cuenta de la tienda**. Todo lo que ya había en ese equipo se sube.
8. En **Ajustes** aparece un **enlace para conectar otro equipo**. Mándatelo por WhatsApp, ábrelo en tu Mac/celular y entra con el **mismo correo y contraseña**.

El indicador arriba a la derecha dice **Sincronizado** cuando todo está al día. Si no hay internet dice *Sin internet · N por subir* y se sube solo al volver.

> Nota: Supabase pausa los proyectos gratuitos que no se usan en 7 días. Si la tienda la usa a diario, no pasa. Si se pausa, entra a supabase.com y pulsa *Restore*.

---

## 5. Pasar los productos de la versión anterior (la de Claude)

1. En la versión anterior: **Ajustes** → **Descargar respaldo completo (Excel)**.
2. En esta app: **Productos** → **Importar Excel** → elige ese archivo → **Importar**.
   (Se leen código, nombre, categoría, costo, precio, mayoreo, existencia, mínimo y proveedor.)

También puedes llenar la **plantilla** (Productos → *Descargar plantilla*).

---

## 6. Uso diario

| Momento | Qué hacer |
|---|---|
| Al abrir | **Abrir caja** con el fondo del cajón. |
| Vender | Escanea o escribe el nombre → `Enter`. `3*código` agrega 3 piezas. `F2` o `Enter` vacío cobra. |
| Existencias al vender | Al agregar un producto aparece un recuadro con su **existencia** y cuántas **quedan** después de la venta. **Amarillo:** alcanza para menos de una semana según lo vendido en los últimos 30 días; avisa para resurtir. **Rojo:** ya no hay. El sistema **no deja vender** más de lo que hay (cuenta las cajas cerradas que se abren solas y los ingredientes de los preparados). Si sí hay en el anaquel: botón **Vender sin existencia** (administrador, solo pide motivo) o **Autorizar con PIN** (caja). Vale solo para esa venta, la existencia queda en negativo y queda en el Historial con el motivo. Después ajusta el inventario. |
| Granel | Toca el producto por kilo y escribe kilos **o** el importe en pesos. |
| Producto sin registrar | *Vender como Varios*; queda marcado en el reporte para darlo de alta. |
| Pago a proveedor / retiro | **Caja y corte** → *Meter o sacar efectivo*. |
| Llega mercancía | **Compras** → *Nueva compra*. Suma al inventario, calcula costo real por pieza y sugiere precio. |
| Al cerrar | **Caja y corte** → cuenta el efectivo → *Cerrar turno*. |
| Caja abierta de un día a otro | El turno **sigue abierto** aunque pase la medianoche o se apague el equipo, hasta que hagas su corte. Las ventas se suman a ese turno (y al día en que se abrió). Arriba aparece *"La caja sigue abierta desde el …"*. |
| Turno que quedó sin corte | Si ya se abrió otro turno, al administrador le sale *"Quedó sin corte el turno … del …"* → **Hacer su corte** → corta ese turno → **Volver al turno de hoy**. |
| Revisar un corte | **Caja y corte** → *Reporte de corte* → elige el día → **Ver reporte**. Muestra cuadre de caja, ventas, gastos, entradas y salidas, utilidad bruta y neta, márgenes, ticket promedio, ventas por hora, por categoría y por empresa, lo más vendido y alertas. Se descarga en Excel o se imprime. |
| Cada semana | **Ajustes** → *Respaldo completo (.json)* y guárdalo en tu correo o USB. |

### Piezas sueltas (cigarros) y productos preparados (sopas)
| Qué | Cómo |
|---|---|
| Vender suelto lo que llega en caja | **Productos** → edita la cajetilla/caja → marca *Se abre en piezas sueltas* → piezas que trae (ej. 20) → elige el producto suelto o crea uno nuevo → pon el **precio de venta por pieza suelta** (tú lo decides; el sistema solo calcula el *costo* por pieza = costo de la caja ÷ piezas, y te muestra cuánto ganas). |
| Abrir cajas | **Inventario** → *Abrir cajas en piezas sueltas* → cantidad → **Abrir**. Al vender, si no alcanzan las sueltas, el sistema abre las cajas necesarias y lo anota en el Historial. Funciona con varias presentaciones y con cajas dentro de cajas (cartón → cajetilla → suelto). |
| Sueltos en negativo | En *Abrir cajas en piezas sueltas* sale un aviso rojo → **Cubrir con cajas** abre las cajas en existencia para que cuadre. Si no hay cajas en el sistema, registra la compra o ajusta el conteo. |
| Subió el costo de la caja | Al guardar una compra (o abrir cajas) con un costo de caja mayor al que tenías cuando fijaste el precio suelto, aparece **¿Subir el precio de las piezas sueltas?** con un precio sugerido que conserva tu margen (redondeado a 50 ¢). Puedes **Aplicar**, **Mantener precios** o dejarlo para **Después** (queda un aviso en *Inventario → Abrir cajas*). |
| Producto preparado | **Productos** → nuevo → marca *Producto preparado* → agrega ingredientes con su cantidad (medio limón = 0.5; si se vende por kilo, pon kilos: 0.03) y otros costos (agua, hechura, desechables). Ve el costo total, escribe el margen y pulsa **Calcular precio**. |
| Al vender un preparado | No tiene existencia propia: se descuentan sus ingredientes. En la caja muestra cuántos alcanzan con lo que hay. Si se cancela la venta, los ingredientes regresan. |

### Modo caja y candados (para la empleada)
**Ajustes** → *Candados y modo caja* → pon el **PIN del administrador**. Desde ese momento:

| Candado | Cómo funciona |
|---|---|
| Arranque | Todo equipo abre en **modo caja**, salvo el marcado como *Este es el equipo del administrador* (márcalo solo en tu Mac o tu celular). |
| Cambiar precio en la venta | Toca el precio del producto en la venta. El administrador lo cambia directo; en modo caja pide el **PIN**. Por omisión cambia solo esa venta; opcionalmente también el precio del producto, y queda en el Historial. |
| Entrar a administración | Botón **Administrador** + PIN. En la caja se **bloquea sola a los 5 minutos** sin uso, o con el botón **Bloquear**. |
| Cancelar ventas | Solo del turno abierto, siempre con **motivo**. La cajera necesita el **PIN** del administrador. |
| Días anteriores | Ventas de turnos cerrados y cortes ya hechos **no se pueden cambiar**. Borrar compras o gastos de días anteriores pide motivo. |
| PIN incorrecto | 5 intentos fallidos bloquean el PIN 5 minutos. |
| Reloj | Si alguien atrasa la fecha u hora de la computadora, la caja se detiene hasta corregirla. |

**Historial** (pestaña nueva): registra quién, en qué equipo y cuándo se hizo cada cosa sensible: cancelaciones, productos quitados de una venta antes de cobrar, cambios de precio y existencia, ajustes de inventario, compras, gastos, entradas y salidas de efectivo, cortes con diferencia, PIN incorrectos y cambios de ajustes. Los registros no se pueden editar ni borrar. Para que tampoco se puedan borrar en el servidor, pega una vez `supabase/bitacora.sql` en Supabase → SQL Editor → **Run**.

### Dos empresas en un mismo punto de venta
**Ajustes** → *Dos empresas en un mismo punto de venta* → activa **Manejar dos empresas** y escribe el nombre, nombre corto y RFC de cada una.

| Qué | Cómo funciona |
|---|---|
| Productos | Cada producto es de una empresa (se elige al darlo de alta o con la columna **Empresa** del Excel). Un mismo código de barras solo puede estar en una empresa. |
| Venta | Si hay productos de las dos, el cliente paga **una sola suma** y sale **un solo ticket** con el nombre de la empresa 1 (sin RFC). Por dentro se registra cuánto le toca a cada empresa. |
| Cancelar | Una venta que se cobró junta se cancela completa. |
| Caja | El cajón es uno solo. El corte muestra cuánto efectivo, tarjeta y transferencia le toca a cada empresa. |
| Compras | Cada compra es de una empresa; solo deja agregar productos de esa empresa. |
| Gastos | De una empresa o de las dos (se reparten mitad y mitad). |
| Reportes, inventario, productos | Arriba aparece **Ver: Las dos / Empresa 1 / Empresa 2**. En "Las dos" hay una tabla que compara ambas. |

---

## 7. Mejoras respecto a la versión original

- Funciona **sin internet** y como **app instalada** en Windows (ya no depende de tener abierta la cuenta de Claude).
- **Respaldo completo restaurable** (.json), no solo Excel.
- **Impresión directa** del ticket (58/80 mm) y opción de imprimir al cobrar.
- **Escáner con cámara** en celulares Android.
- La existencia se calcula con movimientos por equipo: **dos equipos vendiendo a la vez no se pisan** el inventario.
- **Días de inventario** y lista de **productos sin venta en 30 días** (dinero detenido).
- Comparativo de ventas **contra el periodo anterior** en Reportes.
- PIN guardado cifrado (hash), no en texto.

---

## 8. Para quien dé mantenimiento (técnico)

- App web estática (HTML/CSS/JS sin compilación). Abre `index.html` desde un servidor (`python3 -m http.server`).
- `js/store.js`: almacenamiento local en IndexedDB + sincronización con Supabase (tabla `registros`, una fila por documento, *last-write-wins*; el día se mezcla por id; la existencia usa contadores por equipo en la colección `stock`).
- `js/app.js`: toda la interfaz.
- `sw.js`: caché para uso sin internet. **Al publicar cambios, sube el número en `VERSION`** para que los equipos reciban la actualización (aparece el aviso *Hay una versión nueva*).
- Publicación: GitHub Pages desde la rama `main`, carpeta raíz.

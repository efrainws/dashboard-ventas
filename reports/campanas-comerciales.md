# Campañas comerciales — implementación y validación

**Portal de Ventas Flora & Fauna · 7 de diciembre de 2026**

## Resultado

Se implementó el módulo **Campañas comerciales**, en `/campaigns`, reutilizando la autenticación local, tRPC, componentes, navegación, contexto de IGV y diseño del portal. Se mantuvo el stack TypeScript/React/Express ya autorizado; Python se utiliza para una validación matemática independiente, no como un servicio adicional de producción.

El módulo permite crear y mantener campañas, seleccionar una o varias y revisar primero sus ventas observadas. La comparación histórica es opcional y está desactivada al abrir el análisis. No se afirma que las campañas hayan causado las variaciones.

Los cambios están preparados para un punto de control; **no se publicó automáticamente una nueva versión en el dominio de producción**.

## Funcionalidad disponible

- Listado con búsqueda, filtros por estado, tipo y fechas, selección persistente entre páginas y paginación de servidor de 25, 50 o 100 registros.
- Creación y edición con nombre, tipo, inicio, fin, productos explícitos y observaciones; autoría y fechas registradas por el servidor.
- Catálogo existente con búsqueda por nombre, código interno, SKU o UPC/EAN. La búsqueda es diferida, acotada y no descarga el catálogo completo al navegador.
- Validación en cliente y servidor: fechas de calendario válidas, fin no anterior al inicio y al menos un producto, sin duplicados.
- Estados programada, en curso, finalizada o cancelada según fechas de Lima y anulación explícita.
- Edición y anulación con control de versión para evitar sobrescribir una modificación concurrente. La anulación requiere motivo y conserva el registro para consulta.
- Análisis individual y combinado, filtros de fechas, tienda, productos y montos con/sin IGV.
- Ventas brutas, devoluciones y ventas netas; unidades, importes, tiendas con ventas y promedios diarios.
- Ranking por unidades o importe neto, tablas por tienda, producto y tienda-producto, con orden y paginación del resultado agregado ya acotado.
- Barras horizontales por tienda, evolución diaria y barras comparativas por tienda y producto cuando se habilita el histórico. Se muestra un mensaje cuando falta actividad para graficar; un neto cero con ventas y devoluciones sí es un resultado válido.
- Excel con confirmación de alcance: exporta el último análisis aplicado, no el borrador de filtros. Incluye metodología, resultados individuales/combinados separados, detalle, evolución, incidencias y, cuando corresponde, histórico y posición propia.
- Formularios con desplazamiento interno y acciones accesibles; diseño responsive y superficies semánticas para temas claro/oscuro. Italian Plate se presenta en mayúsculas.

## Permisos

| Perfil | Consultar y analizar | Crear | Editar o anular |
|---|---|---|---|
| Especialista de Sistemas | Todas las campañas | Sí | Cualquier campaña no cancelada |
| Especialista Comercial | Todas las campañas | Sí | Solo propias, no canceladas |
| Gerencia | Todas las campañas | Sí | Solo propias, no canceladas |
| Especialista de Operaciones | Todas las campañas | Sí | Solo propias, no canceladas |
| Coordinador de Caja | Todas las campañas | Sí | Solo propias, no canceladas |
| Usuario Tienda | Campañas, con cifras de su tienda | No | No |
| Otros perfiles | Sin acceso | No | No |

**Caja:** se añadió exclusivamente este módulo a sus permisos previos. No se habilitaron páginas generales de ventas ni otros procedimientos. Se mantienen listas de autorización por ruta RPC completa y tipo de operación, y el bloqueo de subrutas no autorizadas.

**Tienda:** el servidor obtiene internamente los agregados necesarios para calcular el puesto relativo, pero redacta la respuesta antes de enviarla. Solo devuelve filas, productos, métricas e históricos propios, y sus puestos por unidades/importe entre las tiendas participantes. No expone nombres, códigos, cifras ni puestos de otras tiendas. Cambiar el filtro de tienda no sustituye la asignación de la sesión. El Excel usa exactamente esta respuesta restringida y no vuelve a consultar datos.

## Almacenamiento y fuentes verificadas

### Base local del portal — MySQL

Se añadieron `commercial_campaigns` y `commercial_campaign_products`, mediante la migración `0026_mighty_the_watchers.sql`.

La primera almacena definición de campaña, creador, fechas, cancelación y revisión. La segunda conserva la selección de productos con unicidad por campaña-producto. Los IDs de productos se validan contra PostgreSQL; no se inventa una relación física entre motores distintos. El mantenimiento se ejecuta en transacciones locales.

**Comprobación final:** ambas tablas contienen **cero registros**. Las campañas usadas para verificar los cálculos y la interfaz existieron solo en memoria; no se guardaron campañas de prueba.

### Fuente operativa — PostgreSQL, exclusivamente lectura

| Tabla | Campos o finalidad |
|---|---|
| `sales_detail` | Fecha `doc_date`, producto `product_id`, tienda `costing_code`, unidades `quantity`, importe `total`/`subtotal` |
| `sales_header` | Unión por `header_id`; identificación NC, serie, número y `nc_reference` |
| `branches` | Equivalencia de `costing_code` con `sap_id`, nombre de tienda |
| `products` | Catálogo real: ID, nombre, código interno, SKU y UPC |
| `pos_by_branch` | Configuración de series marcadas como notas de crédito |

No se alteraron tablas, registros ni índices de PostgreSQL. El script real confirma `transaction_read_only = on` antes de consultar.

## Reglas de cálculo

### Bruto, devoluciones y neto

Se identifica una nota de crédito si su serie comienza con **BC o FC**, si `sales_header.is_nc` es verdadero, o si la configuración de series del portal la identifica como NC. Esto incluye **BN** y cualquier otra serie reconocida por ese criterio.

Para cada línea NC se usa el valor absoluto de unidades e importe como devolución. Se resta **una sola vez**, aunque el origen entregue valores con signo positivo o negativo:

```text
Neto = ventas no NC − valor absoluto de las notas de crédito
```

Los importes y unidades de ventas no NC conservan el signo de la fuente. Las devoluciones se muestran por separado como cantidades positivas. **No se elimina además la venta original** y no se aplica un supuesto filtro de documentos anulados que la fuente no permite verificar.

El monto usa `sales_detail.total` con IGV o `sales_detail.subtotal` sin IGV, según el selector existente. La devolución se imputa a la fecha de su propia nota de crédito, no se reasigna retrospectivamente a la venta original.

### Referencias NC e integridad

`nc_reference` se normaliza para detectar vacío y se valida como `serie-número`. La búsqueda de la venta original separa esos valores y compara directamente con `sales_header.order_serial` y `order_number`, aprovechando el índice compuesto verificado. No concatena ambas columnas indexadas para buscar.

Se advierte sobre referencias faltantes o malformadas, originales no cargados y líneas incompletas, tanto en el período observado como en el histórico. **Una referencia problemática no descarta la devolución ni cambia el neto.** Los controles cuentan líneas, no documentos únicos.

### Fechas y promedios

Sin filtro, cada campaña usa su vigencia; con filtro se usa la intersección. El análisis se corta al día actual de Lima: los días futuros no diluyen los promedios. Si incluye hoy, se advierte que el día está incompleto y que los resultados pueden cambiar.

El promedio diario divide el neto entre los días calendario efectivos, incluidos días sin registros. En un conjunto disjunto se usan días observados únicos, no los huecos entre campañas. Una campaña totalmente futura no genera consultas de ventas ni días observados.

### Histórico opcional

1. **Predeterminado al activarlo:** cada día observado se compara con el promedio de sus cuatro días de semana equivalentes en los 28 días anteriores al inicio original de la campaña. Los días sin registros aportan cero; las bases se ponderan por la composición de días de semana del período observado.
2. **Alternativa automática:** si la cobertura temporal global de la fuente no abarca las cuatro semanas de alguna campaña efectiva, se usa el período inmediatamente anterior de igual duración para toda la selección, indicando el método aplicado.
3. **Período anterior:** también puede seleccionarse explícitamente.
4. **Personalizado:** debe terminar antes del período observado; puede tener distinta duración. Sus totales son reales del rango elegido y se muestran promedios diarios con su propio divisor.

```text
Diferencia absoluta = neto observado − neto histórico
Variación porcentual = diferencia absoluta / neto histórico × 100
```

Cuando la base histórica es cero, el porcentaje se devuelve como nulo y se presenta **“No calculable”**. No se inventan porcentajes ni se ocultan los indicadores absolutos por falta de histórico.

### Varias campañas y solapamientos

Los resultados individuales conservan el alcance de cada campaña, por lo que pueden compartir ventas. El combinado selecciona cada línea elegible una sola vez mediante ventanas de producto-fecha y `EXISTS`; **no es la suma de las tarjetas individuales**. Se informan los pares de campañas que comparten fechas y productos.

Para el histórico conjunto de cuatro semanas, cada producto/día observado se cuenta una vez. Si coinciden varias campañas con bases distintas, se promedian las bases elegibles de ese producto/día. El rango histórico mostrado abarca las bases utilizadas y no implica que formen un intervalo continuo.

## Eficiencia y controles de volumen

- Fechas y productos se filtran en PostgreSQL antes de transferir resultados. Los predicados usan directamente `sales_detail.doc_date` y `product_id`; los joins conservan las columnas indexadas sin transformaciones.
- Ventanas solapadas por producto se fusionan, y `EXISTS` evita multiplicar líneas por campañas.
- Se agregan métricas diarias por tienda-producto en la base; no se cargan millones de líneas individuales en Python, Node o el navegador.
- La comprobación de referencias aprovecha el índice único compuesto de serie-número. La configuración de NC se consulta sin multiplicar las ventas por filas de series.
- Se reutilizan la caché existente de consultas, catálogos acotados y la paginación SQL del listado.
- El histórico combinado precalcula calendarios y ponderaciones de días de semana en vez de reconstruirlos por cada combinación.
- Límites por análisis: **20 campañas, 500 productos únicos, 366 días observados únicos y 50 000 grupos diarios**. Una consulta detecta el grupo 50 001 y rechaza el alcance, en vez de presentar totales truncados. La definición de una campaña puede abarcar más días; el filtro permite acotar su análisis.

El plan real de la muestra utiliza `idx_sales_detail_product_id`, `idx_sales_detail_doc_date`, `sales_header_pkey`, `uk_pos_by_branch_serie` y `unique_order_serial_number`.

## Validaciones ejecutadas

- **503 pruebas Vitest seleccionadas y aisladas, aprobadas:** 174 de backend de campañas, 312 de regresiones de Caja/Gerencia y 17 de utilidades UI. Se cubrieron CRUD, validación, permisos, concurrencia, fórmulas, fechas, solapamientos, privacidad y exportación. No se ejecutó la suite completa heredada de integración por sus efectos externos.
- **17 verificaciones independientes en Python con `Decimal`, aprobadas**, sobre resultados reales: bruto, devoluciones, neto, históricos individuales, combinado sin duplicación y privacidad.
- Consulta PostgreSQL real solo lectura para la muestra del **1 al 7 de diciembre**, con un producto que tiene NC, histórico y campañas en memoria. El análisis agregado de esa muestra terminó en **201 ms**; no es un benchmark de todos los volúmenes de producción.
- Prueba de cálculo con **500 productos × 20 campañas × 366 días**, aprobada; la ejecución final de esa prueba tomó aproximadamente 581 ms en este entorno. Es una prueba de procesamiento agregado en memoria, no de consulta PostgreSQL con ese volumen.
- `pnpm check`, `pnpm build` y `git diff --check`, correctos.
- Revisión visual de escritorio de 1280 px y móvil de 375 px, temas claro/oscuro, formulario, resultados y perfiles Sistemas/Tienda/Caja, usando un proxy aislado que bloquea las APIs reales y las mutaciones.
- Descarga real del Excel de tienda, abierto con `openpyxl`: 12 hojas, 540 celdas numéricas, ninguna fórmula y ausencia de nombres/códigos de otras tiendas de la muestra. También existe neutralización de cadenas que podrían interpretarse como fórmulas.
- Navegador restaurado a la aplicación real: `/campaigns` sin sesión redirige al login. No se crearon cuentas ni se enviaron correos.

Persisten advertencias no bloqueantes de compilación por tamaño del bundle y por los imports estáticos/dinámicos de XLSX que ya conviven en el portal. El WebSocket de Vite no se reenvía en el proxy visual de pruebas; su aviso allí no es un fallo del módulo ni cambia la configuración del portal real.

## Limitaciones de interpretación

La fuente no permite demostrar que una venta fue motivada por una campaña ni verificar anulaciones separadas de las notas de crédito. Tampoco certifica que cada producto, tienda o día haya terminado de cargar.

La cobertura temporal global `MIN/MAX` permite elegir un método histórico razonable, pero **no garantiza completitud diaria ni por producto**. Cero registros puede significar cero ventas o una carga faltante. Se señalan productos sin actividad histórica y las incidencias detectables; no se presenta esa ausencia como prueba de carga completa.

Las NC pueden aparecer en un período distinto de su venta original. Por ello un período puede tener neto negativo, o neto cero pese a ventas y devoluciones reales. Las ventas registradas durante la vigencia son observadas, no atribuidas causalmente.

## Componentes técnicos principales

- Contratos y matriz de roles: `shared/campaigns.ts`.
- Persistencia y catálogo: `server/campaignRepository.ts`.
- Endpoints protegidos: `server/campaignRouter.ts` y registro en `server/routers.ts`.
- SQL de lectura: `server/campaignQueries.ts`.
- Análisis y matemáticas: `server/campaignAnalysis.ts`, `server/campaignAnalysisMath.ts`.
- Página: `client/src/pages/Campaigns.tsx`.
- Listado, formulario, controles, resultados y gráficos: `client/src/components/campaigns/`.
- Utilidades y Excel: `client/src/lib/campaignUi.ts`.
- Integración: `App.tsx`, `NavigationMenu.tsx`, `Home.tsx`, `shared/roleAccess.ts`.
- Evidencia reproducible: `scripts/validateCampaignsReadonly.ts`, `scripts/validateCampaignMath.py`, `reports/campaign-validation-real.json` y `reports/campaign-validation-python.json`.

Para usarlo, abrir **Ventas → Campañas comerciales**; Coordinador de Caja tiene un acceso directo a **Campañas**. Crear una campaña real con productos del catálogo, seleccionarla y pulsar **Analizar campañas**. El histórico se activa únicamente cuando se necesita.

# Margen

**Tu margen para gastar, claro cada día.** App de ahorros y gastos para iPhone, hecha como web app instalable (PWA): gratis, sin App Store y sin caducidad.

- App: https://vladyslavlysyy.github.io/margen/
- Todos los datos se guardan **solo en tu iPhone** (IndexedDB). Nada se envía a ningún servidor.

## Instalar en el iPhone

1. Abre https://vladyslavlysyy.github.io/margen/ en **Safari**.
2. Compartir → **Añadir a pantalla de inicio** → deja activado **Abrir como app web** → Añadir.
3. Abre Margen desde el icono y apunta tus datos allí (la pestaña de Safari guarda sus datos aparte).
4. De vez en cuando: Ajustes → **Copia de seguridad** → Guardar en Archivos / iCloud Drive.

## Qué hace

- Cuentas (efectivo, tarjeta, ahorro…), gastos, ingresos (regalo, dinero recibido, salario, extra, reembolso, autónomo), transferencias, ajustes de saldo y deudas.
- Metas de ahorro con fecha, prioridad (arrastrar), aportar / retirar / gastar desde la meta, pausar, cumplir (con confeti) y cancelar (el dinero vuelve a libre).
- Reparto entre metas que decides tú: manual, por prioridad o proporcional.
- **Hoy puedes gastar X €**: libre + ingresos previstos − fijos pendientes − ahorro planificado, repartido por días (sin ingresos: hasta la fecha que elijas).
- Gastos fijos y suscripciones con aviso de subidas y duplicados; simulador «¿y si…?»; tope de gasto para llegar a un objetivo; topes por categoría; consejos que explican el porqué.
- Informes, CSV, copias cifradas opcionales, papelera, bloqueo con PIN / Face ID, modo oscuro, vibración, recordatorios opcionales.

## Desarrollo

```bash
npm install
npm run dev      # http://localhost:5173/margen/
npm test         # tests del motor de cálculo y de la base de datos
npm run build
```

Cada `push` a `main` ejecuta los tests, compila y publica en GitHub Pages (`.github/workflows/deploy.yml`).

> No cambies `base: '/margen/'` ni el nombre del repositorio: los datos del iPhone pertenecen a esa dirección.

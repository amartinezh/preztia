# PreztiaOS — Documento de Arquitectura

> **Estado:** documento vivo. Se ajusta conforme se toman decisiones.
> **Última actualización:** 2026-10-20 (ADR #48: el pago que registra la oficina entra a la caja que elige quien registra —nunca a la caja de ruta de un cobrador—; toda vía de abono deja SETTLED la cartera saldada; un pago verificado queda por el monto que confirmó el banco o el crédito real. ADR #49: una empresa SUSPENDIDA no inicia sesión, no renueva y sus sesiones vigentes se cortan; el refresh relee al usuario). Anterior: 2026-10-05 (ADR #47: diccionarios de mensajes al cliente —idioma de atención por tenant `es`/`pt-BR`, leído en cada mensaje—. ADR #46: zona horaria de la empresa en Ajustes → General, única fuente del "hoy". ADR #45: créditos migrados del sistema anterior, fuera del libro y del resultado; modo flexible de fechas en ADR #44. ADR #44: pagos registrados después —fecha del pago pasada con límite, bloqueo y auditoría; el libro se fecha al registrar—. ADR #43: bloqueo antifraude del interés —solo el de un plan activo, excepción opcional del ADMIN—. ADR #42: comisión del cobrador causada en la liquidación y pagada como asiento `COMMISSION`; política por zona con herencia y tope del ADMIN). Anterior: 2026-09-25 (ADR #41: liquidación = fotografía sellada del libro de cajas; atribución por zona/cobrador sellada en cada asiento; caja de ruta como cuenta del cobrador; rendición = corte con orden total por caja; liquidación por períodos contiguos. Plan de control de campo completo (Fases 1–7)).
> **Ámbito:** plataforma multi-tenant de **préstamos y cobranza** (microcrédito de ruta/gota a gota, cobranza por zonas).
>
> 📚 **Conjunto de documentos:** este archivo cubre **arquitectura** (el *cómo*). El **análisis y diseño funcional** (el *qué*, validado contra el código) está en **[DESIGN.md](DESIGN.md)**; el cliente, en **[FRONTEND_ARCHITECTURE.md](FRONTEND_ARCHITECTURE.md)**; el antifraude documental a fondo, en **[analisisPlataformas.md](analisisPlataformas.md)**.

---

## Tabla de contenido

1. [Visión del producto](#1-visión-del-producto)
2. [Principios de arquitectura](#2-principios-de-arquitectura)
3. [Atributos de calidad y estándares de código](#3-atributos-de-calidad-y-estándares-de-código)
4. [Vista de contexto (C4 nivel 1)](#4-vista-de-contexto-c4-nivel-1)
5. [Vista de contenedores (C4 nivel 2)](#5-vista-de-contenedores-c4-nivel-2)
6. [Estructura del monorepo](#6-estructura-del-monorepo)
7. [Arquitectura en capas (hexagonal / DDD)](#7-arquitectura-en-capas-hexagonal--ddd)
8. [Multitenancy y seguridad (RLS)](#8-multitenancy-y-seguridad-rls)
9. [Modelo de datos](#9-modelo-de-datos) — *ver [DESIGN.md](DESIGN.md)*
10. [Zonificación con `ltree`](#10-zonificación-con-ltree) — *ver [DESIGN.md](DESIGN.md)*
11. [Contract-first (ts-rest + zod)](#11-contract-first-ts-rest--zod)
12. [Flujo de un caso de uso: otorgar crédito](#12-flujo-de-un-caso-de-uso-otorgar-crédito) — *ver [DESIGN.md](DESIGN.md)*
13. [El dominio: dinero y calendario de cuotas](#13-el-dominio-dinero-y-calendario-de-cuotas) — *ver [DESIGN.md](DESIGN.md)*
14. [Clientes: app móvil/web (Expo)](#14-clientes-app-móvilweb-expo)
15. [Infraestructura local](#15-infraestructura-local)
16. [Build, tooling y pipeline](#16-build-tooling-y-pipeline)
17. [Integración continua (CI)](#17-integración-continua-ci)
18. [Convenciones del proyecto](#18-convenciones-del-proyecto)
19. [Bounded contexts y roadmap](#19-bounded-contexts-y-roadmap) — *ver [DESIGN.md](DESIGN.md)*
20. [Registro de decisiones (ADR)](#20-registro-de-decisiones-adr)
21. [Deuda técnica y riesgos](#21-deuda-técnica-y-riesgos)
22. [Glosario](#22-glosario)

---

## 1. Visión del producto

PreztiaOS es un sistema **multi-tenant** (varias empresas/operadores aislados en una sola instancia) para gestionar:

- **Préstamos** de bajo monto con cuotas frecuentes (diario, semanal, quincenal, mensual).
- **Cobranza por zonas geográficas/jerárquicas**, con coordinadores y cobradores asignados a un subárbol de zonas.
- **Conciliación de caja** diaria y liquidación.
- **Conversaciones automatizadas** (WhatsApp) para recordatorios y gestión de cobro.
- **Reportería** (dashboards, mapas) sobre modelos de lectura.

El núcleo del diseño se apoya en tres pilares:

| Pilar | Cómo se materializa |
|---|---|
| **Aislamiento fuerte entre tenants** | Row-Level Security (RLS) en PostgreSQL + rol de aplicación sin privilegios de bypass. |
| **Tipado de punta a punta** | Un único paquete de contratos (`ts-rest` + `zod`) compartido por API y clientes. |
| **Dominio rico y testeable** | Lógica de negocio (dinero, calendario de cuotas) en paquetes puros, sin framework ni I/O. |

---

## 2. Principios de arquitectura

1. **Arquitectura hexagonal (puertos y adaptadores).** El dominio y los casos de uso no conocen NestJS, Drizzle ni HTTP. La infraestructura implementa interfaces (*puertos*) definidas por la capa de aplicación.
2. **Domain-Driven Design.** Cada funcionalidad arranca con su **spec** (Gherkin) → prueba de dominio → implementación. Bounded contexts explícitos (IAM, Zoning, Borrowers, Credit, Cash, Conversations, Reporting).
3. **Contract-first.** El contrato HTTP es la fuente única de verdad; tanto el servidor (NestJS) como los clientes (web/móvil) derivan sus tipos del mismo paquete.
4. **Seguridad por defecto / defense-in-depth.** El aislamiento de tenant no depende de que el código “recuerde” filtrar: lo garantiza la base de datos vía RLS `FORCE`.
5. **Dinero como enteros.** Todo importe se maneja en **unidades menores** (centavos) para evitar errores de coma flotante.
6. **Monorepo con límites claros.** `packages/*` reutilizables y agnósticos; `apps/*` componen e integran.
7. **CQRS-ready.** La escritura va por agregados de dominio; la lectura (reporting) usará *read models* dedicados más adelante.

---

## 3. Atributos de calidad y estándares de código

> **Regla vinculante.** Esta sección define los **atributos de calidad** que rigen *todo* el código del proyecto. **Todo algoritmo, caso de uso o módulo futuro debe cumplirla** y demostrar que es **correcto** (ver §3.6). No son recomendaciones: son **criterios de aceptación** de cualquier PR y parte obligatoria de la revisión de código.

Los cuatro atributos que perseguimos, en orden de aplicación al escribir código:

| Atributo | Qué significa aquí | Cómo se verifica |
|---|---|---|
| **Responsabilidad única (SRP)** | cada unidad tiene una sola razón para cambiar | revisión + límites de capa (§7) |
| **Código limpio** | sin duplicación, sin números mágicos, errores explícitos | lint + revisión |
| **Código entendible** | se lee como prosa; intención evidente sin comentarios de relleno | revisión de pares |
| **Código mantenible** | cambiar/extender es barato y de bajo riesgo | pruebas + acoplamiento bajo |

### 3.1 Principio de responsabilidad única (SRP)

Cada módulo, clase o función tiene **una sola razón para cambiar**. En este proyecto se traduce en una asignación estricta de responsabilidades por capa:

| Pieza | **Sí** hace | **No** hace |
|---|---|---|
| **Controller** (`*.controller.ts`) | valida la frontera HTTP (zod) y delega | reglas de negocio, SQL |
| **Caso de uso** (`*Handler`) | orquesta dominio + puertos, define la transacción | validar HTTP, armar SQL, calcular reglas |
| **Dominio** (`Money`, `buildSchedule`) | reglas puras e invariantes | I/O, conocer NestJS/Drizzle/HTTP |
| **Repositorio** (`*Repository`) | traduce dominio ↔ persistencia | reglas de negocio |
| **Contrato** (`@preztiaos/contracts`) | forma y validación del API | lógica de dominio o infra |

> 🚨 **Señales de violación del SRP:** nombres con “y”/`Manager`/`Util` genéricos; funciones de más de ~40 líneas o con varios niveles de abstracción mezclados; una clase que importa de capas distintas (p. ej. dominio que importa Drizzle); un `if` que decide *qué* hacer y *cómo* hacerlo a la vez.

### 3.2 Código limpio (clean code)

- **Nombres reveladores de intención.** El nombre dice *qué* y *por qué*, no *cómo*. Identificadores en inglés, dominio/comentarios en español (§18).
- **Funciones pequeñas y de un solo nivel de abstracción.** Una función hace una cosa; si necesita un comentario para separar “bloques”, son funciones distintas.
- **Sin números mágicos.** Constantes con nombre (p. ej. la base-mil del interés, no `200` suelto).
- **Sin duplicación (DRY).** La lógica vive en un solo lugar; el reuso pasa por `packages/*`.
- **Errores explícitos.** Lanzar `DomainError` con mensaje claro; **prohibido** `catch` vacío o tragarse errores. La validación de entrada ocurre en la frontera (zod); el dominio asume datos válidos.
- **Inmutabilidad por defecto.** Los objetos de valor son inmutables (`Money` devuelve nuevas instancias; nunca muta).
- **Sin código muerto ni `console.log` de depuración** en lo que se mergea.

### 3.3 Código entendible (legibilidad)

- El código se lee de arriba abajo como una narración del caso de uso.
- **Comentarios que explican el porqué**, no el qué (el qué lo dice el código). Documentar invariantes y decisiones no obvias (p. ej. “la última cuota absorbe el redondeo”).
- Una sola forma de hacer cada cosa (consistencia con las convenciones de §18).
- Tipos explícitos en las fronteras públicas; evitar `any` (ver deuda `tx: any` en §21).
- Estructura predecible: un *slice* nuevo replica la estructura del *slice* de crédito (contrato → controlador → caso de uso → dominio → repo).

### 3.4 Código fácil de mantener (mantenibilidad)

- **Bajo acoplamiento / alta cohesión:** se logra con la inversión de dependencias (§7); el dominio y la aplicación no dependen de framework ni de infraestructura.
- **Dependencias solo “hacia abajo”** (regla de oro, §6): apps → packages, application → domain.
- **Pruebas como red de seguridad:** todo cambio de comportamiento se cubre con prueba (dominio puro primero); el invariante de negocio se vuelve test (p. ej. `Σ cuotas === total`).
- **Cambios localizados:** añadir una regla no debe obligar a tocar varias capas; si lo hace, revisar el diseño.
- **Configuración fuera del código:** secretos y entornos por variables (`.env`), nunca hardcodeados (ver placeholders en §21).

### 3.5 Checklist obligatorio para cada nuevo algoritmo / caso de uso

Antes de marcar como “listo”, todo algoritmo o caso de uso nuevo debe poder responder **sí** a:

- [ ] Arrancó por su **spec (Gherkin) → prueba de dominio → implementación** (DDD, §2).
- [ ] Cada pieza respeta el **SRP** (tabla §3.1); no cruza límites de capa.
- [ ] Las **reglas de negocio están en el dominio puro**, sin I/O ni framework.
- [ ] La **entrada se valida en la frontera** (zod del contrato); el dominio asume datos válidos.
- [ ] Los **invariantes** están enunciados y cubiertos por **pruebas** (ver §3.6).
- [ ] **Dinero en unidades menores** (entero), sin coma flotante (§2, principio 5).
- [ ] Respeta **multitenancy**: toda escritura va por `withTenantTx`; toda tabla lleva `tenant_id`.
- [ ] Sin **números mágicos**, sin **duplicación**, errores **explícitos**, nombres **reveladores**.
- [ ] Pasa **typecheck + lint + test + build** (§17) en verde.

### 3.6 Definición de “correcto” (corrección verificable)

Un algoritmo es **correcto** solo si su corrección es **demostrable y verificada**, no asumida:

1. **Invariantes explícitos.** Se enuncian las propiedades que siempre deben cumplirse (ej.: `Σ amountDueMinor === total.amountMinor`).
2. **Pruebas que los verifican.** Cada invariante y cada caso borde (cero, redondeo, monedas distintas, valores límite) tiene una prueba automatizada.
3. **Determinismo y manejo de bordes.** Entradas inválidas fallan rápido con `DomainError`; no hay estados silenciosamente incorrectos.
4. **Verde en CI.** La corrección se considera establecida solo cuando las pruebas pasan en el pipeline (§17), no en la máquina local.

> En resumen: **no se mezcla responsabilidades, se escribe limpio y legible, se diseña para el cambio, y se prueba la corrección.** Cualquier código que no cumpla estos cuatro atributos se considera incompleto.

### 3.7 Atributos de calidad del sistema (-ilities)

Los §3.1–§3.6 son atributos a **nivel de código**. Esta sección añade los atributos a **nivel de sistema** que, por tratarse de una plataforma **fintech multi-tenant** (dinero, deudores, multiusuario), son tan obligatorios como los anteriores. Cada algoritmo o caso de uso futuro debe considerarlos y dejar explícita su estrategia.

#### Críticos (dinero + multi-tenant)

| Atributo | Qué exigimos (reglas accionables) | Estado / referencia |
|---|---|---|
| **Seguridad** | aislamiento por RLS `FORCE` + rol `app`; identidad del tenant desde **JWT** (no header spoofable), 401 si falta; authZ por rol y por subárbol de zonas (`ZoneScopeGuard`); secretos solo por entorno; validación en la frontera (zod) | ✅ RLS; ✅ authN (login JWT) y **authZ por rol** (`requireRole`/`SuperAdminGuard`, 403) + alcance por zonas (`zone-scope`); ✅ `JwtGuard` liga `x-tenant-id` al claim (ADR #20–#21) |
| **Auditabilidad / trazabilidad** | **todo movimiento de dinero y cambio de estado** se registra en un **audit log append-only** (quién, qué, cuándo, tenant); `correlationId` por petición; nada de borrar/editar historial financiero | ❌ por diseñar |
| **Confiabilidad / idempotencia** | toda operación de dinero y todo webhook (WhatsApp) es **idempotente** (clave de idempotencia / `dedup`); reintentos seguros; consistencia transaccional (`withTenantTx`); sin doble cobro/abono | ⚠️ transacciones ✅; webhooks/PIX idempotentes ✅; `Idempotency-Key` HTTP pendiente (§21) |
| **Integridad / corrección financiera** | invariantes de agregado (saldo nunca negativo, `Σ abonos ≤ total`, cuadre de caja); dinero en enteros (`Money`); invariantes verificados con pruebas (§3.6) | ⚠️ `Money` + cuadre de cuotas ✅; invariantes de agregado/caja pendientes |

#### Operación

| Atributo | Qué exigimos (reglas accionables) | Estado / referencia |
|---|---|---|
| **Observabilidad** | logs **estructurados** (JSON) con `tenantId` + `correlationId`; métricas de negocio y técnicas; *tracing* de extremo a extremo; sin PII en logs | ❌ por diseñar |
| **Disponibilidad / resiliencia** | timeouts y **reintentos con backoff** hacia servicios externos (WhatsApp, mapas); *circuit breaker*; degradación elegante; colas (Redis) para desacoplar picos | ⚠️ Redis previsto; políticas pendientes |
| **Rendimiento / escalabilidad** | índices adecuados (GiST en `ltree` ✅); **paginación obligatoria** en listados; evitar N+1; trabajo pesado (cobro masivo, notificaciones) a colas; *read models* (CQRS) para reportería | ⚠️ parcial (§9, §2 CQRS-ready) |
| **Privacidad / cumplimiento** | datos personales de deudores y KYC: **cifrado en reposo** (MinIO), control de acceso, política de retención y minimización; no exponer PII en API/logs | ❌ por diseñar |

> Estos atributos se conectan con la [§21 Deuda técnica](#21-deuda-técnica-y-riesgos): varios (validación de tenant, pruebas de aislamiento) ya están listados como pendientes y son la materialización de estas exigencias.

---

## 4. Vista de contexto (C4 nivel 1)

```mermaid
flowchart TB
    subgraph Actores
        Admin["👤 Admin del tenant<br/>(configura, supervisa)"]
        Coord["👤 Coordinador / Cobrador<br/>(ruta de cobro)"]
        Borrower["👤 Deudor<br/>(recibe WhatsApp)"]
    end

    PreztiaOS(["🟦 PreztiaOS<br/>Plataforma de préstamos y cobranza"])

    WA["🟩 WhatsApp Cloud API"]
    Maps["🟩 Proveedor de mapas"]

    Admin --> PreztiaOS
    Coord --> PreztiaOS
    PreztiaOS <-->|"webhook + mensajes"| WA
    WA -.->|"mensajes"| Borrower
    PreztiaOS -->|"geocoding / tiles"| Maps
```

---

## 5. Vista de contenedores (C4 nivel 2)

```mermaid
flowchart TB
    subgraph Clientes
        Mobile["📱 @preztiaos/mobile<br/>Expo + Expo Router + RN Web<br/>(iOS / Android / Web)"]
    end

    subgraph Backend
        API["🟦 apps/api<br/>NestJS<br/>HTTP + validación zod"]
    end

    subgraph Datos
        PG[("🐘 PostgreSQL 16<br/>ltree + pgcrypto + RLS")]
        Redis[("🟥 Redis 7<br/>colas / cache")]
        Minio[("🪣 MinIO<br/>documentos KYC")]
    end

    Contracts["📦 @preztiaos/contracts<br/>ts-rest + zod<br/>(tipos compartidos)"]

    Mobile -->|"HTTP tipado (ts-rest client)"| API
    Mobile -.->|"importa tipos"| Contracts
    API -.->|"importa contrato"| Contracts
    API -->|"rol app · RLS · withTenantTx"| PG
    API --> Redis
    API --> Minio
```

> **Nota:** la API y la web usan por defecto el puerto **3000**. Para correr ambas en local, cambia el puerto de la web (`-- -p 3001`) o el de la API (`PORT=3001`).

---

## 6. Estructura del monorepo

Gestionado con **pnpm workspaces** + **Turborepo**. Scope canónico de los paquetes: **`@preztiaos`**.

```
preztia/
├─ apps/
│  ├─ api/                 # NestJS (HTTP, middleware de tenant, repos Drizzle)
│  └─ mobile/              # Expo (iOS/Android/Web) — Expo Router + NativeWind
├─ packages/
│  ├─ config/             # @preztiaos/config — tsconfig.base.json, eslint.base.cjs
│  ├─ domain/             # @preztiaos/domain — lógica pura (Money, buildSchedule)
│  ├─ application/        # @preztiaos/application — casos de uso + puertos
│  ├─ contracts/          # @preztiaos/contracts — ts-rest + zod (fuente de tipos)
│  └─ db/                 # @preztiaos/db — Drizzle schema, migraciones, createDb
├─ docker/initdb/          # 01-init.sql (extensiones, rol app, grants)
├─ docs/                   # 📄 este documento
├─ docker-compose.yml      # pg + redis + minio
├─ turbo.json              # pipeline de tareas
├─ pnpm-workspace.yaml
└─ .npmrc                  # node-linker=hoisted (requerido por Metro/Expo)
```

### Grafo de dependencias entre paquetes

```mermaid
flowchart BT
    config["@preztiaos/config"]
    domain["@preztiaos/domain"]
    application["@preztiaos/application"]
    contracts["@preztiaos/contracts"]
    db["@preztiaos/db"]
    api["apps/api"]
    mobile["apps/mobile"]

    domain --> config
    application --> domain
    application --> config
    contracts --> config
    db --> config

    api --> application
    api --> contracts
    api --> db
    mobile --> contracts

    classDef pkg fill:#eef,stroke:#88a;
    classDef app fill:#efe,stroke:#8a8;
    class config,domain,application,contracts,db pkg;
    class api,mobile app;
```

**Regla de oro de dependencias:** las flechas solo apuntan “hacia abajo” (apps → packages, application → domain). El dominio no depende de nadie de negocio salvo `config`.

---

## 7. Arquitectura en capas (hexagonal / DDD)

```mermaid
flowchart LR
    subgraph Adaptadores de entrada
        HTTP["NestJS Controller<br/>(credit.controller.ts)"]
    end

    subgraph Aplicación
        UC["GrantCreditHandler<br/>(caso de uso)"]
        PORT{{"CreditRepository<br/>(puerto de salida)"}}
    end

    subgraph Dominio
        DM["Money · buildSchedule<br/>(reglas puras)"]
    end

    subgraph Adaptadores de salida
        REPO["CreditDrizzleRepository<br/>(implementa el puerto)"]
        DB[("PostgreSQL")]
    end

    HTTP -->|"valida con zod y delega"| UC
    UC --> DM
    UC -->|"depende de la interfaz"| PORT
    REPO -. "implementa" .-> PORT
    REPO --> DB
```

| Capa | Paquete | Conoce a… | NO conoce a… |
|---|---|---|---|
| **Dominio** | `@preztiaos/domain` | nada externo | aplicación, infra, HTTP |
| **Aplicación** | `@preztiaos/application` | dominio + sus propios puertos | NestJS, Drizzle, HTTP |
| **Contratos** | `@preztiaos/contracts` | zod | dominio/infra |
| **Infraestructura** | `apps/api/*`, `@preztiaos/db` | aplicación, contratos, Drizzle | — |
| **Presentación** | `apps/mobile` | contratos | dominio, db |

**Inversión de dependencias en acción** ([grant-credit.ts](../packages/application/src/credit/grant-credit.ts)):

```ts
// La aplicación DECLARA lo que necesita (puerto), no cómo se hace.
export interface CreditRepository {
  save(credit: { id: string; tenantId: string; principalMinor: number; currency: string }): Promise<void>;
}

export class GrantCreditHandler {
  constructor(private readonly credits: CreditRepository) {} // recibe la implementación
  async execute(cmd: GrantCreditCommand) { /* usa dominio + puerto */ }
}
```

La infraestructura ([credit.repository.ts](../apps/api/src/credit/credit.repository.ts)) implementa ese puerto con Drizzle, sin que el dominio se entere.

---

## 8. Multitenancy y seguridad (RLS)

El aislamiento entre tenants es la **propiedad de seguridad más importante** del sistema y se garantiza en **tres niveles**:

1. **Identificación del tenant** — middleware que lo extrae (hoy de un header `x-tenant-id`; en producción del JWT/subdominio) y lo guarda en un `AsyncLocalStorage`.
2. **Propagación por transacción** — cada operación se ejecuta dentro de `withTenantTx`, que fija `app.current_tenant` con `set_config(..., true)` (alcance de transacción).
3. **Aplicación en la base de datos** — políticas RLS con `FORCE ROW LEVEL SECURITY` que filtran por `tenant_id = current_setting('app.current_tenant')`. La app se conecta con el rol **`app`** (`NOSUPERUSER NOBYPASSRLS`), así que **no puede** saltarse el filtro aunque el código tenga un bug.

```mermaid
sequenceDiagram
    autonumber
    participant C as Cliente (móvil)
    participant MW as tenantMiddleware
    participant ALS as AsyncLocalStorage
    participant H as GrantCreditHandler
    participant UoW as withTenantTx
    participant PG as PostgreSQL (rol app, RLS)

    C->>MW: POST /credits  (header x-tenant-id: T)
    MW->>ALS: run({ tenantId: T })
    MW->>H: ejecuta handler dentro del contexto
    H->>UoW: save(...) dentro de transacción
    UoW->>ALS: getStore() → T
    UoW->>PG: BEGIN
    UoW->>PG: SELECT set_config('app.current_tenant', T, true)
    UoW->>PG: INSERT INTO credit (...)
    PG-->>PG: RLS: WITH CHECK tenant_id = T ✓
    UoW->>PG: COMMIT
    PG-->>C: 201 { id, installments }
```

**Política RLS aplicada** (de [0001_rls_and_ltree.sql](../packages/db/migrations/0001_rls_and_ltree.sql)), repetida por cada tabla con `tenant_id`:

```sql
ALTER TABLE credit ENABLE ROW LEVEL SECURITY;
ALTER TABLE credit FORCE  ROW LEVEL SECURITY;   -- aplica incluso al dueño de la tabla
CREATE POLICY tenant_isolation ON credit
  USING      (tenant_id = current_setting('app.current_tenant')::uuid)
  WITH CHECK (tenant_id = current_setting('app.current_tenant')::uuid);
```

**Separación de roles de conexión:**

| Variable | Rol | Uso |
|---|---|---|
| `DATABASE_URL` | `preztia` (dueño del esquema, superusuario) | **migraciones** (DDL) |
| `APP_DATABASE_URL` | `app` (`NOBYPASSRLS`) | **runtime del plano de datos** (todos los tenants) |
| `PLATFORM_DATABASE_URL` | `platform` (`BYPASSRLS`) | **plano de control del super admin** (CRUD de tenants + provisión de admins), SOLO tras el `SuperAdminGuard` |

> ⚠️ Si la app se conecta por error con el rol dueño, RLS `FORCE` igual aplica, pero la regla operativa es: **el plano de datos siempre con `app`**.

> 🛂 **Plano de control (super admin).** El `SUPER_ADMIN` no tiene `tenant_id` y opera *cruzando* tenants. Para no relajar RLS en el plano de datos, su CRUD de la tabla **global `tenant`** y la provisión de admins van por una conexión dedicada (`platform`, `BYPASSRLS`), alcanzable **solo** por los endpoints con `SuperAdminGuard` (`apps/api/platform/*`, `withPlatformTx`). Todo lo demás (usuarios, zonas, cobradores, clientes) sigue por el rol `app` + RLS + `JwtGuard` (ADR #21).

> 🔒 **Red de seguridad pendiente (CI):** pruebas de aislamiento con Testcontainers como *status check* obligatorio — insertar con tenant A y verificar que una consulta con `app.current_tenant = B` no lo ve.

---

## 9. Modelo de datos

> El **modelo de datos completo** (las ~18 tablas, 12 enums, invariantes y relaciones) vive ahora en **[DESIGN.md §5](DESIGN.md#5-modelo-de-datos)**. Regla **arquitectónica** que se mantiene aquí: toda tabla de negocio lleva `tenant_id` y queda protegida por RLS `FORCE` (§8); el dinero se guarda en unidades menores enteras (`*_minor`).

---

## 10. Zonificación con `ltree`

> El diseño de la jerarquía de zonas (árbol `ltree`, consultas de subárbol, `ZoneScopeGuard`) se documenta en **[DESIGN.md](DESIGN.md#3-mapa-de-bounded-contexts-y-estado-de-implementación)**. Decisión arquitectónica asociada: **ADR #5** (`ltree` + índice GiST para subárbol eficiente).

---

## 11. Contract-first (ts-rest + zod)

`@preztiaos/contracts` es la **fuente única de verdad** del API. El mismo objeto:

- valida el `body` en la frontera del servidor (zod `.parse()`),
- tipa el cliente del móvil/web (`@ts-rest/core` `initClient`),
- documenta método, ruta, headers y respuestas.

```mermaid
flowchart LR
    subgraph contracts["@preztiaos/contracts"]
        Z["grantCreditInput (zod)"]
        K["creditContract (ts-rest router)"]
    end

    subgraph api["apps/api"]
        Ctrl["credit.controller.ts<br/>grantCreditInput.parse(body)"]
    end

    subgraph mobile["apps/mobile"]
        Cli["lib/api.ts<br/>initClient(creditContract)"]
    end

    Z --> K
    K -->|"valida entrada"| Ctrl
    K -->|"tipa llamadas"| Cli
```

**Contrato** ([credit.ts](../packages/contracts/src/credit.ts)):

```ts
export const grantCreditInput = z.object({
  borrowerId: z.string().uuid(),
  zoneId: z.string().uuid(),
  principalMinor: z.number().int().positive(),
  interestPct: z.number().nonnegative(),
  installmentsCount: z.number().int().positive(),
});

export const creditContract = c.router({
  grantCredit: {
    method: "POST",
    path: "/credits",
    headers: z.object({ "x-tenant-id": z.string().uuid() }),
    body: grantCreditInput,
    responses: { 201: grantCreditOutput },
  },
});
```

> `tenantId` (header) y `currency` (lo fija el servidor) **no** van en `grantCreditInput`: el contrato refleja exactamente la frontera real del API.

---

## 12. Flujo de un caso de uso: otorgar crédito

> Los **flujos de casos de uso** (otorgar crédito, onboarding KYC por WhatsApp, pagos y conciliación) se documentan en **[DESIGN.md §7](DESIGN.md#7-flujo-principal-whatsapp--solicitud--kyc--pago)** y **[§10](DESIGN.md#10-catálogo-de-casos-de-uso)**. La **estructura de capas** que atraviesan está en §7.

---

## 13. El dominio: dinero y calendario de cuotas

> El **modelo de dominio por contexto** (Money, buildSchedule, cartera, antifraude documental, pagos) vive en **[DESIGN.md §4](DESIGN.md#4-modelo-de-dominio-por-contexto)** y **[§8](DESIGN.md#8-pipeline-antifraude-documental)**. Reglas arquitectónicas asociadas: dinero en enteros (**ADR #6**) y dominio puro/hexagonal (§7, **ADR #4**).

---

## 14. Clientes: app móvil/web (Expo)

`apps/mobile` es **una sola base de código** que corre en **iOS, Android y Web** (Expo SDK 56 + Expo Router + `react-native-web`).

> 📐 **Arquitectura de presentación detallada en [FRONTEND_ARCHITECTURE.md](FRONTEND_ARCHITECTURE.md).** El cliente replica la disciplina de capas/SRP del backend: rutas delgadas (`app/`) → pantallas de feature (`features/*/screens`) → hooks de datos (`features/*/api`, React Query sobre el cliente ts-rest) → **capa `core/`** de infraestructura (cliente API con interceptores, sesión/JWT, errores, i18n, logger, offline) → **design system `@preztiaos/ui`** (presentación pura sobre NativeWind). El dinero se captura en unidad mayor y se convierte a `*_minor` en la frontera; la identidad de tenant/rol se deriva de los claims del JWT (no de input del usuario); las mutaciones de dinero son idempotentes (`Idempotency-Key`) y reintentables vía cola offline; cada petición lleva `X-Correlation-Id`. Existe un **slice vertical de referencia** (Crédito & Cobranza: acceso → lista paginada → cartera → otorgar → abonar → pagos) que los demás *bounded contexts* replican.

```mermaid
flowchart TB
    subgraph apps/mobile
        Router["Expo Router (src/app)"]
        Screen["index.tsx<br/>useMutation + NativeWind"]
        QC["QueryClientProvider"]
        ApiC["lib/api.ts (ts-rest)"]
    end
    Contracts["@preztiaos/contracts"]
    API["apps/api"]

    Router --> Screen
    QC --> Screen
    Screen --> ApiC
    ApiC -.->|"tipos"| Contracts
    ApiC -->|"HTTP"| API
```

**Decisiones del cliente:**

- **Estilos:** NativeWind v4 (Tailwind para RN) → mismas clases en las tres plataformas. Tailwind v3 (lo exige NativeWind v4). `global.css` con directivas `@tailwind` + variables de fuente del template.
- **Data fetching:** TanStack React Query (`QueryClientProvider` en el layout raíz).
- **Cliente tipado:** `initClient(creditContract)`. El `baseUrl` depende de la plataforma:

| Entorno | Host de la API |
|---|---|
| Web / simulador iOS | `http://localhost:3010` |
| **Emulador Android** | `http://10.0.2.2:3010` (localhost = el emulador) |
| Dispositivo físico | IP LAN de la máquina vía `EXPO_PUBLIC_API_URL` |

- **Monorepo + Metro:** `metro.config.js` con `watchFolders` a la raíz y `nodeModulesPaths` (reemplaza al `transpilePackages` de Next). Requiere `node-linker=hoisted` (ver §16).

Arranque:

```bash
pnpm --filter @preztiaos/mobile web      # navegador
pnpm --filter @preztiaos/mobile ios      # simulador iOS
pnpm --filter @preztiaos/mobile android  # emulador Android
```

---

## 15. Infraestructura local

`docker-compose.yml` levanta los tres servicios de respaldo:

```mermaid
flowchart LR
    subgraph docker-compose
        PG[("🐘 postgres:16<br/>preztiaos-pg :5432")]
        R[("🟥 redis:7<br/>preztiaos-redis :6379")]
        M[("🪣 minio<br/>preztiaos-minio :9000/:9001")]
    end
    init["docker/initdb/01-init.sql<br/>(extensiones · rol app · grants)"]
    init -. "solo en volumen vacío" .-> PG
```

| Servicio | Imagen | Puertos | Rol |
|---|---|---|---|
| PostgreSQL | `postgres:16` | 5432 | datos + RLS + `ltree` |
| Redis | `redis:7` | 6379 | colas / cache (futuro) |
| MinIO | `minio/minio` | 9000 (API), 9001 (consola) | documentos KYC |

> ⚠️ **`01-init.sql` solo se ejecuta cuando el volumen `pgdata` está vacío.** Si cambias ese script con datos existentes, debes recrear el volumen (`docker compose down -v`) o aplicarlo a mano con `psql`.

Comandos:

```bash
pnpm db:up        # docker compose up -d
pnpm db:migrate   # drizzle-kit migrate (carga .env de la raíz vía dotenv)
pnpm db:down      # docker compose down
```

---

## 16. Build, tooling y pipeline

- **Gestor:** pnpm 9 (workspaces). **Node ≥ 20** (.nvmrc / engines).
- **Orquestador:** Turborepo ([turbo.json](../turbo.json)).
- **`node-linker=hoisted`** (`.npmrc`): **obligatorio** porque Metro/Expo no resuelve bien los symlinks aislados de pnpm. Al cambiarlo hay que borrar **todos** los `node_modules` (incluidos los anidados) y reinstalar, o quedan bins rotos.

### Grafo de tareas (Turborepo)

```mermaid
flowchart LR
    subgraph "^build (dependencias primero)"
        cfg[config] --> dom[domain]
        dom --> app[application]
        cfg --> con[contracts]
        cfg --> db[db]
    end
    app --> apiB["api: build"]
    con --> apiB
    db --> apiB

    classDef t fill:#eef,stroke:#88a;
    class cfg,dom,app,con,db,apiB t;
```

`turbo.json` declara `build.dependsOn: ["^build"]` → los paquetes se compilan **en orden topológico** y las salidas (`dist/`) se cachean. La API consume `dist/` de los paquetes, por eso **`pnpm build` debe correr antes** de que `apps/api` resuelva los `@preztiaos/*`.

> Las apps (`mobile`) **no** tienen script `build` en el pipeline: Metro empaqueta en tiempo de arranque.

```bash
pnpm build       # turbo run build (cacheado, topológico)
pnpm dev         # api + web + watchers en paralelo
pnpm typecheck
pnpm test
```

---

## 17. Integración continua (CI)

Pipeline propuesto (GitHub Actions) con Postgres efímero como *service*:

```mermaid
flowchart LR
    PR["Pull Request / push main"] --> Inst["pnpm install --frozen-lockfile"]
    Inst --> TC[typecheck]
    TC --> Lint[lint]
    Lint --> Test[test]
    Test --> Build[build]
    Build --> Pass{"✅ status check"}
```

Pasos: `install → typecheck → lint → test → build`, con `DATABASE_URL`/`APP_DATABASE_URL` apuntando al servicio Postgres del runner.

**Protección de rama `main`:** requerir PR, requerir status checks, sin force-push.

> 🔜 Añadir como check obligatorio las **pruebas de aislamiento de tenant** (Testcontainers) — es la red de seguridad de RLS.

---

## 18. Convenciones del proyecto

| Tema | Convención |
|---|---|
| **Scope de paquetes** | `@preztiaos/*` (con “os”). Erratas que han roto el workspace: `prestiaos`, `@preztia`, `cobranza(os)`. |
| **Dinero** | siempre **unidades menores** (centavos) como entero (`*_minor`, `bigint`/`number int`). |
| **Identificadores** | `uuid` con `gen_random_uuid()` / `randomUUID()`. |
| **Multitenancy** | toda tabla de negocio lleva `tenant_id`; toda escritura va por `withTenantTx`. |
| **Validación** | en la frontera HTTP con zod del contrato; el dominio asume datos válidos. |
| **Fechas** | `timestamptz` para auditoría; `date` para fechas de negocio (inicio/fin). |
| **Imports de Node** | explícitos (`node:crypto`), con `@types/node` en el paquete. |
| **Idioma** | dominio y comentarios en español; identificadores de código en inglés. |

---

## 19. Bounded contexts y roadmap

> El **mapa de bounded contexts, su estado de implementación y el roadmap** se documentan en **[DESIGN.md §3](DESIGN.md#3-mapa-de-bounded-contexts-y-estado-de-implementación)** y **[§11](DESIGN.md#11-roadmap-y-pendientes)** (validados contra el código). Las **fronteras** entre contextos son una decisión de arquitectura; los **límites de dependencia** están en §6.

---

## 20. Registro de decisiones (ADR)

Resumen de decisiones tomadas. Cada una puede expandirse a un ADR propio en `docs/adr/` cuando se necesite.

| # | Decisión | Motivo | Estado |
|---|---|---|---|
| 1 | **Monorepo pnpm + Turborepo** | compartir contratos/dominio, builds cacheados | ✅ |
| 2 | **Aislamiento de tenant con RLS `FORCE` + rol `app`** | seguridad que no depende del código de aplicación | ✅ |
| 3 | **Contract-first con ts-rest + zod** | un solo lugar para tipos y validación API↔clientes | ✅ |
| 4 | **Dominio puro (hexagonal)** | testeabilidad, independencia de framework | ✅ |
| 5 | **`ltree` para zonificación** | consultas de subárbol eficientes (GiST) | ✅ |
| 6 | **Dinero en unidades menores (entero)** | evitar errores de coma flotante | ✅ |
| 7 | **Cliente único Expo (iOS/Android/Web)** | máximo reuso; el “cerebro” tipado es agnóstico de plataforma | ✅ |
| 8 | **NativeWind v4 + Tailwind v3** | mismas clases de estilo en las tres plataformas | ✅ |
| 9 | **`node-linker=hoisted`** | requisito de Metro/Expo para resolver el workspace | ✅ |
| 10 | **Drizzle ORM + drizzle-kit** | schema tipado + migraciones; `customType` para `ltree` | ✅ |
| 11 | **Identidad del tenant vía header (esqueleto)** | simplicidad inicial; migrará a JWT/subdominio | 🔄 provisional |
| 12 | **Atributos de calidad como criterio de aceptación** ([§3](#3-atributos-de-calidad-y-estándares-de-código)) | SRP + código limpio/entendible/mantenible y corrección verificable obligatorios en todo algoritmo futuro | ✅ |
| 13 | **Pipeline antifraude documental en 4 etapas** (ver [analisisPlataformas.md](analisisPlataformas.md)): extracción persistida (`document_extraction.file_metadata`) → reglas locales puras (`domain/antifraud`) → APIs libres (Minha Receita, BrasilAPI CEP/DDD) → Serpro opcional; se dispara al completar los documentos y persiste el reporte append-only en `document_validation` | la IA solo extrae/cruza (AIForge-Doc); la autenticidad la da la fuente emisora; fuentes externas caídas degradan a alerta BAJA sin bloquear | ✅ |
| 14 | **Arquitectura de presentación por capas** (rutas → screens → hooks → `core/` → `@preztiaos/ui`), *feature-sliced* ([FRONTEND_ARCHITECTURE.md](FRONTEND_ARCHITECTURE.md)) | mismo SRP/altura de capas que el backend; un slice nuevo replica al de Crédito | ✅ |
| 15 | **Design system propio `@preztiaos/ui`** sobre NativeWind (tokens + primitivos + componentes accesibles) | presentación pura reutilizable y testeable, sin dependencias de UI nuevas | ✅ |
| 16 | **Seguridad de cliente:** tenant/rol desde el **JWT** (no del header), `X-Correlation-Id` por petición e `Idempotency-Key` en dinero | materializa los atributos críticos de §3.7 en el cliente; complementa la deuda 🔴 de §21 | ✅ |
| 17 | **Offline-first con cola de mutaciones persistida** (AsyncStorage) que reusa la clave de idempotencia al reenviar | cobradores de ruta operan sin red sin riesgo de doble abono | ✅ |
| 18 | **Documentación separada en tres** (ARCHITECTURE.md arquitectura · DESIGN.md análisis/diseño · FRONTEND_ARCHITECTURE.md cliente) | el doc de arquitectura mezclaba el *cómo* con el *qué*/estado, que se desactualizaba; separarlos mantiene cada uno enfocado y vivo | ✅ |
| 19 | **Contextos ya construidos reflejados en DESIGN.md** (Conversations/IA, Credit Application+KYC, Antifraude documental, Payments & Banking) | el roadmap los marcaba como *futuro* cuando ya están implementados y cableados | ✅ |
| 20 | **IAM por roles** (`SUPER_ADMIN` · `ADMIN` · `COORDINATOR` · `COLLECTOR`) con dominio puro como fuente única de capacidades (`domain/iam/role`) | autorización verificable, espejada por backend (`requireRole`) y cliente (menús); jerarquía de provisión sin escalada | ✅ |
| 21 | **Plano de control vs plano de datos para el super admin** (conexión `platform` con BYPASSRLS detrás del `SuperAdminGuard`, tabla global `tenant`) | el super admin cruza tenants (CRUD de tenants + provisión de admins) sin relajar RLS en el plano de datos, que sigue 100% con el rol `app` (NOBYPASSRLS) | ✅ |
| 22 | **Entidad canónica `borrower` (Cliente) — Fase 1 de paridad con el legado** ([ROADMAP_PARIDAD_LEGADO.md](ROADMAP_PARIDAD_LEGADO.md)): nuevo bounded context Borrowers (`domain/borrowers`, `application/borrowers`, `apps/api/borrowers`, slice Expo) con cédula/negocio/geo/color/cupo/bloqueo + notas append-only | el `borrower_id` era un uuid suelto sin identidad; el legado gira en torno a "Clientes". La migración 0020 reusa `borrower.id = credit.borrower_id` y hace backfill ANTES de activar RLS para no romper datos ni las referencias existentes | ✅ |
| 23 | **Cuentas (read-model de cartera) + cupo al otorgar — Fase 2**: read-model "Listado de Cuentas"/"Detalle de préstamo" (`domain/credit/portfolio/account`: deuda, cuotas pagas, días de atraso; `apps/api/credit/accounts-query`) y `GrantCreditHandler` con **puerto opcional de política de crédito** (`BorrowerCreditPolicyPort`) que aplica cupo/bloqueo del `borrower` | la lectura de cartera se deriva pura del dominio (verificable); el puerto es opcional para no romper el otorgamiento previo y solo el endpoint manual lo inyecta (cupo + bloqueo + saldo vigente) | ✅ |
| 24 | **Caja / Liquidación — Fase 3**: nuevo bounded context Cash (`domain/cash/{settlement,expense}`, `application/cash`, `apps/api/cash`, slice Expo) — gastos maker-checker, liquidada (cierre de caja encadenado a nivel tenant) y reporte diario; columnas "Sin Liquidar"/"Pago en Fecha" del Listado de Cuentas | el cuadre `caja_actual = caja_anterior + cobrado − prestado − gastos` vive en dominio puro (la caja anterior puede ser negativa: sobregiro real); la liquidada usa **ventana (period_start, period_end]** desde la última, así que un re-cierre es seguro (sin doble conteo) sin necesidad de `Idempotency-Key` | ✅ |
| 25 | **Operaciones — Fase 4**: solicitud de modificación de cliente (maker-checker, `domain/borrowers/change-request` + `change_request`) y "Lista de cobros"/Rutas (read-model que **reusa Zoning + collector**: un COLLECTOR con sus zonas y nº de clientes; sin entidad de ruta nueva) | el cobrador propone, el socio aprueba y los cambios se **aplican al `borrower`** reusando `BorrowerStore` (transición única en dominio); las rutas no requieren tabla nueva (decisión del roadmap) | ✅ |
| 26 | **Geo/Tracking — Fase 5 + `ZodExceptionFilter` global**: bounded context Tracking (`domain/{geo/coordinate,borrowers/position}`, `collector_location`, `apps/api/tracking`) — recorrido GPS del cobrador, "Lugar último registro" y "Posición de Clientes" (deudores por estado: sin préstamos/al día/atraso); filtro global que mapea `ZodError`→400 | la coordenada se valida en dominio (defensa en profundidad); la UI usa `navigator.geolocation` **sin librería de mapas** (mapas/`expo-location` quedan como mejora a autorizar, cero deps nuevas); el `ZodExceptionFilter` evita que la validación de la frontera caiga a 500 en **toda** la app | ✅ |
| 27 | **Segmentación (Fase 6) + Config por tenant (Fase 7)**: listas personalizadas (`borrower_list`/`borrower_list_member`, alta masiva idempotente) y ajustes operativos (`tenant_config.operational_settings` jsonb: recargos, comisión, cupo por defecto, bloqueos) | las listas reusan el listado de clientes como "filtro" (sin motor de filtros nuevo); el cupo por defecto se aplica al crear cliente vía **puerto opcional** `DefaultCreditLimitProvider` en `CreateBorrowerHandler` (no rompe el alta previa); la config se extendió como columna jsonb aditiva sobre `tenant_config` (RLS heredada) | ✅ |
| 28 | **Reporting / CQRS — Fase 8 (cierra el roadmap de paridad)**: read-models de panel (`/reports/dashboard`), resumen de cliente (`/borrowers/:id/summary`) y export CSV (`/reports/accounts-export`) en `apps/api/reporting`, **sin tablas nuevas** (proyectan sobre cartera/pagos/caja/operación) | la lectura va por su propio módulo (CQRS); el export se genera como **CSV en el servidor** (sin librería) y se descarga en web/RN-web vía `core/export/download-csv` (PDF/Excel y `expo-file-system`/`expo-sharing` quedan a autorizar) | ✅ |
| 29 | **Observabilidad transversal: `audit_log` append-only + `Idempotency-Key`** (`apps/api/observability`): dos interceptores globales — `IdempotencyInterceptor` (más externo, cachea el resultado de endpoints `@Idempotent()` por `(tenant, key)`) y `AuditInterceptor` (registra cada mutación con actor/entidad/payload saneado/correlación) | resuelve la deuda 🔴 §21 sin tocar los handlers (interceptores); el orden idempotencia→audit evita auditar reintentos cacheados; `audit_log` con `UPDATE/DELETE` revocados al rol `app` (inmutable); secretos enmascarados antes de persistir | ✅ |
| 30 | **WhatsApp/Solicitudes ligadas a ZONA + scoping por usuario — Fase 9**: `whatsapp_channel` (número→zona); `zone_path` (ltree) estampado en `conversation_message` y `credit_application` al crearse (resuelto por el canal); bandeja de conversaciones (`apps/api/whatsapp`) y revisión de solicitudes scopeadas con `zoneScopePredicate` (ADMIN: todo; COORDINATOR: su subárbol); rechazos en `credit_application_rejection` (histórico + motivo obligatorio) | un número = una zona; el webhook resuelve tenant+zona vía funciones `SECURITY DEFINER` (`resolve_tenant_by_whatsapp_phone` ahora une `whatsapp_channel`+`tenant_config`); las vistas de lectura son ADMIN/COORDINATOR; el scoping por `zone_path <@ scope::ltree` (índices GiST) garantiza que un coordinador solo ve su zona | ✅ |
| 31 | **Topología de producción + landing con "pulso del sector"** ([DEPLOYMENT.md](DEPLOYMENT.md)): `docker-compose.prod.yml` **separado** del compose local; imagen multi-stage de la API (`apps/api/Dockerfile`, Node 22/Debian), **Caddy** como reverse proxy con HTTPS automático (raíz→landing estática, `api.`→NestJS), Postgres/Redis/MinIO **sin puertos al host**, y `migrate` one-shot que reutiliza la imagen de la API. Landing estática (`deploy/landing`) alimentada por un endpoint público `GET /public/news` (`apps/api/src/news`): cron diario que agrega feeds RSS/Atom curados + changelog propio | separa prod de dev sin tocar el flujo local; **cero dependencias nuevas** (cron con `@nestjs/schedule`, `fetch` nativo, parser RSS propio y testeado); el endpoint es público (guards por-controlador) y **no toca el plano de datos** (snapshot en memoria, sin RLS ni PII); resiliente (conserva el último snapshot si un feed cae) | ✅ |
| 32 | **PicPay como tercera entidad de validación + toggles por cuenta** ([PICPAY_PIX.md](PICPAY_PIX.md)): proveedor `PICPAY` en `tenant_bank_account`; webhook `POST /webhooks/picpay/:tenantId` autenticado por el **token estático** del Painel Lojista (timing-safe, cifrado en `bank_credential`); bitácora **`provider_webhook_event`** append-only (TODA notificación queda registrada, idempotente por `(tenant, provider, event_id)`); los PAID se normalizan a `incoming_credit` (**con `end_to_end_id`**) y disparan **conciliación en vivo**; `matchCreditsToClaims` ahora en dos pasadas (E2E primero — I7 —, luego monto único); toggles `verify_payments_enabled`/`balance_check_enabled` por cuenta (panel con switches para PicPay/MP/Inter; PicPay **prendida por defecto** y primera en prioridad de verificación); detalle del pago con **semáforo de validaciones** (`fraud_assessment` expuesta en el contrato); migración 0043 | PicPay no expone saldo RT ni consulta por E2E de transferencias libres → el ground truth entra por **webhook de cobranças** (que sí trae E2E: match determinista, mejor que MP); las confirmaciones pasan SIEMPRE por `confirmWithCredit` (consumo atómico del crédito, sin doble abono — un verificador per-PIX que confirmara sin consumir violaría I1); los toggles permiten elegir con cuál(es) entidades se valida sin desactivar la cuenta | ✅ |
| 33 | **Conciliación de settlement: automática vs. humana (toggle por tenant)** ([PICPAY_PIX.md §4b](PICPAY_PIX.md)): `operationalSettings.autoConfirmSettlement` (**apagado por defecto**). OFF → un match de crédito real **reserva** el crédito (`reserveCreditForReview`: lo consume atómicamente, una reserva por pago) y deja el pago `PENDING_REVIEW` (`fraud_assessment`) SIN abonar; un humano lo hace efectivo con el botón de validación manual, que abona el **monto del crédito reservado**. ON → confirma y abona en la misma transacción. Los pagos de **fraude** comparten esa cola de conciliación manual (override con motivo). `paymentSummary.awaitingManualReview` + banner/badge "Aprobar" en el cliente | invariante de seguridad: con OFF **ningún pago se hace efectivo sin acción humana explícita**; reservar (no dejar el crédito libre) evita que otro comprobante del mismo monto lo tome y hace que la aprobación abone el importe REAL, no el del OCR; reusa el flujo de validación manual ya existente (idempotente: un `VERIFIED` no se revalida) en vez de una cola paralela | ✅ |
| 34 | **Cobro conversacional PIX con monto libre** ([PICPAY_PIX.md §5b](PICPAY_PIX.md)): el cliente EXPRESA por WhatsApp que quiere pagar (dominio puro `detectPaymentIntent`, ES+PT, antes del asistente → no depende de IA) o responde el menú; el sistema abre una sesión (`payment_charge`), y con la elección (una cuota / todo lo vencido / **valor libre, incluso < cuota**) genera la cobrança PicPay al vuelo (`ChargeGateway` → `POST /oauth2/token` + `POST /charge/pix`) y envía el *copia e cola*. La cobrança crea un **comprobante esperado** (pago UNVERIFIED por el monto) para **reusar** la conciliación por settlement + el toggle #33; el webhook marca `payment_charge` PAID. Interceptor `OfferOrCreateChargeHandler` en la cadena de texto tras plan/monto (excluyentes con el cobro por ciclo de vida); migración 0044 | cierra la mitad delantera del ciclo (recordatorio→monto→QR→confirmación) sin inventar un segundo camino de abono: el comprobante esperado entra a la conciliación ya construida; el dominio solo detecta/parsea/redacta (SRP), el gateway PicPay es defensivo (degrada si el proveedor rechaza); sesión única por teléfono (índice parcial), idempotente por wamid | ✅ |
| 35 | **Purga de datos de prueba por tenant (plano de control)** (`apps/api/platform`): endpoint `POST /admin/tenants/:id/purge` bajo `SuperAdminGuard` que borra en UNA transacción `withPlatformTx` (BYPASSRLS) las ~32 tablas **transaccionales** del tenant en orden FK-seguro (`TenantDataPurgeRepository`) y sus objetos en MinIO por prefijo `tenantId/` y `payments/tenantId/` (`MinioTenantFilePurger`), **conservando** tenant, usuarios y configuración (zonas, canales, cuentas, planes, catálogo KYC). Doble candado: rol SUPER_ADMIN + contraseña "quemada" `PLATFORM_PURGE_PASSWORD` verificada en la frontera con `timingSafeEqual` sobre digest SHA-256 (**falla cerrado** si no está configurada). El handler (`PurgeTenantDataHandler`) solo orquesta (dominio-agnóstico); el orden de borrado es detalle de persistencia y vive en la infra | herramienta de **reinicio de pruebas**: dejar el tenant limpio para volver a solicitar créditos/archivos sin recrearlo ni reconfigurarlo. La atomicidad evita estados a medio borrar; el secreto por entorno impide que un token de super admin robado baste; los archivos van fuera de la tx (best-effort, huérfanos sin referencias). NO destinado a producción con datos reales | ✅ |
| 36 | **Landing como portal "pulso financiero" + indicadores de mercado públicos** (`apps/api/src/news` + `deploy/landing`): la landing pasa de página de producto a **centro de noticias financieras** (portada editorial, secciones por tema, cinta de indicadores en vivo, datos curiosos, acceso de suscriptores → `app.<dominio>`). Nuevo endpoint público `GET /public/market` (`MarketService` + normalizadores puros testeados) que agrega **APIs libres sin key**: TRM oficial (datos.gov.co, con histórico para sparkline), divisas (AwesomeAPI), tasas SELIC/CDI/IPCA (SGS del BCB, orden de serie normalizado) y cripto (CoinGecko). `GET /public/news` ahora etiqueta cada titular con su **`topic`** (sección) y balancea la selección por tema; refrescos vía cron: titulares cada 30 min, indicadores cada 15 min (`NEWS_REFRESH_CRON`/`MARKET_REFRESH_CRON`) | mismo diseño resiliente del ADR #31 (cero dependencias nuevas, snapshot en memoria, sin RLS ni PII, cada proveedor falla aislado y se conserva el último dato bueno); agregar en el servidor evita CORS/keys en el cliente y centraliza timeouts; el contenido de terceros siempre atribuido a su fuente | ✅ |
| 37 | **Los webhooks públicos fallan CERRADO + authZ por rol en TODO endpoint del plano de datos** ([SECURITY_AUDIT.md](SECURITY_AUDIT.md)): el webhook de WhatsApp rechaza (403) el evento cuando no puede probar su autenticidad —sin `phone_number_id`, canal desconocido o canal sin App Secret—, igual que ya hacían PicPay y Mercado Pago; y ningún endpoint autenticado se queda solo con `requireTenant` (otorgar crédito → `requireReviewer`; abonar/leer cartera → `DATA_PLANE_ROLES` + alcance de `collector_client` para el COLLECTOR; conciliar → `MANAGER_ROLES`). El saneado del `audit_log` pasa a coincidencia por **subcadena** | "no perder mensajes durante la configuración inicial" convertía el webhook en una puerta abierta a la originación y a los pagos: la disponibilidad de un canal mal configurado no puede costar la integridad del resto. La matriz de permisos del cliente ([authorization.ts](../apps/mobile/src/core/auth/authorization.ts)) ya asumía estas reglas — el servidor era el que no las imponía, así que la autoridad real vivía en la UI. En `audit_log` (append-only) una lista de nombres EXACTOS deja pasar cada campo nuevo, y un secreto filtrado ahí es irreversible | ✅ |
| 38 | **Un documento KYC puede constar de VARIOS archivos + el protocolo se serializa por solicitud** (`credit_application_document_file`, `credit_document_requirement.expected_files`, `CreditApplicationRepository.withActiveApplicationLocked`): el catálogo declara cuántos archivos compone cada documento (2 = "ambos lados"); el agregado lleva `expectedFiles`/`receivedFiles` y solo pasa a `VALIDATED` al reunirlos todos (`RECEIVED` entre medias). Todo el tramo leer-decidir-registrar corre en UNA transacción con `SELECT ... FOR UPDATE` sobre la solicitud, y los intentos fallidos viven en el agregado (`mismatch_attempts`, reiniciado al validar) en vez de contarse sobre el historial de `document_extraction` | pedir "ambos lados" con un solo cupo de archivo hacía que la segunda foto se juzgara contra el documento SIGUIENTE; y como WhatsApp entrega cada foto de un álbum como un webhook independiente, las dos leían el mismo estado y una gastaba un intento sin culpa del solicitante. El cerrojo por solicitud es el mínimo que ordena los mensajes de un mismo remitente sin afectar a los demás; obliga a subir el `max` del pool (`PG_POOL_MAX`) porque los adaptadores anidados abren su propia conexión | ✅ |
| 39 | **Consola de comunicaciones de WhatsApp: los fallos técnicos se PERSISTEN y la cola se puede depurar** (`conversation_failure`, `apps/api/src/whatsapp/conversation-scope.sql.ts`, `domain/conversations/conversation-outcome.ts`): el `catch` del webhook, que hasta ahora solo escribía en el log del proceso, registra además el mensaje que no se pudo atender (canal, teléfono, zona, etapa derivada del tipo, error truncado). Con eso la bandeja clasifica cada conversación en un **desenlace** derivado (`ONLY_INQUIRY` · `TECHNICAL_FAILURE` · `INCOMPLETE` · `PENDING_APPROVAL` · `APPROVED` · `REJECTED`), cuya precedencia vive en el dominio puro (`classifyConversationOutcome`, con pruebas) y se transcribe a un `CASE` en el read model **solo** para poder filtrar y agregar en la BD. Un único CTE (`enrichedConversationsCte`) alimenta listado, estadística y purga, de modo que la limpieza masiva no pueda borrar algo distinto de lo que el operador está viendo. El transcript recupera el `DELETE` para el rol `app` (el `UPDATE` sigue revocado) | un fallo que solo existe en el log del proceso es invisible para la operación: no había forma de distinguir a quien abandonó de quien se quedó a medias porque el sistema falló, que es justamente el caso recuperable. La regla de clasificación es negocio (decide a quién se llama), así que no puede vivir únicamente en SQL. Sobre el borrado: se cede el `DELETE` porque una bandeja que solo crece deja de usarse (y el titular tiene derecho de supresión), pero **no** el `UPDATE` —reescribir un mensaje es lo que falsearía el rastro—, cada depuración queda en `audit_log` (append-only) con actor y filtros, y la conversación que respalda un crédito APROBADO no se borra nunca: es la evidencia de cómo se originó | ✅ |
| 40 | **Canal Telegram junto a WhatsApp, por zona y habilitable por tenant** (`apps/api/src/telegram`, `apps/api/src/messaging`, `domain/conversations/{messaging-channel,telegram-contact,proactive-channel}.ts`, `tenant_config.messaging_channels`, migraciones 0055–0056; plan en [PLAN_TELEGRAM_CANAL.md](PLAN_TELEGRAM_CANAL.md)): Telegram es **otro driver detrás de los mismos puertos** (`OutboundTextSender`, `MediaDownloader`, `TenantResolver`), elegido por el prefijo del `channelId` (`tg:<bot_id>`; WhatsApp sin prefijo, sin migrar datos). **La identidad sigue siendo el teléfono**: un chat no entra al flujo hasta compartir SU contacto con el botón nativo (`contact.user_id === from.id`), así que la misma persona por ambos canales es el mismo solicitante/deudor. Un bot por zona (`telegram_channel`, token cifrado) con webhook por bot en URL opaca + secret token (falla cerrado), registrado solo por la API (`setWebhook`). Los avisos por iniciativa propia usan el **canal alcanzable** (`chooseProactiveChannel`: último usado → guardado → zona según preferencia → heredado) | tablas propias en vez de generalizar `whatsapp_channel` (credenciales heterogéneas, funciones SECURITY DEFINER y datos productivos intactos); `tg:<user_id>` como identidad rompería la unicidad de la solicitud por persona, el cruce con `borrower.phone`, el antifraude por DDD y la bandeja | ✅ |
| 41 | **Liquidación = fotografía sellada del libro de cajas; zona y cobrador sellados en cada asiento; caja de ruta = cuenta del cobrador** (plan en [PLAN_CONTROL_CAMPO_Y_LIQUIDACION.md](PLAN_CONTROL_CAMPO_Y_LIQUIDACION.md); Fase 1: `domain/cash/ledger-attribution.ts`, `domain/credit/portfolio/principal-interest-split.ts`, `api/cash/cash-ledger.ts#attributionFor`, `api/payments/allocation-writer.ts`): la liquidación por período no calcula saldos, agrega `cash_transaction` en `[inicio, fin)`. Cada asiento **sella** `zone_id` (la del crédito/gasto de origen, o la de la caja) y `collector_id` (dueño de la caja de ruta) al postearse, estable ante reasignaciones. Una zona usa las cajas del tenant, las suyas y las de sus ancestros (`canZoneUseBox`, 409 `BOX_NOT_USABLE_BY_ZONE`). El cobro en efectivo postea `PAYMENT_IN` a la caja de ruta de quien cobra (409 `NO_ROUTE_CASH_BOX` sin caja) y el otorgamiento directo debita su caja (`fundingCashBoxId`), como la aprobación. Cada abono persiste su desglose capital/interés proporcional calculado sobre lo acumulado (Σ exacta). **Rendición (Fase 2)** = corte de la caja de ruta (`collector_remittance`, `domain/cash/remittance.ts`): el cobrador declara, el coordinador cuenta y recibe (`TRANSFER` ruta → oficina) y lo no entregado queda como saldo = **deuda arrastrada**, cerrable solo por el ADMIN con `DEBT_CLOSURE` (`PAYROLL` / `WRITE_OFF`). **Orden total por caja**: todo asiento a una caja se inserta bajo su advisory lock y `cash_transaction.created_at` = `clock_timestamp()`, de modo que "posterior al corte" coincide con el orden de los candados (ningún cobro concurrente se pierde) y el corte se compara en SQL (microsegundos) | reintroducir un escalar de caja paralelo fue la causa del retiro de la liquidación en julio; una tabla de deuda separada sería un segundo número que puede divergir; atribuir por caja falla porque las zonas hijas comparten las cajas del padre; recalcular el desglose en la liquidación haría que la foto dependiera de datos mutables; `created_at = now()` (inicio de tx) permitía que un cobro que confirma después del corte quedara fechado antes y se perdiera | ✅ Fases 1–7 (pendiente despliegue) |
| 42 | **Comisión del cobrador: se CAUSA en la foto de la liquidación y se PAGA con un asiento `COMMISSION` del libro** (`domain/cash/commission.ts`, `application/cash/commissions.ts`, `api/commissions/*`, `zone.commission_*`, `cash_transaction.settlement_period_id`): el ADMIN las **enciende o apaga** para todo el tenant (`commissionsEnabled`, apagadas por defecto; apagadas, la foto sella `commission: null` y no causa nada, la configuración por zona se conserva y lo ya causado se sigue pagando); porcentaje (base mil) sobre **una base configurable**: lo cobrado en efectivo en ruta (`PAYMENT_IN` con su `collector_id`), lo rendido (salidas `TRANSFER` de su caja de ruta netas de la base recibida, ≥ 0) o el capital recuperado de esos cobros (desglose sellado de `payment_allocation`). La política vive **por zona con herencia** (la zona más profunda con configuración que contiene la del cobrador; si ninguna, el valor por defecto del tenant) y el ADMIN fija un **tope** en `operational_settings` que manda sobre todas: el coordinador configura su subárbol sin superarlo (409 `COMMISSION_ABOVE_CAP`) y, si el tope baja después, la tasa efectiva se recorta. Al cerrar, la foto sella por cobrador base, tasa, origen y monto (`⌊base × tasa / 1000⌋`) y la utilidad de la zona del cobrador la resta; pagar es un `COMMISSION` OUT desde su caja de ruta (se la queda del efectivo, baja su deuda) o desde una caja de oficina/banco que su zona usa (`assertCanPayCommissionFrom`, misma regla que el gasto), atribuido al cobrador y a su zona, **una sola vez por (liquidación, cobrador)** por índice único parcial (409 `COMMISSION_ALREADY_PAID`, también ante pagos simultáneos). El pago cae en la tesorería del período en que se hace (`COMMISSIONS`), nunca en el resultado: la comisión no se resta dos veces | tabla `commission_payment` paralela (un segundo registro del dinero que puede divergir del libro; el libro ya es la fuente única y el índice único da la idempotencia); columna de beneficiario aparte (`collector_id` ya significa "a quién se atribuye", como el gasto pagado desde la oficina); postear el egreso en el cierre automático (el cron no sabe de qué caja pagar ni si hay saldo); porcentaje único del tenant (las zonas trabajan distinto); comisión sobre los PIX de la cartera (exige resolver la cartera al momento de cada pago y no es trabajo de campo atribuible en el libro) | ✅ (migración pendiente de `db:generate`) |
| 43 | **Bloqueo antifraude del interés: con "Bloquear cambio de interés", el interés de un crédito sale de un plan de pago ACTIVO** (`domain/credit/plan/interest-policy.ts#assertInterestAllowed`, `application/credit/interest-guard.ts`, `operational_settings.{blockInterestChange, adminCustomInterestAllowed}`): toda vía donde una persona escribe los términos —otorgamiento directo (`POST /credits`) y aprobación de una solicitud sin plan negociado— pasa por la misma guarda. Con un plan: debe estar activo (409 `PLAN_INACTIVE`) y el interés debe ser EXACTAMENTE el suyo (409 `INTEREST_LOCKED`, también para el ADMIN: un crédito "del plan X" con otro interés es el engaño más difícil de ver); un plan inexistente es 404. Sin plan ("Personalizado"): solo el ADMIN y solo si la excepción está permitida. Los planes los crea y edita solo el ADMIN, y quien otorga los lee por `GET /payment-plans/active` (ADMIN/COORDINATOR). Con el plan negociado por WhatsApp los términos ya salen del plan (sin guarda adicional). La aprobación manual ahora conserva `paymentPlanId` y la periodicidad elegidos | corregir en silencio el interés al del plan (estados silenciosamente incorrectos; el rechazo explícito dice cuál es el interés); un selector de tres modos en vez de dos interruptores (menos entendible para el ADMIN); bloquear también cuotas y periodicidad (el objetivo es el precio del dinero; se puede extender con la misma guarda) | ✅ |
| 44 | **Pagos registrados después de cobrarlos: la FECHA DEL PAGO puede ser pasada; el LIBRO DE CAJAS no** (`domain/credit/payment/payment-date.ts#resolvePaymentDate`, `api/payments/cash-payment.repository.ts`, `operational_settings.{blockBackdatedPayments, backdateMaxDays}`): `payment.paid_at` (reportes, recibo, cartera) acepta dos formas excluyentes. **Captura offline** (`capturedAt`, la pone la cola del dispositivo = hora en que se encoló el cobro): cualquier rol; si cae fuera de la ventana (más de `backdateMaxDays` días de negocio, antes del último período sellado o en el futuro por el reloj del teléfono) el pago NO se pierde: se registra con la hora actual y se audita el ajuste (`ADJUST payment-date`). **Fecha manual** (`paidOn`): ADMIN siempre, coordinador solo sin el bloqueo, cobrador nunca (403 `BACKDATE_LOCKED`); fuera de la ventana, 409 (`PAYMENT_DATE_IN_FUTURE` / `_TOO_OLD` / `_SEALED`); un día pasado se fecha a mediodía local. Todo pago atrasado va a `audit_log` (`BACKDATE payment`). El asiento `PAYMENT_IN` y el desglose se fechan al registrar: los cortes de rendición y las fotos selladas no cambian (ADR #41). **Modo flexible** (`relaxedPaymentDates`): prioriza recibir el dinero; ignora el límite de días y el período sellado y deja elegir la fecha también al coordinador (el cobrador sigue con la hora de captura); solo mantiene "nunca futuro" | fechar también el asiento del libro (rompe el orden total por candado de la rendición y reescribiría períodos cerrados); rechazar la captura offline fuera de ventana (la cola descarta rechazos: se perdería dinero real); dejar que el cobrador elija la fecha (su caso real ya lo cubre la hora de captura); créditos migrados en esta entrega (necesitan su propio flujo: sin desembolso de caja y con abonos históricos) | ✅ |
| 45 | **Créditos migrados del sistema anterior: deuda en la cartera, fuera del libro de cajas y del resultado del período** (`domain/credit/migration/migrated-credit.ts#planMigratedCredit`, `application/credit/migration/register-migrated-credit.ts`, `api/credit/migrated-credit.repository.ts`, `credit.origin`/`legacy_reference`, `payment.historical`): `POST /credits/migrated` (solo ADMIN, idempotente) carga un crédito con su **fecha de inicio pasada** (el cronograma se calcula desde ella) y sus **abonos históricos** con fecha, repartidos en cascada en orden de fecha por el mismo `allocatePayment` y el mismo escritor de abonos del resto del sistema (el caso de uso genera los ids de las cuotas para calcular el reparto en el dominio). No escribe en el libro de cajas (ni desembolso ni ingresos: ese dinero se movió en el sistema anterior); la liquidación y los reportes diarios excluyen el crédito migrado de "prestado" y sus abonos históricos de "cobrado"/interés; los abonos NUEVOS sobre un migrado cuentan normal. Invariantes: inicio ≤ hoy, abonos entre el inicio y hoy, Σ abonos ≤ total; referencia del sistema anterior única por tenant (409 `LEGACY_REFERENCE_TAKEN`). No aplican el cupo ni el bloqueo del interés (deuda existente con condiciones heredadas); todo va a `audit_log` (`MIGRATE credit`) | reutilizar `POST /credits` con fecha pasada (desembolsaría hoy de una caja un dinero que salió hace meses); registrar los abonos históricos como pagos normales (inflarían la caja de ruta, la rendición y el recaudo del período); un solo "total abonado" en vez de la lista (se pierde en qué fecha se pagó cada cuota) | ✅ |
| 46 | **La zona horaria es de la EMPRESA, no del recordatorio** (`operational_settings.timeZone`, Ajustes → General; `api/tenant-config/tenant-timezone.ts#resolveTenantTimeZone`; `domain/shared/business-time.ts#assertValidTimeZone`): es la única fuente del "hoy" y de los cortes —liquidación, fecha de los pagos, rendición, cartera vencida, recordatorios, cobro por chat y créditos migrados—. Se valida contra el motor (una zona inexistente es 400). Sale de `collection_reminder_settings`, cuya hora de envío ahora se interpreta en la zona de la empresa | dejarla en la pestaña Cobranza (quien la cambiaba pensando en la hora del recordatorio movía los cortes de todo el sistema); una columna propia (el ajuste viaja en el mismo formulario y la misma validación que el resto de la operación, sin migración) | ✅ |
| 47 | **Diccionarios de mensajes al cliente: el idioma de atención es del TENANT y se lee en cada mensaje** (`domain/conversations/i18n/{client-language,client-messages,messages.es,messages.pt-br}.ts`, puerto `ClientLanguageResolver` en `application/conversations/text/ports.ts`, `api/tenant-config/client-language.repository.ts`, `tenant_config.client_language`, `GET/PATCH /tenant-config/client-language`, Ajustes → General): todo texto que el sistema envía al cliente por chat (asistente, solicitud y documentos, ubicación, cobro PIX, saldo/movimientos, recordatorios, comprobantes y conciliación, oferta de plan, crédito registrado, verificación de Telegram) sale de un catálogo tipado `ClientMessages`; cada idioma es un `Record<ClientLanguage, ClientMessages>`, así que un idioma sin todas las claves **no compila** (y una prueba compara las claves y que ningún texto pt-BR quede igual al español). Idiomas: `es` (por defecto, textos históricos sin cambios) y `pt-BR`. El resolver **no cachea**: cambiar el idioma aplica desde el siguiente mensaje, también en conversaciones en curso; sin tenant conocido (p. ej. "sin crédito activo") se resuelve por el canal. La IA recibe el idioma y redacta en él aunque la base de conocimiento esté en otro; los parsers de respuestas del cliente (SÍ/SIM, intención de pago, saldo) aceptan ambos idiomas siempre. Los motivos del antifraude estructural son texto interno en español: en pt-BR no se citan. Contenido escrito por la empresa (títulos de documentos, base de conocimiento) no se traduce: lo redacta el ADMIN | traducir al vuelo con IA (no determinista, costo por mensaje y sin degradación si la IA cae); idioma por cliente/zona (el requisito es por empresa; queda abierto como extensión del resolver); cachear el idioma (rompe el "en tiempo real"); guardarlo en `operational_settings` (el SELECT se guarda al elegirlo, fuera del formulario de la operación) | ✅ |
| 48 | **Dónde entra un abono registrado a mano y cuándo se cierra el crédito** (`domain/cash/receiving-box.ts#{resolveReceivingBox,assertCanReceivePaymentInto}`, `api/payments/cash-payment.repository.ts`, `api/cash/payment-box-router.ts#{loadReceivingBoxTx,postPaymentToReceivingBox}`, `api/payments/allocation-writer.ts#settleCreditTx`, `registerCashPaymentInput.cashBoxId`, `accountDetail.zoneId`): el **cobrador** recibe en SU caja de ruta (no puede elegir otra: 403 `RECEIVING_BOX_NOT_ALLOWED`); **quien no es cobrador** (ADMIN, COORDINATOR) registra lo que el cliente pagó en la oficina o consignó y **elige** la caja de oficina o la cuenta que lo recibe (400 `RECEIVING_BOX_REQUIRED` si no la dice): activa, no de ruta ni Tránsito y usable por la zona del crédito (409 `INVALID_RECEIVING_BOX` / `BOX_NOT_USABLE_BY_ZONE`), en la moneda del crédito. El asiento `PAYMENT_IN` lleva la zona del crédito y ningún cobrador (no entra en rendiciones ni comisiones). Con esto la **fecha manual del ADMIN (ADR #44) es alcanzable** (antes el endpoint exigía una caja de ruta y solo los cobradores la tienen). Además: **toda vía de abono** (efectivo, validación manual, PIX, conciliaciones) deja SETTLED el crédito cuya cartera queda saldada (`creditSettled` del dominio), con evento `credit_settled`; y un pago verificado queda **por el monto acreditado** (el que confirmó el banco o el del crédito real), que es el que se abona y el que entra a la caja — lo leído del comprobante queda como evidencia (`extractedAmountMinor`/`bankAmountMinor` en el evento) | registrar a nombre del cobrador del cliente (meter en su caja de ruta efectivo que no declaró le descuadraría la rendición; su caso real ya lo cubre la captura offline, ADR #44); una caja por defecto de la oficina (el dinero terminaría donde nadie lo eligió); dar caja de ruta a ADMIN/COORDINATOR (mezclaría la tesorería de la oficina con el efectivo de campo y las rendiciones); decidir "saldado" en el repositorio sumando cuotas (regla de negocio fuera del dominio) | ✅ |
| 49 | **Una empresa SUSPENDIDA no opera: login, renovación de sesión y cada petición** (`domain/iam/tenant.ts#{isTenantOperating,assertTenantActive}`, `api/tenancy/tenant-status.ts`, `api/auth/{auth.controller,jwt.guard,session-subject.reader}.ts`; SECURITY_AUDIT #24 y #6): el login responde 403 `TENANT_SUSPENDED` **después** de validar la contraseña (no revela el estado a quien no tiene credenciales); el `refresh` relee al usuario (activo, rol y zonas vigentes; el SUPER_ADMIN por el plano de control) y también exige la empresa activa; el `JwtGuard` corta las sesiones vigentes con 401 `TENANT_SUSPENDED` (la app vuelve al login, que explica el motivo). El estado se lee bajo RLS (el rol `app` solo ve la fila de su tenant; sin migración) y se recuerda 30 s por instancia para no sumar una consulta por petición; el cambio del SUPER_ADMIN invalida la caché local al instante y en otras instancias aplica en ≤ 30 s. Un tenant inexistente tampoco opera (falla cerrado). El webhook de WhatsApp/Telegram no cambia (la suspensión es del acceso de los usuarios) | consultar el estado en cada petición sin caché (una consulta más por request en todo el plano de datos); confiar solo en la expiración del access token (15 min) sin revisar el guard (la suspensión tardaría hasta 30 días: el refresh copiaba los claims); un claim de estado en el JWT (no se puede retirar de tokens ya emitidos) | ✅ |
| 50 | **Fase 0 de usabilidad: la interfaz nunca convierte dinero en silencio, nunca actúa sin avisar y nunca pinta datos de ejemplo** (`packages/ui/src/{format/money.ts#parseMoneyInput, components/money-input.tsx, components/confirm-modal.tsx, feedback/toast.tsx}`, `apps/mobile/src/core/form/zod-error-map.ts`, `core/offline/{queue,use-offline-sync}.ts`, `core/i18n/index.ts#{tf,detectLocale}`; informe en `docs/INFORME_USABILIDAD.md`): (1) todo monto tecleado pasa por `MoneyInput`/`parseMoneyInput`, que lee la convención regional (punto de miles, coma decimal) y devuelve `null` ante texto ambiguo o inválido en vez de 0 o de otro número; el envío queda bloqueado y la persona ve el monto formateado que va a enviar; (2) toda acción irreversible (borrar, sellar arqueo, cerrar período, recibir con faltante, desactivar usuario) pasa por `ConfirmModal` con un resumen de lo que va a pasar, y todo resultado de una mutación se anuncia con `useToast` (`Alert.alert` queda prohibido: en react-native-web es un no-op); (3) la `Idempotency-Key` de un abono la fija la pantalla por intento de formulario y se renueva solo tras éxito, de modo que el segundo toque o el reintento tras timeout deduplican en el servidor; la cola offline se vacía también al volver la app al frente y reporta a la UI lo enviado y lo descartado (nunca en silencio); (4) el panel de inicio no usa `placeholderData` con datos de prueba: esqueletos mientras carga; (5) los mensajes de validación de zod se traducen con un `errorMap` global en español; (6) la interfaz del operador queda fija en `es` hasta que pt-BR esté completo (el idioma de atención al cliente sigue siendo del tenant, ADR #47) | convertir con `Number(texto) \|\| 0` (registra $20 por "20.000" y 0 por un error de tecleo, que el servidor acepta); confirmar con `Alert.alert` (invisible en web); clave de idempotencia por llamada (no protege el reintento humano); autodetectar pt-BR con 10 claves traducidas (interfaz mezclada) | ✅ |
| 51 | **Fase 1 de usabilidad: cobrar es UN gesto y el cobrador ve TODA su cartera del día** (`contracts/collections.ts#{listCollectionToday,collectionTodayItem}`, `api/collections/collection-today.repository.ts`, `api/collections/collector-payment-followup.ts#{afterCollectorCashPaymentTx,recordVisitTx}`, `api/payments/cash-payment.repository.ts#register`, `mobile/features/collections/screens/collection-today-screen.tsx`; `api/tenant-config/tenant-timezone.ts#{businessDayBoundsIn,businessDayBounds}`; `contracts/dashboard.ts#{dashboardToday,dashboardPending}`; `contracts/collectors.ts#updateCollectorClientsInput` + `application/iam/collectors.ts#UpdateCollectorClientsHandler`; `contracts/{accounts,borrowers}.ts#q`; `mobile/core/auth/refresh.ts`, `mobile/core/offline/queue.ts`): (1) read-model `GET /me/collection-today`: todos los créditos ACTIVE de los clientes asignados al cobrador (no solo los en mora, que era la lista de Visitas), con cuota, lo que debe hoy (vencido hasta hoy inclusive), lo cobrado hoy, saldo, parada abierta y estado PENDING / PAID_TODAY / UP_TO_DATE, con búsqueda y paginación en servidor y un resumen (cobrado vs esperado) de toda la cartera; (2) el abono en efectivo registrado por un COBRADOR, en la MISMA transacción, liquida como "pagó" la parada de ruta abierta que tuviera ese crédito (con el monto y el `payment_id`), deja la observación en la bitácora y, si el cliente estaba pendiente de visita por mora (`needsVisit`), registra la visita; no se repite en reintentos idempotentes ni cuando registra la oficina; la liquidación manual de una parada sigue existiendo para "no pagó / promesa / no encontrado"; (3) el "hoy" del servidor es siempre el día de negocio del tenant (`businessDayBoundsIn`, ventana semiabierta `[inicio, inicio del día siguiente)`): reporte diario, panel, listado y detalle de cuentas, filtros de pagos; (4) el panel de inicio trae `today` (cobrado, esperado, vencido, prestado, gastos, efectivo oficina / ruta / banco) y `pending` (solicitudes por aprobar, gastos, rendiciones por recibir, consignaciones por verificar, pagos por confirmar); (5) la cartera del cobrador se ajusta por deltas (`PATCH /collectors/:id/clients {add, remove}`) en vez de reemplazarla con las páginas cargadas; (6) búsqueda unificada `q` (nombre, cédula o teléfono, OR) y filtro `status` en servidor; (7) el cliente renueva la sesión con el refresh token (interceptor 401 con un solo refresco concurrente y renovación proactiva antes de `exp`) y la cola offline conserva las operaciones rechazadas como fallidas visibles (reintentar / descartar) en vez de descartarlas | exigir al cobrador liquidar la parada y marcar la visita aparte del abono (tres gestos y doble registro de dinero); listar solo a los clientes en mora (el cliente al día no tenía camino); reemplazar la cartera con lo cargado; cerrar sesión a los 15 minutos | ✅ |
| 52 | **Fase 2 de usabilidad: modelo mental del dueño, decisión informada y autonomía de la empresa** (`db/schema/app-user.ts#displayName` + migración 0072; `contracts/iam-users.ts#{displayName,updateUserInput.password,changeMyPasswordInput}`; `application/iam/users.ts#{UpdateUserHandler,ChangeOwnPasswordHandler}`, `application/iam/ports.ts#PasswordHasher.verify`; `contracts/credit.ts#{quoteCreditInput,creditQuoteOutput}` + `application/credit/quote-credit.ts`; `contracts/credit-application-review.ts#{applicantName,requestedAmountMinor,zonePath}`; `collectorName/actorName/requesterName/assignedToName/name` en los read-models de dinero; `packages/ui/src/{format/date.ts,components/date-field.tsx,components/field.tsx,format/money.ts#setDefaultMoneyLocale}`; `mobile/core/i18n` (store de idioma reactivo y persistido, pt-BR completo); `mobile/features/dashboard/components/onboarding-checklist.tsx`; `mobile/features/settings/components/settings-dirty-context.tsx`; `mobile/components/data-table.tsx`): (1) la persona tiene **nombre visible** (`display_name`), que sustituye al correo en tableros, liquidación, rendiciones, consignaciones, rutas y cajas; (2) **contraseñas dentro de la empresa**: ADMIN/COORDINATOR restablecen la de los usuarios de su alcance (`PATCH /users/:id {password}`, defensa en profundidad por rol y subárbol) y cada persona cambia la suya (`POST /me/password`, exige la actual verificada con scrypt en tiempo constante; actual incorrecta → 403); las contraseñas nunca llegan a logs ni a `audit_log` (sanitizador por nombre de campo); (3) **cotización del cronograma** (`POST /credits/quote`): la MISMA regla pura del otorgamiento (`buildSchedule` + `scheduleDueDates`) muestra cuota, total, interés y fechas en vivo antes de desembolsar y de aprobar; el otorgamiento empieza en el día de negocio del tenant (igual que la cotización); (4) **un solo detalle de crédito** (`AccountDetailScreen` para `/credit/:id` y `/account/:creditId`, leyenda de colores, fechas legibles) y fechas sin ambigüedad en toda la app (`formatDate/formatShortDate/formatDateTime` con meses en texto; `DateField` con `<input type=date>` en web y máscara + chips en nativo; nunca "MM-DD"); (5) **lenguaje llano** (glosario: Cliente, contraseña, empresa, Entregas de cobradores, Depósitos al banco, Cierre de período, Cerrar visita) con descripción del segmento activo en Dinero; (6) **puesta en marcha guiada**: checklist en Inicio para ADMIN/COORDINATOR (zona, caja con saldo, caja de ruta, plan, equipo, canal) con acceso directo a cada paso; usuarios con zonas por casillas (no paths ltree a mano); planes editables; zonas renombrables; guarda de cambios sin guardar en Ajustes; (7) **idioma del operador conmutable** (Español / Português) con diccionario pt-BR completo, reactivo y persistido, que también fija el locale del dinero y las fechas; `Field` asocia la etiqueta a su control para lectores de pantalla; `DataTable` con primera columna fija, anchos fluidos y totales | exponer solo el correo (los tableros no se leen de un vistazo); dejar la contraseña fuera del alcance de la empresa (una clave olvidada obligaba a borrar la cuenta o escalar a plataforma); otorgar a ciegas sin ver la cuota; dos pantallas distintas del mismo crédito; autodetectar pt-BR con 10 claves | ✅ |
| 53 | **Una sola tesorería y una sola ficha de cliente** (`contracts/cash-boxes.ts#treasuryByClass`, `api/cash/{treasury-by-class,treasury-snapshot}.ts#{sumTreasuryByClass,loadTreasuryByClass}`, usados por `api/dashboard/dashboard-query.repository.ts`, `api/cash/cash-query.repository.ts#getCashDashboard` y `api/reporting/reporting-query.repository.ts`; `contracts/borrowers.ts#getBorrower` + `api/borrowers/borrowers-query.repository.ts#findById`): había cuatro cifras llamadas "caja" calculadas en cuatro sitios (Σ de todas las cajas en Inicio, CASH+BANK en Dinero, CASH+BANK con otra consulta en Operación, y el "caja del día" del reporte). Ahora el reparto por clase es una regla pura única (oficina = CASH sin cobrador, ruta = CASH con cobrador, banco, tránsito; `total` = suma de las cuatro; `disponible` = oficina + banco) leída por una sola función del libro, y los tres read-models exponen el mismo bloque `treasury`; la UI habla con el mismo vocabulario (Liquidez disponible, Efectivo en oficina, Efectivo en ruta, Bancos, En tránsito, Total de la empresa), el panel duplicado de Operación desaparece y el "caja del día" del reporte pasa a llamarse "flujo neto del día". Además `GET /borrowers/:id` permite prellenar un crédito (y abrir la ficha) por identidad real sin pistas en la URL | mantener cuatro consultas con criterios distintos (cifras que no cuadran entre pantallas); buscar al cliente por cédula para prellenar (frágil, expone la cédula en la URL) | ✅ |
| 54 | **La sesión depende de la contraseña con la que nació** (`api/auth/{credential-fingerprint,session-tokens,session-subject.reader,auth.controller}.ts`, `contracts/iam-users.ts#changeMyPassword`, `mobile/core/auth/{refresh-policy,refresh,session,fresh-token}`, `mobile/features/auth/sign-in-error.ts`; SECURITY_AUDIT #25): (1) el refresh token lleva una huella de la credencial (HMAC del hash con `JWT_SECRET`) y `refresh` la compara con la vigente: cambiar o restablecer la contraseña por cualquier vía termina las sesiones abiertas, y un token sin huella se rechaza (al desplegar, todos vuelven a entrar una vez); (2) `POST /me/password` devuelve el par nuevo (200) para que continúe solo quien hizo el cambio; contraseña actual incorrecta → 403 `CURRENT_PASSWORD_MISMATCH`; (3) en el cliente, salir limpia primero el estado en memoria y una renovación cuya sesión ya cambió se descarta (`superseded`), sin resucitar la anterior ni cerrar la nueva; (4) el login explica su propio fallo: 401 = credenciales rechazadas (no "sesión expirada") y token recién emitido ya vencido = reloj del dispositivo adelantado | columna de versión de sesión o lista de revocación por `jti` (migración y escritura en cada login para el mismo efecto); revalidar la contraseña en cada petición (una lectura por request); aceptar tokens sin huella durante la transición (30 días más del agujero) | ✅ |
| 55 | **Calendario de cobro de la empresa: ninguna cuota vence en domingo ni en feriado nacional** (`domain/credit/collection-calendar.ts#{CollectionCalendar,isCollectionDay,nextCollectionDay,brazilNationalHolidays,easterSunday}`, `domain/credit/schedule.ts#scheduleDueDates`, `domain/tenant/operational-settings.ts#{collectionSkipSundays,collectionHolidays,collectionCalendarOf}`; usado al otorgar, cotizar, aprobar, ofrecer/aceptar plan por WhatsApp y migrar; `api/credit/accounts-query.repository.ts#collectedTodayByCredit` y `api/reporting/reporting-query.repository.ts#getBorrowerReport`): (1) dos ajustes operativos del tenant (JSONB, sin migración; por defecto se cobra todos los días, de modo que los cronogramas existentes no cambian): `collectionSkipSundays` y `collectionHolidays` (`NONE` o `BR`); (2) la cuota DIARIA vence el siguiente día de cobro tras la anterior y las demás periodicidades conservan su fecha nominal y solo se corren al siguiente día de cobro; (3) catálogo BR = 8 feriados nacionales fijos + Consciência Negra (20-nov, desde 2024) + Sexta-feira da Paixão (Pascua por Meeus − 2); Carnaval y Corpus Christi son ponto facultativo y no se incluyen; (4) un pago recibido en día sin cobro se registra igual (es dinero real), solo no vence cuota; (5) invariantes probadas: ninguna cuota vence en día sin cobro, fechas estrictamente crecientes, el calendario "todos los días" reproduce el histórico; (6) "cobrado hoy" excluye los abonos históricos de un crédito migrado (`payment.historical`), que antes aparecían como cobrados el día de la carga | tabla de feriados en BD editable por tenant (migración y mantenimiento anual para el mismo resultado); recalcular los cronogramas ya otorgados (cambia condiciones pactadas); dejar que el cobrador "salte" el domingo a mano (la mora aparece al día siguiente) | ✅ |
| 56 | **Anular un crédito mal otorgado: compensar, no borrar** (`domain/credit/cancellation.ts#{assertCreditCancellable,disbursementReversalOf,carriesDebt,normalizeCancelReason}`, `application/credit/cancel-credit.ts#CancelCreditHandler`, `api/credit/{credit-cancellation.repository,credit-debt}.ts`, `POST /credits/:id/cancellation` en `contracts/credit.ts#cancelCredit`; `db/schema/credit.ts#{cancelledAt,cancelledBy,cancelReason,credit_cancellation_chk}`, `db/schema/cash-transaction.ts#{DISBURSEMENT_REVERSAL,cash_tx_credit_idx(credit_id, kind)}`; `api/payments/allocation-writer.ts#loadRepaymentTerms`; `mobile/features/accounts/components/cancel-credit-modal.tsx`; spec Gherkin en `docs/DESIGN.md` §6): (1) solo el ADMIN (`requireAdmin`, permiso `credit:cancel`) y solo un crédito ACTIVE sin abonos ni pagos en curso (VERIFIED, en revisión o cobrança emitida) — 409 `CREDIT_HAS_PAYMENTS` / `CREDIT_ALREADY_CANCELLED` / `CREDIT_NOT_CANCELLABLE`; motivo obligatorio de 10 a 500 caracteres; (2) en UNA transacción: el crédito queda `CANCELLED` con quién/cuándo/por qué, su desembolso vuelve a la MISMA caja con un asiento IN `DISBURSEMENT_REVERSAL` (mismo monto y misma atribución sellada de zona/cobrador; el índice único pasa a `(credit_id, kind)`: un desembolso y a lo sumo un reverso), sus paradas de ruta abiertas se cancelan y queda `CANCEL credit` en `audit_log`; el cronograma y el `DISBURSEMENT` original NO se borran (el rol `app` no puede, y no debe); (3) orden de bloqueos caja → crédito, el mismo de un abono, y la guarda "un anulado no recibe abonos" (409 `CREDIT_CANCELLED`) vive en el punto único de abonos bajo el `FOR UPDATE` del crédito: anular y abonar se serializan, nunca ambos; (4) un anulado no es deuda (`carriesDebt`, predicado SQL único `creditCarriesDebt`/`carriesDebtSql`): fuera de mora del panel, "prestado hoy", reporte diario y por cliente, CSV de cuentas, mapa, créditos nuevos y lo que vencía en la liquidación; el detalle lo muestra con deuda 0, sin cuotas vencidas y con el aviso de quién/cuándo/por qué; la tesorería de la liquidación muestra el desembolso y su reverso en filas separadas (`DISBURSEMENTS_REVERSED`), sin netearlos; (5) "Abrir nuevo crédito" desde un anulado no sugiere el capital ni los términos (se anuló porque estaban mal). Primera aplicación: crédito de R$ 600 que debía ser de R$ 800, corregido a mano en prod el 2026-12-04 (`anular-credito-daniela-20261204`) antes de existir esta función | borrar el crédito, sus cuotas y su asiento (el libro es append-only y la auditoría exige no borrar historial financiero); reverso como `ADJUSTMENT` sin `credit_id` (pierde la traza al crédito y ensucia el "prestado"); `DISBURSEMENT` con `direction = IN` (las sumas por `kind` lo contarían como prestado); borrar las cuotas del anulado para que ninguna consulta lo vea (se pierde el cronograma pactado); permitir al COORDINATOR (devolver dinero a una caja es decisión financiera del dueño) | ✅ |
| 57 | **Barra superior de escritorio: un solo eje, navegación semántica y la empresa a la vista** (`packages/ui/src/tokens#maxAppWidth`, `packages/ui/src/primitives/container.tsx#wide`, `packages/ui/src/components/{action-menu,menu-placement,button#icon}.tsx`; `mobile/components/screen.tsx#wide`, `mobile/app/(app)/(tabs)/_layout.tsx#{desktopGutter,navSemantics}`, `mobile/components/app-shell/{nav-item,user-menu,nav-icon}.tsx`; `contracts/iam-users.ts#getMyProfile` + `api/iam/{users.controller,users-query.repository}.ts#getMyProfile`): (1) **un eje de 1200 px** (`maxAppWidth`, `max-w-app`): el interior de la barra y las pantallas de trabajo bajo ella (tablero, hubs, listados) comparten ancho, así el logo y el título de cada pantalla arrancan en la misma vertical; los formularios y detalles siguen en 880 px (en Ajustes, título y pestañas en el eje y el formulario a 880 alineado a la izquierda); como los Tabs headless solo registran un `TabList` hijo directo de `Tabs`, la barra se alinea con un margen lateral calculado, no con un contenedor; (2) **semántica**: en web la barra es `<nav aria-label>` de enlaces y el actual lleva `aria-current="page"`; en nativo, `tablist`/`tab` + `selected`; (3) **estados inconfundibles**: activo = texto e ícono de marca + barra inferior de 2 px (≥3:1), hover = fondo gris y texto más oscuro, foco = anillo; íconos de 18 px y zona táctil de toda la altura de la barra (64 px); (4) **cuenta**: avatar + nombre de la EMPRESA + ▾ desde `xl` (avatar + ▾ entre `lg` y `xl`); el nombre sale de `GET /me/profile` (`requireTenant` + `requireRole` de roles del tenant; usuario y empresa tomados del JWT, lecturas bajo RLS, sin email ni otra PII); (5) **jerarquía de acciones de pantalla**: una primaria, secundarias con ícono y las ocasionales bajo "Más" (`ActionMenu`, que se abre sin salirse de la ventana: `placeMenu`, con pruebas de sus invariantes) | contenido a 880 y barra a todo el ancho (dos ejes: el logo y el título quedaban a 260 px de distancia en 1400 px); envolver la barra en un contenedor centrado (los Tabs headless dejan de registrar las pestañas); `role="tab"` en web (sin `tablist` ni `aria-selected`, el lector no anunciaba la pestaña activa); exponer el nombre de la empresa en el JWT (cambiarlo exigiría reemitir sesiones); cinco botones sueltos en la cabecera de Cartera (desbordaban la columna en pt-BR) | ✅ |
| 58 | **Recordatorios de cobro: ventana de 24 h de WhatsApp y envío asistido desde el WhatsApp propio** (`domain/conversations/service-window.ts#{isFreeFormWindowOpen,WHATSAPP_SERVICE_WINDOW_MS}`, `application/credit/collection/{reminder-readiness,assisted-reminders,run-tenant-collection-reminders}.ts`, `api/collections/{due-credits,assisted-reminders}.repository.ts`, `contracts/collections.ts#{listAssistedReminders,recordAssistedReminder,OUTSIDE_SERVICE_WINDOW}`, `mobile/features/collections/{screens/assisted-reminders-screen,whatsapp-chat-link}.tsx`): (1) WhatsApp Cloud API solo entrega texto libre dentro de las 24 h siguientes al último mensaje del cliente a ESE número; fuera de ella Meta acepta la petición y la rechaza después (131047 en el webhook de estados, que no se procesa), así que el recordatorio "salía" y nunca llegaba. Ahora `reminderReadiness` es la única definición de "enviable" (nada por cobrar → sin PIX → sin canal → fuera de la ventana) y el envío manual y el automático omiten con `OUTSIDE_SERVICE_WINDOW` ANTES de reservar el día; Telegram no tiene ventana. El último mensaje se toma del canal ELEGIDO: si el cliente escribió por última vez a otro canal, la ventana se trata como cerrada. La corrida del cron cuenta los omitidos por motivo (`skippedByReason`, invariante total = enviados + Σ motivos) y los registra en el log; (2) **envío asistido**: `GET /collections/assisted-reminders` lista los créditos con cuota a hoy del ALCANCE del operador (cobrador: su cartera `collector_client`; coordinador: su subárbol; ADMIN: todo; `requireTenant` + `requireRole`), pendientes primero y paginada, con el MISMO texto del número oficial (`buildCollectionReminderMessage`, idioma de atención del tenant) y el motivo por el que el oficial no puede enviarlo; la app abre `wa.me/<teléfono>?text=…` en el mismo gesto del toque (los navegadores bloquean ventanas tras un await) y `POST /credits/:id/assisted-reminder` audita `SEND collection-reminder` con `trigger: ASSISTED` y el actor, y reserva la misma idempotencia diaria (un recordatorio por crédito y día, venga de donde venga; un crédito ajeno → 404); "ya enviado hoy" se lee de `audit_log` desde la medianoche del día de negocio del tenant (no de la clave de idempotencia, que se consume antes de enviar). Lo auditado es que se ABRIÓ el chat: el servidor no puede saber si la persona pulsó Enviar. Accesos: Clientes → Mis cobros (cobrador) y Cartera → Más (ADMIN/COORDINATOR) | robot sobre WhatsApp Web (prohibido por los términos de WhatsApp, riesgo de bloqueo del número que recibe los comprobantes, el número BR está en Cloud API y no puede abrirse en Web, sesión con acceso total guardada en el servidor, paquetes nuevos); seguir enviando texto libre fuera de la ventana (falla en silencio); plantillas como única vía (dependen de la aprobación de Meta y de su política para cobranza); marcar "enviado hoy" con la clave de idempotencia (un envío que falló aparecería como hecho) | ✅ |
| 59 | **Recordatorio de cobro con Pix copia e cola propio, y conciliación que dice por qué no revisó** (`domain/credit/payment/pix-copy-paste.ts#{buildPixCopyPaste,crc16Ccitt}`, `domain/credit/collection/collection-reminder.ts#{buildCollectionReminder,reminderAsSingleText}`, `application/credit/collection/send-collection-reminder.ts`, `db/schema/tenant-config.ts#CollectionReminderSettings.{pixReceiverName,pixReceiverCity}`, `contracts/tenant-config.ts#{PIX_RECEIVER_NAME_MAX,PIX_RECEIVER_CITY_MAX}`, `api/collections/due-credits.repository.ts#loadCollectionContext`; `application/credit/payment/reconcile-pending-payments.ts#ReconciliationSummary.{verificationAccounts,bankUnavailable}`, `contracts/payments.ts#reconcileOutput`): (1) la empresa cobra en una cuenta de PERSONA (PicPay PF, sin cobranças por API ni webhook de empresa): el recordatorio suma un BR Code ESTÁTICO del Banco Central armado en dominio puro (EMV TLV + CRC16-CCITT-FALSE, verificado contra el ejemplo del manual BR Code) con la llave, el titular (≤25), la ciudad (≤15, sin tildes) y la cuota del día; solo en BRL y solo si la empresa configuró titular y ciudad (Ajustes → Cobranza); sin ellos el mensaje queda como antes; la llave sigue en el texto como respaldo; (2) el número oficial envía el código en un mensaje APARTE (los bancos rechazan el código si arrastra texto) y audita una vez; el envío asistido por `wa.me` admite un solo mensaje, así que lleva el código al final tras una línea en blanco; (3) el pago sigue confirmándose con la foto del comprobante: un Pix estático no avisa a Preztia; (4) el resumen de "Conciliar pagos pendientes" informa cuántas cuentas con validación de pagos consultó (0 → aviso, en lugar de ceros iguales a "nada pendiente") y cuántos pendientes lo siguen porque no hubo banco consultable (`unavailable`: sin verificador, como PicPay por diseño, o banco caído), invariante `bankUnavailable ≤ stillPending` | cobrança dinámica de PicPay por API (exige la cuenta de empresa, aún no abierta); link `picpay.me` de la cuenta personal (no se pudo confirmar que admita el monto en la URL y solo sirve a usuarios de PicPay); página de pago propia con token (ruta pública y pantalla nueva para el mismo resultado); un paquete de npm para el BR Code (regla de cero dependencias nuevas; el formato cabe en ~100 líneas probadas) | ✅ |
| 60 | **Recordatorios con plantillas aprobadas de WhatsApp y avisos de "no entregado"** (`domain/credit/collection/collection-reminder-template.ts#{collectionReminderTemplate,hasCollectionReminderTemplate}`, `application/credit/collection/reminder-readiness.ts` (`delivery: FREE_FORM | TEMPLATE`), `application/conversations/text/ports.ts#OutboundTemplateSender`, `api/messaging/{whatsapp-template-sender,delivery-failure.log}.ts`, `api/conversations/{whatsapp-message.mapper#toDeliveryFailures,whatsapp-webhook.controller}.ts`, `api/collections/{due-credits,assisted-reminders,due-tenants}.repository.ts`, `contracts/collections.ts#{remindedVia,deliveryFailure,delivery}`): (1) Meta aprobó (2026-12-04, Utilidad, pt_BR, parámetros posicionales) `lembrete_parcela` {nombre, cuota de hoy, llave} y `lembrete_parcela_atraso` {nombre, total, atraso, llave}; el dominio guarda la copia EXACTA del cuerpo (para el transcript) y arma los parámetros limpios (sin saltos ni espacios repetidos, nunca vacíos; 0 ≤ atraso ≤ total). `reminderReadiness` decide la vía: ventana de 24 h abierta (o Telegram) → texto libre con el Pix copia e cola aparte; cerrada → plantilla si el idioma de atención tiene plantillas aprobadas; si no, `OUTSIDE_SERVICE_WINDOW` como en el ADR #58. La plantilla no lleva el Pix copia e cola: Meta no admite un mensaje libre hasta que el cliente responda. (2) El read model separa `arrears_minor` (vencido antes de hoy) del total; el texto libre usa la misma redacción que la plantilla de atraso ("el saldo pendiente… incluye X de cuotas anteriores"). (3) El adaptador de plantillas falla cerrado (sin token, canal no WhatsApp o respuesta no-2xx → lanza; timeout de 15 s) y devuelve el wamid, que queda en el `audit_log` del envío (`delivery`, `messageId`). (4) El webhook procesa los avisos `failed` de `statuses` (validación aparte y tolerante, después de verificar la firma, sin guardar el teléfono) como `FAIL whatsapp-delivery` en `audit_log`; el read model cruza el wamid del último recordatorio del día y, si falló, el cliente vuelve a "pendiente" con el motivo de Meta en Enviar recordatorios (`deliveryFailure`), con `remindedVia` OFFICIAL/ASSISTED para los entregados. (5) El cron no envía en días sin cobro del calendario de la empresa (ADR #55: domingos y/o feriados), y su log cuenta enviados por vía y omitidos por motivo. Las otras 4 plantillas aprobadas (`pagamento_confirmado`, `credito_quitado`, `credito_registrado`, `atualizacao_solicitacao`) aún no se usan: sus avisos siguen como texto libre | poner el BR Code como parámetro "chave" (engaña al cliente y Meta limita el largo); reintentar la plantilla fallida en la misma corrida (repetiría el rechazo; el asistido la cubre); marcar "no entregado" en la clave de idempotencia (se consume antes de enviar y no distingue el resultado); enviar recordatorios en domingos/feriados sin cobro (solo hablarían de atrasos contra el calendario configurado) | ✅ |

---

## 21. Deuda técnica y riesgos

> 🔴 = **crítico**: bloqueante para producción por tocar dinero o aislamiento de tenants (ver [§3.7](#37-atributos-de-calidad-del-sistema--ilities)).

> **Hallazgos de seguridad abiertos:** el inventario vivo (severidad, estado, remediación) está en
> [SECURITY_AUDIT.md](SECURITY_AUDIT.md). Los ítems de esta tabla no lo duplican; solo se listan
> aquí los que además son deuda arquitectónica.

| Ítem | Detalle | Acción sugerida |
|---|---|---|
| 🔴 **RLS faltante en `credit_document_requirement`** (aislamiento, [§8](#8-multitenancy-y-seguridad-rls)) | 44 de 45 tablas llevan `ENABLE`+`FORCE`; esta lleva `tenant_id` pero **ninguna política** (SECURITY_AUDIT #4) | migración con el bloque `ENABLE/FORCE/POLICY` estándar — o `DROP` si `required_document_catalog` ya la reemplazó |
| 🔴 **Sesión no revocable** (seguridad, [§3.7](#37-atributos-de-calidad-del-sistema--ilities)) | `refresh` reemite copiando rol/zonas del token viejo sin releer `app_user`: desactivar un usuario no surte efecto en 30 días (SECURITY_AUDIT #6) | releer el usuario (activo+rol+zonas) al refrescar; `jti` + revocación después |
| **Sin rate limiting** (disponibilidad) | `/auth/login` admite fuerza bruta ilimitada; `scrypt` hace cada intento costoso de servir (SECURITY_AUDIT #8) | `@nestjs/throttler` (dependencia a autorizar) o `rate_limit` en el Caddyfile |
| **Placeholders en el repo de crédito** | [credit.repository.ts](../apps/api/src/credit/credit.repository.ts) usa `borrowerId = zoneId = id` y valores fijos (`interestPct: 200`, fechas hardcodeadas) | propagar el `GrantCreditCommand` completo hasta el insert |
| ⚠️ **Identidad de tenant por header** (seguridad, [§3.7](#37-atributos-de-calidad-del-sistema--ilities)) | ✅ mitigado: el `JwtGuard` exige `x-tenant-id == claim.tenantId` (header no spoofable en endpoints autenticados) y los slices IAM aplican `requireRole`/`SuperAdminGuard` (403). **Falta** que el `tenantMiddleware` derive el tenant directamente del JWT (hoy lo toma del header ya verificado por el guard) | derivar el `tenantId` del **JWT** en el middleware y responder 401 si falta; mantener el header solo detrás de un flag de pruebas |
| ✅ **Idempotencia de dinero por HTTP** (confiabilidad, [§3.7](#37-atributos-de-calidad-del-sistema--ilities)) | **RESUELTO** (ADR #29): tabla `idempotency_key` (única por `(tenant, key)`) + `IdempotencyInterceptor` global sobre endpoints `@Idempotent()` (otorgar crédito, cerrar liquidada, gasto); registrar abono ya dedup por `payment.idempotency_key`; webhooks por `wamid`, PIX por `end_to_end_id` | — (mejora futura: TTL/expiración de claves) |
| ✅ **Audit log global** (auditabilidad, [§3.7](#37-atributos-de-calidad-del-sistema--ilities)) | **RESUELTO** (ADR #29): `audit_log` append-only (`tenant_id`, actor, acción, entidad, payload saneado, `correlation_id`) escrito por `AuditInterceptor` global en cada mutación del plano de datos; `UPDATE/DELETE` revocados al rol `app`; siguen las bitácoras por contexto (`*_event`) | — (mejora futura: diff antes/después por entidad) |
| **Semántica de `interestPct`** | el dominio lo trata como *base-mil* (200=20%), el nombre sugiere % simple | renombrar a `interestBaseThousand` o normalizar en la frontera |
| **`tx: any` en `withTenantTx`** | se pierde el tipado de Drizzle dentro de la transacción | tipar con el tipo de transacción de Drizzle |
| **RLS por tabla manual** | cada tabla nueva debe repetir el bloque `ENABLE/FORCE/POLICY` | helper SQL o generador para no olvidarlo |
| **Pruebas de aislamiento ausentes** | no hay test automatizado que verifique RLS | Testcontainers como status check obligatorio |
| **Nombre raíz del workspace** | el `name` raíz fue `prestiaos`; ya corregido a `preztiaos` | vigilar erratas de scope en nuevos paquetes |

---

## 22. Glosario

| Término | Definición |
|---|---|
| **Tenant** | empresa/operador aislado dentro de la misma instancia. |
| **RLS** | Row-Level Security: filtrado de filas a nivel de PostgreSQL por política. |
| **`FORCE ROW LEVEL SECURITY`** | aplica RLS incluso al dueño de la tabla. |
| **Puerto / Adaptador** | interfaz que define una necesidad (puerto) y su implementación concreta (adaptador). |
| **Contrato** | definición ts-rest+zod de un endpoint: método, ruta, headers, body, respuestas. |
| **Unidad menor (minor unit)** | el importe en su subdivisión entera (centavos). |
| **`ltree`** | tipo de PostgreSQL para rutas jerárquicas (árbol de zonas). |
| **Read model** | proyección optimizada para lectura (CQRS), para dashboards/reportes. |
| **Slice vertical** | funcionalidad que atraviesa todas las capas de punta a punta. |

---

> **Cómo mantener este documento:** ante cada decisión relevante, añade una fila en [§20 ADR](#20-registro-de-decisiones-adr), actualiza el diagrama afectado y, si cambia el alcance, ajusta [§19 roadmap](#19-bounded-contexts-y-roadmap). Mantén la fecha de “última actualización” del encabezado.

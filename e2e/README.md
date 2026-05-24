# Vialix — Pruebas E2E con Maestro

> **Equipo:** Contreras · Sandoval · Tornero — UABC 6to Semestre  
> **Framework:** [Maestro](https://maestro.mobile.dev/) — YAML over real app  
> **Target:** Expo Go en emulador Android / dispositivo físico

---

## ¿Qué son las pruebas E2E?

Las pruebas End-to-End (de extremo a extremo) **simulan a un usuario real** interactuando con la app:
tocan botones, llenan formularios y navegan entre pantallas — sin ningún mock.

| Tipo | Mocks | Ejecuta en |
|------|-------|-----------|
| Unitaria | DB + módulos | Node (Jest) |
| Integración | Solo DB | Node (Jest + Supertest) |
| **E2E** | **Ninguno** | **Emulador / dispositivo real** |

---

## Flujos cubiertos

| ID | Pantalla | Descripción | Prioridad |
|----|----------|-------------|-----------|
| E2E-01 | Onboarding | Pantalla de permisos GPS visible y botón funcional | CRÍTICA |
| E2E-02 | Login | Error visible con credenciales incorrectas | CRÍTICA |
| E2E-03 | Mapa | Reportar bache manualmente desde el mapa | ALTA |
| E2E-04 | Mapa | Marcadores de baches aparecen en pantalla | ALTA |

---

## Instalación de Maestro

### Windows (recomendado: PowerShell como Administrador)

```powershell
# Opción 1 — Chocolatey
choco install maestro

# Opción 2 — Descarga directa
iwr https://get.maestro.mobile.dev -useb | iex
```

### Verificar instalación

```powershell
maestro --version
# Debería mostrar: maestro x.x.x
```

---

## Preparar el entorno

### 1. Iniciar el emulador Android
Desde Android Studio → **Device Manager** → ▶ Play en tu AVD

O desde la terminal:
```powershell
# Listar emuladores disponibles
emulator -list-avds

# Iniciar un emulador
emulator -avd NombreDetuAVD
```

### 2. Instalar Expo Go en el emulador
```powershell
# Con adb (Android Debug Bridge)
adb install ruta\a\expo-go.apk

# O directamente desde Google Play en el emulador
```

### 3. Iniciar la app en modo Expo Go
```powershell
# En la carpeta raíz del proyecto
cd C:\Users\Usuario\Documents\ASPHALT
npx expo start --android
```

Espera hasta que la app esté corriendo en el emulador.

---

## Ejecutar los flows E2E

```powershell
# Ejecutar un flow individual
maestro test e2e\flows\01_onboarding.yaml

# Ejecutar todos los flows en secuencia
maestro test e2e\flows\

# Con reporte detallado
maestro test e2e\flows\ --format junit --output e2e\reports\
```

---

## Qué debes ver al ejecutar

```
✅ E2E-01 — Onboarding GPS
   ✓ La pantalla de permisos se muestra al abrir la app
   ✓ El botón "Permitir" está visible
   ✓ Al presionar el botón navega a la pantalla del mapa

✅ E2E-02 — Login Error
   ✓ La pantalla de login muestra campos de email y contraseña
   ✓ Con credenciales incorrectas aparece mensaje de error
   ✓ El botón está deshabilitado mientras carga

✅ E2E-03 — Reporte Bache
   ✓ El mapa se muestra correctamente
   ✓ El botón de reporte es accesible
   ✓ El formulario de reporte aparece al presionar
   ✓ Confirmar el reporte cierra el formulario

✅ E2E-04 — Marcadores en Mapa
   ✓ El mapa carga sin error
   ✓ Los marcadores de baches son visibles
```

---

## Estructura de archivos

```
e2e/
├── README.md               ← Este archivo
├── flows/
│   ├── 01_onboarding.yaml  ← Permisos GPS
│   ├── 02_login_error.yaml ← Login con error
│   ├── 03_report_bache.yaml← Reporte manual
│   └── 04_mapa_marcadores.yaml ← Verificar marcadores
└── reports/                ← Generados tras ejecutar
```

---

## Troubleshooting

| Problema | Solución |
|----------|----------|
| `No connected devices found` | Verifica que el emulador esté corriendo: `adb devices` |
| `Element not found: testID` | Asegúrate de que la app esté en primer plano y cargada |
| `Timeout waiting for element` | Aumenta el timeout con `- waitForAnimationToEnd` antes del assert |
| Flow falla en pantalla de permisos | En algunos emuladores los permisos del SO tapan la app; acepta el permiso del sistema primero |

---

> **Nota sobre appId:** El `appId` en los flows YAML usa `host.exp.exponent` que es el bundle ID de Expo Go.  
> Si build con `eas build`, actualiza el `appId` al de la app nativa: `com.vialix.app`

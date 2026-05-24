/**
 * jest.setup.js — UI Tests setup para Vialix
 *
 * Expo SDK 54/55: runtime.native.ts instala lazy getters para varios globals
 * (TextDecoder, URL, structuredClone, __ExpoImportMetaRegistry, etc.).
 * Estos getters intentan cargar módulos con dynamic import() que no existe
 * en el entorno Jest/CommonJS → ReferenceError.
 *
 * Solución: verificar qué propiedades son getters (configurable) y
 * reemplazarlas con valores reales de Node.js (o stubs), SIN disparar el getter.
 */

const { TextDecoder: NodeTextDecoder, TextEncoder: NodeTextEncoder } = require('util');
const nodeURL = require('url');

/**
 * Reemplaza un lazy getter expuesto por expo SIN dispararlo.
 * Sólo actúa si la propiedad:
 *   (a) tiene un getter (propiedad lazy), y
 *   (b) es configurable: true  (expo usa configurable: true para sus lazy props).
 */
function stubLazyGlobal(name, value) {
  const descriptor = Object.getOwnPropertyDescriptor(global, name);
  // Si no hay descriptor O es un getter configurable → sobreescribir
  if (!descriptor || ('get' in descriptor && descriptor.configurable !== false)) {
    try {
      Object.defineProperty(global, name, {
        value,
        writable    : true,
        configurable: true,
        enumerable  : false,
      });
    } catch (_) { /* no-op si no es configurable */ }
  }
}

// ── Stubs para cada lazy global que instala expo/src/winter/runtime.native.ts ─

// 1. __ExpoImportMetaRegistry  (ImportMetaRegistry.ts → getBundleUrl → falla)
stubLazyGlobal('__ExpoImportMetaRegistry', { url: 'file:///vialix-test-bundle.js' });

// 2. structuredClone  (@ungap/structured-clone usa dynamic import → falla)
//    Node.js 17+ ya tiene structuredClone built-in; si no, polyfill JSON.
const nativeStructuredClone =
  typeof globalThis.structuredClone === 'function'
    ? globalThis.structuredClone          // Node 17+
    : (v) => JSON.parse(JSON.stringify(v)); // fallback
stubLazyGlobal('structuredClone', nativeStructuredClone);

// 3. TextDecoder / TextDecoderStream / TextEncoderStream
stubLazyGlobal('TextDecoder', NodeTextDecoder);
stubLazyGlobal('TextEncoder', NodeTextEncoder);
stubLazyGlobal('TextDecoderStream', NodeTextDecoder);  // stub aceptable
stubLazyGlobal('TextEncoderStream', NodeTextEncoder);  // stub aceptable

// 4. URL / URLSearchParams  (ya disponibles en Node.js 18+ globalmente)
stubLazyGlobal('URL',             nodeURL.URL             ?? (typeof URL !== 'undefined' ? URL : undefined));
stubLazyGlobal('URLSearchParams', nodeURL.URLSearchParams  ?? (typeof URLSearchParams !== 'undefined' ? URLSearchParams : undefined));

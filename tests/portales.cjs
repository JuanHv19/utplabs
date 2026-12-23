// Prueba de la lógica local sin red ni DOM gráfico. Ejecutar con Node.js.
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const assert = require('node:assert/strict');

function storage() {
  const data = new Map();
  return { getItem: k => data.get(k) ?? null, setItem: (k,v) => data.set(k, String(v)),
    removeItem: k => data.delete(k), clear: () => data.clear() };
}
const casos = [
  ['alumno', 'U99000000'],
  ['coordinador', 'C0001'],
  ['supervisor', 'E0001'],
  ['admin', 'A0001'],
  ['sae', 'S0001'],
  ['automatizacion', 'A0001']
];
for (const [portal, codigo] of casos) {
  const ctx = vm.createContext({
    localStorage: storage(), sessionStorage: storage(), console, crypto: require("node:crypto").webcrypto,
    document: { addEventListener() {}, querySelector: () => null },
    setInterval() {}, addEventListener() {}, dispatchEvent() {}, CustomEvent: class {},
    location: { protocol:'http:', hostname: 'localhost', pathname: '/' + portal + '/' }
  });
  ctx.window = ctx;
  for (const script of ['datos', 'ui']) {
    const file = path.resolve(__dirname, '../comun', script + '.js');
    vm.runInContext(fs.readFileSync(file, 'utf8'), ctx, {filename: script+'.js'});
  }
  const clave = ctx.UTPLabsDatos.usuarios.find(u => u.codigo === codigo).clave;
  const login = ctx.UI.autenticar(portal, codigo, clave);
  assert.equal(login.ok, true, portal + ': ' + login.mensaje);
  console.log('Acceso de demostración correcto · ' + portal);
}

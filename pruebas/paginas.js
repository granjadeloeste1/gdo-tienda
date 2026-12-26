// Revisa que el código de todas las páginas se pueda leer (un error de tipeo deja la página en blanco).
// Uso: node pruebas/paginas.js
const fs = require('fs'), path = require('path'), vm = require('vm');
const raiz = path.join(__dirname, '..');
let mal = 0, n = 0;
const probar = (nombre, codigo) => { n++; try { new vm.Script(codigo); } catch (e) { mal++; console.log(`::error::${nombre}: ${e.message}`); } };
for (const f of fs.readdirSync(raiz)) {
  const p = path.join(raiz, f);
  if (f.endsWith('.js')) probar(f, fs.readFileSync(p, 'utf8'));
  if (!f.endsWith('.html')) continue;
  for (const m of fs.readFileSync(p, 'utf8').matchAll(/<script(?![^>]*\bsrc=)([^>]*)>([\s\S]*?)<\/script>/gi)) {
    if (!/json|module/.test(m[1])) probar(f, m[2]);
    else if (/json/.test(m[1])) { n++; try { JSON.parse(m[2]); } catch (e) { mal++; console.log(`::error::${f} (datos): ${e.message}`); } }
  }
}
console.log(`${n} bloques revisados, ${mal} con error`);
process.exit(mal ? 1 : 0);

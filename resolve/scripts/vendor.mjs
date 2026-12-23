// Copia as bibliotecas de terceiros para public/vendor (servidas pelo próprio app,
// sem CDN: funciona offline e não depende de outro domínio).
import { cpSync, mkdirSync } from 'node:fs';

mkdirSync('public/vendor/leaflet/images', { recursive: true });
cpSync('node_modules/htm/preact/standalone.module.js', 'public/vendor/preact-htm.js');
cpSync('node_modules/leaflet/dist/leaflet.js', 'public/vendor/leaflet/leaflet.js');
cpSync('node_modules/leaflet/dist/leaflet.css', 'public/vendor/leaflet/leaflet.css');
cpSync('node_modules/leaflet/dist/images', 'public/vendor/leaflet/images', { recursive: true });
cpSync('node_modules/leaflet/LICENSE', 'public/vendor/leaflet/LICENSE');
cpSync('node_modules/htm/LICENSE', 'public/vendor/LICENSE-htm');
// O pacote standalone do htm inclui o Preact (licença MIT). A licença dele fica em
// public/vendor/LICENSE-preact, copiada do pacote oficial "preact" no npm.
console.log('Bibliotecas copiadas para public/vendor.');

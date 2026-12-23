// Mapa interativo (Leaflet + OpenStreetMap). Toque no mapa ou arraste o pino para escolher o ponto.
import { html, useEffect, useRef } from '../vendor/preact-htm.js';

const BRASIL = { lat: -14.235, lng: -51.925 };
const ICONE_PINO = () =>
  window.L.divIcon({ className: '', html: '<div class="pino"></div>', iconSize: [26, 26], iconAnchor: [13, 26] });
const ICONE_PRO = () =>
  window.L.divIcon({ className: '', html: '<div class="pino pro"></div>', iconSize: [18, 18], iconAnchor: [9, 9] });

export function Mapa({ marcador, aoEscolher, extras = [], raioKm, foco, baixo = false, zoom = 15 }) {
  const div = useRef(null);
  const mapa = useRef(null);
  const pino = useRef(null);
  const camada = useRef(null);
  const circulo = useRef(null);
  const cb = useRef(aoEscolher);
  cb.current = aoEscolher;

  useEffect(() => {
    const L = window.L;
    if (!L || !div.current) return undefined;
    const c = marcador || BRASIL;
    const m = L.map(div.current, { zoomControl: true }).setView([c.lat, c.lng], marcador ? zoom : 4);
    L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', {
      maxZoom: 19,
      attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>',
    }).addTo(m);
    m.on('click', (e) => cb.current && cb.current({ lat: e.latlng.lat, lng: e.latlng.lng }));
    camada.current = L.layerGroup().addTo(m);
    mapa.current = m;
    const t = setTimeout(() => m.invalidateSize(), 60);
    return () => {
      clearTimeout(t);
      mapa.current = null;
      pino.current = null;
      circulo.current = null;
      camada.current = null;
      // O Leaflet termina a animação de zoom 250 ms depois de começar. Remover o mapa
      // antes disso gera erro ("_leaflet_pos"), então a remoção espera a animação acabar.
      setTimeout(() => m.remove(), 300);
    };
  }, []);

  useEffect(() => {
    const L = window.L;
    const m = mapa.current;
    if (!L || !m) return;
    if (marcador) {
      if (!pino.current) {
        pino.current = L.marker([marcador.lat, marcador.lng], { draggable: !!cb.current, icon: ICONE_PINO(), keyboard: false }).addTo(m);
        pino.current.on('dragend', () => {
          const p = pino.current.getLatLng();
          if (cb.current) cb.current({ lat: p.lat, lng: p.lng });
        });
      } else {
        pino.current.setLatLng([marcador.lat, marcador.lng]);
      }
      if (!m.getBounds().contains([marcador.lat, marcador.lng])) m.setView([marcador.lat, marcador.lng], Math.max(m.getZoom(), 14));
    } else if (pino.current) {
      pino.current.remove();
      pino.current = null;
    }
  }, [marcador ? marcador.lat : null, marcador ? marcador.lng : null]);

  useEffect(() => {
    const m = mapa.current;
    if (m && foco) m.setView([foco.lat, foco.lng], foco.zoom || 16);
  }, [foco ? foco.t : null]);

  useEffect(() => {
    const L = window.L;
    const m = mapa.current;
    if (!L || !m) return;
    if (circulo.current) {
      circulo.current.remove();
      circulo.current = null;
    }
    if (marcador && raioKm) {
      circulo.current = L.circle([marcador.lat, marcador.lng], {
        radius: raioKm * 1000,
        color: '#0b7a5f',
        weight: 1,
        fillOpacity: 0.05,
        interactive: false,
      }).addTo(m);
      m.fitBounds(circulo.current.getBounds(), { padding: [8, 8] });
    }
  }, [raioKm, marcador ? marcador.lat : null, marcador ? marcador.lng : null]);

  useEffect(() => {
    const L = window.L;
    if (!L || !camada.current) return;
    camada.current.clearLayers();
    for (const e of extras) {
      if (e.lat === null || e.lat === undefined) continue;
      L.marker([e.lat, e.lng], { icon: ICONE_PRO(), interactive: false, keyboard: false }).addTo(camada.current);
    }
  }, [JSON.stringify(extras)]);

  if (!window.L) {
    return html`<div class=${`mapa${baixo ? ' baixo' : ''} vazio`}>Mapa indisponível agora. Use o GPS e preencha o endereço.</div>`;
  }
  return html`<div class=${`mapa${baixo ? ' baixo' : ''}`} ref=${div} data-testid="mapa"></div>`;
}

export function obterGPS() {
  return new Promise((resolve, reject) => {
    if (!navigator.geolocation) {
      reject(new Error('Este aparelho não oferece localização por GPS. Toque no mapa para escolher o ponto.'));
      return;
    }
    navigator.geolocation.getCurrentPosition(
      (p) => resolve({ lat: p.coords.latitude, lng: p.coords.longitude, precisao: p.coords.accuracy }),
      (e) => {
        const msg =
          e.code === 1
            ? 'Permissão de localização negada. Libere nas configurações ou toque no mapa para escolher o ponto.'
            : 'Não foi possível obter a localização agora. Toque no mapa para escolher o ponto.';
        reject(new Error(msg));
      },
      { enableHighAccuracy: true, timeout: 15000, maximumAge: 30000 },
    );
  });
}

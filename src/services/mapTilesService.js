export const OSM_TILE_LAYER_URL = 'https://tile.openstreetmap.org/{z}/{x}/{y}.png';
export const OSM_TILE_ATTRIBUTION = '&copy; OpenStreetMap contributors';
export const MAP_WEBVIEW_USER_AGENT = 'Frotix/1.0.0 (+https://github.com/santos-rdd/frotix)';
export const LEAFLET_CSS_URL = 'https://unpkg.com/leaflet@1.9.4/dist/leaflet.css';
export const LEAFLET_JS_URL = 'https://unpkg.com/leaflet@1.9.4/dist/leaflet.js';
export const LEAFLET_CSS_FALLBACK_URL = 'https://cdn.jsdelivr.net/npm/leaflet@1.9.4/dist/leaflet.css';
export const LEAFLET_JS_FALLBACK_URL = 'https://cdn.jsdelivr.net/npm/leaflet@1.9.4/dist/leaflet.js';

export const LEAFLET_RESOURCES_HTML = `
  <link
    rel="stylesheet"
    href="${LEAFLET_CSS_URL}"
    onerror="this.onerror=null;this.href='${LEAFLET_CSS_FALLBACK_URL}';this.onerror=function(){window.__frotixLeafletCssUnavailable=true;window.reportarStatusMapa?.('leaflet_indisponivel')}"
  />
  <script
    src="${LEAFLET_JS_URL}"
    onerror="this.onerror=null;this.src='${LEAFLET_JS_FALLBACK_URL}';this.onerror=function(){window.__frotixLeafletJsUnavailable=true;window.reportarStatusMapa?.('leaflet_indisponivel')}"
  ></script>
`;

export const SCRIPT_CONFIGURAR_CAMADA_TILES = `
      const camadaTiles = L.tileLayer(${JSON.stringify(OSM_TILE_LAYER_URL)}, {
        maxZoom: 19,
        attribution: ${JSON.stringify(OSM_TILE_ATTRIBUTION)}
      });
      let tilesCarregados = 0;
      let tilesFalhos = 0;
      let tentativasRecuperacao = 0;
      camadaTiles.on('loading', () => {
        tilesCarregados = 0;
        tilesFalhos = 0;
      });
      camadaTiles.on('tileload', () => {
        tilesCarregados += 1;
      });
      camadaTiles.on('tileerror', () => {
        tilesFalhos += 1;
      });
      camadaTiles.on('load', () => {
        if (tilesCarregados > 0) {
          tentativasRecuperacao = 0;
          reportar('tiles_disponiveis');
          return;
        }
        if (tilesFalhos > 0 && tentativasRecuperacao < 1) {
          tentativasRecuperacao += 1;
          setTimeout(() => camadaTiles.redraw(), 3000);
          return;
        }
        reportar('tiles_indisponiveis');
      });
      camadaTiles.addTo(mapa);
`;

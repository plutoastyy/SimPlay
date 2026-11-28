(() => {
  'use strict';

  const games = {
    ets2: {
      center: [12, 50], zoom: 4,
      parallels: [37, 65], origin: [15, 50], scale: [.0001729241463, -.000171570875],
    },
    ats: {
      center: [-106, 38], zoom: 4,
      parallels: [33, 45], origin: [-96, 39], scale: [.000176689948, -.00017706234],
    },
  };
  const radius = 6370997;
  const metresPerDegree = radius * Math.PI / 180;
  const converters = {};

  function project(game, x, z) {
    const { parallels, origin, scale } = games[game];
    if (game === 'ets2') {
      // The UK uses a 3:4 scale relative to the mainland. Match the tiles' sector boundary.
      const sectorX = Math.floor(x / 4000);
      const sectorZ = Math.floor(z / 4000);
      const uk = sectorX <= -8 && sectorZ >= -14 && sectorZ <= -2 && !(sectorX === -8 && sectorZ === -2);
      x -= 16660;
      z -= 4150;
      if (uk) {
        x = (x - 15550) * .75;
        z = (z - 2750) * .75;
      }
    }
    const [lat1, lat2] = parallels;
    const [lon, lat] = origin;
    converters[game] ||= proj4(`+proj=lcc +R=${radius} +lat_1=${lat1} +lat_2=${lat2} +lat_0=${lat} +lon_0=${lon}`);
    return converters[game].inverse([x * scale[0] * metresPerDegree, z * scale[1] * metresPerDegree]);
  }

  function truckPose(game, { x, z, heading }) {
    const point = project(game, x, z);
    const angle = heading * 2 * Math.PI;
    const ahead = project(game, x - Math.sin(angle) * 10, z - Math.cos(angle) * 10);
    const dx = (ahead[0] - point[0]) * Math.cos(point[1] * Math.PI / 180);
    const dy = ahead[1] - point[1];
    return { point, bearing: Math.atan2(dx, dy) * 180 / Math.PI };
  }

  function archive(name) {
    return 'pmtiles://' + new URL('maps/' + name + '.pmtiles', location.href).href;
  }

  function mapStyle(game) {
    const road = ['all', ['==', ['get', 'type'], 'road'],
      ['!=', ['get', 'hidden'], true], ['!=', ['get', 'secret'], true],
      ['!=', ['get', 'roadType'], 'train']];
    const width = ['interpolate', ['exponential', 1.45], ['zoom'], 4, .75, 10, 2.5, 14, 14, 17, 56];
    const lineLayout = { 'line-cap': 'round', 'line-join': 'round' };
    const gameLayer = { source: 'game', 'source-layer': game };
    return {
      version: 8,
      sources: {
        world: { type: 'vector', url: archive('world') },
        game: { type: 'vector', url: archive(game) },
      },
      layers: [
        { id: 'land', type: 'background', paint: { 'background-color': '#202827' } },
        { id: 'water', type: 'fill', source: 'world', 'source-layer': 'water',
          paint: { 'fill-color': '#171f27' } },
        { id: 'states', type: 'line', source: 'world', 'source-layer': 'states',
          paint: { 'line-color': '#46534e', 'line-width': .75 } },
        { id: 'countries', type: 'line', source: 'world', 'source-layer': 'countries',
          paint: { 'line-color': '#5b6961', 'line-width': .85 } },
        { id: 'areas', type: 'fill', ...gameLayer, minzoom: 8,
          filter: ['in', ['get', 'type'], ['literal', ['mapArea', 'prefab']]],
          paint: { 'fill-color': '#394842', 'fill-opacity': .72 } },
        { id: 'road-edge', type: 'line', ...gameLayer, filter: road, layout: lineLayout,
          paint: { 'line-color': '#252824',
            'line-width': ['interpolate', ['exponential', 1.45], ['zoom'], 4, 2.25, 10, 4, 14, 15.5, 17, 57.5] } },
        { id: 'roads', type: 'line', ...gameLayer, filter: road, layout: lineLayout,
          paint: {
            'line-color': ['match', ['get', 'roadType'], 'freeway', '#c9ab6b', 'divided', '#9caca2', '#71857c'],
            'line-width': width,
          } },
        { id: 'cities', type: 'symbol', ...gameLayer,
          filter: ['==', ['get', 'type'], 'city'],
          layout: {
            'text-field': ['get', 'name'],
            'text-font': ['Segoe UI', 'sans-serif'],
            'text-size': ['interpolate', ['linear'], ['zoom'], 4, 11, 10, 14],
            'text-max-width': 9,
          },
          paint: { 'text-color': '#e0e8e3', 'text-halo-color': '#222a27', 'text-halo-width': 1.2 } },
      ],
    };
  }

  window.createGameMap = () => {
    const element = document.querySelector('#gameMap');
    const empty = document.querySelector('#mapEmpty');
    const emptyMessage = empty.querySelector('strong');
    const select = document.querySelector('#mapGame');
    const tools = document.querySelector('#mapTools');
    const attribution = document.querySelector('#mapAttribution');
    const status = document.querySelector('#mapPositionStatus');
    const followButton = document.querySelector('#mapFollow');
    let map, marker, protocol;
    let visible = false;
    const preferenceKey = 'simplay_map_game';
    let preference = 'auto';
    try {
      const saved = localStorage.getItem(preferenceKey);
      if (Object.hasOwn(games, saved)) preference = saved;
    } catch (_) {}
    select.value = preference;
    let detectedGame = null;
    let selectedGame = preference === 'auto' ? 'ets2' : preference;
    let liveGame = null;
    let pose = null;
    let positionKey = '';
    let appliedPose = null;
    let following = false;
    let ready = false;
    let pendingLoad = null;

    function syncPosition() {
      const located = Boolean(pose && liveGame === selectedGame);
      followButton.disabled = !located;
      followButton.setAttribute('aria-pressed', String(located && following));
      status.textContent = !detectedGame && !liveGame ? '游戏未连接'
        : liveGame && liveGame !== selectedGame ? '当前地图与游戏不同' : '等待车辆位置';
      status.hidden = !ready || located;
      if (!map) return;
      if (!located) {
        marker?.remove();
        marker = null;
        appliedPose = null;
        return;
      }
      if (!visible || !ready || appliedPose === pose) return;

      if (!marker) {
        const pointer = document.createElement('div');
        pointer.className = 'map-truck';
        pointer.setAttribute('aria-label', '卡车位置与朝向');
        marker = new maplibregl.Marker({ element: pointer, rotationAlignment: 'map' });
        marker.setLngLat(pose.point).addTo(map);
      }
      marker.setLngLat(pose.point).setRotation(pose.bearing);
      if (following) map.jumpTo({ center: pose.point });
      appliedPose = pose;
    }

    async function loadGame() {
      if (!visible || map || pendingLoad) return;
      empty.hidden = false;
      emptyMessage.textContent = '正在加载游戏地图';
      if (!window.maplibregl || !window.pmtiles || !window.proj4 || location.protocol === 'file:') {
        emptyMessage.textContent = '请通过 SimPlay 打开离线地图';
        return;
      }
      const game = selectedGame;
      const load = Symbol();
      pendingLoad = load;
      try {
        if (!protocol) {
          protocol = new pmtiles.Protocol();
          maplibregl.addProtocol('pmtiles', protocol.tile);
        }
        await Promise.all([game, 'world'].map(async (name) => {
          const response = await fetch(archive(name).slice('pmtiles://'.length), { method: 'HEAD' });
          if (!response.ok) throw new Error(name);
        }));
        if (pendingLoad !== load || !visible) return;
        const { center, zoom } = games[game];
        const centered = following && pose && liveGame === game;
        const current = new maplibregl.Map({
          container: element,
          style: mapStyle(game),
          center: centered ? pose.point : center,
          zoom: centered ? 10 : zoom,
          minZoom: 2, maxZoom: 17,
          renderWorldCopies: false,
          dragRotate: false, pitchWithRotate: false, touchPitch: false,
          attributionControl: false, maxPitch: 0,
        });
        map = current;
        current.touchZoomRotate.disableRotation();
        current.on('dragstart', () => {
          following = false;
          syncPosition();
        });
        current.once('load', () => {
          if (map !== current) return;
          ready = true;
          empty.hidden = true;
          tools.hidden = attribution.hidden = false;
          syncPosition();
        });
        current.on('error', () => {
          if (map !== current || ready) return;
          emptyMessage.textContent = '离线地图未能加载';
        });
      } catch (_) {
        if (pendingLoad === load) emptyMessage.textContent = '离线地图未安装或无法读取';
      } finally {
        if (pendingLoad === load) pendingLoad = null;
      }
    }

    function choose(game) {
      if (game === selectedGame) return;
      selectedGame = game;
      pendingLoad = null;
      marker?.remove();
      marker = null;
      appliedPose = null;
      map?.remove();
      map = null;
      ready = false;
      tools.hidden = attribution.hidden = status.hidden = true;
      loadGame();
    }

    select.addEventListener('change', () => {
      preference = select.value;
      try { localStorage.setItem(preferenceKey, preference); } catch (_) {}
      choose(preference === 'auto' ? detectedGame || selectedGame : preference);
      syncPosition();
    });
    document.querySelector('#mapZoomIn').addEventListener('click', () => map?.zoomIn());
    document.querySelector('#mapZoomOut').addEventListener('click', () => map?.zoomOut());
    followButton.addEventListener('click', () => {
      if (!pose || !ready || liveGame !== selectedGame) return;
      following = true;
      map.jumpTo({ center: pose.point, zoom: Math.max(map.getZoom(), 10) });
      syncPosition();
    });
    const resize = new ResizeObserver(() => {
      if (visible) map?.resize();
    });
    resize.observe(element);

    return {
      show(show) {
        visible = show;
        if (!visible) return;
        loadGame();
        map?.resize();
        syncPosition();
      },
      update(data) {
        const recognized = Object.hasOwn(games, data?.game) ? data.game : null;
        const processGame = Object.hasOwn(games, data?.running_game) ? data.running_game : null;
        const game = recognized && ['connected', 'paused'].includes(data.status) ? recognized : null;
        const position = game && data.position;
        const usable = position && [position.x, position.z, position.heading].every(Number.isFinite);
        const key = usable ? [game, position.x, position.z, position.heading].join('/') : '';
        const newGame = game && game !== liveGame;
        const firstFix = Boolean(usable && !pose);
        liveGame = game;
        detectedGame = recognized || processGame;
        if (key !== positionKey) {
          positionKey = key;
          pose = usable && window.proj4 ? truckPose(game, position) : null;
        }
        if (newGame) following = true;
        if (preference === 'auto' && detectedGame) choose(detectedGame);
        if (firstFix && pose && following && map && ready && game === selectedGame) {
          map.jumpTo({ center: pose.point, zoom: Math.max(map.getZoom(), 10) });
        }
        syncPosition();
      },
    };
  };
})();

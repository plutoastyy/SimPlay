(() => {
  'use strict';

  const games = {
    ets2: {
      center: [12, 50], zoom: 4.4,
      parallels: [37, 65], origin: [15, 50], scale: [.0001729241463, -.000171570875],
    },
    ats: {
      center: [-106, 38], zoom: 4.2,
      parallels: [33, 45], origin: [-96, 39], scale: [.000176689948, -.00017706234],
    },
  };

  const themes = {
    simplay: {
      land: '#1c2322',
      water: '#121a22',
      states: '#3b4843',
      countries: '#56665f',
      areaRoad: '#2f3c38',
      areaLight: '#3a4842',
      areaDark: '#252f2c',
      areaGreen: '#23342a',
      roadCasing: '#131918',
      freeway: '#d8b36a',
      divided: '#9eb1a6',
      local: '#6b7f75',
      rail: '#4c5e56',
      ferry: '#56b8cc',
      train: '#79a8be',
      route: '#3fd4ff',
      routeCasing: '#0b2d3c',
      routeGlow: 'rgba(63, 212, 255, 0.30)',
      countryText: '#6f8279',
      cityText: '#e4ede8',
      cityCapitalText: '#f5fbf7',
      textHalo: '#161e1c',
      companyText: '#b5c8be',
      exitText: '#dce8e1',
      poiStroke: '#121917',
    },
    midnight: {
      land: '#141922',
      water: '#0c121c',
      states: '#2b3546',
      countries: '#425168',
      areaRoad: '#222b38',
      areaLight: '#2b3646',
      areaDark: '#1b222d',
      areaGreen: '#192b27',
      roadCasing: '#0c1017',
      freeway: '#f0b354',
      divided: '#8ca2bd',
      local: '#5a6c83',
      rail: '#3d4a5e',
      ferry: '#4cc3e8',
      train: '#7ba6e0',
      route: '#49c8ff',
      routeCasing: '#0a2238',
      routeGlow: 'rgba(73, 200, 255, 0.34)',
      countryText: '#5c6f8a',
      cityText: '#e3ecf6',
      cityCapitalText: '#ffffff',
      textHalo: '#0e131b',
      companyText: '#9bb0c9',
      exitText: '#dbe8f7',
      poiStroke: '#0d121a',
    },
    daylight: {
      land: '#eaede8',
      water: '#bdd7e8',
      states: '#c1cbc3',
      countries: '#97a59b',
      areaRoad: '#d6ddd7',
      areaLight: '#dfe5df',
      areaDark: '#c5cdc6',
      areaGreen: '#cde2cd',
      roadCasing: '#b4beb6',
      freeway: '#e59a3c',
      divided: '#f2c96d',
      local: '#ffffff',
      rail: '#93a197',
      ferry: '#2b82a8',
      train: '#4f7399',
      route: '#1580f0',
      routeCasing: '#ffffff',
      routeGlow: 'rgba(21, 128, 240, 0.22)',
      countryText: '#76867c',
      cityText: '#242e28',
      cityCapitalText: '#101713',
      textHalo: '#f4f7f3',
      companyText: '#49584f',
      exitText: '#1f4d36',
      poiStroke: '#f5f7f5',
    },
  };

  const radius = 6370997;
  const metresPerDegree = radius * Math.PI / 180;
  const converters = {};
  const NAV_PITCH = 46;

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

  function normalizeAngle(deg) {
    return ((deg % 360) + 360) % 360;
  }

  function angleDelta(from, to) {
    return ((to - from + 540) % 360) - 180;
  }

  function truckPose(game, { x, z, heading }) {
    const point = project(game, x, z);
    const angle = heading * 2 * Math.PI;
    const ahead = project(game, x - Math.sin(angle) * 10, z - Math.cos(angle) * 10);
    const dx = (ahead[0] - point[0]) * Math.cos(point[1] * Math.PI / 180);
    const dy = ahead[1] - point[1];
    return { point, bearing: normalizeAngle(Math.atan2(dx, dy) * 180 / Math.PI) };
  }

  function speedTargetZoom(speedKmh) {
    // ETS2/ATS worlds are 1:19 scale: z11.6 frames city streets/POIs cleanly, z10.1 gives highway lookahead.
    const v = Number.isFinite(speedKmh) ? Math.max(0, Math.min(110, speedKmh)) : 60;
    if (v <= 35) return 11.6;
    if (v >= 95) return 10.1;
    return 11.6 - ((v - 35) / 60) * 1.5;
  }

  function archive(name) {
    return 'pmtiles://' + new URL('maps/' + name + '.pmtiles', location.href).href;
  }

  function createPoiIcon(bg, ring, drawGlyph) {
    const size = 36;
    const canvas = document.createElement('canvas');
    canvas.width = canvas.height = size;
    const ctx = canvas.getContext('2d');
    const c = size / 2;
    ctx.beginPath();
    ctx.arc(c, c, 14.5, 0, Math.PI * 2);
    ctx.fillStyle = bg;
    ctx.fill();
    ctx.lineWidth = 2.5;
    ctx.strokeStyle = ring;
    ctx.stroke();
    ctx.fillStyle = '#ffffff';
    ctx.strokeStyle = '#ffffff';
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    drawGlyph(ctx, c);
    return ctx.getImageData(0, 0, size, size);
  }

  function registerMapIcons(map, themeName) {
    const ring = (themes[themeName] || themes.simplay).poiStroke;
    const defs = {
      gas_ico: ['#e59d34', (ctx) => {
        ctx.fillRect(12, 12, 8.5, 12);
        ctx.fillStyle = '#e59d34';
        ctx.fillRect(14, 14, 4.5, 4);
        ctx.fillStyle = '#ffffff';
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.moveTo(20.5, 14.5);
        ctx.lineTo(23.5, 17);
        ctx.lineTo(23.5, 22);
        ctx.arc(22, 22, 1.5, 0, Math.PI);
        ctx.stroke();
      }],
      parking_ico: ['#4192e0', (ctx) => {
        ctx.font = '700 17px "Segoe UI", sans-serif';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText('P', 18.5, 19);
      }],
      service_ico: ['#df6549', (ctx) => {
        ctx.lineWidth = 2.8;
        ctx.beginPath();
        ctx.moveTo(13, 23);
        ctx.lineTo(21, 15);
        ctx.stroke();
        ctx.beginPath();
        ctx.arc(21.5, 14.5, 4, 0.7, Math.PI * 1.9);
        ctx.stroke();
      }],
      dealer_ico: ['#3eb87a', (ctx) => {
        ctx.fillRect(11, 14, 10, 7);
        ctx.fillRect(21, 16, 4.5, 5);
        ctx.beginPath();
        ctx.arc(14, 22.5, 2.2, 0, Math.PI * 2);
        ctx.arc(22.5, 22.5, 2.2, 0, Math.PI * 2);
        ctx.fill();
      }],
      garage_large_ico: ['#45bd95', (ctx) => {
        ctx.beginPath();
        ctx.moveTo(18, 11);
        ctx.lineTo(25.5, 17);
        ctx.lineTo(23.5, 17);
        ctx.lineTo(23.5, 24);
        ctx.lineTo(12.5, 24);
        ctx.lineTo(12.5, 17);
        ctx.lineTo(10.5, 17);
        ctx.closePath();
        ctx.fill();
        ctx.fillStyle = '#45bd95';
        ctx.fillRect(15.5, 19, 5, 5);
      }],
      recruitment_ico: ['#8d6ee0', (ctx) => {
        ctx.beginPath();
        ctx.arc(18, 14, 3.3, 0, Math.PI * 2);
        ctx.fill();
        ctx.beginPath();
        ctx.arc(18, 24.5, 6, Math.PI, 0);
        ctx.fill();
      }],
      weigh_station_ico: ['#c09348', (ctx) => {
        ctx.lineWidth = 2.2;
        ctx.beginPath();
        ctx.moveTo(11.5, 15.5);
        ctx.lineTo(24.5, 15.5);
        ctx.moveTo(18, 12.5);
        ctx.lineTo(18, 23.5);
        ctx.moveTo(13.5, 23.5);
        ctx.lineTo(22.5, 23.5);
        ctx.stroke();
      }],
      port_overlay: ['#33abc2', (ctx) => {
        ctx.lineWidth = 2.2;
        ctx.beginPath();
        ctx.arc(18, 13, 2, 0, Math.PI * 2);
        ctx.moveTo(18, 15);
        ctx.lineTo(18, 23.5);
        ctx.moveTo(14, 17.5);
        ctx.lineTo(22, 17.5);
        ctx.stroke();
        ctx.beginPath();
        ctx.arc(18, 19.5, 5, 0.25 * Math.PI, 0.75 * Math.PI);
        ctx.stroke();
      }],
      train_ico: ['#5293c4', (ctx) => {
        ctx.fillRect(13, 11.5, 10, 10);
        ctx.fillStyle = '#5293c4';
        ctx.fillRect(15, 13.5, 6, 3.8);
        ctx.fillStyle = '#ffffff';
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.moveTo(14.5, 22);
        ctx.lineTo(12.5, 25);
        ctx.moveTo(21.5, 22);
        ctx.lineTo(23.5, 25);
        ctx.stroke();
      }],
      viewpoint: ['#68b375', (ctx) => {
        ctx.lineWidth = 2.1;
        ctx.beginPath();
        ctx.ellipse(18, 18, 6.5, 4, 0, 0, Math.PI * 2);
        ctx.stroke();
        ctx.beginPath();
        ctx.arc(18, 18, 2.1, 0, Math.PI * 2);
        ctx.fill();
      }],
      photo_sight_captured: ['#c99e4d', (ctx) => {
        ctx.fillRect(11.5, 14.5, 13, 8.5);
        ctx.fillRect(15, 12.2, 6, 2.5);
        ctx.fillStyle = '#c99e4d';
        ctx.beginPath();
        ctx.arc(18, 18.8, 2.6, 0, Math.PI * 2);
        ctx.fill();
      }],
      railcrossing: ['#d99b32', (ctx) => {
        ctx.lineWidth = 2.6;
        ctx.beginPath();
        ctx.moveTo(13, 13);
        ctx.lineTo(23, 23);
        ctx.moveTo(23, 13);
        ctx.lineTo(13, 23);
        ctx.stroke();
      }],
      roadwork: ['#dc6a38', (ctx) => {
        ctx.lineWidth = 2.4;
        ctx.beginPath();
        ctx.moveTo(18, 11.5);
        ctx.lineTo(24.5, 23);
        ctx.lineTo(11.5, 23);
        ctx.closePath();
        ctx.stroke();
        ctx.beginPath();
        ctx.arc(18, 20.4, 1.3, 0, Math.PI * 2);
        ctx.fill();
      }],
    };
    for (const [id, [bg, draw]] of Object.entries(defs)) {
      if (map.hasImage(id)) map.removeImage(id);
      map.addImage(id, createPoiIcon(bg, ring, draw), { pixelRatio: 2 });
    }
    // High-contrast GPS destination pin (2x DPR canvas)
    const pinW = 48;
    const pinH = 58;
    const pinCanvas = document.createElement('canvas');
    pinCanvas.width = pinW;
    pinCanvas.height = pinH;
    const pctx = pinCanvas.getContext('2d');
    pctx.fillStyle = 'rgba(0, 0, 0, 0.32)';
    pctx.beginPath();
    pctx.ellipse(24, 52, 9, 3.5, 0, 0, Math.PI * 2);
    pctx.fill();
    pctx.beginPath();
    pctx.moveTo(24, 51);
    pctx.bezierCurveTo(10, 36, 7, 27, 7, 20);
    pctx.arc(24, 20, 17, Math.PI, 0, false);
    pctx.bezierCurveTo(41, 27, 38, 36, 24, 51);
    pctx.closePath();
    pctx.fillStyle = '#ff4b45';
    pctx.fill();
    pctx.lineWidth = 3;
    pctx.strokeStyle = '#ffffff';
    pctx.stroke();
    pctx.beginPath();
    pctx.arc(24, 20, 6.2, 0, Math.PI * 2);
    pctx.fillStyle = '#ffffff';
    pctx.fill();
    if (map.hasImage('nav_destination_pin')) map.removeImage('nav_destination_pin');
    map.addImage('nav_destination_pin', pctx.getImageData(0, 0, pinW, pinH), { pixelRatio: 2 });
  }

  function mapStyle(game, themeName) {
    const t = themes[themeName] || themes.simplay;
    const visibleRoad = ['all', ['==', ['get', 'type'], 'road'],
      ['!=', ['get', 'hidden'], true], ['!=', ['get', 'secret'], true]];
    const freewayFilter = [...visibleRoad, ['==', ['get', 'roadType'], 'freeway']];
    const dividedFilter = [...visibleRoad, ['==', ['get', 'roadType'], 'divided']];
    const localFilter = [...visibleRoad, ['!', ['in', ['get', 'roadType'], ['literal', ['freeway', 'divided', 'train', 'tram']]]]];
    const railFilter = ['all', ['==', ['get', 'type'], 'road'], ['in', ['get', 'roadType'], ['literal', ['train', 'tram']]]];
    const lineLayout = { 'line-cap': 'round', 'line-join': 'round' };
    const gameLayer = { source: 'game', 'source-layer': game };
    const areaFillColor = ['match', ['coalesce', ['get', 'color'], 0],
      1, t.areaLight,
      2, t.areaDark,
      3, t.areaGreen,
      t.areaRoad];
    const primaryCity = ['all', ['==', ['get', 'type'], 'city'],
      ['any', ['>=', ['coalesce', ['get', 'capital'], 0], 2], ['<=', ['coalesce', ['get', 'scaleRank'], 10], 2]]];
    const secondaryCity = ['all', ['==', ['get', 'type'], 'city'],
      ['!', ['any', ['>=', ['coalesce', ['get', 'capital'], 0], 2], ['<=', ['coalesce', ['get', 'scaleRank'], 10], 2]]],
      ['any', ['==', ['coalesce', ['get', 'capital'], 0], 1], ['<=', ['coalesce', ['get', 'scaleRank'], 10], 6]]];
    const minorCity = ['all', ['==', ['get', 'type'], 'city'],
      ['==', ['coalesce', ['get', 'capital'], 0], 0],
      ['>', ['coalesce', ['get', 'scaleRank'], 10], 6]];
    const citySortKey = ['+', ['*', ['coalesce', ['get', 'scaleRank'], 10], 10], ['-', 2, ['coalesce', ['get', 'capital'], 0]]];

    return {
      version: 8,
      sources: {
        world: { type: 'vector', url: archive('world') },
        game: { type: 'vector', url: archive(game) },
        'nav-route': { type: 'geojson', data: { type: 'FeatureCollection', features: [] } },
        'nav-dest': { type: 'geojson', data: { type: 'FeatureCollection', features: [] } },
        semaphores: { type: 'geojson', data: { type: 'FeatureCollection', features: [] } },
      },
      layers: [
        { id: 'land', type: 'background', paint: { 'background-color': t.land } },
        { id: 'water', type: 'fill', source: 'world', 'source-layer': 'water',
          paint: { 'fill-color': t.water } },
        { id: 'states', type: 'line', source: 'world', 'source-layer': 'states',
          paint: { 'line-color': t.states, 'line-width': ['interpolate', ['linear'], ['zoom'], 3, .5, 8, 1] } },
        { id: 'countries', type: 'line', source: 'world', 'source-layer': 'countries',
          paint: { 'line-color': t.countries, 'line-width': ['interpolate', ['linear'], ['zoom'], 3, .75, 8, 1.3] } },

        // Sea ferry & cross-channel train corridors
        { id: 'ferry-routes', type: 'line', ...gameLayer, minzoom: 4,
          filter: ['in', ['get', 'type'], ['literal', ['ferry', 'train']]],
          paint: {
            'line-color': ['match', ['get', 'type'], 'train', t.train, t.ferry],
            'line-width': ['interpolate', ['linear'], ['zoom'], 4, 1, 10, 2.2],
            'line-dasharray': [4, 4],
            'line-opacity': .75,
          } },

        // Ground mapAreas & prefab footprints ordered by zIndex and SCS color code
        { id: 'map-areas', type: 'fill', ...gameLayer, minzoom: 7.5,
          filter: ['all', ['==', ['get', 'type'], 'mapArea'], ['!=', ['get', 'secret'], true]],
          layout: { 'fill-sort-key': ['coalesce', ['get', 'zIndex'], 0] },
          paint: { 'fill-color': areaFillColor, 'fill-opacity': .86 } },
        { id: 'prefabs', type: 'fill', ...gameLayer, minzoom: 8,
          filter: ['all', ['==', ['get', 'type'], 'prefab'], ['!=', ['get', 'secret'], true]],
          layout: { 'fill-sort-key': ['coalesce', ['get', 'zIndex'], 10] },
          paint: { 'fill-color': areaFillColor, 'fill-opacity': .92 } },

        // Rail / tram tracks
        { id: 'rail-roads', type: 'line', ...gameLayer, minzoom: 9,
          filter: railFilter,
          paint: {
            'line-color': t.rail,
            'line-width': ['interpolate', ['linear'], ['zoom'], 9, .8, 13, 2],
            'line-dasharray': [3, 3],
            'line-opacity': .65,
          } },

        // Local roads (casing + core)
        { id: 'road-local-casing', type: 'line', ...gameLayer, minzoom: 7,
          filter: localFilter, layout: lineLayout,
          paint: {
            'line-color': t.roadCasing,
            'line-width': ['interpolate', ['exponential', 1.45], ['zoom'], 7, 1.5, 10, 4.5, 12.5, 11, 16, 36],
          } },
        { id: 'road-local', type: 'line', ...gameLayer, minzoom: 7,
          filter: localFilter, layout: lineLayout,
          paint: {
            'line-color': t.local,
            'line-width': ['interpolate', ['exponential', 1.45], ['zoom'], 7, .85, 10, 2.8, 12.5, 8.5, 16, 30],
          } },

        // Divided / arterial roads (casing + core)
        { id: 'road-divided-casing', type: 'line', ...gameLayer, minzoom: 4,
          filter: dividedFilter, layout: lineLayout,
          paint: {
            'line-color': t.roadCasing,
            'line-width': ['interpolate', ['exponential', 1.45], ['zoom'], 4, 1.4, 10, 5.4, 12.5, 13.5, 16, 44],
          } },
        { id: 'road-divided', type: 'line', ...gameLayer, minzoom: 4,
          filter: dividedFilter, layout: lineLayout,
          paint: {
            'line-color': t.divided,
            'line-width': ['interpolate', ['exponential', 1.45], ['zoom'], 4, .75, 10, 3.6, 12.5, 10.5, 16, 38],
          } },

        // Freeways / motorways (casing + core)
        { id: 'road-freeway-casing', type: 'line', ...gameLayer,
          filter: freewayFilter, layout: lineLayout,
          paint: {
            'line-color': t.roadCasing,
            'line-width': ['interpolate', ['exponential', 1.45], ['zoom'], 4, 2.2, 10, 6.8, 12.5, 16, 16, 52],
          } },
        { id: 'road-freeway', type: 'line', ...gameLayer,
          filter: freewayFilter, layout: lineLayout,
          paint: {
            'line-color': t.freeway,
            'line-width': ['interpolate', ['exponential', 1.45], ['zoom'], 4, 1.0, 10, 4.6, 12.5, 12.8, 16, 46],
          } },

        // Live in-game GPS planned navigation route (strictly ahead of truck -> destination)
        { id: 'nav-route-glow', type: 'line', source: 'nav-route', layout: lineLayout,
          paint: {
            'line-color': t.routeGlow,
            'line-width': ['interpolate', ['linear'], ['zoom'], 4, 5, 9, 12, 12.5, 22, 16, 44],
            'line-blur': 4,
          } },
        { id: 'nav-route-casing', type: 'line', source: 'nav-route', layout: lineLayout,
          paint: {
            'line-color': t.routeCasing,
            'line-width': ['interpolate', ['linear'], ['zoom'], 4, 3.2, 9, 7.6, 12.5, 14.5, 16, 30],
            'line-opacity': .92,
          } },
        { id: 'nav-route-line', type: 'line', source: 'nav-route', layout: lineLayout,
          paint: {
            'line-color': t.route,
            'line-width': ['interpolate', ['linear'], ['zoom'], 4, 1.8, 9, 4.8, 12.5, 10, 16, 22],
          } },

        // Live GPS destination beacon & label
        { id: 'nav-dest-halo', type: 'circle', source: 'nav-dest',
          paint: {
            'circle-color': '#ff4b45',
            'circle-radius': ['interpolate', ['linear'], ['zoom'], 4, 9, 11, 16],
            'circle-opacity': .32,
            'circle-blur': .65,
          } },
        { id: 'nav-dest-pin', type: 'symbol', source: 'nav-dest',
          layout: {
            'icon-image': 'nav_destination_pin',
            'icon-anchor': 'bottom',
            'icon-size': ['interpolate', ['linear'], ['zoom'], 4, .75, 10, 1.0, 13, 1.15],
            'icon-allow-overlap': true,
            'icon-ignore-placement': true,
            'text-field': ['get', 'label'],
            'text-font': ['Segoe UI', 'sans-serif'],
            'text-size': ['interpolate', ['linear'], ['zoom'], 4, 11, 10, 13],
            'text-offset': [0, 0.85],
            'text-anchor': 'top',
            'text-allow-overlap': true,
          },
          paint: {
            'text-color': '#ffffff',
            'text-halo-color': '#181414',
            'text-halo-width': 2,
          } },

        // Live real-time traffic lights & gates from ETS2LA shared memory
        { id: 'semaphore-glow', type: 'circle', source: 'semaphores', minzoom: 8.5,
          paint: {
            'circle-color': ['match', ['get', 'tone'], 'red', '#ff4d45', 'amber', '#ffba33', 'green', '#2ee580', '#64b5f6'],
            'circle-radius': ['case', ['get', 'ahead'], 15, 9],
            'circle-opacity': ['case', ['get', 'ahead'], .45, .28],
            'circle-blur': .7,
          } },
        { id: 'semaphore-dot', type: 'circle', source: 'semaphores', minzoom: 8.5,
          paint: {
            'circle-color': ['match', ['get', 'tone'], 'red', '#ff544c', 'amber', '#ffc140', 'green', '#36eb88', '#64b5f6'],
            'circle-radius': ['case', ['get', 'ahead'], 6.5, 4.5],
            'circle-stroke-color': t.poiStroke,
            'circle-stroke-width': 2,
          } },
        { id: 'semaphore-timer', type: 'symbol', source: 'semaphores', minzoom: 9.5,
          filter: ['!=', ['get', 'timer'], ''],
          layout: {
            'text-field': ['get', 'timer'],
            'text-font': ['Segoe UI', 'sans-serif'],
            'text-size': ['case', ['get', 'ahead'], 12, 10.5],
            'text-offset': [0, -1.3],
            'text-allow-overlap': true,
          },
          paint: {
            'text-color': ['match', ['get', 'tone'], 'red', '#ff8078', 'amber', '#ffd26b', 'green', '#7df7b1', '#9fd2ff'],
            'text-halo-color': t.textHalo,
            'text-halo-width': 1.8,
          } },

        // Ferry route names
        { id: 'ferry-labels', type: 'symbol', ...gameLayer, minzoom: 7.5,
          filter: ['in', ['get', 'type'], ['literal', ['ferry', 'train']]],
          layout: {
            'symbol-placement': 'line',
            'text-field': ['get', 'name'],
            'text-font': ['Segoe UI', 'sans-serif'],
            'text-size': ['interpolate', ['linear'], ['zoom'], 7.5, 9.5, 11, 11.5],
            'text-max-angle': 30,
          },
          paint: { 'text-color': t.ferry, 'text-halo-color': t.textHalo, 'text-halo-width': 1.2, 'text-opacity': .85 } },

        // Traffic alerts (rail crossings / roadwork)
        { id: 'traffic-poi', type: 'symbol', ...gameLayer, minzoom: 10.5,
          filter: ['all', ['==', ['get', 'type'], 'traffic'], ['!=', ['get', 'secret'], true],
            ['in', ['get', 'sprite'], ['literal', ['railcrossing', 'roadwork']]]],
          layout: {
            'icon-image': ['get', 'sprite'],
            'icon-size': ['interpolate', ['linear'], ['zoom'], 10.5, .72, 13, .98],
            'icon-allow-overlap': false,
          } },

        // Major driving facilities (gas, rest/parking, service, weigh station, ports, train terminals)
        { id: 'poi-facility-major', type: 'symbol', ...gameLayer, minzoom: 9,
          filter: ['all', ['==', ['get', 'type'], 'poi'], ['!=', ['get', 'secret'], true],
            ['in', ['get', 'sprite'], ['literal', [
              'gas_ico', 'parking_ico', 'service_ico', 'weigh_station_ico', 'port_overlay', 'train_ico',
            ]]]],
          layout: {
            'icon-image': ['get', 'sprite'],
            'icon-size': ['interpolate', ['linear'], ['zoom'], 9, .62, 11.5, .95, 14, 1.12],
            'icon-padding': 4,
          } },

        // Secondary facilities (dealers, garages, recruitment)
        { id: 'poi-facility-minor', type: 'symbol', ...gameLayer, minzoom: 9.8,
          filter: ['all', ['==', ['get', 'type'], 'poi'], ['!=', ['get', 'secret'], true],
            ['in', ['get', 'sprite'], ['literal', ['dealer_ico', 'garage_large_ico', 'recruitment_ico']]]],
          layout: {
            'icon-image': ['get', 'sprite'],
            'icon-size': ['interpolate', ['linear'], ['zoom'], 9.8, .66, 12, .94],
            'icon-padding': 4,
          } },

        // Viewpoints & scenic photo landmarks
        { id: 'poi-scenic', type: 'symbol', ...gameLayer, minzoom: 10.2,
          filter: ['all', ['==', ['get', 'type'], 'poi'], ['!=', ['get', 'secret'], true],
            ['in', ['get', 'sprite'], ['literal', ['viewpoint', 'photo_sight_captured']]]],
          layout: {
            'icon-image': ['get', 'sprite'],
            'icon-size': ['interpolate', ['linear'], ['zoom'], 10.2, .65, 12.5, .92],
            'icon-padding': 5,
          } },

        // Company depot names at city zoom
        { id: 'poi-company', type: 'symbol', ...gameLayer, minzoom: 10.6,
          filter: ['all', ['==', ['get', 'type'], 'poi'], ['==', ['get', 'poiType'], 'company'],
            ['!=', ['get', 'secret'], true], ['has', 'poiName']],
          layout: {
            'text-field': ['get', 'poiName'],
            'text-font': ['Segoe UI', 'sans-serif'],
            'text-size': ['interpolate', ['linear'], ['zoom'], 10.6, 10, 13, 12.5],
            'text-max-width': 9,
            'text-padding': 4,
          },
          paint: { 'text-color': t.companyText, 'text-halo-color': t.textHalo, 'text-halo-width': 1.3 } },

        // Highway exits (ATS)
        { id: 'highway-exits', type: 'symbol', ...gameLayer, minzoom: 9.5,
          filter: ['==', ['get', 'type'], 'exit'],
          layout: {
            'text-field': ['concat', 'EXIT ', ['get', 'name']],
            'text-font': ['Segoe UI', 'sans-serif'],
            'text-size': 10,
            'text-padding': 4,
          },
          paint: { 'text-color': t.exitText, 'text-halo-color': t.textHalo, 'text-halo-width': 1.6 } },

        // Country / State names at overview zoom
        { id: 'country-labels', type: 'symbol', ...gameLayer, minzoom: 3, maxzoom: 7.8,
          filter: ['==', ['get', 'type'], 'country'],
          layout: {
            'text-field': ['upcase', ['get', 'name']],
            'text-font': ['Segoe UI', 'sans-serif'],
            'text-size': ['interpolate', ['linear'], ['zoom'], 3.5, 9.5, 7, 13],
            'text-letter-spacing': .18,
            'text-max-width': 10,
          },
          paint: {
            'text-color': t.countryText,
            'text-halo-color': t.textHalo,
            'text-halo-width': 1.2,
            'text-opacity': ['interpolate', ['linear'], ['zoom'], 3.5, .8, 6.8, .65, 7.8, 0],
          } },

        // Hierarchical city labels (capitals & megacities -> mid cities -> local towns)
        { id: 'cities-minor', type: 'symbol', ...gameLayer, minzoom: 7.4,
          filter: minorCity,
          layout: {
            'symbol-sort-key': citySortKey,
            'text-field': ['get', 'name'],
            'text-font': ['Segoe UI', 'sans-serif'],
            'text-size': ['interpolate', ['linear'], ['zoom'], 7.4, 10.5, 11, 13],
            'text-max-width': 9,
          },
          paint: { 'text-color': t.cityText, 'text-halo-color': t.textHalo, 'text-halo-width': 1.3 } },
        { id: 'cities-secondary', type: 'symbol', ...gameLayer, minzoom: 5.4,
          filter: secondaryCity,
          layout: {
            'symbol-sort-key': citySortKey,
            'text-field': ['get', 'name'],
            'text-font': ['Segoe UI', 'sans-serif'],
            'text-size': ['interpolate', ['linear'], ['zoom'], 5.4, 11, 10, 14],
            'text-max-width': 9,
          },
          paint: { 'text-color': t.cityText, 'text-halo-color': t.textHalo, 'text-halo-width': 1.4 } },
        { id: 'cities-primary', type: 'symbol', ...gameLayer, minzoom: 3,
          filter: primaryCity,
          layout: {
            'symbol-sort-key': citySortKey,
            'text-field': ['get', 'name'],
            'text-font': ['Segoe UI', 'sans-serif'],
            'text-size': ['interpolate', ['linear'], ['zoom'], 4, 12.5, 10, 16],
            'text-max-width': 9,
          },
          paint: { 'text-color': t.cityCapitalText, 'text-halo-color': t.textHalo, 'text-halo-width': 1.6 } },
      ],
    };
  }

  window.createGameMap = () => {
    const stage = document.querySelector('.map-stage');
    const element = document.querySelector('#gameMap');
    const empty = document.querySelector('#mapEmpty');
    const emptyMessage = empty.querySelector('strong');
    const select = document.querySelector('#mapGame');
    const themeSelect = document.querySelector('#mapTheme');
    const tools = document.querySelector('#mapTools');
    const attribution = document.querySelector('#mapAttribution');
    const status = document.querySelector('#mapPositionStatus');
    const followButton = document.querySelector('#mapFollow');
    const cameraButton = document.querySelector('#mapCameraMode');

    let map, marker, protocol;
    let visible = false;
    const preferenceKey = 'simplay_map_game';
    const modeKey = 'simplay_map_mode';
    const themeKey = 'simplay_map_theme';
    let preference = 'auto';
    let cameraMode = 'nav';
    let themePreference = 'simplay';
    let themeName = 'simplay';
    let autoThemeTimer = null;
    let pendingAutoTheme = null;
    const tr = (key) => window.simplayI18n?.t(key) ?? key;

    try {
      const saved = localStorage.getItem(preferenceKey);
      if (Object.hasOwn(games, saved)) preference = saved;
    } catch (_) {}
    try {
      const savedMode = localStorage.getItem(modeKey);
      if (savedMode === 'nav' || savedMode === 'north') cameraMode = savedMode;
    } catch (_) {}
    try {
      const savedTheme = localStorage.getItem(themeKey);
      if (savedTheme === 'auto' || Object.hasOwn(themes, savedTheme)) {
        themePreference = savedTheme;
        themeName = savedTheme === 'auto' ? 'simplay' : savedTheme;
      }
    } catch (_) {}

    select.value = preference;
    if (themeSelect) themeSelect.value = themePreference;
    if (stage) stage.dataset.mapTheme = themeName;

    let detectedGame = null;
    let selectedGame = preference === 'auto' ? 'ets2' : preference;
    let liveGame = null;
    let targetPose = null;
    let smoothPose = null;
    let latestSpeed = 0;
    let positionKey = '';
    let following = false;
    let autoZoom = true;
    let ready = false;
    let pendingLoad = null;
    let resizePaused = false;
    let resizeRaf = null;
    let animRaf = null;
    let lastFrameAt = 0;
    let camBearing = 0;
    let camPitch = 0;
    let camZoom = 12.5;
    let camPadTop = 0;
    let camPadLeft = 0;
    let targetPadLeft = 0;
    let padLeftAnim = null;
    let camInitialized = false;
    let cameraEasing = false;
    let easeTimer = null;
    let pointerDownOnMap = false;
    let userZooming = false;
    let wheelTimer = null;
    let targetButtonZoom = null;
    let lastMapWidth = 0;
    let lastMapHeight = 0;
    let activeRoute = null; // { game, coords: [[lng, lat], ...], dest: { point, label } }
    let lastTrimKey = '';
    let lastTrimAt = 0;
    let semaphoreFeatures = [];
    let semaphoreKey = '';
    let signalsVisible = true;
    try { signalsVisible = localStorage.getItem('simplay_signal_hud') !== 'off'; } catch (_) {}

    function syncCameraButton() {
      if (!cameraButton) return;
      const isNav = cameraMode === 'nav';
      const iconName = isNav ? 'Navigation2' : 'Compass';
      cameraButton.dataset.icon = iconName;
      cameraButton.setAttribute('aria-pressed', String(isNav));
      cameraButton.title = isNav ? tr('map.cam_nav') : tr('map.cam_north');
      cameraButton.setAttribute('aria-label', cameraButton.title);
      window.renderSimplayIcon?.(cameraButton, iconName);
    }
    syncCameraButton();
    window.addEventListener('simplay:lang-change', () => {
      syncCameraButton();
      syncPosition();
    });

    function clearCameraEase() {
      cameraEasing = false;
      targetButtonZoom = null;
      if (easeTimer !== null) {
        clearTimeout(easeTimer);
        easeTimer = null;
      }
    }

    function clearWheelZoom() {
      if (wheelTimer !== null) {
        clearTimeout(wheelTimer);
        wheelTimer = null;
      }
      userZooming = false;
    }

    function syncScrollZoomAround() {
      if (!map) return;
      if (following) {
        map.scrollZoom?.enable({ around: 'center' });
        map.touchZoomRotate?.enable({ around: 'center' });
      } else {
        map.scrollZoom?.enable();
        map.touchZoomRotate?.enable();
      }
    }

    function syncSize(forceSnap = false) {
      if (!map || !visible) return;
      const w = element.clientWidth;
      const h = element.clientHeight;
      if (w <= 0 || h <= 0) return;
      const sizeChanged = w !== lastMapWidth || h !== lastMapHeight;
      if (sizeChanged) {
        lastMapWidth = w;
        lastMapHeight = h;
        map.resize();
      }
      if ((sizeChanged || forceSnap) && ready && following && targetPose && liveGame === selectedGame
          && !pointerDownOnMap && !userZooming && !cameraEasing) {
        smoothPose = { lng: targetPose.point[0], lat: targetPose.point[1], bearing: targetPose.bearing };
        camBearing = cameraMode === 'nav' ? smoothPose.bearing : 0;
        camPitch = cameraMode === 'nav' ? NAV_PITCH : 0;
        camPadTop = navPaddingTop();
        if (!padLeftAnim) camPadLeft = targetPadLeft;
        camZoom = autoZoom ? speedTargetZoom(latestSpeed) : map.getZoom();
        camInitialized = true;
        ensureMarker();
        marker?.setLngLat([smoothPose.lng, smoothPose.lat]).setRotation(smoothPose.bearing);
        map.jumpTo({
          center: [smoothPose.lng, smoothPose.lat],
          bearing: camBearing,
          pitch: camPitch,
          zoom: camZoom,
          padding: navPadding(camPadTop, camPadLeft),
        });
      }
      if (sizeChanged && ready) {
        map.redraw?.();
      }
    }

    function navPaddingTop() {
      if (cameraMode !== 'nav' || !element) return 0;
      return Math.round((element.clientHeight || 0) * 0.34);
    }

    function navPadding(top = navPaddingTop(), left = camPadLeft) {
      return { top: Math.round(top), bottom: 0, left: Math.round(left), right: 0 };
    }

    function setHomeInset(px, animate = false) {
      const nextLeft = Math.max(0, Math.round(Number(px) || 0));
      const prevTarget = targetPadLeft;
      targetPadLeft = nextLeft;
      if (!map || !ready) {
        camPadLeft = nextLeft;
        padLeftAnim = null;
        return;
      }
      if (!animate || nextLeft === prevTarget) {
        padLeftAnim = null;
        camPadLeft = nextLeft;
        if (!pointerDownOnMap && !userZooming && !cameraEasing) {
          if (following && targetPose && liveGame === selectedGame) {
            syncSize(true);
          } else {
            map.jumpTo({
              padding: { top: map.getPadding()?.top || 0, bottom: 0, left: nextLeft, right: 0 },
            });
          }
        }
        return;
      }
      if (following && targetPose && liveGame === selectedGame && !pointerDownOnMap && !userZooming && !cameraEasing) {
        const startLeft = camInitialized ? camPadLeft : (map.getPadding()?.left || 0);
        padLeftAnim = { from: startLeft, to: nextLeft, start: performance.now(), duration: 380 };
        camPadLeft = startLeft;
        camInitialized = true;
        scheduleTick();
      } else if (!pointerDownOnMap && !userZooming && !cameraEasing) {
        padLeftAnim = null;
        camPadLeft = nextLeft;
        map.easeTo({
          padding: { top: map.getPadding()?.top || 0, bottom: 0, left: nextLeft, right: 0 },
          duration: 380,
          easing: (t) => 1 - Math.pow(1 - t, 3.6),
        });
      }
    }

    function trimRouteForward(coords, truckPt) {
      if (!coords || coords.length < 2) return coords || [];
      if (!truckPt) return coords;
      const tx = truckPt[0];
      const ty = truckPt[1];
      let bestIdx = 0;
      let bestProj = coords[0];
      let bestDistSq = Infinity;
      const limit = Math.min(coords.length - 1, 45);
      for (let i = 0; i < limit; i++) {
        const ax = coords[i][0];
        const ay = coords[i][1];
        const bx = coords[i + 1][0];
        const by = coords[i + 1][1];
        const dx = bx - ax;
        const dy = by - ay;
        const lenSq = dx * dx + dy * dy;
        let t = 0;
        if (lenSq > 1e-12) {
          t = Math.max(0, Math.min(1, ((tx - ax) * dx + (ty - ay) * dy) / lenSq));
        }
        const px = ax + t * dx;
        const py = ay + t * dy;
        const distSq = (tx - px) * (tx - px) + (ty - py) * (ty - py);
        if (distSq < bestDistSq) {
          bestDistSq = distSq;
          bestIdx = i;
          bestProj = [px, py];
        }
      }
      const tail = coords.slice(bestIdx + 1);
      // Connect cleanly from the truck nose to the active route segment ahead without trailing behind.
      if (bestDistSq < 0.000004) {
        return [bestProj, ...tail];
      }
      if (bestDistSq < 0.0012) {
        return [truckPt, bestProj, ...tail];
      }
      return coords;
    }

    function updateRouteSources(force = false) {
      const routeSrc = map?.getSource('nav-route');
      const destSrc = map?.getSource('nav-dest');
      if (!routeSrc || !destSrc) return;
      if (!activeRoute || activeRoute.game !== selectedGame || !activeRoute.coords.length) {
        if (force || lastTrimKey !== '') {
          lastTrimKey = '';
          routeSrc.setData({ type: 'FeatureCollection', features: [] });
          destSrc.setData({ type: 'FeatureCollection', features: [] });
        }
        return;
      }
      const truckPt = targetPose && liveGame === selectedGame ? targetPose.point : null;
      const nowMs = performance.now();
      if (!force && lastTrimKey && (nowMs - lastTrimAt) < 180) return;
      const key = `${activeRoute.key}|${truckPt ? truckPt[0].toFixed(4) + ',' + truckPt[1].toFixed(4) : 'none'}`;
      if (!force && key === lastTrimKey) return;
      lastTrimKey = key;
      lastTrimAt = nowMs;

      const lineCoords = trimRouteForward(activeRoute.coords, truckPt);
      if (lineCoords.length >= 2) {
        routeSrc.setData({
          type: 'Feature',
          geometry: { type: 'LineString', coordinates: lineCoords },
          properties: {},
        });
      } else {
        routeSrc.setData({ type: 'FeatureCollection', features: [] });
      }
      if (activeRoute.dest) {
        destSrc.setData({
          type: 'Feature',
          geometry: { type: 'Point', coordinates: activeRoute.dest.point },
          properties: { label: activeRoute.dest.label || '导航目的地' },
        });
      } else {
        destSrc.setData({ type: 'FeatureCollection', features: [] });
      }
    }

    function setRoute(routeData) {
      if (!routeData || !Object.hasOwn(games, routeData.game) || !Array.isArray(routeData.points)
          || !routeData.points.length || !window.proj4) {
        if (activeRoute) {
          activeRoute = null;
          updateRouteSources(true);
        }
        return;
      }
      const game = routeData.game;
      const projected = [];
      for (const pt of routeData.points) {
        if (Array.isArray(pt) && Number.isFinite(pt[0]) && Number.isFinite(pt[1])) {
          projected.push(project(game, pt[0], pt[1]));
        }
      }
      const destRaw = routeData.destination;
      const dest = destRaw && Number.isFinite(destRaw.x) && Number.isFinite(destRaw.z)
        ? { point: project(game, destRaw.x, destRaw.z), label: destRaw.label || '导航目的地' }
        : (projected.length ? { point: projected[projected.length - 1], label: '导航目的地' } : null);
      activeRoute = {
        game,
        key: `${game}:${projected.length}:${dest ? dest.point[0].toFixed(4) + ',' + dest.point[1].toFixed(4) + ':' + dest.label : ''}`,
        coords: projected,
        dest,
      };
      updateRouteSources(true);
    }

    function semaphoreTone(state) {
      if (state === 'red' || state === 'closed') return 'red';
      if (state === 'green' || state === 'open') return 'green';
      if (state === 'orange_to_red' || state === 'orange_to_green' || state === 'sleep'
          || state === 'opening' || state === 'closing') return 'amber';
      return 'neutral';
    }

    function updateSemaphoresSource() {
      const src = map?.getSource('semaphores');
      if (!src) return;
      src.setData({ type: 'FeatureCollection', features: signalsVisible ? semaphoreFeatures : [] });
    }
    window.addEventListener('simplay:signal-toggle', (event) => {
      signalsVisible = Boolean(event.detail);
      updateSemaphoresSource();
    });

    function syncSemaphores(game, list) {
      if (!game || !Array.isArray(list) || !list.length || !window.proj4) {
        if (semaphoreKey) {
          semaphoreKey = '';
          semaphoreFeatures = [];
          updateSemaphoresSource();
        }
        return;
      }
      const nextKey = game + '|' + list.map((s) => `${s.id}:${s.state}:${Math.ceil(s.remaining_s || 0)}:${s.ahead ? 1 : 0}`).join(',');
      if (nextKey === semaphoreKey) return;
      semaphoreKey = nextKey;
      semaphoreFeatures = list
        .filter((s) => Number.isFinite(s.x) && Number.isFinite(s.z))
        .map((s) => {
          const rem = Number.isFinite(s.remaining_s) && s.remaining_s > 0 ? Math.ceil(s.remaining_s) : null;
          return {
            type: 'Feature',
            geometry: { type: 'Point', coordinates: project(game, s.x, s.z) },
            properties: {
              tone: semaphoreTone(s.state),
              ahead: Boolean(s.ahead),
              timer: rem !== null ? rem + 's' : '',
            },
          };
        });
      updateSemaphoresSource();
    }

    function stopAnimation() {
      if (animRaf !== null) {
        cancelAnimationFrame(animRaf);
        animRaf = null;
      }
      lastFrameAt = 0;
    }

    function ensureMarker() {
      if (marker || !map || !smoothPose) return;
      const pointer = document.createElement('div');
      pointer.className = 'map-truck';
      pointer.setAttribute('aria-label', '卡车位置与朝向');
      marker = new maplibregl.Marker({
        element: pointer,
        rotationAlignment: 'map',
        pitchAlignment: 'map',
      });
      marker.setLngLat([smoothPose.lng, smoothPose.lat]).setRotation(smoothPose.bearing).addTo(map);
    }

    function tickCamera(now) {
      animRaf = null;
      const located = Boolean(targetPose && liveGame === selectedGame);
      if (!visible || !ready || !map || !located || document.hidden) return;

      const dt = lastFrameAt ? Math.min(0.1, Math.max(0.004, (now - lastFrameAt) / 1000)) : 0.016;
      lastFrameAt = now;

      const targetLng = targetPose.point[0];
      const targetLat = targetPose.point[1];
      const targetBrg = targetPose.bearing;

      if (!smoothPose || Math.hypot(targetLng - smoothPose.lng, targetLat - smoothPose.lat) > 0.05) {
        smoothPose = { lng: targetLng, lat: targetLat, bearing: targetBrg };
      } else {
        const poseAlpha = 1 - Math.exp(-dt * 13);
        smoothPose.lng += (targetLng - smoothPose.lng) * poseAlpha;
        smoothPose.lat += (targetLat - smoothPose.lat) * poseAlpha;
        smoothPose.bearing = normalizeAngle(smoothPose.bearing + angleDelta(smoothPose.bearing, targetBrg) * poseAlpha);
      }

      ensureMarker();
      marker?.setLngLat([smoothPose.lng, smoothPose.lat]).setRotation(smoothPose.bearing);

      let needsMore = Math.hypot(targetLng - smoothPose.lng, targetLat - smoothPose.lat) > 1e-6
        || Math.abs(angleDelta(smoothPose.bearing, targetBrg)) > 0.05;

      const userBusy = pointerDownOnMap || userZooming || cameraEasing
        || Boolean(map.isZooming?.() || map.isRotating?.());

      if (following && !userBusy) {
        const desiredBearing = cameraMode === 'nav' ? smoothPose.bearing : 0;
        const desiredPitch = cameraMode === 'nav' ? NAV_PITCH : 0;
        const desiredZoom = autoZoom ? speedTargetZoom(latestSpeed) : map.getZoom();
        const desiredPadTop = navPaddingTop();
        const desiredPadLeft = targetPadLeft;

        if (!camInitialized) {
          camBearing = desiredBearing;
          camPitch = desiredPitch;
          camZoom = desiredZoom;
          camPadTop = desiredPadTop;
          camPadLeft = desiredPadLeft;
          padLeftAnim = null;
          camInitialized = true;
        } else {
          const rotAlpha = 1 - Math.exp(-dt * 6.5);
          const pitchAlpha = 1 - Math.exp(-dt * 7);
          const zoomAlpha = 1 - Math.exp(-dt * 1.8);
          camBearing = normalizeAngle(camBearing + angleDelta(camBearing, desiredBearing) * rotAlpha);
          camPitch += (desiredPitch - camPitch) * pitchAlpha;
          camPadTop += (desiredPadTop - camPadTop) * pitchAlpha;
          if (padLeftAnim) {
            const p = Math.min(1, Math.max(0, (now - padLeftAnim.start) / padLeftAnim.duration));
            const eased = 1 - Math.pow(1 - p, 3.6);
            camPadLeft = padLeftAnim.from + (padLeftAnim.to - padLeftAnim.from) * eased;
            if (p >= 1) {
              camPadLeft = padLeftAnim.to;
              padLeftAnim = null;
            }
          } else {
            camPadLeft += (desiredPadLeft - camPadLeft) * pitchAlpha;
          }
          if (autoZoom) camZoom += (desiredZoom - camZoom) * zoomAlpha;
          else camZoom = map.getZoom();
        }

        const currentCenter = map.getCenter();
        const centerDiff = Math.hypot(smoothPose.lng - currentCenter.lng, smoothPose.lat - currentCenter.lat);
        const brgDiff = Math.abs(angleDelta(camBearing, desiredBearing));
        const pitchDiff = Math.abs(desiredPitch - camPitch);
        const padDiff = Math.abs(desiredPadTop - camPadTop);
        const padLeftDiff = Math.abs(desiredPadLeft - camPadLeft);
        const zoomDiff = autoZoom ? Math.abs(desiredZoom - camZoom) : 0;

        if (centerDiff > 5e-7 || brgDiff > 0.04 || pitchDiff > 0.05 || padDiff > 0.4
            || padLeftDiff > 0.4 || padLeftAnim !== null || zoomDiff > 0.004 || needsMore) {
          map.jumpTo({
            center: [smoothPose.lng, smoothPose.lat],
            bearing: camBearing,
            pitch: camPitch,
            zoom: camZoom,
            padding: navPadding(camPadTop, camPadLeft),
          });
        }
        if (brgDiff > 0.08 || pitchDiff > 0.1 || padDiff > 0.5 || padLeftDiff > 0.5
            || padLeftAnim !== null || zoomDiff > 0.01) {
          needsMore = true;
        }
      }

      if (needsMore) {
        animRaf = requestAnimationFrame(tickCamera);
      } else {
        lastFrameAt = 0;
      }
    }

    function scheduleTick() {
      if (animRaf !== null || !visible || !ready || !map || document.hidden) return;
      if (!targetPose || liveGame !== selectedGame) return;
      animRaf = requestAnimationFrame(tickCamera);
    }

    function syncPosition() {
      const located = Boolean(targetPose && liveGame === selectedGame);
      followButton.disabled = !located;
      followButton.setAttribute('aria-pressed', String(located && following));
      status.textContent = !detectedGame && !liveGame ? tr('map.status_disconnected')
        : liveGame && liveGame !== selectedGame ? tr('map.status_mismatch') : tr('map.status_waiting');
      status.hidden = !ready || located;
      if (!map) return;
      if (!located) {
        stopAnimation();
        marker?.remove();
        marker = null;
        smoothPose = null;
        camInitialized = false;
        return;
      }
      if (!visible || !ready) return;
      scheduleTick();
    }

    function onStyleReady(current) {
      if (map !== current) return;
      registerMapIcons(current, themeName);
      updateRouteSources(true);
      updateSemaphoresSource();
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
        const centered = following && targetPose && liveGame === game;
        const current = new maplibregl.Map({
          container: element,
          style: mapStyle(game, themeName),
          center: centered ? targetPose.point : center,
          zoom: centered ? speedTargetZoom(latestSpeed) : zoom,
          bearing: centered && cameraMode === 'nav' ? targetPose.bearing : 0,
          pitch: centered && cameraMode === 'nav' ? NAV_PITCH : 0,
          minZoom: 2.5, maxZoom: 17, maxPitch: 60,
          dragPan: true,
          scrollZoom: true,
          doubleClickZoom: true,
          dragRotate: true,
          touchZoomRotate: true,
          trackResize: false,
          renderWorldCopies: false,
          attributionControl: false,
        });
        map = current;
        lastMapWidth = element.clientWidth;
        lastMapHeight = element.clientHeight;
        syncScrollZoomAround();
        current.on('style.load', () => onStyleReady(current));
        current.on('styleimagemissing', () => {});
        current.on('dragstart', () => {
          clearCameraEase();
          if (following) {
            following = false;
            syncScrollZoomAround();
            syncPosition();
          }
        });
        current.on('zoomstart', (event) => {
          if (event?.originalEvent) {
            autoZoom = false;
            clearCameraEase();
            userZooming = true;
          }
        });
        current.on('zoomend', () => {
          if (map !== current) return;
          camZoom = current.getZoom();
          if (wheelTimer === null) {
            userZooming = false;
            if (following && !pointerDownOnMap && !cameraEasing) scheduleTick();
          }
        });
        current.on('rotatestart', (event) => {
          if (event?.originalEvent) {
            clearCameraEase();
            if (following) {
              following = false;
              syncScrollZoomAround();
              syncPosition();
            }
          }
        });
        current.on('pitchstart', (event) => {
          if (event?.originalEvent) {
            clearCameraEase();
            if (following) {
              following = false;
              syncScrollZoomAround();
              syncPosition();
            }
          }
        });
        current.once('load', () => {
          if (map !== current) return;
          ready = true;
          empty.hidden = true;
          tools.hidden = attribution.hidden = false;
          onStyleReady(current);
          syncScrollZoomAround();
          camPadLeft = targetPadLeft;
          if (following && targetPose && liveGame === selectedGame) {
            syncSize(true);
            scheduleTick();
          } else if (targetPadLeft > 0) {
            current.jumpTo({ padding: { top: 0, bottom: 0, left: targetPadLeft, right: 0 } });
          }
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
      clearCameraEase();
      clearWheelZoom();
      pointerDownOnMap = false;
      stopAnimation();
      marker?.remove();
      marker = null;
      smoothPose = null;
      camInitialized = false;
      lastMapWidth = 0;
      lastMapHeight = 0;
      map?.remove();
      map = null;
      ready = false;
      tools.hidden = attribution.hidden = status.hidden = true;
      loadGame();
    }

    function applyResolvedTheme(nextResolved) {
      if (!Object.hasOwn(themes, nextResolved) || nextResolved === themeName) return;
      themeName = nextResolved;
      if (stage) stage.dataset.mapTheme = themeName;
      if (map && ready) {
        map.setStyle(mapStyle(selectedGame, themeName));
      }
    }

    function evaluateAutoTheme(data, immediate = false) {
      if (themePreference !== 'auto') return;
      const live = data && (data.status === 'connected' || data.status === 'paused');
      let wantNight = true;
      if (live) {
        const ind = data.indicators;
        const lightsOn = Boolean(ind && (ind.beam_low || ind.beam_high));
        const minutes = Number.isFinite(data.game_time_minutes) ? (data.game_time_minutes % 1440) : null;
        const isNightClock = minutes !== null ? (minutes < 390 || minutes >= 1170) : false;
        wantNight = lightsOn || isNightClock;
      } else {
        const hr = new Date().getHours();
        wantNight = hr < 6 || hr >= 19;
      }
      const desired = wantNight ? 'simplay' : 'daylight';
      if (desired === themeName) {
        if (autoThemeTimer) {
          clearTimeout(autoThemeTimer);
          autoThemeTimer = null;
          pendingAutoTheme = null;
        }
        return;
      }
      if (immediate) {
        if (autoThemeTimer) {
          clearTimeout(autoThemeTimer);
          autoThemeTimer = null;
        }
        pendingAutoTheme = null;
        applyResolvedTheme(desired);
        return;
      }
      if (pendingAutoTheme === desired) return;
      if (autoThemeTimer) clearTimeout(autoThemeTimer);
      pendingAutoTheme = desired;
      autoThemeTimer = setTimeout(() => {
        autoThemeTimer = null;
        const target = pendingAutoTheme;
        pendingAutoTheme = null;
        if (themePreference === 'auto' && target) applyResolvedTheme(target);
      }, 1800);
    }

    let lastTelemetryForTheme = null;

    function setTheme(nextTheme) {
      if (nextTheme !== 'auto' && !Object.hasOwn(themes, nextTheme)) return;
      if (nextTheme === themePreference) return;
      themePreference = nextTheme;
      try { localStorage.setItem(themeKey, themePreference); } catch (_) {}
      if (themeSelect && themeSelect.value !== themePreference) themeSelect.value = themePreference;
      if (autoThemeTimer) {
        clearTimeout(autoThemeTimer);
        autoThemeTimer = null;
        pendingAutoTheme = null;
      }
      if (themePreference === 'auto') {
        evaluateAutoTheme(lastTelemetryForTheme, true);
      } else {
        applyResolvedTheme(themePreference);
      }
    }

    select.addEventListener('change', () => {
      preference = select.value;
      try { localStorage.setItem(preferenceKey, preference); } catch (_) {}
      choose(preference === 'auto' ? detectedGame || selectedGame : preference);
      syncPosition();
    });
    themeSelect?.addEventListener('change', () => setTheme(themeSelect.value));
    function zoomByStep(delta) {
      if (!map || !ready) return;
      autoZoom = false;
      clearWheelZoom();
      const base = targetButtonZoom !== null ? targetButtonZoom : map.getZoom();
      const nextZoom = Math.max(map.getMinZoom(), Math.min(map.getMaxZoom(), base + delta));
      clearCameraEase();
      targetButtonZoom = nextZoom;
      cameraEasing = true;
      const finishZoom = () => {
        if (easeTimer !== null) {
          clearTimeout(easeTimer);
          easeTimer = null;
        }
        cameraEasing = false;
        targetButtonZoom = null;
        if (map) camZoom = map.getZoom();
        if (following && !pointerDownOnMap && !userZooming) scheduleTick();
      };
      if (following && (smoothPose || targetPose) && liveGame === selectedGame) {
        const pt = smoothPose ? [smoothPose.lng, smoothPose.lat] : targetPose.point;
        const brg = cameraMode === 'nav' ? (smoothPose?.bearing ?? targetPose.bearing) : 0;
        const ptch = cameraMode === 'nav' ? NAV_PITCH : 0;
        map.easeTo({
          center: pt,
          bearing: brg,
          pitch: ptch,
          padding: navPadding(navPaddingTop(), targetPadLeft),
          zoom: nextZoom,
          duration: 200,
        });
      } else {
        const w = element.clientWidth;
        const h = element.clientHeight;
        const pad = map.getPadding?.();
        const desiredLeft = targetPadLeft;
        const needsPadNormalize = w > 0 && h > 0 && pad
          && (pad.top || pad.bottom || pad.right || Math.round(pad.left || 0) !== desiredLeft);
        if (needsPadNormalize) {
          const visualCenter = map.unproject([desiredLeft + (w - desiredLeft) / 2, h / 2]);
          map.easeTo({
            center: visualCenter,
            padding: { top: 0, bottom: 0, left: desiredLeft, right: 0 },
            zoom: nextZoom,
            duration: 200,
          });
        } else {
          map.easeTo({ zoom: nextZoom, duration: 200 });
        }
      }
      easeTimer = setTimeout(finishZoom, 220);
    }

    element.addEventListener('pointerdown', () => {
      pointerDownOnMap = true;
      clearCameraEase();
      if (map?.isEasing?.()) map.stop();
    }, { capture: true, passive: true });
    const releasePointer = () => {
      if (!pointerDownOnMap) return;
      pointerDownOnMap = false;
      if (map && !userZooming && !cameraEasing) {
        camZoom = map.getZoom();
        if (following) scheduleTick();
      }
    };
    window.addEventListener('pointerup', releasePointer, { passive: true });
    window.addEventListener('pointercancel', releasePointer, { passive: true });
    window.addEventListener('blur', releasePointer);
    element.addEventListener('wheel', () => {
      autoZoom = false;
      clearCameraEase();
      userZooming = true;
      if (wheelTimer !== null) clearTimeout(wheelTimer);
      wheelTimer = setTimeout(() => {
        wheelTimer = null;
        if (!map?.isZooming?.()) {
          userZooming = false;
          if (map) camZoom = map.getZoom();
          if (following && !pointerDownOnMap && !cameraEasing) scheduleTick();
        }
      }, 240);
    }, { capture: true, passive: true });

    document.querySelector('#mapZoomIn').addEventListener('click', () => zoomByStep(1));
    document.querySelector('#mapZoomOut').addEventListener('click', () => zoomByStep(-1));
    cameraButton?.addEventListener('click', () => {
      cameraMode = cameraMode === 'nav' ? 'north' : 'nav';
      try { localStorage.setItem(modeKey, cameraMode); } catch (_) {}
      syncCameraButton();
      if (!map || !ready) return;
      clearCameraEase();
      if (following && targetPose && liveGame === selectedGame) {
        camBearing = map.getBearing();
        camPitch = map.getPitch();
        camZoom = map.getZoom();
        camPadTop = map.getPadding()?.top || 0;
        camInitialized = true;
        scheduleTick();
      } else {
        const w = element.clientWidth;
        const h = element.clientHeight;
        const pad = map.getPadding?.();
        const opts = {
          pitch: cameraMode === 'nav' ? NAV_PITCH : 0,
          bearing: cameraMode === 'north' ? 0 : map.getBearing(),
          duration: 320,
        };
        if (w > 0 && h > 0 && pad && (pad.top || pad.bottom || pad.right || Math.round(pad.left || 0) !== targetPadLeft)) {
          opts.center = map.unproject([targetPadLeft + (w - targetPadLeft) / 2, h / 2]);
          opts.padding = { top: 0, bottom: 0, left: targetPadLeft, right: 0 };
        }
        map.easeTo(opts);
      }
    });
    followButton.addEventListener('click', () => {
      if (!targetPose || !ready || liveGame !== selectedGame) return;
      clearCameraEase();
      clearWheelZoom();
      padLeftAnim = null;
      following = true;
      autoZoom = true;
      syncScrollZoomAround();
      cameraEasing = true;
      const dest = smoothPose ? [smoothPose.lng, smoothPose.lat] : targetPose.point;
      const destBearing = cameraMode === 'nav' ? (smoothPose?.bearing ?? targetPose.bearing) : 0;
      const destPitch = cameraMode === 'nav' ? NAV_PITCH : 0;
      const destZoom = speedTargetZoom(latestSpeed);
      const destPadTop = navPaddingTop();
      const destPadLeft = targetPadLeft;
      map.easeTo({
        center: dest,
        bearing: destBearing,
        pitch: destPitch,
        zoom: destZoom,
        padding: navPadding(destPadTop, destPadLeft),
        duration: 380,
      });
      easeTimer = setTimeout(() => {
        easeTimer = null;
        cameraEasing = false;
        if (following) {
          camBearing = map?.getBearing() ?? destBearing;
          camPitch = map?.getPitch() ?? destPitch;
          camZoom = map?.getZoom() ?? destZoom;
          camPadTop = map?.getPadding()?.top ?? destPadTop;
          camPadLeft = map?.getPadding()?.left ?? destPadLeft;
          camInitialized = true;
          scheduleTick();
        }
      }, 400);
      syncPosition();
    });

    document.addEventListener('visibilitychange', () => {
      if (document.hidden) stopAnimation();
      else scheduleTick();
    });

    const resize = new ResizeObserver(() => {
      if (resizePaused || !visible || resizeRaf !== null) return;
      resizeRaf = requestAnimationFrame(() => {
        resizeRaf = null;
        if (!resizePaused && visible) {
          syncSize(false);
          if (following && ready) scheduleTick();
        }
      });
    });
    resize.observe(element);

    return {
      show(show) {
        visible = show;
        if (!visible) {
          stopAnimation();
          clearWheelZoom();
          pointerDownOnMap = false;
          return;
        }
        loadGame();
        syncSize(true);
        syncPosition();
      },
      syncSize,
      setHomeInset,
      setTheme,
      setRoute,
      destroy() {
        visible = false;
        pendingLoad = null;
        clearCameraEase();
        clearWheelZoom();
        if (autoThemeTimer) {
          clearTimeout(autoThemeTimer);
          autoThemeTimer = null;
          pendingAutoTheme = null;
        }
        pointerDownOnMap = false;
        stopAnimation();
        marker?.remove();
        marker = null;
        smoothPose = null;
        camInitialized = false;
        lastMapWidth = 0;
        lastMapHeight = 0;
        lastTrimKey = '';
        map?.remove();
        map = null;
        ready = false;
        tools.hidden = attribution.hidden = status.hidden = true;
      },
      reload() {
        pendingLoad = null;
        clearCameraEase();
        clearWheelZoom();
        stopAnimation();
        marker?.remove();
        marker = null;
        smoothPose = null;
        camInitialized = false;
        lastMapWidth = 0;
        lastMapHeight = 0;
        map?.remove();
        map = null;
        ready = false;
        tools.hidden = attribution.hidden = status.hidden = true;
        if (visible) loadGame();
      },
      setTransitioning(active) {
        resizePaused = Boolean(active);
        if (!resizePaused && visible) {
          syncSize(false);
          if (following && ready) scheduleTick();
        }
      },
      update(data) {
        lastTelemetryForTheme = data;
        const recognized = Object.hasOwn(games, data?.game) ? data.game : null;
        const processGame = Object.hasOwn(games, data?.running_game) ? data.running_game : null;
        const game = recognized && ['connected', 'paused'].includes(data.status) ? recognized : null;
        const position = game && data.position;
        const usable = position && [position.x, position.z, position.heading].every(Number.isFinite);
        const key = usable ? [game, position.x, position.z, position.heading].join('/') : '';
        const newGame = game && game !== liveGame;
        const firstFix = Boolean(usable && !targetPose);
        liveGame = game;
        detectedGame = recognized || processGame;
        if (themePreference === 'auto') evaluateAutoTheme(data, Boolean(firstFix || newGame));
        if (Number.isFinite(data?.speed_kmh)) latestSpeed = data.speed_kmh;
        if (key !== positionKey) {
          positionKey = key;
          targetPose = usable && window.proj4 ? truckPose(game, position) : null;
          if (activeRoute) updateRouteSources(false);
        }
        if (newGame) {
          following = true;
          autoZoom = true;
          camInitialized = false;
          syncScrollZoomAround();
        }
        if (preference === 'auto' && detectedGame) choose(detectedGame);
        syncSemaphores(game === selectedGame ? game : null, data?.semaphores);
        if (firstFix && targetPose && following && map && ready && game === selectedGame) {
          smoothPose = { lng: targetPose.point[0], lat: targetPose.point[1], bearing: targetPose.bearing };
          camInitialized = false;
          if (visible && !pointerDownOnMap && !userZooming && !cameraEasing) {
            camPadLeft = targetPadLeft;
            map.jumpTo({
              center: targetPose.point,
              bearing: cameraMode === 'nav' ? targetPose.bearing : 0,
              pitch: cameraMode === 'nav' ? NAV_PITCH : 0,
              zoom: speedTargetZoom(latestSpeed),
              padding: navPadding(navPaddingTop(), targetPadLeft),
            });
          }
        }
        syncPosition();
      },
    };
  };
})();

import * as THREE from 'three';
import { coordinates, origin, type Destination } from './asman-motion-coordinates';
import world from './asman-motion-world.json';

// Natural Earth 1:110m land geometry from natural-earth-vector (public domain).
const earthRadius = 1.3;
const tubeSegments = 72;
const tubeSides = 6;
const radians = Math.PI / 180;
const front = new THREE.Vector3(0, 0, 1);

export interface Globe {
  select: (destination: Destination, animate?: boolean) => void;
  visible: (visible: boolean) => void;
  dispose: () => void;
}
type Geo = {lat: number; lon: number};

function point({lat, lon}: Geo, radius = 1) {
  const p = lat * radians;
  const l = lon * radians;
  return new THREE.Vector3(radius * Math.cos(p) * Math.cos(l), radius * Math.sin(p), -radius * Math.cos(p) * Math.sin(l));
}

function orientation(lat: number, lon: number) {
  const l = lon * radians;
  const east = new THREE.Vector3(-Math.sin(l), 0, -Math.cos(l));
  const center = point({lat, lon});
  const north = new THREE.Vector3().crossVectors(center, east).normalize();
  return new THREE.Quaternion()
    .setFromRotationMatrix(new THREE.Matrix4().makeBasis(east, north, center))
    .invert();
}
function texture() {
  const canvas = document.createElement('canvas');
  canvas.width = 1024;
  canvas.height = 512;
  const c = canvas.getContext('2d')!;
  c.fillStyle = '#203b7b';
  c.fillRect(0, 0, canvas.width, canvas.height);
  const x = (lon: number) => (lon + 180) / 360 * canvas.width;
  const y = (lat: number) => (90 - lat) / 180 * canvas.height;
  c.fillStyle = '#7592cc';
  c.strokeStyle = '#a5bcee';
  c.lineWidth = .74;
  c.lineJoin = 'round';
  for (const polygon of world) {
    c.beginPath();
    for (const ring of polygon) {
      c.moveTo(x(ring[0]), y(ring[1]));
      for (let i = 2; i + 1 < ring.length; i += 2) c.lineTo(x(ring[i]), y(ring[i + 1]));
      c.closePath();
    }
    c.fill('evenodd');
    c.stroke();
  }
  c.strokeStyle = '#dae5ff44';
  c.lineWidth = .66;
  c.beginPath();
  for (let lon = -180; lon <= 180; lon += 20) {
    c.moveTo(x(lon), 0); c.lineTo(x(lon), canvas.height);
  }
  for (let lat = -80; lat <= 80; lat += 20) {
    c.moveTo(0, y(lat)); c.lineTo(canvas.width, y(lat));
  }
  c.stroke();
  c.strokeStyle = '#e9efff6e';
  c.beginPath(); c.moveTo(0, y(0)); c.lineTo(canvas.width, y(0)); c.stroke();
  const map = new THREE.CanvasTexture(canvas);
  map.colorSpace = THREE.SRGBColorSpace;
  return map;
}

class AirPath extends THREE.Curve<THREE.Vector3> {
  readonly begin = point(origin);
  readonly end: THREE.Vector3;
  readonly angle: number;
  constructor(destination: Destination) {
    super();
    this.end = point(coordinates[destination]);
    this.angle = this.begin.angleTo(this.end);
  }
  override getPoint(t: number, target = new THREE.Vector3()) {
    const s = Math.sin(this.angle);
    const p = Math.sin((1 - t) * this.angle) / s;
    const q = Math.sin(t * this.angle) / s;
    return target.copy(this.begin).multiplyScalar(p).addScaledVector(this.end,q)
      .multiplyScalar(earthRadius + .024 + Math.sin(Math.PI * t) * .21);
  }
}

function ease(t: number) { return 1 - (1 - t) ** 3; }

export function mountGlobe(element: HTMLElement, onUnavailable: () => void): Globe | null {
  const canvas = document.createElement('canvas');
  canvas.setAttribute('data-globe-canvas', '');
  canvas.setAttribute('aria-hidden', 'true');
  const context = canvas.getContext('webgl2', { alpha: true, antialias: true, powerPreference: 'low-power' });
  if (!context) return null;
  let renderer: THREE.WebGLRenderer;
  try {
    renderer = new THREE.WebGLRenderer({canvas, context, alpha: true, antialias: true, powerPreference: 'low-power'});
  } catch {
    return null;
  }
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.setClearColor(0x000000, 0);
  element.append(canvas);

  const scene = new THREE.Scene();
  const earth = new THREE.Group();
  scene.add(earth);
  const map = texture();
  const globe = new THREE.Mesh(
    new THREE.SphereGeometry(earthRadius, 64, 40),
    new THREE.MeshPhongMaterial({ map, shininess: 15, specular: 0x304e79 })
  );
  earth.add(globe);
  scene.add(new THREE.AmbientLight(0xcfdcff, 2.75));
  const sunlight = new THREE.DirectionalLight(0xffe9d8, 2.2);
  sunlight.position.set(1.8, 2.8, 2.6);
  scene.add(sunlight);

  // Thin navigation rings sit outside the globe and do not rotate with the terrain.
  for (const [radius, tilt, turn, opacity] of [[1.53, .24, -.15, .36], [1.64, .23, -.2, .18]]) {
    const geometry = new THREE.TorusGeometry(radius, .0032, 5, 100);
    const orbit = new THREE.Mesh(geometry, new THREE.MeshBasicMaterial({color: 0xadd1ff, transparent:true, opacity}));
    orbit.rotation.set(tilt, turn, .08);
    scene.add(orbit);
  }
  const stationGeometry = new THREE.SphereGeometry(.024, 12, 8);
  const stations = new THREE.MeshBasicMaterial({color: 0xffedda});
  const startMark = new THREE.Mesh(stationGeometry, stations);
  startMark.position.copy(point(origin, earthRadius + .025));
  startMark.scale.setScalar(1.38);
  earth.add(startMark);
  for (const data of Object.values(coordinates)) {
    const mark = new THREE.Mesh(stationGeometry,stations);
    mark.position.copy(point(data, earthRadius + .025));
    mark.scale.setScalar(.77);
    earth.add(mark);
  }
  const tone = new THREE.MeshBasicMaterial({color: 0xffb97e});
  const accent = new THREE.Mesh(stationGeometry,tone);
  accent.scale.setScalar(1.35);
  const travelMark = new THREE.Mesh(stationGeometry,tone);
  travelMark.scale.setScalar(.65);
  earth.add(accent, travelMark);
  const routeMaterial = new THREE.MeshBasicMaterial({color: 0xffc69b});
  const trackMaterial = new THREE.LineDashedMaterial({
    color: 0xffc79e, dashSize: .045, gapSize: .03, transparent:true, opacity:.55,
  });

  let route: THREE.Mesh<THREE.TubeGeometry,THREE.MeshBasicMaterial> | undefined;
  let track: THREE.Line<THREE.BufferGeometry,THREE.LineDashedMaterial> | undefined;
  let path: AirPath | undefined;
  let active: Destination | undefined;
  function removePath() {
    if (route) { earth.remove(route); route.geometry.dispose(); route = undefined; }
    if (track) { earth.remove(track); track.geometry.dispose(); track = undefined; }
  }

  const camera = new THREE.OrthographicCamera(-2, 2, 1.86, -1.86, .1, 20);
  camera.position.set(0, 0, 6);
  const transition = {
    start: 0, duration: 0,
    from: new THREE.Quaternion(), to: new THREE.Quaternion(),
  };
  let disposed = false;
  let visible = false;
  let sized = false;
  let frame = 0;
  let previousW = 0, previousH = 0, previousRatio = 0;
  const draw = (now: number) => {
    frame = 0;
    if (disposed || !visible || !sized) return;
    const elapsed = Math.max(0, now - transition.start);
    const t = transition.duration ? Math.min(elapsed / transition.duration, 1) : 1;
    if (route && path && transition.duration) {
      earth.quaternion.slerpQuaternions(transition.from, transition.to, ease(t));
      route.geometry.setDrawRange(0, Math.ceil(ease(t) * tubeSegments) * tubeSides * 6);
      travelMark.position.copy(path.getPoint(ease(t)));
      travelMark.visible = t < 1;
    }
    renderer.render(scene, camera);
    if (t < 1) requestDraw();
  };
  function requestDraw() {
    if (visible && sized && !disposed && !frame) frame = requestAnimationFrame(draw);
  }
  function size() {
    const w = element.clientWidth, h = element.clientHeight;
    if (!w || !h) return;
    const ratio = Math.min(devicePixelRatio || 1, 1.5);
    if (w === previousW && h === previousH && ratio === previousRatio) return;
    previousW = w; previousH = h; previousRatio = ratio;
    const halfHeight = Math.max(1.83, 1.74 * h / w);
    camera.top = halfHeight;
    camera.bottom = -halfHeight;
    camera.left = -halfHeight * w / h;
    camera.right = halfHeight * w / h;
    camera.updateProjectionMatrix();
    renderer.setPixelRatio(ratio);
    renderer.setSize(w, h, false);
    sized = true;
    requestDraw();
  }
  function select(slug: Destination, animate = true) {
    if (disposed) return;
    if (slug !== active || !path || !route) {
      removePath();
      active = slug;
      path = new AirPath(slug);
      const guide = new THREE.BufferGeometry().setFromPoints(path.getPoints(80));
      track = new THREE.Line(guide, trackMaterial);
      track.computeLineDistances();
      route = new THREE.Mesh(new THREE.TubeGeometry(path, tubeSegments, .008, tubeSides, false), routeMaterial);
      earth.add(track, route);
      accent.position.copy(path.getPoint(1));
    }
    const destination = coordinates[slug];
    const middle = orientation((origin.lat + destination.lat) / 2 - 7, (origin.lon + destination.lon) / 2);
    transition.start = performance.now();
    transition.duration = animate && visible ? 930 : 0;
    transition.from.copy(earth.quaternion);
    transition.to.copy(middle);
    if (transition.duration) {
      route.geometry.setDrawRange(0, 0);
      travelMark.position.copy(path.getPoint(0));
      travelMark.visible = true;
    } else {
      route.geometry.setDrawRange(0, Infinity);
      earth.quaternion.copy(middle);
      travelMark.visible = false;
    }
    requestDraw();
  }

  let drag: {id:number; x:number; y:number; lat:number; lon:number} | undefined;
  const abort = new AbortController();
  const {signal} = abort;
  canvas.addEventListener('pointerdown', e => {
    if (!e.isPrimary || e.button !== 0) return;
    transition.duration = 0;
    route?.geometry.setDrawRange(0, Infinity);
    travelMark.visible = false;
    const xyz = front.clone().applyQuaternion(earth.quaternion.clone().invert());
    drag = {id:e.pointerId, x:e.clientX, y:e.clientY, lat:Math.asin(xyz.y) / radians, lon:Math.atan2(-xyz.z, xyz.x) / radians};
    canvas.setPointerCapture(e.pointerId);
    requestDraw();
  }, {signal});
  canvas.addEventListener('pointermove', e => {
    if (!drag || drag.id !== e.pointerId) return;
    const lon = drag.lon - (e.clientX - drag.x) * .37;
    const lat = THREE.MathUtils.clamp(drag.lat + (e.clientY - drag.y) * .32, -68, 68);
    earth.quaternion.copy(orientation(lat, lon));
    requestDraw();
  }, {signal});
  for (const type of ['pointerup', 'pointercancel', 'lostpointercapture'] as const) {
    canvas.addEventListener(type, (e) => { if (drag?.id === e.pointerId) drag = undefined; }, {signal});
  }
  canvas.addEventListener('webglcontextlost', onUnavailable, {signal, once:true});
  const observer = new ResizeObserver(size);
  observer.observe(element);
  size();

  return {
    select,
    visible(next) {
      visible = next;
      if (visible) requestDraw();
      else if (frame) { cancelAnimationFrame(frame); frame = 0; }
    },
    dispose() {
      if (disposed) return;
      disposed = true;
      abort.abort();
      observer.disconnect();
      if (frame) cancelAnimationFrame(frame);
      removePath();
      const geometries = new Set<THREE.BufferGeometry>();
      const materials = new Set<THREE.Material>();
      scene.traverse(object => {
        if (object instanceof THREE.Mesh) {
          geometries.add(object.geometry);
          if (Array.isArray(object.material)) object.material.forEach(m => materials.add(m));
          else materials.add(object.material);
        }
      });
      geometries.forEach(geometry => geometry.dispose());
      materials.forEach(material => material.dispose());
      trackMaterial.dispose();
      routeMaterial.dispose();
      map.dispose();
      scene.clear();
      renderer.dispose();
      renderer.forceContextLoss();
      canvas.remove();
    },
  };
}

// =============================================================================
// Visionneuse de scan 3D (three.js + GLB/glTF). Chargée à la demande.
// Outils : orbite, vue de dessus, coupe horizontale (pour voir chaque niveau),
// mesure entre deux points (largeurs de portes, passages…), plein écran.
// IFC : prévu plus tard via web-ifc (voir NOTES.md).
// =============================================================================
import { icon } from './ui.js';

// Décodeurs des scans compressés (tools/optimiser_scan.mjs) : Draco et meshopt.
const DRACO_DECODEURS = 'https://cdn.jsdelivr.net/npm/three@0.170.0/examples/jsm/libs/draco/gltf/';

let libs = null;
async function chargerThree() {
  if (!libs) {
    libs = Promise.all([
      import('three'),
      import('three/addons/loaders/GLTFLoader.js'),
      import('three/addons/loaders/DRACOLoader.js'),
      import('three/addons/libs/meshopt_decoder.module.js'),
      import('three/addons/controls/OrbitControls.js'),
    ]).then(([THREE, { GLTFLoader }, { DRACOLoader }, { MeshoptDecoder }, { OrbitControls }]) => {
      const draco = new DRACOLoader().setDecoderPath(DRACO_DECODEURS);
      const creerLoader = () => new GLTFLoader().setDRACOLoader(draco).setMeshoptDecoder(MeshoptDecoder);
      return { THREE, GLTFLoader: creerLoader, OrbitControls };
    });
  }
  return libs;
}

const fmt = (m) => `${m.toFixed(2).replace('.', ',')} m`;

export async function ouvrirScan(el, url, { nom = '' } = {}) {
  el.innerHTML = `
    <div class="v3d-stage"><div class="v3d-msg"><span class="spin"></span>Chargement du scan…</div></div>
    <div class="v3d-bar">
      <div class="row wrap">
        <button type="button" class="iconbtn sm" data-a="reset" title="Recentrer la vue" aria-label="Recentrer la vue">${icon('reset', 16)}</button>
        <button type="button" class="iconbtn sm" data-a="top" title="Vue de dessus" aria-label="Vue de dessus">${icon('layers', 16)}</button>
        <button type="button" class="iconbtn sm" data-a="mesure" title="Mesurer une distance" aria-label="Mesurer une distance">${icon('ruler', 16)}</button>
        <label class="v3d-cut" title="Coupe horizontale"><span>${icon('cut', 16)}</span><input type="range" min="0" max="1000" value="1000" aria-label="Hauteur de coupe"><output>—</output></label>
        <button type="button" class="iconbtn sm" data-a="full" title="Plein écran" aria-label="Plein écran">${icon('max', 16)}</button>
      </div>
      <div class="v3d-info meta">Glisser : tourner · Molette / pincer : zoomer · Clic droit / deux doigts : déplacer</div>
    </div>`;
  const stage = el.querySelector('.v3d-stage');
  const info = el.querySelector('.v3d-info');
  let detruit = false, renderer, controls, ro;

  let THREE, GLTFLoader, OrbitControls;
  try {
    ({ THREE, GLTFLoader, OrbitControls } = await chargerThree());
  } catch (e) {
    stage.innerHTML = '<div class="v3d-msg">Impossible de charger three.js (connexion ?).</div>';
    return { detruire() {} };
  }
  if (detruit) return { detruire() {} };

  const css = getComputedStyle(document.documentElement);
  const fond = new THREE.Color(css.getPropertyValue('--v3d-bg').trim() || '#f3f4f6');
  const scene = new THREE.Scene();
  scene.background = fond;
  const camera = new THREE.PerspectiveCamera(45, 1, 0.05, 2000);
  renderer = new THREE.WebGLRenderer({ antialias: true });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.localClippingEnabled = false;
  stage.appendChild(renderer.domElement);
  controls = new OrbitControls(camera, renderer.domElement);
  controls.enableDamping = true;
  controls.dampingFactor = 0.08;
  controls.maxPolarAngle = Math.PI * 0.495;

  scene.add(new THREE.HemisphereLight(0xffffff, 0x8d8f94, 1.6));
  const sun = new THREE.DirectionalLight(0xffffff, 1.6);
  sun.position.set(8, 14, 6);
  scene.add(sun);

  const coupe = new THREE.Plane(new THREE.Vector3(0, -1, 0), 1e6);
  renderer.clippingPlanes = [coupe];

  let modele, box, taille, centre;
  try {
    const gltf = await GLTFLoader().loadAsync(url, (ev) => {
      const m = stage.querySelector('.v3d-msg');
      if (m && ev.total) m.innerHTML = `<span class="spin"></span>Chargement du scan… ${Math.round((ev.loaded / ev.total) * 100)} %`;
    });
    modele = gltf.scene;
  } catch (e) {
    stage.innerHTML = `<div class="v3d-msg">Le scan n’a pas pu être lu${nom ? ` (${nom})` : ''}. Format attendu : GLB ou glTF.</div>`;
    return { detruire() { renderer.dispose(); } };
  }
  if (detruit) return { detruire() {} };
  stage.querySelector('.v3d-msg')?.remove();

  // recentrer : sol à y = 0, centré en x/z
  box = new THREE.Box3().setFromObject(modele);
  centre = box.getCenter(new THREE.Vector3());
  modele.position.set(-centre.x, -box.min.y, -centre.z);
  scene.add(modele);
  box = new THREE.Box3().setFromObject(modele);
  taille = box.getSize(new THREE.Vector3());
  const diag = taille.length();
  const grid = new THREE.GridHelper(Math.ceil(Math.max(taille.x, taille.z) + 6), Math.ceil(Math.max(taille.x, taille.z) + 6), 0x9aa0aa, 0xd0d4da);
  grid.material.opacity = 0.35;
  grid.material.transparent = true;
  grid.position.y = -0.01;
  scene.add(grid);

  const cible = new THREE.Vector3(0, taille.y * 0.35, 0);
  function vue(type = 'persp') {
    controls.target.copy(cible);
    if (type === 'top') camera.position.set(0.001, diag * 1.35, 0.001);
    else camera.position.set(taille.x * 0.9, taille.y + diag * 0.55, taille.z * 1.15);
    camera.near = diag / 500; camera.far = diag * 30; camera.updateProjectionMatrix();
    controls.update();
  }
  vue();

  // coupe horizontale
  const range = el.querySelector('input[type=range]');
  const out = el.querySelector('output');
  const majCoupe = () => {
    const h = (range.value / 1000) * (taille.y + 0.05);
    coupe.constant = range.value >= 1000 ? 1e6 : h;
    out.textContent = range.value >= 1000 ? 'aucune' : fmt(h);
  };
  range.addEventListener('input', majCoupe);
  majCoupe();

  // mesure
  let mesure = false, pts = [];
  const grpMesure = new THREE.Group();
  scene.add(grpMesure);
  const ray = new THREE.Raycaster();
  const matPt = new THREE.MeshBasicMaterial({ color: 0x1f6feb, depthTest: false });
  const matLigne = new THREE.LineBasicMaterial({ color: 0x1f6feb, depthTest: false });
  const geoPt = new THREE.SphereGeometry(diag / 250, 16, 12);
  function clicMesure(ev) {
    const r = renderer.domElement.getBoundingClientRect();
    ray.setFromCamera(new THREE.Vector2(((ev.clientX - r.left) / r.width) * 2 - 1, -((ev.clientY - r.top) / r.height) * 2 + 1), camera);
    const hit = ray.intersectObject(modele, true).find((h) => h.point.y <= coupe.constant + 1e-3);
    if (!hit) return;
    if (pts.length === 2) { grpMesure.clear(); pts = []; }
    pts.push(hit.point.clone());
    const s = new THREE.Mesh(geoPt, matPt); s.position.copy(hit.point); s.renderOrder = 10; grpMesure.add(s);
    if (pts.length === 2) {
      const l = new THREE.Line(new THREE.BufferGeometry().setFromPoints(pts), matLigne); l.renderOrder = 10; grpMesure.add(l);
      const d = pts[0].distanceTo(pts[1]), dh = Math.hypot(pts[0].x - pts[1].x, pts[0].z - pts[1].z);
      info.innerHTML = `<b class="v3d-res">${fmt(d)}</b> · horizontal ${fmt(dh)} · vertical ${fmt(Math.abs(pts[0].y - pts[1].y))} — cliquer un nouveau point pour recommencer`;
    } else info.textContent = 'Cliquer le second point';
  }
  let down = null;
  renderer.domElement.addEventListener('pointerdown', (e) => { down = [e.clientX, e.clientY]; });
  renderer.domElement.addEventListener('pointerup', (e) => {
    if (!mesure || !down) return;
    if (Math.hypot(e.clientX - down[0], e.clientY - down[1]) < 5) clicMesure(e);
    down = null;
  });

  el.querySelector('.v3d-bar').addEventListener('click', (e) => {
    const b = e.target.closest('[data-a]');
    if (!b) return;
    const a = b.dataset.a;
    if (a === 'reset') vue();
    if (a === 'top') vue('top');
    if (a === 'mesure') {
      mesure = !mesure;
      b.classList.toggle('on', mesure);
      renderer.domElement.style.cursor = mesure ? 'crosshair' : '';
      if (!mesure) { grpMesure.clear(); pts = []; info.textContent = 'Glisser : tourner · Molette / pincer : zoomer · Clic droit / deux doigts : déplacer'; }
      else info.textContent = 'Mesure : cliquer deux points sur le modèle';
    }
    if (a === 'full') {
      if (document.fullscreenElement) document.exitFullscreen();
      else (el.requestFullscreen || el.webkitRequestFullscreen)?.call(el);
    }
  });

  const redim = () => {
    const w = stage.clientWidth, h = stage.clientHeight;
    if (!w || !h) return;
    renderer.setSize(w, h, false);
    camera.aspect = w / h;
    camera.updateProjectionMatrix();
  };
  ro = new ResizeObserver(redim);
  ro.observe(stage);
  redim();
  renderer.setAnimationLoop(() => { controls.update(); renderer.render(scene, camera); });

  return {
    detruire() {
      detruit = true;
      renderer.setAnimationLoop(null);
      ro?.disconnect();
      controls?.dispose();
      scene.traverse((o) => { o.geometry?.dispose(); if (o.material) [].concat(o.material).forEach((m) => m.dispose()); });
      renderer.dispose();
      renderer.forceContextLoss?.();
    },
  };
}

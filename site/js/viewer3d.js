// =============================================================================
// Visionneuse de scan 3D (three.js + GLB/glTF). Chargée à la demande.
// Outils : orbite, vue de dessus, coupes selon la hauteur, X et Y (avec choix du côté gardé), isolement d'un niveau,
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

export async function ouvrirScan(el, url, { nom = '', filigrane = '', niveaux = 1 } = {}) {
  const nNiv = Math.max(1, Math.min(6, Math.round(niveaux) || 1));
  el.innerHTML = `
    <div class="v3d-stage"><div class="v3d-msg"><span class="spin"></span>Chargement du scan…</div></div>
    <div class="v3d-bar attente">
      <div class="row wrap">
        <button type="button" class="iconbtn sm" data-a="reset" title="Recentrer la vue" aria-label="Recentrer la vue">${icon('reset', 16)}</button>
        <button type="button" class="iconbtn sm" data-a="top" title="Vue de dessus" aria-label="Vue de dessus">${icon('layers', 16)}</button>
        <button type="button" class="iconbtn sm" data-a="mesure" title="Mesurer une distance" aria-label="Mesurer une distance">${icon('ruler', 16)}</button>
        <button type="button" class="btn sm v3d-btn-coupes" data-a="coupes" aria-expanded="false">${icon('cut', 15)}<span>Coupes</span><span class="v3d-nc" hidden></span></button>
        <button type="button" class="iconbtn sm" data-a="full" title="Plein écran" aria-label="Plein écran">${icon('max', 16)}</button>
      </div>
      <div class="v3d-coupes" hidden>
        ${[['y', 'Hauteur'], ['x', 'Axe X'], ['z', 'Axe Y']].map(([k, t]) => `<div class="v3d-axe" data-axe="${k}"><span class="t">${t}</span><input type="range" min="0" max="1000" value="${k === 'y' ? 1000 : 1000}" aria-label="Coupe : ${t}"><output>aucune</output>${k === 'y' ? '<span class="v3d-inv-vide"></span>' : `<button type="button" class="iconbtn ghost sm" data-a="inverser" data-axe="${k}" title="Garder l’autre côté" aria-label="Garder l’autre côté de la coupe ${t}">${icon('swap', 15)}</button>`}</div>`).join('')}
        ${nNiv > 1 ? `<div class="v3d-niv"><span class="t">Niveau</span><span class="seg-mini">${['Tous', ...Array.from({ length: nNiv }, (_, k) => (k === 0 ? 'RDC' : `R+${k}`))].map((t, k) => `<button type="button" data-a="niveau" data-n="${k - 1}" class="${k === 0 ? 'on' : ''}">${t}</button>`).join('')}</span></div>` : ''}
        <div class="v3d-coupes-f"><span class="meta small">Combiner les coupes pour une coupe complète du logement.</span><button type="button" class="link" data-a="sans-coupe">Tout réafficher</button></div>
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

  // plans de coupe : hauteur (garde le dessous), niveau (garde le dessus du plancher), X et Y (côté au choix)
  const plans = { y: new THREE.Plane(new THREE.Vector3(0, -1, 0), 1e6), bas: new THREE.Plane(new THREE.Vector3(0, 1, 0), 1e6), x: new THREE.Plane(new THREE.Vector3(-1, 0, 0), 1e6), z: new THREE.Plane(new THREE.Vector3(0, 0, -1), 1e6) };
  const coupe = plans.y;
  renderer.clippingPlanes = Object.values(plans);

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
  el.querySelector('.v3d-bar').classList.remove('attente'); // outils actifs une fois le modèle chargé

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

  // coupes : une réglette par axe ; « aucune » quand la réglette est au bout qui garde tout
  const inverse = { x: false, z: false };
  let niveau = -1; // -1 = tous les niveaux
  const hNiv = taille.y / nNiv;
  const majCoupes = () => {
    let actives = 0;
    for (const k of ['y', 'x', 'z']) {
      const box_ = el.querySelector(`.v3d-axe[data-axe="${k}"]`);
      const v = +box_.querySelector('input').value / 1000;
      const out = box_.querySelector('output');
      const min = box.min[k], max = box.max[k];
      const pos = min - 0.02 + v * (max - min + 0.04);
      const sens = k === 'y' ? false : inverse[k];
      const aucune = sens ? v <= 0 : v >= 1;
      const p = plans[k];
      p.normal.set(k === 'x' ? (sens ? 1 : -1) : 0, k === 'y' ? -1 : 0, k === 'z' ? (sens ? 1 : -1) : 0);
      p.constant = aucune ? 1e6 : (sens ? -pos : pos);
      out.textContent = aucune ? 'aucune' : fmt(pos - min);
      if (!aucune) actives++;
    }
    // niveau isolé : plancher du niveau (plan bas) et, si la réglette de hauteur ne coupe pas, le plafond du niveau
    if (niveau >= 0) {
      const base = niveau * hNiv;
      plans.bas.constant = niveau > 0 ? -(base - 0.15) : 1e6;
      if (plans.y.constant >= 1e6) plans.y.constant = base + hNiv - 0.05;
      actives++;
    } else plans.bas.constant = 1e6;
    const nc = el.querySelector('.v3d-nc');
    nc.textContent = actives;
    nc.hidden = !actives;
  };
  el.querySelectorAll('.v3d-axe input').forEach((r) => r.addEventListener('input', majCoupes));
  majCoupes();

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
    const hit = ray.intersectObject(modele, true).find((h) => renderer.clippingPlanes.every((p) => p.distanceToPoint(h.point) >= -1e-3));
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
    if (a === 'coupes') {
      const pan = el.querySelector('.v3d-coupes');
      pan.hidden = !pan.hidden;
      b.setAttribute('aria-expanded', !pan.hidden);
      b.classList.toggle('on', !pan.hidden);
    }
    if (a === 'inverser') {
      const k = b.dataset.axe;
      inverse[k] = !inverse[k];
      b.classList.toggle('on', inverse[k]);
      majCoupes();
    }
    if (a === 'niveau') {
      niveau = +b.dataset.n;
      el.querySelectorAll('[data-a="niveau"]').forEach((x) => x.classList.toggle('on', x === b));
      majCoupes();
    }
    if (a === 'sans-coupe') {
      el.querySelectorAll('.v3d-axe input').forEach((r) => (r.value = 1000));
      inverse.x = inverse.z = false;
      el.querySelectorAll('[data-a="inverser"]').forEach((x) => x.classList.remove('on'));
      niveau = -1;
      el.querySelectorAll('[data-a="niveau"]').forEach((x, i) => x.classList.toggle('on', i === 0));
      majCoupes();
    }
    if (a === 'full') {
      if (document.fullscreenElement) document.exitFullscreen();
      else (el.requestFullscreen || el.webkitRequestFullscreen)?.call(el);
    }
  });

  // filigrane (comptes utilisateurs) : rappelle à qui le scan a été montré, dissuade les captures
  if (filigrane) {
    const f = document.createElement('div');
    f.className = 'v3d-filigrane';
    f.setAttribute('aria-hidden', 'true');
    f.innerHTML = Array.from({ length: 24 }, () => `<span>${filigrane.replace(/[<>&]/g, '')} · OC³ Logements</span>`).join('');
    stage.appendChild(f);
  }
  stage.addEventListener('contextmenu', (e) => e.preventDefault());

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

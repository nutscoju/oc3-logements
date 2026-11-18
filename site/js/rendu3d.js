// Images fixes d'un scan GLB (rapport PDF, aperçus pour les visiteurs) : rendu hors écran avec three.js.
// Vues : ensemble (perspective) et une coupe horizontale par niveau (duplex, triplex : une coupe par étage,
// les niveaux inférieurs masqués), à 2,20 m au-dessus du plancher au plus.
const DRACO = 'https://cdn.jsdelivr.net/npm/three@0.170.0/examples/jsm/libs/draco/gltf/';

export async function imagesScan(url, { largeur = 1600, hauteur = 1000, coupe = 2.2, niveaux = 1, qualite = 0.9 } = {}) {
  const [THREE, { GLTFLoader }, { DRACOLoader }, { MeshoptDecoder }] = await Promise.all([
    import('three'),
    import('three/addons/loaders/GLTFLoader.js'),
    import('three/addons/loaders/DRACOLoader.js'),
    import('three/addons/libs/meshopt_decoder.module.js'),
  ]);
  const loader = new GLTFLoader().setDRACOLoader(new DRACOLoader().setDecoderPath(DRACO)).setMeshoptDecoder(MeshoptDecoder);
  const gltf = await loader.loadAsync(url);
  const modele = gltf.scene;

  const renderer = new THREE.WebGLRenderer({ antialias: true, preserveDrawingBuffer: true });
  renderer.setPixelRatio(1);
  renderer.setSize(largeur, hauteur, false);
  renderer.outputColorSpace = THREE.SRGBColorSpace;

  const scene = new THREE.Scene();
  scene.background = new THREE.Color('#f4f5f7');
  scene.add(new THREE.HemisphereLight(0xffffff, 0x8d8f94, 1.6));
  const sun = new THREE.DirectionalLight(0xffffff, 1.5);
  sun.position.set(8, 14, 6);
  scene.add(sun);

  let box = new THREE.Box3().setFromObject(modele);
  const c = box.getCenter(new THREE.Vector3());
  modele.position.set(-c.x, -box.min.y, -c.z);
  scene.add(modele);
  box = new THREE.Box3().setFromObject(modele);
  const taille = box.getSize(new THREE.Vector3());
  const rayon = Math.max(taille.x, taille.z) / 2;
  const grille = new THREE.GridHelper(Math.ceil(rayon * 2 + 6), Math.ceil(rayon * 2 + 6), 0xb8bec8, 0xdde1e6);
  grille.position.y = -0.01;
  scene.add(grille);

  const camera = new THREE.PerspectiveCamera(35, largeur / hauteur, 0.05, 2000);
  // cadrage au plus juste : la plus petite distance pour laquelle les 8 coins de la tranche [bas, haut]
  // de la boîte englobante restent dans l'image, avec une marge
  const viser = (dir, bas = 0, haut = taille.y, marge = 0.9) => {
    const coins = [];
    for (const x of [box.min.x, box.max.x]) for (const y of [bas, haut]) for (const z of [box.min.z, box.max.z]) coins.push(new THREE.Vector3(x, y, z));
    const cible = new THREE.Vector3(0, (bas + haut) / 2, 0);
    const u = dir.clone().normalize();
    const tient = (d) => {
      camera.position.copy(cible).addScaledVector(u, d);
      camera.lookAt(cible);
      camera.updateMatrixWorld();
      camera.updateProjectionMatrix();
      return coins.every((p) => { const q = p.clone().project(camera); return q.z < 1 && Math.abs(q.x) <= marge && Math.abs(q.y) <= marge; });
    };
    let lo = 0.5, hi = 2000;
    for (let i = 0; i < 40; i++) { const m = (lo + hi) / 2; if (tient(m)) hi = m; else lo = m; }
    tient(hi);
  };
  const capture = () => { renderer.render(scene, camera); return renderer.domElement.toDataURL('image/jpeg', qualite); };

  // vue d'ensemble
  renderer.clippingPlanes = [];
  viser(new THREE.Vector3(1, 0.85, 1.25));
  const ensemble = capture();

  // coupes : une par niveau ; on retire tout ce qui dépasse la hauteur de coupe et, au-dessus du RDC, les niveaux inférieurs
  const n = Math.max(1, Math.min(6, Math.round(niveaux) || 1));
  const hNiv = taille.y / n;
  const coupes = [];
  for (let k = 0; k < n; k++) {
    const base = n === 1 ? 0 : k * hNiv;
    const h = n === 1 ? Math.min(coupe, taille.y * 0.9) : base + Math.min(coupe, hNiv * 0.8);
    const plans = [new THREE.Plane(new THREE.Vector3(0, -1, 0), h)];
    if (k > 0) plans.push(new THREE.Plane(new THREE.Vector3(0, 1, 0), -(base - 0.15)));
    renderer.clippingPlanes = plans;
    viser(new THREE.Vector3(0.55, 1.6, 0.9), k > 0 ? base - 0.15 : 0, h);
    coupes.push({ niveau: k, image: capture(), hauteur: h - base });
  }

  renderer.dispose();
  scene.traverse((o) => { o.geometry?.dispose(); if (o.material) [].concat(o.material).forEach((m) => m.dispose()); });
  return {
    ensemble, coupes,
    coupe: coupes[0].image, hauteurCoupe: coupes[0].hauteur, // compatibilité : première coupe
    dimensions: { x: taille.x, y: taille.y, z: taille.z },
  };
}

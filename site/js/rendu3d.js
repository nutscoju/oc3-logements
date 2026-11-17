// Images fixes d'un scan GLB pour le rapport PDF (rendu hors écran avec three.js).
// Deux vues : ensemble (perspective) et coupe horizontale à 2,20 m au-dessus du sol (intérieur visible).
const DRACO = 'https://cdn.jsdelivr.net/npm/three@0.170.0/examples/jsm/libs/draco/gltf/';

export async function imagesScan(url, { largeur = 1600, hauteur = 1000, coupe = 2.2 } = {}) {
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
  renderer.localClippingEnabled = false;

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
  // cadrage au plus juste : la plus petite distance pour laquelle les 8 coins de la boîte
  // englobante (limitée à `hautMax`) restent dans l'image, avec une marge
  const viser = (dir, hautMax = taille.y, marge = 0.9) => {
    const coins = [];
    for (const x of [box.min.x, box.max.x]) for (const y of [0, hautMax]) for (const z of [box.min.z, box.max.z]) coins.push(new THREE.Vector3(x, y, z));
    const cible = new THREE.Vector3(0, hautMax / 2, 0);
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
  const capture = () => { renderer.render(scene, camera); return renderer.domElement.toDataURL('image/jpeg', 0.9); };

  // vue d'ensemble
  renderer.clippingPlanes = [];
  viser(new THREE.Vector3(1, 0.85, 1.25));
  const ensemble = capture();

  // coupe : on retire tout ce qui dépasse « coupe » mètres, vue plongeante
  const h = Math.min(coupe, taille.y * 0.9);
  renderer.clippingPlanes = [new THREE.Plane(new THREE.Vector3(0, -1, 0), h)];
  viser(new THREE.Vector3(0.55, 1.6, 0.9), h);
  const vueCoupe = capture();

  renderer.dispose();
  scene.traverse((o) => { o.geometry?.dispose(); if (o.material) [].concat(o.material).forEach((m) => m.dispose()); });
  return { ensemble, coupe: vueCoupe, hauteurCoupe: h, dimensions: { x: taille.x, y: taille.y, z: taille.z } };
}

// Vue 3D d'une pièce (Three.js copié dans js/vendor) : Z vers le haut, rotation et zoom, face survolée / choisie, tracé.
// Rendu à la demande seulement (pas de boucle d'animation).
import * as THREE from "three";
import { OrbitControls } from "../../vendor/three/OrbitControls.js";
import { faceDuTriangle } from "./piece.js";

// onPoint(x, y, z) : point touché sur la pièce (repère du STL).

export function monterVuePiece(conteneur, { sommets, triangles, faces = [], onFace = () => {}, onPoint = null }) {
  const rendu = new THREE.WebGLRenderer({ antialias: true, alpha: true });       // lève une erreur sans WebGL
  rendu.setPixelRatio(Math.min(2, window.devicePixelRatio || 1));
  conteneur.replaceChildren(rendu.domElement);
  const scene = new THREE.Scene(), camera = new THREE.PerspectiveCamera(35, 1, 0.1, 10000);
  camera.up.set(0, 0, 1);

  const positions = new Float32Array(triangles.length * 9);
  triangles.forEach((t, i) => t.forEach((s, k) => positions.set(sommets[s], i * 9 + k * 3)));
  const geometrie = new THREE.BufferGeometry();
  geometrie.setAttribute("position", new THREE.BufferAttribute(positions, 3));
  geometrie.setAttribute("color", new THREE.BufferAttribute(new Float32Array(positions.length), 3));
  geometrie.computeVertexNormals();
  const matiere = new THREE.MeshLambertMaterial({ vertexColors: true, side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: 1, polygonOffsetUnits: 1 });
  const maillage = new THREE.Mesh(geometrie, matiere);
  const aretes = new THREE.LineSegments(new THREE.EdgesGeometry(geometrie, 20), new THREE.LineBasicMaterial({ color: 0x333a45 }));
  scene.add(maillage, aretes, new THREE.AmbientLight(0xffffff, 1.4));
  const soleil = new THREE.DirectionalLight(0xffffff, 1.6); soleil.position.set(-1, -2, 3); scene.add(soleil);
  // tracé en tube : une ligne WebGL ne fait qu'un pixel, illisible sur la face surlignée
  const trace = new THREE.Mesh(new THREE.BufferGeometry(), new THREE.MeshBasicMaterial({ color: 0xe5482d, depthTest: false, transparent: true }));
  trace.renderOrder = 2; scene.add(trace);

  geometrie.computeBoundingSphere();
  const { center, radius } = geometrie.boundingSphere;
  camera.position.set(center.x, center.y - radius * 2.6, center.z + radius * 2.6);
  const orbite = new OrbitControls(camera, rendu.domElement);
  orbite.target.copy(center); orbite.update();

  const accent = new THREE.Color(getComputedStyle(conteneur).getPropertyValue("--accent").trim() || "#1f6feb");
  const base = new THREE.Color(0xb9c0ca), survol = base.clone().lerp(accent, 0.45);
  let choisie = null, survolee = null;
  const dessiner = () => rendu.render(scene, camera);
  function colorer() {
    const couleurs = geometrie.getAttribute("color");
    triangles.forEach((_, i) => { for (let k = 0; k < 3; k++) couleurs.setXYZ(i * 3 + k, base.r, base.g, base.b); });
    for (const [id, c] of [[survolee, survol], [choisie, accent]]) {
      const f = faces.find((x) => x.id === id);
      if (f) for (const i of f.triangles) for (let k = 0; k < 3; k++) couleurs.setXYZ(i * 3 + k, c.r, c.g, c.b);
    }
    couleurs.needsUpdate = true; dessiner();
  }
  function redimensionner() {
    const l = conteneur.clientWidth, h = conteneur.clientHeight;
    if (!l || !h) return;
    rendu.setSize(l, h, false); camera.aspect = l / h; camera.updateProjectionMatrix(); dessiner();
  }

  const rayon = new THREE.Raycaster();
  const sous = (e) => {
    const r = rendu.domElement.getBoundingClientRect();
    rayon.setFromCamera(new THREE.Vector2(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1), camera);
    return rayon.intersectObject(maillage)[0] || null;
  };
  const faceSous = (e) => { const t = sous(e); return t ? faceDuTriangle(faces, t.faceIndex) : null; };
  let appui = null;
  rendu.domElement.addEventListener("pointerdown", (e) => { appui = [e.clientX, e.clientY]; });
  rendu.domElement.addEventListener("pointerup", (e) => {                       // un appui sans glisser choisit la face
    if (appui && Math.hypot(e.clientX - appui[0], e.clientY - appui[1]) < 6) {
      const t = sous(e);
      if (t && onPoint) onPoint(t.point.x, t.point.y, t.point.z, t.faceIndex);
      else if (t) { const id = faceDuTriangle(faces, t.faceIndex); if (id !== null) onFace(id); }
    }
    appui = null;
  });
  rendu.domElement.addEventListener("pointermove", (e) => {
    if (appui || e.pointerType === "touch") return;
    const id = faceSous(e);
    if (id !== survolee) { survolee = id; colorer(); }
  });
  orbite.addEventListener("change", dessiner);
  // plusieurs tracés et marques de refus (vue des tracés posés sur la pièce)
  const groupe = new THREE.Group(); scene.add(groupe);
  const matiereTrace = new THREE.MeshBasicMaterial({ color: 0x14a06f }), matiereRefus = new THREE.MeshBasicMaterial({ color: 0xe5482d, depthTest: false, transparent: true });
  const vider = () => { for (const o of [...groupe.children]) { o.geometry.dispose(); groupe.remove(o); } };
  function tube(points, matiereTube) {
    const v = points.map(([x, y, z]) => new THREE.Vector3(x, y, z + 0.3));
    if (v.length === 1) { const m = new THREE.Mesh(new THREE.SphereGeometry(radius * 0.016, 12, 8), matiereTube); m.position.copy(v[0]); return m; }
    const chemin = new THREE.CurvePath();
    for (let i = 1; i < v.length; i++) chemin.add(new THREE.LineCurve3(v[i - 1], v[i]));
    return new THREE.Mesh(new THREE.TubeGeometry(chemin, Math.min(2000, v.length), radius * 0.008, 6), matiereTube);
  }
  // aiguille animée (profil de révolution autour de Z) et déplacements à vide en trait distinct
  const matiereAiguille = new THREE.MeshLambertMaterial({ color: 0x6b7686, transparent: true, opacity: 0.75, side: THREE.DoubleSide });
  const aiguille = new THREE.Mesh(new THREE.BufferGeometry(), matiereAiguille); aiguille.visible = false; aiguille.renderOrder = 1; scene.add(aiguille);
  let cleProfil = "";
  const matiereVide = new THREE.LineDashedMaterial({ color: 0xd98a00, dashSize: radius * 0.04, gapSize: radius * 0.025 });
  const vide = new THREE.Group(); scene.add(vide);
  const viderVide = () => { for (const o of [...vide.children]) { o.geometry.dispose(); vide.remove(o); } };

  const observateur = new ResizeObserver(redimensionner); observateur.observe(conteneur);
  redimensionner(); colorer();

  return {
    choisir(id) { choisie = id; colorer(); },
    montrer(chemins, refus = []) {
      vider();
      for (const c of chemins) if (c.length) groupe.add(tube(c, matiereTrace));
      for (const p of refus) { const m = tube([p], matiereRefus); m.renderOrder = 3; groupe.add(m); }
      dessiner();
    },
    aiguille(profil, position, rouge = false) {
      aiguille.visible = !!position;
      if (position) {
        const cle = JSON.stringify(profil);
        if (cle !== cleProfil) {
          cleProfil = cle; aiguille.geometry.dispose();
          aiguille.geometry = new THREE.LatheGeometry(profil.map(([r, z]) => new THREE.Vector2(r, z)), 32).rotateX(Math.PI / 2);
        }
        aiguille.position.set(...position);
        matiereAiguille.color.set(rouge ? 0xe5482d : 0x6b7686);
      }
      dessiner();
    },
    deplacements(chemins) {
      viderVide();
      for (const c of chemins) {
        const ligne = new THREE.Line(new THREE.BufferGeometry().setFromPoints(c.map((p) => new THREE.Vector3(...p))), matiereVide);
        ligne.computeLineDistances(); vide.add(ligne);
      }
      dessiner();
    },
    tracer(points) {
      trace.geometry.dispose();
      trace.geometry = new THREE.BufferGeometry();
      if (points.length > 1) {
        const v = points.map(([x, y, z]) => new THREE.Vector3(x, y, z + 0.15)), chemin = new THREE.CurvePath();
        for (let i = 1; i < v.length; i++) chemin.add(new THREE.LineCurve3(v[i - 1], v[i]));
        trace.geometry = new THREE.TubeGeometry(chemin, Math.min(2000, v.length * 2), radius * 0.007, 6);
      }
      dessiner();
    },
    demonter() {
      observateur.disconnect(); vider(); viderVide(); aiguille.geometry.dispose(); matiereAiguille.dispose(); matiereVide.dispose(); orbite.dispose(); geometrie.dispose(); aretes.geometry.dispose(); trace.geometry.dispose();
      rendu.dispose(); rendu.forceContextLoss(); conteneur.replaceChildren();
    },
  };
}

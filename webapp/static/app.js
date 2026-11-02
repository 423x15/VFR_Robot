// Dessin de chemin sur canvas + envoi à l'API

const canvas = document.getElementById('canvas');
const ctx = canvas.getContext('2d');
const status = document.getElementById('status');

let points = [];
let dessin = false;

function redessiner() {
  ctx.clearRect(0, 0, canvas.width, canvas.height);
  if (points.length === 0) return;

  ctx.beginPath();
  ctx.moveTo(points[0].x, points[0].y);
  for (let i = 1; i < points.length; i++) {
    ctx.lineTo(points[i].x, points[i].y);
  }
  ctx.strokeStyle = '#e74c3c';
  ctx.lineWidth = 2;
  ctx.stroke();

  points.forEach((p, i) => {
    ctx.beginPath();
    ctx.arc(p.x, p.y, i === 0 ? 5 : 3, 0, Math.PI * 2);
    ctx.fillStyle = i === 0 ? '#2ecc71' : '#3498db';
    ctx.fill();
  });
}

canvas.addEventListener('mousedown', (e) => {
  dessin = true;
  const r = canvas.getBoundingClientRect();
  points.push({ x: e.clientX - r.left, y: e.clientY - r.top });
  redessiner();
});

canvas.addEventListener('mousemove', (e) => {
  if (!dessin) return;
  const r = canvas.getBoundingClientRect();
  points.push({ x: e.clientX - r.left, y: e.clientY - r.top });
  redessiner();
});

canvas.addEventListener('mouseup', () => { dessin = false; });
canvas.addEventListener('mouseleave', () => { dessin = false; });

document.getElementById('btn-effacer').addEventListener('click', () => {
  points = [];
  redessiner();
  status.textContent = 'Canvas effacé.';
});

document.getElementById('btn-envoyer').addEventListener('click', async () => {
  if (points.length < 2) {
    status.textContent = 'Dessinez un chemin d\'abord.';
    return;
  }
  status.textContent = 'Envoi en cours…';
  try {
    const res = await fetch('/robot/chemin', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ points }),
    });
    const data = await res.json();
    if (!res.ok) {
      status.textContent = `Erreur ${res.status} : ${data.detail}`;
    } else {
      status.textContent = 'Chemin envoyé.';
    }
  } catch (e) {
    status.textContent = `Erreur réseau : ${e.message}`;
  }
});

document.getElementById('btn-arret').addEventListener('click', async () => {
  status.textContent = 'Arrêt d\'urgence…';
  try {
    await fetch('/doseur/arret', { method: 'POST' });
    status.textContent = 'Arrêt d\'urgence envoyé.';
  } catch (e) {
    status.textContent = `Erreur réseau : ${e.message}`;
  }
});

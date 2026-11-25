// Client du WebSocket /ws/manuel. Pas de reconnexion automatique : une liaison fermée a déjà tout arrêté côté
// serveur, et rien n'est rejoué ; la page propose un bouton « Reconnecter ».
export function creerLiaison({ url, onEtat, onErreur, onOuverte, onFermee, WebSocketImpl = globalThis.WebSocket }) {
  const ws = new WebSocketImpl(url);
  ws.onopen = () => onOuverte && onOuverte();
  ws.onclose = () => onFermee && onFermee();
  ws.onmessage = (e) => {
    let m;
    try { m = JSON.parse(e.data); } catch (err) { return; }
    if (m.type === "etat") onEtat && onEtat(m);
    else if (m.type === "erreur") onErreur && onErreur(m.msg);
  };
  const ouverte = () => ws.readyState === 1;
  return {
    envoyer(msg) {
      if (!ouverte()) return false;
      ws.send(JSON.stringify(msg));
      return true;
    },
    fermer() { try { ws.close(); } catch (e) { /* déjà fermée */ } },
    ouverte,
  };
}

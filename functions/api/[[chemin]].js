// Point d'entrée de l'API (/api/…) : tout le code est dans serveur/ (voir serveur/api.js).
import { traiter } from '../../serveur/api.js';

export const onRequest = (contexte) => traiter(contexte);

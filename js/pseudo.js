/* Copyright (C) 2026 Antoine Genitrini. SPDX-License-Identifier: GPL-3.0-or-later */
/**
 * Pseudo-code des algorithmes de coloration
 * Fournit les lignes de code et leurs explications pédagogiques
 */
const ALGORITHMS_PSEUDOCODE = {
  euler: {
    id: 'euler',
    name: "Algorithme d'Euler (6 couleurs)",
    colorsNeeded: 6,
    description: "Théorème des 6 couleurs : tout graphe planaire admet un sommet de degré ≤ 5. Par réductions successives et réintroduction arrière, 6 couleurs suffisent toujours.",
    lines: [
      { num: 1, text: "Initialiser l'historique des réductions H ← []", tip: "On prépare une pile pour mémoriser l'ordre des fusions de régions." },
      { num: 2, text: "Tant que le graphe contient plus de 6 sommets :", tip: "Tant qu'il y a plus de 6 sommets, un sommet de degré au plus 5 existe nécessairement (caractéristique d'Euler)." },
      { num: 3, text: "    Trouver un sommet g de degré ≤ 5 et un voisin v0", tip: "On sélectionne un sommet à faible connectivité et son premier voisin." },
      { num: 4, text: "    Fusionner g et v0 en effaçant leur frontière commune", tip: "La frontière entre g et v0 est effacée : ils forment désormais une unique super-région." },
      { num: 5, text: "    Empiler la réduction (g, v0) dans H", tip: "On garde en mémoire cette contraction pour la phase de reconstruction." },
      { num: 6, text: "Colorer les sommets restants (≤ 6) avec des couleurs distinctes", tip: "Le graphe réduit de base est colorié directement sans conflit (au plus 6 couleurs)." },
      { num: 7, text: "Tant qu'il reste des réductions à dépiler dans H (ordre inverse) :", tip: "On reconstruit la carte pas à pas en sens inverse de la réduction." },
      { num: 8, text: "    Restaurer la super-région g et rétablir sa frontière avec v0", tip: "La frontière réapparaît en noir et g redevient une région indépendante." },
      { num: 9, text: "    Identifier les couleurs utilisées par les super-voisines de g", tip: "Puisque deg(g) ≤ 5, ses voisines occupent au maximum 5 couleurs distinctes." },
      { num: 10, text: "    Attribuer à toute la super-région g la première couleur libre parmi {0..5}", tip: "Puisqu'on dispose de 6 couleurs, au moins une couleur est garantie libre !" }
    ]
  },

  kempe: {
    id: 'kempe',
    name: "Algorithme de Kempe (5 couleurs)",
    colorsNeeded: 5,
    description: "Théorème des 5 couleurs (Heawood / Kempe) : Réduction à 5 sommets puis réintroduction. Si 5 voisins utilisent 5 couleurs distinctes, on utilise une chaîne de Kempe bicolore pour libérer une couleur.",
    lines: [
      { num: 1, text: "Initialiser l'historique des réductions H ← []", tip: "Pile de mémorisation des réductions par contraction d'arête." },
      { num: 2, text: "Tant que le graphe contient plus de 5 sommets :", tip: "Par la formule d'Euler (E ≤ 3V - 6), un sommet de degré ≤ 5 existe toujours." },
      { num: 3, text: "    Trouver un sommet g de degré ≤ 5 et un voisin v0", tip: "Recherche d'un sommet réductible." },
      { num: 4, text: "    Fusionner g et v0 et empiler (g, v0) dans H", tip: "Contraction de l'arête (g, v0) et effacement de la frontière commune." },
      { num: 5, text: "Colorer le graphe réduit de base avec au plus 5 couleurs", tip: "Coloration initiale des 5 super-régions restantes." },
      { num: 6, text: "Tant qu'il reste des réductions à dépiler dans H (ordre inverse) :", tip: "Déroulement de la reconstruction arrière." },
      { num: 7, text: "    Restaurer le sommet g et rétablir sa frontière", tip: "Restauration géométrique de la frontière et de la zone." },
      { num: 8, text: "    Si une couleur parmi les 5 est libre chez les voisins de g :", tip: "Cas favorable : les voisins n'occupent pas toutes les 5 couleurs." },
      { num: 9, text: "        Attribuer à g cette couleur libre", tip: "Coloration immédiate sans conflit." },
      { num: 10, text: "    Sinon (les 5 voisins occupent les 5 couleurs c0..c4) :", tip: "Blocage potentiel : deg(g) = 5 et toutes les couleurs 0 à 4 sont prises." },
      { num: 11, text: "        Choisir deux voisins non consécutifs v0 (c0) et v2 (c2)", tip: "Considérons le sous-graphe induit par les couleurs c0 et c2 (chaîne de Kempe)." },
      { num: 12, text: "        Si v0 et v2 ne sont pas connectés dans la chaîne (c0, c2) :", tip: "Si aucune chaîne bicolore n'unit v0 et v2, on peut échanger les couleurs !" },
      { num: 13, text: "            Inverser c0 ↔ c2 dans la composante de v0 (libère c0)", tip: "Après inversion, v0 passe à c2 et aucun voisin de g n'a plus la couleur c0 !" },
      { num: 14, text: "        Sinon : inverser c1 ↔ c3 dans la composante de v1 (libère c1)", tip: "Par planarité (théorème de Jordan), la chaîne (c0,c2) isole v1 de v3 !" },
      { num: 15, text: "        Attribuer à g la couleur ainsi libérée", tip: "La région g est colorée avec la couleur libérée sans aucun conflit !" }
    ]
  },

  backtrack: {
    id: 'backtrack',
    name: "Algorithme avec Backtracking (k couleurs)",
    colorsNeeded: null, // utilise le k choisi par l'utilisateur
    description: "Recherche exhaustive en profondeur avec retour sur trace (Backtracking). Tente d'attribuer une des k couleurs disponibles à chaque région (k = « Couleurs à disposition », à droite ; essayez k = 4), et revient en arrière en cas d'impasse.",
    lines: [
      { num: 1, text: "Initialiser la file de visite des régions par parcours (BFS)", tip: "On ordonne les régions selon leur proximité pour colorier de proche en proche." },
      { num: 2, text: "Fonction Colorer(région r, couleurs_dispo) :", tip: "Procédure récursive de coloration." },
      { num: 3, text: "    Si toutes les régions sont colorées : SUCCÈS", tip: "La carte entière est validée sans aucun conflit !" },
      { num: 4, text: "    Déterminer les couleurs disponibles parmi {0..k-1}", tip: "On exclut toutes les couleurs déjà portées par les voisins de r." },
      { num: 5, text: "    Pour chaque couleur candidate c non conflictuelle :", tip: "On tente les couleurs une par une dans l'ordre de la palette." },
      { num: 6, text: "        Assigner la couleur c à la région r", tip: "Application de la couleur c sur la carte." },
      { num: 7, text: "        Si Colorer(région_suivante) réussit : renvoyer Vrai", tip: "Propagation récursive vers les régions voisines." },
      { num: 8, text: "        Effacer la couleur de r (retour sur trace / backtrack)", tip: "Impasse détectée plus loin : on annule et on teste la couleur suivante." },
      { num: 9, text: "    Renvoyer Faux (aucun coloriage possible avec k couleurs)", tip: "Échec sur cette branche : retour à la région précédente." }
    ]
  },

  welshPowell: {
    id: 'welshPowell',
    name: "Algorithme de Welsh-Powell (glouton ordonné)",
    colorsNeeded: null,
    description: "Heuristique gloutonne classique : trie les régions par ordre décroissant de degré, puis attribue chaque couleur séquentiellement à autant de régions indépendantes que possible.",
    lines: [
      { num: 1, text: "Trier les sommets par ordre décroissant de leurs degrés", tip: "Les régions ayant le plus de voisins sont traitées en priorité." },
      { num: 2, text: "Pour chaque couleur c = 0, 1, 2... :", tip: "On remplit la carte couleur par couleur." },
      { num: 3, text: "    Trouver le premier sommet non coloré et lui attribuer c", tip: "Début d'un nouvel ensemble indépendant." },
      { num: 4, text: "    Pour chaque autre sommet non coloré dans l'ordre du tri :", tip: "Parcours des candidats restants." },
      { num: 5, text: "        Si le sommet n'est adjacent à AUCUN sommet de couleur c :", tip: "Vérification d'indépendance avec les sommets déjà peints en c." },
      { num: 6, text: "            Lui attribuer la couleur c", tip: "Ajout du sommet à l'ensemble indépendant de couleur c." },
      { num: 7, text: "Répéter jusqu'à ce que tous les sommets soient colorés", tip: "Fin de l'algorithme lorsque toutes les régions ont une couleur." }
    ]
  },

  dsatur: {
    id: 'dsatur',
    name: "Algorithme DSATUR (Degré de saturation)",
    colorsNeeded: null,
    description: "Heuristique de Brélaz très efficace : à chaque étape, sélectionne le sommet ayant le plus grand nombre de couleurs distinctes parmi ses voisins déjà colorés (degré de saturation maximal).",
    lines: [
      { num: 1, text: "Initialiser le degré de saturation de chaque sommet à 0", tip: "DSAT(v) = nombre de couleurs différentes parmi les voisins colorés de v." },
      { num: 2, text: "Tant qu'il reste des sommets non colorés :", tip: "On colorie un sommet à chaque itération." },
      { num: 3, text: "    Choisir le sommet non coloré r de saturation maximale DSAT", tip: "Sommet le plus contraint : il a le moins de choix de couleurs possibles." },
      { num: 4, text: "    (En cas d'égalité, choisir celui de degré maximal dans le sous-graphe)", tip: "Règle de départage de Brélaz." },
      { num: 5, text: "    Attribuer à r la plus petite couleur libre parmi ses voisins", tip: "Choix glouton de la première couleur disponible." },
      { num: 6, text: "    Mettre à jour le degré de saturation des voisins de r", tip: "La nouvelle couleur peut augmenter le degré de saturation des voisins non encore colorés." },
      { num: 7, text: "Fin : coloration complète obtenue", tip: "DSATUR produit quasi-systématiquement une coloration optimale en pratique." }
    ]
  },

  manual: {
    id: 'manual',
    name: "Mode Manuel (Coloration libre à la souris)",
    colorsNeeded: null,
    description: "Coloriez librement la carte à la souris. Cliquez sur une pastille pour choisir une couleur (ou la gomme), puis cliquez sur une région. Si deux voisines partagent la même couleur, une alerte de conflit est signalée !",
    lines: [
      { num: 1, text: "Sélectionner une couleur dans la palette (ou la gomme 🧽)", tip: "La pastille active est surlignée dans la palette (raccourcis : touches 0–9, E pour la gomme)." },
      { num: 2, text: "Cliquer sur une région de la carte pour lui attribuer cette couleur", tip: "Le coloriage est instantané sur le canvas." },
      { num: 3, text: "Règle d'or : deux régions voisines ne doivent PAS partager la même couleur", tip: "Un message d'erreur et un marqueur rouge indiquent immédiatement tout conflit !" },
      { num: 4, text: "Utiliser la gomme pour décolorer une région (remise en blanc)", tip: "Cliquez sur la gomme puis sur la région à effacer. Ctrl/⌘+Z annule le dernier coup." },
      { num: 5, text: "Défi : colorier toute la carte avec le minimum de couleurs possibles (≤ 4)", tip: "Théorème des 4 couleurs : 4 couleurs suffisent pour toute carte planaire !" }
    ]
  }
};

window.ALGORITHMS_PSEUDOCODE = ALGORITHMS_PSEUDOCODE;

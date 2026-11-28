# Coloration Dynamique de Cartes & Graphes Planaires

Application Web interactive en JavaScript pour l'apprentissage et la visualisation pas à pas des algorithmes de coloration de cartes et de graphes planaires.

Inspirée par les plateformes pédagogiques de Sorbonne Université (dynamic-automaton et dynamic_trees). Les algorithmes reprennent fidèlement le programme Python d'origine (`MapColoring/MapColoring.py`).

## Fonctionnalités

L'interface se décompose en **3 colonnes ergonomiques** :

### 1. Volet Gauche (Sélection & Paramètres)
* **Choix des cartes :**
  - Carte de démonstration (20 régions)
  - Départements de France (97 régions)
  - Globe terrestre (150 régions)
  - Pavage pentagonal (342 régions)
  - Bouton d'importation d'une image personnalisée (PNG/JPG noir et blanc avec segmentation en temps réel)
* **Statistiques géométriques :** Nombre de régions ($|V|$), nombre de frontières ($|E|$), degré maximal et minimal.
* **Choix des algorithmes :**
  - **Algorithme d'Euler (6 couleurs) :** Réduction par fusion des sommets de degré $\le 5$ (effacement de frontière), coloration de base, puis réintroduction arrière sans conflit.
  - **Algorithme de Kempe (5 couleurs) :** Réduction à 5 super-régions, réintroduction et inversion de chaînes de Kempe bicolores en cas de blocage à 5 couleurs.
  - **Algorithme avec Backtracking (k couleurs) :** Recherche exhaustive en profondeur avec retour sur trace en cas d'impasse.
  - **Algorithme de Welsh-Powell :** Heuristique gloutonne avec tri des régions par degrés décroissants.
  - **Algorithme DSATUR :** Heuristique de Brélaz par degré de saturation maximale.
  - **Mode manuel :** coloriage à la souris (ou au doigt). La couleur choisie est mise en surbrillance dans la palette ; colorier deux régions voisines de la même couleur est autorisé mais affiche un message d'erreur et marque le conflit en rouge ; gomme pour remettre une région en blanc ; annulation (`Ctrl/⌘+Z`) ; raccourcis `0`–`9` (couleurs) et `E` (gomme).
* **Options visuelles :**
  - Numéros des régions.
  - Graphe dual (sommets colorés et arêtes) superposé à la carte.
  - **Masquer la carte (graphe seul)** : seule reste la représentation en graphe.
  - **Disposition dynamique (vis-network / pyvis)** : en vue graphe seul, le graphe est animé par [vis-network](https://visjs.github.io/vis-network/), la bibliothèque JavaScript utilisée par pyvis. Les sommets partent de leur position géographique, se réorganisent par simulation physique et peuvent être déplacés à la souris ; un bouton les ramène à la disposition géographique. Algorithmes et mode manuel fonctionnent dans cette vue.
  - **Dessin planaire (sans croisement)** : le graphe dual d'une carte est planaire. Le bouton calcule un plongement planaire (test *Left-Right* de Brandes, porté de networkx), étoile les faces intérieures, essaie plusieurs faces extérieures et applique le dessin barycentrique pondéré de Tutte (garanti sans croisement), puis écarte progressivement les sommets sans jamais créer de croisement.
  - **Édition à la main** : glisser les sommets ; double-clic sur une arête pour ajouter un point de pliage déplaçable, double-clic sur le point pour le supprimer. Le nombre de croisements est affiché en direct et chaque croisement est marqué en rouge.
  - Mise en valeur des frontières fusionnées (et des arêtes contractées dans le graphe).

### 2. Volet Central (Visualisation & Contrôles)
* **Canvas interactif haute performance :**
  - Rendu fluide de la carte qui se colore au fur et à mesure que progresse l'algorithme.
  - Effacement visuel dynamique des frontières fusionnées pendant les réductions et réapparition lors des réintroductions.
  - Clignotement / mise en valeur des chaînes de Kempe lors des échanges bicolores.
  - Navigation complète : Pan (glisser-déposer), Zoom à la molette, boutons de zoom (+ / − / recentrer).
* **Barre de lecture (Player) :**
  - Boutons de commande : Premier (`|◀`), Précédent (`◀`), Lecture/Pause (`▶` / `❚❚`), Suivant (`▶`), Dernier (`▶|`).
  - Curseur temporel (Timeline slider) pour sauter instantanément à n'importe quelle étape.
  - Compteur d'étapes en temps réel (`Étape X / Total`).
  - Réglage de la vitesse de défilement (⏱ 1x à 10x).
  - Bandeau d'explication textuelle de l'action en cours.

### 3. Volet Droit (Palette & Pseudo-code)
* **Nombre de couleurs à disposition :** Champ numérique configurable (**12 par défaut**, modifiable de 2 à 25).
* **Palette de couleurs aléatoires :**
  - Grille de pastilles de couleur générées aléatoirement avec espacement optimal de teinte (Golden Angle).
  - Bouton 🎲 pour générer une nouvelle palette aléatoire à volonté.
  - Personnalisation de chaque couleur par clic sur sa pastille.
  - Compteur du nombre de régions utilisant chaque couleur.
  - Surlignage de la pastille de couleur active manipulée par l'algorithme.
* **Pseudo-code dynamique défilant :**
  - Déroulé clair de l'algorithme sélectionné.
  - Surlignage dynamique de la ligne en cours d'exécution synchronisé avec chaque pas du Player.
  - Encadré explicatif sous le pseudo-code détaillant l'opération mathématique effectuée.
* **Journal de l'algorithme :** Historique défilant de chaque étape effectuée.

## Utilisation

L'application est 100% autonome et ne nécessite aucun serveur ni connexion Internet (vis-network est inclus dans `js/vendor/`) :
1. Ouvrez simplement le fichier [index.html](index.html) dans n'importe quel navigateur Web moderne (Chrome, Firefox, Safari, Edge).
2. Choisissez une carte et un algorithme dans le volet gauche.
3. Cliquez sur **« Lancer la coloration »**.
4. Utilisez la barre de lecture en bas pour mettre en pause, avancer pas à pas ou changer la vitesse.

## Auteur et Licence

* **Auteur :** Antoine Genitrini (Sorbonne Université)
* **Licence :** GNU General Public License v3.0 ([GPL-3.0-or-later](LICENSE))
* **Bibliothèque tierce :** vis-network © visjs contributors, double licence Apache-2.0 / MIT.


```
Coloration/
├── index.html          # Page principale de l'application
├── README.md           # Documentation
├── css/
│   └── style.css       # Feuilles de style modernes et réactives
├── js/
│   ├── maps-data.js    # Données et images des cartes précalculées (Data URLs)
│   ├── palette.js      # Gestionnaire de palette et de couleurs
│   ├── pseudo.js       # Pseudo-codes et explications pédagogiques
│   ├── algorithms.js   # Moteurs des algorithmes (Euler, Kempe, Backtracking, etc.)
│   ├── map-engine.js   # Segmentation, rendu Canvas et Pan & Zoom
│   ├── graph-view.js   # Vue « graphe seul » dynamique (vis-network)
│   ├── planar-layout.js # Planarité (Left-Right), dessin de Tutte, affinage sans croisement
│   ├── player.js       # Contrôleur de lecture pas à pas
│   ├── app.js          # Orchestrateur principal et gestion des événements
│   └── vendor/
│       └── vis-network.min.js  # vis-network 9.1.9 (Apache-2.0 / MIT)
└── images/             # Images des cartes originales et noir & blanc
```

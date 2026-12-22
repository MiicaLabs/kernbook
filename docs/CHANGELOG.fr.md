# Journal des modifications

Traduction française de [CHANGELOG.md](../CHANGELOG.md), affichée dans **Notes de version** quand
l'interface est en français. Chaque version doit y figurer avec les mêmes titres `## [x.y.z] - date`.

## [0.2.0] - 2026-12-22

Dépendances polyglottes, révisions de notebooks et kit de design partagé.

### Nouveautés

- Panneau Paquets pour Rust, Python, TypeScript, JavaScript et Go. Chaque notebook garde son propre
  dossier de paquets dans le dossier de données de l’application. Les options avancées expliquent les
  fonctionnalités, les compléments et les registres, et prévisualisent la commande d’installation.
- Historique de révisions local pour chaque notebook : résumés d’enregistrement, restauration,
  renommage, historique ramifié, page Versions et onglet d’historique de l’Inspecteur avec chronologie
  et diff mot à mot.
- Versions, Récupérer et Publier remplacent le panneau Git.
- Un kit de design au-dessus des primitives shadcn, avec échelle typographique, surfaces, densité,
  bordure active et police de code. Chaque type de notification a son propre aspect.
- Les contrôles d’hygiène refusent les valeurs visuelles hors primitives et kit, imposent un sujet par
  fichier et limitent les fichiers source UI à 300 lignes.

### Améliorations

- Les environnements de paquets atteignent les noyaux et les tâches de fond, et l’état d’installation
  remonte dans l’interface.
- Les fichiers UI de l’espace de travail, des réglages, des paquets, des révisions, des secrets et de la
  coque sont découpés par sujet.
- L’onglet d’historique de l’Inspecteur s’appelle Versions en anglais et en français.

### Correctifs

- L’état SQL et des noyaux est réinitialisé au changement de notebook.
- Les erreurs de sortie de cellule gardent leur style, le séparateur d’insertion est retiré, et
  l’en-tête de la boîte de confirmation s’aligne sur son icône.
- La barre d’état nomme correctement les noyaux Deno et GoNB.
- L’état de redémarrage du noyau vit dans la coque pour que l’alerte de noyau obsolète reste désactivée
  pendant un redémarrage.

### Sécurité

- Les registres de paquets distants exigent HTTPS. Le HTTP simple est autorisé uniquement sur les hôtes
  de boucle locale, et les informations utilisateur sont refusées.
- Les installations de paquets utilisent des commandes fixes sans shell et n’exécutent jamais les
  scripts de cycle de vie. Les scripts de cycle de vie Deno restent désactivés et sont couverts par un
  test explicite.

## [0.1.1] - 2026-12-20

Première version stable : cinq langages, des builds Linux, la synchronisation Git et un nouvel éditeur de notes.

### Nouveautés

- Cinq environnements locaux dans un simple fichier `.md` : Rust (evcxr), Python (ipykernel via `uv`), SQL
  sur un DuckDB intégré, TypeScript et JavaScript (Deno), et Go (gonb).
- Configuration automatique sur macOS pour Rust, Python, Deno et Go, chaque téléchargement étant vérifié
  par un SHA-256 épinglé. Sur Linux, le Doctor indique la commande à lancer pour ce qui manque.
- Notes éditées par blocs : menu `/`, barre de mise en forme, tableaux, listes de tâches et encadrés. Les
  modes Riche, Côte à côte et Brut enregistrent le même Markdown.
- Sorties HTML et SVG isolées, tâches de fond avec barre épinglée et journaux en direct, et un Inspecteur
  avec Variables, Crates et Plan.
- Synchronisation Git : commit, push et pull depuis l'application, avec détection des conflits et
  **Annuler la synchronisation**. Connexion par SSH, par la CLI `gh` ou par le flux d'appareil de GitHub.
- Builds Linux x86_64 (`.deb` et `.AppImage`), avec les secrets dans le Secret Service et les raccourcis
  en `Ctrl`.
- Quatre thèmes (Miica Obsidian, Quiet Studio, Warm Paper, High Contrast) en Auto, Clair et Sombre ;
  interface en anglais et en français ; visite guidée en cinq étapes, à relancer depuis les Réglages.
- Rechercher et remplacer dans toutes les cellules, favoris, arborescence du dossier de travail,
  réorganisation des cellules et enregistrement automatique dans un dossier de confiance.

### Améliorations

- La fenêtre reste masquée jusqu'au premier affichage de l'interface : plus de flash au démarrage.
- Une cellule garde ses 50 000 dernières lignes de sortie.
- Nouvelles pages Runtimes, Doctor, Réglages et accueil.

### Correctifs

- Un noyau ne peut plus être redémarré en Mode restreint, et la confiance est revérifiée avant le
  lancement d'une tâche.
- Arrêter un noyau arrête aussi ses processus auxiliaires, et un noyau bloqué n'empêche plus de quitter.
- La politique de sécurité du contenu bloque les plugins, les URL de base et les envois de formulaire.
- Un nom d'utilisateur Git forgé ne peut plus débloquer le jeton GitHub d'un autre hôte.
- Un secret tronqué dans l'aperçu d'une variable ne montre plus ses premiers caractères.
- Un bloc de code non fermé reste du texte de note et survit à l'enregistrement.

### Notes de plateforme

- macOS 13 ou plus récent, en binaire universel. Installation avec
  `brew install --cask miicalabs/tap/kernbook` ou le `.dmg`. Une build non notarisée demande une fois
  `xattr -dr com.apple.quarantine /Applications/kernbook.app`.
- Linux x86_64 : `sudo apt install ./kernbook_0.1.1_amd64.deb`, ou rendre le `.AppImage` exécutable puis
  le lancer. Vérifier les téléchargements avec `SHA256SUMS.txt`.
- L'identifiant de l'application devient `miica.kernbook.app` : les réglages, les dossiers récents et les
  dossiers approuvés de la bêta repartent de zéro. Les secrets sont conservés.

## [0.1.0-beta.1] - 2026-12-13

Première bêta publique.

### Nouveautés

- Notebooks Markdown qui mêlent notes, SQL intégré, Python et Rust dans un seul fichier.
- Un guide interactif `welcome.md` qui s'ouvre dans l'application.
- Environment Doctor, avec un bouton Configurer par langage. Configurer installe Python et Rust sans
  terminal et sans droits administrateur, dans l'espace de l'utilisateur. Chaque élément affiche ses
  étapes, sa progression et son journal, et chaque téléchargement est vérifié par un SHA-256 épinglé.
- `uv` et `evcxr_jupyter` sont fournis avec l'application : le noyau Rust n'est pas compilé sur la machine.
- Gestionnaire de secrets adossé au trousseau macOS.
- Confiance du dossier de travail : un notebook d'un dossier non approuvé n'exécute rien tant qu'il n'est
  pas approuvé.
- Vue Environnements, Inspecteur et raccourcis clavier.

### Notes de la bêta

- macOS 13 ou plus récent requis. Binaire universel pour Intel et Apple silicon.
- La première configuration de Rust ouvre l'installateur d'Apple si les Xcode Command Line Tools manquent,
  puis reprend seule une fois l'installation terminée.
- Les cellules SQL, Python et Rust s'exécutent ; les notes sont en Markdown.
- Cette bêta n'est ni signée ni notarisée : Gatekeeper bloque le premier lancement. Ouvrir Réglages
  Système, puis Confidentialité et sécurité, et cliquer sur **Ouvrir quand même** à côté de kernbook, ou
  lancer `xattr -dr com.apple.quarantine /Applications/kernbook.app`.

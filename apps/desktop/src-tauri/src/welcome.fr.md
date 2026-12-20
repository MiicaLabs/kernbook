# Bienvenue dans kernbook

Ce carnet est un simple fichier Markdown sur votre disque. Lisez-le, exécutez-le, modifiez-le : une fois `welcome.md` créé, kernbook ne l'écrase plus jamais, donc vos modifications restent.

Chaque section ci-dessous présente une partie de kernbook et se termine par quelque chose à exécuter. La première fois, suivez l'ordre de la page, car les cellules suivantes s'appuient sur les précédentes. **Tout exécuter** dans la barre d'outils fait exactement cela.

## 1. Ce qu'est un carnet

Un carnet est un fichier Markdown. Le texte est du Markdown ordinaire, et une cellule de code est un bloc délimité dont le premier mot nomme le langage : `python`, `rust` ou `sql`. Un même fichier peut tous les mêler. Il reste lisible dans n'importe quel éditeur, dans Git et sur GitHub, et les sorties n'y sont pas écrites.

Survolez une cellule : **+ Code** ou **+ Notes** apparaît dessous pour ajouter une cellule. La pastille de langage dans l'en-tête d'une cellule de code la fait passer de Rust à Python, SQL, TypeScript, JavaScript ou Go.

## 2. Exécuter une cellule

Cliquez dans une cellule de code et appuyez sur **⇧↵** ou **⌘↵**. Le résultat s'affiche sous la cellule et reste là quand vous rouvrez le carnet, jusqu'à la prochaine exécution. **⌘.** interrompt une cellule encore en cours.

Essayez sur celle-ci :

```sql
SELECT 'Bonjour de kernbook' AS salutation;
```

## 3. Notes

Les notes sont des cellules Markdown : titres, listes, liens, tableaux et code entre accents graves. Double-cliquez sur une note pour la modifier, puis appuyez sur **Échap** ou **⇧↵** pour voir le résultat. Servez-vous-en pour expliquer votre code, comme le fait cette page.

## 4. SQL, pas à pas

SQL s'exécute dans une base de données en mémoire qui démarre à votre première cellule SQL. Une requête a besoin d'une table à lire, donc les cellules ci-dessous en créent une d'abord. Exécutez-les dans l'ordre.

**Étape 1. Créer une table.** `CREATE OR REPLACE` permet de relancer cette cellule sans risque : la table repart de zéro.

```sql
CREATE OR REPLACE TABLE sales (
  sold_on DATE,
  item VARCHAR,
  quantity INTEGER,
  unit_price DECIMAL(6, 2)
);
```

Le résultat est vide, car créer une table ne renvoie aucune ligne. La table existe maintenant.

**Étape 2. Ajouter des lignes.** Exécutez cette cellule une seule fois : la relancer ajoute les mêmes lignes une deuxième fois. Repassez par l'étape 1 si vous voulez une table propre.

```sql
INSERT INTO sales VALUES
  ('2026-01-05', 'notebook', 3, 4.50),
  ('2026-01-05', 'pen', 10, 1.20),
  ('2026-01-06', 'notebook', 2, 4.50),
  ('2026-01-07', 'stapler', 1, 12.00),
  ('2026-01-07', 'pen', 6, 1.20);
```

Le résultat est une seule ligne qui donne le nombre de lignes ajoutées.

**Étape 3. L'interroger.** Le résultat est un tableau que vous pouvez faire défiler.

```sql
SELECT item, sum(quantity) AS sold, sum(quantity * unit_price) AS revenue
FROM sales
GROUP BY item
ORDER BY revenue DESC;
```

**Étape 4. Voir ce qui existe.** Le panneau Inspecteur, à droite, liste chaque table avec son nombre de colonnes et de lignes, ici `sales`. Le bouton en haut à droite de la barre d'outils l'affiche ou le masque.

Quelques points sur les cellules SQL :

- Une cellule peut contenir plusieurs instructions séparées par `;`. Elle affiche le résultat de la dernière qui renvoie des lignes.
- Les tables durent toute la session. Elles disparaissent quand vous quittez kernbook ou appuyez sur **Réinitialiser** à côté du moteur SQL dans **Runtimes**.
- Une table affiche ses 500 premières lignes et indique le total.
- Pour interroger un fichier, placez-le dans le dossier ouvert et écrivez `SELECT * FROM 'data.csv'`. Les chemins relatifs partent de ce dossier.

## 5. Python, pas à pas

Python garde ses variables d'une cellule à l'autre : une cellule peut définir des données et la suivante les utiliser.

**Étape 1. Définir des données.**

```python
temperatures = [18.5, 21.0, 19.5, 23.0, 22.5]
print(f"{len(temperatures)} relevés")
```

**Étape 2. Les utiliser dans une autre cellule.** Si cette cellule signale que `temperatures` n'est pas défini, exécutez d'abord l'étape 1.

```python
from statistics import mean

average = mean(temperatures)
print(f"Moyenne : {average:.1f}")
```

L'Inspecteur liste maintenant `temperatures` et `average` avec leur type et leur valeur. La dernière expression d'une cellule s'affiche aussi : une cellule qui se termine par `average` l'affiche sans `print`.

Python demande une installation de Python 3 avec un noyau Jupyter. S'il indique **Non détecté**, **Doctor** dans la barre latérale dit ce qui manque.

## 6. Rust, pas à pas

Les cellules Rust partagent leurs liaisons `let` de la même façon. La première cellule Rust prend un moment, le temps que kernbook démarre le moteur.

**Étape 1. Définir des données.**

```rust
let temperatures = vec![18.5, 21.0, 19.5, 23.0, 22.5];
println!("{} relevés", temperatures.len());
```

**Étape 2. Les utiliser dans une autre cellule.**

```rust
let average = temperatures.iter().sum::<f64>() / temperatures.len() as f64;
println!("Moyenne : {average:.1}");
```

**Étape 3. Ajouter un crate.** Pour utiliser une bibliothèque, tapez `serde_json@1` dans le champ **Ajouter un crate** de l'Inspecteur. kernbook le charge dans la session en cours et l'enregistre dans l'en-tête du carnet, pour qu'il se recharge à la réouverture du fichier. Retirer un crate demande un redémarrage, car une session Rust en cours ne peut pas le décharger.

## 7. Les langages côte à côte

Notes, SQL, Python, Rust, TypeScript, JavaScript et Go se valent : prenez celui qui convient à l'étape en cours. TypeScript et JavaScript s'exécutent avec Deno, et Go avec gonb ; **Runtimes** les installe. Chaque langage garde son propre état : une variable Python n'est pas visible depuis SQL ou Rust. Pour passer des données de l'un à l'autre, écrivez-les dans un fichier du dossier ouvert et relisez-les.

**Runtimes**, dans la barre latérale, montre chaque moteur et permet de l'arrêter ou de le redémarrer. Un redémarrage efface les variables de ce langage, et vous relancez ses cellules depuis le début.

## 8. Dossiers de confiance et Mode restreint

Exécuter du code permet de faire tout ce que votre compte peut faire, donc kernbook vous demande de faire confiance à un dossier avant d'y exécuter quoi que ce soit.

- Dans un dossier **de confiance**, les cellules s'exécutent et les crates se compilent.
- Dans un dossier **en Mode restreint**, vous pouvez lire, modifier et enregistrer des carnets. Aucune cellule ne s'exécute tant que vous n'avez pas choisi **Approuver l’espace de travail** dans le bandeau du haut. **Inspecter les fichiers** permet de parcourir le dossier avant.

Si vous avez ouvert ce fichier dans un dossier en Mode restreint, lisez-le d'abord, puis faites confiance au dossier quand vous voudrez exécuter les cellules ci-dessus.

## 9. Enregistrement et fichiers

- **⌘S** enregistre le carnet et **⇧⌘S** en enregistre une copie ailleurs. **⌘N** crée un carnet et **⌘O** en ouvre un existant.
- Les nouveaux carnets vont dans le dossier indiqué dans **Réglages → Espace de travail et stockage** (**⌘,**), où vous pouvez le changer. Ce fichier se trouve aussi dans ce dossier.
- Un carnet est un seul fichier `.md` : vous pouvez le renommer, le déplacer et le garder dans Git comme n'importe quel fichier.

## 10. Secrets

Appuyez sur **⌘K** pour enregistrer une valeur comme une clé d'API. Python et Rust la lisent comme une variable d'environnement, et elle n'entre jamais dans le fichier du carnet. Un moteur en cours garde son ancien environnement jusqu'à son redémarrage.

## 11. Raccourcis

- **⇧↵** ou **⌘↵** exécute la cellule, et **⌘.** l'interrompt.
- **⌘P** ouvre la palette de commandes.
- **⌘S** enregistre, **⇧⌘S** enregistre une copie, **⌘N** crée un carnet et **⌘O** en ouvre un.
- **⌘K** ouvre les Secrets et **⌘,** ouvre les Réglages.
- **⇧⌘L** bascule entre clair et sombre.

Modifiez ce que vous voulez sur cette page, ou supprimez-la et commencez votre propre carnet avec **⌘N**.

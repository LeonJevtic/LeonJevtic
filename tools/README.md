# Das Profil aus der Seite erzeugen

`render.mjs` holt die englische Fassung von `jevtic.dev` und erzeugt daraus die `README.md` mit den Texten und die Bilder in `assets/`: Baum, Name und Wurzeln ohne Hintergrund, damit sie sich ins helle und dunkle GitHub einfügen, je einmal bewegt und einmal still (für „weniger Bewegung“). Texte also auf der Seite ändern, nicht in der `README.md`.

Die Action in `.github/workflows/update.yml` führt das täglich aus und rendert nur, wenn sich die Seite oder das Skript geändert hat. Unter **Actions > Update profile > Run workflow** geht es sofort, mit `force` auch ohne Änderung.

## Die Wurzeln

`roots.mjs` lässt die Wurzeln mit dem Code der Seite (`sakura/roots.js`) wachsen und zeichnet sie als Vektoren. Am PC laufen sie durch zwei Bilder: Der Anfang liegt unter der Bodenlinie im Bild mit dem Baum, der Rest ist ein eigenes Bild (`roots-*.svg`), das rechts neben dem Text steht. Beide kommen aus demselben Plan, deshalb gehen sie bei jeder Breite ineinander über. `measure()` misst vorher, wo die Überschriften stehen, damit an jeder eine Blüte aufgeht. Am Handy ist neben dem Text kein Platz, dort sind alle Wurzeln im Bild mit dem Baum und `none.svg` steht für das zweite.

## Die Bäume

Die Bäume in `DEVICES` sind eigene Formen für dieses Profil: Ihre Krone passt ganz ins Bild. Andere Formen ergeben sich über `seed`. `cdp.mjs` stammt aus `scripts/checks/` der Seite.

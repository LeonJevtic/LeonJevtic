# Das Profil aus der Seite erzeugen

`render.mjs` holt die englische Fassung von `jevtic.dev` und erzeugt daraus die `README.md` mit den Texten und die Bilder in `assets/`: Baum und Name ohne Hintergrund, damit sie sich ins helle und dunkle GitHub einfügen, je einmal bewegt und einmal still (für „weniger Bewegung“). Texte also auf der Seite ändern, nicht in der `README.md`.

Die Action in `.github/workflows/update.yml` führt das täglich aus und rendert nur, wenn sich die Seite oder das Skript geändert hat. Unter **Actions > Update profile > Run workflow** geht es sofort, mit `force` auch ohne Änderung.

Die Bäume in `DEVICES` sind eigene Formen für dieses Profil: Ihre Krone passt ganz ins Bild. Andere Formen ergeben sich über `seed`. `cdp.mjs` stammt aus `scripts/checks/` der Seite.

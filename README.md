# PagodaSync V1.2

Digital Wire Labeling & Pagoda Management System

Démonstration locale EK0 pour la zone P1. Le catalogue contient 229 références, dont 94 dont l’adresse source ne correspond à aucune Pagoda structurée. Les groupes S01 à S07, la zone P1 et les 135 affectations initiales sont provisoires. IE doit confirmer le rapprochement avec les installations physiques, la symbologie et les valeurs encodées. Les 7 adresses alternatives restent à valider et sont exclues de l’affectation initiale.

## Prérequis Windows

Installez Python 3.12, Node.js 22 ou 24 et Visual Studio Code. Ouvrez le dossier `pagodasync` dans VS Code, puis lancez PowerShell à la racine du projet.

```powershell
python -m venv .venv
.\.venv\Scripts\python.exe -m pip install -r backend\requirements.txt
```

## Installation initiale des données

Placez le dossier privé `pagodasync_import_private` à côté du projet. Il doit contenir un sous-dossier `data` avec ces fichiers issus de l’archive EK0.

- `pagodasync_EK0_229.sqlite3` fournit le catalogue et les affectations initiales. La table `wire_source_details` conserve les caractéristiques sources. La table `candidate_location_validation` documente les emplacements proposés.
- `ek0_229_references_codes_barres.csv` vérifie le catalogue, les valeurs Code 128 et les métadonnées.
- `ek0_135_affectations_pagodas_provisoires.csv` vérifie le rapprochement entre références et ports.
- `ek0_94_emplacements_hors_pagodas.csv` vérifie le classement des adresses hors grille.
- `ek0_7_adresses_alternatives_a_valider.csv` et `ek0_matrice_source_toutes_colonnes.csv` vérifient les adresses alternatives et les références de la matrice.

Les SVG, PNG et PDF de l’archive servent à la validation visuelle. L’application génère les symboles à la demande.

Depuis la racine du projet, exécutez ces commandes **une seule fois par installation**.

```powershell
cd backend
..\.venv\Scripts\python.exe -m app.import_ek0
```

Si vous disposez uniquement du ZIP, indiquez son chemin à l’importateur. Il le lit dans un espace temporaire.

```powershell
..\.venv\Scripts\python.exe -m app.import_ek0 --source "C:\chemin\EK0_PagodaSync_229_Wires_CodesBarres_Complet.zip"
```

L’import valide le schéma, l’intégrité SQLite, les effectifs, les adresses et les correspondances avec les CSV. Si `data/pagodasync.sqlite3` existe, l’importateur crée une sauvegarde SQLite horodatée dans `data/backups`, historique compris. Il installe ensuite la V1.2 dans `data/pagodasync_EK0_229.sqlite3` et refuse une destination existante. Les deux bases ont des historiques indépendants. La base importée contient initialement 147 ports, dont 135 affectés et 12 libres. La capacité nominale de quatre produits par port est distincte de la quantité de stockage de la matrice.

## Terminal 1 — FastAPI

Depuis la racine du projet.

```powershell
cd backend
..\.venv\Scripts\python.exe -m uvicorn app.main:app --host 127.0.0.1 --port 8000
```

FastAPI ouvre la base déjà installée. Le ZIP et les CSV servent à l’installation et aux tests d’intégration. Pour lancer la V1.2 si un serveur V1 était déjà actif, arrêtez-le avec **Ctrl+C**, puis relancez cette commande.

## Terminal 2 — React

Ouvrez un deuxième terminal à la racine du projet. Exécutez `npm.cmd ci` à la première installation.

```powershell
cd frontend
npm.cmd ci
npm.cmd run dev
```

- [Supervision](http://127.0.0.1:5173/admin). La barre latérale et la page **Gestion des Pagodas** donnent accès aux écrans opérateur.
- [Écran opérateur S01](http://127.0.0.1:5173/display/S01) à [S07](http://127.0.0.1:5173/display/S07). Chaque écran présente les 21 ports de sa Pagoda.
- [Documentation Swagger](http://127.0.0.1:8000/docs).

Pour vérifier le WebSocket, ouvrez S04 et une autre Pagoda dans deux onglets opérateur. Dans **Gestion des Pagodas**, choisissez S04, sélectionnez un port et confirmez une nouvelle affectation de démonstration. S04 s’actualise automatiquement, l’autre grille conserve ses références et la modification apparaît dans **Historique**. Arrêtez chaque serveur avec **Ctrl+C**.

## Libération de tous les ports

Dans **Gestion des Pagodas**, sélectionnez la Pagoda, cliquez sur **Libérer tous les ports** et saisissez son code exact. L’opération conserve le projet et le catalogue. Elle enregistre en SQLite un instantané des affectations et une entrée d’historique par port libéré. L’écran opérateur de la Pagoda se met à jour automatiquement.

FastAPI ajoute la table `assignment_clear_snapshots` au premier démarrage après la mise à jour. La restauration des affectations depuis ces instantanés sera traitée séparément. La confirmation par code et le compte de démonstration sont destinés au laboratoire. Une authentification et une autorisation serveur seront nécessaires avant un usage en production.

## Retour arrière

Arrêtez FastAPI. Dans PowerShell, depuis `backend`, démarrez-le en pointant vers l’ancienne base ou vers sa sauvegarde horodatée.

```powershell
$env:PAGODASYNC_DATABASE = (Resolve-Path ..\data\pagodasync.sqlite3).Path
..\.venv\Scripts\python.exe -m uvicorn app.main:app --host 127.0.0.1 --port 8000
```

Pour revenir à la V1.2, arrêtez FastAPI, exécutez `Remove-Item Env:PAGODASYNC_DATABASE`, puis relancez-le. Les modifications enregistrées dans chaque base sont conservées dans cette base.

## Vérification

```powershell
cd backend
..\.venv\Scripts\python.exe -m pytest -q
```

Les tests d’intégration utilisent le dossier privé voisin et une copie SQLite temporaire. Placez les six fichiers dans ce dossier pour exécuter la suite complète.

Dans un terminal ouvert à la racine du projet.

```powershell
cd frontend
npm.cmd run build
```

## Données privées et déploiement futur

Conservez l’archive, les exports et les bases en dehors du versionnement Git. L’ancien CSV de démonstration était déjà suivi dans le dépôt local. Vérifiez son statut et celui des fichiers indexés avant une publication.

Les serveurs sont configurés pour une démonstration sur le PC local. Un déploiement sur Raspberry Pi 4 nécessitera une préparation Linux ARM64, des tests avec les écrans et lecteurs cibles, ainsi qu’une validation IE et une authentification avant tout usage en production. Voir [l’architecture](docs/architecture.md).


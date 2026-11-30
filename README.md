# PagodaSync

Digital Wire Labeling & Pagoda Management System

MVP local pour EK0, zone P1. S03 et ses affectations sont provisoires. Les valeurs et la symbologie des codes-barres restent à confirmer par IE.

## Prérequis Windows

Installez Python 3.12, Node.js 22 ou 24 LTS et Visual Studio Code. Activez l’ajout au PATH dans les installateurs, puis rouvrez VS Code. Vérifiez l’installation dans PowerShell avec `python --version` et `node --version`. Ouvrez ensuite le dossier `pagodasync` dans VS Code.

## Terminal 1 — backend

Depuis la racine du projet, exécutez ces commandes à la première installation.

```powershell
python -m venv .venv
.\.venv\Scripts\python.exe -m pip install -r backend\requirements.txt
```

Lancez ensuite FastAPI.

```powershell
cd backend
..\.venv\Scripts\python.exe -m uvicorn app.main:app --host 127.0.0.1 --port 8000
```

Au premier démarrage, FastAPI lit `data/wires_test_EK0_10_references.csv` en UTF-8 et initialise `data/pagodasync.sqlite3`. Le CSV fourni reprend les dix lignes du fichier `references_et_codes_barres.csv` de l’archive EK0. Les redémarrages conservent les affectations et l’historique. Le CSV doit rester présent à son emplacement pour la validation au démarrage.

## Terminal 2 — frontend

Ouvrez un deuxième terminal à la racine du projet. Utilisez `npm.cmd` dans PowerShell pour éviter de dépendre des règles d’exécution des scripts `.ps1`.

```powershell
cd frontend
npm.cmd ci
npm.cmd run dev
```

- Supervision sur [http://127.0.0.1:5173/admin](http://127.0.0.1:5173/admin).
- Affichage opérateur sur [http://127.0.0.1:5173/display/S03](http://127.0.0.1:5173/display/S03).
- Documentation Swagger sur [http://127.0.0.1:8000/docs](http://127.0.0.1:8000/docs).

Ouvrez les interfaces dans deux onglets. Dans la supervision, choisissez **Gestion des Pagodas**, cliquez sur A01 et sélectionnez une autre référence. Cliquez sur **Vérifier la modification**, puis sur **Confirmer**. Le port change sur l’écran opérateur sans recharger la page. L’entrée correspondante est visible dans **Historique**. Cliquez sur un port affecté côté opérateur pour afficher son code-barres agrandi.

Arrêtez chaque serveur avec **Ctrl+C** dans son terminal. Depuis leurs dossiers respectifs, relancez la commande Uvicorn et `npm.cmd run dev`. L’installation des dépendances est nécessaire à la première utilisation ou après leur modification.

## Vérification

Pour le backend, depuis la racine du projet.

```powershell
cd backend
..\.venv\Scripts\python.exe -m pytest -q
```

Pour le frontend, depuis la racine du projet.

```powershell
cd frontend
npm.cmd run build
```

## Périmètre V1

Le système mémorise la référence active par port et affiche la capacité nominale de quatre produits. Le suivi du nombre de produits et l’authentification industrielle restent à développer. Les deux serveurs sont configurés pour écouter sur le PC local. La compatibilité des codes-barres avec les lecteurs de l’atelier reste à valider avec IE.

La V2 pourra intégrer les affectations validées, l’authentification des superviseurs et un essai sur Raspberry Pi et écrans Android industriels. Voir [l’architecture](docs/architecture.md).


# Architecture de PagodaSync V1.2

Le navigateur ouvre les routes React via Vite. Vite relaie les requêtes `/api` et `/ws` vers FastAPI sur l’interface de bouclage. FastAPI utilise SQLAlchemy et une base SQLite persistante.

## Données

La référence Wire appartient à un projet. La Pagoda appartient au même projet que les références qu’elle peut recevoir. Un port est identifié par une Pagoda, un niveau et une position. Une contrainte d’unicité limite le port à une affectation. Plusieurs ports peuvent utiliser la même référence. La capacité de quatre représente une propriété du port. Les historiques conservent les références avant et après chaque changement, le port, l’heure UTC et l’identifiant du superviseur de démonstration.

Le module d’import contrôle la base SQLite fournie avec l’archive et compare le catalogue, les 135 affectations, les 94 adresses hors Pagoda et les sept alternatives aux CSV privés. Les métadonnées Wire sont lues dans `wire_source_details`. `candidate_location_validation` documente la provenance des affectations provisoires. Le classement hors Pagoda dépend de l’adresse source et reste stable après une modification de démonstration.

L’installation sauvegarde l’ancienne base par l’API de sauvegarde SQLite et publie la nouvelle dans un fichier distinct. FastAPI vérifie la présence du schéma et ouvre la base existante au démarrage. La variable `PAGODASYNC_DATABASE` permet de sélectionner la base V1 pour un retour arrière.

## Synchronisation

La requête PUT modifie ou libère le port, puis écrit l’historique dans la même transaction. Après validation de la transaction, le serveur signale le changement aux connexions WebSocket de la Pagoda concernée. Le navigateur demande alors son état complet. L’écran opérateur demande un instantané complet après l’ouverture de l’abonnement, puis toutes les 15 secondes et au retour sur l’onglet. Chaque requête expire après cinq secondes. Une coupure ou un échec de lecture conserve le dernier instantané et son horodatage avec une alerte, masque le code-barres et relance la connexion après deux secondes. Seul un instantané complet récupéré via l’API avec le WebSocket ouvert restaure l’état connecté. Les changements de référence repérés entre deux instantanés sont mis en évidence pendant deux secondes. Les abonnements WebSocket sont conservés en mémoire dans le processus FastAPI, avec un seul processus serveur pour cette V1.2.

## Évolution

Les modèles déclaratifs et les requêtes ORM facilitent une migration vers PostgreSQL. Les paramètres de connexion, le verrouillage SQLite et la procédure de migration des schémas devront être adaptés. Plusieurs processus ou machines nécessiteraient une diffusion des notifications partagée. Une utilisation en atelier nécessite des affectations approuvées, un contrôle d’accès, une stratégie de sauvegarde et des essais sur le matériel cible.

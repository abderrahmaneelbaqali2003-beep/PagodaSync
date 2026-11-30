# Architecture de PagodaSync V1

Le navigateur ouvre les routes React via Vite. Vite relaie les requêtes `/api` et `/ws` vers FastAPI sur l’interface de bouclage. FastAPI utilise SQLAlchemy et une base SQLite persistante.

## Données

La référence Wire appartient à un projet. La Pagoda appartient au même projet que les références qu’elle peut recevoir. Un port est identifié par une Pagoda, un niveau et une position. Une contrainte d’unicité limite le port à une affectation. Plusieurs ports peuvent utiliser la même référence. La capacité de quatre représente une propriété du port. Les historiques conservent les références avant et après chaque changement, le port, l’heure UTC et l’identifiant du superviseur de démonstration.

L’import transforme les adresses de l’archive en niveaux et positions. Il reprend les valeurs encodées de la source. Une transaction crée S03, ses 21 ports et les références. La présence de S03 indique que cette initialisation a déjà été validée. La validation du CSV vérifie les colonnes, les identifiants, les valeurs Code 128 et les doublons.

## Synchronisation

La requête PUT modifie ou libère le port, puis écrit l’historique dans la même transaction. Après validation de la transaction, le serveur signale le changement aux connexions WebSocket de la Pagoda concernée. Le navigateur demande alors son état complet. Il effectue la même opération à la connexion et à la reconnexion, avec une nouvelle tentative toutes les deux secondes en cas d’indisponibilité. Les abonnements WebSocket sont conservés en mémoire dans le processus FastAPI, avec un seul processus serveur pour cette V1.

## Évolution

Les modèles déclaratifs et les requêtes ORM facilitent une migration vers PostgreSQL. Les paramètres de connexion, le verrouillage SQLite et la procédure de migration des schémas devront être adaptés. Plusieurs processus ou machines nécessiteraient une diffusion des notifications partagée. Une utilisation en atelier nécessite des affectations approuvées, un contrôle d’accès, une stratégie de sauvegarde et des essais sur le matériel cible.


# DUNIA BI — Architecture, Pipeline et UX/UI

## 1. Présentation du projet

### Objectif

Développer une application desktop de Business Intelligence (BI) avec **Tauri 2**, destinée à l’exploration, l’analyse et la visualisation de données, avec un module de prédiction basé sur le Machine Learning.

L’application doit permettre à un utilisateur de connecter ses sources de données, de sélectionner un dataset, de construire des analyses visuelles, de créer des tableaux de bord personnalisés et d’entraîner des modèles prédictifs sans devoir écrire systématiquement du SQL ou du code Python.

Le projet repose sur trois services principaux, indépendants mais interconnectés :

1. **Data Service** — connexion, synchronisation, validation et gestion des datasets.
2. **Analytics & Intelligence Service** — analyse statistique, assistance IA et prédictions.
3. **Visualization & Workspace Service** — création de graphiques, tableaux de bord personnalisables et gestion des espaces de travail.

### Principes fondamentaux

- Architecture modulaire : chaque service possède ses responsabilités et ses interfaces.
- Priorité au traitement local pour limiter les coûts et préserver la confidentialité des données.
- Utilisation du LLM pour comprendre les demandes et préparer des plans d’analyse, pas pour effectuer les calculs numériques.
- Calculs déterministes avec Pandas, NumPy et scikit-learn.
- Personnalisation complète des tableaux de bord.
- Séparation entre données, logique analytique, configuration visuelle et interface utilisateur.
- Possibilité de remplacer un fournisseur IA ou un moteur de visualisation sans réécrire l’application entière.

---

## 2. Stack technique recommandée

| Domaine | Technologie | Responsabilité |
|---|---|---|
| Application desktop | Tauri 2 | Fenêtre native, packaging et intégration système |
| Frontend | React + TypeScript | Interface et composants interactifs |
| Build frontend | Vite | Développement et compilation |
| Design system | Tailwind CSS + shadcn/ui | Composants et cohérence visuelle |
| Graphiques | Apache ECharts | Visualisations interactives et personnalisation |
| Dashboard builder | React Grid Layout | Déplacement, redimensionnement et disposition des widgets |
| Manipulation des données | Pandas + NumPy | Transformation, agrégation et calculs |
| Machine Learning | scikit-learn | Entraînement, évaluation et prédiction |
| IA générative | Groq API | Compréhension du langage naturel et génération de plans JSON |
| IA locale optionnelle | Ollama | Alternative locale au fournisseur cloud |
| Données locales | CSV / Parquet | Cache analytique |
| Métadonnées et configuration | SQLite | Datasets, projets, layouts et modèles enregistrés |
| Connexions aux bases | Adaptateurs SQLAlchemy | Accès aux bases compatibles |
| Communication avec Python | Processus local ou API FastAPI | Interface entre le frontend/Tauri et le moteur Python |

Documentation technique :

- Tauri : https://v2.tauri.app/start/frontend/
- Apache ECharts : https://echarts.apache.org/handbook/en/concepts/style/
- React Grid Layout : https://github.com/react-grid-layout/react-grid-layout
- scikit-learn : https://scikit-learn.org/stable/
- Groq : https://console.groq.com/docs

### Pourquoi Apache ECharts ?

ECharts est adapté à une application BI qui doit proposer plusieurs types de visualisations : courbes, histogrammes, graphiques circulaires, nuages de points, cartes thermiques et autres représentations analytiques.

Il permet notamment de configurer :
- Les couleurs des séries et des éléments.
- Les axes, les légendes, les étiquettes et les infobulles.
- Les palettes globales et les thèmes.
- Le zoom, les interactions et certaines fonctions d’exploration.

La personnalisation visuelle doit être exposée dans ton interface, au lieu de demander à l’utilisateur de modifier directement les options techniques d’ECharts.

### Pourquoi React Grid Layout ?

ECharts gère le rendu des graphiques, mais ne doit pas gérer la disposition globale du tableau de bord.

React Grid Layout prend en charge :
- Le déplacement des graphiques par glisser-déposer.
- Le redimensionnement des widgets.
- Les contraintes de dimensions et de position.
- La sauvegarde et la restauration du layout.
- Les dispositions adaptées à différentes tailles d’écran.

Cette séparation évite de mélanger le moteur de visualisation avec le système de mise en page.

---

## 3. Architecture générale

```mermaid
flowchart TD
    UI["Frontend React + TypeScript"]
    TAURI["Tauri Core"]
    DS["Data Service"]
    AS["Analytics & Intelligence Service"]
    VS["Visualization & Workspace Service"]
    DB["Sources : PostgreSQL, MySQL, SQLite..."]
    CACHE["Cache CSV / Parquet"]
    META["SQLite : métadonnées et configurations"]
    GROQ["Groq API / Ollama"]
    PY["Pandas + NumPy"]
    ML["scikit-learn"]
    ECHARTS["Apache ECharts"]
    GRID["React Grid Layout"]

    UI <--> TAURI
    TAURI <--> DS
    TAURI <--> AS
    TAURI <--> VS

    DB --> DS
    DS --> CACHE
    DS --> META

    CACHE --> PY
    AS <--> GROQ
    AS --> PY
    PY --> ML
    PY --> VS
    ML --> VS

    VS --> GRID
    VS --> ECHARTS
    META <--> VS
```

### Règle d'architecture

Les trois services doivent communiquer au moyen de contrats clairement définis : objets JSON versionnés, interfaces TypeScript et fonctions Python documentées.

Le frontend ne doit pas accéder directement aux bases de données, et le LLM ne doit pas pouvoir exécuter arbitrairement du code Python.

Le Data Service fournit des données et des métadonnées. Le service analytique transforme les demandes en résultats. Le Workspace Service organise les résultats et leur présentation.

---

# 4. Service 1 — Data Service

## Responsabilité

Centraliser la connexion aux sources de données, l'importation, la synchronisation, la validation et la mise à disposition des datasets.

### Pipeline

```mermaid
flowchart TD
    A["Ajouter une source"]
    B["Configurer la connexion"]
    C["Tester les accès"]
    D["Découvrir les tables"]
    E["Importer ou synchroniser"]
    F["Valider les données"]
    G["Publier une version valide"]
    H["Enregistrer les métadonnées"]
    I["Rendre le dataset disponible"]

    A --> B --> C --> D --> E --> F
    F -->|Valide| G --> H --> I
    F -->|Erreur| J["Journaliser l'erreur"]
```

### Fonctionnalités

- Connexion à PostgreSQL, MySQL, SQLite et, ultérieurement, à d'autres sources.
- Importation manuelle de fichiers CSV.
- Synchronisation planifiée, par exemple toutes les dix minutes.
- Détection des colonnes, des types de données et des valeurs manquantes.
- Gestion des erreurs de connexion et des versions de datasets.
- Affichage du dernier rafraîchissement et de l'état de synchronisation.
- Gestion des permissions et des sources en lecture seule.

### Stratégie de cache

Les datasets fréquemment utilisés doivent être conservés dans un cache local. CSV convient à l'importation et à l'interopérabilité ; Parquet est intéressant pour les datasets plus volumineux ou les lectures analytiques répétées.

La synchronisation doit se dérouler dans un fichier temporaire. La nouvelle version ne remplace la version active qu'après validation réussie. En cas d'échec, l'application conserve la dernière version valide et signale que les données peuvent être obsolètes.

Pour les premières versions, privilégier un export complet simple et fiable. Ajouter la synchronisation incrémentale lorsque la source permet de détecter correctement les modifications et les suppressions.

### Métadonnées d'un dataset

```json
{
  "dataset_id": "sales_001",
  "name": "Ventes",
  "source_type": "postgresql",
  "format": "parquet",
  "schema_version": 1,
  "dataset_version": 12,
  "sync_interval_seconds": 600,
  "status": "available",
  "last_successful_sync": "2026-10-16T18:00:00"
}
```

Cet exemple représente la structure souhaitée ; les dates réelles doivent être produites par le service.

### Interface utilisateur du Data Service

L'écran **Data Sources** présente :

- Une liste des sources connectées.
- Un bouton « Add source ».
- Un catalogue de datasets.
- Le nombre de lignes, les colonnes et les types détectés.
- La date de dernière synchronisation.
- Les états `Available`, `Syncing`, `Stale` et `Error`.
- Un aperçu tabulaire et les statistiques descriptives de base.

---

# 5. Service 2 — Analytics & Intelligence Service

## Responsabilité

Transformer une question ou une configuration analytique en opérations validées, exécuter les calculs et fournir des résultats fiables. Ce service regroupe les analyses statistiques, l'assistance LLM et le Machine Learning.

Il doit être subdivisé en trois modules internes.

### 5.1. Module A — Analyse déterministe

Technologies : Pandas et NumPy.

Fonctionnalités initiales :

- Statistiques descriptives.
- Comptages et fréquences.
- Filtres et tris.
- Agrégations et regroupements.
- Jointures entre datasets autorisés.
- Calcul de KPI.
- Comparaison de périodes.
- Corrélations.
- Analyse de tendances.
- Détection simple d'anomalies.

Le moteur doit posséder un catalogue d'opérations autorisées. Une analyse est décrite par un plan structuré, validé avant son exécution.

### 5.2. Module B — Assistance IA avec Groq

Le LLM comprend la question de l'utilisateur, identifie le dataset pertinent et génère un plan analytique JSON.

Exemple de demande :

> Compare le chiffre d'affaires mensuel de cette année avec celui de l'année dernière.

Pipeline :

```mermaid
flowchart TD
    A["Question utilisateur"]
    B["Construire le contexte du dataset"]
    C["Appel au LLM"]
    D["Plan JSON"]
    E["Validation du plan"]
    F["Exécution Pandas"]
    G["Vérification des résultats"]
    H["Présentation des résultats"]
    I["Explication en langage naturel"]

    A --> B --> C --> D --> E --> F --> G --> H
    G --> I
```

Le contexte transmis au modèle doit rester compact : noms des colonnes, types, descriptions utiles, relations autorisées et catalogue d'opérations. Il n'est généralement pas nécessaire d'envoyer le CSV entier au modèle.

Exemple de plan :

```json
{
  "operation": "group_aggregate",
  "dataset": "sales",
  "group_by": ["month"],
  "metrics": [
    {
      "column": "revenue",
      "function": "sum",
      "alias": "total_revenue"
    }
  ],
  "filters": [
    {
      "column": "year",
      "operator": "in",
      "value": [2025, 2026]
    }
  ]
}
```

Le moteur vérifie l'existence des colonnes, les types, les permissions, les opérateurs et les limites de calcul. Il rejette les plans invalides au lieu de les exécuter.

Les calculs restent réalisés par Pandas/NumPy. Le LLM interprète ensuite les résultats calculés et peut en produire une synthèse en langage naturel.

### 5.3. Module C — Machine Learning avec scikit-learn

Le module prédictif doit rester indépendant de la génération de plans d'analyse.

Pipeline général :

```mermaid
flowchart TD
    A["Sélection du dataset"]
    B["Choix de la cible à prédire"]
    C["Définition des variables"]
    D["Préparation des données"]
    E["Séparation train / test"]
    F["Entraînement du modèle"]
    G["Évaluation"]
    H{"Qualité acceptable ?"}
    I["Enregistrer le modèle"]
    J["Prédire sur de nouvelles données"]
    K["Afficher prédictions et incertitude"]

    A --> B --> C --> D --> E --> F --> G --> H
    H -->|Oui| I --> J --> K
    H -->|Non| L["Revoir les variables ou le modèle"]
    L --> D
```

#### Types de prédictions à prendre en charge

| Besoin | Famille de modèles |
|---|---|
| Prévoir une valeur numérique | Régression |
| Prédire une catégorie | Classification |
| Identifier des groupes naturels | Clustering |
| Estimer une évolution temporelle | Modèle de prévision temporelle avec variables adaptées |

Pour les prévisions temporelles, il faut préparer correctement les dates, les retards, la saisonnalité et les variables explicatives. La séparation des données doit respecter l'ordre chronologique afin d'éviter les fuites de données.

#### Fonctions nécessaires

- Sélection de la variable cible.
- Sélection des variables explicatives.
- Détection des valeurs manquantes.
- Encodage des variables catégorielles.
- Normalisation si le modèle l'exige.
- Séparation entraînement/test.
- Comparaison de modèles de référence.
- Métriques adaptées à la tâche.
- Sauvegarde des modèles entraînés.
- Historique des entraînements et de leurs métriques.
- Prédiction sur de nouvelles données compatibles.

Exemples de métriques :

- Régression : MAE, RMSE et \(R^2\).
- Classification : précision, rappel, F1-score et matrice de confusion.
- Clustering : métriques de qualité adaptées et interprétation des groupes.

L'application doit présenter les performances du modèle et les limites de la prédiction. Elle ne doit pas afficher une prédiction comme une certitude.

#### Persistance des modèles

Chaque modèle enregistré doit être associé à sa configuration, sa version, au dataset d'entraînement et aux métriques obtenues.

`joblib` peut convenir pour un prototype local, mais les fichiers sérialisés avec pickle/joblib ne doivent être chargés que s'ils proviennent d'une source de confiance : leur chargement peut exécuter du code. Pour une architecture exigeant davantage de sécurité, évaluer `skops.io` ou ONNX selon les modèles utilisés.

Référence : https://scikit-learn.org/stable/model_persistence.html

### Interface utilisateur du service analytique

L'écran **Analysis Studio** propose :

- Une zone de question en langage naturel.
- Un sélecteur de dataset.
- Un aperçu du plan d'analyse avant exécution.
- Un constructeur visuel de filtres, dimensions et métriques.
- Un historique des analyses.
- Un aperçu tabulaire des résultats.
- Un bouton pour ajouter un résultat au dashboard.
- Un espace séparé pour créer, entraîner et évaluer des modèles prédictifs.

---

# 6. Service 3 — Visualization & Workspace Service

## Responsabilité

Permettre à l'utilisateur de transformer les résultats analytiques en visualisations et de les organiser dans des tableaux de bord personnalisables.

Ce service doit séparer quatre éléments :

1. Les données et résultats.
2. La configuration du graphique.
3. La position et les dimensions du widget.
4. Les paramètres du workspace.

## 6.1. Création des graphiques

L'utilisateur peut créer un graphique de deux manières :

- **Manuellement** : choisir le dataset, les dimensions, les métriques et le type de graphique.
- **Avec l'IA** : demander une visualisation en langage naturel, puis modifier la proposition.

Types de graphiques prioritaires :

- KPI cards.
- Bar charts.
- Line charts.
- Pie/donut charts.
- Scatter plots.
- Tables de données.
- Heatmaps.
- Histogrammes.

La disponibilité des types de graphiques dépendra du format des données et de la configuration de l'application.

## 6.2. Éditeur de dashboard

Le dashboard utilise React Grid Layout pour organiser les widgets, et ECharts pour les dessiner.

Chaque widget possède :

- Un identifiant stable.
- Un titre.
- Un type de visualisation.
- Une référence au dataset.
- Une configuration analytique.
- Des options de style.
- Une position et des dimensions.
- Des actions de duplication, suppression et configuration.

L'utilisateur doit pouvoir :

- Déplacer les graphiques librement dans la grille.
- Redimensionner chaque widget.
- Ajouter, supprimer et dupliquer un graphique.
- Réorganiser le dashboard.
- Choisir ses couleurs et palettes.
- Modifier les titres, légendes, axes et étiquettes.
- Activer ou désactiver certaines séries.
- Appliquer un thème global clair ou sombre.
- Sauvegarder plusieurs dashboards.
- Retrouver la disposition à la réouverture du projet.

Le déplacement doit s'effectuer par une poignée visible dans l'en-tête du widget. Les interactions avec les graphiques — zoom, sélection, survol — ne doivent pas déplacer accidentellement le widget.

## 6.3. Personnalisation des couleurs

Le panneau **Chart Appearance** doit exposer des réglages accessibles :

- Couleur principale.
- Palette multicolore.
- Couleur d'arrière-plan du graphique.
- Couleur des textes et des axes.
- Couleurs des séries individuelles.
- Opacité des zones et des remplissages.
- Couleurs des bordures et des grilles.
- Mode automatique ou manuel.

Un sélecteur de couleur HEX/RGB peut être complété par une palette de couleurs prédéfinies.

Il faut enregistrer les réglages sous forme de configuration JSON indépendante d'ECharts. Le frontend convertit ensuite cette configuration vers les options ECharts nécessaires.

## 6.4. Modèle de configuration d'un widget

```json
{
  "widget_id": "chart_revenue_monthly",
  "title": "Monthly Revenue",
  "type": "line",
  "dataset_id": "sales_001",
  "query": {
    "group_by": ["month"],
    "metrics": [
      {
        "column": "revenue",
        "function": "sum"
      }
    ]
  },
  "appearance": {
    "palette": ["#6478F9", "#20BFA9"],
    "background": "#FFFFFF",
    "show_legend": true,
    "show_grid": true
  },
  "layout": {
    "x": 0,
    "y": 0,
    "w": 6,
    "h": 4
  }
}
```

Cette structure est un contrat applicatif, et non une configuration ECharts directement exécutable. Elle devra être validée et convertie par le frontend.

## 6.5. Sauvegarde du workspace

Le workspace stocke les références aux datasets, les widgets, leurs configurations et leur disposition. Il ne doit pas dupliquer les datasets complets à chaque création de dashboard.

Les métadonnées et layouts peuvent être enregistrés dans SQLite. Les résultats intermédiaires peuvent être mis en cache selon leur version de dataset, leurs paramètres et les permissions de l'utilisateur.

Lorsqu'une synchronisation actualise les données, les widgets doivent pouvoir recalculer leurs résultats sans perdre leur configuration visuelle.

---

# 7. Description du UI/UX moderne et professionnel

## Direction artistique

L'application doit évoquer un outil analytique professionnel, sobre et précis, plutôt qu'un tableau de bord surchargé.

### Principes visuels

- Interface claire par défaut, avec mode sombre disponible.
- Palette neutre : gris, blanc cassé et surfaces discrètes.
- Une couleur d'accent principale pour les actions et les éléments actifs.
- Typographie lisible et hiérarchie visuelle nette.
- Espacement cohérent et bordures légères.
- Animations courtes et fonctionnelles.
- Couleurs sémantiques cohérentes pour les états de synchronisation, les erreurs et les résultats.
- Contraste suffisant et navigation au clavier.

### Structure générale de l'application

```text
┌──────────────────────────────────────────────────────────────────┐
│ Logo   Workspace / Dashboard              Search   Help   Profile│
├──────────────┬───────────────────────────────────────────────────┤
│              │ Breadcrumbs / Current project                     │
│  Navigation  ├───────────────────────────────────────────────────┤
│              │                                                   │
│  Overview    │  Page title                 Refresh / Share / ... │
│  Data        │                                                   │
│  Analysis     │  KPI cards                                      │
│  Predictions │                                                   │
│  Dashboards  │  ┌──────────────────┐ ┌───────────────────────┐  │
│  Models      │  │                  │ │                       │  │
│  Settings    │  │    Chart A       │ │       Chart B         │  │
│              │  │                  │ │                       │  │
│              │  └──────────────────┘ └───────────────────────┘  │
│              │                                                   │
│              │  ┌────────────────────────────────────────────┐   │
│              │  │              Data table                    │   │
│              │  └────────────────────────────────────────────┘   │
└──────────────┴───────────────────────────────────────────────────┘
```

Ce schéma représente la structure logique, pas une maquette pixel-perfect.

## Pages principales

### A. Overview

Une page d'accueil qui présente :

- Les datasets disponibles.
- Les dernières synchronisations.
- Les dashboards récemment ouverts.
- Les analyses récentes.
- Les modèles prédictifs enregistrés.
- Les éventuelles erreurs à traiter.

Éviter les KPI arbitraires : les indicateurs affichés doivent venir des données et des activités réellement enregistrées.

### B. Data Sources

Un écran destiné à connecter les sources, parcourir les datasets, inspecter les colonnes et suivre les synchronisations.

### C. Analysis Studio

Un environnement pour explorer les données et créer des analyses, avec une zone de conversation IA et un éditeur de plan analytique.

### D. Dashboard Builder

L'écran principal de visualisation, avec :

- Une zone de travail à grille.
- Une barre d'outils pour ajouter des widgets.
- Un panneau de propriétés.
- Une action d'annulation/rétablissement.
- Une sauvegarde explicite ou automatique avec indicateur d'état.
- Une prévisualisation et un mode présentation.

Le panneau de propriétés peut s'ouvrir à droite lorsqu'un widget est sélectionné, sans masquer inutilement le dashboard.

### E. Prediction Studio

Une interface guidée :

1. Choisir le dataset.
2. Choisir la cible.
3. Sélectionner les variables.
4. Configurer l'entraînement.
5. Lancer l'entraînement.
6. Examiner les métriques.
7. Sauvegarder le modèle.
8. Générer des prédictions.
9. Visualiser les résultats et les exporter.

L'interface doit signaler clairement la différence entre les données historiques et les valeurs prédites.

### F. Model Registry

Un catalogue des modèles entraînés, contenant leur type, leur version, leur date de création, leur dataset de référence, leurs métriques et leur statut.

---

# 8. Organisation du projet

Une structure possible pour séparer le frontend, le cœur Tauri et les services Python :

```text
mini-bi/
├── src/                         # Frontend React
│   ├── app/
│   ├── components/
│   │   ├── ui/
│   │   ├── charts/
│   │   ├── dashboard/
│   │   └── data-table/
│   ├── features/
│   │   ├── data-sources/
│   │   ├── analysis/
│   │   ├── predictions/
│   │   └── workspaces/
│   ├── services/
│   ├── schemas/
│   ├── stores/
│   └── types/
│
├── src-tauri/                   # Noyau desktop Tauri
│   ├── src/
│   ├── capabilities/
│   └── tauri.conf.json
│
├── python-engine/
│   ├── app/
│   │   ├── data_service/
│   │   │   ├── connectors/
│   │   │   ├── sync/
│   │   │   └── registry/
│   │   ├── analytics_service/
│   │   │   ├── operations/
│   │   │   ├── ai/
│   │   │   └── ml/
│   │   ├── workspace_service/
│   │   └── contracts/
│   ├── tests/
│   └── pyproject.toml
│
├── migrations/
├── docs/
└── README.md
```

Cette arborescence est indicative. Les modules doivent pouvoir être testés indépendamment, même si le MVP les déploie dans un seul processus applicatif.

## Communication entre les composants

Le frontend React appelle des commandes Tauri ou une interface locale strictement contrôlée. Le moteur Python reçoit des requêtes structurées et retourne des résultats JSON.

Deux stratégies de lancement sont possibles :

- **Sidecar Python** : Tauri lance un exécutable Python empaqueté avec l'application. C'est un bon choix pour une application desktop distribuable.
- **Service local HTTP** : Python expose une API locale, par exemple avec FastAPI. Cette solution facilite les tests et la séparation des services, mais exige de sécuriser l'accès local, les ports et le cycle de vie du processus.

Pour un MVP desktop, je privilégierais un moteur Python empaqueté en sidecar, avec des contrats JSON versionnés. Une API HTTP locale peut être ajoutée si les besoins d'intégration le justifient.

---

# 9. Contrats entre les trois services

Les services doivent échanger des objets explicites, et non dépendre de l'état interne des autres modules.

| Contrat | Producteur | Consommateur |
|---|---|---|
| Dataset metadata | Data Service | Analytics, Workspace |
| Dataset reference/version | Data Service | Analytics |
| Analysis plan | Analytics / LLM | Analytical Executor |
| Analysis result | Analytical Executor | Workspace |
| Prediction job | Analytics / ML | Prediction Studio |
| Prediction result | ML module | Workspace |
| Widget configuration | Workspace | ECharts adapter |
| Dashboard layout | Workspace | React Grid Layout |
| Workspace definition | Workspace | Stockage local |

### Gestion des versions

Chaque résultat analytique doit conserver au minimum :

- La référence du dataset.
- La version des données utilisées.
- L'opération et les paramètres.
- L'horodatage d'exécution.
- Le statut et les éventuelles erreurs.

Cela permet de comprendre pourquoi un résultat change après une synchronisation.

---

# 10. Sécurité et fiabilité

- Utiliser des comptes de base de données en lecture seule lorsque c'est suffisant.
- Ne pas enregistrer les clés Groq en dur dans le code frontend ou dans le dépôt Git.
- Stocker les secrets localement avec un mécanisme approprié au système d'exploitation.
- Limiter les opérations analytiques à un catalogue autorisé.
- Valider tous les plans JSON avant exécution.
- Ne jamais évaluer du code Python généré librement par le LLM.
- Imposer des limites de durée, de mémoire et de volume aux opérations.
- Conserver la dernière version valide d'un dataset en cas d'échec de synchronisation.
- Séparer les données sensibles des informations transmises au fournisseur IA.
- Vérifier les permissions avant chaque opération et chaque export.
- Traiter les fichiers de modèles sérialisés comme des fichiers potentiellement dangereux.
- Journaliser les erreurs et les opérations importantes sans enregistrer inutilement des données confidentielles.

---

# 11. Plan de développement progressif

## Phase 1 — Fondation desktop

- Initialiser Tauri 2 avec React, TypeScript et Vite.
- Construire le design system et la navigation.
- Définir les contrats entre frontend et moteur Python.
- Ajouter SQLite pour les métadonnées.
- Mettre en place les tests unitaires de base.

**Livrable :** application desktop avec navigation fonctionnelle.

## Phase 2 — Data Service

- Importer des CSV.
- Inspecter les colonnes et les types.
- Construire le catalogue de datasets.
- Ajouter un premier connecteur PostgreSQL.
- Mettre en place le cache et la synchronisation.
- Afficher les statuts et les erreurs.

**Livrable :** données accessibles et actualisables.

## Phase 3 — Analyse déterministe

- Développer les opérations Pandas.
- Ajouter les filtres, agrégations, KPI et comparaisons.
- Valider les plans JSON.
- Construire l'interface Analysis Studio.
- Tester les calculs sur des datasets connus.

**Livrable :** moteur d'analyse fiable, utilisable sans LLM.

## Phase 4 — Visualisation et dashboards

- Intégrer Apache ECharts.
- Ajouter React Grid Layout.
- Créer les types de graphiques prioritaires.
- Développer le panneau de personnalisation.
- Sauvegarder et restaurer les dashboards.
- Ajouter les actions de duplication, suppression et annulation.

**Livrable :** éditeur de dashboards interactif.

## Phase 5 — IA générative

- Ajouter le connecteur Groq.
- Définir les prompts et le format de sortie.
- Générer les plans d'analyse.
- Valider les réponses et gérer les erreurs.
- Ajouter une explication en langage naturel des résultats.
- Prévoir un mécanisme de remplacement par Ollama.

**Livrable :** analyse assistée par langage naturel.

## Phase 6 — Machine Learning

- Construire le pipeline de préparation des données.
- Ajouter régression et classification.
- Présenter les métriques et les résultats.
- Sauvegarder les modèles et leurs métadonnées.
- Ajouter les prédictions et les graphiques de comparaison.

**Livrable :** Prediction Studio opérationnel.

## Phase 7 — Stabilisation

- Ajouter les tests d'intégration.
- Optimiser les caches et les calculs volumineux.
- Vérifier les permissions et le stockage des secrets.
- Tester le packaging Windows.
- Ajouter les logs, les migrations et la gestion des erreurs.

**Livrable :** version distribuable et maintenable.

---

# 12. Périmètre conseillé pour le MVP

Pour éviter de construire trop de fonctionnalités simultanément, la première version devrait se limiter à :

- Un connecteur PostgreSQL et l'importation CSV.
- Un catalogue de datasets avec synchronisation.
- Un moteur d'analyse Pandas avec un nombre limité d'opérations.
- Groq pour transformer les questions en plans JSON.
- ECharts avec quatre ou cinq types de graphiques.
- React Grid Layout pour déplacer et redimensionner les widgets.
- Personnalisation des couleurs et sauvegarde des dashboards.
- Un premier pipeline de régression avec scikit-learn.
- Une interface desktop claire et cohérente.

Les connecteurs supplémentaires, les prévisions temporelles avancées, les permissions multi-utilisateurs et les visualisations spécialisées pourront être ajoutés progressivement.

## Conclusion

Le point essentiel est de **ne pas confondre les trois responsabilités principales** :

- Le Data Service garantit la disponibilité et la cohérence des données.
- L'Analytics & Intelligence Service produit des résultats fiables et des prédictions évaluées.
- Le Visualization & Workspace Service permet d'explorer ces résultats et de construire des dashboards personnalisés.

Avec React Grid Layout, Apache ECharts et un moteur Python séparé, l'application peut proposer une expérience de BI moderne sans coupler l'interface aux calculs ou au fournisseur IA. Cette architecture garde le projet modulaire, testable et extensible tout en permettant de commencer avec un MVP relativement léger.
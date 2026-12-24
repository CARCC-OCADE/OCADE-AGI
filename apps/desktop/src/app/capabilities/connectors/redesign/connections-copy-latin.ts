import type { ConnectionsCopy } from './connections-copy'

export const fr: ConnectionsCopy = {
  badges: { destructive: 'Destructif', off: 'Désactivé', read: 'Lecture', write: 'Écriture' },
  bulk: {
    discard: 'Annuler',
    save: 'Enregistrer',
    someOn: 'Certains activés',
    turnAllOff: 'Tout désactiver',
    turnAllOn: 'Tout activer'
  },
  card: {
    add: 'Ajouter',
    connect: 'Connecter',
    connected: 'Connectée',
    manage: 'Gérer',
    menu: 'Plus d’options',
    reconnect: 'Reconnecter',
    refreshTools: 'Actualiser la liste d’outils',
    remove: 'Supprimer',
    waiting: 'En attente de connexion'
  },
  categories: {
    'customers-growth': {
      name: 'Clients et croissance',
      subtitle: 'Marketing, ventes et assistance.'
    },
    'data-analytics': {
      name: 'Données et analyses',
      subtitle: 'Comprendre votre produit et vos données.'
    },
    'design-content': {
      name: 'Design et contenu',
      subtitle: 'Créer, concevoir et publier.'
    },
    engineering: {
      name: 'Ingénierie',
      subtitle: 'Développer, héberger et surveiller.'
    },
    money: {
      name: 'Argent',
      subtitle: 'Paiements, banque et investissements.'
    },
    reference: {
      name: 'Référence',
      subtitle: 'Trouver des réponses sans quitter la conversation.'
    },
    'travel-fitness': {
      name: 'Voyages et forme',
      subtitle: 'Planifier des trajets et suivre vos entraînements.'
    },
    'work-productivity': {
      name: 'Travail et productivité',
      subtitle: 'Documents, projets, réunions et les applis de votre équipe.'
    }
  },
  errors: {
    connectBody: 'Vérifiez que vous avez terminé la connexion, puis réessayez.',
    loadBody: 'Vos applis n’ont pas pu être vérifiées. Ce qui était déjà chargé reste affiché.',
    loadTitle: 'Impossible de charger les connexions',
    tryAgain: 'Réessayer'
  },
  filters: {
    addMcpServer: 'Ajouter un serveur MCP',
    allCategories: 'Toutes les catégories',
    backToConnections: 'Connexions',
    button: 'Filtres',
    categories: 'Catégories',
    categoryChipLabel: 'Catégorie',
    chooseOne: 'Choisissez-en un',
    clear: 'Tout effacer',
    findCategory: 'Trouver une catégorie',
    noResultsBody: 'Rien ne correspond à ces filtres. Effacez-les pour voir toutes les applis.',
    noResultsQuery: query => `Rien ne correspond à « ${query} ». Essayez une autre recherche ou effacez vos filtres.`,
    noResultsTitle: 'Aucune connexion ne correspond',
    resultCount: count => `${count} connexion${count === 1 ? '' : 's'}`,
    searchCategory: name => `Rechercher ${name}`,
    selectedCount: count => `${count} sélectionné${count === 1 ? '' : 's'}`,
    showConnections: count => `Afficher ${count} connexion${count === 1 ? '' : 's'}`,
    status: 'Statut',
    statusAny: 'Toutes',
    statusChipLabel: 'Statut',
    statusConnected: 'Connectées',
    statusNotConnected: 'Non connectées',
    title: 'Filtres'
  },
  page: {
    appsTab: 'Applis',
    subtitle: 'Les applis et outils que Ocade peut utiliser pour vous.',
    title: 'Connexions'
  },
  search: { clear: 'Effacer la recherche', placeholder: 'Rechercher des connexions' },
  sections: {
    connected: 'Connectées',
    other: 'Autres applis',
    seeAll: count => `Voir les ${count}`,
    suggested: 'Suggestions pour vous'
  },
  sheet: {
    availableSubtitle: 'En pause pour tous les agents ; restez connecté.',
    availableToAgents: 'Disponible pour les agents',
    cancelConnection: 'Annuler la connexion',
    close: 'Fermer',
    connected: 'Connectée',
    facetDescriptions: {
      destructive: 'Suppression définitive',
      read: 'Lecture seule',
      write: 'Créer et modifier'
    },
    finishSignIn: 'Terminer la connexion',
    finishSignInBody: app => `Approuvez l’accès sur la page ${app} dans votre navigateur, puis revenez ici.`,
    permissionsTooltip: app =>
      `${app} définit si chaque outil est en Lecture, Écriture ou Destructif. Vous choisissez ceux qui sont activés.`,
    reopenSignIn: 'Rouvrir la page de connexion',
    reviewAll: count => `Vérifier les ${count}`,
    signInBody: app => `Ouvre ${app} dans votre navigateur. Ocade ne voit jamais votre mot de passe.`,
    signInWith: app => `Se connecter avec ${app}`,
    toolPermissions: 'Autorisations des outils',
    toolsCount: count => `${count} outil${count === 1 ? '' : 's'}`,
    waitingFor: app => `En attente de ${app}…`
  },
  subgroups: {
    'ai-media-presentations': 'IA, médias et présentations',
    'automation-ai-apis': 'Automatisation, IA et API',
    'bi-search-warehouses': 'BI, recherche et entrepôts',
    'code-review-ci': 'Revue de code et CI',
    communication: 'Communication',
    'customer-support': 'Assistance client',
    'design-whiteboards': 'Design et tableaux blancs',
    'docs-files': 'Documents et fichiers',
    'docs-knowledge': 'Documents et connaissances',
    'hiring-people': 'Recrutement et équipes',
    'hosting-databases': 'Hébergement et bases de données',
    'marketing-seo': 'Marketing et SEO',
    'meetings-scheduling': 'Réunions et planification',
    'monitoring-incidents': 'Supervision et incidents',
    'outdoors-fitness': 'Plein air et forme',
    'payments-commerce': 'Paiements et commerce',
    'product-analytics': 'Analyse produit',
    'projects-tasks': 'Projets et tâches',
    'sales-crm': 'Ventes et CRM',
    'spend-investing-crypto': 'Dépenses, investissement et crypto',
    travel: 'Voyages',
    'websites-assets': 'Sites et ressources'
  },
  toolFilters: {
    all: 'Tout',
    clear: 'Tout effacer',
    status: 'Statut'
  },
  tools: {
    emptyBody: 'Cette appli n’a partagé aucun outil.',
    emptyTitle: 'Aucun outil pour l’instant',
    errorBody: 'La liste d’outils n’a pas pu être lue. Réessayez.',
    errorTitle: 'Impossible de charger les outils',
    filter: 'Filtres',
    loading: 'Chargement des outils',
    noResultsBody: 'Rien ne correspond à cette recherche ni à ces filtres.',
    noResultsTitle: 'Aucun outil ne correspond',
    off: 'Désactivé',
    on: 'Activé',
    pageSummary: (on, total, app) =>
      `${on} outils sur ${total} activés. Les modifications sont enregistrées ensemble et s’appliquent à chaque agent qui utilise ${app}.`,
    pageTitle: app => `Outils ${app}`,
    permissionChipLabel: 'Autorisation',
    searchAppTools: app => `Rechercher dans les outils ${app}`,
    showTools: count => `Afficher ${count} outil${count === 1 ? '' : 's'}`,
    subtitle: name => `Choisissez ce que ${name} peut faire.`,
    title: 'Tous les outils',
    toolNamePrefix: 'Nom de l’outil :',
    unsavedChanges: count => `${count} modification${count === 1 ? '' : 's'} non enregistrée${count === 1 ? '' : 's'}`,
    whatItDoes: 'Ce qu’il fait',
    whatItDoesHint: 'Choisissez-en un ou plusieurs. « Tout » efface les autres choix.'
  }
}


export const de: ConnectionsCopy = {
  badges: { destructive: 'Destruktiv', off: 'Aus', read: 'Lesen', write: 'Schreiben' },
  bulk: {
    discard: 'Verwerfen',
    save: 'Speichern',
    someOn: 'Einige an',
    turnAllOff: 'Alle ausschalten',
    turnAllOn: 'Alle einschalten'
  },
  card: {
    add: 'Hinzufügen',
    connect: 'Verbinden',
    connected: 'Verbunden',
    manage: 'Verwalten',
    menu: 'Weitere Optionen',
    reconnect: 'Neu verbinden',
    refreshTools: 'Werkzeugliste aktualisieren',
    remove: 'Entfernen',
    waiting: 'Warten auf Anmeldung'
  },
  categories: {
    'customers-growth': {
      name: 'Kunden & Wachstum',
      subtitle: 'Marketing, Vertrieb und Support.'
    },
    'data-analytics': {
      name: 'Daten & Analysen',
      subtitle: 'Verstehe dein Produkt und deine Daten.'
    },
    'design-content': {
      name: 'Design & Inhalte',
      subtitle: 'Erstellen, gestalten und veröffentlichen.'
    },
    engineering: {
      name: 'Entwicklung',
      subtitle: 'Bauen, hosten und überwachen.'
    },
    money: {
      name: 'Geld',
      subtitle: 'Zahlungen, Banking und Investments.'
    },
    reference: {
      name: 'Nachschlagen',
      subtitle: 'Antworten finden, ohne den Chat zu verlassen.'
    },
    'travel-fitness': {
      name: 'Reisen & Fitness',
      subtitle: 'Reisen planen und Training verfolgen.'
    },
    'work-productivity': {
      name: 'Arbeit & Produktivität',
      subtitle: 'Dokumente, Projekte, Meetings und die Apps deines Teams.'
    }
  },
  errors: {
    connectBody: 'Prüfe, ob du die Anmeldung abgeschlossen hast, und versuche es erneut.',
    loadBody: 'Deine Apps konnten nicht geprüft werden. Bereits Geladenes bleibt sichtbar.',
    loadTitle: 'Verbindungen konnten nicht geladen werden',
    tryAgain: 'Erneut versuchen'
  },
  filters: {
    addMcpServer: 'MCP-Server hinzufügen',
    allCategories: 'Alle Kategorien',
    backToConnections: 'Verbindungen',
    button: 'Filter',
    categories: 'Kategorien',
    categoryChipLabel: 'Kategorie',
    chooseOne: 'Eins auswählen',
    clear: 'Alle löschen',
    findCategory: 'Kategorie finden',
    noResultsBody: 'Zu diesen Filtern gibt es nichts. Lösche sie, um alle Apps zu sehen.',
    noResultsQuery: query => `Zu „${query}“ gibt es nichts. Versuche eine andere Suche oder lösche die Filter.`,
    noResultsTitle: 'Keine passenden Verbindungen',
    resultCount: count => `${count} Verbindung${count === 1 ? '' : 'en'}`,
    searchCategory: name => `${name} durchsuchen`,
    selectedCount: count => `${count} ausgewählt`,
    showConnections: count => `${count} Verbindung${count === 1 ? '' : 'en'} anzeigen`,
    status: 'Status',
    statusAny: 'Alle',
    statusChipLabel: 'Status',
    statusConnected: 'Verbunden',
    statusNotConnected: 'Nicht verbunden',
    title: 'Filter'
  },
  page: {
    appsTab: 'Apps',
    subtitle: 'Apps und Werkzeuge, die Ocade für dich nutzen kann.',
    title: 'Verbindungen'
  },
  search: { clear: 'Suche löschen', placeholder: 'Verbindungen suchen' },
  sections: {
    connected: 'Verbunden',
    other: 'Weitere Apps',
    seeAll: count => `Alle ${count} ansehen`,
    suggested: 'Für dich vorgeschlagen'
  },
  sheet: {
    availableSubtitle: 'Für alle Agenten pausiert; angemeldet bleiben.',
    availableToAgents: 'Für Agenten verfügbar',
    cancelConnection: 'Verbindung abbrechen',
    close: 'Schließen',
    connected: 'Verbunden',
    facetDescriptions: {
      destructive: 'Endgültig löschen',
      read: 'Nur ansehen',
      write: 'Erstellen und bearbeiten'
    },
    finishSignIn: 'Anmeldung abschließen',
    finishSignInBody: app =>
      `Bestätige den Zugriff auf der ${app}-Seite in deinem Browser und komm dann hierher zurück.`,
    permissionsTooltip: app =>
      `${app} legt fest, ob ein Werkzeug Lesen, Schreiben oder Destruktiv ist. Du wählst, welche an sind.`,
    reopenSignIn: 'Anmeldeseite erneut öffnen',
    reviewAll: count => `Alle ${count} prüfen`,
    signInBody: app => `Öffnet ${app} in deinem Browser. Ocade sieht dein Passwort nie.`,
    signInWith: app => `Mit ${app} anmelden`,
    toolPermissions: 'Werkzeugberechtigungen',
    toolsCount: count => `${count} Werkzeug${count === 1 ? '' : 'e'}`,
    waitingFor: app => `Warten auf ${app}…`
  },
  subgroups: {
    'ai-media-presentations': 'KI, Medien & Präsentationen',
    'automation-ai-apis': 'Automatisierung, KI & APIs',
    'bi-search-warehouses': 'BI, Suche & Data Warehouses',
    'code-review-ci': 'Code-Review & CI',
    communication: 'Kommunikation',
    'customer-support': 'Kundensupport',
    'design-whiteboards': 'Design & Whiteboards',
    'docs-files': 'Dokumente & Dateien',
    'docs-knowledge': 'Dokumente & Wissen',
    'hiring-people': 'Personal & Recruiting',
    'hosting-databases': 'Hosting & Datenbanken',
    'marketing-seo': 'Marketing & SEO',
    'meetings-scheduling': 'Meetings & Termine',
    'monitoring-incidents': 'Monitoring & Vorfälle',
    'outdoors-fitness': 'Outdoor & Fitness',
    'payments-commerce': 'Zahlungen & Handel',
    'product-analytics': 'Produktanalysen',
    'projects-tasks': 'Projekte & Aufgaben',
    'sales-crm': 'Vertrieb & CRM',
    'spend-investing-crypto': 'Ausgaben, Investments & Krypto',
    travel: 'Reisen',
    'websites-assets': 'Websites & Assets'
  },
  toolFilters: {
    all: 'Alle',
    clear: 'Alle löschen',
    status: 'Status'
  },
  tools: {
    emptyBody: 'Diese App hat keine Werkzeuge freigegeben.',
    emptyTitle: 'Noch keine Werkzeuge',
    errorBody: 'Die Werkzeugliste konnte nicht gelesen werden. Versuche es erneut.',
    errorTitle: 'Werkzeuge konnten nicht geladen werden',
    filter: 'Filter',
    loading: 'Werkzeuge werden geladen',
    noResultsBody: 'Zu dieser Suche oder diesen Filtern gibt es nichts.',
    noResultsTitle: 'Keine passenden Werkzeuge',
    off: 'Aus',
    on: 'An',
    pageSummary: (on, total, app) =>
      `${on} von ${total} Werkzeugen an. Änderungen werden zusammen gespeichert und gelten für jeden Agenten, der ${app} nutzt.`,
    pageTitle: app => `${app}-Werkzeuge`,
    permissionChipLabel: 'Berechtigung',
    searchAppTools: app => `${app}-Werkzeuge durchsuchen`,
    showTools: count => `${count} Werkzeug${count === 1 ? '' : 'e'} anzeigen`,
    subtitle: name => `Lege fest, was ${name} tun darf.`,
    title: 'Alle Werkzeuge',
    toolNamePrefix: 'Werkzeugname:',
    unsavedChanges: count => `${count} nicht gespeicherte Änderung${count === 1 ? '' : 'en'}`,
    whatItDoes: 'Was es tut',
    whatItDoesHint: 'Wähle eines oder mehrere. „Alle“ löscht andere Auswahl.'
  }
}


export const es: ConnectionsCopy = {
  badges: { destructive: 'Destructiva', off: 'Desactivada', read: 'Lectura', write: 'Escritura' },
  bulk: {
    discard: 'Descartar',
    save: 'Guardar',
    someOn: 'Algunas activas',
    turnAllOff: 'Desactivar todo',
    turnAllOn: 'Activar todo'
  },
  card: {
    add: 'Añadir',
    connect: 'Conectar',
    connected: 'Conectada',
    manage: 'Gestionar',
    menu: 'Más opciones',
    reconnect: 'Reconectar',
    refreshTools: 'Actualizar lista de herramientas',
    remove: 'Quitar',
    waiting: 'Esperando el inicio de sesión'
  },
  categories: {
    'customers-growth': {
      name: 'Clientes y crecimiento',
      subtitle: 'Marketing, ventas y soporte.'
    },
    'data-analytics': {
      name: 'Datos y analítica',
      subtitle: 'Entiende tu producto y tus datos.'
    },
    'design-content': {
      name: 'Diseño y contenido',
      subtitle: 'Crea, diseña y publica.'
    },
    engineering: {
      name: 'Ingeniería',
      subtitle: 'Crea, aloja y supervisa.'
    },
    money: {
      name: 'Dinero',
      subtitle: 'Pagos, banca e inversiones.'
    },
    reference: {
      name: 'Referencia',
      subtitle: 'Consulta respuestas sin salir del chat.'
    },
    'travel-fitness': {
      name: 'Viajes y deporte',
      subtitle: 'Planifica viajes y sigue tus entrenamientos.'
    },
    'work-productivity': {
      name: 'Trabajo y productividad',
      subtitle: 'Documentos, proyectos, reuniones y las apps de tu equipo.'
    }
  },
  errors: {
    connectBody: 'Comprueba que terminaste de iniciar sesión y vuelve a intentarlo.',
    loadBody: 'No se pudieron comprobar tus apps. Lo que ya estaba cargado sigue aquí.',
    loadTitle: 'No se pudieron cargar las conexiones',
    tryAgain: 'Reintentar'
  },
  filters: {
    addMcpServer: 'Añadir servidor MCP',
    allCategories: 'Todas las categorías',
    backToConnections: 'Conexiones',
    button: 'Filtros',
    categories: 'Categorías',
    categoryChipLabel: 'Categoría',
    chooseOne: 'Elige una',
    clear: 'Borrar todo',
    findCategory: 'Buscar una categoría',
    noResultsBody: 'Nada coincide con estos filtros. Bórralos para ver todas las apps.',
    noResultsQuery: query => `Nada coincide con «${query}». Prueba otra búsqueda o borra los filtros.`,
    noResultsTitle: 'No hay conexiones que coincidan',
    resultCount: count => `${count} conexión${count === 1 ? '' : 'es'}`,
    searchCategory: name => `Buscar ${name}`,
    selectedCount: count => `${count} seleccionada${count === 1 ? '' : 's'}`,
    showConnections: count => `Mostrar ${count} conexión${count === 1 ? '' : 'es'}`,
    status: 'Estado',
    statusAny: 'Todas',
    statusChipLabel: 'Estado',
    statusConnected: 'Conectadas',
    statusNotConnected: 'No conectadas',
    title: 'Filtros'
  },
  page: {
    appsTab: 'Apps',
    subtitle: 'Las apps y herramientas que Ocade puede usar por ti.',
    title: 'Conexiones'
  },
  search: { clear: 'Borrar búsqueda', placeholder: 'Buscar conexiones' },
  sections: {
    connected: 'Conectadas',
    other: 'Otras apps',
    seeAll: count => `Ver las ${count}`,
    suggested: 'Sugerencias para ti'
  },
  sheet: {
    availableSubtitle: 'En pausa para todos los agentes; sigue con la sesión iniciada.',
    availableToAgents: 'Disponible para los agentes',
    cancelConnection: 'Cancelar conexión',
    close: 'Cerrar',
    connected: 'Conectada',
    facetDescriptions: {
      destructive: 'Eliminación permanente',
      read: 'Solo lectura',
      write: 'Crear y editar'
    },
    finishSignIn: 'Terminar de iniciar sesión',
    finishSignInBody: app =>
      `Aprueba el acceso en la página de ${app} en tu navegador y luego vuelve aquí.`,
    permissionsTooltip: app =>
      `${app} decide si cada herramienta es de Lectura, Escritura o Destructiva. Tú eliges cuáles están activas.`,
    reopenSignIn: 'Reabrir la página de inicio de sesión',
    reviewAll: count => `Revisar las ${count}`,
    signInBody: app => `Abre ${app} en tu navegador. Ocade nunca ve tu contraseña.`,
    signInWith: app => `Iniciar sesión con ${app}`,
    toolPermissions: 'Permisos de las herramientas',
    toolsCount: count => `${count} herramienta${count === 1 ? '' : 's'}`,
    waitingFor: app => `Esperando a ${app}…`
  },
  subgroups: {
    'ai-media-presentations': 'IA, medios y presentaciones',
    'automation-ai-apis': 'Automatización, IA y API',
    'bi-search-warehouses': 'BI, búsqueda y almacenes',
    'code-review-ci': 'Revisión de código e IC',
    communication: 'Comunicación',
    'customer-support': 'Atención al cliente',
    'design-whiteboards': 'Diseño y pizarras',
    'docs-files': 'Documentos y archivos',
    'docs-knowledge': 'Documentos y conocimiento',
    'hiring-people': 'Contratación y personas',
    'hosting-databases': 'Alojamiento y bases de datos',
    'marketing-seo': 'Marketing y SEO',
    'meetings-scheduling': 'Reuniones y agenda',
    'monitoring-incidents': 'Monitorización e incidencias',
    'outdoors-fitness': 'Aire libre y deporte',
    'payments-commerce': 'Pagos y comercio',
    'product-analytics': 'Analítica de producto',
    'projects-tasks': 'Proyectos y tareas',
    'sales-crm': 'Ventas y CRM',
    'spend-investing-crypto': 'Gastos, inversión y cripto',
    travel: 'Viajes',
    'websites-assets': 'Webs y recursos'
  },
  toolFilters: {
    all: 'Todas',
    clear: 'Borrar todo',
    status: 'Estado'
  },
  tools: {
    emptyBody: 'Esta app no ha compartido ninguna herramienta.',
    emptyTitle: 'Aún no hay herramientas',
    errorBody: 'No se pudo leer la lista de herramientas. Vuelve a intentarlo.',
    errorTitle: 'No se pudieron cargar las herramientas',
    filter: 'Filtros',
    loading: 'Cargando herramientas',
    noResultsBody: 'Nada coincide con esta búsqueda ni con estos filtros.',
    noResultsTitle: 'No hay herramientas que coincidan',
    off: 'Desactivada',
    on: 'Activada',
    pageSummary: (on, total, app) =>
      `${on} de ${total} herramientas activas. Los cambios se guardan juntos y se aplican a cada agente que use ${app}.`,
    pageTitle: app => `Herramientas de ${app}`,
    permissionChipLabel: 'Permiso',
    searchAppTools: app => `Buscar en las herramientas de ${app}`,
    showTools: count => `Mostrar ${count} herramienta${count === 1 ? '' : 's'}`,
    subtitle: name => `Elige qué puede hacer ${name}.`,
    title: 'Todas las herramientas',
    toolNamePrefix: 'Nombre de la herramienta:',
    unsavedChanges: count => `${count} cambio${count === 1 ? '' : 's'} sin guardar`,
    whatItDoes: 'Qué hace',
    whatItDoesHint: 'Elige una o varias. «Todas» borra las demás opciones.'
  }
}

